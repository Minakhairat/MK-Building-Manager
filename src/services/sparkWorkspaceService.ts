import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import type { Auth } from 'firebase/auth';
import type {
  AssessmentRunRecord,
  BudgetLine,
  BuildingData,
  BuildingMembership,
  ChargeItem,
  CurrencyCode,
  CustomAllocationDraft,
  DemoAuditEvent,
  DemoRole,
  ExpenseIncomeEntry,
  FinancialAccountId,
  InventoryItem,
  Invitation,
  MaintenanceTicket,
  MeetingAgendaItem,
  OversightChangeRecord,
  PaymentAllocationRecord,
  PaymentSubmission,
  Person,
  Receipt,
  Supplier,
  Unit,
} from '../types';
import { getTodayIsoDate, normalizeCurrencyCode } from '../utils/calculations';
import { ensureHubReady, type HubUserProfile } from './hubAuthService';
import type { HubBuildingLink } from './hubDirectoryService';
import { OperationType, handleFirestoreError, translateFirebaseError } from './hubFirestoreError';
import { mapBackendRoleToUiRole, validatePaymentProofFile } from './tenantLiveRepository';
import {
  ensureSovereignProjectSignedIn,
  getOrCreateSovereignApp,
} from './sovereignConfigService';
import type { PublicFirebaseWebConfig } from './tenantSessionManager';

/**
 * MK Building Manager — Live Firestore Workspace Service (Shared Hub + Per-Client Sovereign Projects)
 *
 * Supports BOTH:
 * 1) Free Instant Start on the Hub Firestore (`/workspaces/{buildingId}`)
 * 2) Per-Client Isolated Firebase Projects (Section 1): when a building carries a
 *    `sovereignConfig`, ALL building data, members, ledger, invites, submissions, and
 *    tickets live 100% inside the client's own Firebase project — ZERO building data
 *    is stored in the shared Hub.
 */

export type LedgerSectionId =
  | 'units'
  | 'people'
  | 'charges'
  | 'payments'
  | 'expenses'
  | 'operations'
  | 'governance';

export type SovereignFirebaseConfig = PublicFirebaseWebConfig & {
  firestoreDatabaseId?: string;
  region?: string;
};

// Runtime registry mapping a buildingId -> client's sovereign Firebase config (in-memory only)
const activeBuildingSovereignConfigs = new Map<string, SovereignFirebaseConfig>();

export function registerBuildingSovereignConfig(
  buildingId: string,
  config?: SovereignFirebaseConfig | null
): void {
  if (!buildingId) return;
  if (config && config.projectId && config.apiKey) {
    activeBuildingSovereignConfigs.set(buildingId, config);
  } else {
    activeBuildingSovereignConfigs.delete(buildingId);
  }
}

export function getBuildingSovereignConfig(buildingId: string): SovereignFirebaseConfig | null {
  return activeBuildingSovereignConfigs.get(buildingId) ?? null;
}

export function clearRegisteredSovereignConfigs(): void {
  activeBuildingSovereignConfigs.clear();
}

const syncedPublicBuildings = new Set<string>();
const syncedPublicInvites = new Set<string>();
const selfHealedMembers = new Set<string>();

function publicInviteLookupId(buildingId: string, code: string): string {
  return `${buildingId}__${code}`;
}

function withTimeout<T>(promise: Promise<T>, ms = 15000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('deadline-exceeded'));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function resolveWorkspaceTarget(
  buildingId?: string,
  explicitSovereignConfig?: SovereignFirebaseConfig | null
): Promise<{
  db: Firestore;
  auth: Auth;
  uid: string;
  hubDb: Firestore;
  hubAuth: Auth;
  hubUid: string;
  sovereignConfig: SovereignFirebaseConfig | null;
}> {
  const hubSdk = await ensureHubReady();
  if (!hubSdk || !hubSdk.auth.currentUser) {
    throw new Error('يجب تسجيل الدخول بحساب جوجل أولًا.');
  }
  const hubUid = hubSdk.auth.currentUser.uid;
  const sovereignConfig =
    explicitSovereignConfig ?? (buildingId ? getBuildingSovereignConfig(buildingId) : null);

  if (sovereignConfig) {
    const handle = getOrCreateSovereignApp(sovereignConfig);
    if (!handle.auth.currentUser) {
      const signedIn = await ensureSovereignProjectSignedIn(sovereignConfig);
      if (!signedIn.ok) {
        throw new Error(signedIn.error);
      }
    }
    const sovUid = handle.auth.currentUser?.uid;
    if (!sovUid) {
      throw new Error('يلزم تسجيل الدخول بحساب جوجل في مشروع العميل أولًا.');
    }
    return {
      db: handle.db,
      auth: handle.auth,
      uid: sovUid,
      hubDb: hubSdk.db,
      hubAuth: hubSdk.auth,
      hubUid,
      sovereignConfig,
    };
  }

  return {
    db: hubSdk.db,
    auth: hubSdk.auth,
    uid: hubUid,
    hubDb: hubSdk.db,
    hubAuth: hubSdk.auth,
    hubUid,
    sovereignConfig: null,
  };
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

export function mapUiRoleToBackendRole(role: string): string {
  switch (role) {
    case 'رئيس اتحاد الملاك':
      return 'association_president';
    case 'أمين الصندوق':
    case 'أمين الصندوق / المحاسب':
      return 'treasurer';
    case 'عضو مجلس إدارة':
    case 'عضو مجلس':
      return 'manager';
    case 'مستأجر':
    case 'ساكن / مستأجر':
      return 'tenant';
    case 'مالك وحدة':
    case 'مالك شقة':
    case 'مالك':
    default:
      return 'owner';
  }
}

export async function compressImageToDataUrl(file: File): Promise<string | undefined> {
  const valid = validatePaymentProofFile(file);
  if (!valid.ok) {
    throw new Error(valid.error);
  }
  if (!file.type.startsWith('image/')) {
    return undefined;
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return undefined;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.68);
        URL.revokeObjectURL(objectUrl);
        resolve(dataUrl.length <= 340000 ? dataUrl : undefined);
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(undefined);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(undefined);
    };
    img.src = objectUrl;
  });
}

export async function createSparkBuildingWorkspace(params: {
  user: HubUserProfile;
  name: string;
  city: string;
  district: string;
  address: string;
  associationName: string;
  totalFloors: number;
  currency?: CurrencyCode;
  sovereignConfig?: SovereignFirebaseConfig | null;
}): Promise<{ buildingId: string; link: HubBuildingLink }> {
  const target = await resolveWorkspaceTarget(undefined, params.sovereignConfig);
  const uid = target.uid;
  const today = getTodayIsoDate();
  const year = today.slice(0, 4);
  const buildingId = `BLD-${Date.now().toString(36).toUpperCase()}`;
  const currency = normalizeCurrencyCode(params.currency ?? 'EGP');

  const linkedAt = new Date().toISOString();
  const link: HubBuildingLink = {
    buildingId,
    buildingName: params.name.trim().slice(0, 140),
    roleHint: 'association_president',
    status: 'active',
    mode: 'spark-live',
    ...(target.sovereignConfig
      ? {
          sovereignProjectId: target.sovereignConfig.projectId,
          sovereignConfig: stripUndefined(target.sovereignConfig),
        }
      : {}),
    linkedAt,
  };

  if (target.sovereignConfig) {
    registerBuildingSovereignConfig(buildingId, target.sovereignConfig);
  }

  const batch = writeBatch(target.db);

  batch.set(doc(target.db, 'workspaces', buildingId), {
    buildingId,
    ownerUid: uid,
    name: params.name.trim().slice(0, 140),
    district: (params.district.trim() || 'الحي السكني').slice(0, 100),
    city: params.city.trim().slice(0, 100),
    address: (
      params.address.trim() ||
      `${params.city.trim()} — ${params.district.trim() || params.name.trim()}`
    ).slice(0, 240),
    associationName: params.associationName.trim().slice(0, 160),
    totalFloors: Math.max(1, Math.min(200, Math.round(Number(params.totalFloors) || 6))),
    builtYear: Number(year) || 2024,
    currency,
    defaultAllocationMethod: 'equal',
    receiptPrefix: 'MK',
    receiptSeqPad: 4,
    receiptSequences: { [year]: 0 },
    overdraftPolicy: { cash: 'block', bank: 'block', reserve: 'block' },
    expenseApprovalPolicy: { enabled: true, dualControlThresholdMinor: 500000 },
    autoApplyAdvanceCredits: true,
    openingBalances: { cash: 0, bank: 0, reserve: 0 },
    accountMeta: {
      cash: { label: 'الصندوق النقدي', subtitle: 'عهدة الإدارة اليومية', institution: 'خزينة العقار' },
      bank: { label: 'الحساب البنكي الجاري', subtitle: 'حساب التحصيل الرسمي', institution: 'حساب الاتحاد البنكي' },
      reserve: { label: 'صندوق الاحتياطي', subtitle: 'الطوارئ والعمرات الكبرى', institution: 'حساب الاحتياطي' },
    },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(target.db, 'workspaces', buildingId, 'members', uid), {
    uid,
    name: (target.auth.currentUser?.displayName?.trim() || params.user.displayName?.trim() || params.user.email || 'رئيس الاتحاد').slice(0, 120),
    email: (target.auth.currentUser?.email?.trim() || params.user.email || '').slice(0, 254),
    role: 'association_president',
    unitSummary: 'رئيس الاتحاد',
    status: 'active',
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Zero-PII public building existence record for pre-login invite verification
  batch.set(doc(target.db, 'publicBuildingLookup', buildingId), {
    buildingId,
    buildingName: params.name.trim().slice(0, 140),
    active: true,
    updatedAt: serverTimestamp(),
  });

  if (!target.sovereignConfig) {
    batch.set(doc(target.db, 'users', target.hubUid, 'buildingLinks', buildingId), stripUndefined(link));
  }

  // New buildings start completely clean with zero pre-seeded units, people, charges, or balances
  const sectionSeed: Record<LedgerSectionId, unknown[]> = {
    units: [],
    people: [],
    charges: [],
    payments: [],
    expenses: [],
    operations: [],
    governance: [],
  };

  for (const [sectionId, items] of Object.entries(sectionSeed) as Array<[LedgerSectionId, unknown[]]>) {
    batch.set(doc(target.db, 'workspaces', buildingId, 'ledger', sectionId), {
      sectionId,
      buildingId,
      items,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await withTimeout(batch.commit(), 15000);
    // If hosted on a client's separate Sovereign Firebase project, also store the non-financial
    // routing pointer in the user's Hub directory so it appears in "عماراتي" across devices
    if (target.sovereignConfig) {
      try {
        await setDoc(
          doc(target.hubDb, 'users', target.hubUid, 'buildingLinks', buildingId),
          stripUndefined(link)
        );
      } catch {
        // Hub link write is secondary; building already created safely in sovereign project
      }
    }
  } catch (error) {
    handleFirestoreError(target.auth, error, OperationType.WRITE, `workspaces/${buildingId}`);
  }

  return { buildingId, link };
}

export async function subscribeSparkWorkspace(
  buildingId: string,
  _hubUid: string,
  callbacks: {
    onBuildingUpdate: (
      building: BuildingData,
      activeRole: DemoRole,
      memberUnitSummary?: string
    ) => void;
    onRevoked: (reason: string) => void;
    onError: (msg: string) => void;
  },
  sovereignConfig?: SovereignFirebaseConfig | null
): Promise<() => void> {
  if (sovereignConfig) {
    registerBuildingSovereignConfig(buildingId, sovereignConfig);
  }
  const target = await resolveWorkspaceTarget(buildingId, sovereignConfig);
  const uid = target.uid;

  const unsubs: Unsubscribe[] = [];
  let disposed = false;
  const disposeAll = () => {
    if (disposed) return;
    disposed = true;
    for (const u of unsubs) {
      try {
        u();
      } catch {
        // Ignore cleanup errors
      }
    }
    unsubs.length = 0;
  };

  const memberSnap = await withTimeout(
    getDoc(doc(target.db, 'workspaces', buildingId, 'members', uid)),
    12000
  );
  if (!memberSnap.exists()) {
    throw new Error('لا توجد لك عضوية نشطة في هذه العمارة. تأكد من الانضمام بكود دعوة ساري.');
  }
  const initialMember = memberSnap.data() as {
    name?: string;
    email?: string;
    role?: string;
    status?: string;
    unitSummary?: string;
  };
  if (initialMember.status !== 'active') {
    throw new Error('تم إيقاف عضويتك في هذه العمارة.');
  }

  // One-time self-heal: ensure the member's own Firestore record stores their real Google account displayName/email
  const selfHealKey = `${buildingId}:${uid}`;
  if (!selfHealedMembers.has(selfHealKey)) {
    selfHealedMembers.add(selfHealKey);
    const realAuthName = target.auth.currentUser?.displayName?.trim() ?? '';
    const realAuthEmail = target.auth.currentUser?.email?.trim() ?? '';
    const desiredName = (realAuthName || realAuthEmail).slice(0, 120);
    const desiredEmail = realAuthEmail.slice(0, 254);
    const storedName = String(initialMember.name ?? '').trim();
    const storedEmail = String(initialMember.email ?? '').trim();
    if (desiredName && (storedName !== desiredName || (desiredEmail && storedEmail !== desiredEmail))) {
      void updateDoc(doc(target.db, 'workspaces', buildingId, 'members', uid), {
        name: desiredName,
        ...(desiredEmail ? { email: desiredEmail } : {}),
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Non-fatal if older rules do not allow self-sync yet
      });
    }
  }

  let currentRole: DemoRole = mapBackendRoleToUiRole(initialMember.role);
  let currentMemberUnitSummary = String(initialMember.unitSummary ?? '').trim();
  const isBoardOrFinance =
    initialMember.role === 'association_president' ||
    initialMember.role === 'treasurer' ||
    initialMember.role === 'manager';

  // One-time backfill of zero-PII publicBuildingLookup for buildings created before this release
  if (isBoardOrFinance && !syncedPublicBuildings.has(buildingId)) {
    syncedPublicBuildings.add(buildingId);
    void getDoc(doc(target.db, 'workspaces', buildingId))
      .then((wsSnap) => {
        const bName = String(wsSnap.data()?.name ?? '').trim();
        if (bName.length >= 2) {
          return setDoc(
            doc(target.db, 'publicBuildingLookup', buildingId),
            {
              buildingId,
              buildingName: bName.slice(0, 140),
              active: true,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
        return undefined;
      })
      .catch(() => {
        // Non-fatal
      });
  }

  const today = getTodayIsoDate();
  const state: BuildingData = {
    id: buildingId,
    name: 'جارٍ تحميل العمارة...',
    district: '',
    city: '',
    address: '',
    associationName: '',
    totalFloors: 1,
    builtYear: Number(today.slice(0, 4)) || 2024,
    currency: 'EGP',
    defaultAllocationMethod: 'equal',
    receiptPrefix: 'MK',
    receiptSeqPad: 4,
    receiptSequences: {},
    overdraftPolicy: { cash: 'block', bank: 'block', reserve: 'block' },
    expenseApprovalPolicy: { enabled: true, dualControlThresholdMinor: 500000 },
    autoApplyAdvanceCredits: true,
    openingBalances: { cash: 0, bank: 0, reserve: 0 },
    accountMeta: {
      cash: { label: 'الصندوق النقدي', subtitle: 'عهدة الإدارة', institution: 'خزينة العقار' },
      bank: { label: 'الحساب البنكي', subtitle: 'حساب التحصيل', institution: 'البنك' },
      reserve: { label: 'صندوق الاحتياطي', subtitle: 'الطوارئ', institution: 'حساب الاحتياطي' },
    },
    people: [],
    units: [],
    charges: [],
    assessmentRuns: [],
    assessmentDrafts: [],
    paymentSubmissions: [],
    receipts: [],
    paymentAllocations: [],
    incomeExpenses: [],
    budgetLines: [],
    auditLog: [],
    oversightLog: [],
    tickets: [],
    suppliers: [],
    inventory: [],
    meetings: [],
    invitations: [],
    memberships: [],
  };

  const emit = () => {
    if (disposed) return;
    callbacks.onBuildingUpdate({ ...state }, currentRole, currentMemberUnitSummary);
  };

  const safeOnError = (err: unknown) => {
    if (disposed) return;
    callbacks.onError(translateFirebaseError(err));
  };

  // 1. Live self-membership listener (instant revocation lockout)
  unsubs.push(
    onSnapshot(
      doc(target.db, 'workspaces', buildingId, 'members', uid),
      (snap) => {
        if (!snap.exists() || snap.data()?.status !== 'active') {
          disposeAll();
          callbacks.onRevoked('تم إيقاف صلاحيتك في هذه العمارة بواسطة الإدارة وأُغلقت الجلسة فورًا.');
          return;
        }
        currentRole = mapBackendRoleToUiRole(String(snap.data()?.role ?? 'owner'));
        currentMemberUnitSummary = String(snap.data()?.unitSummary ?? '').trim();
        emit();
      },
      (err) => {
        disposeAll();
        safeOnError(err);
      }
    )
  );

  // 2. Workspace root metadata
  unsubs.push(
    onSnapshot(
      doc(target.db, 'workspaces', buildingId),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        state.name = String(d.name ?? state.name);
        state.district = String(d.district ?? '');
        state.city = String(d.city ?? '');
        state.address = String(d.address ?? '');
        state.associationName = String(d.associationName ?? '');
        state.totalFloors = Number(d.totalFloors ?? 1);
        state.builtYear = Number(d.builtYear ?? state.builtYear);
        state.currency = normalizeCurrencyCode(d.currency);
        state.defaultAllocationMethod = (d.defaultAllocationMethod ??
          'equal') as BuildingData['defaultAllocationMethod'];
        state.receiptPrefix = String(d.receiptPrefix ?? 'MK');
        state.receiptSeqPad = Number(d.receiptSeqPad ?? 4);
        state.receiptSequences = (d.receiptSequences ?? {}) as Record<string, number>;
        if (d.overdraftPolicy) state.overdraftPolicy = d.overdraftPolicy;
        if (d.expenseApprovalPolicy) state.expenseApprovalPolicy = d.expenseApprovalPolicy;
        state.autoApplyAdvanceCredits = d.autoApplyAdvanceCredits !== false;
        if (d.openingBalances) state.openingBalances = d.openingBalances;
        if (d.accountMeta) state.accountMeta = d.accountMeta;
        emit();
      },
      safeOnError
    )
  );

  // 3. Ledger sections — strictly scoped by role to match Firestore Security Rules
  // Tenants NEVER read building-wide expenses, governance, or other owners' PII (people)
  const isAuditorRole = initialMember.role === 'auditor';
  const isTenantRole = initialMember.role === 'tenant';
  const allowedLedgerSections: LedgerSectionId[] =
    isBoardOrFinance || isAuditorRole
      ? ['units', 'people', 'charges', 'payments', 'expenses', 'operations', 'governance']
      : isTenantRole
        ? ['units', 'charges', 'payments']
        : ['units', 'people', 'charges', 'payments', 'governance'];

  for (const secId of allowedLedgerSections) {
    unsubs.push(
      onSnapshot(
        doc(target.db, 'workspaces', buildingId, 'ledger', secId),
        (docSnap) => {
          if (!docSnap.exists()) return;
          const d = docSnap.data() as {
            sectionId?: LedgerSectionId;
            items?: Array<Record<string, unknown>>;
          };
          const items = Array.isArray(d.items) ? d.items : [];
          switch (d.sectionId ?? secId) {
            case 'units':
              state.units = items as unknown as Unit[];
              break;
            case 'people':
              state.people = items as unknown as Person[];
              break;
            case 'charges':
              state.charges = items
                .filter((i) => i.kind === 'charge')
                .map((i) => i.data as ChargeItem);
              state.assessmentRuns = items
                .filter((i) => i.kind === 'run')
                .map((i) => i.data as AssessmentRunRecord);
              state.assessmentDrafts = items
                .filter((i) => i.kind === 'draft')
                .map((i) => i.data as CustomAllocationDraft);
              break;
            case 'payments':
              state.receipts = items
                .filter((i) => i.kind === 'receipt')
                .map((i) => i.data as Receipt);
              state.paymentAllocations = items
                .filter((i) => i.kind === 'allocation')
                .map((i) => i.data as PaymentAllocationRecord);
              break;
            case 'expenses':
              state.incomeExpenses = items
                .filter((i) => i.kind === 'entry')
                .map((i) => i.data as ExpenseIncomeEntry);
              state.budgetLines = items
                .filter((i) => i.kind === 'budget')
                .map((i) => i.data as BudgetLine);
              state.auditLog = items
                .filter((i) => i.kind === 'audit')
                .map((i) => i.data as DemoAuditEvent);
              break;
            case 'operations':
              state.suppliers = items
                .filter((i) => i.kind === 'supplier')
                .map((i) => i.data as Supplier);
              state.inventory = items
                .filter((i) => i.kind === 'inventory')
                .map((i) => i.data as InventoryItem);
              break;
            case 'governance': {
              const hasKind = items.some((i) => typeof i.kind === 'string');
              if (hasKind) {
                state.meetings = items
                  .filter((i) => i.kind === 'meeting')
                  .map((i) => i.data as MeetingAgendaItem);
                state.oversightLog = items
                  .filter((i) => i.kind === 'oversight')
                  .map((i) => i.data as OversightChangeRecord);
              } else {
                state.meetings = items as unknown as MeetingAgendaItem[];
                state.oversightLog = [];
              }
              break;
            }
          }
          emit();
        },
        safeOnError
      )
    );
  }

  // 4. Members subcollection (board & finance only)
  const formatFirestoreDate = (val: unknown): string | undefined => {
    if (!val) return undefined;
    if (typeof val === 'string') return val.slice(0, 10);
    if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: unknown }).toDate === 'function') {
      try {
        return (val as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
      } catch {
        return undefined;
      }
    }
    return undefined;
  };

  const memberInviteCodeByUid = new Map<string, string>();
  const rawMemberNameByUid = new Map<string, string>();
  const rawMemberInviteeByUid = new Map<string, string>();

  const syncMembersAndInvites = () => {
    // 1. Reconcile member inviteeName from invitations & prevent legacy invite-note text from appearing as account name
    if (state.memberships.length > 0 && state.invitations.length > 0) {
      const inviteByUsedUid = new Map<string, Invitation>();
      const inviteByCode = new Map<string, Invitation>();
      for (const inv of state.invitations) {
        if (inv.usedByUid) inviteByUsedUid.set(inv.usedByUid, inv);
        inviteByCode.set(inv.code.toUpperCase(), inv);
      }

      state.memberships = state.memberships.map((mem) => {
        const invCode = memberInviteCodeByUid.get(mem.id)?.toUpperCase();
        const matchedInv =
          inviteByUsedUid.get(mem.id) ?? (invCode ? inviteByCode.get(invCode) : undefined);
        const storedInvitee = rawMemberInviteeByUid.get(mem.id) ?? '';
        const invNote =
          storedInvitee ||
          (matchedInv && matchedInv.inviteeName && matchedInv.inviteeName !== 'عضو مدعو'
            ? matchedInv.inviteeName.trim()
            : '');
        const rawName = rawMemberNameByUid.get(mem.id) ?? mem.name;
        // If legacy member record stored the invite note verbatim as `name`, display email instead of invite note
        const cleanAccountName =
          invNote &&
          rawName.trim() === invNote &&
          mem.email &&
          mem.email.trim().length > 0
            ? mem.email.trim()
            : rawName;
        return {
          ...mem,
          name: cleanAccountName,
          inviteeName: invNote || undefined,
        };
      });
    }

    // 2. Enrich used invitations with real joined member name/email
    if (state.invitations.length > 0 && state.memberships.length > 0) {
      const memberById = new Map(state.memberships.map((m) => [m.id, m]));
      state.invitations = state.invitations.map((inv) => {
        if (!inv.usedByUid) return inv;
        const matched = memberById.get(inv.usedByUid);
        if (!matched) return inv;
        const display =
          matched.email && matched.name !== matched.email
            ? `${matched.name} (${matched.email})`
            : matched.name;
        return { ...inv, usedByName: display };
      });
    }
  };

  if (isBoardOrFinance) {
    unsubs.push(
      onSnapshot(
        query(collection(target.db, 'workspaces', buildingId, 'members'), limit(200)),
        (snap) => {
          memberInviteCodeByUid.clear();
          rawMemberNameByUid.clear();
          rawMemberInviteeByUid.clear();
          state.memberships = snap.docs.map((d): BuildingMembership => {
            const m = d.data();
            const roleLabel = mapBackendRoleToUiRole(String(m.role ?? 'owner'));
            const emailStr = typeof m.email === 'string' && m.email.trim() ? m.email.trim() : undefined;
            const inviteeStr =
              typeof m.inviteeName === 'string' && m.inviteeName.trim()
                ? m.inviteeName.trim()
                : undefined;
            const nameStr =
              typeof m.name === 'string' && m.name.trim()
                ? m.name.trim()
                : emailStr ?? 'عضو';
            if (typeof m.inviteCode === 'string' && m.inviteCode.trim()) {
              memberInviteCodeByUid.set(d.id, m.inviteCode.trim());
            }
            rawMemberNameByUid.set(d.id, nameStr);
            if (inviteeStr) rawMemberInviteeByUid.set(d.id, inviteeStr);
            return {
              id: d.id,
              name: nameStr,
              inviteeName: inviteeStr,
              email: emailStr,
              role: roleLabel as BuildingMembership['role'],
              unitSummary: String(m.unitSummary ?? '—'),
              status: m.status === 'active' ? 'نشط' : 'موقوف',
              joinedAt: formatFirestoreDate(m.joinedAt),
              updatedAt: formatFirestoreDate(m.updatedAt),
            };
          });
          syncMembersAndInvites();
          emit();
        },
        safeOnError
      )
    );
  }

  // 5. Invitations (board & finance only)
  if (isBoardOrFinance) {
    unsubs.push(
      onSnapshot(
        query(collection(target.db, 'workspaces', buildingId, 'invites'), limit(100)),
        (snap) => {
          const isFinanceAdmin =
            initialMember.role === 'association_president' ||
            initialMember.role === 'treasurer';
          state.invitations = snap.docs.map((d): Invitation => {
            const inv = d.data();
            const statusMap: Record<string, Invitation['status']> = {
              active: 'نشطة',
              used: 'مستخدمة',
              revoked: 'مستخدمة',
            };
            const codeStr = String(inv.code ?? d.id);
            const lookupId = publicInviteLookupId(buildingId, codeStr);
            // One-time backfill of zero-PII publicInviteLookup for legacy invites
            if (isFinanceAdmin && !syncedPublicInvites.has(lookupId)) {
              syncedPublicInvites.add(lookupId);
              const invStatus =
                inv.status === 'used' || inv.status === 'revoked' ? inv.status : 'active';
              void setDoc(
                doc(target.db, 'publicInviteLookup', lookupId),
                {
                  buildingId,
                  buildingName: String(inv.buildingName ?? state.name ?? buildingId).slice(0, 140),
                  code: codeStr,
                  role: String(inv.role ?? 'owner'),
                  unitCode: String(inv.unitCode ?? 'عام').slice(0, 32),
                  status: invStatus,
                  expiresAt: String(inv.expiresAt ?? today).slice(0, 40),
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              ).catch(() => {
                // Non-fatal
              });
            }
            return {
              id: d.id,
              code: codeStr,
              inviteeName: String(inv.note || 'عضو مدعو'),
              phone: '',
              role: mapBackendRoleToUiRole(String(inv.role ?? 'owner')),
              unitCode: String(inv.unitCode ?? ''),
              expiresAt: String(inv.expiresAt ?? today),
              status: statusMap[String(inv.status)] ?? 'نشطة',
              usedByUid: inv.usedByUid ? String(inv.usedByUid) : undefined,
              usedAt: formatFirestoreDate(inv.usedAt),
            };
          });
          syncMembersAndInvites();
          emit();
        },
        safeOnError
      )
    );
  }

  // 6. Payment Submissions (strictly scoped by role)
  const subQuery = isBoardOrFinance
    ? query(collection(target.db, 'workspaces', buildingId, 'submissions'), limit(200))
    : query(
        collection(target.db, 'workspaces', buildingId, 'submissions'),
        where('submittedByUid', '==', uid),
        limit(50)
      );

  unsubs.push(
    onSnapshot(
      subQuery,
      (snap) => {
        state.paymentSubmissions = snap.docs.map((d): PaymentSubmission => {
          const s = d.data();
          return {
            id: d.id,
            unitId: String(s.unitId ?? ''),
            ownerId: String(s.ownerId ?? ''),
            period: String(s.period ?? today.slice(0, 7)),
            amountEgp: Number(s.amountEgp ?? 0),
            amountMinor: Number(s.amountMinor ?? 0),
            method: (s.method ?? 'تحويل بنكي') as PaymentSubmission['method'],
            referenceNumber: String(s.referenceNumber ?? ''),
            submittedAt: String(s.submittedAt ?? today),
            status: (s.status ?? 'قيد المراجعة') as PaymentSubmission['status'],
            accountId: (s.accountId ?? 'bank') as FinancialAccountId,
            notes: s.notes ? String(s.notes) : undefined,
            rejectionReason: s.rejectionReason ? String(s.rejectionReason) : undefined,
            submittedByUid: s.submittedByUid ? String(s.submittedByUid) : undefined,
            firstApprovedByUid: s.firstApprovedByUid ? String(s.firstApprovedByUid) : undefined,
            firstApprovedByRole: s.firstApprovedByRole ? String(s.firstApprovedByRole) : undefined,
            firstApprovedByName: s.firstApprovedByName ? String(s.firstApprovedByName) : undefined,
            firstApprovedAt: s.firstApprovedAt ? String(s.firstApprovedAt) : undefined,
            secondApprovedByUid: s.secondApprovedByUid ? String(s.secondApprovedByUid) : undefined,
            secondApprovedByRole: s.secondApprovedByRole ? String(s.secondApprovedByRole) : undefined,
            secondApprovedByName: s.secondApprovedByName ? String(s.secondApprovedByName) : undefined,
            secondApprovedAt: s.secondApprovedAt ? String(s.secondApprovedAt) : undefined,
            proofPreviewDataUrl: s.proofPreviewDataUrl ? String(s.proofPreviewDataUrl) : undefined,
          };
        });
        emit();
      },
      safeOnError
    )
  );

  // 7. Maintenance Tickets (scoped by role)
  const ticketQuery = isBoardOrFinance
    ? query(collection(target.db, 'workspaces', buildingId, 'tickets'), limit(200))
    : query(
        collection(target.db, 'workspaces', buildingId, 'tickets'),
        where('reportedByUid', '==', uid),
        limit(50)
      );

  unsubs.push(
    onSnapshot(
      ticketQuery,
      (snap) => {
        state.tickets = snap.docs.map((d): MaintenanceTicket => {
          const t = d.data();
          return {
            id: d.id,
            ticketCode: String(t.ticketCode ?? d.id),
            title: String(t.title ?? ''),
            area: String(t.area ?? ''),
            priority: (t.priority ?? 'متوسطة') as MaintenanceTicket['priority'],
            status: (t.status ?? 'مفتوحة') as MaintenanceTicket['status'],
            reportedBy: String(t.reportedBy ?? ''),
            createdAt: String(t.reportedAt ?? today),
            estimatedCostEgp: Number(t.estimatedCostEgp ?? 0),
            photoDataUrl: t.photoDataUrl ? String(t.photoDataUrl) : undefined,
            assignedTo: t.assignedTo ? String(t.assignedTo) : undefined,
            closedAt: t.closedAt ? String(t.closedAt) : undefined,
            updatedAt: t.updatedAt ? String(t.updatedAt) : undefined,
          };
        });
        emit();
      },
      safeOnError
    )
  );

  return disposeAll;
}

export async function persistSparkBuildingChanges(
  building: BuildingData,
  sections: LedgerSectionId[],
  includeRootSettings = false
): Promise<void> {
  const target = await resolveWorkspaceTarget(building.id);
  const uid = target.uid;
  const batch = writeBatch(target.db);

  if (includeRootSettings) {
    batch.update(doc(target.db, 'workspaces', building.id), {
      name: building.name.slice(0, 140),
      district: building.district.slice(0, 100),
      city: building.city.slice(0, 100),
      address: building.address.slice(0, 240),
      associationName: building.associationName.slice(0, 160),
      totalFloors: building.totalFloors,
      builtYear: building.builtYear,
      currency: normalizeCurrencyCode(building.currency),
      defaultAllocationMethod: building.defaultAllocationMethod,
      receiptPrefix: building.receiptPrefix,
      receiptSeqPad: building.receiptSeqPad,
      receiptSequences: stripUndefined(building.receiptSequences),
      overdraftPolicy: stripUndefined(building.overdraftPolicy),
      expenseApprovalPolicy: stripUndefined(building.expenseApprovalPolicy),
      autoApplyAdvanceCredits: building.autoApplyAdvanceCredits,
      openingBalances: stripUndefined(building.openingBalances),
      accountMeta: stripUndefined(building.accountMeta),
      updatedAt: serverTimestamp(),
    });
  }

  for (const sectionId of sections) {
    let items: unknown[] = [];
    switch (sectionId) {
      case 'units':
        items = building.units.map((u) => stripUndefined(u));
        break;
      case 'people':
        items = building.people.map((p) => stripUndefined(p));
        break;
      case 'charges':
        items = [
          ...building.charges.map((c) => ({ kind: 'charge', data: stripUndefined(c) })),
          ...building.assessmentRuns.map((r) => ({ kind: 'run', data: stripUndefined(r) })),
          ...building.assessmentDrafts.map((d) => ({ kind: 'draft', data: stripUndefined(d) })),
        ];
        break;
      case 'payments':
        items = [
          ...building.receipts.map((r) => ({ kind: 'receipt', data: stripUndefined(r) })),
          ...building.paymentAllocations.map((a) => ({ kind: 'allocation', data: stripUndefined(a) })),
        ];
        break;
      case 'expenses':
        items = [
          ...building.incomeExpenses.map((e) => ({ kind: 'entry', data: stripUndefined(e) })),
          ...building.budgetLines.map((b) => ({ kind: 'budget', data: stripUndefined(b) })),
          ...building.auditLog.slice(0, 120).map((a) => ({ kind: 'audit', data: stripUndefined(a) })),
        ];
        break;
      case 'operations':
        items = [
          ...building.suppliers.map((s) => ({ kind: 'supplier', data: stripUndefined(s) })),
          ...building.inventory.map((i) => ({ kind: 'inventory', data: stripUndefined(i) })),
        ];
        break;
      case 'governance':
        items = [
          ...building.meetings.map((m) => ({ kind: 'meeting', data: stripUndefined(m) })),
          ...(building.oversightLog ?? [])
            .slice(0, 150)
            .map((o) => ({ kind: 'oversight', data: stripUndefined(o) })),
        ];
        break;
    }

    batch.update(doc(target.db, 'workspaces', building.id, 'ledger', sectionId), {
      items: items.slice(0, 500),
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await withTimeout(batch.commit(), 15000);
  } catch (error) {
    handleFirestoreError(target.auth, error, OperationType.UPDATE, `workspaces/${building.id}/ledger`);
  }
}

export async function sparkSubmitPaymentProof(params: {
  buildingId: string;
  unitId: string;
  ownerId: string;
  amountEgp: number;
  method: PaymentSubmission['method'];
  referenceNumber: string;
  accountId: FinancialAccountId;
  notes?: string;
  proofFile?: File | null;
}): Promise<string> {
  const target = await resolveWorkspaceTarget(params.buildingId);
  const uid = target.uid;
  const today = getTodayIsoDate();
  const submissionId = `sub_${Date.now().toString(36)}`;
  const proofPreviewDataUrl = params.proofFile
    ? await compressImageToDataUrl(params.proofFile)
    : undefined;

  const docData: Record<string, unknown> = {
    submissionId,
    submittedByUid: uid,
    unitId: params.unitId,
    ownerId: params.ownerId,
    period: today.slice(0, 7),
    amountEgp: params.amountEgp,
    amountMinor: Math.round(params.amountEgp * 100),
    method: params.method,
    referenceNumber: params.referenceNumber.trim().slice(0, 80) || 'TRANSFER',
    submittedAt: today,
    status: 'قيد المراجعة',
    accountId: params.accountId,
    createdAt: serverTimestamp(),
  };
  if (params.notes?.trim()) {
    docData.notes = params.notes.trim().slice(0, 400);
  }
  if (proofPreviewDataUrl) {
    docData.proofPreviewDataUrl = proofPreviewDataUrl;
  }

  try {
    await withTimeout(
      setDoc(doc(target.db, 'workspaces', params.buildingId, 'submissions', submissionId), docData),
      15000
    );
  } catch (error) {
    handleFirestoreError(
      target.auth,
      error,
      OperationType.CREATE,
      `workspaces/${params.buildingId}/submissions/${submissionId}`
    );
  }
  return submissionId;
}

export async function sparkUpdateSubmissionStatus(
  buildingId: string,
  submissionId: string,
  status: 'قيد المراجعة' | 'بانتظار الاعتماد الثاني' | 'معتمد' | 'مرفوض',
  rejectionReason?: string,
  dualControlMeta?: {
    firstApprovedByUid?: string;
    firstApprovedByRole?: string;
    firstApprovedByName?: string;
    firstApprovedAt?: string;
    secondApprovedByUid?: string;
    secondApprovedByRole?: string;
    secondApprovedByName?: string;
    secondApprovedAt?: string;
  }
): Promise<void> {
  const target = await resolveWorkspaceTarget(buildingId);
  const updateData: Record<string, unknown> = { status };
  if (rejectionReason) {
    updateData.rejectionReason = rejectionReason.trim().slice(0, 300);
  }
  if (dualControlMeta) {
    if (dualControlMeta.firstApprovedByUid) {
      updateData.firstApprovedByUid = dualControlMeta.firstApprovedByUid;
    }
    if (dualControlMeta.firstApprovedByRole) {
      updateData.firstApprovedByRole = dualControlMeta.firstApprovedByRole.slice(0, 60);
    }
    if (dualControlMeta.firstApprovedByName) {
      updateData.firstApprovedByName = dualControlMeta.firstApprovedByName.slice(0, 120);
    }
    if (dualControlMeta.firstApprovedAt) {
      updateData.firstApprovedAt = dualControlMeta.firstApprovedAt.slice(0, 40);
    }
    if (dualControlMeta.secondApprovedByUid) {
      updateData.secondApprovedByUid = dualControlMeta.secondApprovedByUid;
    }
    if (dualControlMeta.secondApprovedByRole) {
      updateData.secondApprovedByRole = dualControlMeta.secondApprovedByRole.slice(0, 60);
    }
    if (dualControlMeta.secondApprovedByName) {
      updateData.secondApprovedByName = dualControlMeta.secondApprovedByName.slice(0, 120);
    }
    if (dualControlMeta.secondApprovedAt) {
      updateData.secondApprovedAt = dualControlMeta.secondApprovedAt.slice(0, 40);
    }
  }
  try {
    await withTimeout(
      updateDoc(doc(target.db, 'workspaces', buildingId, 'submissions', submissionId), updateData),
      15000
    );
  } catch (error) {
    handleFirestoreError(
      target.auth,
      error,
      OperationType.UPDATE,
      `workspaces/${buildingId}/submissions/${submissionId}`
    );
  }
}

export async function sparkCreateTicket(params: {
  buildingId: string;
  ticketCode: string;
  title: string;
  area: string;
  priority: MaintenanceTicket['priority'];
  reportedBy: string;
  estimatedCostEgp: number;
  photoDataUrl?: string;
  assignedTo?: string;
}): Promise<void> {
  const target = await resolveWorkspaceTarget(params.buildingId);
  const uid = target.uid;
  const ticketId = `tk_${Date.now().toString(36)}`;
  const docData: Record<string, unknown> = {
    ticketId,
    ticketCode: params.ticketCode.slice(0, 32),
    title: params.title.trim().slice(0, 160),
    area: params.area.trim().slice(0, 100),
    priority: params.priority,
    status: 'مفتوحة',
    reportedBy: params.reportedBy.trim().slice(0, 120),
    reportedByUid: uid,
    reportedAt: getTodayIsoDate(),
    estimatedCostEgp: Math.max(0, Number(params.estimatedCostEgp) || 0),
    createdAt: serverTimestamp(),
  };
  if (params.photoDataUrl) {
    docData.photoDataUrl = params.photoDataUrl.slice(0, 350000);
  }
  if (params.assignedTo?.trim()) {
    docData.assignedTo = params.assignedTo.trim().slice(0, 120);
  }
  try {
    await withTimeout(
      setDoc(doc(target.db, 'workspaces', params.buildingId, 'tickets', ticketId), docData),
      15000
    );
  } catch (error) {
    handleFirestoreError(
      target.auth,
      error,
      OperationType.CREATE,
      `workspaces/${params.buildingId}/tickets/${ticketId}`
    );
  }
}

export async function sparkUpdateTicketStatus(
  buildingId: string,
  ticketId: string,
  status: MaintenanceTicket['status']
): Promise<void> {
  const target = await resolveWorkspaceTarget(buildingId);
  const today = getTodayIsoDate();
  const patch: Record<string, unknown> = {
    status,
    updatedAt: today,
    closedAt: status === 'مغلقة' ? today : '',
  };
  try {
    await withTimeout(
      updateDoc(doc(target.db, 'workspaces', buildingId, 'tickets', ticketId), patch),
      15000
    );
  } catch (error) {
    handleFirestoreError(
      target.auth,
      error,
      OperationType.UPDATE,
      `workspaces/${buildingId}/tickets/${ticketId}`
    );
  }
}

export async function sparkUpdateTicket(
  buildingId: string,
  ticketId: string,
  patch: Partial<
    Pick<
      MaintenanceTicket,
      'title' | 'area' | 'priority' | 'status' | 'estimatedCostEgp' | 'assignedTo' | 'photoDataUrl' | 'closedAt'
    >
  >
): Promise<void> {
  const target = await resolveWorkspaceTarget(buildingId);
  const today = getTodayIsoDate();
  const cleanPatch: Record<string, unknown> = { updatedAt: today };
  if (patch.title !== undefined) cleanPatch.title = patch.title.trim().slice(0, 160);
  if (patch.area !== undefined) cleanPatch.area = patch.area.trim().slice(0, 100);
  if (patch.priority !== undefined) cleanPatch.priority = patch.priority;
  if (patch.status !== undefined) {
    cleanPatch.status = patch.status;
    cleanPatch.closedAt = patch.status === 'مغلقة' ? patch.closedAt || today : '';
  }
  if (patch.estimatedCostEgp !== undefined) {
    cleanPatch.estimatedCostEgp = Math.max(0, Number(patch.estimatedCostEgp) || 0);
  }
  if (patch.assignedTo !== undefined) {
    cleanPatch.assignedTo = patch.assignedTo.trim().slice(0, 120);
  }
  if (patch.photoDataUrl !== undefined) {
    cleanPatch.photoDataUrl = patch.photoDataUrl.slice(0, 350000);
  }
  try {
    await withTimeout(
      updateDoc(doc(target.db, 'workspaces', buildingId, 'tickets', ticketId), cleanPatch),
      15000
    );
  } catch (error) {
    handleFirestoreError(
      target.auth,
      error,
      OperationType.UPDATE,
      `workspaces/${buildingId}/tickets/${ticketId}`
    );
  }
}

export async function sparkDeleteTicket(buildingId: string, ticketId: string): Promise<void> {
  const target = await resolveWorkspaceTarget(buildingId);
  try {
    await withTimeout(deleteDoc(doc(target.db, 'workspaces', buildingId, 'tickets', ticketId)), 15000);
  } catch (error) {
    handleFirestoreError(
      target.auth,
      error,
      OperationType.DELETE,
      `workspaces/${buildingId}/tickets/${ticketId}`
    );
  }
}

export async function sparkDeleteInvite(buildingId: string, inviteCode: string): Promise<void> {
  const target = await resolveWorkspaceTarget(buildingId);
  try {
    await withTimeout(deleteDoc(doc(target.db, 'workspaces', buildingId, 'invites', inviteCode)), 15000);
    // Also clean up zero-PII public invite lookup if present
    await deleteDoc(
      doc(target.db, 'publicInviteLookup', publicInviteLookupId(buildingId, inviteCode))
    ).catch(() => {});
  } catch (error) {
    handleFirestoreError(
      target.auth,
      error,
      OperationType.DELETE,
      `workspaces/${buildingId}/invites/${inviteCode}`
    );
  }
}

export async function sparkDeleteSubmission(buildingId: string, submissionId: string): Promise<void> {
  const target = await resolveWorkspaceTarget(buildingId);
  try {
    await withTimeout(
      deleteDoc(doc(target.db, 'workspaces', buildingId, 'submissions', submissionId)),
      15000
    );
  } catch (error) {
    handleFirestoreError(
      target.auth,
      error,
      OperationType.DELETE,
      `workspaces/${buildingId}/submissions/${submissionId}`
    );
  }
}

export async function sparkCreateInvite(params: {
  buildingId: string;
  buildingName: string;
  role: string;
  unitCode: string;
  expiresAt: string;
  note: string;
}): Promise<string> {
  const target = await resolveWorkspaceTarget(params.buildingId);
  const uid = target.uid;
  const rand = Math.floor(100000 + Math.random() * 900000);
  const code = `MK-${getTodayIsoDate().slice(0, 4)}-${rand}`;
  const backendRole = mapUiRoleToBackendRole(params.role);
  const cleanBuildingName = params.buildingName.slice(0, 140);
  const cleanUnitCode = (params.unitCode || 'عام').slice(0, 32);
  const cleanExpiresAt = params.expiresAt || getTodayIsoDate();
  const lookupId = publicInviteLookupId(params.buildingId, code);

  const batch = writeBatch(target.db);
  batch.set(doc(target.db, 'workspaces', params.buildingId, 'invites', code), {
    code,
    buildingId: params.buildingId,
    buildingName: cleanBuildingName,
    role: backendRole,
    unitCode: cleanUnitCode,
    note: (params.note || '').slice(0, 200),
    status: 'active',
    expiresAt: cleanExpiresAt,
    createdByUid: uid,
    createdAt: serverTimestamp(),
  });
  // Zero-PII public lookup records so invite links verify BEFORE Google sign-in
  batch.set(
    doc(target.db, 'publicBuildingLookup', params.buildingId),
    {
      buildingId: params.buildingId,
      buildingName: cleanBuildingName,
      active: true,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  batch.set(doc(target.db, 'publicInviteLookup', lookupId), {
    buildingId: params.buildingId,
    buildingName: cleanBuildingName,
    code,
    role: backendRole,
    unitCode: cleanUnitCode,
    status: 'active',
    expiresAt: cleanExpiresAt,
    updatedAt: serverTimestamp(),
  });

  try {
    await withTimeout(batch.commit(), 15000);
    syncedPublicBuildings.add(params.buildingId);
    syncedPublicInvites.add(lookupId);
  } catch (error) {
    handleFirestoreError(
      target.auth,
      error,
      OperationType.CREATE,
      `workspaces/${params.buildingId}/invites/${code}`
    );
  }
  return code;
}

export type InviteValidationReason =
  | 'valid'
  | 'building_not_found'
  | 'code_not_found'
  | 'code_used'
  | 'code_expired'
  | 'invalid_format'
  | 'network_error';

export interface SparkInvitePreview {
  buildingId: string;
  buildingName: string;
  unitCode: string;
  roleLabel: DemoRole;
  inviteeName: string;
  expiresAt: string;
  status: 'active' | 'used' | 'expired';
  alreadyMember: boolean;
}

/**
 * Verifies building existence and invite validity BEFORE any Google sign-in
 * using zero-PII public lookup documents (with authenticated fallback for legacy invites).
 * Returns 4 distinct, unambiguous failure states:
 *   building_not_found | code_not_found | code_used | code_expired
 */
export async function sparkPreviewInvite(params: {
  buildingId: string;
  inviteCode: string;
  sovereignConfig?: SovereignFirebaseConfig | null;
}): Promise<
  | { ok: true; reason: 'valid'; preview: SparkInvitePreview }
  | { ok: false; reason: Exclude<InviteValidationReason, 'valid'>; error: string; preview?: SparkInvitePreview }
> {
  const cleanBuildingId = params.buildingId.trim();
  const cleanCode = params.inviteCode.trim().toUpperCase();
  if (!cleanBuildingId || !cleanCode) {
    return {
      ok: false,
      reason: 'invalid_format',
      error: 'أدخل رقم العمارة وكود الدعوة للتحقق.',
    };
  }
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(cleanBuildingId)) {
    return {
      ok: false,
      reason: 'building_not_found',
      error: `العمارة غير موجودة — رقم العمارة (${cleanBuildingId}) غير صالح.`,
    };
  }
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(cleanCode)) {
    return {
      ok: false,
      reason: 'code_not_found',
      error: `كود الدعوة (${cleanCode}) غير صالح أو غير موجود.`,
    };
  }

  try {
    let db: Firestore;
    let signedInUid: string | null = null;

    if (params.sovereignConfig) {
      const handle = getOrCreateSovereignApp(params.sovereignConfig);
      db = handle.db;
      signedInUid = handle.auth.currentUser?.uid ?? null;
    } else {
      const hubSdk = await ensureHubReady();
      if (!hubSdk) {
        return {
          ok: false,
          reason: 'network_error',
          error: 'تعذر الاتصال بخدمة التحقق من الدعوة حالياً. تحقق من الاتصال بالإنترنت.',
        };
      }
      db = hubSdk.db;
      signedInUid = hubSdk.auth.currentUser?.uid ?? null;
    }

    const lookupId = publicInviteLookupId(cleanBuildingId, cleanCode);
    const [bldgSnap, publicInvSnap] = await withTimeout(
      Promise.all([
        getDoc(doc(db, 'publicBuildingLookup', cleanBuildingId)),
        getDoc(doc(db, 'publicInviteLookup', lookupId)),
      ]),
      12000
    );

    // Optional authenticated read for alreadyMember check & legacy invite fallback
    let alreadyMember = false;
    let legacyInvData: Record<string, unknown> | null = null;
    if (signedInUid) {
      try {
        const [memberSnap, legacyInvSnap] = await withTimeout(
          Promise.all([
            getDoc(doc(db, 'workspaces', cleanBuildingId, 'members', signedInUid)),
            publicInvSnap.exists()
              ? Promise.resolve(null)
              : getDoc(doc(db, 'workspaces', cleanBuildingId, 'invites', cleanCode)),
          ]),
          10000
        );
        alreadyMember =
          memberSnap.exists() && String(memberSnap.data()?.status ?? '') === 'active';
        if (legacyInvSnap && legacyInvSnap.exists()) {
          legacyInvData = legacyInvSnap.data() as Record<string, unknown>;
        }
      } catch {
        // Non-fatal; rely on public lookup results
      }
    }

    const invData = publicInvSnap.exists()
      ? (publicInvSnap.data() as Record<string, unknown>)
      : legacyInvData;

    // 1. Neither building nor invite exists -> Building does not exist
    if (!bldgSnap.exists() && !invData) {
      return {
        ok: false,
        reason: 'building_not_found',
        error: `العمارة غير موجودة — رقم العمارة (${cleanBuildingId}) غير مسجل في النظام.`,
      };
    }

    // 2. Building exists, but invite code does not exist
    if (!invData) {
      const bName = String(bldgSnap.data()?.buildingName ?? cleanBuildingId);
      return {
        ok: false,
        reason: 'code_not_found',
        error: `كود الدعوة (${cleanCode}) غير موجود في عمارة «${bName}». تأكد من الكود المرسل لك من رئيس الاتحاد.`,
      };
    }

    const buildingName = String(invData.buildingName ?? bldgSnap.data()?.buildingName ?? cleanBuildingId);
    const unitCode = String(invData.unitCode ?? 'عام');
    const roleLabel = mapBackendRoleToUiRole(String(invData.role ?? 'owner'));
    const expiresAt = String(invData.expiresAt ?? '');
    const rawStatus = String(invData.status ?? 'active');
    const isExpired = Boolean(expiresAt && expiresAt < getTodayIsoDate());

    const status: SparkInvitePreview['status'] =
      rawStatus !== 'active' ? 'used' : isExpired ? 'expired' : 'active';

    const preview: SparkInvitePreview = {
      buildingId: cleanBuildingId,
      buildingName,
      unitCode,
      roleLabel,
      inviteeName: '',
      expiresAt,
      status,
      alreadyMember,
    };

    // 3. Invite code already consumed / revoked (unless user is already an active member)
    if (status === 'used' && !alreadyMember) {
      return {
        ok: false,
        reason: 'code_used',
        error: `كود الدعوة (${cleanCode}) لعمارة «${buildingName}» مستهلك مسبقاً أو تم إلغاؤه ولا يمكن استخدامه مرة أخرى.`,
        preview,
      };
    }

    // 4. Invite code expired
    if (status === 'expired' && !alreadyMember) {
      return {
        ok: false,
        reason: 'code_expired',
        error: `انتهت صلاحية كود الدعوة (${cleanCode}) بتاريخ ${expiresAt}. اطلب من رئيس اتحاد الملاك إصدار دعوة جديدة.`,
        preview,
      };
    }

    // 5. Verified valid & active!
    return {
      ok: true,
      reason: 'valid',
      preview,
    };
  } catch (error) {
    return {
      ok: false,
      reason: 'network_error',
      error: translateFirebaseError(
        error,
        'تعذر الاتصال للتحقق من رابط الدعوة حالياً. تأكد من الاتصال بالإنترنت ثم أعد المحاولة.'
      ),
    };
  }
}

export async function sparkRedeemInvite(params: {
  buildingId: string;
  inviteCode: string;
  user: HubUserProfile;
  sovereignConfig?: SovereignFirebaseConfig | null;
}): Promise<
  | {
      ok: true;
      buildingName: string;
      role: DemoRole;
      unitCode: string;
      alreadyMember?: boolean;
      link: HubBuildingLink;
    }
  | { ok: false; error: string }
> {
  const cleanBuildingId = params.buildingId.trim();
  const cleanCode = params.inviteCode.trim().toUpperCase();

  if (!cleanBuildingId) {
    return { ok: false, error: 'يرجى إدخال رقم العمارة (مثال: BLD-...).' };
  }
  if (!cleanCode) {
    return { ok: false, error: 'يرجى إدخال كود الدعوة.' };
  }
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(cleanBuildingId)) {
    return { ok: false, error: 'صيغة رقم العمارة غير صالحة. تحقق من الرقم المرسل في الدعوة.' };
  }
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(cleanCode)) {
    return { ok: false, error: 'صيغة كود الدعوة غير صالحة.' };
  }

  try {
    const target = await resolveWorkspaceTarget(cleanBuildingId, params.sovereignConfig);
    const uid = target.uid;

    // 1. Check invite & existing membership upfront so we never crash on batch.set update rules
    const inviteRef = doc(target.db, 'workspaces', cleanBuildingId, 'invites', cleanCode);
    const memberRef = doc(target.db, 'workspaces', cleanBuildingId, 'members', uid);

    const [inviteSnap, memberSnap] = await withTimeout(
      Promise.all([getDoc(inviteRef), getDoc(memberRef)]),
      15000
    );

    // If user is already an active member of this building (e.g., president testing their own link
    // or a neighbor clicking the link a second time), open the building cleanly without burning the invite
    if (memberSnap.exists()) {
      const mData = memberSnap.data() as {
        role?: string;
        status?: string;
        unitSummary?: string;
      };
      if (mData.status === 'active') {
        const invName = inviteSnap.exists()
          ? String((inviteSnap.data() as { buildingName?: string }).buildingName ?? '')
          : '';
        let resolvedName = invName;
        if (!resolvedName) {
          try {
            const wsSnap = await getDoc(doc(target.db, 'workspaces', cleanBuildingId));
            resolvedName = wsSnap.exists()
              ? String((wsSnap.data() as { name?: string }).name ?? cleanBuildingId)
              : cleanBuildingId;
          } catch {
            resolvedName = cleanBuildingId;
          }
        }
        const existingRole = String(mData.role ?? 'owner');
        const link: HubBuildingLink = {
          buildingId: cleanBuildingId,
          buildingName: resolvedName,
          roleHint: existingRole,
          status: 'active',
          mode: 'spark-live',
          ...(target.sovereignConfig
            ? {
                sovereignProjectId: target.sovereignConfig.projectId,
                sovereignConfig: stripUndefined(target.sovereignConfig),
              }
            : {}),
          linkedAt: new Date().toISOString(),
        };
        try {
          await setDoc(
            doc(target.hubDb, 'users', target.hubUid, 'buildingLinks', cleanBuildingId),
            stripUndefined(link),
            { merge: true }
          );
        } catch {
          // Ignore if link already present
        }
        return {
          ok: true,
          alreadyMember: true,
          buildingName: resolvedName,
          role: mapBackendRoleToUiRole(existingRole),
          unitCode: String(mData.unitSummary ?? ''),
          link,
        };
      }
      return {
        ok: false,
        error: 'عضويتك في هذه العمارة موقوفة حالياً. تواصل مع رئيس اتحاد الملاك لإعادة تفعيلها.',
      };
    }

    if (!inviteSnap.exists()) {
      return {
        ok: false,
        error: 'كود الدعوة غير صحيح أو رقم العمارة غير موجود. راجع الدعوة وأعد المحاولة.',
      };
    }
    const inv = inviteSnap.data() as {
      buildingName?: string;
      role?: string;
      unitCode?: string;
      note?: string;
      status?: string;
      expiresAt?: string;
    };
    if (inv.status !== 'active') {
      return {
        ok: false,
        error: 'تم استخدام كود الدعوة هذا مسبقًا أو تم إلغاؤه ولا يمكن استخدامه مرة أخرى.',
      };
    }
    if (inv.expiresAt && inv.expiresAt < getTodayIsoDate()) {
      return {
        ok: false,
        error: 'انتهت صلاحية كود الدعوة هذا. اطلب من رئيس اتحاد الملاك إنشاء دعوة جديدة.',
      };
    }

    const backendRole = String(inv.role ?? 'owner');
    const buildingName = String(inv.buildingName ?? cleanBuildingId);
    const unitCode = String(inv.unitCode || 'غير محدد').slice(0, 120);
    const inviteeNote = String(inv.note ?? '').trim().slice(0, 120);

    // Strictly use the signed-in Google account's displayName (falling back to email) — NEVER the invite note
    const realAccountEmail = (
      target.auth.currentUser?.email?.trim() ||
      params.user.email?.trim() ||
      ''
    ).slice(0, 254);
    const realAccountName = (
      target.auth.currentUser?.displayName?.trim() ||
      params.user.displayName?.trim() ||
      realAccountEmail ||
      'عضو'
    ).slice(0, 120);

    const link: HubBuildingLink = {
      buildingId: cleanBuildingId,
      buildingName,
      roleHint: backendRole,
      status: 'active',
      mode: 'spark-live',
      ...(target.sovereignConfig
        ? {
            sovereignProjectId: target.sovereignConfig.projectId,
            sovereignConfig: stripUndefined(target.sovereignConfig),
          }
        : {}),
      linkedAt: new Date().toISOString(),
    };

    // Check if zero-PII publicInviteLookup exists so we update it atomically without failing legacy invites
    const publicInvRef = doc(
      target.db,
      'publicInviteLookup',
      publicInviteLookupId(cleanBuildingId, cleanCode)
    );
    let hasPublicInvDoc = false;
    try {
      const pubSnap = await withTimeout(getDoc(publicInvRef), 6000);
      hasPublicInvDoc = pubSnap.exists() && String(pubSnap.data()?.status ?? '') === 'active';
    } catch {
      hasPublicInvDoc = false;
    }

    const batch = writeBatch(target.db);
    batch.set(memberRef, {
      uid,
      name: realAccountName,
      ...(inviteeNote ? { inviteeName: inviteeNote } : {}),
      email: realAccountEmail,
      role: backendRole,
      unitSummary: unitCode,
      status: 'active',
      inviteCode: cleanCode,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    // Mark invite consumed atomically (single-use enforcement)
    batch.update(inviteRef, {
      status: 'used',
      usedByUid: uid,
      usedAt: serverTimestamp(),
    });
    if (hasPublicInvDoc) {
      batch.update(publicInvRef, {
        status: 'used',
        updatedAt: serverTimestamp(),
      });
    }
    if (!target.sovereignConfig) {
      batch.set(
        doc(target.db, 'users', target.hubUid, 'buildingLinks', cleanBuildingId),
        stripUndefined(link)
      );
    }
    await withTimeout(batch.commit(), 15000);

    if (target.sovereignConfig) {
      registerBuildingSovereignConfig(cleanBuildingId, target.sovereignConfig);
      try {
        await setDoc(
          doc(target.hubDb, 'users', target.hubUid, 'buildingLinks', cleanBuildingId),
          stripUndefined(link)
        );
      } catch {
        // Non-fatal if hub link sync is skipped
      }
    }

    return {
      ok: true,
      buildingName,
      role: mapBackendRoleToUiRole(backendRole),
      unitCode,
      link,
    };
  } catch (error) {
    return {
      ok: false,
      error: translateFirebaseError(
        error,
        'تعذر تفعيل الدعوة حالياً. تأكد من صحة رقم العمارة وكود الدعوة ثم أعد المحاولة.'
      ),
    };
  }
}

export async function sparkRenameWorkspace(
  buildingId: string,
  _hubUid: string,
  newName: string
): Promise<void> {
  const target = await resolveWorkspaceTarget(buildingId);
  const cleanName = newName.trim().slice(0, 140);
  if (cleanName.length < 2) {
    throw new Error('يجب أن لا يقل اسم العمارة عن حرفين.');
  }
  const batch = writeBatch(target.db);
  batch.update(doc(target.db, 'workspaces', buildingId), {
    name: cleanName,
    updatedAt: serverTimestamp(),
  });
  if (!target.sovereignConfig) {
    batch.update(doc(target.db, 'users', target.hubUid, 'buildingLinks', buildingId), {
      buildingName: cleanName,
    });
  }
  try {
    await withTimeout(batch.commit(), 15000);
    if (target.sovereignConfig) {
      await updateDoc(doc(target.hubDb, 'users', target.hubUid, 'buildingLinks', buildingId), {
        buildingName: cleanName,
      });
    }
  } catch (error) {
    handleFirestoreError(target.auth, error, OperationType.UPDATE, `workspaces/${buildingId}`);
  }
}

export async function sparkArchiveWorkspaceLink(uid: string, buildingId: string): Promise<void> {
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) return;
  try {
    await deleteDoc(doc(sdk.db, 'users', uid, 'buildingLinks', buildingId));
  } catch (error) {
    handleFirestoreError(
      sdk.auth,
      error,
      OperationType.DELETE,
      `users/${uid}/buildingLinks/${buildingId}`
    );
  }
}

export async function sparkUpdateMember(params: {
  buildingId: string;
  memberUid: string;
  status?: 'active' | 'revoked';
  role?: string;
}): Promise<void> {
  const target = await resolveWorkspaceTarget(params.buildingId);
  const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (params.status) patch.status = params.status;
  if (params.role) patch.role = mapUiRoleToBackendRole(params.role);
  try {
    await withTimeout(
      updateDoc(doc(target.db, 'workspaces', params.buildingId, 'members', params.memberUid), patch),
      15000
    );
  } catch (error) {
    handleFirestoreError(
      target.auth,
      error,
      OperationType.UPDATE,
      `workspaces/${params.buildingId}/members/${params.memberUid}`
    );
  }
}
