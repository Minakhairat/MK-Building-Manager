import type {
  AllocationMethod,
  BankOverdraftPolicy,
  BuildingData,
  ChargeItem,
  CustomAllocationDraft,
  DemoAuditEvent,
  DemoRole,
  ExpenseIncomeEntry,
  FinancialAccountId,
  Receipt,
  Unit,
} from '../types';
import {
  computeAccountDetails,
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
      assessmentRuns: [...building.assessmentRuns, runRecord],
      auditLog: [auditEvent, ...building.auditLog],
    },
    data: {
      assessmentRunId: runId,
      createdCharges,
      totalAmountMinor: evaluation.totalAllocatedMinor,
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

  // DEF-ACC-003: Overdraft Policy Enforcement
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
    status: 'posted',
    isReversal: false,
    actorRole: String(actorRole),
    createdAtIso: new Date().toISOString(),
    overdraftAuthorizedBy,
    overdraftReason,
  };

  const auditEvent = makeAuditEvent(
    String(actorRole),
    'INCOME_EXPENSE_POSTED',
    entryId,
    `DEMO ONLY: ترحيل ${newEntry.type} بقيمة ${formatMinorEgp(amountMinor)} على ${building.accountMeta[payload.accountId].label}`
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
  };

  const auditEvent = makeAuditEvent(
    payload.issuedBy,
    'RECEIPT_ISSUED',
    newReceipt.id,
    `DEMO ONLY: إصدار إيصال ${receiptNumber} بقيمة ${formatMinorEgp(parsedSubAmount.minor)} للوحدة ${sub.unitId}`
  );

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
      auditLog: [auditEvent, ...building.auditLog],
    },
    data: newReceipt,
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
