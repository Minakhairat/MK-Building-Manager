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
  PaymentAllocationRecord,
  Receipt,
  Unit,
} from '../types';
import {
  computeAccountDetails,
  computeUnitChargeLedger,
  evaluateAllocation,
  formatMinorEgp,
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
  }
): DomainResult<Receipt> {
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
  if (sub.status !== 'قيد المراجعة') {
    return {
      ok: false,
      code: 'SUBMISSION_ALREADY_PROCESSED',
      error: 'تمت معالجة طلب السداد مسبقاً ولا يمكن اعتماده مرة أخرى.',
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
      `DEMO ONLY: إصدار إيصال ${receiptNumber} بقيمة ${formatMinorEgp(parsedSubAmount.minor)} للوحدة ${sub.unitId}`
    ),
  ];

  if (newAllocations.length > 0) {
    const allocatedTotal = newAllocations.reduce((s, a) => s + a.amountMinor, 0);
    auditEvents.unshift(
      makeAuditEvent(
        payload.issuedBy,
        'PAYMENT_ALLOCATED',
        newReceipt.id,
        `DEMO ONLY: تخصيص FIFO بقيمة ${formatMinorEgp(allocatedTotal)} على ${newAllocations.length} مطالبة (فائض مقدم 2100: ${formatMinorEgp(remainingToAllocate)})`
      )
    );
  }

  return {
    ok: true,
    building: {
      ...building,
      receiptSequences: {
        ...building.receiptSequences,
        [fiscalYear]: nextSeq,
      },
      paymentSubmissions: building.paymentSubmissions.map((s) =>
        s.id === sub.id ? { ...s, status: 'معتمد' } : s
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

  return {
    ok: true,
    building: {
      ...building,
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

export function addUnitToBuilding(
  building: BuildingData,
  input: Omit<Unit, 'id'>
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

  const parsedDues = parseEgpToMinor(input.monthlyBaseDuesEgp, {
    allowZero: false,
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

  return {
    ok: true,
    building: {
      ...building,
      units: [...building.units, newUnit],
    },
    data: newUnit,
  };
}

export function updateUnitInBuilding(
  building: BuildingData,
  input: Unit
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

  const parsedDues = parseEgpToMinor(input.monthlyBaseDuesEgp, {
    allowZero: false,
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

  return {
    ok: true,
    building: {
      ...building,
      units: building.units.map((u) => (u.id === updated.id ? updated : u)),
    },
    data: updated,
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
