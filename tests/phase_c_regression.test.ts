import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_BUILDINGS } from '../src/data/mockBuildings';
import type { BuildingData } from '../src/types';
import {
  addUnitToBuilding,
  applyAssessmentRun,
  approvePaymentSubmission,
  approvePendingExpense,
  attemptEditPostedIncomeExpense,
  generateAssessmentRunId,
  postIncomeExpenseEntry,
  reverseIncomeExpenseEntry,
  saveCustomAllocationDraft,
  updateBankOverdraftPolicy,
  updateUnitInBuilding,
} from '../src/utils/accountingEngine';
import {
  computeAccountDetails,
  computeBuildingSummary,
  computeMonthlyTrends,
  computeOwnerConsolidated,
  computeUnitFinancials,
  evaluateAllocation,
  formatMinorEgp,
  formatMinorExport,
  getTodayIsoDate,
  isCanonicalPeriod,
  parseEgpToMinor,
} from '../src/utils/calculations';

interface CaseResult {
  testId: string;
  defectIds: string[];
  name: string;
  dataState: 'CLEAN_DEMO' | 'MODIFIED_DEMO' | 'STATIC_SOURCE';
  status: 'PASS' | 'FAIL';
  expected: string;
  actual: string;
  evidence: Record<string, unknown>;
}

const results: CaseResult[] = [];

function cloneBuilding(index = 0): BuildingData {
  return JSON.parse(JSON.stringify(INITIAL_BUILDINGS[index])) as BuildingData;
}

function recordTest(
  testId: string,
  defectIds: string[],
  name: string,
  dataState: CaseResult['dataState'],
  expected: string,
  fn: () => { pass: boolean; actual: string; evidence: Record<string, unknown> }
) {
  try {
    const out = fn();
    results.push({
      testId,
      defectIds,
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
      defectIds,
      name,
      dataState,
      status: 'FAIL',
      expected,
      actual: `THREW: ${err instanceof Error ? err.message : String(err)}`,
      evidence: { error: String(err) },
    });
  }
}

// =========================================================================
// 1. BASELINE REGRESSION CHECKS (Originally PASS in Phase B — verify 0 regressions)
// =========================================================================

recordTest(
  'ALLOC-001',
  ['DEF-ACC-002', 'DEF-ACC-011'],
  'Equal allocation across 9 units (clean 18,000 EGP)',
  'CLEAN_DEMO',
  '9 units each receive exactly 2,000.00 EGP (200000 minor), sum=1800000',
  () => {
    const b = cloneBuilding(0);
    const ev = evaluateAllocation(b, 'equal', '18000', {});
    const all2000 = ev.rows.every((r) => r.amountMinor === 200000);
    return {
      pass: ev.valid && ev.rows.length === 9 && all2000 && ev.totalAllocatedMinor === 1800000,
      actual: `valid=${ev.valid}, rows=${ev.rows.length}, sumMinor=${ev.totalAllocatedMinor}`,
      evidence: { rows: ev.rows.map((r) => ({ code: r.unitCode, minor: r.amountMinor })) },
    };
  }
);

recordTest(
  'ALLOC-002',
  ['DEF-ACC-002', 'DEF-ACC-011'],
  'Area-weighted allocation conservation (12,500.50 EGP)',
  'CLEAN_DEMO',
  'Valid area allocation with exact piaster conservation (sumMinor === 1250050)',
  () => {
    const b = cloneBuilding(0);
    const ev = evaluateAllocation(b, 'area', '12500.50', {});
    const sum = ev.rows.reduce((s, r) => s + r.amountMinor, 0);
    return {
      pass: ev.valid && sum === 1250050 && ev.totalAllocatedMinor === 1250050,
      actual: `valid=${ev.valid}, sumMinor=${sum}, target=1250050`,
      evidence: { rows: ev.rows.map((r) => ({ code: r.unitCode, minor: r.amountMinor })) },
    };
  }
);

recordTest(
  'ALLOC-003',
  ['DEF-ACC-002', 'DEF-ACC-006', 'DEF-ACC-011'],
  'Ownership share allocation conservation (25,000.00 EGP)',
  'CLEAN_DEMO',
  'Valid ownership allocation on Building 1 (sumPct=100%), exact conservation=2500000',
  () => {
    const b = cloneBuilding(0);
    const ev = evaluateAllocation(b, 'ownership', '25000', {});
    const sum = ev.rows.reduce((s, r) => s + r.amountMinor, 0);
    return {
      pass: ev.valid && sum === 2500000,
      actual: `valid=${ev.valid}, sumMinor=${sum}`,
      evidence: { rows: ev.rows.map((r) => ({ code: r.unitCode, minor: r.amountMinor })) },
    };
  }
);

recordTest(
  'ALLOC-004',
  ['DEF-ACC-002', 'DEF-ACC-011'],
  'Actual / monthlyBaseDues-weighted allocation conservation (18,000.00 EGP)',
  'CLEAN_DEMO',
  'Valid actual-weight allocation with exact conservation=1800000',
  () => {
    const b = cloneBuilding(0);
    const ev = evaluateAllocation(b, 'actual', '18000', {});
    const sum = ev.rows.reduce((s, r) => s + r.amountMinor, 0);
    return {
      pass: ev.valid && sum === 1800000,
      actual: `valid=${ev.valid}, sumMinor=${sum}`,
      evidence: { rows: ev.rows.map((r) => ({ code: r.unitCode, minor: r.amountMinor })) },
    };
  }
);

recordTest(
  'EXP-001',
  [],
  'Baseline expense and miscellaneous income totals on clean Building 1',
  'CLEAN_DEMO',
  'totalExpenses=34,700 EGP, totalMiscIncome=5,400 EGP, liquidity=270,450 EGP',
  () => {
    const b = cloneBuilding(0);
    const s = computeBuildingSummary(b);
    return {
      pass: s.totalExpenses === 34700 && s.totalMiscIncome === 5400 && s.totalLiquidity === 270450,
      actual: `expenses=${s.totalExpenses}, miscIncome=${s.totalMiscIncome}, liquidity=${s.totalLiquidity}`,
      evidence: { expenses: s.totalExpensesMinor, miscIncome: s.totalMiscIncomeMinor, liquidity: s.totalLiquidityMinor },
    };
  }
);

recordTest(
  'STMT-001',
  [],
  'Clean Building 1 account & building summary reconciliation',
  'CLEAN_DEMO',
  'cash=21750, bank=163700, reserve=85000, liquidity=270450, billed=101700, collected=82250, arrears=19450, advCredits=0',
  () => {
    const b = cloneBuilding(0);
    const s = computeBuildingSummary(b);
    const ok =
      s.cash === 21750 &&
      s.bank === 163700 &&
      s.reserve === 85000 &&
      s.totalLiquidity === 270450 &&
      s.totalBilled === 101700 &&
      s.totalCollected === 82250 &&
      s.totalArrears === 19450 &&
      s.totalAdvanceCredits === 0;
    return {
      pass: ok,
      actual: `cash=${s.cash}, bank=${s.bank}, reserve=${s.reserve}, liq=${s.totalLiquidity}, arrears=${s.totalArrears}, adv=${s.totalAdvanceCredits}`,
      evidence: { summary: s },
    };
  }
);

recordTest(
  'STMT-002',
  [],
  'Unit statement reconciliation across all 9 units of Building 1',
  'CLEAN_DEMO',
  'Sum of unit billed=101,700 EGP, paid=82,250 EGP, arrears=19,450 EGP',
  () => {
    const b = cloneBuilding(0);
    const fins = b.units.map((u) => computeUnitFinancials(b, u.id)!);
    const billed = fins.reduce((s, f) => s + f.totalBilledMinor, 0);
    const paid = fins.reduce((s, f) => s + f.totalPaidMinor, 0);
    const arrears = fins.reduce((s, f) => s + f.receivableDueMinor, 0);
    return {
      pass: billed === 10170000 && paid === 8225000 && arrears === 1945000,
      actual: `billedMinor=${billed}, paidMinor=${paid}, arrearsMinor=${arrears}`,
      evidence: { billed, paid, arrears },
    };
  }
);

recordTest(
  'STMT-003',
  [],
  'Multi-unit owner consolidated statement reconciliation (p-tariq)',
  'CLEAN_DEMO',
  'Owner p-tariq (A-101, A-201, B-101) consolidated matches exact sum of owned units (billed=32700, paid=25700, due=7000)',
  () => {
    const b = cloneBuilding(0);
    const o = computeOwnerConsolidated(b, 'p-tariq')!;
    const sumBilled = o.units.reduce((s, u) => s + u.totalBilledMinor, 0);
    const sumPaid = o.units.reduce((s, u) => s + u.totalPaidMinor, 0);
    const sumRec = o.units.reduce((s, u) => s + u.receivableDueMinor, 0);
    const pass =
      o.units.length === 3 &&
      o.totalBilledMinor === sumBilled &&
      o.totalPaidMinor === sumPaid &&
      o.grossReceivablesMinor === sumRec &&
      o.totalBalanceDueEgp === 7000 &&
      o.advanceCreditsMinor === 0;
    return {
      pass,
      actual: `units=${o.units.length}, billed=${o.totalBilledEgp}, paid=${o.totalPaidEgp}, due=${o.totalBalanceDueEgp}`,
      evidence: { ownerSummary: { billed: o.totalBilledEgp, paid: o.totalPaidEgp, due: o.totalBalanceDueEgp, grossRec: o.grossReceivablesEgp, adv: o.advanceCreditsEgp } },
    };
  }
);

// =========================================================================
// 2. DEF-ACC-001 / REG-001 / ALLOC-006: Duplicate Claim Application
// =========================================================================

recordTest(
  'REG-001',
  ['DEF-ACC-001'],
  'Idempotent assessmentRunId blocks duplicate submit while permitting distinct runs in same period',
  'MODIFIED_DEMO',
  'First apply adds 9 charges; re-submitting same assessmentRunId fails DUPLICATE_ASSESSMENT_RUN; new assessmentRunId with same title+period succeeds (+9 charges)',
  () => {
    const b0 = cloneBuilding(0);
    const runId1 = generateAssessmentRunId('run-test');
    const r1 = applyAssessmentRun(b0, {
      assessmentRunId: runId1,
      title: 'صيانة مصاعد طارئة',
      category: 'صيانة مصاعد',
      period: '2026-12',
      method: 'equal',
      totalAmountInput: '9000',
      createdAt: '2026-12-05',
      dueDate: '2026-12-15',
    });
    if (!r1.ok) return { pass: false, actual: `First run failed: ${r1.error}`, evidence: { r1 } };

    // Duplicate retry with SAME assessmentRunId
    const rDup = applyAssessmentRun(r1.building, {
      assessmentRunId: runId1,
      title: 'صيانة مصاعد طارئة',
      category: 'صيانة مصاعد',
      period: '2026-12',
      method: 'equal',
      totalAmountInput: '9000',
      createdAt: '2026-12-05',
      dueDate: '2026-12-15',
    });

    // Distinct run with SAME title + period (legitimate separate assessment run)
    const runId2 = generateAssessmentRunId('run-test-2');
    const r2 = applyAssessmentRun(r1.building, {
      assessmentRunId: runId2,
      title: 'صيانة مصاعد طارئة',
      category: 'صيانة مصاعد',
      period: '2026-12',
      method: 'equal',
      totalAmountInput: '4500',
      createdAt: '2026-12-06',
      dueDate: '2026-12-16',
    });

    const pass =
      r1.ok &&
      !rDup.ok &&
      rDup.code === 'DUPLICATE_ASSESSMENT_RUN' &&
      r1.building.charges.length === b0.charges.length + 9 &&
      r2.ok &&
      r2.building.charges.length === b0.charges.length + 18;

    return {
      pass,
      actual: `r1=${r1.ok}(+${r1.building.charges.length - b0.charges.length}), dupCode=${!rDup.ok ? rDup.code : 'NONE'}, r2Distinct=${r2.ok}(+${r2.ok ? r2.building.charges.length - b0.charges.length : 0})`,
      evidence: {
        initialCharges: b0.charges.length,
        afterRun1: r1.building.charges.length,
        dupResult: rDup,
        afterRun2: r2.ok ? r2.building.charges.length : -1,
      },
    };
  }
);

// =========================================================================
// 3. DEF-ACC-002 / REG-002 / EXP-003 / EDGE-002 / EDGE-003: Decimal Precision & Negatives
// =========================================================================

recordTest(
  'REG-002',
  ['DEF-ACC-002'],
  'Exact minor-unit (piaster) decimal precision, formatting, and zero/negative/3-decimal rejection',
  'MODIFIED_DEMO',
  '1000.75 stored as 100075 minor, cash becomes 20749.25 formatted "20,749.25 ج.م"; 0, -500, 10.123, NaN all rejected; 19.99 parses cleanly to 1999',
  () => {
    const b0 = cloneBuilding(0);
    const postDec = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة عامة',
      description: 'شراء قطع غيار بكسور قرش',
      amountInput: '1000.75',
      date: '2026-12-05',
      accountId: 'cash',
    });
    const negRes = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة عامة',
      description: 'مبلغ سالب',
      amountInput: '-500',
      date: '2026-12-05',
      accountId: 'cash',
    });
    const zeroRes = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة عامة',
      description: 'مبلغ صفر',
      amountInput: '0',
      date: '2026-12-05',
      accountId: 'cash',
    });
    const threeDecRes = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة عامة',
      description: 'ثلاث خانات عشرية',
      amountInput: '10.123',
      date: '2026-12-05',
      accountId: 'cash',
    });
    const floatTrap = parseEgpToMinor('19.99');
    const cashAfter = postDec.ok ? computeAccountDetails(postDec.building, 'cash') : null;
    const formatted = cashAfter ? formatMinorEgp(cashAfter.currentBalanceMinor) : '';
    const exported = cashAfter ? formatMinorExport(cashAfter.currentBalanceMinor) : '';

    const pass =
      postDec.ok &&
      postDec.data.amountMinor === 100075 &&
      postDec.data.amountEgp === 1000.75 &&
      cashAfter !== null &&
      cashAfter.currentBalanceMinor === 2074925 &&
      formatted.includes('20,749.25') &&
      exported === '20749.25' &&
      !negRes.ok &&
      !zeroRes.ok &&
      !threeDecRes.ok &&
      floatTrap.ok &&
      floatTrap.minor === 1999;

    return {
      pass,
      actual: `minor=${postDec.ok ? postDec.data.amountMinor : 'ERR'}, cashAfter=${cashAfter?.currentBalance}, formatted="${formatted}", neg=${negRes.ok}, zero=${zeroRes.ok}, 3dec=${threeDecRes.ok}`,
      evidence: {
        cashAfterMinor: cashAfter?.currentBalanceMinor,
        formatted,
        exported,
        negRes,
        zeroRes,
        threeDecRes,
        floatTrap,
      },
    };
  }
);

// =========================================================================
// 4. DEF-ACC-003 / REG-003 / BUD-002: Negative Cash Balance & Bank Overdraft Policy
// =========================================================================

recordTest(
  'REG-003',
  ['DEF-ACC-003'],
  'Cash/reserve overdraft unconditionally blocked; bank overdraft governed by explicit policy & role authorization',
  'MODIFIED_DEMO',
  'Cash 50,000 blocked even with auth; reserve 100,000 blocked; bank 200,000 (bal=163,700) blocked under default policy; under warn_with_authorization, blocked for unauthorized role or missing reason, allowed for رئيس اتحاد الملاك with reason+audit (bal=-36,300)',
  () => {
    const b0 = cloneBuilding(0);
    // 1. Cash overdraft (cash=21,750) blocked even with authorization
    const cashBlock = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة',
      description: 'صرف يتجاوز الصندوق',
      amountInput: '50000',
      date: '2026-12-05',
      accountId: 'cash',
      actorRole: 'رئيس اتحاد الملاك',
      overdraftAuthorization: {
        authorized: true,
        authorizedBy: 'رئيس اتحاد الملاك',
        reason: 'محاولة تجاوز للصندوق النقدي',
      },
    });
    // 2. Reserve overdraft (reserve=85,000) blocked
    const reserveBlock = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'عمرة',
      description: 'صرف يتجاوز الاحتياطي',
      amountInput: '100000',
      date: '2026-12-05',
      accountId: 'reserve',
      actorRole: 'رئيس اتحاد الملاك',
    });
    // 3. Bank overdraft (bank=163,700) blocked under default policy='block'
    const bankDefaultBlock = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'مقاولات',
      description: 'شيك يتجاوز البنك',
      amountInput: '200000',
      date: '2026-12-05',
      accountId: 'bank',
      actorRole: 'رئيس اتحاد الملاك',
    });
    // 4. Enable bank policy = warn_with_authorization
    const bWarn = updateBankOverdraftPolicy(
      b0,
      'warn_with_authorization',
      'رئيس اتحاد الملاك'
    );
    // 4a. Unauthorized role rejected
    const bankUnauthRole = postIncomeExpenseEntry(bWarn, {
      type: 'مصروف',
      category: 'مقاولات',
      description: 'سحب غير مفوض',
      amountInput: '200000',
      date: '2026-12-05',
      accountId: 'bank',
      actorRole: 'مالك وحدة',
      overdraftAuthorization: {
        authorized: true,
        authorizedBy: 'مالك وحدة',
        reason: 'محاولة من غير مخول',
      },
    });
    // 4b. Authorized role but missing reason rejected
    const bankNoReason = postIncomeExpenseEntry(bWarn, {
      type: 'مصروف',
      category: 'مقاولات',
      description: 'سحب بدون سبب',
      amountInput: '200000',
      date: '2026-12-05',
      accountId: 'bank',
      actorRole: 'رئيس اتحاد الملاك',
      overdraftAuthorization: {
        authorized: true,
        authorizedBy: 'رئيس اتحاد الملاك',
        reason: '   ',
      },
    });
    // 4c. Authorized role + explicit auth + reason succeeds & records audit trail
    const bankAuthOk = postIncomeExpenseEntry(bWarn, {
      type: 'مصروف',
      category: 'مقاولات',
      description: 'دفعة طارئة معتمدة من البنك',
      amountInput: '200000',
      date: '2026-12-05',
      accountId: 'bank',
      actorRole: 'رئيس اتحاد الملاك',
      overdraftAuthorization: {
        authorized: true,
        authorizedBy: 'رئيس اتحاد الملاك',
        reason: 'تمويل عاجل لإصلاح المصعد بضمان وديعة الاحتياطي',
      },
    });

    const bankBalAfter = bankAuthOk.ok
      ? computeAccountDetails(bankAuthOk.building, 'bank').currentBalance
      : null;

    const pass =
      !cashBlock.ok &&
      cashBlock.code === 'CASH_OVERDRAFT_BLOCKED' &&
      !reserveBlock.ok &&
      reserveBlock.code === 'RESERVE_OVERDRAFT_BLOCKED' &&
      !bankDefaultBlock.ok &&
      bankDefaultBlock.code === 'BANK_OVERDRAFT_BLOCKED' &&
      !bankUnauthRole.ok &&
      bankUnauthRole.code === 'BANK_OVERDRAFT_REQUIRES_AUTH' &&
      !bankNoReason.ok &&
      bankNoReason.code === 'BANK_OVERDRAFT_REQUIRES_AUTH' &&
      bankAuthOk.ok &&
      bankBalAfter === -36300 &&
      bankAuthOk.building.auditLog.some((ev) => ev.action === 'BANK_OVERDRAFT_AUTHORIZED');

    return {
      pass,
      actual: `cash=${!cashBlock.ok ? cashBlock.code : 'OK'}, reserve=${!reserveBlock.ok ? reserveBlock.code : 'OK'}, bankDef=${!bankDefaultBlock.ok ? bankDefaultBlock.code : 'OK'}, unauthRole=${!bankUnauthRole.ok ? bankUnauthRole.code : 'OK'}, noReason=${!bankNoReason.ok ? bankNoReason.code : 'OK'}, bankAuth=${bankAuthOk.ok ? `OK(${bankBalAfter})` : 'FAIL'}`,
      evidence: {
        cashBlock,
        reserveBlock,
        bankDefaultBlock,
        bankUnauthRole,
        bankNoReason,
        bankBalAfter,
        auditCount: bankAuthOk.ok ? bankAuthOk.building.auditLog.length : 0,
      },
    };
  }
);

// =========================================================================
// 5. DEF-ACC-004 / REG-004 / RCP-001 / RCP-002: Monotonic Per-Building Receipt Sequencing
// =========================================================================

recordTest(
  'REG-004',
  ['DEF-ACC-004'],
  'Persistent per-building & per-fiscal-year monotonic receipt sequence (no gap, no prefix drift, no reuse)',
  'MODIFIED_DEMO',
  'Bldg1: MK-2026-1009 then MK-2026-1010 (even if 1009 removed from array); 2027 rollover: MK-2027-0001; Bldg2: YZ-2026-105',
  () => {
    const b1 = cloneBuilding(0);
    const r1 = approvePaymentSubmission(b1, {
      submissionId: 'sub-1',
      issuedAt: '2026-12-05',
      issuedBy: 'أمين الصندوق (تجريبي)',
    });
    if (!r1.ok || !r1.data) return { pass: false, actual: `sub-1 failed: ${!r1.ok ? r1.error : 'no receipt'}`, evidence: { r1 } };

    // Double-approval blocked
    const rDup = approvePaymentSubmission(r1.building, {
      submissionId: 'sub-1',
      issuedAt: '2026-12-05',
      issuedBy: 'أمين الصندوق (تجريبي)',
    });

    // Simulate deleting latest receipt from receipts[] — sequence must NOT reuse 1009!
    const b1Deleted: BuildingData = {
      ...r1.building,
      receipts: r1.building.receipts.slice(0, -1),
    };
    const r2 = approvePaymentSubmission(b1Deleted, {
      submissionId: 'sub-2',
      issuedAt: '2026-12-06',
      issuedBy: 'أمين الصندوق (تجريبي)',
    });
    if (!r2.ok || !r2.data) return { pass: false, actual: `sub-2 failed: ${!r2.ok ? r2.error : 'no receipt'}`, evidence: { r2 } };

    // Fiscal year rollover to 2027
    const b1Rollover: BuildingData = {
      ...r2.building,
      paymentSubmissions: [
        ...r2.building.paymentSubmissions,
        {
          id: 'sub-2027',
          unitId: 'u-a101',
          ownerId: 'p-tariq',
          period: '2027-01',
          amountEgp: 1650,
          method: 'نقدي للصندوق',
          accountId: 'cash',
          referenceNumber: 'CASH-2027-01',
          submittedAt: '2027-01-05',
          status: 'قيد المراجعة',
        },
      ],
    };
    const r2027 = approvePaymentSubmission(b1Rollover, {
      submissionId: 'sub-2027',
      issuedAt: '2027-01-05',
      issuedBy: 'أمين الصندوق (تجريبي)',
    });

    // Building 2 sequence continuity (last seeded YZ-2026-104 -> YZ-2026-105)
    const b2 = cloneBuilding(1);
    const rB2 = approvePaymentSubmission(b2, {
      submissionId: 'sz-1',
      issuedAt: '2026-12-05',
      issuedBy: 'أمين الصندوق (تجريبي)',
    });

    const pass =
      r1.data.receiptNumber === 'MK-2026-1009' &&
      !rDup.ok &&
      rDup.code === 'SUBMISSION_ALREADY_PROCESSED' &&
      r2.data.receiptNumber === 'MK-2026-1010' &&
      r2027.ok &&
      r2027.data?.receiptNumber === 'MK-2027-0001' &&
      rB2.ok &&
      rB2.data?.receiptNumber === 'YZ-2026-105';

    return {
      pass,
      actual: `b1_1=${r1.data.receiptNumber}, b1_afterDelete=${r2.data.receiptNumber}, b1_2027=${r2027.ok ? r2027.data?.receiptNumber : 'ERR'}, b2=${rB2.ok ? rB2.data?.receiptNumber : 'ERR'}`,
      evidence: {
        r1Num: r1.data.receiptNumber,
        dupBlocked: !rDup.ok,
        r2Num: r2.data.receiptNumber,
        r2027Num: r2027.ok ? r2027.data?.receiptNumber : null,
        rB2Num: rB2.ok ? rB2.data?.receiptNumber : null,
      },
    };
  }
);

// =========================================================================
// 6. DEF-ACC-005 / ALLOC-005 / ALLOC-007: Custom Allocation Matching, Drafts & Non-Zero Charges
// =========================================================================

recordTest(
  'ALLOC-005',
  ['DEF-ACC-005'],
  'Custom allocation exact target match posts ONLY non-zero unit charges',
  'MODIFIED_DEMO',
  'Assigning 5,000.25 to u-a101 and 0 to other 8 units posts exactly 1 charge of 500025 minor (0 zero-value charges)',
  () => {
    const b0 = cloneBuilding(0);
    const custom: Record<string, string> = {};
    for (const u of b0.units) custom[u.id] = u.id === 'u-a101' ? '5000.25' : '0';
    const res = applyAssessmentRun(b0, {
      assessmentRunId: 'run-custom-ok',
      title: 'رسوم خاصة بوحدة A-101',
      category: 'تسوية خاصة',
      period: '2026-12',
      method: 'custom',
      totalAmountInput: '5000.25',
      customAmounts: custom,
      createdAt: '2026-12-05',
      dueDate: '2026-12-15',
    });
    const added = res.ok ? res.building.charges.length - b0.charges.length : 0;
    const zeroAdded = res.ok
      ? res.building.charges.filter((c) => c.assessmentRunId === 'run-custom-ok' && (c.amountMinor ?? 0) === 0).length
      : -1;
    return {
      pass: res.ok && added === 1 && zeroAdded === 0 && res.data.totalAmountMinor === 500025,
      actual: `ok=${res.ok}, addedCharges=${added}, zeroValueCharges=${zeroAdded}`,
      evidence: { added, zeroAdded, result: res.ok ? res.data : res },
    };
  }
);

recordTest(
  'ALLOC-007',
  ['DEF-ACC-005'],
  'Incomplete, excessive, and negative custom allocation blocked on posting; incomplete draft saveable without ledger mutation',
  'MODIFIED_DEMO',
  'Under-allocation (4000 vs 5000), over-allocation (6000 vs 5000), and negative unit amount blocked; draft saved cleanly with 0 charges posted',
  () => {
    const b0 = cloneBuilding(0);
    const under: Record<string, string> = { 'u-a101': '4000' };
    const over: Record<string, string> = { 'u-a101': '6000' };
    const neg: Record<string, string> = { 'u-a101': '-100', 'u-a102': '5100' };

    const rUnder = applyAssessmentRun(b0, {
      assessmentRunId: 'run-under',
      title: 'توزيع ناقص',
      category: 'تسوية خاصة',
      period: '2026-12',
      method: 'custom',
      totalAmountInput: '5000',
      customAmounts: under,
    });
    const rOver = applyAssessmentRun(b0, {
      assessmentRunId: 'run-over',
      title: 'توزيع زائد',
      category: 'تسوية خاصة',
      period: '2026-12',
      method: 'custom',
      totalAmountInput: '5000',
      customAmounts: over,
    });
    const rNeg = applyAssessmentRun(b0, {
      assessmentRunId: 'run-neg',
      title: 'توزيع سالب',
      category: 'تسوية خاصة',
      period: '2026-12',
      method: 'custom',
      totalAmountInput: '5000',
      customAmounts: neg,
    });
    const draftRes = saveCustomAllocationDraft(b0, {
      title: 'مسودة ناقصة محفوظة',
      category: 'تسوية خاصة',
      period: '2026-12',
      targetAmountInput: '5000',
      customAmounts: under,
    });

    const pass =
      !rUnder.ok &&
      !rOver.ok &&
      !rNeg.ok &&
      draftRes.ok &&
      draftRes.building.assessmentDrafts.length === 1 &&
      draftRes.building.charges.length === b0.charges.length;

    return {
      pass,
      actual: `underBlocked=${!rUnder.ok}, overBlocked=${!rOver.ok}, negBlocked=${!rNeg.ok}, draftSaved=${draftRes.ok}`,
      evidence: { rUnder, rOver, rNeg, draftCount: draftRes.ok ? draftRes.building.assessmentDrafts.length : 0 },
    };
  }
);

// =========================================================================
// 7. DEF-ACC-006 / EDGE-004 / EDGE-005 / EDGE-006: Invalid Allocation Weights & Zero Units
// =========================================================================

recordTest(
  'EDGE-004',
  ['DEF-ACC-006'],
  'Missing/zero/negative unit area rejected in area allocation',
  'MODIFIED_DEMO',
  'Area allocation returns valid=false with error when any unit has areaSqm <= 0',
  () => {
    const b = cloneBuilding(0);
    b.units[0].areaSqm = 0;
    const ev0 = evaluateAllocation(b, 'area', '10000', {});
    b.units[0].areaSqm = -50;
    const evNeg = evaluateAllocation(b, 'area', '10000', {});
    return {
      pass: !ev0.valid && ev0.errors.length > 0 && !evNeg.valid,
      actual: `zeroValid=${ev0.valid}, negValid=${evNeg.valid}`,
      evidence: { ev0Errors: ev0.errors, evNegErrors: evNeg.errors },
    };
  }
);

recordTest(
  'EDGE-005',
  ['DEF-ACC-006'],
  'Zero eligible units rejected cleanly across all methods',
  'MODIFIED_DEMO',
  'Empty units array yields valid=false and 0 rows without division-by-zero or NaN',
  () => {
    const b = cloneBuilding(0);
    b.units = [];
    const evEq = evaluateAllocation(b, 'equal', '10000', {});
    const evAr = evaluateAllocation(b, 'area', '10000', {});
    const evOw = evaluateAllocation(b, 'ownership', '10000', {});
    return {
      pass: !evEq.valid && !evAr.valid && !evOw.valid && evEq.rows.length === 0,
      actual: `equal=${evEq.valid}, area=${evAr.valid}, ownership=${evOw.valid}`,
      evidence: { eqErrors: evEq.errors },
    };
  }
);

recordTest(
  'EDGE-006',
  ['DEF-ACC-006'],
  'Ownership percentage sum != 100% (outside ±0.01%) rejected; within ±0.01% accepted',
  'MODIFIED_DEMO',
  'Sum 95% and 105% rejected; sum 99.995% accepted',
  () => {
    const b95 = cloneBuilding(0);
    b95.units[0].ownershipSharePct -= 5; // sum = 95%
    const ev95 = evaluateAllocation(b95, 'ownership', '10000', {});

    const b105 = cloneBuilding(0);
    b105.units[0].ownershipSharePct += 5; // sum = 105%
    const ev105 = evaluateAllocation(b105, 'ownership', '10000', {});

    const bTol = cloneBuilding(0);
    bTol.units[0].ownershipSharePct -= 0.005; // sum = 99.995%
    const evTol = evaluateAllocation(bTol, 'ownership', '10000', {});

    return {
      pass: !ev95.valid && !ev105.valid && evTol.valid && evTol.totalAllocatedMinor === 1000000,
      actual: `sum95=${ev95.valid}, sum105=${ev105.valid}, sum99.995=${evTol.valid}`,
      evidence: { err95: ev95.errors, err105: ev105.errors, tolMinor: evTol.totalAllocatedMinor },
    };
  }
);

// =========================================================================
// 8. DEF-ACC-007 / EXP-004: Posted Entry Immutability & Reversal Workflow
// =========================================================================

recordTest(
  'EXP-004',
  ['DEF-ACC-007'],
  'Direct edit of posted entries blocked; reversal restores balance & nets totals without inflating misc income',
  'MODIFIED_DEMO',
  'attemptEditPostedIncomeExpense fails POSTED_ENTRY_IMMUTABLE; reversing expense restores cash & totalExpenses while leaving totalMiscIncome unchanged; double-reversal & reversal-of-reversal blocked; reversal+replacement updates net expense',
  () => {
    const b0 = cloneBuilding(0);
    const s0 = computeBuildingSummary(b0);
    const editBlocked = attemptEditPostedIncomeExpense();

    // Post an expense of 1,500.50 from cash
    const p1 = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'صيانة مصاعد',
      description: 'فاتورة خطأ للتجربة',
      amountInput: '1500.50',
      date: '2026-12-05',
      accountId: 'cash',
    });
    if (!p1.ok) return { pass: false, actual: 'Failed to post test expense', evidence: { p1 } };

    // Reverse without replacement
    const rev1 = reverseIncomeExpenseEntry(p1.building, {
      originalEntryId: p1.data.id,
      reason: 'خطأ في مبلغ الفاتورة',
      date: '2026-12-05',
    });
    if (!rev1.ok) return { pass: false, actual: `Reversal failed: ${rev1.error}`, evidence: { rev1 } };
    const sAfterRev = computeBuildingSummary(rev1.building);

    // Double reversal must be blocked
    const revTwice = reverseIncomeExpenseEntry(rev1.building, {
      originalEntryId: p1.data.id,
      reason: 'محاولة عكس مكررة',
      date: '2026-12-05',
    });

    // Reversal of a reversal entry must be blocked
    const revOfRev = reverseIncomeExpenseEntry(rev1.building, {
      originalEntryId: rev1.data.reversalEntry.id,
      reason: 'عكس القيد العكسي',
      date: '2026-12-05',
    });

    // Reversal + replacement (post 1,000 then replace with 750.25)
    const p2 = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'نظافة',
      description: 'فاتورة نظافة أصلية',
      amountInput: '1000',
      date: '2026-12-05',
      accountId: 'cash',
    });
    const revRep = p2.ok
      ? reverseIncomeExpenseEntry(p2.building, {
          originalEntryId: p2.data.id,
          reason: 'تعديل المبلغ حسب الفاتورة المعتمدة',
          date: '2026-12-05',
          replacementAmountInput: '750.25',
          replacementDescription: 'فاتورة نظافة مصححة',
        })
      : { ok: false as const, code: 'ERR', error: 'post failed' };
    const sAfterRep = revRep.ok ? computeBuildingSummary(revRep.building) : null;

    const pass =
      !editBlocked.ok &&
      editBlocked.code === 'POSTED_ENTRY_IMMUTABLE' &&
      sAfterRev.cashMinor === s0.cashMinor &&
      sAfterRev.totalExpensesMinor === s0.totalExpensesMinor &&
      sAfterRev.totalMiscIncomeMinor === s0.totalMiscIncomeMinor &&
      !revTwice.ok &&
      revTwice.code === 'ALREADY_REVERSED' &&
      !revOfRev.ok &&
      revOfRev.code === 'CANNOT_REVERSE_REVERSAL' &&
      revRep.ok &&
      sAfterRep !== null &&
      sAfterRep.cashMinor === s0.cashMinor - 75025 &&
      sAfterRep.totalExpensesMinor === s0.totalExpensesMinor + 75025 &&
      sAfterRep.totalMiscIncomeMinor === s0.totalMiscIncomeMinor;

    return {
      pass,
      actual: `editBlocked=${!editBlocked.ok}(${!editBlocked.ok ? editBlocked.code : ''}), cashRestored=${sAfterRev.cashMinor === s0.cashMinor}, expRestored=${sAfterRev.totalExpensesMinor === s0.totalExpensesMinor}, miscUnchanged=${sAfterRev.totalMiscIncomeMinor === s0.totalMiscIncomeMinor}, repCashDelta=${sAfterRep ? s0.cashMinor - sAfterRep.cashMinor : 'ERR'}`,
      evidence: {
        s0Cash: s0.cashMinor,
        sAfterRevCash: sAfterRev.cashMinor,
        s0Exp: s0.totalExpensesMinor,
        sAfterRevExp: sAfterRev.totalExpensesMinor,
        s0Misc: s0.totalMiscIncomeMinor,
        sAfterRevMisc: sAfterRev.totalMiscIncomeMinor,
        revTwiceCode: !revTwice.ok ? revTwice.code : 'NONE',
        revOfRevCode: !revOfRev.ok ? revOfRev.code : 'NONE',
      },
    };
  }
);

recordTest(
  'EXP-004B',
  ['DEF-ACC-007', 'DEF-ACC-003'],
  'Reversing miscellaneous income nets misc income and blocks if reversal would cause negative cash balance',
  'MODIFIED_DEMO',
  'Reversing a 2,000 EGP cash misc income restores cash & totalMiscIncome; reversing a 30,000 EGP misc income after spending cash is blocked by REVERSAL_OVERDRAFT_BLOCKED',
  () => {
    const b0 = cloneBuilding(0);
    const s0 = computeBuildingSummary(b0);
    const inc = postIncomeExpenseEntry(b0, {
      type: 'إيراد متنوع',
      category: 'إعلان',
      description: 'إيراد لوحة إعلانية',
      amountInput: '2000',
      date: '2026-12-05',
      accountId: 'cash',
    });
    if (!inc.ok) return { pass: false, actual: 'Failed to post misc income', evidence: { inc } };
    const revInc = reverseIncomeExpenseEntry(inc.building, {
      originalEntryId: inc.data.id,
      reason: 'إلغاء عقد الإعلان قبل التفعيل',
      date: '2026-12-05',
    });
    const sAfter = revInc.ok ? computeBuildingSummary(revInc.building) : null;

    // Spend almost all cash after posting 2000 (approve above-threshold expense via dual-control), then try reversing 2000 -> must block!
    const spendQueued = postIncomeExpenseEntry(inc.building, {
      type: 'مصروف',
      category: 'صيانة',
      description: 'صرف شبه كامل للخزينة',
      amountInput: '23000', // cash is 23,750 -> remaining 750 < 2000 after dual-control approval
      date: '2026-12-05',
      accountId: 'cash',
      actorRole: 'أمين الصندوق',
    });
    const spend = spendQueued.ok
      ? spendQueued.data.status === 'pending_approval'
        ? approvePendingExpense(spendQueued.building, {
            entryId: spendQueued.data.id,
            approverRole: 'رئيس اتحاد الملاك',
            approvedDate: '2026-12-05',
          })
        : spendQueued
      : spendQueued;
    const revBlocked = spend.ok
      ? reverseIncomeExpenseEntry(spend.building, {
          originalEntryId: inc.data.id,
          reason: 'محاولة عكس بعد صرف الرصيد',
          date: '2026-12-05',
        })
      : { ok: false as const, code: 'SETUP_ERR', error: '' };

    const pass =
      revInc.ok &&
      sAfter !== null &&
      sAfter.cashMinor === s0.cashMinor &&
      sAfter.totalMiscIncomeMinor === s0.totalMiscIncomeMinor &&
      sAfter.totalExpensesMinor === s0.totalExpensesMinor &&
      !revBlocked.ok &&
      revBlocked.code === 'REVERSAL_OVERDRAFT_BLOCKED';

    return {
      pass,
      actual: `revIncOk=${revInc.ok}, cashRestored=${sAfter?.cashMinor === s0.cashMinor}, revOverdraftCode=${!revBlocked.ok ? revBlocked.code : 'NONE'}`,
      evidence: { s0Cash: s0.cashMinor, sAfterCash: sAfter?.cashMinor, revBlocked },
    };
  }
);

// =========================================================================
// 9. DEF-ACC-008: Overpayment Advance Credit (2100) Separated from Gross Receivables (1200)
// =========================================================================

recordTest(
  'DEF-ACC-008-REG',
  ['DEF-ACC-008'],
  'Unit overpayment recorded as Advance Credit (2100) without reducing Gross Receivables (1200)',
  'MODIFIED_DEMO',
  'Adding 2,150 EGP receipt on u-a101 (due=1,650) settles 1,650 and creates 500 advance credit; building totalArrears=17,800 (NOT 17,300) and totalAdvanceCredits=500; p-tariq grossRec=5,350 & adv=500',
  () => {
    const b = cloneBuilding(0);
    b.receipts.push({
      id: 'rcp-overpay-test',
      receiptNumber: 'MK-2026-1099',
      unitId: 'u-a101',
      ownerId: 'p-tariq',
      period: '2027-01',
      amountEgp: 2150,
      amountMinor: 215000,
      method: 'نقدي للصندوق',
      accountId: 'cash',
      issuedAt: '2026-12-05',
      issuedBy: 'test',
    });
    const summary = computeBuildingSummary(b);
    const ua101 = computeUnitFinancials(b, 'u-a101')!;
    const pTariq = computeOwnerConsolidated(b, 'p-tariq')!;

    const pass =
      summary.totalArrears === 17800 &&
      summary.totalAdvanceCredits === 500 &&
      ua101.receivableDueEgp === 0 &&
      ua101.advanceCreditEgp === 500 &&
      ua101.balanceDueEgp === -500 &&
      pTariq.advanceCreditsEgp === 500 &&
      pTariq.grossReceivablesEgp === 5350; // A-201 (3600) + B-101 (1750)

    return {
      pass,
      actual: `buildingArrears=${summary.totalArrears}, buildingAdvCredits=${summary.totalAdvanceCredits}, ua101Adv=${ua101.advanceCreditEgp}, pTariqGrossRec=${pTariq.grossReceivablesEgp}, pTariqAdv=${pTariq.advanceCreditsEgp}`,
      evidence: {
        summaryArrears: summary.totalArrears,
        summaryAdv: summary.totalAdvanceCredits,
        ua101Due: ua101.balanceDueEgp,
        ua101Adv: ua101.advanceCreditEgp,
        pTariqGrossRec: pTariq.grossReceivablesEgp,
        pTariqAdv: pTariq.advanceCreditsEgp,
      },
    };
  }
);

// =========================================================================
// 10. DEF-ACC-009 / RPT-001: Canonical Monthly Trends Period Formatting
// =========================================================================

recordTest(
  'RPT-001',
  ['DEF-ACC-009'],
  'Monthly trends strictly keyed by canonical YYYY-MM using receipt cash date (no multi-month corruption)',
  'MODIFIED_DEMO',
  'All trend periods match /^\\d{4}-\\d{2}$/ on Building 1 (after approving multi-month sub-1) and Building 2 (with multi-month receipt)',
  () => {
    const b1 = cloneBuilding(0);
    const approved = approvePaymentSubmission(b1, {
      submissionId: 'sub-1', // period: "2026-11 / 2026-12"
      issuedAt: '2026-12-05',
      issuedBy: 'test',
    });
    const trends1 = approved.ok ? computeMonthlyTrends(approved.building) : [];
    const trends2 = computeMonthlyTrends(cloneBuilding(1));

    const allCanonical1 = trends1.every((t) => isCanonicalPeriod(t.period) && !t.label.includes('/'));
    const allCanonical2 = trends2.every((t) => isCanonicalPeriod(t.period) && !t.label.includes('/'));

    return {
      pass: approved.ok && trends1.length > 0 && trends2.length > 0 && allCanonical1 && allCanonical2,
      actual: `b1Periods=[${trends1.map((t) => t.period).join(',')}], b2Periods=[${trends2.map((t) => t.period).join(',')}]`,
      evidence: {
        trends1: trends1.map((t) => ({ period: t.period, label: t.label, collected: t.collected })),
        trends2: trends2.map((t) => ({ period: t.period, label: t.label, collected: t.collected })),
      },
    };
  }
);

// =========================================================================
// 11. DEF-ACC-010 / EDGE-007: Duplicate Unit Codes & Invalid Unit Fields Rejected
// =========================================================================

recordTest(
  'EDGE-007',
  ['DEF-ACC-010'],
  'Duplicate unit codes (case/whitespace-insensitive) and invalid numeric unit attributes rejected',
  'MODIFIED_DEMO',
  'Adding " a-101 " fails DUPLICATE_UNIT_CODE; renaming u-a102 to "A-101" fails; updating u-a101 keeping "A-101" succeeds; areaSqm=0 fails INVALID_AREA',
  () => {
    const b0 = cloneBuilding(0);
    const addDup = addUnitToBuilding(b0, {
      code: ' a-101 ',
      floor: 'الرابع',
      type: 'سكني',
      areaSqm: 140,
      ownershipSharePct: 5,
      ownerId: 'p-tariq',
      status: 'شاغرة',
      monthlyBaseDuesEgp: 1200,
    });
    const renameDup = updateUnitInBuilding(b0, {
      ...b0.units[1],
      code: 'a-101',
    });
    const selfUpdate = updateUnitInBuilding(b0, {
      ...b0.units[0],
      floor: 'الأول — محدث',
    });
    const invalidArea = addUnitToBuilding(b0, {
      code: 'Z-999',
      floor: 'الرابع',
      type: 'سكني',
      areaSqm: 0,
      ownershipSharePct: 5,
      ownerId: 'p-tariq',
      status: 'شاغرة',
      monthlyBaseDuesEgp: 1200,
    });

    const pass =
      !addDup.ok &&
      addDup.code === 'DUPLICATE_UNIT_CODE' &&
      !renameDup.ok &&
      renameDup.code === 'DUPLICATE_UNIT_CODE' &&
      selfUpdate.ok &&
      !invalidArea.ok &&
      invalidArea.code === 'INVALID_AREA';

    return {
      pass,
      actual: `addDup=${!addDup.ok ? addDup.code : 'OK'}, renameDup=${!renameDup.ok ? renameDup.code : 'OK'}, selfUpdate=${selfUpdate.ok}, invalidArea=${!invalidArea.ok ? invalidArea.code : 'OK'}`,
      evidence: { addDup, renameDup, selfUpdateOk: selfUpdate.ok, invalidArea },
    };
  }
);

// =========================================================================
// 12. DEF-ACC-011 / EDGE-008: Deterministic Fair Rounding (Hamilton + Cycle Rotation)
// =========================================================================

recordTest(
  'EDGE-008',
  ['DEF-ACC-011'],
  'Hamilton largest-remainder allocation in piasters with cycle-rotating tie-breaker eliminates first-unit bias',
  'MODIFIED_DEMO',
  '3 equal units splitting 100.00 EGP across 3 consecutive runs receive [3334,3333,3333], [3333,3334,3333], [3333,3333,3334] — exact 100.00 EGP cumulative each',
  () => {
    const b = cloneBuilding(0);
    b.units = b.units.slice(0, 3); // A-101, A-102, A-201
    const r0 = applyAssessmentRun(b, {
      assessmentRunId: 'cycle-0',
      title: 'دورة 1',
      category: 'تسوية خاصة',
      period: '2026-10',
      method: 'equal',
      totalAmountInput: '100',
    });
    const r1 = r0.ok
      ? applyAssessmentRun(r0.building, {
          assessmentRunId: 'cycle-1',
          title: 'دورة 2',
          category: 'تسوية خاصة',
          period: '2026-11',
          method: 'equal',
          totalAmountInput: '100',
        })
      : r0;
    const r2 = r1.ok
      ? applyAssessmentRun(r1.building, {
          assessmentRunId: 'cycle-2',
          title: 'دورة 3',
          category: 'تسوية خاصة',
          period: '2026-12',
          method: 'equal',
          totalAmountInput: '100',
        })
      : r1;

    if (!r0.ok || !r1.ok || !r2.ok) {
      return { pass: false, actual: 'Failed one of 3 cycles', evidence: { r0, r1, r2 } };
    }

    const extract = (bData: BuildingData, runId: string) =>
      b.units.map(
        (u) =>
          bData.charges.find((c) => c.assessmentRunId === runId && c.unitId === u.id)
            ?.amountMinor ?? 0
      );

    const c0 = extract(r0.building, 'cycle-0');
    const c1 = extract(r1.building, 'cycle-1');
    const c2 = extract(r2.building, 'cycle-2');
    const cumulative = [0, 1, 2].map((i) => c0[i] + c1[i] + c2[i]);

    const pass =
      JSON.stringify(c0) === JSON.stringify([3334, 3333, 3333]) &&
      JSON.stringify(c1) === JSON.stringify([3333, 3334, 3333]) &&
      JSON.stringify(c2) === JSON.stringify([3333, 3333, 3334]) &&
      JSON.stringify(cumulative) === JSON.stringify([10000, 10000, 10000]);

    return {
      pass,
      actual: `c0=${JSON.stringify(c0)}, c1=${JSON.stringify(c1)}, c2=${JSON.stringify(c2)}, cumulative=${JSON.stringify(cumulative)}`,
      evidence: { c0, c1, c2, cumulative },
    };
  }
);

// =========================================================================
// 13. DEF-ACC-012: Static Print CSS & Zero Hardcoded Operation Dates
// =========================================================================

recordTest(
  'DEF-ACC-012-STATIC',
  ['DEF-ACC-012'],
  'Dynamic operational date (no hardcoded 2026-12-04 outside seed data) & @media print modal CSS present',
  'STATIC_SOURCE',
  'Zero occurrences of 2026-12-04 in src/ excluding mockBuildings.ts; @media print rules for .print-modal-backdrop and .print-modal-content exist; screens reference them; no direct edit on posted entries',
  () => {
    const root = path.resolve(process.cwd(), 'src');
    const hardcodedHits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name !== 'mockBuildings.ts' && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))) {
          const content = fs.readFileSync(full, 'utf8');
          if (content.includes('2026-12-04')) {
            hardcodedHits.push(path.relative(root, full));
          }
        }
      }
    };
    walk(root);

    const css = fs.readFileSync(path.join(root, 'index.css'), 'utf8');
    const assessSrc = fs.readFileSync(path.join(root, 'screens/AssessmentsAndTransactionsScreens.tsx'), 'utf8');
    const opsSrc = fs.readFileSync(path.join(root, 'screens/OperationsAndGovernanceScreens.tsx'), 'utf8');
    const hasPrintCss =
      css.includes('@media print') &&
      css.includes('.print-modal-backdrop') &&
      css.includes('.print-modal-content');
    const screensUsePrintClasses =
      assessSrc.includes('print-modal-backdrop') &&
      assessSrc.includes('print-modal-content') &&
      opsSrc.includes('print-modal-backdrop') &&
      opsSrc.includes('print-modal-content');
    const noDirectEditButton = !assessSrc.includes('تعديل قيد مالي');
    const todayValid = /^\d{4}-\d{2}-\d{2}$/.test(getTodayIsoDate());

    const pass =
      hardcodedHits.length === 0 &&
      hasPrintCss &&
      screensUsePrintClasses &&
      noDirectEditButton &&
      todayValid;

    return {
      pass,
      actual: `hardcodedHits=${hardcodedHits.length}, hasPrintCss=${hasPrintCss}, screensUsePrintClasses=${screensUsePrintClasses}, noDirectEdit=${noDirectEditButton}, today=${getTodayIsoDate()}`,
      evidence: { hardcodedHits, hasPrintCss, screensUsePrintClasses, noDirectEditButton, today: getTodayIsoDate() },
    };
  }
);

// =========================================================================
// 14. E2E-001 & E2E-002: End-to-End Financial Workflow Integrity
// =========================================================================

recordTest(
  'E2E-001',
  ['DEF-ACC-001', 'DEF-ACC-002', 'DEF-ACC-004', 'DEF-ACC-009'],
  'End-to-end: decimal assessment -> payment approval -> statement & cash balance conservation',
  'MODIFIED_DEMO',
  'Applying 9,000.90 equal assessment (+1,000.10/unit) and approving sub-1 (+3,600 bank for u-a201) updates bank, billed, collected, unit due, receipt MK-2026-1009, and canonical trends',
  () => {
    const b0 = cloneBuilding(0);
    const s0 = computeBuildingSummary(b0);

    const a1 = applyAssessmentRun(b0, {
      assessmentRunId: 'e2e-run-1',
      title: 'صيانة نهاية العام',
      category: 'صيانة مصاعد',
      period: '2026-12',
      method: 'equal',
      totalAmountInput: '9000.90',
      createdAt: '2026-12-05',
      dueDate: '2026-12-20',
    });
    if (!a1.ok) return { pass: false, actual: `Assessment failed: ${a1.error}`, evidence: { a1 } };

    const p1 = approvePaymentSubmission(a1.building, {
      submissionId: 'sub-1', // 3600 EGP to bank for u-a201
      issuedAt: '2026-12-05',
      issuedBy: 'رئيس اتحاد الملاك (تجريبي)',
    });
    if (!p1.ok || !p1.data) return { pass: false, actual: `Approve failed: ${!p1.ok ? p1.error : 'no receipt'}`, evidence: { p1 } };

    const s1 = computeBuildingSummary(p1.building);
    const ua201Before = computeUnitFinancials(b0, 'u-a201')!;
    const ua201After = computeUnitFinancials(p1.building, 'u-a201')!;
    const trends = computeMonthlyTrends(p1.building);

    const pass =
      s1.totalBilledMinor === s0.totalBilledMinor + 900090 &&
      s1.totalCollectedMinor === s0.totalCollectedMinor + 360000 &&
      s1.bankMinor === s0.bankMinor + 360000 &&
      ua201After.balanceDueMinor === ua201Before.balanceDueMinor + 100010 - 360000 &&
      p1.data.receiptNumber === 'MK-2026-1009' &&
      trends.every((t) => isCanonicalPeriod(t.period));

    return {
      pass,
      actual: `billedDelta=${s1.totalBilledMinor - s0.totalBilledMinor}, bankDelta=${s1.bankMinor - s0.bankMinor}, rcp=${p1.data.receiptNumber}, ua201DueAfter=${ua201After.balanceDueEgp}`,
      evidence: {
        s0: { billed: s0.totalBilledMinor, collected: s0.totalCollectedMinor, bank: s0.bankMinor },
        s1: { billed: s1.totalBilledMinor, collected: s1.totalCollectedMinor, bank: s1.bankMinor },
        ua201BeforeDue: ua201Before.balanceDueMinor,
        ua201AfterDue: ua201After.balanceDueMinor,
      },
    };
  }
);

recordTest(
  'E2E-002',
  ['DEF-ACC-002', 'DEF-ACC-003', 'DEF-ACC-007'],
  'End-to-end: expense -> overdraft rejection -> reversal with replacement -> full account conservation',
  'MODIFIED_DEMO',
  'Valid decimal expense (2500.75) succeeds, oversized expense rejected, reversal+replacement (2000.25) leaves cash exact (-200025 minor) and audit trail intact',
  () => {
    const b0 = cloneBuilding(0);
    const s0 = computeBuildingSummary(b0);

    const e1 = postIncomeExpenseEntry(b0, {
      type: 'مصروف',
      category: 'كهرباء',
      description: 'فاتورة كهرباء مبدئية',
      amountInput: '2500.75',
      date: '2026-12-05',
      accountId: 'cash',
    });
    if (!e1.ok) return { pass: false, actual: `e1 failed: ${e1.error}`, evidence: { e1 } };

    const over = postIncomeExpenseEntry(e1.building, {
      type: 'مصروف',
      category: 'كهرباء',
      description: 'صرف زائد',
      amountInput: '99999',
      date: '2026-12-05',
      accountId: 'cash',
    });

    const rev = reverseIncomeExpenseEntry(e1.building, {
      originalEntryId: e1.data.id,
      reason: 'تصحيح قراءة العداد',
      date: '2026-12-05',
      replacementAmountInput: '2000.25',
      replacementDescription: 'فاتورة كهرباء مصححة',
    });
    if (!rev.ok) return { pass: false, actual: `rev failed: ${rev.error}`, evidence: { rev } };

    const s1 = computeBuildingSummary(rev.building);
    const pass =
      !over.ok &&
      s1.cashMinor === s0.cashMinor - 200025 &&
      s1.totalExpensesMinor === s0.totalExpensesMinor + 200025 &&
      s1.totalMiscIncomeMinor === s0.totalMiscIncomeMinor &&
      rev.building.auditLog.length >= 2;

    return {
      pass,
      actual: `overBlocked=${!over.ok}, cashDelta=${s1.cashMinor - s0.cashMinor}, expDelta=${s1.totalExpensesMinor - s0.totalExpensesMinor}, auditEvents=${rev.building.auditLog.length}`,
      evidence: {
        s0Cash: s0.cashMinor,
        s1Cash: s1.cashMinor,
        s0Exp: s0.totalExpensesMinor,
        s1Exp: s1.totalExpensesMinor,
        auditActions: rev.building.auditLog.map((a) => a.action),
      },
    };
  }
);

// Write evidence JSON
const summaryStats = {
  executedAt: new Date().toISOString(),
  targetWorkspace: '/app/applet',
  totalExecuted: results.length,
  passCount: results.filter((r) => r.status === 'PASS').length,
  failCount: results.filter((r) => r.status === 'FAIL').length,
  results,
};

fs.writeFileSync(
  '/tmp/mk-accounting-phase-c-promoted/phase_c_promoted_evidence.json',
  JSON.stringify(summaryStats, null, 2),
  'utf8'
);

console.log(`PHASE_C_SUITE: total=${summaryStats.totalExecuted} PASS=${summaryStats.passCount} FAIL=${summaryStats.failCount}`);
for (const r of results) {
  console.log(`[${r.status}] ${r.testId} (${r.defectIds.join(',') || 'BASELINE'}) — ${r.actual}`);
}
if (summaryStats.failCount > 0) {
  process.exit(1);
}
