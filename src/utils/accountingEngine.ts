import type {
  AllocationMethod,
  BankOverdraftPolicy,
  BudgetLine,
  BuildingData,
  ChargeItem,
  CustomAllocationDraft,
  DemoAuditEvent,
  DemoRole,
  ExpenseApprovalPolicyConfig,
  ExpenseIncomeEntry,
  FinancialAccountId,
  InventoryItem,
  Invitation,
  MaintenanceTicket,
  MeetingAgendaItem,
  OversightChangeRecord,
  OversightEntityType,
  PaymentAllocationRecord,
  PaymentSubmission,
  Person,
  Receipt,
  Supplier,
  Unit,
} from '../types';
import {
  computeAccountDetails,
  computeUnitChargeLedger,
  evaluateAllocation,
  formatMinorEgp,
  getCurrencySymbol,
  getTodayIsoDate,
  isCanonicalPeriod,
  isValidIsoDate,
  minorToEgp,
  parseEgpToMinor,
  resolveAmountMinor,
} from './calculations';

export type DomainResult<T> =
  | { ok: true; building: BuildingData; data: T }
  | { ok: false; code: string; error: string };

let runNonce = 0;
const OWNERSHIP_SUM_TOLERANCE_PCT = 0.01;

export function generateAssessmentRunId(prefix = 'run'): string {
  runNonce += 1;
  return `${prefix}-${Date.now()}-${runNonce}-${Math.random().toString(36).slice(2, 7)}`;
}

function makeAuditEvent(
  actorRole: string,
  action: DemoAuditEvent['action'],
  targetEntityId: string,
  details: string,
  reason?: string
): DemoAuditEvent {
  runNonce += 1;
  return {
    id: `aud-${Date.now()}-${runNonce}`,
    timestamp: new Date().toISOString(),
    actorRole,
    action,
    targetEntityId,
    reason,
    details,
    demoOnly: true,
  };
}

/**
 * DEF-ACC-001, DEF-ACC-002, DEF-ACC-005, DEF-ACC-006, DEF-ACC-011, DEF-ACC-012:
 * Applies an assessment run with strict unique assessmentRunId idempotency,
 * integer minor-unit validation, zero-value charge omission, and dynamic/selectable dates.
 */
export function applyAssessmentRun(
  building: BuildingData,
  payload: {
    assessmentRunId: string;
    title: string;
    category: ChargeItem['category'];
    period: string;
    method: AllocationMethod;
    totalAmountInput: number | string;
    customAmounts?: Record<string, number | string>;
    createdAt?: string;
    dueDate?: string;
    actorRole?: string;
    cycleIndex?: number;
  }
): DomainResult<{
  assessmentRunId: string;
  createdCharges: ChargeItem[];
  totalAmountMinor: number;
  advanceAllocations: PaymentAllocationRecord[];
}> {
  const runId = payload.assessmentRunId.trim();
  if (!runId) {
    return {
      ok: false,
      code: 'MISSING_ASSESSMENT_RUN_ID',
      error: 'معرّف عملية المطالبة (assessmentRunId) مطلوب.',
    };
  }

  // DEF-ACC-001: Operation-level idempotency keyed strictly on unique assessmentRunId.
  // Identical (title, period) with a DIFFERENT assessmentRunId remains allowed as a separate run.
  const alreadyExists =
    building.assessmentRuns.some((r) => r.assessmentRunId === runId) ||
    building.charges.some((c) => c.assessmentRunId === runId);

  if (alreadyExists) {
    return {
      ok: false,
      code: 'DUPLICATE_ASSESSMENT_RUN',
      error: `تم تنفيذ عملية المطالبة (${runId}) مسبقاً ولا يمكن تكرار ترحيلها. ابدأ عملية مطالبة جديدة لتوليد معرّف مستقل.`,
    };
  }

  const trimmedTitle = payload.title.trim();
  if (!trimmedTitle) {
    return {
      ok: false,
      code: 'EMPTY_TITLE',
      error: 'عنوان المطالبة مطلوب.',
    };
  }

  const trimmedPeriod = payload.period.trim();
  if (!isCanonicalPeriod(trimmedPeriod)) {
    return {
      ok: false,
      code: 'INVALID_PERIOD',
      error: 'الفترة يجب أن تكون بصيغة YYYY-MM (مثال: 2026-12).',
    };
  }

  const createdAt = payload.createdAt?.trim() || getTodayIsoDate();
  const dueDate = payload.dueDate?.trim() || createdAt;
  if (!isValidIsoDate(createdAt) || !isValidIsoDate(dueDate)) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      error: 'تاريخ الإنشاء أو الاستحقاق غير صالح (YYYY-MM-DD).',
    };
  }

  const evaluation = evaluateAllocation(
    building,
    payload.method,
    payload.totalAmountInput,
    payload.customAmounts ?? {},
    { cycleIndex: payload.cycleIndex }
  );

  if (!evaluation.valid) {
    return {
      ok: false,
      code: 'INVALID_ALLOCATION',
      error: evaluation.errors[0] ?? 'بيانات التوزيع غير صالحة.',
    };
  }

  // DEF-ACC-005: Zero-value charges are NEVER created.
  const nonZeroRows = evaluation.nonZeroRows;
  if (nonZeroRows.length === 0) {
    return {
      ok: false,
      code: 'NO_NONZERO_CHARGES',
      error: 'لا توجد مطالبات ذات قيمة موجبة للترحيل.',
    };
  }

  const createdCharges: ChargeItem[] = nonZeroRows.map((row, idx) => ({
    id: `ch-${runId}-${idx}`,
    assessmentRunId: runId,
    unitId: row.unitId,
    period: trimmedPeriod,
    title: trimmedTitle,
    category: payload.category,
    method: payload.method,
    amountMinor: row.amountMinor,
    amountEgp: minorToEgp(row.amountMinor),
    dueDate,
    createdAt,
  }));

  // RCP-003: Auto-apply existing AdvanceCredit (2100) to newly created charges if policy enabled
  const advanceAllocations: PaymentAllocationRecord[] = [];
  const advanceAuditEvents: DemoAuditEvent[] = [];
  if (building.autoApplyAdvanceCredits) {
    const remainingCreditByUnit = new Map<string, number>();
    for (const charge of createdCharges) {
      let availableCredit = remainingCreditByUnit.get(charge.unitId);
      if (availableCredit === undefined) {
        availableCredit = computeUnitChargeLedger(
          building,
          charge.unitId
        ).unallocatedAdvanceCreditMinor;
        remainingCreditByUnit.set(charge.unitId, availableCredit);
      }
      const chargeMinor = resolveAmountMinor(charge.amountEgp, charge.amountMinor);
      if (availableCredit > 0 && chargeMinor > 0) {
        const appliedMinor = Math.min(availableCredit, chargeMinor);
        runNonce += 1;
        advanceAllocations.push({
          id: `alloc-adv-${Date.now()}-${runNonce}`,
          source: 'advance_credit',
          chargeId: charge.id,
          unitId: charge.unitId,
          amountMinor: appliedMinor,
          amountEgp: minorToEgp(appliedMinor),
          allocatedAt: createdAt,
        });
        remainingCreditByUnit.set(charge.unitId, availableCredit - appliedMinor);
        advanceAuditEvents.push(
          makeAuditEvent(
            payload.actorRole ?? 'مستخدم تجريبي',
            'ADVANCE_CREDIT_APPLIED',
            charge.id,
            `DEMO ONLY: تطبيق رصيد مقدم (2100) بقيمة ${formatMinorEgp(appliedMinor)} تلقائياً على المطالبة ${charge.title} للوحدة ${charge.unitId}`
          )
        );
      }
    }
  }

  const actorRole = payload.actorRole ?? 'مستخدم تجريبي';
  const runRecord = {
    assessmentRunId: runId,
    title: trimmedTitle,
    category: payload.category,
    period: trimmedPeriod,
    method: payload.method,
    totalAmountMinor: evaluation.totalAllocatedMinor,
    chargeIds: createdCharges.map((c) => c.id),
    createdAt,
    actorRole,
    demoOnly: true as const,
  };

  const auditEvent = makeAuditEvent(
    actorRole,
    'ASSESSMENT_POSTED',
    runId,
    `DEMO ONLY: ترحيل مطالبة "${trimmedTitle}" (${trimmedPeriod}) بعدد ${createdCharges.length} بند بإجمالي ${formatMinorEgp(evaluation.totalAllocatedMinor)}`
  );

  return {
    ok: true,
    building: {
      ...building,
      charges: [...building.charges, ...createdCharges],
      paymentAllocations: [
        ...(building.paymentAllocations ?? []),
        ...advanceAllocations,
      ],
      assessmentRuns: [...building.assessmentRuns, runRecord],
      auditLog: [...advanceAuditEvents, auditEvent, ...building.auditLog],
    },
    data: {
      assessmentRunId: runId,
      createdCharges,
      totalAmountMinor: evaluation.totalAllocatedMinor,
      advanceAllocations,
    },
  };
}

/**
 * DEF-ACC-005: Allows saving incomplete custom allocations as drafts before posting.
 */
export function saveCustomAllocationDraft(
  building: BuildingData,
  payload: {
    draftId?: string;
    title: string;
    category: ChargeItem['category'];
    period: string;
    targetAmountInput: number | string;
    customAmounts: Record<string, number | string>;
    actorRole?: string;
  }
): DomainResult<CustomAllocationDraft> {
  const evaluation = evaluateAllocation(
    building,
    'custom',
    payload.targetAmountInput,
    payload.customAmounts
  );

  if (!evaluation.canSaveDraft) {
    return {
      ok: false,
      code: 'INVALID_DRAFT_VALUES',
      error:
        evaluation.errors[0] ??
        'لا يمكن حفظ المسودة لوجود قيم غير صالحة أو سالبة.',
    };
  }

  const amountsMinorByUnit: Record<string, number> = {};
  for (const row of evaluation.rows) {
    amountsMinorByUnit[row.unitId] = row.amountMinor;
  }

  const draftId = payload.draftId || `draft-${Date.now()}-${++runNonce}`;
  const draft: CustomAllocationDraft = {
    id: draftId,
    title: payload.title.trim() || 'مسودة توزيع مخصص',
    category: payload.category,
    period: payload.period.trim() || getTodayIsoDate().slice(0, 7),
    targetAmountMinor: evaluation.targetAmountMinor,
    amountsMinorByUnit,
    updatedAt: new Date().toISOString(),
  };

  const existingIdx = building.assessmentDrafts.findIndex(
    (d) => d.id === draftId
  );
  const nextDrafts =
    existingIdx >= 0
      ? building.assessmentDrafts.map((d, i) => (i === existingIdx ? draft : d))
      : [draft, ...building.assessmentDrafts];

  const auditEvent = makeAuditEvent(
    payload.actorRole ?? 'مستخدم تجريبي',
    'CUSTOM_DRAFT_SAVED',
    draft.id,
    `DEMO ONLY: حفظ مسودة توزيع مخصص "${draft.title}" (موزع ${formatMinorEgp(evaluation.totalAllocatedMinor)} من مستهدف ${formatMinorEgp(draft.targetAmountMinor)})`
  );

  return {
    ok: true,
    building: {
      ...building,
      assessmentDrafts: nextDrafts,
      auditLog: [auditEvent, ...building.auditLog],
    },
    data: draft,
  };
}

/**
 * DEF-ACC-002, DEF-ACC-003, DEF-ACC-012:
 * Posts an immutable expense or misc income entry in exact integer minor units.
 * Enforces physical cash overdraft blocking and configurable bank overdraft policy.
 */
export function postIncomeExpenseEntry(
  building: BuildingData,
  payload: {
    type: ExpenseIncomeEntry['type'];
    category: string;
    description: string;
    amountInput: number | string;
    date?: string;
    accountId: FinancialAccountId;
    supplierName?: string;
    reference?: string;
    actorRole?: DemoRole | string;
    overdraftAuthorization?: {
      authorized: boolean;
      authorizedBy: DemoRole | string;
      reason: string;
    };
  }
): DomainResult<ExpenseIncomeEntry> {
  const description = payload.description.trim();
  if (!description) {
    return {
      ok: false,
      code: 'EMPTY_DESCRIPTION',
      error: 'البيان مطلوب لتسجيل القيد المالي.',
    };
  }

  // DEF-ACC-002: Strict finite positive minor-unit validation (no silent coercion to 1)
  const parsedAmount = parseEgpToMinor(payload.amountInput, {
    allowZero: false,
  });
  if (!parsedAmount.ok) {
    return {
      ok: false,
      code: 'INVALID_AMOUNT',
      error: parsedAmount.error,
    };
  }
  const amountMinor = parsedAmount.minor;

  // DEF-ACC-012: Dynamic / selectable date (never hardcoded)
  const entryDate = payload.date?.trim() || getTodayIsoDate();
  if (!isValidIsoDate(entryDate)) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      error: 'تاريخ القيد غير صالح (YYYY-MM-DD).',
    };
  }

  const actorRole = payload.actorRole ?? 'أمين الصندوق';

  const extraAuditEvents: DemoAuditEvent[] = [];
  let overdraftAuthorizedBy: string | undefined;
  let overdraftReason: string | undefined;

  // DEF-ACC-003: Overdraft Policy Enforcement (evaluated before approval queueing so impossible cash/reserve overdrafts fail immediately)
  if (payload.type === 'مصروف') {
    const accountDetails = computeAccountDetails(building, payload.accountId);
    const availableMinor = accountDetails.currentBalanceMinor;

    if (amountMinor > availableMinor) {
      if (payload.accountId === 'cash') {
        return {
          ok: false,
          code: 'CASH_OVERDRAFT_BLOCKED',
          error: `مرفوض: لا يمكن صرف ${formatMinorEgp(amountMinor)} من الصندوق النقدي لأن الرصيد المتاح هو ${formatMinorEgp(availableMinor)} فقط (السحب على المكشوف النقدي محظور).`,
        };
      }

      if (payload.accountId === 'reserve') {
        return {
          ok: false,
          code: 'RESERVE_OVERDRAFT_BLOCKED',
          error: `مرفوض: لا يمكن صرف ${formatMinorEgp(amountMinor)} من حساب الاحتياطي لأن الرصيد المتاح هو ${formatMinorEgp(availableMinor)} فقط.`,
        };
      }

      // Bank overdraft behavior is strictly policy-driven (never hardcoded permissive)
      if (building.overdraftPolicy.bank === 'block') {
        return {
          ok: false,
          code: 'BANK_OVERDRAFT_BLOCKED',
          error: `مرفوض حسب سياسة العقار: رصيد الحساب البنكي المتاح (${formatMinorEgp(availableMinor)}) لا يكفي لصرف ${formatMinorEgp(amountMinor)}.`,
        };
      }

      // Policy = 'warn_with_authorization': requires permissioned role + explicit reason
      const auth = payload.overdraftAuthorization;
      const canAuthorizeRoles: string[] = ['رئيس اتحاد الملاك', 'أمين الصندوق'];
      if (
        !auth ||
        !auth.authorized ||
        !canAuthorizeRoles.includes(String(auth.authorizedBy)) ||
        auth.reason.trim().length < 5
      ) {
        return {
          ok: false,
          code: 'BANK_OVERDRAFT_REQUIRES_AUTH',
          error: `يتجاوز الصرف رصيد البنك المتاح (${formatMinorEgp(availableMinor)}) ويتطلب تصريحاً صريحاً من رئيس الاتحاد أو أمين الصندوق مع سبب موثق (5 أحرف على الأقل).`,
        };
      }

      overdraftAuthorizedBy = String(auth.authorizedBy);
      overdraftReason = auth.reason.trim();
      extraAuditEvents.push(
        makeAuditEvent(
          overdraftAuthorizedBy,
          'BANK_OVERDRAFT_AUTHORIZED',
          'bank',
          `DEMO ONLY: تصريح استثناء سحب بنكي على المكشوف بقيمة ${formatMinorEgp(amountMinor)} مقابل رصيد متاح ${formatMinorEgp(availableMinor)}`,
          overdraftReason
        )
      );
    }
  }

  // EXP-002: Unit owners cannot create building expenses
  if (payload.type === 'مصروف' && String(actorRole) === 'مالك وحدة') {
    return {
      ok: false,
      code: 'EXPENSE_ROLE_DENIED',
      error: 'مرفوض: لا يملك مالك الوحدة صلاحية إنشاء أو ترحيل مصروفات العقار.',
    };
  }

  // EXP-002: Dual-Control Expense Approval Policy
  const approvalPolicy = building.expenseApprovalPolicy ?? {
    enabled: false,
    dualControlThresholdMinor: 500000,
  };
  const requiresApproval =
    payload.type === 'مصروف' &&
    approvalPolicy.enabled &&
    !payload.overdraftAuthorization?.authorized &&
    (amountMinor > approvalPolicy.dualControlThresholdMinor ||
      String(actorRole) === 'عضو مجلس إدارة');

  runNonce += 1;
  const entryId = `ie-${Date.now()}-${runNonce}`;
  const reference =
    payload.reference?.trim() ||
    `${payload.type === 'مصروف' ? 'EXP' : 'INC'}-DEMO-${entryDate.slice(0, 4)}-${String(
      building.incomeExpenses.length + 1
    ).padStart(4, '0')}`;

  const newEntry: ExpenseIncomeEntry = {
    id: entryId,
    type: payload.type,
    category: payload.category.trim() || 'عام',
    description,
    amountMinor,
    amountEgp: minorToEgp(amountMinor),
    date: entryDate,
    accountId: payload.accountId,
    supplierName: payload.supplierName?.trim() || undefined,
    reference,
    status: requiresApproval ? 'pending_approval' : 'posted_paid',
    isReversal: false,
    actorRole: String(actorRole),
    createdByRole: String(actorRole),
    approvedByRole: requiresApproval ? undefined : String(actorRole),
    approvedAt: requiresApproval ? undefined : entryDate,
    createdAtIso: new Date().toISOString(),
    overdraftAuthorizedBy,
    overdraftReason,
  };

  const auditEvent = makeAuditEvent(
    String(actorRole),
    requiresApproval ? 'EXPENSE_SUBMITTED_FOR_APPROVAL' : 'INCOME_EXPENSE_POSTED',
    entryId,
    requiresApproval
      ? `DEMO ONLY: تقديم مصروف "${description}" بقيمة ${formatMinorEgp(amountMinor)} للاعتماد المزدوج (بدون أثر على الأرصدة قبل الاعتماد)`
      : `DEMO ONLY: ترحيل ${newEntry.type} بقيمة ${formatMinorEgp(amountMinor)} على ${building.accountMeta[payload.accountId].label}`
  );

  return {
    ok: true,
    building: {
      ...building,
      incomeExpenses: [...building.incomeExpenses, newEntry],
      auditLog: [auditEvent, ...extraAuditEvents, ...building.auditLog],
    },
    data: newEntry,
  };
}

const EXPENSE_APPROVER_ROLES: string[] = ['رئيس اتحاد الملاك', 'أمين الصندوق'];

/**
 * EXP-002: Approves a pending_approval expense with dual-control enforcement
 * and fresh overdraft verification at approval time.
 */
export function approvePendingExpense(
  building: BuildingData,
  payload: {
    entryId: string;
    approverRole: DemoRole | string;
    approvedDate?: string;
    overdraftAuthorization?: {
      authorized: boolean;
      authorizedBy: DemoRole | string;
      reason: string;
    };
  }
): DomainResult<ExpenseIncomeEntry> {
  const entry = building.incomeExpenses.find((e) => e.id === payload.entryId);
  if (!entry) {
    return {
      ok: false,
      code: 'ENTRY_NOT_FOUND',
      error: 'المصروف المطلوب اعتماده غير موجود.',
    };
  }
  if (entry.type !== 'مصروف' || entry.status !== 'pending_approval') {
    return {
      ok: false,
      code: 'ENTRY_NOT_PENDING',
      error: 'هذا القيد ليس في حالة انتظار الاعتماد.',
    };
  }

  const approverRole = String(payload.approverRole);
  if (!EXPENSE_APPROVER_ROLES.includes(approverRole)) {
    return {
      ok: false,
      code: 'APPROVER_ROLE_DENIED',
      error: 'فقط رئيس اتحاد الملاك أو أمين الصندوق يملك صلاحية اعتماد المصروفات المعلقة.',
    };
  }

  const amountMinor = resolveAmountMinor(entry.amountEgp, entry.amountMinor);
  const thresholdMinor =
    building.expenseApprovalPolicy?.dualControlThresholdMinor ?? 500000;

  if (
    amountMinor > thresholdMinor &&
    entry.createdByRole &&
    entry.createdByRole === approverRole
  ) {
    return {
      ok: false,
      code: 'DUAL_CONTROL_VIOLATION',
      error: `انتهاك الرقابة المزدوجة: يتجاوز المصروف (${formatMinorEgp(amountMinor)}) الحد المعتمد (${formatMinorEgp(thresholdMinor)})، ولا يجوز لنفس الدور (${approverRole}) الذي أنشأ الطلب اعتماده. يجب الاعتماد بواسطة الدور المخوّل الآخر.`,
    };
  }

  const approvedAt = payload.approvedDate?.trim() || getTodayIsoDate();
  if (!isValidIsoDate(approvedAt)) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      error: 'تاريخ الاعتماد غير صالح (YYYY-MM-DD).',
    };
  }

  // Re-verify account balance at approval time (DEF-ACC-003)
  const extraAuditEvents: DemoAuditEvent[] = [];
  let overdraftAuthorizedBy = entry.overdraftAuthorizedBy;
  let overdraftReason = entry.overdraftReason;
  const availableMinor = computeAccountDetails(
    building,
    entry.accountId
  ).currentBalanceMinor;

  if (amountMinor > availableMinor) {
    if (entry.accountId === 'cash') {
      return {
        ok: false,
        code: 'CASH_OVERDRAFT_BLOCKED',
        error: `مرفوض عند الاعتماد: رصيد الصندوق النقدي المتاح (${formatMinorEgp(availableMinor)}) أقل من قيمة المصروف (${formatMinorEgp(amountMinor)}).`,
      };
    }
    if (entry.accountId === 'reserve') {
      return {
        ok: false,
        code: 'RESERVE_OVERDRAFT_BLOCKED',
        error: `مرفوض عند الاعتماد: رصيد الاحتياطي المتاح (${formatMinorEgp(availableMinor)}) أقل من قيمة المصروف (${formatMinorEgp(amountMinor)}).`,
      };
    }
    if (building.overdraftPolicy.bank === 'block') {
      return {
        ok: false,
        code: 'BANK_OVERDRAFT_BLOCKED',
        error: `مرفوض عند الاعتماد: رصيد البنك المتاح (${formatMinorEgp(availableMinor)}) أقل من قيمة المصروف (${formatMinorEgp(amountMinor)}).`,
      };
    }
    const auth = payload.overdraftAuthorization;
    if (
      !auth ||
      !auth.authorized ||
      !EXPENSE_APPROVER_ROLES.includes(String(auth.authorizedBy)) ||
      auth.reason.trim().length < 5
    ) {
      return {
        ok: false,
        code: 'BANK_OVERDRAFT_REQUIRES_AUTH',
        error: `يتجاوز المصروف رصيد البنك المتاح (${formatMinorEgp(availableMinor)}) ويتطلب تصريحاً صريحاً مع سبب موثق.`,
      };
    }
    overdraftAuthorizedBy = String(auth.authorizedBy);
    overdraftReason = auth.reason.trim();
    extraAuditEvents.push(
      makeAuditEvent(
        overdraftAuthorizedBy,
        'BANK_OVERDRAFT_AUTHORIZED',
        'bank',
        `DEMO ONLY: تصريح استثناء سحب بنكي عند اعتماد المصروف ${entry.reference}`,
        overdraftReason
      )
    );
  }

  const approvedEntry: ExpenseIncomeEntry = {
    ...entry,
    status: 'posted_paid',
    approvedByRole: approverRole,
    approvedAt,
    overdraftAuthorizedBy,
    overdraftReason,
  };

  const auditEvent = makeAuditEvent(
    approverRole,
    'EXPENSE_APPROVED',
    entry.id,
    `DEMO ONLY: اعتماد وترحيل المصروف ${entry.reference} (${formatMinorEgp(amountMinor)}) بعد المراجعة (أُنشئ بواسطة ${entry.createdByRole ?? 'غير محدد'})`
  );

  return {
    ok: true,
    building: {
      ...building,
      incomeExpenses: building.incomeExpenses.map((e) =>
        e.id === entry.id ? approvedEntry : e
      ),
      auditLog: [auditEvent, ...extraAuditEvents, ...building.auditLog],
    },
    data: approvedEntry,
  };
}

/**
 * EXP-002: Rejects a pending_approval expense with mandatory reason (zero financial impact).
 */
export function rejectPendingExpense(
  building: BuildingData,
  payload: {
    entryId: string;
    approverRole: DemoRole | string;
    reason: string;
    rejectedDate?: string;
  }
): DomainResult<ExpenseIncomeEntry> {
  const entry = building.incomeExpenses.find((e) => e.id === payload.entryId);
  if (!entry) {
    return {
      ok: false,
      code: 'ENTRY_NOT_FOUND',
      error: 'المصروف المطلوب رفضه غير موجود.',
    };
  }
  if (entry.type !== 'مصروف' || entry.status !== 'pending_approval') {
    return {
      ok: false,
      code: 'ENTRY_NOT_PENDING',
      error: 'هذا القيد ليس في حالة انتظار الاعتماد.',
    };
  }

  const approverRole = String(payload.approverRole);
  if (!EXPENSE_APPROVER_ROLES.includes(approverRole)) {
    return {
      ok: false,
      code: 'APPROVER_ROLE_DENIED',
      error: 'فقط رئيس اتحاد الملاك أو أمين الصندوق يملك صلاحية رفض المصروفات المعلقة.',
    };
  }

  const reason = payload.reason.trim();
  if (reason.length < 5) {
    return {
      ok: false,
      code: 'REASON_REQUIRED',
      error: 'سبب الرفض إلزامي (5 أحرف على الأقل).',
    };
  }

  const rejectedAt = payload.rejectedDate?.trim() || getTodayIsoDate();
  if (!isValidIsoDate(rejectedAt)) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      error: 'تاريخ الرفض غير صالح (YYYY-MM-DD).',
    };
  }

  const rejectedEntry: ExpenseIncomeEntry = {
    ...entry,
    status: 'rejected',
    rejectedByRole: approverRole,
    rejectedAt,
    rejectionReason: reason,
  };

  const auditEvent = makeAuditEvent(
    approverRole,
    'EXPENSE_REJECTED',
    entry.id,
    `DEMO ONLY: رفض المصروف ${entry.reference} (${formatMinorEgp(resolveAmountMinor(entry.amountEgp, entry.amountMinor))}) بدون أثر مالي`,
    reason
  );

  return {
    ok: true,
    building: {
      ...building,
      incomeExpenses: building.incomeExpenses.map((e) =>
        e.id === entry.id ? rejectedEntry : e
      ),
      auditLog: [auditEvent, ...building.auditLog],
    },
    data: rejectedEntry,
  };
}

export function updateExpenseApprovalPolicy(
  building: BuildingData,
  payload: {
    enabled: boolean;
    dualControlThresholdInput: number | string;
    actorRole: string;
  }
): DomainResult<ExpenseApprovalPolicyConfig> {
  const parsed = parseEgpToMinor(payload.dualControlThresholdInput, {
    allowZero: true,
  });
  if (!parsed.ok) {
    return {
      ok: false,
      code: 'INVALID_THRESHOLD',
      error: `حد الاعتماد المزدوج غير صالح: ${parsed.error}`,
    };
  }

  const nextPolicy: ExpenseApprovalPolicyConfig = {
    enabled: payload.enabled,
    dualControlThresholdMinor: parsed.minor,
  };

  const auditEvent = makeAuditEvent(
    payload.actorRole,
    'APPROVAL_POLICY_UPDATED',
    building.id,
    `DEMO ONLY: تحديث سياسة اعتماد المصروفات (مفعّلة=${nextPolicy.enabled ? 'نعم' : 'لا'}، حد الاعتماد المزدوج=${formatMinorEgp(nextPolicy.dualControlThresholdMinor)})`
  );

  return {
    ok: true,
    building: {
      ...building,
      expenseApprovalPolicy: nextPolicy,
      auditLog: [auditEvent, ...building.auditLog],
    },
    data: nextPolicy,
  };
}

/**
 * DEF-ACC-007: Posted financial entries are strictly immutable.
 */
export function attemptEditPostedIncomeExpense(): DomainResult<never> {
  return {
    ok: false,
    code: 'POSTED_ENTRY_IMMUTABLE',
    error:
      'القيود المالية المرحّلة غير قابلة للتعديل المباشر (Append-Only). استخدم إجراء "عكس / تسوية قيد" مع ذكر السبب.',
  };
}

/**
 * DEF-ACC-007: Append-only DEMO reversal (and optional compensating replacement entry).
 * Preserves the original entry intact, requires a mandatory reason, records actor & audit trail.
 */
export function reverseIncomeExpenseEntry(
  building: BuildingData,
  payload: {
    originalEntryId: string;
    reason: string;
    date?: string;
    actorRole?: string;
    replacementAmountInput?: number | string;
    replacementDescription?: string;
  }
): DomainResult<{
  originalEntry: ExpenseIncomeEntry;
  reversalEntry: ExpenseIncomeEntry;
  replacementEntry?: ExpenseIncomeEntry;
}> {
  const actorRoleCheck = payload.actorRole ?? 'أمين الصندوق';
  if (
    actorRoleCheck !== 'رئيس اتحاد الملاك' &&
    actorRoleCheck !== 'أمين الصندوق'
  ) {
    return {
      ok: false,
      code: 'ROLE_DENIED',
      error: 'فقط رئيس اتحاد الملاك أو أمين الصندوق يملك صلاحية عكس أو تسوية القيود المالية.',
    };
  }

  const original = building.incomeExpenses.find(
    (e) => e.id === payload.originalEntryId
  );
  if (!original) {
    return {
      ok: false,
      code: 'ENTRY_NOT_FOUND',
      error: 'القيد الأصلي غير موجود.',
    };
  }
  if (original.isReversal) {
    return {
      ok: false,
      code: 'CANNOT_REVERSE_REVERSAL',
      error: 'لا يمكن عكس قيد عكسي.',
    };
  }
  if (
    original.status === 'pending_approval' ||
    original.status === 'rejected'
  ) {
    return {
      ok: false,
      code: 'CANNOT_REVERSE_UNPOSTED',
      error: 'لا يمكن عكس قيد غير مرحّل (بانتظار الاعتماد أو مرفوض).',
    };
  }
  if (original.status === 'reversed' || original.reversedByEntryId) {
    return {
      ok: false,
      code: 'ALREADY_REVERSED',
      error: 'تم عكس هذا القيد مسبقاً ولا يمكن عكسه مرة أخرى.',
    };
  }

  const reason = payload.reason.trim();
  if (reason.length < 5) {
    return {
      ok: false,
      code: 'REASON_REQUIRED',
      error: 'سبب العكس/التسوية إلزامي (5 أحرف على الأقل).',
    };
  }

  const revDate = payload.date?.trim() || getTodayIsoDate();
  if (!isValidIsoDate(revDate)) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      error: 'تاريخ القيد العكسي غير صالح (YYYY-MM-DD).',
    };
  }

  const origMinor = resolveAmountMinor(original.amountEgp, original.amountMinor);
  // If reversing a misc income, verify cash/reserve account will not go negative
  if (original.type === 'إيراد متنوع' && original.accountId !== 'bank') {
    const balMinor = computeAccountDetails(
      building,
      original.accountId
    ).currentBalanceMinor;
    if (origMinor > balMinor) {
      return {
        ok: false,
        code: 'REVERSAL_OVERDRAFT_BLOCKED',
        error: `لا يمكن عكس الإيراد النقدي لأن رصيد الحساب المتاح (${formatMinorEgp(balMinor)}) أقل من مبلغ العكس (${formatMinorEgp(origMinor)}).`,
      };
    }
  }

  const actorRole = payload.actorRole ?? 'أمين الصندوق';
  runNonce += 1;
  const reversalId = `rev-${Date.now()}-${runNonce}`;
  const reversalEntry: ExpenseIncomeEntry = {
    id: reversalId,
    type: original.type,
    category: original.category,
    description: `[عكس تجريبي لقيد ${original.reference}] ${original.description} — السبب: ${reason}`,
    amountMinor: origMinor,
    amountEgp: minorToEgp(origMinor),
    date: revDate,
    accountId: original.accountId,
    supplierName: original.supplierName,
    reference: `REV-${original.reference}`,
    status: 'posted',
    isReversal: true,
    reversesEntryId: original.id,
    reversalReason: reason,
    actorRole,
    createdAtIso: new Date().toISOString(),
  };

  const updatedOriginal: ExpenseIncomeEntry = {
    ...original,
    status: 'reversed',
    reversedByEntryId: reversalId,
  };

  const auditEvent = makeAuditEvent(
    actorRole,
    'INCOME_EXPENSE_REVERSED',
    original.id,
    `DEMO ONLY: عكس قيد ${original.reference} (${formatMinorEgp(origMinor)}) بواسطة ${reversalEntry.reference}`,
    reason
  );

  let nextBuilding: BuildingData = {
    ...building,
    incomeExpenses: [
      ...building.incomeExpenses.map((e) =>
        e.id === original.id ? updatedOriginal : e
      ),
      reversalEntry,
    ],
    auditLog: [auditEvent, ...building.auditLog],
  };

  let replacementEntry: ExpenseIncomeEntry | undefined;
  if (
    payload.replacementAmountInput !== undefined &&
    String(payload.replacementAmountInput).trim() !== ''
  ) {
    const repResult = postIncomeExpenseEntry(nextBuilding, {
      type: original.type,
      category: original.category,
      description:
        payload.replacementDescription?.trim() ||
        `[قيد تسوية بديل عن ${original.reference}] ${original.description}`,
      amountInput: payload.replacementAmountInput,
      date: revDate,
      accountId: original.accountId,
      supplierName: original.supplierName,
      actorRole,
    });
    if (!repResult.ok) {
      return repResult;
    }
    nextBuilding = repResult.building;
    replacementEntry = repResult.data;
  }

  return {
    ok: true,
    building: nextBuilding,
    data: {
      originalEntry: updatedOriginal,
      reversalEntry,
      replacementEntry,
    },
  };
}

/**
 * DEF-ACC-004 & DEF-ACC-012:
 * Approves a pending payment submission using a persistent monotonic receipt sequence
 * scoped by building and fiscal year (never using receipts.length, never reusing numbers).
 */
export function approvePaymentSubmission(
  building: BuildingData,
  payload: {
    submissionId: string;
    issuedAt?: string;
    issuedBy: string;
    approverRole?: DemoRole | string;
    approverUid?: string;
    approverName?: string;
    approverOwnerId?: string;
  }
): DomainResult<Receipt | null> {
  // A1: Strictly restrict payment approval to Association President and Treasurer
  const effectiveRole = payload.approverRole ?? 'أمين الصندوق';
  if (
    effectiveRole !== 'رئيس اتحاد الملاك' &&
    effectiveRole !== 'أمين الصندوق'
  ) {
    return {
      ok: false,
      code: 'ROLE_DENIED',
      error: 'فقط رئيس اتحاد الملاك أو أمين الصندوق يملك صلاحية اعتماد طلبات السداد وإصدار الإيصالات.',
    };
  }

  const sub = building.paymentSubmissions.find(
    (s) => s.id === payload.submissionId
  );
  if (!sub) {
    return {
      ok: false,
      code: 'SUBMISSION_NOT_FOUND',
      error: 'طلب السداد غير موجود.',
    };
  }
  if (sub.status !== 'قيد المراجعة' && sub.status !== 'بانتظار الاعتماد الثاني') {
    return {
      ok: false,
      code: 'SUBMISSION_ALREADY_PROCESSED',
      error: 'تمت معالجة طلب السداد مسبقاً ولا يمكن اعتماده مرة أخرى.',
    };
  }

  // A4: Strict Separation of Duties — submitter cannot approve their own payment proof
  const sameUid =
    Boolean(sub.submittedByUid) &&
    Boolean(payload.approverUid) &&
    sub.submittedByUid === payload.approverUid;
  const sameRole =
    Boolean(sub.submittedByRole) &&
    Boolean(payload.approverRole) &&
    sub.submittedByRole === payload.approverRole;
  const sameOwner =
    Boolean(payload.approverOwnerId) &&
    Boolean(sub.ownerId) &&
    payload.approverOwnerId === sub.ownerId;
  const sameName =
    Boolean(sub.submittedByName) &&
    Boolean(payload.approverName) &&
    sub.submittedByName!.trim().toLowerCase() ===
      payload.approverName!.trim().toLowerCase();

  if (sameUid || sameRole || sameOwner || sameName) {
    return {
      ok: false,
      code: 'SEPARATION_OF_DUTIES_VIOLATION',
      error:
        'فصل المهام: لا يمكن لمن رفع إثبات السداد (أو مالك نفس الوحدة) اعتماد الطلب بنفسه. يجب اعتماده من مسؤول مالي مختلف (رئيس الاتحاد أو أمين الصندوق).',
    };
  }

  const parsedSubAmount = parseEgpToMinor(
    sub.amountMinor !== undefined ? minorToEgp(sub.amountMinor) : sub.amountEgp,
    { allowZero: false }
  );
  if (!parsedSubAmount.ok) {
    return {
      ok: false,
      code: 'INVALID_SUBMISSION_AMOUNT',
      error: parsedSubAmount.error,
    };
  }

  const issuedAt = payload.issuedAt?.trim() || getTodayIsoDate();
  if (!isValidIsoDate(issuedAt)) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      error: 'تاريخ إصدار الإيصال غير صالح (YYYY-MM-DD).',
    };
  }

  // Dual-control rule (Section 2.4): payments above dualControlThresholdMinor require
  // two distinct authorized financial roles (President + Treasurer) and distinct UIDs.
  const policy = building.expenseApprovalPolicy ?? {
    enabled: true,
    dualControlThresholdMinor: 500000,
  };
  const requiresDualControl =
    Boolean(policy.enabled) &&
    parsedSubAmount.minor > (policy.dualControlThresholdMinor ?? 500000);

  if (requiresDualControl && sub.status === 'قيد المراجعة') {
    const firstApprovalAt = new Date().toISOString();
    const auditEvent = makeAuditEvent(
      payload.issuedBy,
      'PAYMENT_FIRST_APPROVED',
      sub.id,
      `اعتماد مبدئي (خطوة 1 من 2) لطلب السداد ${sub.referenceNumber} بقيمة ${formatMinorEgp(parsedSubAmount.minor, building.currency)} بواسطة ${effectiveRole} — بانتظار الاعتماد الثاني من الدور المخوّل الآخر`
    );

    return {
      ok: true,
      data: null,
      building: {
        ...building,
        paymentSubmissions: building.paymentSubmissions.map((s) =>
          s.id === sub.id
            ? {
                ...s,
                status: 'بانتظار الاعتماد الثاني',
                firstApprovedByUid: payload.approverUid,
                firstApprovedByRole: String(effectiveRole),
                firstApprovedByName: payload.approverName ?? payload.issuedBy,
                firstApprovedAt: firstApprovalAt,
              }
            : s
        ),
        auditLog: [auditEvent, ...building.auditLog],
      },
    };
  }

  if (sub.status === 'بانتظار الاعتماد الثاني') {
    const sameFirstApproverRole =
      Boolean(sub.firstApprovedByRole) && sub.firstApprovedByRole === String(effectiveRole);
    const sameFirstApproverUid =
      Boolean(sub.firstApprovedByUid) &&
      Boolean(payload.approverUid) &&
      sub.firstApprovedByUid === payload.approverUid;
    if (sameFirstApproverRole || sameFirstApproverUid) {
      const otherRole =
        effectiveRole === 'رئيس اتحاد الملاك' ? 'أمين الصندوق' : 'رئيس اتحاد الملاك';
      return {
        ok: false,
        code: 'DUAL_CONTROL_VIOLATION',
        error: `الرقابة المزدوجة: هذا السداد يتجاوز الحد (${formatMinorEgp(policy.dualControlThresholdMinor ?? 500000, building.currency)}). تم الاعتماد الأول بواسطة (${sub.firstApprovedByRole ?? effectiveRole}) ويلزم الاعتماد النهائي من (${otherRole}) بحساب مختلف.`,
      };
    }
  }

  const fiscalYear = issuedAt.slice(0, 4);
  const currentSeq = building.receiptSequences[fiscalYear] ?? 0;
  const nextSeq = currentSeq + 1;
  const padWidth = Math.max(3, building.receiptSeqPad || 4);
  const prefix = (building.receiptPrefix || 'RCP').trim().toUpperCase();
  const receiptNumber = `${prefix}-${fiscalYear}-${String(nextSeq).padStart(padWidth, '0')}`;

  runNonce += 1;
  const newReceipt: Receipt = {
    id: `rcp-${Date.now()}-${runNonce}`,
    receiptNumber,
    fiscalYear,
    sequenceNumber: nextSeq,
    submissionId: sub.id,
    unitId: sub.unitId,
    ownerId: sub.ownerId,
    period: sub.period,
    amountMinor: parsedSubAmount.minor,
    amountEgp: minorToEgp(parsedSubAmount.minor),
    accountId: sub.accountId,
    method: sub.method,
    issuedAt,
    issuedBy: payload.issuedBy,
    allocationManaged: true,
  };

  // RCP-003: Deterministic FIFO allocation across unit's open charges (surplus remains in 2100 AdvanceCredit)
  const unitLedger = computeUnitChargeLedger(building, sub.unitId);
  let remainingToAllocate = parsedSubAmount.minor;
  const newAllocations: PaymentAllocationRecord[] = [];
  for (const row of unitLedger.charges) {
    if (remainingToAllocate <= 0) break;
    if (row.remainingMinor <= 0) continue;
    const applyMinor = Math.min(remainingToAllocate, row.remainingMinor);
    runNonce += 1;
    newAllocations.push({
      id: `alloc-rcp-${Date.now()}-${runNonce}`,
      source: 'receipt',
      receiptId: newReceipt.id,
      chargeId: row.charge.id,
      unitId: sub.unitId,
      amountMinor: applyMinor,
      amountEgp: minorToEgp(applyMinor),
      allocatedAt: issuedAt,
    });
    remainingToAllocate -= applyMinor;
  }

  const auditEvents: DemoAuditEvent[] = [
    makeAuditEvent(
      payload.issuedBy,
      'RECEIPT_ISSUED',
      newReceipt.id,
      `إصدار إيصال ${receiptNumber} بقيمة ${formatMinorEgp(parsedSubAmount.minor, building.currency)} للوحدة ${sub.unitId}`
    ),
  ];

  if (newAllocations.length > 0) {
    const allocatedTotal = newAllocations.reduce((s, a) => s + a.amountMinor, 0);
    auditEvents.unshift(
      makeAuditEvent(
        payload.issuedBy,
        'PAYMENT_ALLOCATED',
        newReceipt.id,
        `تخصيص FIFO بقيمة ${formatMinorEgp(allocatedTotal, building.currency)} على ${newAllocations.length} مطالبة (فائض مقدم 2100: ${formatMinorEgp(remainingToAllocate, building.currency)})`
      )
    );
  }

  const secondApprovalAt = sub.status === 'بانتظار الاعتماد الثاني' ? new Date().toISOString() : undefined;

  return {
    ok: true,
    building: {
      ...building,
      receiptSequences: {
        ...building.receiptSequences,
        [fiscalYear]: nextSeq,
      },
      paymentSubmissions: building.paymentSubmissions.map((s) =>
        s.id === sub.id
          ? {
              ...s,
              status: 'معتمد',
              ...(secondApprovalAt
                ? {
                    secondApprovedByUid: payload.approverUid,
                    secondApprovedByRole: String(effectiveRole),
                    secondApprovedByName: payload.approverName ?? payload.issuedBy,
                    secondApprovedAt: secondApprovalAt,
                  }
                : {}),
            }
          : s
      ),
      receipts: [...building.receipts, newReceipt],
      paymentAllocations: [
        ...(building.paymentAllocations ?? []),
        ...newAllocations,
      ],
      auditLog: [...auditEvents, ...building.auditLog],
    },
    data: newReceipt,
  };
}

/**
 * RCP-003: Append-only immutable payment receipt reversal.
 * Preserves the original receipt and monotonic receiptSequences (never reuses numbers),
 * creates a compensating reversal receipt, and reopens affected charges.
 */
export function reverseReceipt(
  building: BuildingData,
  payload: {
    receiptId: string;
    reason: string;
    date?: string;
    actorRole?: string;
  }
): DomainResult<{
  originalReceipt: Receipt;
  reversalReceipt: Receipt;
  reversedAllocationIds: string[];
}> {
  const actorRoleCheck = payload.actorRole ?? 'أمين الصندوق';
  if (
    actorRoleCheck !== 'رئيس اتحاد الملاك' &&
    actorRoleCheck !== 'أمين الصندوق'
  ) {
    return {
      ok: false,
      code: 'ROLE_DENIED',
      error: 'فقط رئيس اتحاد الملاك أو أمين الصندوق يملك صلاحية عكس الإيصالات الصادرة.',
    };
  }

  const original = building.receipts.find((r) => r.id === payload.receiptId);
  if (!original) {
    return {
      ok: false,
      code: 'RECEIPT_NOT_FOUND',
      error: 'الإيصال المطلوب عكسه غير موجود.',
    };
  }
  if (original.isReversal) {
    return {
      ok: false,
      code: 'CANNOT_REVERSE_REVERSAL',
      error: 'لا يمكن عكس إيصال عكسي.',
    };
  }
  if (original.reversedByReceiptId) {
    return {
      ok: false,
      code: 'ALREADY_REVERSED',
      error: 'تم عكس هذا الإيصال مسبقاً ولا يمكن عكسه مرة أخرى.',
    };
  }

  const reason = payload.reason.trim();
  if (reason.length < 5) {
    return {
      ok: false,
      code: 'REASON_REQUIRED',
      error: 'سبب عكس الإيصال إلزامي (5 أحرف على الأقل).',
    };
  }

  const revDate = payload.date?.trim() || getTodayIsoDate();
  if (!isValidIsoDate(revDate)) {
    return {
      ok: false,
      code: 'INVALID_DATE',
      error: 'تاريخ عكس الإيصال غير صالح (YYYY-MM-DD).',
    };
  }

  const origMinor = resolveAmountMinor(original.amountEgp, original.amountMinor);
  const availableMinor = computeAccountDetails(
    building,
    original.accountId
  ).currentBalanceMinor;

  if (
    origMinor > availableMinor &&
    (original.accountId !== 'bank' || building.overdraftPolicy.bank === 'block')
  ) {
    return {
      ok: false,
      code: 'REVERSAL_OVERDRAFT_BLOCKED',
      error: `لا يمكن عكس الإيصال لأن رصيد حساب ${building.accountMeta[original.accountId].label} المتاح (${formatMinorEgp(availableMinor)}) أقل من قيمة الإيصال (${formatMinorEgp(origMinor)}).`,
    };
  }

  const actorRole = payload.actorRole ?? 'أمين الصندوق';
  runNonce += 1;
  const reversalId = `rcp-rev-${Date.now()}-${runNonce}`;
  const reversalReceipt: Receipt = {
    id: reversalId,
    receiptNumber: `REV-${original.receiptNumber}`,
    fiscalYear: revDate.slice(0, 4),
    submissionId: original.submissionId,
    unitId: original.unitId,
    ownerId: original.ownerId,
    period: original.period,
    amountMinor: origMinor,
    amountEgp: minorToEgp(origMinor),
    accountId: original.accountId,
    method: original.method,
    issuedAt: revDate,
    issuedBy: actorRole,
    isReversal: true,
    reversesReceiptId: original.id,
    reversalReason: reason,
    reversedAt: revDate,
    allocationManaged: true,
  };

  const updatedOriginal: Receipt = {
    ...original,
    reversedByReceiptId: reversalId,
    reversalReason: reason,
    reversedAt: revDate,
  };

  // Mark allocations directly tied to the reversed receipt as reversed
  const reversedAllocationIds: string[] = [];
  let nextAllocations: PaymentAllocationRecord[] = (
    building.paymentAllocations ?? []
  ).map((a) => {
    if (!a.reversed && a.receiptId === original.id) {
      reversedAllocationIds.push(a.id);
      return { ...a, reversed: true, reversedAt: revDate };
    }
    return a;
  });

  // Invariant guard: if advance_credit allocations funded by the reversed overpayment
  // now exceed the unit's remaining netPaidMinor, reverse excess advance_credit allocations LIFO.
  const nextReceipts = [
    ...building.receipts.map((r) =>
      r.id === original.id ? updatedOriginal : r
    ),
    reversalReceipt,
  ];
  const unitNetPaidAfter = Math.max(
    0,
    nextReceipts
      .filter((r) => r.unitId === original.unitId)
      .reduce((sum, r) => {
        const amt = resolveAmountMinor(r.amountEgp, r.amountMinor);
        return sum + (r.isReversal ? -amt : amt);
      }, 0)
  );
  const tempBuilding: BuildingData = {
    ...building,
    receipts: nextReceipts,
    paymentAllocations: nextAllocations,
  };
  const tempLedger = computeUnitChargeLedger(tempBuilding, original.unitId);
  if (tempLedger.totalAllocatedMinor > unitNetPaidAfter) {
    let excess = tempLedger.totalAllocatedMinor - unitNetPaidAfter;
    const advIdsToReverse = new Set<string>();
    const unitAdvAllocsLifo = nextAllocations
      .filter(
        (a) =>
          a.unitId === original.unitId &&
          !a.reversed &&
          a.source === 'advance_credit'
      )
      .reverse();
    for (const adv of unitAdvAllocsLifo) {
      if (excess <= 0) break;
      advIdsToReverse.add(adv.id);
      reversedAllocationIds.push(adv.id);
      excess -= adv.amountMinor;
    }
    if (advIdsToReverse.size > 0) {
      nextAllocations = nextAllocations.map((a) =>
        advIdsToReverse.has(a.id)
          ? { ...a, reversed: true, reversedAt: revDate }
          : a
      );
    }
  }

  const auditEvent = makeAuditEvent(
    actorRole,
    'RECEIPT_REVERSED',
    original.id,
    `DEMO ONLY: عكس إيصال ${original.receiptNumber} (${formatMinorEgp(origMinor)}) بواسطة ${reversalReceipt.receiptNumber} دون إعادة استخدام الرقم التسلسلي`,
    reason
  );

  // C1: Reopen linked payment submission back to 'قيد المراجعة' when its receipt is reversed
  const nextSubmissions = original.submissionId
    ? building.paymentSubmissions.map((s) =>
        s.id === original.submissionId
          ? {
              ...s,
              status: 'قيد المراجعة' as const,
              reopenedFromReversalId: reversalReceipt.id,
              rejectionReason: undefined,
            }
          : s
      )
    : building.paymentSubmissions;

  return {
    ok: true,
    building: {
      ...building,
      paymentSubmissions: nextSubmissions,
      receipts: nextReceipts,
      paymentAllocations: nextAllocations,
      auditLog: [auditEvent, ...building.auditLog],
    },
    data: {
      originalReceipt: updatedOriginal,
      reversalReceipt,
      reversedAllocationIds,
    },
  };
}

/**
 * BUD-001: Create or update a fiscal-year category budget line in integer minor units.
 */
export function upsertBudgetLine(
  building: BuildingData,
  payload: {
    id?: string;
    fiscalYear: string;
    category: string;
    plannedAmountInput: number | string;
    notes?: string;
    actorRole?: string;
  }
): DomainResult<BudgetLine> {
  const fiscalYear = payload.fiscalYear.trim();
  if (!/^\d{4}$/.test(fiscalYear)) {
    return {
      ok: false,
      code: 'INVALID_FISCAL_YEAR',
      error: 'السنة المالية يجب أن تتكون من 4 أرقام (مثال: 2026).',
    };
  }

  const category = payload.category.trim();
  if (!category) {
    return {
      ok: false,
      code: 'EMPTY_CATEGORY',
      error: 'فئة الميزانية مطلوبة.',
    };
  }

  const parsed = parseEgpToMinor(payload.plannedAmountInput, {
    allowZero: false,
  });
  if (!parsed.ok) {
    return {
      ok: false,
      code: 'INVALID_AMOUNT',
      error: `مبلغ الميزانية المخطط غير صالح: ${parsed.error}`,
    };
  }

  const normalizedCat = category.toLowerCase();
  const existingLines = building.budgetLines ?? [];
  const duplicate = existingLines.some(
    (b) =>
      b.id !== payload.id &&
      b.fiscalYear === fiscalYear &&
      b.category.trim().toLowerCase() === normalizedCat
  );
  if (duplicate) {
    return {
      ok: false,
      code: 'DUPLICATE_BUDGET_CATEGORY',
      error: `بند الميزانية للفئة "${category}" موجود بالفعل للسنة المالية ${fiscalYear}.`,
    };
  }

  runNonce += 1;
  const lineId = payload.id?.trim() || `bud-${fiscalYear}-${Date.now()}-${runNonce}`;
  const line: BudgetLine = {
    id: lineId,
    fiscalYear,
    category,
    plannedMinor: parsed.minor,
    plannedEgp: minorToEgp(parsed.minor),
    notes: payload.notes?.trim() || undefined,
  };

  const existsIdx = existingLines.findIndex((b) => b.id === lineId);
  const nextLines =
    existsIdx >= 0
      ? existingLines.map((b, i) => (i === existsIdx ? line : b))
      : [...existingLines, line];

  const auditEvent = makeAuditEvent(
    payload.actorRole ?? 'أمين الصندوق',
    'BUDGET_LINE_SAVED',
    line.id,
    `DEMO ONLY: حفظ بند ميزانية "${category}" (${fiscalYear}) بقيمة مخططة ${formatMinorEgp(parsed.minor)}`
  );

  return {
    ok: true,
    building: {
      ...building,
      budgetLines: nextLines,
      auditLog: [auditEvent, ...building.auditLog],
    },
    data: line,
  };
}

export function deleteBudgetLine(
  building: BuildingData,
  payload: {
    budgetLineId: string;
    actorRole?: string;
  }
): DomainResult<BudgetLine> {
  const existingLines = building.budgetLines ?? [];
  const target = existingLines.find((b) => b.id === payload.budgetLineId);
  if (!target) {
    return {
      ok: false,
      code: 'BUDGET_LINE_NOT_FOUND',
      error: 'بند الميزانية المطلوب حذفه غير موجود.',
    };
  }

  const auditEvent = makeAuditEvent(
    payload.actorRole ?? 'أمين الصندوق',
    'BUDGET_LINE_DELETED',
    target.id,
    `DEMO ONLY: حذف بند ميزانية "${target.category}" (${target.fiscalYear})`
  );

  return {
    ok: true,
    building: {
      ...building,
      budgetLines: existingLines.filter((b) => b.id !== target.id),
      auditLog: [auditEvent, ...building.auditLog],
    },
    data: target,
  };
}

export function updateAutoApplyAdvanceCredits(
  building: BuildingData,
  enabled: boolean,
  actorRole: string
): BuildingData {
  const auditEvent = makeAuditEvent(
    actorRole,
    'AUTO_APPLY_CREDIT_UPDATED',
    building.id,
    `DEMO ONLY: تحديث التطبيق التلقائي للأرصدة المقدمة (2100) إلى ${enabled ? 'مفعّل' : 'معطّل'}`
  );
  return {
    ...building,
    autoApplyAdvanceCredits: enabled,
    auditLog: [auditEvent, ...building.auditLog],
  };
}

/**
 * DEF-ACC-010: Case-insensitive, trimmed, building-scoped unique unit codes + valid numeric attributes.
 */
export function normalizeUnitCode(code: string): string {
  return code.trim().toLowerCase();
}

export function rebalanceUnitsOwnershipByArea(units: Unit[]): Unit[] {
  if (units.length === 0) return [];
  const totalBps = 10000; // 100.00%
  const weights = units.map((u) => Math.max(1, Number(u.areaSqm) || 1));
  const totalWeight = weights.reduce((s, w) => s + w, 0);
  const exact = weights.map((w) => (w / totalWeight) * totalBps);
  const floors = exact.map((e) => Math.floor(e));
  let remainder = totalBps - floors.reduce((s, f) => s + f, 0);
  const order = exact
    .map((e, idx) => ({ idx, frac: e - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remainder && i < order.length; i += 1) {
    floors[order[i].idx] += 1;
  }
  return units.map((u, idx) => ({
    ...u,
    ownershipSharePct: Number((floors[idx] / 100).toFixed(2)),
  }));
}

export function addUnitToBuilding(
  building: BuildingData,
  input: Omit<Unit, 'id'>,
  options?: { autoRebalanceTo100?: boolean }
): DomainResult<Unit> {
  const trimmedCode = input.code.trim();
  if (!trimmedCode) {
    return {
      ok: false,
      code: 'EMPTY_UNIT_CODE',
      error: 'رمز الوحدة مطلوب.',
    };
  }

  const normalized = normalizeUnitCode(trimmedCode);
  const duplicate = building.units.some(
    (u) => normalizeUnitCode(u.code) === normalized
  );
  if (duplicate) {
    return {
      ok: false,
      code: 'DUPLICATE_UNIT_CODE',
      error: `رمز الوحدة "${trimmedCode}" مستخدم بالفعل داخل هذا العقار. يجب أن يكون رمز الوحدة فريداً.`,
    };
  }

  if (!Number.isFinite(input.areaSqm) || input.areaSqm <= 0) {
    return {
      ok: false,
      code: 'INVALID_AREA',
      error: 'مساحة الوحدة يجب أن تكون رقماً موجباً أكبر من صفر.',
    };
  }

  if (
    !Number.isFinite(input.ownershipSharePct) ||
    input.ownershipSharePct <= 0 ||
    input.ownershipSharePct > 100
  ) {
    return {
      ok: false,
      code: 'INVALID_OWNERSHIP_PCT',
      error: 'نسبة الملكية يجب أن تكون أكبر من 0% ولا تتجاوز 100%.',
    };
  }

  // Section 3.1: Lock building-wide ownership share total to <= 100.00%
  if (!options?.autoRebalanceTo100) {
    const existingSum = building.units.reduce(
      (sum, u) => sum + (Number.isFinite(u.ownershipSharePct) ? u.ownershipSharePct : 0),
      0
    );
    const projectedSum = existingSum + input.ownershipSharePct;
    if (projectedSum > 100 + OWNERSHIP_SUM_TOLERANCE_PCT) {
      const remaining = Math.max(0, Number((100 - existingSum).toFixed(2)));
      return {
        ok: false,
        code: 'OWNERSHIP_SUM_EXCEEDS_100',
        error: `لا يمكن حفظ الوحدة لأن إجمالي حصص الملكية سيصبح ${projectedSum.toFixed(2)}% (يتجاوز 100%). مجموع الوحدات الحالية ${existingSum.toFixed(2)}% والمتاح فقط ${remaining.toFixed(2)}%. عدّل النسبة أو فعّل خيار «إعادة توزيع الحصص تلقائياً على 100%».`,
      };
    }
  }

  const parsedDues = parseEgpToMinor(input.monthlyBaseDuesEgp, {
    allowZero: true,
  });
  if (!parsedDues.ok) {
    return {
      ok: false,
      code: 'INVALID_MONTHLY_DUES',
      error: `الاشتراك الشهري الأساسي غير صالح: ${parsedDues.error}`,
    };
  }

  runNonce += 1;
  const newUnit: Unit = {
    ...input,
    id: `u-${Date.now()}-${runNonce}`,
    code: trimmedCode,
    floor: input.floor.trim() || 'الأول',
    monthlyBaseDuesEgp: minorToEgp(parsedDues.minor),
  };

  const nextUnits = options?.autoRebalanceTo100
    ? rebalanceUnitsOwnershipByArea([...building.units, newUnit])
    : [...building.units, newUnit];
  const savedUnit = nextUnits.find((u) => u.id === newUnit.id) ?? newUnit;

  return {
    ok: true,
    building: {
      ...building,
      units: nextUnits,
    },
    data: savedUnit,
  };
}

export function updateUnitInBuilding(
  building: BuildingData,
  input: Unit,
  options?: { autoRebalanceTo100?: boolean }
): DomainResult<Unit> {
  const trimmedCode = input.code.trim();
  if (!trimmedCode) {
    return {
      ok: false,
      code: 'EMPTY_UNIT_CODE',
      error: 'رمز الوحدة مطلوب.',
    };
  }

  const normalized = normalizeUnitCode(trimmedCode);
  const duplicate = building.units.some(
    (u) => u.id !== input.id && normalizeUnitCode(u.code) === normalized
  );
  if (duplicate) {
    return {
      ok: false,
      code: 'DUPLICATE_UNIT_CODE',
      error: `رمز الوحدة "${trimmedCode}" مستخدم بالفعل لوحدة أخرى داخل هذا العقار.`,
    };
  }

  if (!Number.isFinite(input.areaSqm) || input.areaSqm <= 0) {
    return {
      ok: false,
      code: 'INVALID_AREA',
      error: 'مساحة الوحدة يجب أن تكون رقماً موجباً أكبر من صفر.',
    };
  }

  if (
    !Number.isFinite(input.ownershipSharePct) ||
    input.ownershipSharePct <= 0 ||
    input.ownershipSharePct > 100
  ) {
    return {
      ok: false,
      code: 'INVALID_OWNERSHIP_PCT',
      error: 'نسبة الملكية يجب أن تكون أكبر من 0% ولا تتجاوز 100%.',
    };
  }

  // Section 3.1: Lock building-wide ownership share total to <= 100.00%
  if (!options?.autoRebalanceTo100) {
    const otherUnitsSum = building.units
      .filter((u) => u.id !== input.id)
      .reduce(
        (sum, u) => sum + (Number.isFinite(u.ownershipSharePct) ? u.ownershipSharePct : 0),
        0
      );
    const projectedSum = otherUnitsSum + input.ownershipSharePct;
    if (projectedSum > 100 + OWNERSHIP_SUM_TOLERANCE_PCT) {
      const remaining = Math.max(0, Number((100 - otherUnitsSum).toFixed(2)));
      return {
        ok: false,
        code: 'OWNERSHIP_SUM_EXCEEDS_100',
        error: `لا يمكن حفظ التعديل لأن إجمالي حصص الملكية سيصبح ${projectedSum.toFixed(2)}% (يتجاوز 100%). مجموع باقي الوحدات ${otherUnitsSum.toFixed(2)}% والحد الأقصى المتاح لهذه الوحدة ${remaining.toFixed(2)}%. عدّل النسبة أو فعّل خيار «إعادة توزيع الحصص تلقائياً على 100%».`,
      };
    }
  }

  const parsedDues = parseEgpToMinor(input.monthlyBaseDuesEgp, {
    allowZero: true,
  });
  if (!parsedDues.ok) {
    return {
      ok: false,
      code: 'INVALID_MONTHLY_DUES',
      error: `الاشتراك الشهري الأساسي غير صالح: ${parsedDues.error}`,
    };
  }

  const updated: Unit = {
    ...input,
    code: trimmedCode,
    floor: input.floor.trim() || 'الأول',
    monthlyBaseDuesEgp: minorToEgp(parsedDues.minor),
  };

  const replaced = building.units.map((u) => (u.id === updated.id ? updated : u));
  const nextUnits = options?.autoRebalanceTo100
    ? rebalanceUnitsOwnershipByArea(replaced)
    : replaced;
  const savedUnit = nextUnits.find((u) => u.id === updated.id) ?? updated;

  return {
    ok: true,
    building: {
      ...building,
      units: nextUnits,
    },
    data: savedUnit,
  };
}

export function updateBankOverdraftPolicy(
  building: BuildingData,
  policy: BankOverdraftPolicy,
  actorRole: string
): BuildingData {
  const auditEvent = makeAuditEvent(
    actorRole,
    'OVERDRAFT_POLICY_UPDATED',
    building.id,
    `DEMO ONLY: تحديث سياسة السحب البنكي على المكشوف إلى ${policy}`
  );
  return {
    ...building,
    overdraftPolicy: {
      ...building.overdraftPolicy,
      cash: 'block',
      reserve: 'block',
      bank: policy,
    },
    auditLog: [auditEvent, ...building.auditLog],
  };
}

// =========================================================================
// PRESIDENT EDIT / DELETE WITH TREASURER & BOARD MEMBER OVERSIGHT
// =========================================================================

function assertPresidentAndReason(
  actorRole: string,
  reason: string
): { ok: true; cleanReason: string } | { ok: false; code: string; error: string } {
  if (actorRole !== 'رئيس اتحاد الملاك') {
    return {
      ok: false,
      code: 'PRESIDENT_ONLY',
      error: 'هذا الإجراء متاح فقط لرئيس اتحاد الملاك وتحت رقابة أمين الصندوق وعضو مجلس الإدارة.',
    };
  }
  const cleanReason = reason.trim();
  if (cleanReason.length < 3) {
    return {
      ok: false,
      code: 'REASON_REQUIRED',
      error: 'يجب كتابة سبب واضح للتعديل أو الحذف (3 أحرف على الأقل) لإثباته في سجل الرقابة.',
    };
  }
  return { ok: true, cleanReason };
}

export function createOversightRecord(params: {
  actorName: string;
  actionType: 'edit' | 'delete';
  entityType: OversightEntityType;
  entityId: string;
  entityLabel: string;
  reason: string;
  summary: string;
  beforeSnapshot?: unknown;
  afterSnapshot?: unknown;
}): OversightChangeRecord {
  runNonce += 1;
  return {
    id: `ovr-${Date.now()}-${runNonce}`,
    timestamp: new Date().toISOString(),
    actorRole: 'رئيس اتحاد الملاك',
    actorName: params.actorName.trim() || 'رئيس اتحاد الملاك',
    actionType: params.actionType,
    entityType: params.entityType,
    entityId: params.entityId,
    entityLabel: params.entityLabel,
    reason: params.reason.trim(),
    summary: params.summary,
    beforeSnapshot: params.beforeSnapshot,
    afterSnapshot: params.afterSnapshot,
    treasurerReview: {
      status: 'pending',
      reviewerRole: 'أمين الصندوق',
    },
    boardReview: {
      status: 'pending',
      reviewerRole: 'عضو مجلس إدارة',
    },
  };
}

export function appendOversightRecord(
  building: BuildingData,
  record: OversightChangeRecord
): BuildingData {
  const existing = building.oversightLog ?? [];
  const auditEvent = makeAuditEvent(
    'رئيس اتحاد الملاك',
    record.actionType === 'delete' ? 'PRESIDENT_OVERSIGHT_DELETE' : 'PRESIDENT_OVERSIGHT_EDIT',
    record.entityId,
    `${record.actionType === 'delete' ? 'حذف' : 'تعديل'} تحت رقابة المجلس: ${record.summary}`,
    record.reason
  );
  return {
    ...building,
    oversightLog: [record, ...existing].slice(0, 150),
    auditLog: [auditEvent, ...building.auditLog].slice(0, 200),
  };
}

export function presidentDeleteUnit(
  building: BuildingData,
  params: {
    unitId: string;
    actorRole: string;
    actorName: string;
    reason: string;
  }
): DomainResult<{ deletedUnit: Unit; oversight: OversightChangeRecord }> {
  const check = assertPresidentAndReason(params.actorRole, params.reason);
  if (!check.ok) return check;

  const target = building.units.find((u) => u.id === params.unitId);
  if (!target) {
    return { ok: false, code: 'UNIT_NOT_FOUND', error: 'الوحدة غير موجودة.' };
  }

  const removedCharges = building.charges.filter((c) => c.unitId === target.id);
  const removedAllocations = building.paymentAllocations.filter((a) => a.unitId === target.id);

  const record = createOversightRecord({
    actorName: params.actorName,
    actionType: 'delete',
    entityType: 'unit',
    entityId: target.id,
    entityLabel: `وحدة ${target.code}`,
    reason: check.cleanReason,
    summary: `حذف الوحدة ${target.code} (${target.floor}) مع ${removedCharges.length} مطالبة مرتبطة`,
    beforeSnapshot: {
      unit: target,
      charges: removedCharges,
      paymentAllocations: removedAllocations,
    },
  });

  const nextBuilding = appendOversightRecord(
    {
      ...building,
      units: building.units.filter((u) => u.id !== target.id),
      charges: building.charges.filter((c) => c.unitId !== target.id),
      paymentAllocations: building.paymentAllocations.filter((a) => a.unitId !== target.id),
    },
    record
  );

  return { ok: true, building: nextBuilding, data: { deletedUnit: target, oversight: record } };
}

export function presidentDeletePerson(
  building: BuildingData,
  params: {
    personId: string;
    actorRole: string;
    actorName: string;
    reason: string;
  }
): DomainResult<{ deletedPerson: Person; oversight: OversightChangeRecord }> {
  const check = assertPresidentAndReason(params.actorRole, params.reason);
  if (!check.ok) return check;

  const target = building.people.find((p) => p.id === params.personId);
  if (!target) {
    return { ok: false, code: 'PERSON_NOT_FOUND', error: 'السجل غير موجود.' };
  }

  const affectedUnits = building.units.filter(
    (u) => u.ownerId === target.id || u.tenantId === target.id
  );
  const fallbackOwnerId = building.people.find((p) => p.id !== target.id)?.id ?? '';

  const record = createOversightRecord({
    actorName: params.actorName,
    actionType: 'delete',
    entityType: 'person',
    entityId: target.id,
    entityLabel: target.name,
    reason: check.cleanReason,
    summary: `حذف السجل "${target.name}" (${target.role})`,
    beforeSnapshot: {
      person: target,
      affectedUnits,
    },
  });

  const nextUnits = building.units.map((u) => {
    if (u.ownerId === target.id || u.tenantId === target.id) {
      return {
        ...u,
        ownerId: u.ownerId === target.id ? fallbackOwnerId : u.ownerId,
        tenantId: u.tenantId === target.id ? undefined : u.tenantId,
      };
    }
    return u;
  });

  const nextBuilding = appendOversightRecord(
    {
      ...building,
      people: building.people.filter((p) => p.id !== target.id),
      units: nextUnits,
    },
    record
  );

  return { ok: true, building: nextBuilding, data: { deletedPerson: target, oversight: record } };
}

export function presidentEditCharge(
  building: BuildingData,
  params: {
    chargeId: string;
    title: string;
    category: ChargeItem['category'];
    period: string;
    dueDate: string;
    amountInput: string | number;
    actorRole: string;
    actorName: string;
    reason: string;
  }
): DomainResult<{ updatedCharge: ChargeItem; oversight: OversightChangeRecord }> {
  const check = assertPresidentAndReason(params.actorRole, params.reason);
  if (!check.ok) return check;

  const target = building.charges.find((c) => c.id === params.chargeId);
  if (!target) {
    return { ok: false, code: 'CHARGE_NOT_FOUND', error: 'المطالبة غير موجودة.' };
  }

  const parsed = parseEgpToMinor(params.amountInput, { allowZero: false });
  if (!parsed.ok) {
    return { ok: false, code: 'INVALID_AMOUNT', error: parsed.error };
  }

  const cleanTitle = params.title.trim();
  if (!cleanTitle) {
    return { ok: false, code: 'EMPTY_TITLE', error: 'عنوان المطالبة مطلوب.' };
  }

  const updatedCharge: ChargeItem = {
    ...target,
    title: cleanTitle,
    category: params.category,
    period: isCanonicalPeriod(params.period) ? params.period : target.period,
    dueDate: isValidIsoDate(params.dueDate) ? params.dueDate : target.dueDate,
    amountMinor: parsed.minor,
    amountEgp: minorToEgp(parsed.minor),
  };

  const unitCode = building.units.find((u) => u.id === target.unitId)?.code ?? target.unitId;
  const record = createOversightRecord({
    actorName: params.actorName,
    actionType: 'edit',
    entityType: 'charge',
    entityId: target.id,
    entityLabel: `مطالبة ${unitCode} — ${target.title}`,
    reason: check.cleanReason,
    summary: `تعديل مطالبة الوحدة ${unitCode} من ${formatMinorEgp(resolveAmountMinor(target.amountEgp, target.amountMinor))} إلى ${formatMinorEgp(parsed.minor)}`,
    beforeSnapshot: target,
    afterSnapshot: updatedCharge,
  });

  const nextBuilding = appendOversightRecord(
    {
      ...building,
      charges: building.charges.map((c) => (c.id === target.id ? updatedCharge : c)),
    },
    record
  );

  return { ok: true, building: nextBuilding, data: { updatedCharge, oversight: record } };
}

export function presidentDeleteCharge(
  building: BuildingData,
  params: {
    chargeId: string;
    actorRole: string;
    actorName: string;
    reason: string;
  }
): DomainResult<{ deletedCharge: ChargeItem; oversight: OversightChangeRecord }> {
  const check = assertPresidentAndReason(params.actorRole, params.reason);
  if (!check.ok) return check;

  const target = building.charges.find((c) => c.id === params.chargeId);
  if (!target) {
    return { ok: false, code: 'CHARGE_NOT_FOUND', error: 'المطالبة غير موجودة.' };
  }

  const removedAllocations = building.paymentAllocations.filter((a) => a.chargeId === target.id);
  const unitCode = building.units.find((u) => u.id === target.unitId)?.code ?? target.unitId;

  const record = createOversightRecord({
    actorName: params.actorName,
    actionType: 'delete',
    entityType: 'charge',
    entityId: target.id,
    entityLabel: `مطالبة ${unitCode} — ${target.title}`,
    reason: check.cleanReason,
    summary: `حذف مطالبة الوحدة ${unitCode} (${target.title}) بقيمة ${formatMinorEgp(resolveAmountMinor(target.amountEgp, target.amountMinor))}`,
    beforeSnapshot: {
      charge: target,
      paymentAllocations: removedAllocations,
    },
  });

  const nextBuilding = appendOversightRecord(
    {
      ...building,
      charges: building.charges.filter((c) => c.id !== target.id),
      paymentAllocations: building.paymentAllocations.filter((a) => a.chargeId !== target.id),
    },
    record
  );

  return { ok: true, building: nextBuilding, data: { deletedCharge: target, oversight: record } };
}

export function presidentEditIncomeExpense(
  building: BuildingData,
  params: {
    entryId: string;
    description: string;
    category: string;
    amountInput: string | number;
    date: string;
    accountId: FinancialAccountId;
    supplierName?: string;
    actorRole: string;
    actorName: string;
    reason: string;
  }
): DomainResult<{ updatedEntry: ExpenseIncomeEntry; oversight: OversightChangeRecord }> {
  const check = assertPresidentAndReason(params.actorRole, params.reason);
  if (!check.ok) return check;

  const target = building.incomeExpenses.find((e) => e.id === params.entryId);
  if (!target) {
    return { ok: false, code: 'ENTRY_NOT_FOUND', error: 'القيد المالي غير موجود.' };
  }

  const parsed = parseEgpToMinor(params.amountInput, { allowZero: false });
  if (!parsed.ok) {
    return { ok: false, code: 'INVALID_AMOUNT', error: parsed.error };
  }

  const updatedEntry: ExpenseIncomeEntry = {
    ...target,
    description: params.description.trim() || target.description,
    category: params.category.trim() || target.category,
    amountMinor: parsed.minor,
    amountEgp: minorToEgp(parsed.minor),
    date: isValidIsoDate(params.date) ? params.date : target.date,
    accountId: params.accountId,
    supplierName: params.supplierName?.trim() || undefined,
  };

  const record = createOversightRecord({
    actorName: params.actorName,
    actionType: 'edit',
    entityType: 'income_expense',
    entityId: target.id,
    entityLabel: `${target.type}: ${target.description}`,
    reason: check.cleanReason,
    summary: `تصحيح ${target.type} "${target.description}" من ${formatMinorEgp(resolveAmountMinor(target.amountEgp, target.amountMinor))} إلى ${formatMinorEgp(parsed.minor)}`,
    beforeSnapshot: target,
    afterSnapshot: updatedEntry,
  });

  const nextBuilding = appendOversightRecord(
    {
      ...building,
      incomeExpenses: building.incomeExpenses.map((e) => (e.id === target.id ? updatedEntry : e)),
    },
    record
  );

  return { ok: true, building: nextBuilding, data: { updatedEntry, oversight: record } };
}

export function presidentDeleteIncomeExpense(
  building: BuildingData,
  params: {
    entryId: string;
    actorRole: string;
    actorName: string;
    reason: string;
  }
): DomainResult<{ deletedEntry: ExpenseIncomeEntry; oversight: OversightChangeRecord }> {
  const check = assertPresidentAndReason(params.actorRole, params.reason);
  if (!check.ok) return check;

  const target = building.incomeExpenses.find((e) => e.id === params.entryId);
  if (!target) {
    return { ok: false, code: 'ENTRY_NOT_FOUND', error: 'القيد المالي غير موجود.' };
  }

  const record = createOversightRecord({
    actorName: params.actorName,
    actionType: 'delete',
    entityType: 'income_expense',
    entityId: target.id,
    entityLabel: `${target.type}: ${target.description}`,
    reason: check.cleanReason,
    summary: `حذف ${target.type} "${target.description}" بقيمة ${formatMinorEgp(resolveAmountMinor(target.amountEgp, target.amountMinor))}`,
    beforeSnapshot: target,
  });

  const nextBuilding = appendOversightRecord(
    {
      ...building,
      incomeExpenses: building.incomeExpenses.filter((e) => e.id !== target.id),
    },
    record
  );

  return { ok: true, building: nextBuilding, data: { deletedEntry: target, oversight: record } };
}

export function presidentDeleteReceipt(
  building: BuildingData,
  params: {
    receiptId: string;
    actorRole: string;
    actorName: string;
    reason: string;
  }
): DomainResult<{ deletedReceipt: Receipt; oversight: OversightChangeRecord }> {
  const check = assertPresidentAndReason(params.actorRole, params.reason);
  if (!check.ok) return check;

  const target = building.receipts.find((r) => r.id === params.receiptId);
  if (!target) {
    return { ok: false, code: 'RECEIPT_NOT_FOUND', error: 'الإيصال غير موجود.' };
  }

  const removedAllocations = building.paymentAllocations.filter((a) => a.receiptId === target.id);

  const record = createOversightRecord({
    actorName: params.actorName,
    actionType: 'delete',
    entityType: 'receipt',
    entityId: target.id,
    entityLabel: `إيصال ${target.receiptNumber}`,
    reason: check.cleanReason,
    summary: `حذف الإيصال ${target.receiptNumber} بقيمة ${formatMinorEgp(resolveAmountMinor(target.amountEgp, target.amountMinor))}`,
    beforeSnapshot: {
      receipt: target,
      paymentAllocations: removedAllocations,
    },
  });

  const nextBuilding = appendOversightRecord(
    {
      ...building,
      receipts: building.receipts.filter((r) => r.id !== target.id),
      paymentAllocations: building.paymentAllocations.filter((a) => a.receiptId !== target.id),
    },
    record
  );

  return { ok: true, building: nextBuilding, data: { deletedReceipt: target, oversight: record } };
}

export function presidentDeletePaymentSubmission(
  building: BuildingData,
  params: {
    submissionId: string;
    actorRole: string;
    actorName: string;
    reason: string;
  }
): DomainResult<{ deletedSubmission: PaymentSubmission; oversight: OversightChangeRecord }> {
  const check = assertPresidentAndReason(params.actorRole, params.reason);
  if (!check.ok) return check;

  const target = building.paymentSubmissions.find((s) => s.id === params.submissionId);
  if (!target) {
    return { ok: false, code: 'SUBMISSION_NOT_FOUND', error: 'طلب السداد غير موجود.' };
  }

  const record = createOversightRecord({
    actorName: params.actorName,
    actionType: 'delete',
    entityType: 'payment_submission',
    entityId: target.id,
    entityLabel: `طلب سداد ${target.referenceNumber}`,
    reason: check.cleanReason,
    summary: `حذف طلب سداد مرجع ${target.referenceNumber} بقيمة ${formatMinorEgp(resolveAmountMinor(target.amountEgp, target.amountMinor))}`,
    beforeSnapshot: target,
  });

  const nextBuilding = appendOversightRecord(
    {
      ...building,
      paymentSubmissions: building.paymentSubmissions.filter((s) => s.id !== target.id),
    },
    record
  );

  return { ok: true, building: nextBuilding, data: { deletedSubmission: target, oversight: record } };
}

export function presidentUpdateAccount(
  building: BuildingData,
  params: {
    accountId: FinancialAccountId;
    openingBalanceInput: string | number;
    label: string;
    subtitle: string;
    institution: string;
    actorRole: string;
    actorName: string;
    reason: string;
  }
): DomainResult<{ oversight: OversightChangeRecord }> {
  const check = assertPresidentAndReason(params.actorRole, params.reason);
  if (!check.ok) return check;

  const parsed = parseEgpToMinor(params.openingBalanceInput, { allowZero: true });
  if (!parsed.ok) {
    return { ok: false, code: 'INVALID_AMOUNT', error: parsed.error };
  }

  const prevBalance = building.openingBalances[params.accountId] ?? 0;
  const prevMeta = building.accountMeta[params.accountId];
  const nextBalance = minorToEgp(parsed.minor);
  const nextMeta = {
    label: params.label.trim() || prevMeta.label,
    subtitle: params.subtitle.trim() || prevMeta.subtitle,
    institution: params.institution.trim() || prevMeta.institution,
  };

  const record = createOversightRecord({
    actorName: params.actorName,
    actionType: 'edit',
    entityType: 'account',
    entityId: params.accountId,
    entityLabel: prevMeta.label,
    reason: check.cleanReason,
    summary: `تعديل الحساب "${prevMeta.label}" — الرصيد الافتتاحي من ${prevBalance} إلى ${nextBalance} ${getCurrencySymbol(building.currency)}`,
    beforeSnapshot: {
      accountId: params.accountId,
      openingBalance: prevBalance,
      meta: prevMeta,
    },
    afterSnapshot: {
      accountId: params.accountId,
      openingBalance: nextBalance,
      meta: nextMeta,
    },
  });

  const nextBuilding = appendOversightRecord(
    {
      ...building,
      openingBalances: {
        ...building.openingBalances,
        [params.accountId]: nextBalance,
      },
      accountMeta: {
        ...building.accountMeta,
        [params.accountId]: nextMeta,
      },
    },
    record
  );

  return { ok: true, building: nextBuilding, data: { oversight: record } };
}

export function reviewOversightChange(
  building: BuildingData,
  params: {
    recordId: string;
    reviewerRole: string;
    reviewerName: string;
    decision: 'approved' | 'objected';
    note?: string;
    rollback?: boolean;
  }
): DomainResult<{ record: OversightChangeRecord; affectedSections: string[]; restoredRoot?: boolean }> {
  if (
    params.reviewerRole !== 'أمين الصندوق' &&
    params.reviewerRole !== 'عضو مجلس إدارة'
  ) {
    return {
      ok: false,
      code: 'OVERSIGHT_ROLE_DENIED',
      error: 'المراجعة والرقابة متاحة فقط لأمين الصندوق أو عضو مجلس الإدارة.',
    };
  }

  const list = building.oversightLog ?? [];
  const target = list.find((r) => r.id === params.recordId);
  if (!target) {
    return { ok: false, code: 'RECORD_NOT_FOUND', error: 'سجل الرقابة غير موجود.' };
  }

  const cleanNote = (params.note ?? '').trim();
  if (params.decision === 'objected' && cleanNote.length < 3) {
    return {
      ok: false,
      code: 'NOTE_REQUIRED',
      error: 'يجب كتابة سبب الاعتراض (3 أحرف على الأقل).',
    };
  }

  const nowIso = new Date().toISOString();
  const reviewerDecision = {
    status: params.decision,
    reviewerRole: params.reviewerRole as 'أمين الصندوق' | 'عضو مجلس إدارة',
    reviewerName: params.reviewerName.trim() || params.reviewerRole,
    note: cleanNote || undefined,
    reviewedAt: nowIso,
  };

  let nextBuilding: BuildingData = { ...building };
  const affectedSections = new Set<string>(['governance']);
  let restoredRoot = false;
  let didRollback = Boolean(target.rolledBack);

  if (params.rollback && !target.rolledBack && target.beforeSnapshot !== undefined) {
    const snap = target.beforeSnapshot as Record<string, unknown>;
    switch (target.entityType) {
      case 'building': {
        nextBuilding = {
          ...nextBuilding,
          name: String(snap.name ?? nextBuilding.name),
          associationName: String(snap.associationName ?? nextBuilding.associationName),
          city: String(snap.city ?? nextBuilding.city),
          district: String(snap.district ?? nextBuilding.district),
          address: String(snap.address ?? nextBuilding.address),
          totalFloors: Number(snap.totalFloors ?? nextBuilding.totalFloors),
          builtYear: Number(snap.builtYear ?? nextBuilding.builtYear),
        };
        restoredRoot = true;
        didRollback = true;
        break;
      }
      case 'account': {
        const accountId = snap.accountId as FinancialAccountId;
        if (accountId && (accountId === 'cash' || accountId === 'bank' || accountId === 'reserve')) {
          nextBuilding = {
            ...nextBuilding,
            openingBalances: {
              ...nextBuilding.openingBalances,
              [accountId]: Number(snap.openingBalance ?? 0),
            },
            accountMeta: {
              ...nextBuilding.accountMeta,
              [accountId]: snap.meta as BuildingData['accountMeta']['cash'],
            },
          };
          restoredRoot = true;
          didRollback = true;
        }
        break;
      }
      case 'unit': {
        if (target.actionType === 'delete') {
          const restoredUnit = snap.unit as Unit | undefined;
          const restoredCharges = (snap.charges as ChargeItem[] | undefined) ?? [];
          const restoredAllocs = (snap.paymentAllocations as PaymentAllocationRecord[] | undefined) ?? [];
          if (restoredUnit) {
            nextBuilding = {
              ...nextBuilding,
              units: nextBuilding.units.some((u) => u.id === restoredUnit.id)
                ? nextBuilding.units
                : [...nextBuilding.units, restoredUnit],
              charges: [
                ...nextBuilding.charges,
                ...restoredCharges.filter((rc) => !nextBuilding.charges.some((c) => c.id === rc.id)),
              ],
              paymentAllocations: [
                ...nextBuilding.paymentAllocations,
                ...restoredAllocs.filter(
                  (ra) => !nextBuilding.paymentAllocations.some((a) => a.id === ra.id)
                ),
              ],
            };
            affectedSections.add('units');
            affectedSections.add('charges');
            affectedSections.add('payments');
            didRollback = true;
          }
        } else {
          const prevUnit = snap as unknown as Unit;
          nextBuilding = {
            ...nextBuilding,
            units: nextBuilding.units.map((u) => (u.id === prevUnit.id ? prevUnit : u)),
          };
          affectedSections.add('units');
          didRollback = true;
        }
        break;
      }
      case 'person': {
        if (target.actionType === 'delete') {
          const restoredPerson = snap.person as Person | undefined;
          const affectedUnits = (snap.affectedUnits as Unit[] | undefined) ?? [];
          if (restoredPerson) {
            nextBuilding = {
              ...nextBuilding,
              people: nextBuilding.people.some((p) => p.id === restoredPerson.id)
                ? nextBuilding.people
                : [...nextBuilding.people, restoredPerson],
              units: nextBuilding.units.map((u) => affectedUnits.find((au) => au.id === u.id) ?? u),
            };
            affectedSections.add('people');
            affectedSections.add('units');
            didRollback = true;
          }
        } else {
          const prevPerson = snap as unknown as Person;
          nextBuilding = {
            ...nextBuilding,
            people: nextBuilding.people.map((p) => (p.id === prevPerson.id ? prevPerson : p)),
          };
          affectedSections.add('people');
          didRollback = true;
        }
        break;
      }
      case 'charge': {
        if (target.actionType === 'delete') {
          const restoredCharge = snap.charge as ChargeItem | undefined;
          const restoredAllocs = (snap.paymentAllocations as PaymentAllocationRecord[] | undefined) ?? [];
          if (restoredCharge) {
            nextBuilding = {
              ...nextBuilding,
              charges: nextBuilding.charges.some((c) => c.id === restoredCharge.id)
                ? nextBuilding.charges
                : [...nextBuilding.charges, restoredCharge],
              paymentAllocations: [
                ...nextBuilding.paymentAllocations,
                ...restoredAllocs.filter(
                  (ra) => !nextBuilding.paymentAllocations.some((a) => a.id === ra.id)
                ),
              ],
            };
            affectedSections.add('charges');
            affectedSections.add('payments');
            didRollback = true;
          }
        } else {
          const prevCharge = snap as unknown as ChargeItem;
          nextBuilding = {
            ...nextBuilding,
            charges: nextBuilding.charges.map((c) => (c.id === prevCharge.id ? prevCharge : c)),
          };
          affectedSections.add('charges');
          didRollback = true;
        }
        break;
      }
      case 'income_expense': {
        const prevEntry = snap as unknown as ExpenseIncomeEntry;
        if (target.actionType === 'delete') {
          nextBuilding = {
            ...nextBuilding,
            incomeExpenses: nextBuilding.incomeExpenses.some((e) => e.id === prevEntry.id)
              ? nextBuilding.incomeExpenses
              : [prevEntry, ...nextBuilding.incomeExpenses],
          };
        } else {
          nextBuilding = {
            ...nextBuilding,
            incomeExpenses: nextBuilding.incomeExpenses.map((e) =>
              e.id === prevEntry.id ? prevEntry : e
            ),
          };
        }
        affectedSections.add('expenses');
        didRollback = true;
        break;
      }
      case 'receipt': {
        const restoredReceipt = snap.receipt as Receipt | undefined;
        const restoredAllocs = (snap.paymentAllocations as PaymentAllocationRecord[] | undefined) ?? [];
        if (restoredReceipt) {
          nextBuilding = {
            ...nextBuilding,
            receipts: nextBuilding.receipts.some((r) => r.id === restoredReceipt.id)
              ? nextBuilding.receipts
              : [restoredReceipt, ...nextBuilding.receipts],
            paymentAllocations: [
              ...nextBuilding.paymentAllocations,
              ...restoredAllocs.filter(
                (ra) => !nextBuilding.paymentAllocations.some((a) => a.id === ra.id)
              ),
            ],
          };
          affectedSections.add('payments');
          didRollback = true;
        }
        break;
      }
      case 'payment_submission': {
        const prevSub = snap as unknown as PaymentSubmission;
        nextBuilding = {
          ...nextBuilding,
          paymentSubmissions: nextBuilding.paymentSubmissions.some((s) => s.id === prevSub.id)
            ? nextBuilding.paymentSubmissions
            : [prevSub, ...nextBuilding.paymentSubmissions],
        };
        didRollback = true;
        break;
      }
      case 'supplier': {
        const prevSup = snap as unknown as Supplier;
        nextBuilding = {
          ...nextBuilding,
          suppliers:
            target.actionType === 'delete'
              ? nextBuilding.suppliers.some((s) => s.id === prevSup.id)
                ? nextBuilding.suppliers
                : [...nextBuilding.suppliers, prevSup]
              : nextBuilding.suppliers.map((s) => (s.id === prevSup.id ? prevSup : s)),
        };
        affectedSections.add('operations');
        didRollback = true;
        break;
      }
      case 'inventory': {
        const prevInv = snap as unknown as InventoryItem;
        nextBuilding = {
          ...nextBuilding,
          inventory:
            target.actionType === 'delete'
              ? nextBuilding.inventory.some((i) => i.id === prevInv.id)
                ? nextBuilding.inventory
                : [...nextBuilding.inventory, prevInv]
              : nextBuilding.inventory.map((i) => (i.id === prevInv.id ? prevInv : i)),
        };
        affectedSections.add('operations');
        didRollback = true;
        break;
      }
      case 'meeting': {
        const prevMeet = snap as unknown as MeetingAgendaItem;
        nextBuilding = {
          ...nextBuilding,
          meetings:
            target.actionType === 'delete'
              ? nextBuilding.meetings.some((m) => m.id === prevMeet.id)
                ? nextBuilding.meetings
                : [prevMeet, ...nextBuilding.meetings]
              : nextBuilding.meetings.map((m) => (m.id === prevMeet.id ? prevMeet : m)),
        };
        affectedSections.add('governance');
        didRollback = true;
        break;
      }
      case 'ticket': {
        const prevTk = snap as unknown as MaintenanceTicket;
        nextBuilding = {
          ...nextBuilding,
          tickets:
            target.actionType === 'delete'
              ? nextBuilding.tickets.some((t) => t.id === prevTk.id)
                ? nextBuilding.tickets
                : [prevTk, ...nextBuilding.tickets]
              : nextBuilding.tickets.map((t) => (t.id === prevTk.id ? prevTk : t)),
        };
        didRollback = true;
        break;
      }
      case 'invitation': {
        const prevInv = snap as unknown as Invitation;
        nextBuilding = {
          ...nextBuilding,
          invitations: nextBuilding.invitations.some((i) => i.id === prevInv.id)
            ? nextBuilding.invitations
            : [prevInv, ...nextBuilding.invitations],
        };
        didRollback = true;
        break;
      }
      default:
        break;
    }
  }

  const updatedRecord: OversightChangeRecord = {
    ...target,
    treasurerReview:
      params.reviewerRole === 'أمين الصندوق' ? reviewerDecision : target.treasurerReview,
    boardReview:
      params.reviewerRole === 'عضو مجلس إدارة' ? reviewerDecision : target.boardReview,
    rolledBack: didRollback || undefined,
    rolledBackAt: didRollback && !target.rolledBack ? nowIso : target.rolledBackAt,
    rolledBackByRole:
      didRollback && !target.rolledBack ? params.reviewerRole : target.rolledBackByRole,
    rollbackNote: didRollback && !target.rolledBack ? cleanNote || undefined : target.rollbackNote,
  };

  const auditEvent = makeAuditEvent(
    params.reviewerRole,
    didRollback && !target.rolledBack ? 'OVERSIGHT_ROLLED_BACK' : 'OVERSIGHT_REVIEWED',
    target.entityId,
    `${params.reviewerRole}: ${
      didRollback && !target.rolledBack
        ? 'اعتراض واستعادة الحالة السابقة'
        : params.decision === 'approved'
        ? 'اعتماد ومطابقة تعديل الرئيس'
        : 'تسجيل اعتراض رقابي'
    } — ${target.entityLabel}`,
    cleanNote || undefined
  );

  nextBuilding = {
    ...nextBuilding,
    oversightLog: list.map((r) => (r.id === updatedRecord.id ? updatedRecord : r)),
    auditLog: [auditEvent, ...nextBuilding.auditLog].slice(0, 200),
  };

  return {
    ok: true,
    building: nextBuilding,
    data: {
      record: updatedRecord,
      affectedSections: Array.from(affectedSections),
      restoredRoot,
    },
  };
}
