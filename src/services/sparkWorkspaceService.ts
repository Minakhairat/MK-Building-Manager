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
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AssessmentRunRecord,
  BudgetLine,
  BuildingData,
  BuildingMembership,
  ChargeItem,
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
import { getTodayIsoDate } from '../utils/calculations';
import { ensureHubReady, type HubUserProfile } from './hubAuthService';
import type { HubBuildingLink } from './hubDirectoryService';
import { OperationType, handleFirestoreError } from './hubFirestoreError';
import { mapBackendRoleToUiRole, validatePaymentProofFile } from './tenantLiveRepository';

/**
 * MK Building Manager — Free Spark Live Firestore Workspace Service
 *
 * Enables 100% real-time live building management on Firebase's FREE Spark tier:
 * - Zero Cloud Functions or billing card required on the Hub project.
 * - Real Google Sign-In, real Firestore persistence, atomic workspace creation,
 *   real invite-code redemption, and instant Master Gate membership revocation.
 * - Every building stays isolated under `/workspaces/{buildingId}` with strict
 *   role-based Firestore Security Rules.
 */

export type LedgerSectionId =
  | 'units'
  | 'people'
  | 'charges'
  | 'payments'
  | 'expenses'
  | 'operations'
  | 'governance';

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
      return 'manager';
    case 'مستأجر':
    case 'ساكن / مستأجر':
      return 'tenant';
    case 'مالك وحدة':
    case 'مالك شقة':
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
    // PDFs aren't embedded as data URLs on Spark; reference number + notes are persisted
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
}): Promise<{ buildingId: string; link: HubBuildingLink }> {
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) {
    throw new Error('يجب تسجيل الدخول بحساب جوجل أولًا لإنشاء عمارة جديدة.');
  }

  const uid = sdk.auth.currentUser.uid;
  const today = getTodayIsoDate();
  const year = today.slice(0, 4);
  const buildingId = `BLD-${Date.now().toString(36).toUpperCase()}`;

  const linkedAt = new Date().toISOString();
  const link: HubBuildingLink = {
    buildingId,
    buildingName: params.name.trim().slice(0, 140),
    roleHint: 'association_president',
    status: 'active',
    mode: 'spark-live',
    linkedAt,
  };

  const batch = writeBatch(sdk.db);

  batch.set(doc(sdk.db, 'workspaces', buildingId), {
    buildingId,
    ownerUid: uid,
    name: params.name.trim().slice(0, 140),
    district: (params.district.trim() || 'الحي السكني').slice(0, 100),
    city: params.city.trim().slice(0, 100),
    address: (params.address.trim() || `${params.city.trim()} — ${params.district.trim() || params.name.trim()}`).slice(0, 240),
    associationName: params.associationName.trim().slice(0, 160),
    totalFloors: Math.max(1, Math.min(200, Math.round(Number(params.totalFloors) || 6))),
    builtYear: Number(year) || 2024,
    currency: 'EGP',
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

  batch.set(doc(sdk.db, 'workspaces', buildingId, 'members', uid), {
    uid,
    name: params.user.displayName.slice(0, 120),
    email: params.user.email.slice(0, 254),
    role: 'association_president',
    unitSummary: 'رئيس الاتحاد',
    status: 'active',
    joinedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(sdk.db, 'users', uid, 'buildingLinks', buildingId), link);

  // B3: New buildings start completely clean with zero pre-seeded units, people, charges, or balances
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
    batch.set(doc(sdk.db, 'workspaces', buildingId, 'ledger', sectionId), {
      sectionId,
      buildingId,
      items,
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(sdk.auth, error, OperationType.WRITE, `workspaces/${buildingId}`);
  }

  return { buildingId, link };
}

export async function subscribeSparkWorkspace(
  buildingId: string,
  uid: string,
  callbacks: {
    onBuildingUpdate: (building: BuildingData, activeRole: DemoRole) => void;
    onRevoked: (reason: string) => void;
    onError: (msg: string) => void;
  }
): Promise<() => void> {
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) {
    throw new Error('يجب تسجيل الدخول بحساب جوجل أولًا.');
  }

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

  // First check caller membership role to scope subcollection queries safely
  const memberSnap = await getDoc(doc(sdk.db, 'workspaces', buildingId, 'members', uid));
  if (!memberSnap.exists()) {
    throw new Error('لا توجد لك عضوية نشطة في هذه العمارة.');
  }
  const initialMember = memberSnap.data() as { role?: string; status?: string };
  if (initialMember.status !== 'active') {
    throw new Error('تم إيقاف عضويتك في هذه العمارة.');
  }

  let currentRole: DemoRole = mapBackendRoleToUiRole(initialMember.role);
  const isBoardOrFinance =
    initialMember.role === 'association_president' ||
    initialMember.role === 'treasurer' ||
    initialMember.role === 'manager';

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
    callbacks.onBuildingUpdate({ ...state }, currentRole);
  };

  // 1. Live self-membership listener (instant revocation lockout)
  unsubs.push(
    onSnapshot(
      doc(sdk.db, 'workspaces', buildingId, 'members', uid),
      (snap) => {
        if (!snap.exists() || snap.data()?.status !== 'active') {
          disposeAll();
          callbacks.onRevoked('تم إيقاف صلاحيتك في هذه العمارة بواسطة الإدارة وأُغلقت الجلسة فورًا.');
          return;
        }
        currentRole = mapBackendRoleToUiRole(String(snap.data()?.role ?? 'owner'));
        emit();
      },
      (err) => {
        disposeAll();
        callbacks.onError(err.message);
      }
    )
  );

  // 2. Workspace root metadata
  unsubs.push(
    onSnapshot(
      doc(sdk.db, 'workspaces', buildingId),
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
        state.currency = 'EGP';
        state.defaultAllocationMethod = (d.defaultAllocationMethod ?? 'equal') as BuildingData['defaultAllocationMethod'];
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
      (err) => callbacks.onError(err.message)
    )
  );

  // 3. Ledger sections — strictly scoped by role to match Firestore Security Rules
  const isTenantRole = initialMember.role === 'tenant';
  const allowedLedgerSections: LedgerSectionId[] = isBoardOrFinance
    ? ['units', 'people', 'charges', 'payments', 'expenses', 'operations', 'governance']
    : isTenantRole
      ? ['units', 'people', 'charges', 'payments']
      : ['units', 'people', 'charges', 'payments', 'governance'];

  for (const secId of allowedLedgerSections) {
    unsubs.push(
      onSnapshot(
        doc(sdk.db, 'workspaces', buildingId, 'ledger', secId),
        (docSnap) => {
          if (!docSnap.exists()) return;
          const d = docSnap.data() as { sectionId?: LedgerSectionId; items?: Array<Record<string, unknown>> };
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
        (err) => callbacks.onError(err.message)
      )
    );
  }

  // 4. Members subcollection (board & finance only — matches PII-isolated Security Rules)
  if (isBoardOrFinance) {
    unsubs.push(
      onSnapshot(
        query(collection(sdk.db, 'workspaces', buildingId, 'members'), limit(200)),
        (snap) => {
          state.memberships = snap.docs.map((d): BuildingMembership => {
            const m = d.data();
            const roleLabel = mapBackendRoleToUiRole(String(m.role ?? 'owner'));
            return {
              id: d.id,
              name: String(m.name ?? 'عضو'),
              role: roleLabel as BuildingMembership['role'],
              unitSummary: String(m.unitSummary ?? '—'),
              status: m.status === 'active' ? 'نشط' : 'موقوف',
            };
          });
          emit();
        },
        (err) => callbacks.onError(err.message)
      )
    );
  }

  // 5. Invitations (Board & Finance oversight access)
  if (isBoardOrFinance) {
    unsubs.push(
      onSnapshot(
        query(collection(sdk.db, 'workspaces', buildingId, 'invites'), limit(100)),
        (snap) => {
          state.invitations = snap.docs.map((d): Invitation => {
            const inv = d.data();
            const statusMap: Record<string, Invitation['status']> = {
              active: 'نشطة',
              used: 'مستخدمة',
              revoked: 'مستخدمة',
            };
            const invRoleMap: Record<string, Invitation['role']> = {
              tenant: 'مستأجر',
              manager: 'عضو مجلس',
              treasurer: 'عضو مجلس',
              association_president: 'عضو مجلس',
              owner: 'مالك',
            };
            return {
              id: d.id,
              code: String(inv.code ?? d.id),
              inviteeName: String(inv.note || 'عضو مدعو'),
              phone: '',
              role: invRoleMap[String(inv.role ?? 'owner')] ?? 'مالك',
              unitCode: String(inv.unitCode ?? ''),
              expiresAt: String(inv.expiresAt ?? today),
              status: statusMap[String(inv.status)] ?? 'نشطة',
              usedByUid: inv.usedByUid ? String(inv.usedByUid) : undefined,
            };
          });
          emit();
        },
        (err) => callbacks.onError(err.message)
      )
    );
  }

  // 6. Payment Submissions (scoped by role to match Security Rules)
  const subQuery = isBoardOrFinance
    ? query(collection(sdk.db, 'workspaces', buildingId, 'submissions'), limit(200))
    : query(
        collection(sdk.db, 'workspaces', buildingId, 'submissions'),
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
            proofPreviewDataUrl: s.proofPreviewDataUrl ? String(s.proofPreviewDataUrl) : undefined,
          };
        });
        emit();
      },
      (err) => callbacks.onError(err.message)
    )
  );

  // 7. Maintenance Tickets (scoped by role to match Security Rules)
  const ticketQuery = isBoardOrFinance
    ? query(collection(sdk.db, 'workspaces', buildingId, 'tickets'), limit(200))
    : query(
        collection(sdk.db, 'workspaces', buildingId, 'tickets'),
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
      (err) => callbacks.onError(err.message)
    )
  );

  return disposeAll;
}

export async function persistSparkBuildingChanges(
  building: BuildingData,
  sections: LedgerSectionId[],
  includeRootSettings = false
): Promise<void> {
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) return;
  const uid = sdk.auth.currentUser.uid;
  const batch = writeBatch(sdk.db);

  if (includeRootSettings) {
    batch.update(doc(sdk.db, 'workspaces', building.id), {
      name: building.name.slice(0, 140),
      district: building.district.slice(0, 100),
      city: building.city.slice(0, 100),
      address: building.address.slice(0, 240),
      associationName: building.associationName.slice(0, 160),
      totalFloors: building.totalFloors,
      builtYear: building.builtYear,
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

    batch.update(doc(sdk.db, 'workspaces', building.id, 'ledger', sectionId), {
      items: items.slice(0, 500),
      updatedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(sdk.auth, error, OperationType.UPDATE, `workspaces/${building.id}/ledger`);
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
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) {
    throw new Error('يجب تسجيل الدخول بحساب جوجل أولًا.');
  }
  const uid = sdk.auth.currentUser.uid;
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
    await setDoc(doc(sdk.db, 'workspaces', params.buildingId, 'submissions', submissionId), docData);
  } catch (error) {
    handleFirestoreError(
      sdk.auth,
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
  status: 'قيد المراجعة' | 'معتمد' | 'مرفوض',
  rejectionReason?: string
): Promise<void> {
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) return;
  const updateData: Record<string, unknown> = { status };
  if (rejectionReason) {
    updateData.rejectionReason = rejectionReason.trim().slice(0, 300);
  }
  try {
    await updateDoc(doc(sdk.db, 'workspaces', buildingId, 'submissions', submissionId), updateData);
  } catch (error) {
    handleFirestoreError(
      sdk.auth,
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
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) return;
  const uid = sdk.auth.currentUser.uid;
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
    await setDoc(doc(sdk.db, 'workspaces', params.buildingId, 'tickets', ticketId), docData);
  } catch (error) {
    handleFirestoreError(
      sdk.auth,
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
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) return;
  const today = getTodayIsoDate();
  const patch: Record<string, unknown> = {
    status,
    updatedAt: today,
    closedAt: status === 'مغلقة' ? today : '',
  };
  try {
    await updateDoc(doc(sdk.db, 'workspaces', buildingId, 'tickets', ticketId), patch);
  } catch (error) {
    handleFirestoreError(
      sdk.auth,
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
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) return;
  const today = getTodayIsoDate();
  const cleanPatch: Record<string, unknown> = { updatedAt: today };
  if (patch.title !== undefined) cleanPatch.title = patch.title.trim().slice(0, 160);
  if (patch.area !== undefined) cleanPatch.area = patch.area.trim().slice(0, 100);
  if (patch.priority !== undefined) cleanPatch.priority = patch.priority;
  if (patch.status !== undefined) {
    cleanPatch.status = patch.status;
    cleanPatch.closedAt = patch.status === 'مغلقة' ? (patch.closedAt || today) : '';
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
    await updateDoc(doc(sdk.db, 'workspaces', buildingId, 'tickets', ticketId), cleanPatch);
  } catch (error) {
    handleFirestoreError(
      sdk.auth,
      error,
      OperationType.UPDATE,
      `workspaces/${buildingId}/tickets/${ticketId}`
    );
  }
}

export async function sparkDeleteTicket(buildingId: string, ticketId: string): Promise<void> {
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) return;
  try {
    await deleteDoc(doc(sdk.db, 'workspaces', buildingId, 'tickets', ticketId));
  } catch (error) {
    handleFirestoreError(
      sdk.auth,
      error,
      OperationType.DELETE,
      `workspaces/${buildingId}/tickets/${ticketId}`
    );
  }
}

export async function sparkDeleteInvite(buildingId: string, inviteCode: string): Promise<void> {
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) return;
  try {
    await deleteDoc(doc(sdk.db, 'workspaces', buildingId, 'invites', inviteCode));
  } catch (error) {
    handleFirestoreError(
      sdk.auth,
      error,
      OperationType.DELETE,
      `workspaces/${buildingId}/invites/${inviteCode}`
    );
  }
}

export async function sparkDeleteSubmission(buildingId: string, submissionId: string): Promise<void> {
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) return;
  try {
    await deleteDoc(doc(sdk.db, 'workspaces', buildingId, 'submissions', submissionId));
  } catch (error) {
    handleFirestoreError(
      sdk.auth,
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
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) {
    throw new Error('يجب تسجيل الدخول بحساب جوجل أولًا.');
  }
  const uid = sdk.auth.currentUser.uid;
  const rand = Math.floor(100000 + Math.random() * 900000);
  const code = `MK-${getTodayIsoDate().slice(0, 4)}-${rand}`;
  try {
    await setDoc(doc(sdk.db, 'workspaces', params.buildingId, 'invites', code), {
      code,
      buildingId: params.buildingId,
      buildingName: params.buildingName.slice(0, 140),
      role: mapUiRoleToBackendRole(params.role),
      unitCode: (params.unitCode || 'عام').slice(0, 32),
      note: (params.note || '').slice(0, 200),
      status: 'active',
      expiresAt: params.expiresAt || getTodayIsoDate(),
      createdByUid: uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(
      sdk.auth,
      error,
      OperationType.CREATE,
      `workspaces/${params.buildingId}/invites/${code}`
    );
  }
  return code;
}

export async function sparkRedeemInvite(params: {
  buildingId: string;
  inviteCode: string;
  user: HubUserProfile;
}): Promise<{ ok: true; buildingName: string; role: DemoRole; link: HubBuildingLink } | { ok: false; error: string }> {
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) {
    return { ok: false, error: 'يجب تسجيل الدخول بحساب جوجل أولًا.' };
  }
  const uid = sdk.auth.currentUser.uid;
  const cleanBuildingId = params.buildingId.trim();
  const cleanCode = params.inviteCode.trim().toUpperCase();

  try {
    const inviteRef = doc(sdk.db, 'workspaces', cleanBuildingId, 'invites', cleanCode);
    const inviteSnap = await getDoc(inviteRef);
    if (!inviteSnap.exists()) {
      return { ok: false, error: 'كود الدعوة غير صحيح أو غير موجود في هذه العمارة.' };
    }
    const inv = inviteSnap.data() as {
      buildingName?: string;
      role?: string;
      unitCode?: string;
      status?: string;
      expiresAt?: string;
    };
    if (inv.status !== 'active') {
      return { ok: false, error: 'تم استخدام كود الدعوة هذا مسبقًا أو تم إلغاؤه ولا يمكن إعادة استخدامه.' };
    }
    if (inv.expiresAt && inv.expiresAt < getTodayIsoDate()) {
      return { ok: false, error: 'انتهت صلاحية كود الدعوة هذا. يرجى طلب كود دعوة جديد من الإدارة.' };
    }

    const backendRole = String(inv.role ?? 'owner');
    const buildingName = String(inv.buildingName ?? cleanBuildingId);
    const link: HubBuildingLink = {
      buildingId: cleanBuildingId,
      buildingName,
      roleHint: backendRole,
      status: 'active',
      mode: 'spark-live',
      linkedAt: new Date().toISOString(),
    };

    const batch = writeBatch(sdk.db);
    batch.set(doc(sdk.db, 'workspaces', cleanBuildingId, 'members', uid), {
      uid,
      name: params.user.displayName.slice(0, 120),
      email: params.user.email.slice(0, 254),
      role: backendRole,
      unitSummary: String(inv.unitCode || 'غير محدد').slice(0, 120),
      status: 'active',
      inviteCode: cleanCode,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    // A5: Mark invite consumed with consumer UID & server timestamp (enforced by Firestore rules)
    batch.update(inviteRef, {
      status: 'used',
      usedByUid: uid,
      usedAt: serverTimestamp(),
    });
    batch.set(doc(sdk.db, 'users', uid, 'buildingLinks', cleanBuildingId), link);
    await batch.commit();

    return {
      ok: true,
      buildingName,
      role: mapBackendRoleToUiRole(backendRole),
      link,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'تعذر تفعيل الدعوة.';
    return { ok: false, error: message };
  }
}

export async function sparkRenameWorkspace(
  buildingId: string,
  uid: string,
  newName: string
): Promise<void> {
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) return;
  const cleanName = newName.trim().slice(0, 140);
  if (cleanName.length < 2) {
    throw new Error('يجب أن لا يقل اسم العمارة عن حرفين.');
  }
  const batch = writeBatch(sdk.db);
  batch.update(doc(sdk.db, 'workspaces', buildingId), {
    name: cleanName,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(sdk.db, 'users', uid, 'buildingLinks', buildingId), {
    buildingName: cleanName,
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(sdk.auth, error, OperationType.UPDATE, `workspaces/${buildingId}`);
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
  const sdk = await ensureHubReady();
  if (!sdk || !sdk.auth.currentUser) return;
  const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (params.status) patch.status = params.status;
  if (params.role) patch.role = mapUiRoleToBackendRole(params.role);
  try {
    await updateDoc(doc(sdk.db, 'workspaces', params.buildingId, 'members', params.memberUid), patch);
  } catch (error) {
    handleFirestoreError(
      sdk.auth,
      error,
      OperationType.UPDATE,
      `workspaces/${params.buildingId}/members/${params.memberUid}`
    );
  }
}
