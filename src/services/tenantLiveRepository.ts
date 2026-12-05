import { deleteApp, initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { ref, uploadBytes } from 'firebase/storage';
import type {
  BuildingData,
  ChargeItem,
  DemoRole,
  ExpenseIncomeEntry,
  FinancialAccountId,
  Invitation,
  MaintenanceTicket,
  PaymentSubmission,
  Receipt,
  Unit,
} from '../types';
import { getTodayIsoDate } from '../utils/calculations';
import {
  fetchProtectedAttachmentBlob,
  getConnectedTenantClient,
  globalTenantSessionManager,
  type ConnectedTenantClient,
} from './tenantFirebaseClient';
import type { PublicFirebaseWebConfig } from './tenantSessionManager';

/**
 * MK Building Manager — Sovereign Live Tenant Repository
 *
 * Bridges the UI directly to an active Building's independent Sovereign Blaze Firebase project:
 *  - All Firestore reads run strictly over RAM-only `memoryLocalCache()` listeners.
 *  - Every listener registers with `globalTenantSessionManager` for instant Layer 3 disposal.
 *  - Every financial write goes strictly through Sovereign Cloud Functions v2 with UUID idempotency keys.
 *  - Payment proof images/PDFs enforce MIME & 5 MiB caps matching `storage.rules` and are viewed via `getBlob()` only.
 */

export const ALLOWED_PROOF_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export const MAX_PROOF_FILE_BYTES = 5 * 1024 * 1024; // 5 MiB exact match with firebase/storage.rules

export function validatePaymentProofFile(file: {
  name: string;
  type: string;
  size: number;
}): { ok: true; safeFileName: string } | { ok: false; error: string } {
  if (!ALLOWED_PROOF_MIME_TYPES.has(file.type)) {
    return {
      ok: false,
      error: 'نوع الملف غير مسموح به. يُسمح فقط بصور JPG / PNG / WebP أو ملف PDF.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'الملف المختار فارغ.' };
  }
  if (file.size > MAX_PROOF_FILE_BYTES) {
    return { ok: false, error: 'حجم الملف يتجاوز الحد الأقصى المسموح به (5 ميجابايت).' };
  }
  const baseName = file.name.split(/[\\/]/).pop() ?? 'proof';
  const safeFileName = baseName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'proof.jpg';
  return { ok: true, safeFileName };
}

export function mapBackendRoleToUiRole(backendRole?: string): DemoRole {
  switch (backendRole) {
    case 'association_president':
      return 'رئيس اتحاد الملاك';
    case 'treasurer':
      return 'أمين الصندوق';
    case 'manager':
    case 'auditor':
      return 'عضو مجلس إدارة';
    case 'tenant':
      return 'مستأجر';
    case 'owner':
    default:
      return 'مالك وحدة';
  }
}

export function createIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

interface RawLiveCollections {
  metadata: Record<string, unknown> | null;
  units: Array<Record<string, unknown>>;
  unitCharges: Array<Record<string, unknown>>;
  payments: Array<Record<string, unknown>>;
  paymentSubmissions: Array<Record<string, unknown>>;
  expenses: Array<Record<string, unknown>>;
  financialAccounts: Array<Record<string, unknown>>;
  budgets: Array<Record<string, unknown>>;
  tickets: Array<Record<string, unknown>>;
  invites: Array<Record<string, unknown>>;
  members: Array<Record<string, unknown>>;
}

function mapLiveCollectionsToBuildingData(
  buildingId: string,
  fallbackName: string,
  raw: RawLiveCollections
): BuildingData {
  const meta = raw.metadata ?? {};
  const today = getTodayIsoDate();
  const year = today.slice(0, 4);

  const accMap = new Map<string, number>();
  for (const a of raw.financialAccounts) {
    accMap.set(String(a.code ?? a.accountId ?? ''), Number(a.balanceMinor ?? 0) / 100);
  }

  const units: Unit[] = raw.units.map((u) => ({
    id: String(u.unitId ?? u.id ?? ''),
    code: String(u.unitCode ?? u.unitId ?? ''),
    floor: String(u.floor ?? 'الأول'),
    type: 'سكني',
    areaSqm: Math.round(Number(u.areaMilliSqm ?? 100000) / 1000),
    ownershipSharePct: Number(u.ownershipShareBps ?? 10000) / 100,
    ownerId: String(u.ownerUid ?? 'owner-live'),
    tenantId: u.tenantUid ? String(u.tenantUid) : undefined,
    status:
      u.occupancyStatus === 'leased'
        ? 'مؤجرة'
        : u.occupancyStatus === 'vacant'
          ? 'شاغرة'
          : 'مشغولة بالمالك',
    monthlyBaseDuesEgp: Number(u.monthlyBaseDuesMinor ?? 100000) / 100,
  }));

  const charges: ChargeItem[] = raw.unitCharges
    .filter((c) => c.postingState !== 'posting_in_progress')
    .map((c) => ({
      id: String(c.chargeId ?? ''),
      assessmentRunId: String(c.assessmentId ?? ''),
      unitId: String(c.unitId ?? ''),
      period: String(c.billingPeriod ?? today.slice(0, 7)),
      title: String(c.title ?? `مطالبة ${c.billingPeriod ?? ''}`),
      category: c.liabilityClass === 'owner_only' ? 'تسوية خاصة' : 'اشتراك شهري',
      method: 'equal',
      amountEgp: Number(c.amountMinor ?? 0) / 100,
      amountMinor: Number(c.amountMinor ?? 0),
      dueDate: String(c.dueDate ?? today),
      createdAt: String(c.createdAt ?? today).slice(0, 10),
    }));

  const receipts: Receipt[] = raw.payments.map((p) => ({
    id: String(p.paymentId ?? ''),
    receiptNumber: String(p.receiptNumber ?? ''),
    fiscalYear: String(p.fiscalYear ?? year),
    sequenceNumber: Number(p.receiptSeq ?? 0),
    submissionId: p.submissionId ? String(p.submissionId) : undefined,
    unitId: String(p.unitId ?? ''),
    ownerId: String(p.payerUid ?? 'owner-live'),
    period: String(p.paymentDate ?? today).slice(0, 7),
    amountEgp: Number(p.amountMinor ?? 0) / 100,
    amountMinor: Number(p.amountMinor ?? 0),
    accountId: (p.destinationAccountId === 'cash' ? 'cash' : 'bank') as FinancialAccountId,
    method: p.destinationAccountId === 'cash' ? 'نقدي للصندوق' : 'تحويل بنكي',
    issuedAt: String(p.paymentDate ?? today).slice(0, 10),
    issuedBy: String(p.postedByUid ?? 'أمين الصندوق'),
    reversedByReceiptId: p.reversedByTransactionId ? String(p.reversedByTransactionId) : undefined,
    reversalReason: p.reversalReason ? String(p.reversalReason) : undefined,
    allocationManaged: true,
  }));

  const paymentSubmissions: PaymentSubmission[] = raw.paymentSubmissions.map((s) => {
    const allocs = Array.isArray(s.unitAllocations)
      ? (s.unitAllocations as Array<{ unitId?: string }>)
      : [];
    const statusMap: Record<string, PaymentSubmission['status']> = {
      approved: 'معتمد',
      rejected: 'مرفوض',
    };
    return {
      id: String(s.submissionId ?? ''),
      unitId: String(allocs[0]?.unitId ?? units[0]?.id ?? ''),
      ownerId: String(s.submittedByUid ?? ''),
      period: String(s.transferDate ?? today).slice(0, 7),
      amountEgp: Number(s.totalClaimedMinor ?? 0) / 100,
      amountMinor: Number(s.totalClaimedMinor ?? 0),
      method: s.targetAccountId === 'cash' ? 'نقدي للصندوق' : 'إنستاباي',
      referenceNumber: String(s.transferReference ?? ''),
      submittedAt: String(s.transferDate ?? today),
      status: statusMap[String(s.status ?? '')] ?? 'قيد المراجعة',
      accountId: (s.targetAccountId === 'cash' ? 'cash' : 'bank') as FinancialAccountId,
      notes: s.notes ? String(s.notes) : undefined,
      rejectionReason: s.rejectionReason ? String(s.rejectionReason) : undefined,
    };
  });

  const incomeExpenses: ExpenseIncomeEntry[] = raw.expenses.map((e) => ({
    id: String(e.expenseId ?? ''),
    type: 'مصروف',
    category: String(e.category ?? 'صيانة'),
    description: String(e.description ?? ''),
    amountEgp: Number(e.amountMinor ?? 0) / 100,
    amountMinor: Number(e.amountMinor ?? 0),
    date: String(e.incurredDate ?? today),
    accountId: (e.paymentAccountId === 'cash' || e.paymentAccountId === 'reserve'
      ? e.paymentAccountId
      : 'bank') as FinancialAccountId,
    reference: String(e.expenseId ?? ''),
    status: (e.status as ExpenseIncomeEntry['status']) ?? 'posted_paid',
    createdByRole: mapBackendRoleToUiRole(String(e.createdByRole ?? '')),
    rejectionReason: e.rejectionReason ? String(e.rejectionReason) : undefined,
    reversalReason: e.reversalReason ? String(e.reversalReason) : undefined,
  }));

  const tickets: MaintenanceTicket[] = raw.tickets.map((t) => ({
    id: String(t.ticketId ?? t.id ?? ''),
    ticketCode: String(t.ticketCode ?? t.ticketId ?? 'MNT'),
    title: String(t.title ?? ''),
    unitCode: t.unitCode ? String(t.unitCode) : undefined,
    area: String(t.area ?? 'عام'),
    priority: (t.priority as MaintenanceTicket['priority']) ?? 'متوسطة',
    status:
      t.status === 'closed'
        ? 'مغلقة'
        : t.status === 'in_progress'
          ? 'قيد التنفيذ'
          : 'مفتوحة',
    reportedBy: String(t.reportedBy ?? 'ساكن'),
    createdAt: String(t.createdAt ?? today).slice(0, 10),
    estimatedCostEgp: Number(t.estimatedCostEgp ?? 0),
  }));

  const invitations: Invitation[] = raw.invites.map((i) => ({
    id: String(i.inviteId ?? ''),
    code: String(i.inviteId ?? 'INV'),
    inviteeName: String(i.intendedRole ?? 'عضو جديد'),
    phone: '',
    unitCode: Array.isArray(i.unitIds) && i.unitIds[0] ? String(i.unitIds[0]) : '—',
    role: i.intendedRole === 'tenant' ? 'مستأجر' : 'مالك',
    expiresAt: String(i.expiresAt ?? today).slice(0, 10),
    status: i.status === 'active' ? 'نشطة' : 'مستخدمة',
  }));

  const people = raw.members.map((m) => ({
    id: String(m.globalUid ?? ''),
    name: String(m.fullName ?? 'عضو'),
    role: (m.role === 'tenant' ? 'مستأجر' : 'مالك') as 'مالك' | 'مستأجر',
    phone: String(m.phone ?? ''),
    email: String(m.email ?? ''),
    nationalIdMasked: '••••••••••',
  }));

  const memberships = raw.members.map((m) => ({
    id: String(m.globalUid ?? ''),
    name: String(m.fullName ?? 'عضو'),
    role: mapBackendRoleToUiRole(String(m.role ?? '')),
    unitSummary: '—',
    status: (m.status === 'active' ? 'نشط' : 'موقوف') as 'نشط' | 'موقوف',
  }));

  const expensePolicy = (meta.expenseApprovalPolicy as { enabled?: boolean; dualControlThresholdMinor?: number }) ?? {};

  return {
    id: buildingId,
    name: String(meta.buildingName ?? fallbackName),
    district: String(meta.district ?? ''),
    city: String(meta.city ?? 'مصر'),
    address: String(meta.address ?? ''),
    associationName: String(meta.associationName ?? `اتحاد ملاك ${fallbackName}`),
    totalFloors: Number(meta.totalFloors ?? 6),
    builtYear: Number(meta.builtYear ?? 2024),
    currency: 'EGP',
    defaultAllocationMethod: 'equal',
    receiptPrefix: String(meta.receiptPrefix ?? 'MK'),
    receiptSeqPad: Number(meta.receiptSeqPad ?? 4),
    receiptSequences: { [year]: receipts.length },
    overdraftPolicy: {
      cash: 'block',
      bank: meta.bankOverdraftPolicy === 'warn_with_authorization' ? 'warn_with_authorization' : 'block',
      reserve: 'block',
    },
    expenseApprovalPolicy: {
      enabled: expensePolicy.enabled ?? true,
      dualControlThresholdMinor: expensePolicy.dualControlThresholdMinor ?? 500000,
    },
    autoApplyAdvanceCredits: meta.autoApplyAdvanceCredit !== false,
    openingBalances: {
      cash: accMap.get('1010') ?? 0,
      bank: accMap.get('1020') ?? 0,
      reserve: accMap.get('3020') ?? 0,
    },
    accountMeta: {
      cash: { label: 'الصندوق النقدي', subtitle: 'خزينة العمارة', institution: 'العهدة النقدية' },
      bank: { label: 'الحساب البنكي الجاري', subtitle: 'حساب التحصيل الرسمي', institution: 'الحساب البنكي' },
      reserve: { label: 'حساب الاحتياطي الرأسمالي', subtitle: 'الطوارئ والعمرات', institution: 'صندوق الاحتياطي' },
    },
    people,
    units,
    charges,
    assessmentRuns: [],
    assessmentDrafts: [],
    paymentSubmissions,
    receipts,
    paymentAllocations: [],
    incomeExpenses,
    budgetLines: raw.budgets.map((b) => ({
      id: String(b.budgetId ?? ''),
      fiscalYear: String(b.fiscalYear ?? year),
      category: String(b.category ?? ''),
      plannedMinor: Number(b.plannedMinor ?? 0),
      plannedEgp: Number(b.plannedMinor ?? 0) / 100,
    })),
    auditLog: [],
    tickets,
    suppliers: [],
    inventory: [],
    meetings: [],
    invitations,
    memberships,
  };
}

/**
 * Attaches role-scoped RAM-only Firestore listeners on an active Sovereign Tenant project.
 */
export async function subscribeLiveTenantBuilding(params: {
  client: ConnectedTenantClient;
  fallbackName: string;
  onUpdate: (building: BuildingData, uiRole: DemoRole) => void;
  onError?: (err: Error) => void;
}): Promise<() => void> {
  const { client, fallbackName, onUpdate, onError } = params;
  const memberSnap = await getDoc(doc(client.db, 'members', client.uid));
  const memberData = memberSnap.exists() ? (memberSnap.data() as { role?: string }) : {};
  const backendRole = memberData.role ?? 'owner';
  const uiRole = mapBackendRoleToUiRole(backendRole);
  const isFinanceAdmin = ['association_president', 'treasurer', 'manager', 'auditor'].includes(backendRole);
  const isTenant = backendRole === 'tenant';

  const state: RawLiveCollections = {
    metadata: null,
    units: [],
    unitCharges: [],
    payments: [],
    paymentSubmissions: [],
    expenses: [],
    financialAccounts: [],
    budgets: [],
    tickets: [],
    invites: [],
    members: [],
  };

  const emit = () => {
    onUpdate(mapLiveCollectionsToBuildingData(client.buildingId, fallbackName, state), uiRole);
  };

  const unsubs: Unsubscribe[] = [];
  const track = (u: Unsubscribe) => {
    unsubs.push(u);
    globalTenantSessionManager.registerListener(client.buildingId, u);
  };

  const handleErr = (err: Error) => {
    onError?.(err);
  };

  track(
    onSnapshot(
      doc(client.db, 'system', 'metadata'),
      (snap) => {
        state.metadata = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
        emit();
      },
      handleErr
    )
  );

  track(
    onSnapshot(
      collection(client.db, 'units'),
      (snap) => {
        state.units = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
        emit();
      },
      handleErr
    )
  );

  const subQuery = isFinanceAdmin
    ? collection(client.db, 'paymentSubmissions')
    : query(collection(client.db, 'paymentSubmissions'), where('submittedByUid', '==', client.uid));
  track(
    onSnapshot(
      subQuery,
      (snap) => {
        state.paymentSubmissions = snap.docs.map((d) => d.data() as Record<string, unknown>);
        emit();
      },
      handleErr
    )
  );

  track(
    onSnapshot(
      collection(client.db, 'maintenanceTickets'),
      (snap) => {
        state.tickets = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }));
        emit();
      },
      handleErr
    )
  );

  if (!isTenant) {
    track(
      onSnapshot(
        collection(client.db, 'financialAccounts'),
        (snap) => {
          state.financialAccounts = snap.docs.map((d) => d.data() as Record<string, unknown>);
          emit();
        },
        handleErr
      )
    );
    track(
      onSnapshot(
        collection(client.db, 'expenses'),
        (snap) => {
          state.expenses = snap.docs.map((d) => d.data() as Record<string, unknown>);
          emit();
        },
        handleErr
      )
    );
    track(
      onSnapshot(
        collection(client.db, 'budgets'),
        (snap) => {
          state.budgets = snap.docs.map((d) => d.data() as Record<string, unknown>);
          emit();
        },
        handleErr
      )
    );
  }

  if (isFinanceAdmin) {
    track(
      onSnapshot(
        collection(client.db, 'unitCharges'),
        (snap) => {
          state.unitCharges = snap.docs.map((d) => d.data() as Record<string, unknown>);
          emit();
        },
        handleErr
      )
    );
    track(
      onSnapshot(
        collection(client.db, 'payments'),
        (snap) => {
          state.payments = snap.docs.map((d) => d.data() as Record<string, unknown>);
          emit();
        },
        handleErr
      )
    );
    track(
      onSnapshot(
        collection(client.db, 'members'),
        (snap) => {
          state.members = snap.docs.map((d) => d.data() as Record<string, unknown>);
          emit();
        },
        handleErr
      )
    );
    track(
      onSnapshot(
        collection(client.db, 'invites'),
        (snap) => {
          state.invites = snap.docs.map((d) => d.data() as Record<string, unknown>);
          emit();
        },
        handleErr
      )
    );
  }

  return () => {
    for (const u of unsubs) {
      try {
        u();
      } catch {
        // Ignore
      }
    }
  };
}

function requireClient(buildingId: string): ConnectedTenantClient {
  const client = getConnectedTenantClient(buildingId);
  if (!client) {
    throw new Error('لا يوجد اتصال نشط بقاعدة بيانات العمارة.');
  }
  return client;
}

/**
 * Live Payment Proof Submission (Uploads optional image/PDF to Storage + writes validated Firestore doc).
 */
export async function liveSubmitPaymentProof(params: {
  buildingId: string;
  unitId: string;
  amountEgp: number;
  targetAccountId: 'cash' | 'bank';
  transferReference: string;
  transferDate: string;
  notes?: string;
  proofFile?: File | null;
}): Promise<{ ok: true; submissionId: string } | { ok: false; error: string }> {
  try {
    const client = requireClient(params.buildingId);
    const submissionId = createIdempotencyKey('sub');
    const claimedMinor = Math.round(params.amountEgp * 100);
    if (!Number.isSafeInteger(claimedMinor) || claimedMinor <= 0) {
      return { ok: false, error: 'يجب إدخال مبلغ صحيح أكبر من صفر.' };
    }

    let proofStoragePath: string | undefined;
    if (params.proofFile) {
      const check = validatePaymentProofFile(params.proofFile);
      if (!check.ok) return { ok: false, error: check.error };
      proofStoragePath = `payment-proofs/${submissionId}/${check.safeFileName}`;
      await uploadBytes(ref(client.storage, proofStoragePath), params.proofFile, {
        contentType: params.proofFile.type,
      });
    }

    const docPayload: Record<string, unknown> = {
      submissionId,
      submittedByUid: client.uid,
      unitAllocations: [{ unitId: params.unitId, claimedMinor }],
      totalClaimedMinor: claimedMinor,
      targetAccountId: params.targetAccountId,
      transferReference: params.transferReference.trim().slice(0, 120),
      transferDate: params.transferDate,
      status: 'submitted',
      createdAt: new Date().toISOString(),
    };
    if (proofStoragePath) docPayload.proofStoragePath = proofStoragePath;
    if (params.notes?.trim()) docPayload.notes = params.notes.trim().slice(0, 300);

    await setDoc(doc(client.db, 'paymentSubmissions', submissionId), docPayload);
    return { ok: true, submissionId };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'تعذر إرسال إثبات السداد.',
    };
  }
}

export async function liveLoadProtectedProof(buildingId: string, storagePath: string) {
  return fetchProtectedAttachmentBlob(buildingId, storagePath);
}

export async function liveCreateMaintenanceTicket(params: {
  buildingId: string;
  title: string;
  area: string;
  priority: 'عاجلة' | 'متوسطة' | 'عادية';
  unitId?: string;
  estimatedCostEgp: number;
  reportedBy: string;
}): Promise<{ ok: true; ticketId: string } | { ok: false; error: string }> {
  try {
    const client = requireClient(params.buildingId);
    const ticketId = createIdempotencyKey('mnt');
    await setDoc(doc(client.db, 'maintenanceTickets', ticketId), {
      ticketId,
      ticketCode: `MNT-${Date.now().toString().slice(-4)}`,
      title: params.title.trim(),
      area: params.area.trim(),
      priority: params.priority,
      status: 'open',
      createdByUid: client.uid,
      unitId: params.unitId ?? null,
      reportedBy: params.reportedBy,
      estimatedCostEgp: params.estimatedCostEgp,
      createdAt: new Date().toISOString(),
    });
    return { ok: true, ticketId };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'تعذر حفظ بلاغ الصيانة.' };
  }
}

export async function callLiveTenantFunction<TReq, TRes>(
  buildingId: string,
  functionName: string,
  payload: TReq
): Promise<TRes> {
  const client = requireClient(buildingId);
  const fn = httpsCallable<TReq, TRes>(client.functions, functionName);
  const res = await fn(payload);
  return res.data;
}

/**
 * Redeems an invitation on a Sovereign Tenant BEFORE the user has a Tenant Auth session,
 * authenticating via their verified Hub PlatformIdToken on a short-lived ephemeral app instance.
 */
export async function liveRedeemInviteOnTenant(params: {
  publicConfig: PublicFirebaseWebConfig & { region?: string };
  hubPlatformIdToken: string;
  fullName: string;
  inviteCode: string;
}): Promise<{ ok: boolean; code?: string; error?: string; data?: { role: string; status: string } }> {
  const tempName = `mk-join-temp-${Date.now()}`;
  const tempApp = initializeApp(
    {
      apiKey: params.publicConfig.apiKey,
      authDomain: params.publicConfig.authDomain,
      projectId: params.publicConfig.projectId,
      storageBucket: params.publicConfig.storageBucket,
      appId: params.publicConfig.appId,
    },
    tempName
  );
  try {
    const functions = getFunctions(tempApp, params.publicConfig.region ?? 'europe-west3');
    const redeemFn = httpsCallable<
      { platformIdToken: string; fullName: string; inviteCode: string },
      { ok: boolean; code?: string; error?: string; data?: { role: string; status: string } }
    >(functions, 'redeemMemberInvite');
    const res = await redeemFn({
      platformIdToken: params.hubPlatformIdToken,
      fullName: params.fullName.trim(),
      inviteCode: params.inviteCode.trim(),
    });
    return res.data;
  } finally {
    await deleteApp(tempApp);
  }
}
