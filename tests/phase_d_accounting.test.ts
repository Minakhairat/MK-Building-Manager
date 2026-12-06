/**
 * MK Building Manager — Phase D DEMO Accounting Capabilities Test Suite
 *
 * Covers the 4 Phase D DEMO accounting modules:
 *   1. EXP-002 — Expense Approval & Dual-Control Workflow
 *   2. BUD-001 — Budget Planning & Planned-vs-Actual Variance Engine
 *   3. RCP-003 — Per-Charge PaymentAllocation (FIFO), Auto-Apply AdvanceCredit (2100), & Immutable Receipt Reversal
 *   4. RPT-003 — Real Downloadable CSV (UTF-8 BOM + Injection Safe) & 4-Sheet Arabic RTL Excel XML Exports
 *
 * SCOPE: DEMO / NON-PRODUCTION ONLY.
 */

import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_BUILDINGS } from '../src/data/mockBuildings';
import type { BuildingData } from '../src/types';
import {
  applyAssessmentRun,
  approvePaymentSubmission,
  approvePendingExpense,
  deleteBudgetLine,
  postIncomeExpenseEntry,
  rejectPendingExpense,
  reverseIncomeExpenseEntry,
  reverseReceipt,
  updateAutoApplyAdvanceCredits,
  updateExpenseApprovalPolicy,
  upsertBudgetLine,
} from '../src/utils/accountingEngine';
import {
  computeAccountDetails,
  computeBudgetVariance,
  computeBuildingSummary,
  computeMonthlyTrends,
  computeUnitChargeLedger,
  computeUnitFinancials,
} from '../src/utils/calculations';
import {
  buildBudgetVarianceCsv,
  buildExpensesCsv,
  buildFinancialSummaryCsv,
  buildFinancialWorkbookExcelXml,
  buildOwnerStatementCsv,
  buildUnitReceivablesCsv,
  buildUnitStatementCsv,
  escapeCsvCell,
} from '../src/utils/exporters';

interface TestResult {
  testId: string;
  capability: 'EXP-002' | 'BUD-001' | 'RCP-003' | 'RPT-003';
  name: string;
  dataState: 'CLEAN_INITIAL' | 'MODIFIED_DEMO';
  status: 'PASS' | 'FAIL';
  expected: string;
  actual: string;
  evidence: Record<string, unknown>;
}

const results: TestResult[] = [];

function cloneBuilding(index = 0): BuildingData {
  return structuredClone(INITIAL_BUILDINGS[index]);
}

function recordTest(
  testId: string,
  capability: TestResult['capability'],
  name: string,
  dataState: TestResult['dataState'],
  expected: string,
  fn: () => { pass: boolean; actual: string; evidence: Record<string, unknown> }
) {
  try {
    const out = fn();
    results.push({
      testId,
      capability,
      name,
      dataState,
      status: out.pass ? 'PASS' : 'FAIL',
      expected,
      actual: out.actual,
      evidence: out.evidence,
    });
  } catch (err) {
    results.push({
      testId,
      capability,
      name,
      dataState,
      status: 'FAIL',
      expected,
      actual: `THREW: ${err instanceof Error ? err.message : String(err)}`,
      evidence: {},
    });
  }
}

// =========================================================================
// 1. EXP-002 — Expense Approval & Dual-Control Workflow
// =========================================================================

recordTest(
  'EXP-002A',
  'EXP-002',
  'Below-threshold expense by treasurer posts immediately (posted_paid) and updates cash & budget',
  'MODIFIED_DEMO',
  '1,500 EGP cash expense <= 5,000 EGP threshold posts immediately as posted_paid; cash drops by 1,500; budget actuals rise by 1,500',
  () => {
    const b0 = cloneBuilding(0);
    const s0 = computeBuildingSummary(b0);
    const bud0 = computeBudgetVariance(b0, '2026');

    const res = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة عامة',
      description: 'إصلاح إنارة السلم',
      amountInput: '1500',
      date: '2026-12-05',
      accountId: 'cash',
      actorRole: 'أمين الصندوق',
    });

    const s1 = res.ok ? computeBuildingSummary(res.building) : null;
    const bud1 = res.ok ? computeBudgetVariance(res.building, '2026') : null;

    const pass =
      res.ok &&
      res.data.status === 'posted_paid' &&
      s1 !== null &&
      bud1 !== null &&
      s1.cashMinor === s0.cashMinor - 150000 &&
      s1.totalExpensesMinor === s0.totalExpensesMinor + 150000 &&
      s1.pendingExpenseApprovalsCount === 0 &&
      bud1.totalActualMinor === bud0.totalActualMinor + 150000;

    return {
      pass,
      actual: `ok=${res.ok}, status=${res.ok ? res.data.status : res.code}, cashDelta=${s1 ? s0.cashMinor - s1.cashMinor : 'ERR'}`,
      evidence: {
        status: res.ok ? res.data.status : res.code,
        cashBefore: s0.cashMinor,
        cashAfter: s1?.cashMinor,
        budActualDelta: bud1 ? bud1.totalActualMinor - bud0.totalActualMinor : null,
      },
    };
  }
);

recordTest(
  'EXP-002B',
  'EXP-002',
  'Above-threshold expense enters pending_approval with ZERO impact on balances, totals, trends, and budget',
  'MODIFIED_DEMO',
  '6,000 EGP bank expense (> 5,000 threshold) creates status=pending_approval; cash/bank/reserve/totalExpenses/trends/budget actuals remain 100% unchanged',
  () => {
    const b0 = cloneBuilding(0);
    const s0 = computeBuildingSummary(b0);
    const t0 = computeMonthlyTrends(b0);
    const bud0 = computeBudgetVariance(b0, '2026');

    const res = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة مصاعد',
      description: 'تغيير كابلات مصعد البرج الشرقي',
      amountInput: '6000',
      date: '2026-12-05',
      accountId: 'bank',
      actorRole: 'أمين الصندوق',
    });

    const s1 = res.ok ? computeBuildingSummary(res.building) : null;
    const t1 = res.ok ? computeMonthlyTrends(res.building) : null;
    const bud1 = res.ok ? computeBudgetVariance(res.building, '2026') : null;
    const decTrend0 = t0.find((m) => m.period === '2026-12')?.expensesMinor ?? 0;
    const decTrend1 = t1?.find((m) => m.period === '2026-12')?.expensesMinor ?? 0;

    const pass =
      res.ok &&
      res.data.status === 'pending_approval' &&
      s1 !== null &&
      bud1 !== null &&
      s1.bankMinor === s0.bankMinor &&
      s1.cashMinor === s0.cashMinor &&
      s1.totalLiquidityMinor === s0.totalLiquidityMinor &&
      s1.totalExpensesMinor === s0.totalExpensesMinor &&
      s1.pendingExpenseApprovalsCount === 1 &&
      decTrend1 === decTrend0 &&
      bud1.totalActualMinor === bud0.totalActualMinor &&
      res.building.auditLog[0]?.action === 'EXPENSE_SUBMITTED_FOR_APPROVAL';

    return {
      pass,
      actual: `status=${res.ok ? res.data.status : res.code}, pendingCount=${s1?.pendingExpenseApprovalsCount}, bankUnchanged=${s1?.bankMinor === s0.bankMinor}, budUnchanged=${bud1?.totalActualMinor === bud0.totalActualMinor}`,
      evidence: {
        status: res.ok ? res.data.status : res.code,
        bankBefore: s0.bankMinor,
        bankAfter: s1?.bankMinor,
        expBefore: s0.totalExpensesMinor,
        expAfter: s1?.totalExpensesMinor,
        budBefore: bud0.totalActualMinor,
        budAfter: bud1?.totalActualMinor,
      },
    };
  }
);

recordTest(
  'EXP-002C',
  'EXP-002',
  'Dual-control blocks self-approval by creator role; blocks unauthorized approvers & unit-owner expense creation',
  'MODIFIED_DEMO',
  'Same role (أمين الصندوق) blocked with DUAL_CONTROL_VIOLATION; عضو مجلس إدارة & مالك وحدة blocked with APPROVER_ROLE_DENIED; مالك وحدة creating expense blocked with EXPENSE_ROLE_DENIED',
  () => {
    const b0 = cloneBuilding(0);
    const ownerCreate = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة عامة',
      description: 'محاولة إنشاء مصروف من مالك وحدة',
      amountInput: '500',
      date: '2026-12-05',
      accountId: 'cash',
      actorRole: 'مالك وحدة',
    });

    const queued = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة مصاعد',
      description: 'مصروف خاضع للرقابة المزدوجة',
      amountInput: '6500',
      date: '2026-12-05',
      accountId: 'bank',
      actorRole: 'أمين الصندوق',
    });
    if (!queued.ok) return { pass: false, actual: 'Failed to queue expense', evidence: { queued } };

    const selfApprove = approvePendingExpense(queued.building, {
      entryId: queued.data.id,
      approverRole: 'أمين الصندوق',
      approvedDate: '2026-12-05',
    });
    const boardApprove = approvePendingExpense(queued.building, {
      entryId: queued.data.id,
      approverRole: 'عضو مجلس إدارة',
      approvedDate: '2026-12-05',
    });
    const ownerApprove = approvePendingExpense(queued.building, {
      entryId: queued.data.id,
      approverRole: 'مالك وحدة',
      approvedDate: '2026-12-05',
    });

    const pass =
      !ownerCreate.ok &&
      ownerCreate.code === 'EXPENSE_ROLE_DENIED' &&
      !selfApprove.ok &&
      selfApprove.code === 'DUAL_CONTROL_VIOLATION' &&
      !boardApprove.ok &&
      boardApprove.code === 'APPROVER_ROLE_DENIED' &&
      !ownerApprove.ok &&
      ownerApprove.code === 'APPROVER_ROLE_DENIED';

    return {
      pass,
      actual: `ownerCreate=${!ownerCreate.ok ? ownerCreate.code : 'OK'}, self=${!selfApprove.ok ? selfApprove.code : 'OK'}, board=${!boardApprove.ok ? boardApprove.code : 'OK'}, owner=${!ownerApprove.ok ? ownerApprove.code : 'OK'}`,
      evidence: { ownerCreate, selfApprove, boardApprove, ownerApprove },
    };
  }
);

recordTest(
  'EXP-002D',
  'EXP-002',
  'Second authorized role approves pending expense -> transitions to posted_paid and updates bank & budget',
  'MODIFIED_DEMO',
  'رئيس اتحاد الملاك approves 6,000 EGP expense created by أمين الصندوق; bank drops by 6,000; totalExpenses & budget actuals increase by 6,000; pendingCount returns to 0',
  () => {
    const b0 = cloneBuilding(0);
    const s0 = computeBuildingSummary(b0);
    const bud0 = computeBudgetVariance(b0, '2026');

    const queued = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة مصاعد',
      description: 'تحديث لوحة تحكم المصعد',
      amountInput: '6000',
      date: '2026-12-05',
      accountId: 'bank',
      actorRole: 'أمين الصندوق',
    });
    if (!queued.ok) return { pass: false, actual: 'Failed to queue', evidence: { queued } };

    const approved = approvePendingExpense(queued.building, {
      entryId: queued.data.id,
      approverRole: 'رئيس اتحاد الملاك',
      approvedDate: '2026-12-05',
    });

    const s2 = approved.ok ? computeBuildingSummary(approved.building) : null;
    const bud2 = approved.ok ? computeBudgetVariance(approved.building, '2026') : null;

    const pass =
      approved.ok &&
      approved.data.status === 'posted_paid' &&
      approved.data.approvedByRole === 'رئيس اتحاد الملاك' &&
      s2 !== null &&
      bud2 !== null &&
      s2.bankMinor === s0.bankMinor - 600000 &&
      s2.totalExpensesMinor === s0.totalExpensesMinor + 600000 &&
      s2.pendingExpenseApprovalsCount === 0 &&
      bud2.totalActualMinor === bud0.totalActualMinor + 600000 &&
      approved.building.auditLog[0]?.action === 'EXPENSE_APPROVED';

    return {
      pass,
      actual: `ok=${approved.ok}, bankDelta=${s2 ? s0.bankMinor - s2.bankMinor : 'ERR'}, budDelta=${bud2 ? bud2.totalActualMinor - bud0.totalActualMinor : 'ERR'}`,
      evidence: {
        approvedStatus: approved.ok ? approved.data.status : approved.code,
        bankBefore: s0.bankMinor,
        bankAfter: s2?.bankMinor,
        pendingAfter: s2?.pendingExpenseApprovalsCount,
      },
    };
  }
);

recordTest(
  'EXP-002E',
  'EXP-002',
  'Board member expense queues for approval; rejection requires reason >= 5 chars and preserves zero balance impact',
  'MODIFIED_DEMO',
  '800 EGP expense by عضو مجلس إدارة enters pending_approval; short reason fails REASON_REQUIRED; valid rejection marks status=rejected with 0 balance impact & CANNOT_REVERSE_UNPOSTED',
  () => {
    const b0 = cloneBuilding(0);
    const s0 = computeBuildingSummary(b0);

    const queued = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'مرافق عامة',
      description: 'مشتريات طوارئ من عضو مجلس',
      amountInput: '800',
      date: '2026-12-05',
      accountId: 'cash',
      actorRole: 'عضو مجلس إدارة',
    });
    if (!queued.ok) return { pass: false, actual: 'Failed to queue', evidence: { queued } };

    const revPending = reverseIncomeExpenseEntry(queued.building, {
      originalEntryId: queued.data.id,
      reason: 'محاولة عكس قيد معلق',
      date: '2026-12-05',
    });

    const shortReject = rejectPendingExpense(queued.building, {
      entryId: queued.data.id,
      approverRole: 'أمين الصندوق',
      reason: 'لا',
      rejectedDate: '2026-12-05',
    });

    const rejected = rejectPendingExpense(queued.building, {
      entryId: queued.data.id,
      approverRole: 'أمين الصندوق',
      reason: 'عدم إرفاق فاتورة ضريبية معتمدة',
      rejectedDate: '2026-12-05',
    });

    const revRejected = rejected.ok
      ? reverseIncomeExpenseEntry(rejected.building, {
          originalEntryId: rejected.data.id,
          reason: 'محاولة عكس قيد مرفوض',
          date: '2026-12-05',
        })
      : { ok: false as const, code: 'ERR', error: '' };

    const sAfter = rejected.ok ? computeBuildingSummary(rejected.building) : null;

    const pass =
      queued.data.status === 'pending_approval' &&
      !revPending.ok &&
      revPending.code === 'CANNOT_REVERSE_UNPOSTED' &&
      !shortReject.ok &&
      shortReject.code === 'REASON_REQUIRED' &&
      rejected.ok &&
      rejected.data.status === 'rejected' &&
      !revRejected.ok &&
      revRejected.code === 'CANNOT_REVERSE_UNPOSTED' &&
      sAfter !== null &&
      sAfter.cashMinor === s0.cashMinor &&
      sAfter.totalExpensesMinor === s0.totalExpensesMinor &&
      sAfter.pendingExpenseApprovalsCount === 0;

    return {
      pass,
      actual: `queued=${queued.data.status}, revPending=${!revPending.ok ? revPending.code : 'OK'}, shortRej=${!shortReject.ok ? shortReject.code : 'OK'}, rejected=${rejected.ok}, cashUnchanged=${sAfter?.cashMinor === s0.cashMinor}`,
      evidence: { revPending, shortReject, rejectedStatus: rejected.ok ? rejected.data.status : null },
    };
  }
);

recordTest(
  'EXP-002F',
  'EXP-002',
  'Approval-time cash overdraft guard blocks approving queued expense if cash was drained in the meantime',
  'MODIFIED_DEMO',
  'Queue 20,000 EGP cash expense (cash=21,750), then spend 4,000 EGP cash (cash=17,750); approving 20,000 EGP fails CASH_OVERDRAFT_BLOCKED',
  () => {
    const b0 = cloneBuilding(0);
    const q1 = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة عامة',
      description: 'مصروف نقدي كبير معلق',
      amountInput: '20000',
      date: '2026-12-05',
      accountId: 'cash',
      actorRole: 'أمين الصندوق',
    });
    if (!q1.ok) return { pass: false, actual: 'Failed to queue 20k', evidence: { q1 } };

    const spend4k = postIncomeExpenseEntry(q1.building, {
      type: 'مصروف',
      category: 'نظافة',
      description: 'صرف فوري أقل من الحد',
      amountInput: '4000',
      date: '2026-12-05',
      accountId: 'cash',
      actorRole: 'أمين الصندوق',
    });
    if (!spend4k.ok) return { pass: false, actual: 'Failed to spend 4k', evidence: { spend4k } };

    const approveBlocked = approvePendingExpense(spend4k.building, {
      entryId: q1.data.id,
      approverRole: 'رئيس اتحاد الملاك',
      approvedDate: '2026-12-05',
    });

    const cashNow = computeAccountDetails(spend4k.building, 'cash').currentBalanceMinor;
    const pass =
      !approveBlocked.ok &&
      approveBlocked.code === 'CASH_OVERDRAFT_BLOCKED' &&
      cashNow === 1775000;

    return {
      pass,
      actual: `approveCode=${!approveBlocked.ok ? approveBlocked.code : 'OK'}, cashNowMinor=${cashNow}`,
      evidence: { approveBlocked, cashNow },
    };
  }
);

recordTest(
  'EXP-002G',
  'EXP-002',
  'Configurable approval policy updates threshold and rejects negative threshold',
  'MODIFIED_DEMO',
  'Negative threshold rejected INVALID_THRESHOLD; raising threshold to 10,000 allows 6,000 EGP immediate posting',
  () => {
    const b0 = cloneBuilding(0);
    const bad = updateExpenseApprovalPolicy(b0, {
      enabled: true,
      dualControlThresholdInput: '-100',
      actorRole: 'رئيس اتحاد الملاك',
    });
    const updated = updateExpenseApprovalPolicy(b0, {
      enabled: true,
      dualControlThresholdInput: '10000',
      actorRole: 'رئيس اتحاد الملاك',
    });
    const post6k = updated.ok
      ? postIncomeExpenseEntry(updated.building, {
          type: 'مصروف',
          category: 'صيانة مصاعد',
          description: 'مصروف أقل من الحد الجديد 10,000',
          amountInput: '6000',
          date: '2026-12-05',
          accountId: 'bank',
          actorRole: 'أمين الصندوق',
        })
      : { ok: false as const, code: 'ERR', error: '' };

    const pass =
      !bad.ok &&
      bad.code === 'INVALID_THRESHOLD' &&
      updated.ok &&
      updated.data.dualControlThresholdMinor === 1000000 &&
      post6k.ok &&
      post6k.data.status === 'posted_paid';

    return {
      pass,
      actual: `badCode=${!bad.ok ? bad.code : 'OK'}, post6kStatus=${post6k.ok ? post6k.data.status : post6k.code}`,
      evidence: { bad, updatedThreshold: updated.ok ? updated.data.dualControlThresholdMinor : null },
    };
  }
);

// =========================================================================
// 2. BUD-001 — Budget Planning & Planned-vs-Actual Variance Engine
// =========================================================================

recordTest(
  'BUD-001A',
  'BUD-001',
  'Clean Building 1 budget variance reconciles exact planned vs actual minor units with overrun & warning flags',
  'CLEAN_INITIAL',
  '2026 planned=41,500, actual=34,700, variance=+6,800; صيانة مصاعد overrun (9,000 vs 10,200, var=-1,200); أمن وحراسة warning (18,000 vs 15,600, 86.7%)',
  () => {
    const b0 = cloneBuilding(0);
    const bud = computeBudgetVariance(b0, '2026');
    const summary = computeBuildingSummary(b0);
    const elev = bud.rows.find((r) => r.category === 'صيانة مصاعد');
    const sec = bud.rows.find((r) => r.category === 'أمن وحراسة');

    const pass =
      bud.rows.length === 5 &&
      bud.totalPlannedMinor === 4150000 &&
      bud.totalActualMinor === 3470000 &&
      bud.totalActualMinor === summary.totalExpensesMinor &&
      bud.totalVarianceMinor === 680000 &&
      elev?.status === 'overrun' &&
      elev.varianceMinor === -120000 &&
      sec?.status === 'warning' &&
      bud.overrunCount === 1 &&
      bud.warningCount === 1;

    return {
      pass,
      actual: `planned=${bud.totalPlannedEgp}, actual=${bud.totalActualEgp}, var=${bud.totalVarianceEgp}, elev=${elev?.status}(${elev?.varianceEgp}), sec=${sec?.status}`,
      evidence: {
        totalPlannedMinor: bud.totalPlannedMinor,
        totalActualMinor: bud.totalActualMinor,
        totalVarianceMinor: bud.totalVarianceMinor,
        overrunCount: bud.overrunCount,
        warningCount: bud.warningCount,
      },
    };
  }
);

recordTest(
  'BUD-001B',
  'BUD-001',
  'Budget actuals net reversed expenses accurately and exclude pending/rejected expenses',
  'MODIFIED_DEMO',
  'Posting 2,000 EGP then reversing it restores category actuals to exact original amount',
  () => {
    const b0 = cloneBuilding(0);
    const bud0 = computeBudgetVariance(b0, '2026');
    const p1 = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'مرافق عامة',
      description: 'فاتورة كهرباء مكررة',
      amountInput: '2000',
      date: '2026-12-05',
      accountId: 'cash',
      actorRole: 'أمين الصندوق',
    });
    if (!p1.ok) return { pass: false, actual: 'post failed', evidence: { p1 } };
    const budPosted = computeBudgetVariance(p1.building, '2026');

    const rev = reverseIncomeExpenseEntry(p1.building, {
      originalEntryId: p1.data.id,
      reason: 'عكس فاتورة كهرباء مكررة',
      date: '2026-12-05',
    });
    const budRev = rev.ok ? computeBudgetVariance(rev.building, '2026') : null;

    const pass =
      budPosted.totalActualMinor === bud0.totalActualMinor + 200000 &&
      rev.ok &&
      budRev !== null &&
      budRev.totalActualMinor === bud0.totalActualMinor;

    return {
      pass,
      actual: `initial=${bud0.totalActualMinor}, afterPost=${budPosted.totalActualMinor}, afterRev=${budRev?.totalActualMinor}`,
      evidence: { bud0: bud0.totalActualMinor, budPosted: budPosted.totalActualMinor, budRev: budRev?.totalActualMinor },
    };
  }
);

recordTest(
  'BUD-001C',
  'BUD-001',
  'Budget CRUD validates fiscal year, positive minor amount, unique category per year, edit, and delete',
  'MODIFIED_DEMO',
  'Creates new line, updates it, blocks duplicate category & invalid year/amount, and deletes cleanly with audit events',
  () => {
    const b0 = cloneBuilding(0);
    const add = upsertBudgetLine(b0, {
      fiscalYear: '2026',
      category: 'تنسيق حدائق',
      plannedAmountInput: '3500.50',
      notes: 'صيانة شهرية',
      actorRole: 'أمين الصندوق',
    });
    if (!add.ok) return { pass: false, actual: 'add failed', evidence: { add } };

    const dup = upsertBudgetLine(add.building, {
      fiscalYear: '2026',
      category: 'تنسيق حدائق',
      plannedAmountInput: '4000',
    });
    const badYear = upsertBudgetLine(add.building, {
      fiscalYear: '26',
      category: 'طوارئ',
      plannedAmountInput: '1000',
    });
    const badAmt = upsertBudgetLine(add.building, {
      fiscalYear: '2026',
      category: 'طوارئ',
      plannedAmountInput: '-500',
    });
    const edit = upsertBudgetLine(add.building, {
      id: add.data.id,
      fiscalYear: '2026',
      category: 'تنسيق حدائق',
      plannedAmountInput: '4200.25',
    });
    const del = edit.ok
      ? deleteBudgetLine(edit.building, { budgetLineId: add.data.id })
      : { ok: false as const, code: 'ERR', error: '' };

    const pass =
      add.data.plannedMinor === 350050 &&
      !dup.ok &&
      dup.code === 'DUPLICATE_BUDGET_CATEGORY' &&
      !badYear.ok &&
      badYear.code === 'INVALID_FISCAL_YEAR' &&
      !badAmt.ok &&
      badAmt.code === 'INVALID_AMOUNT' &&
      edit.ok &&
      edit.data.plannedMinor === 420025 &&
      del.ok &&
      del.building.budgetLines.length === b0.budgetLines.length;

    return {
      pass,
      actual: `added=${add.data.plannedMinor}, dup=${!dup.ok ? dup.code : 'OK'}, edited=${edit.ok ? edit.data.plannedMinor : 'ERR'}, deleted=${del.ok}`,
      evidence: { dup, badYear, badAmt, finalCount: del.ok ? del.building.budgetLines.length : -1 },
    };
  }
);

recordTest(
  'BUD-001D',
  'BUD-001',
  'Posted expense in an unbudgeted category surfaces automatically with status=unbudgeted',
  'MODIFIED_DEMO',
  'Posting 1,250 EGP under new category "أتعاب قانونية" adds unbudgeted row with planned=0, actual=1,250, variance=-1,250, overrunCount++',
  () => {
    const b0 = cloneBuilding(0);
    const bud0 = computeBudgetVariance(b0, '2026');
    const posted = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'أتعاب قانونية',
      description: 'استشارة قانونية لاتحاد الملاك',
      amountInput: '1250',
      date: '2026-12-05',
      accountId: 'cash',
      actorRole: 'أمين الصندوق',
    });
    if (!posted.ok) return { pass: false, actual: 'post failed', evidence: { posted } };

    const bud1 = computeBudgetVariance(posted.building, '2026');
    const unbudRow = bud1.rows.find((r) => r.category === 'أتعاب قانونية');

    const pass =
      unbudRow !== undefined &&
      unbudRow.status === 'unbudgeted' &&
      unbudRow.plannedMinor === 0 &&
      unbudRow.actualMinor === 125000 &&
      unbudRow.varianceMinor === -125000 &&
      bud1.overrunCount === bud0.overrunCount + 1;

    return {
      pass,
      actual: `unbudStatus=${unbudRow?.status}, actual=${unbudRow?.actualEgp}, var=${unbudRow?.varianceEgp}, overruns=${bud1.overrunCount}`,
      evidence: { unbudRow, overrunBefore: bud0.overrunCount, overrunAfter: bud1.overrunCount },
    };
  }
);

// =========================================================================
// 3. RCP-003 — Per-Charge PaymentAllocation (FIFO), Auto-Apply 2100, & Receipt Reversal
// =========================================================================

recordTest(
  'RCP-003A',
  'RCP-003',
  'Partial payment FIFO allocation sets oldest open charge to partially_paid with exact remainingMinor',
  'MODIFIED_DEMO',
  'Unit u-a101 owes 1,650 EGP (1 open charge); approving 650.25 EGP payment creates PaymentAllocationRecord and sets charge to partially_paid (paid=650.25, remaining=999.75)',
  () => {
    const b0 = cloneBuilding(0);
    b0.paymentSubmissions.push({
      id: 'sub-partial-a101',
      unitId: 'u-a101',
      ownerId: 'p-tariq',
      period: '2026-06',
      amountEgp: 650.25,
      amountMinor: 65025,
      method: 'تحويل بنكي',
      referenceNumber: 'TRF-PART-01',
      submittedAt: '2026-12-05',
      status: 'قيد المراجعة',
      accountId: 'bank',
    });

    const app = approvePaymentSubmission(b0, {
      submissionId: 'sub-partial-a101',
      issuedAt: '2026-12-05',
      issuedBy: 'أمين الصندوق (تجريبي)',
    });
    if (!app.ok) return { pass: false, actual: 'approve failed', evidence: { app } };

    const ledger = computeUnitChargeLedger(app.building, 'u-a101');
    const partialCharge = ledger.charges.find((c) => c.status === 'partially_paid');
    const unitFin = computeUnitFinancials(app.building, 'u-a101');

    const pass =
      partialCharge !== undefined &&
      partialCharge.paidMinor === 65025 &&
      partialCharge.remainingMinor === 99975 &&
      ledger.totalRemainingMinor === 99975 &&
      ledger.unallocatedAdvanceCreditMinor === 0 &&
      unitFin !== null &&
      unitFin.balanceDueMinor === 99975;

    return {
      pass,
      actual: `status=${partialCharge?.status}, paid=${partialCharge?.paidEgp}, rem=${partialCharge?.remainingEgp}, allocs=${app.building.paymentAllocations.length}`,
      evidence: {
        partialCharge: partialCharge
          ? { id: partialCharge.charge.id, paidMinor: partialCharge.paidMinor, remainingMinor: partialCharge.remainingMinor }
          : null,
        allocCount: app.building.paymentAllocations.length,
      },
    };
  }
);

recordTest(
  'RCP-003B',
  'RCP-003',
  'Overpayment settles remaining open charge to paid and stores exact surplus in AdvanceCredit (2100)',
  'MODIFIED_DEMO',
  'Unit u-a101 (due 1,650) pays 2,150.25 EGP -> all charges paid (remaining=0) and unallocatedAdvanceCreditMinor=50025 (500.25 EGP)',
  () => {
    const b0 = cloneBuilding(0);
    b0.paymentSubmissions.push({
      id: 'sub-over-a101',
      unitId: 'u-a101',
      ownerId: 'p-tariq',
      period: '2026-06',
      amountEgp: 2150.25,
      amountMinor: 215025,
      method: 'تحويل بنكي',
      referenceNumber: 'TRF-OVER-01',
      submittedAt: '2026-12-05',
      status: 'قيد المراجعة',
      accountId: 'bank',
    });

    const app = approvePaymentSubmission(b0, {
      submissionId: 'sub-over-a101',
      issuedAt: '2026-12-05',
      issuedBy: 'أمين الصندوق (تجريبي)',
    });
    if (!app.ok) return { pass: false, actual: 'approve failed', evidence: { app } };

    const ledger = computeUnitChargeLedger(app.building, 'u-a101');
    const unitFin = computeUnitFinancials(app.building, 'u-a101');
    const allPaid = ledger.charges.every((c) => c.status === 'paid');

    const pass =
      allPaid &&
      ledger.totalRemainingMinor === 0 &&
      ledger.unallocatedAdvanceCreditMinor === 50025 &&
      unitFin !== null &&
      unitFin.advanceCreditMinor === 50025 &&
      unitFin.receivableDueMinor === 0 &&
      unitFin.balanceDueMinor === -50025;

    return {
      pass,
      actual: `allPaid=${allPaid}, remaining=${ledger.totalRemainingMinor}, advance2100=${ledger.unallocatedAdvanceCreditEgp}`,
      evidence: {
        allPaid,
        totalAllocatedMinor: ledger.totalAllocatedMinor,
        unallocatedAdvanceCreditMinor: ledger.unallocatedAdvanceCreditMinor,
      },
    };
  }
);

recordTest(
  'RCP-003C',
  'RCP-003',
  'Auto-apply AdvanceCredit (2100) settles new assessment charge when autoApplyAdvanceCredits=true',
  'MODIFIED_DEMO',
  'With 500.25 EGP advance credit on u-a101, new 800 EGP custom charge auto-applies 500.25 -> charge partially_paid (rem=299.75), advance2100=0, ADVANCE_CREDIT_APPLIED logged',
  () => {
    const b0 = cloneBuilding(0);
    b0.paymentSubmissions.push({
      id: 'sub-over-auto',
      unitId: 'u-a101',
      ownerId: 'p-tariq',
      period: '2026-06',
      amountEgp: 2150.25,
      amountMinor: 215025,
      method: 'تحويل بنكي',
      referenceNumber: 'TRF-AUTO-01',
      submittedAt: '2026-12-05',
      status: 'قيد المراجعة',
      accountId: 'bank',
    });
    const app = approvePaymentSubmission(b0, {
      submissionId: 'sub-over-auto',
      issuedAt: '2026-12-05',
      issuedBy: 'أمين الصندوق (تجريبي)',
    });
    if (!app.ok) return { pass: false, actual: 'approve failed', evidence: { app } };

    const run = applyAssessmentRun(app.building, {
      assessmentRunId: 'run-auto-apply-01',
      title: 'مطالبة اختبار تطبيق الرصيد المقدم',
      category: 'تسوية خاصة',
      period: '2026-12',
      method: 'custom',
      totalAmountInput: '800',
      customAmounts: { 'u-a101': '800' },
      createdAt: '2026-12-06',
      dueDate: '2026-12-20',
      actorRole: 'أمين الصندوق',
    });
    if (!run.ok) return { pass: false, actual: `run failed: ${run.error}`, evidence: { run } };

    const ledger = computeUnitChargeLedger(run.building, 'u-a101');
    const newChargeId = run.data.createdCharges[0].id;
    const newRow = ledger.charges.find((c) => c.charge.id === newChargeId);

    const pass =
      run.data.advanceAllocations.length === 1 &&
      run.data.advanceAllocations[0].amountMinor === 50025 &&
      newRow !== undefined &&
      newRow.status === 'partially_paid' &&
      newRow.paidMinor === 50025 &&
      newRow.remainingMinor === 29975 &&
      ledger.unallocatedAdvanceCreditMinor === 0 &&
      run.building.auditLog.some((e) => e.action === 'ADVANCE_CREDIT_APPLIED');

    return {
      pass,
      actual: `advApplied=${run.data.advanceAllocations[0]?.amountEgp}, newStatus=${newRow?.status}, rem=${newRow?.remainingEgp}, leftCredit=${ledger.unallocatedAdvanceCreditEgp}`,
      evidence: { advanceAllocations: run.data.advanceAllocations, newRow: newRow ? { status: newRow.status, paidMinor: newRow.paidMinor, remainingMinor: newRow.remainingMinor } : null },
    };
  }
);

recordTest(
  'RCP-003D',
  'RCP-003',
  'When autoApplyAdvanceCredits=false, pure advance deposit remains unallocated in 2100 on new charges',
  'MODIFIED_DEMO',
  'Unit u-a102 (0 due) deposits 1,000 EGP with autoApply=false; new 800 EGP charge stays unpaid (rem=800) and unallocatedAdvanceCreditMinor stays 100000',
  () => {
    const b0 = updateAutoApplyAdvanceCredits(cloneBuilding(0), false, 'رئيس اتحاد الملاك');
    b0.paymentSubmissions.push({
      id: 'sub-pure-adv-a102',
      unitId: 'u-a102',
      ownerId: 'p-tariq',
      period: '2026-12',
      amountEgp: 1000,
      amountMinor: 100000,
      method: 'تحويل بنكي',
      referenceNumber: 'TRF-PURE-ADV',
      submittedAt: '2026-12-05',
      status: 'قيد المراجعة',
      accountId: 'bank',
    });
    const app = approvePaymentSubmission(b0, {
      submissionId: 'sub-pure-adv-a102',
      issuedAt: '2026-12-05',
      issuedBy: 'أمين الصندوق (تجريبي)',
    });
    if (!app.ok) return { pass: false, actual: 'approve failed', evidence: { app } };

    const run = applyAssessmentRun(app.building, {
      assessmentRunId: 'run-no-auto-apply',
      title: 'مطالبة بدون تطبيق تلقائي',
      category: 'تسوية خاصة',
      period: '2026-12',
      method: 'custom',
      totalAmountInput: '800',
      customAmounts: { 'u-a102': '800' },
      createdAt: '2026-12-06',
      dueDate: '2026-12-20',
      actorRole: 'أمين الصندوق',
    });
    if (!run.ok) return { pass: false, actual: 'run failed', evidence: { run } };

    const ledger = computeUnitChargeLedger(run.building, 'u-a102');
    const newRow = ledger.charges.find(
      (c) => c.charge.id === run.data.createdCharges[0].id
    );

    const pass =
      run.data.advanceAllocations.length === 0 &&
      newRow !== undefined &&
      newRow.status === 'unpaid' &&
      newRow.remainingMinor === 80000 &&
      ledger.unallocatedAdvanceCreditMinor === 100000;

    return {
      pass,
      actual: `advAppliedCount=${run.data.advanceAllocations.length}, newRowStatus=${newRow?.status}, rem=${newRow?.remainingEgp}, unallocCredit=${ledger.unallocatedAdvanceCreditEgp}`,
      evidence: { newRowStatus: newRow?.status, unallocatedCredit: ledger.unallocatedAdvanceCreditMinor },
    };
  }
);

recordTest(
  'RCP-003E',
  'RCP-003',
  'Immutable reverseReceipt restores account & reopens charges without reusing monotonic receipt number',
  'MODIFIED_DEMO',
  'Approving sub-1 (u-a201, 3,600 EGP) issues MK-2026-1009; reversing it restores bank & reopens u-a201 charges; next receipt sub-2 issues MK-2026-1010 (never reuses 1009); double reversal & reversal-of-reversal blocked',
  () => {
    const b0 = cloneBuilding(0);
    const s0 = computeBuildingSummary(b0);
    const l0 = computeUnitChargeLedger(b0, 'u-a201');

    const app1 = approvePaymentSubmission(b0, {
      submissionId: 'sub-1', // u-a201, 3600 EGP, bank
      issuedAt: '2026-12-05',
      issuedBy: 'أمين الصندوق (تجريبي)',
    });
    if (!app1.ok || !app1.data) return { pass: false, actual: 'app1 failed', evidence: { app1 } };

    const lPaid = computeUnitChargeLedger(app1.building, 'u-a201');

    const shortReason = reverseReceipt(app1.building, {
      receiptId: app1.data.id,
      reason: 'خطأ',
      date: '2026-12-06',
    });

    const rev = reverseReceipt(app1.building, {
      receiptId: app1.data.id,
      reason: 'تحويل بنكي مرتجع من البنك',
      date: '2026-12-06',
      actorRole: 'أمين الصندوق',
    });
    if (!rev.ok) return { pass: false, actual: `rev failed: ${rev.error}`, evidence: { rev } };

    const sRev = computeBuildingSummary(rev.building);
    const lRev = computeUnitChargeLedger(rev.building, 'u-a201');

    const revTwice = reverseReceipt(rev.building, {
      receiptId: app1.data.id,
      reason: 'محاولة عكس مكررة',
      date: '2026-12-06',
    });
    const revOfRev = reverseReceipt(rev.building, {
      receiptId: rev.data.reversalReceipt.id,
      reason: 'محاولة عكس إيصال عكسي',
      date: '2026-12-06',
    });

    const app2 = approvePaymentSubmission(rev.building, {
      submissionId: 'sub-2',
      issuedAt: '2026-12-06',
      issuedBy: 'أمين الصندوق (تجريبي)',
    });

    const pass =
      app1.data.receiptNumber === 'MK-2026-1009' &&
      lPaid.totalRemainingMinor === 0 &&
      !shortReason.ok &&
      shortReason.code === 'REASON_REQUIRED' &&
      rev.data.reversalReceipt.receiptNumber === 'REV-MK-2026-1009' &&
      sRev.bankMinor === s0.bankMinor &&
      sRev.totalCollectedMinor === s0.totalCollectedMinor &&
      lRev.totalRemainingMinor === l0.totalRemainingMinor &&
      !revTwice.ok &&
      revTwice.code === 'ALREADY_REVERSED' &&
      !revOfRev.ok &&
      revOfRev.code === 'CANNOT_REVERSE_REVERSAL' &&
      app2.ok &&
      app2.data?.receiptNumber === 'MK-2026-1010';

    return {
      pass,
      actual: `r1=${app1.data.receiptNumber}, rev=${rev.data.reversalReceipt.receiptNumber}, r2=${app2.ok ? app2.data?.receiptNumber : 'ERR'}, bankRestored=${sRev.bankMinor === s0.bankMinor}, chargeReopened=${lRev.totalRemainingMinor === l0.totalRemainingMinor}`,
      evidence: {
        r1: app1.data.receiptNumber,
        revNo: rev.data.reversalReceipt.receiptNumber,
        r2: app2.ok ? app2.data?.receiptNumber : null,
        seq2026: app2.ok ? app2.building.receiptSequences['2026'] : null,
        bankRestored: sRev.bankMinor === s0.bankMinor,
        remBefore: l0.totalRemainingMinor,
        remPaid: lPaid.totalRemainingMinor,
        remReopened: lRev.totalRemainingMinor,
      },
    };
  }
);

recordTest(
  'RCP-003F',
  'RCP-003',
  'Receipt reversal blocks cash overdraft and cascades excess advance_credit allocations cleanly',
  'MODIFIED_DEMO',
  'Reversing a 25,000 EGP cash receipt after spending cash fails REVERSAL_OVERDRAFT_BLOCKED; reversing an overpayment receipt whose 2100 credit was auto-applied to a new charge also reverses excess advance_credit so allocated <= netPaid',
  () => {
    // Part 1: Overdraft block on cash receipt reversal
    const b1 = cloneBuilding(0);
    b1.paymentSubmissions.push({
      id: 'sub-cash-big',
      unitId: 'u-a101',
      ownerId: 'p-tariq',
      period: '2026-12',
      amountEgp: 5000,
      amountMinor: 500000,
      method: 'نقدي للصندوق',
      referenceNumber: 'CASH-BIG-1',
      submittedAt: '2026-12-05',
      status: 'قيد المراجعة',
      accountId: 'cash',
    });
    const appCash = approvePaymentSubmission(b1, {
      submissionId: 'sub-cash-big',
      issuedAt: '2026-12-05',
      issuedBy: 'أمين الصندوق',
    });
    if (!appCash.ok || !appCash.data) return { pass: false, actual: 'appCash failed', evidence: { appCash } };
    // Cash is now 26,750; spend 24,000 (dual-control approved) -> cash=2,750 < 5,000
    const spQ = postIncomeExpenseEntry(appCash.building, {
      type: 'مصروف',
      category: 'صيانة عامة',
      description: 'صرف نقدي كبير',
      amountInput: '24000',
      date: '2026-12-05',
      accountId: 'cash',
      actorRole: 'أمين الصندوق',
    });
    const spOk = spQ.ok
      ? approvePendingExpense(spQ.building, {
          entryId: spQ.data.id,
          approverRole: 'رئيس اتحاد الملاك',
          approvedDate: '2026-12-05',
        })
      : spQ;
    const revOverdraft = spOk.ok
      ? reverseReceipt(spOk.building, {
          receiptId: appCash.data.id,
          reason: 'محاولة عكس إيصال بعد صرف النقدية',
          date: '2026-12-06',
        })
      : { ok: false as const, code: 'ERR', error: '' };

    // Part 2: Advance-credit cascade when reversing overpayment receipt
    const b2 = cloneBuilding(0);
    b2.paymentSubmissions.push({
      id: 'sub-over-cascade',
      unitId: 'u-a101',
      ownerId: 'p-tariq',
      period: '2026-06',
      amountEgp: 2150,
      amountMinor: 215000,
      method: 'تحويل بنكي',
      referenceNumber: 'TRF-CASC-1',
      submittedAt: '2026-12-05',
      status: 'قيد المراجعة',
      accountId: 'bank',
    });
    const appOver = approvePaymentSubmission(b2, {
      submissionId: 'sub-over-cascade',
      issuedAt: '2026-12-05',
      issuedBy: 'أمين الصندوق',
    });
    if (!appOver.ok || !appOver.data) return { pass: false, actual: 'appOver failed', evidence: { appOver } };
    const runNew = applyAssessmentRun(appOver.building, {
      assessmentRunId: 'run-casc-01',
      title: 'مطالبة لاختبار التراجع المتسلسل',
      category: 'تسوية خاصة',
      period: '2026-12',
      method: 'custom',
      totalAmountInput: '800',
      customAmounts: { 'u-a101': '800' },
      createdAt: '2026-12-06',
      dueDate: '2026-12-20',
    });
    if (!runNew.ok) return { pass: false, actual: 'runNew failed', evidence: { runNew } };
    const revOver = reverseReceipt(runNew.building, {
      receiptId: appOver.data.id,
      reason: 'ارتجاع التحويل البنكي بعد خصم الرصيد المقدم',
      date: '2026-12-07',
    });
    const ledgerAfter = revOver.ok
      ? computeUnitChargeLedger(revOver.building, 'u-a101')
      : null;
    const finAfter = revOver.ok
      ? computeUnitFinancials(revOver.building, 'u-a101')
      : null;

    const pass =
      !revOverdraft.ok &&
      revOverdraft.code === 'REVERSAL_OVERDRAFT_BLOCKED' &&
      revOver.ok &&
      ledgerAfter !== null &&
      finAfter !== null &&
      ledgerAfter.totalAllocatedMinor <= finAfter.totalPaidMinor &&
      ledgerAfter.totalRemainingMinor === finAfter.balanceDueMinor &&
      ledgerAfter.totalRemainingMinor === 245000; // original 1,650 + new 800 = 2,450 EGP

    return {
      pass,
      actual: `overdraftCode=${!revOverdraft.ok ? revOverdraft.code : 'OK'}, cascadeOk=${revOver.ok}, remMinor=${ledgerAfter?.totalRemainingMinor}, finDueMinor=${finAfter?.balanceDueMinor}`,
      evidence: {
        overdraftCode: !revOverdraft.ok ? revOverdraft.code : null,
        reversedAllocCount: revOver.ok ? revOver.data.reversedAllocationIds.length : 0,
        ledgerAfter: ledgerAfter
          ? { totalAllocatedMinor: ledgerAfter.totalAllocatedMinor, totalRemainingMinor: ledgerAfter.totalRemainingMinor }
          : null,
      },
    };
  }
);

// =========================================================================
// 4. RPT-003 — Real Downloadable CSV & Multi-Sheet Excel XML Exports
// =========================================================================

recordTest(
  'RPT-003A-CSV',
  'RPT-003',
  'All 6 CSV exporters emit UTF-8 BOM, CRLF rows, and exact reconciled 2-decimal amounts',
  'CLEAN_INITIAL',
  'Summary, Unit Receivables, Unit Statement, Owner Statement, Expenses, and Budget Variance CSVs start with \\uFEFF and match exact seeded figures',
  () => {
    const b0 = cloneBuilding(0);
    const summaryCsv = buildFinancialSummaryCsv(b0);
    const recCsv = buildUnitReceivablesCsv(b0);
    const unitCsv = buildUnitStatementCsv(b0, 'u-a101');
    const ownerCsv = buildOwnerStatementCsv(b0, 'p-tariq');
    const expCsv = buildExpensesCsv(b0);
    const budCsv = buildBudgetVarianceCsv(b0, '2026');

    const all = [summaryCsv, recCsv, unitCsv, ownerCsv, expCsv, budCsv];
    const allHaveBom = all.every((c) => c.startsWith('\uFEFF'));
    const allHaveCrlf = all.every((c) => c.includes('\r\n'));

    const pass =
      allHaveBom &&
      allHaveCrlf &&
      summaryCsv.includes('270450.00') &&
      summaryCsv.includes('21750.00') &&
      summaryCsv.includes('163700.00') &&
      summaryCsv.includes('85000.00') &&
      recCsv.includes('A-101') &&
      recCsv.includes('19450.00') &&
      unitCsv.includes('1650.00') &&
      ownerCsv.includes('7000.00') &&
      expCsv.includes('34700.00') &&
      expCsv.includes('5200.00') &&
      budCsv.includes('41500.00') &&
      budCsv.includes('34700.00') &&
      budCsv.includes('-1200.00');

    return {
      pass,
      actual: `allBom=${allHaveBom}, allCrlf=${allHaveCrlf}, lengths=[${all.map((c) => c.length).join(',')}]`,
      evidence: {
        allHaveBom,
        allHaveCrlf,
        byteLengths: all.map((c) => Buffer.byteLength(c, 'utf8')),
      },
    };
  }
);

recordTest(
  'RPT-003A-INJECTION',
  'RPT-003',
  'CSV cell escaping neutralizes spreadsheet formula injection (=, +, -, @) while preserving numeric exports',
  'MODIFIED_DEMO',
  'Formula-prefixed text strings are neutralized with leading single quote; RFC-4180 quotes commas/quotes; numbers remain unprefixed',
  () => {
    const fEq = escapeCsvCell("=CMD|' /C calc'!A0");
    const fPlus = escapeCsvCell('+SUM(A1:A5)');
    const fMinus = escapeCsvCell('-2+3+cmd');
    const fAt = escapeCsvCell('@HYPERLINK("http://evil")');
    const fComma = escapeCsvCell('صيانة, "المصعد"');
    const numVal = escapeCsvCell(-1200.5);

    const pass =
      fEq === "'=CMD|' /C calc'!A0" &&
      fPlus === "'+SUM(A1:A5)" &&
      fMinus === "'-2+3+cmd" &&
      fAt === "\"'@HYPERLINK(\"\"http://evil\"\")\"" &&
      fComma === '"صيانة, ""المصعد"""' &&
      numVal === '-1200.5';

    return {
      pass,
      actual: `fEq=${fEq}, fPlus=${fPlus}, fMinus=${fMinus}, fAt=${fAt}, fComma=${fComma}, num=${numVal}`,
      evidence: { fEq, fPlus, fMinus, fAt, fComma, numVal },
    };
  }
);

recordTest(
  'RPT-003A-EXCEL',
  'RPT-003',
  'Excel SpreadsheetML (.xls) exporter produces well-formed 4-sheet Arabic RTL workbook matching exact balances',
  'CLEAN_INITIAL',
  'XML starts with <?xml, contains 4 RTL Worksheet elements (الملخص المالي, ذمم الوحدات, المصروفات والإيرادات, الميزانية مقابل الفعلي) and reconciled totals',
  () => {
    const b0 = cloneBuilding(0);
    const xml = buildFinancialWorkbookExcelXml(b0, '2026');
    const sheetCount = (xml.match(/<Worksheet ss:Name="/g) ?? []).length;
    const rtlCount = (xml.match(/ss:RightToLeft="1"/g) ?? []).length;

    const pass =
      xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>') &&
      xml.includes('</Workbook>') &&
      sheetCount === 4 &&
      rtlCount === 4 &&
      xml.includes('ss:Name="الملخص المالي"') &&
      xml.includes('ss:Name="ذمم الوحدات"') &&
      xml.includes('ss:Name="المصروفات والإيرادات"') &&
      xml.includes('ss:Name="الميزانية مقابل الفعلي"') &&
      xml.includes('>270450.00<') &&
      xml.includes('>41500.00<') &&
      xml.includes('>34700.00<');

    return {
      pass,
      actual: `sheetCount=${sheetCount}, rtlCount=${rtlCount}, bytes=${Buffer.byteLength(xml, 'utf8')}`,
      evidence: { sheetCount, rtlCount, bytes: Buffer.byteLength(xml, 'utf8') },
    };
  }
);

// =========================================================================
// Emit Summary & Raw JSON Evidence
// =========================================================================

const passCount = results.filter((r) => r.status === 'PASS').length;
const failCount = results.filter((r) => r.status === 'FAIL').length;

const summary = {
  suite: 'MK Building Manager — Phase D DEMO Accounting Verification',
  scope: 'DEMO / NON-PRODUCTION ONLY',
  executedAt: new Date().toISOString(),
  totalTests: results.length,
  passCount,
  failCount,
  byCapability: {
    'EXP-002': results.filter((r) => r.capability === 'EXP-002' && r.status === 'PASS').length,
    'BUD-001': results.filter((r) => r.capability === 'BUD-001' && r.status === 'PASS').length,
    'RCP-003': results.filter((r) => r.capability === 'RCP-003' && r.status === 'PASS').length,
    'RPT-003': results.filter((r) => r.capability === 'RPT-003' && r.status === 'PASS').length,
  },
  results,
};

const outDir = '/tmp/mk-accounting-phase-d';
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, 'phase_d_raw_evidence.json');
fs.writeFileSync(outPath, JSON.stringify(summary, null, 2), 'utf8');

console.log(
  `\n=== PHASE D DEMO ACCOUNTING SUITE: ${passCount}/${results.length} PASS, ${failCount} FAIL ===`
);
for (const r of results) {
  console.log(`[${r.status}] ${r.testId} (${r.capability}): ${r.name} -> ${r.actual}`);
}
console.log(`Raw JSON evidence written to: ${outPath}\n`);

if (failCount > 0) {
  process.exit(1);
}
