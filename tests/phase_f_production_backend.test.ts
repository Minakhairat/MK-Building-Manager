import fs from 'fs';
import path from 'path';
import {
  computeHamiltonAllocationMinor,
  executeApplyAssessmentRun,
  executeApprovePaymentSubmission,
  executeApprovePendingExpense,
  executeCloseFiscalPeriod,
  executeCreateMemberInvite,
  executeInitializeOwnerMembership,
  executePostExpense,
  executeRedeemMemberInvite,
  executeReversePayment,
  executeRevokeMemberAccess,
  executeUpsertBudgetLine,
  hashInviteCode,
} from '../firebase/functions/src/core/ledgerCore';
import {
  executeCompleteTenantPairing,
  executeConfirmOwnerLiveAccess,
  executeCreateBuildingPairingSession,
  validateTenantPublicConfig,
  type HubBuildingDirectoryDoc,
  type HubTransactionalStore,
  type HubTxContext,
} from '../firebase-hub/src/pairingCore';
import type {
  ExpenseDoc,
  FinancialAccountDoc,
  InviteDoc,
  LedgerEntryDoc,
  PaymentSubmissionDoc,
  PaymentTransactionDoc,
  ReceiptCounterDoc,
  TenantMemberDoc,
  TenantMetadataDoc,
  TransactionalStore,
  TxContext,
  UnitAccessDoc,
  UnitChargeDoc,
  UnitCreditDoc,
  UnitDoc,
} from '../firebase/functions/src/types';
import {
  computeCanonicalLedgerHash,
  verifyCleanRoomRestore,
  type BackupSourceManifest,
  type RestoredTargetSnapshot,
} from '../ops/cleanRoomRestoreVerifier';
import {
  resolveRuntimeMode,
  TenantSessionManager,
} from '../src/services/tenantSessionManager';
import {
  buildConsolidatedOwnerWhatsAppMessage,
  buildInviteWhatsAppMessage,
  buildReceiptWhatsAppMessage,
  buildUnitStatementWhatsAppMessage,
  buildWhatsAppShareUrl,
  normalizeWhatsAppPhone,
} from '../src/utils/whatsappShare';
import {
  mapBackendRoleToUiRole,
  validatePaymentProofFile,
} from '../src/services/tenantLiveRepository';

/**
 * MK Building Manager — Phase F Production Backend, Rules, Ops & PWA Verification Suite
 *
 * Strictly local automated verification (ZERO live cloud execution).
 */

interface TestOutcome {
  id: string;
  name: string;
  status: 'PASS' | 'FAIL';
  details: string;
}

const results: TestOutcome[] = [];

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`ASSERTION_FAILED: ${message}`);
  }
}

async function runTest(id: string, name: string, fn: () => Promise<string> | string): Promise<void> {
  try {
    const details = await fn();
    results.push({ id, name, status: 'PASS', details });
    console.log(`[PASS] ${id} — ${name}: ${details}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    results.push({ id, name, status: 'FAIL', details: message });
    console.error(`[FAIL] ${id} — ${name}: ${message}`);
  }
}

/**
 * Serializing ACID In-Memory TransactionalStore with copy-on-write snapshot & rollback on throw.
 */
class InMemoryTransactionalStore implements TransactionalStore {
  private db = new Map<string, Map<string, unknown>>();
  private tail: Promise<unknown> = Promise.resolve();

  seed<T>(collection: string, docId: string, data: T): void {
    let col = this.db.get(collection);
    if (!col) {
      col = new Map<string, unknown>();
      this.db.set(collection, col);
    }
    col.set(docId, structuredClone(data));
  }

  getDoc<T>(collection: string, docId: string): T | null {
    const val = this.db.get(collection)?.get(docId);
    return val === undefined ? null : (structuredClone(val) as T);
  }

  listDocs<T>(collection: string): T[] {
    const col = this.db.get(collection);
    if (!col) return [];
    return Array.from(col.values()).map((v) => structuredClone(v) as T);
  }

  runTransaction<R>(fn: (tx: TxContext) => Promise<R>): Promise<R> {
    const exec = async (): Promise<R> => {
      // Deep snapshot for copy-on-write ACID isolation
      const working = new Map<string, Map<string, unknown>>();
      for (const [colName, colMap] of this.db.entries()) {
        const cloned = new Map<string, unknown>();
        for (const [k, v] of colMap.entries()) {
          cloned.set(k, structuredClone(v));
        }
        working.set(colName, cloned);
      }

      const tx: TxContext = {
        async get<T>(collection: string, docId: string): Promise<T | null> {
          const v = working.get(collection)?.get(docId);
          return v === undefined ? null : (structuredClone(v) as T);
        },
        async list<T>(collection: string, predicate?: (doc: T) => boolean): Promise<T[]> {
          const col = working.get(collection);
          if (!col) return [];
          const items = Array.from(col.values()).map((v) => structuredClone(v) as T);
          return predicate ? items.filter(predicate) : items;
        },
        set<T>(collection: string, docId: string, data: T): void {
          let col = working.get(collection);
          if (!col) {
            col = new Map<string, unknown>();
            working.set(collection, col);
          }
          col.set(docId, structuredClone(data));
        },
      };

      // Yield microtask to allow real Promise.all interleaving before commit
      await Promise.resolve();
      const result = await fn(tx);
      // Commit atomically on success
      this.db = working;
      return result;
    };

    const next = this.tail.then(exec, exec);
    this.tail = next.catch(() => undefined);
    return next;
  }
}

function createMember(
  uid: string,
  role: TenantMemberDoc['role'],
  status: TenantMemberDoc['status'] = 'active'
): TenantMemberDoc {
  return {
    schemaVersion: 1,
    globalUid: uid,
    fullName: `User ${uid}`,
    role,
    status,
    sessionEpoch: 1,
    permissions: {
      canViewBuildingLedgerSummary: role !== 'tenant',
      canViewReserveFund: role !== 'tenant',
      canSubmitPaymentProof: true,
      canApprovePayments: role === 'association_president' || role === 'treasurer',
      canManageUnitsAndMembers: role === 'association_president' || role === 'manager',
      canManageExpenses: role === 'association_president' || role === 'treasurer' || role === 'manager',
      canManageMaintenance: true,
    },
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function createBaseStore(unitCount = 3): InMemoryTransactionalStore {
  const store = new InMemoryTransactionalStore();
  const meta: TenantMetadataDoc = {
    schemaVersion: 1,
    rulesVersion: '1.0.0',
    functionsVersion: '1.0.0',
    buildingId: 'bld_sovereign_01',
    currencyCode: 'EGP',
    currencyDecimals: 2,
    receiptPrefix: 'MK',
    receiptSeqPad: 4,
    completedAssessmentCount: 0,
    bankOverdraftPolicy: 'block',
    autoApplyAdvanceCredit: true,
    expenseApprovalPolicy: {
      enabled: true,
      dualControlThresholdMinor: 50000, // 500.00 EGP
    },
    maintenanceMode: false,
    invitePepper: 'pepper_test_sovereign_v1',
  };
  store.seed('system', 'metadata', meta);
  store.seed('members', 'uid_pres', createMember('uid_pres', 'association_president'));
  store.seed('members', 'uid_treas', createMember('uid_treas', 'treasurer'));
  store.seed('members', 'uid_mgr', createMember('uid_mgr', 'manager'));
  store.seed('members', 'uid_owner1', createMember('uid_owner1', 'owner'));
  store.seed('members', 'uid_tenant1', createMember('uid_tenant1', 'tenant'));

  const accounts: FinancialAccountDoc[] = [
    { accountId: '1010', code: '1010', category: 'cash', balanceMinor: 100000, isActive: true },
    { accountId: '1020', code: '1020', category: 'bank', balanceMinor: 200000, isActive: true },
    { accountId: '1200', code: '1200', category: 'receivable', balanceMinor: 0, isActive: true },
    { accountId: '2100', code: '2100', category: 'liability', balanceMinor: 0, isActive: true },
    { accountId: '3020', code: '3020', category: 'reserve', balanceMinor: 50000, isActive: true },
  ];
  for (const a of accounts) {
    store.seed('financialAccounts', a.accountId, a);
  }

  for (let i = 1; i <= unitCount; i++) {
    const unitId = `u_${String(i).padStart(3, '0')}`;
    const unit: UnitDoc = {
      unitId,
      unitCode: `A-${String(i).padStart(3, '0')}`,
      areaMilliSqm: 100000 + (i % 5) * 10000,
      ownershipShareBps: Math.floor(10000 / unitCount),
      occupancyStatus: 'occupied_by_owner',
      isActive: true,
      unpaidChargesMinor: 0,
      advanceCreditMinor: 0,
    };
    store.seed('units', unitId, unit);
  }
  return store;
}

function assertTrialBalanceZero(store: InMemoryTransactionalStore): { debits: number; credits: number } {
  const entries = store.listDocs<LedgerEntryDoc>('ledgerEntries');
  let debits = 0;
  let credits = 0;
  for (const e of entries) {
    for (const l of e.lines) {
      debits += l.debitMinor;
      credits += l.creditMinor;
    }
  }
  assert(debits === credits, `Trial balance mismatch: debits=${debits}, credits=${credits}`);
  return { debits, credits };
}

async function main() {
  // PF-01: Small Assessment + BigInt Hamilton + Rotating Tie-Break + Idempotent Replay
  await runTest(
    'PF-01',
    'Balanced Double-Entry Assessment, Hamilton Allocation & Idempotent Replay',
    async () => {
      const store = createBaseStore(3);
      const r1 = await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'run_2026_01',
        title: 'Jan 2026 Maintenance',
        billingPeriod: '2026-01',
        dueDate: '2026-01-15',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 100000, // 1000.00 / 3 => 33334, 33333, 33333
      });
      assert(r1.ok && r1.data?.postedUnitCount === 3 && r1.data?.sagaChunks === 1, 'Run 1 failed');

      const charges1 = store
        .listDocs<UnitChargeDoc>('unitCharges')
        .sort((a, b) => a.unitCodeSnapshot.localeCompare(b.unitCodeSnapshot));
      assert(charges1.reduce((s, c) => s + c.amountMinor, 0) === 100000, 'Sum conservation failed');
      assert(charges1[0].amountMinor === 33334 && charges1[1].amountMinor === 33333, 'Rotation 0 tie-break wrong');

      // Replay same assessmentRunId
      const r1Replay = await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'run_2026_01',
        title: 'Jan 2026 Maintenance',
        billingPeriod: '2026-01',
        dueDate: '2026-01-15',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 100000,
      });
      assert(r1Replay.ok && r1Replay.replayed === true, 'Replay did not return replayed=true');
      assert(store.listDocs<UnitChargeDoc>('unitCharges').length === 3, 'Replay duplicated charges');

      // Second run verifies tie-break rotated to unit 2
      const r2 = await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'run_2026_02',
        title: 'Feb 2026 Maintenance',
        billingPeriod: '2026-02',
        dueDate: '2026-02-15',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 100000,
      });
      assert(r2.ok, 'Run 2 failed');
      const charges2 = store
        .listDocs<UnitChargeDoc>('unitCharges')
        .filter((c) => c.billingPeriod === '2026-02')
        .sort((a, b) => a.unitCodeSnapshot.localeCompare(b.unitCodeSnapshot));
      assert(charges2[1].amountMinor === 33334 && charges2[0].amountMinor === 33333, 'Rotation 1 tie-break failed');

      const tb = assertTrialBalanceZero(store);
      const acc1200 = store.getDoc<FinancialAccountDoc>('financialAccounts', '1200');
      assert(acc1200?.balanceMinor === 200000, 'Account 1200 mismatch');
      return `3 units x 2 runs conserved (TB=${tb.debits}), tie-break rotated u1->u2, idempotent replay verified`;
    }
  );

  // PF-02: 250-Unit Large Compound Chunked Saga + Crash Recovery
  await runTest(
    'PF-02',
    '250-Unit Large Compound Chunked Saga Crash & Idempotent Resume',
    async () => {
      const store = createBaseStore(250);
      let crashed = false;
      try {
        await executeApplyAssessmentRun(store, {
          actorUid: 'uid_pres',
          assessmentRunId: 'compound_250_q1',
          title: 'Q1 Compound Assessment',
          billingPeriod: '2026-03',
          dueDate: '2026-03-01',
          liabilityClass: 'owner_only',
          allocationMethod: 'area_sqm',
          totalTargetMinor: 25000001, // Odd prime-like total
          failAfterChunk: 2,
        });
      } catch (e) {
        crashed = String(e).includes('SIMULATED_SAGA_CRASH_AFTER_CHUNK_2');
      }
      assert(crashed, 'Expected simulated saga crash after chunk 2');

      const midCharges = store.listDocs<UnitChargeDoc>('unitCharges');
      assert(midCharges.length === 160, `Expected 160 partial charges (2x80), got ${midCharges.length}`);
      assert(
        midCharges.every((c) => c.postingState === 'posting_in_progress'),
        'Partial charges must remain posting_in_progress'
      );
      assert(store.listDocs<LedgerEntryDoc>('ledgerEntries').length === 0, 'No ledger entry before finalization');

      // Resume with identical assessmentRunId (no failAfterChunk)
      const resumed = await executeApplyAssessmentRun(store, {
        actorUid: 'uid_pres',
        assessmentRunId: 'compound_250_q1',
        title: 'Q1 Compound Assessment',
        billingPeriod: '2026-03',
        dueDate: '2026-03-01',
        liabilityClass: 'owner_only',
        allocationMethod: 'area_sqm',
        totalTargetMinor: 25000001,
      });
      assert(resumed.ok && resumed.data?.postedUnitCount === 250 && resumed.data?.sagaChunks === 4, 'Saga resume failed');

      const finalCharges = store.listDocs<UnitChargeDoc>('unitCharges');
      assert(finalCharges.length === 250, `Expected exactly 250 charges, got ${finalCharges.length}`);
      assert(finalCharges.every((c) => c.postingState === 'posted'), 'All charges must flip to posted');
      assert(finalCharges.reduce((s, c) => s + c.amountMinor, 0) === 25000001, '250-unit total not conserved');

      // Third call replays cleanly
      const replayed = await executeApplyAssessmentRun(store, {
        actorUid: 'uid_pres',
        assessmentRunId: 'compound_250_q1',
        title: 'Q1 Compound Assessment',
        billingPeriod: '2026-03',
        dueDate: '2026-03-01',
        liabilityClass: 'owner_only',
        allocationMethod: 'area_sqm',
        totalTargetMinor: 25000001,
      });
      assert(replayed.ok && replayed.replayed === true, 'Saga third call must replay');

      const tb = assertTrialBalanceZero(store);
      return `250 units crashed at 160/250, resumed across 4 chunks with 0 duplicates, TB=${tb.debits}`;
    }
  );

  // PF-03: 10-Way Concurrent Payment Approval Race Condition (Same Submission)
  await runTest(
    'PF-03',
    '10-Way Concurrent Payment Approval Race Condition (Same Submission)',
    async () => {
      const store = createBaseStore(2);
      await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'race_asmt',
        title: 'Race Test',
        billingPeriod: '2026-01',
        dueDate: '2026-01-10',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 20000,
      });

      const sub: PaymentSubmissionDoc = {
        submissionId: 'sub_race_01',
        submittedByUid: 'uid_owner1',
        unitAllocations: [{ unitId: 'u_001', claimedMinor: 10000 }],
        totalClaimedMinor: 10000,
        targetAccountId: 'bank',
        transferReference: 'INSTAPAY-9991',
        transferDate: '2026-01-12',
        status: 'submitted',
        createdAt: '2026-01-12T10:00:00.000Z',
      };
      store.seed('paymentSubmissions', sub.submissionId, sub);

      const outcomes = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          executeApprovePaymentSubmission(store, {
            actorUid: idx % 2 === 0 ? 'uid_treas' : 'uid_pres',
            submissionId: 'sub_race_01',
            idempotencyKey: `idem_race_${idx}`,
            postingDate: '2026-01-12',
          })
        )
      );

      const successes = outcomes.filter((o) => o.ok);
      const alreadyProcessed = outcomes.filter((o) => !o.ok && o.code === 'ALREADY_PROCESSED');
      assert(successes.length === 1, `Expected exactly 1 approval, got ${successes.length}`);
      assert(alreadyProcessed.length === 9, `Expected 9 ALREADY_PROCESSED, got ${alreadyProcessed.length}`);
      assert(store.listDocs<PaymentTransactionDoc>('payments').length === 1, 'Expected 1 payment doc');
      const counter = store.getDoc<ReceiptCounterDoc>('counters', 'receipts_2026');
      assert(counter?.nextSeq === 2, `Expected nextSeq=2, got ${counter?.nextSeq}`);
      assertTrialBalanceZero(store);
      return `1 approved (${successes[0].data?.receiptNumbers[0]}), 9 blocked with ALREADY_PROCESSED, nextSeq=2`;
    }
  );

  // PF-04: 10-Way Concurrent Payment Approval (10 Distinct Submissions — Monotonic Receipts)
  await runTest(
    'PF-04',
    '10-Way Concurrent Distinct Payment Approvals (Zero Duplicate Receipts)',
    async () => {
      const store = createBaseStore(10);
      await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'seq_asmt',
        title: 'Seq Test',
        billingPeriod: '2026-01',
        dueDate: '2026-01-10',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 100000,
      });

      for (let i = 1; i <= 10; i++) {
        const subId = `sub_seq_${i}`;
        store.seed<PaymentSubmissionDoc>('paymentSubmissions', subId, {
          submissionId: subId,
          submittedByUid: 'uid_owner1',
          unitAllocations: [{ unitId: `u_${String(i).padStart(3, '0')}`, claimedMinor: 10000 }],
          totalClaimedMinor: 10000,
          targetAccountId: 'bank',
          transferReference: `REF-${i}`,
          transferDate: '2026-01-15',
          status: 'submitted',
          createdAt: '2026-01-15T10:00:00.000Z',
        });
      }

      const outcomes = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          executeApprovePaymentSubmission(store, {
            actorUid: 'uid_treas',
            submissionId: `sub_seq_${idx + 1}`,
            idempotencyKey: `idem_seq_${idx + 1}`,
            postingDate: '2026-01-15',
          })
        )
      );

      assert(outcomes.every((o) => o.ok), 'All 10 distinct submissions must succeed');
      const receipts = outcomes.flatMap((o) => o.data?.receiptNumbers ?? []).sort();
      const unique = new Set(receipts);
      assert(unique.size === 10, `Duplicate receipt found: ${receipts.join(',')}`);
      assert(receipts[0] === 'MK-2026-0001' && receipts[9] === 'MK-2026-0010', `Sequence gap: ${receipts.join(',')}`);
      const counter = store.getDoc<ReceiptCounterDoc>('counters', 'receipts_2026');
      assert(counter?.nextSeq === 11, `Expected nextSeq=11, got ${counter?.nextSeq}`);
      assertTrialBalanceZero(store);
      return `Issued contiguous unique receipts MK-2026-0001..MK-2026-0010, nextSeq=11`;
    }
  );

  // PF-05 & PF-06: Multi-Unit Allocation + Overpayment (2100) + Auto-Apply + LIFO Cascade Reversal
  await runTest(
    'PF-05',
    'Multi-Unit Payment Allocation, AdvanceCredit (2100) & Auto-Apply Parity',
    async () => {
      const store = createBaseStore(2);
      await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'multi_01',
        title: 'Month 1',
        billingPeriod: '2026-01',
        dueDate: '2026-01-10',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 20000, // 10000 each
      });

      // Single submission paying u_001 exact (10000) and u_002 with +6000 advance credit (16000)
      store.seed<PaymentSubmissionDoc>('paymentSubmissions', 'sub_multi_1', {
        submissionId: 'sub_multi_1',
        submittedByUid: 'uid_owner1',
        unitAllocations: [
          { unitId: 'u_001', claimedMinor: 10000 },
          { unitId: 'u_002', claimedMinor: 16000 },
        ],
        totalClaimedMinor: 26000,
        targetAccountId: 'bank',
        transferReference: 'MULTI-001',
        transferDate: '2026-01-12',
        status: 'submitted',
        createdAt: '2026-01-12T10:00:00.000Z',
      });

      const app = await executeApprovePaymentSubmission(store, {
        actorUid: 'uid_treas',
        submissionId: 'sub_multi_1',
        idempotencyKey: 'idem_multi_1',
        postingDate: '2026-01-12',
      });
      assert(app.ok && app.data?.receiptNumbers.length === 2, 'Multi-unit approval failed');
      assert(store.getDoc<UnitCreditDoc>('unitCredits', 'u_002')?.availableCreditMinor === 6000, 'Unit 2 credit wrong');
      assert(store.getDoc<FinancialAccountDoc>('financialAccounts', '2100')?.balanceMinor === 6000, 'Acc 2100 wrong');

      // Month 2 assessment -> auto-applies 6000 credit to u_002's 10000 charge leaving 4000 unpaid
      await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'multi_02',
        title: 'Month 2',
        billingPeriod: '2026-02',
        dueDate: '2026-02-10',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 20000,
      });

      const u2Credit = store.getDoc<UnitCreditDoc>('unitCredits', 'u_002')?.availableCreditMinor ?? -1;
      assert(u2Credit === 0, `Expected u_002 credit consumed to 0, got ${u2Credit}`);
      const acc1200 = store.getDoc<FinancialAccountDoc>('financialAccounts', '1200')?.balanceMinor;
      const sumRem = store.listDocs<UnitChargeDoc>('unitCharges').reduce((s, c) => s + c.remainingMinor, 0);
      assert(acc1200 === 14000 && sumRem === 14000, `1200 parity mismatch: acc=${acc1200}, sum=${sumRem}`);
      assertTrialBalanceZero(store);
      return `2 receipts issued, +6000 credit auto-applied on Month 2, 1200=${acc1200} & 2100=0 verified`;
    }
  );

  await runTest(
    'PF-06',
    'Immutable Payment Reversal with LIFO Advance-Credit Cascade & Non-Reused Counter',
    async () => {
      const store = createBaseStore(2);
      await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'rev_m1',
        title: 'M1',
        billingPeriod: '2026-01',
        dueDate: '2026-01-10',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 20000,
      });
      store.seed<PaymentSubmissionDoc>('paymentSubmissions', 'sub_rev_1', {
        submissionId: 'sub_rev_1',
        submittedByUid: 'uid_owner1',
        unitAllocations: [{ unitId: 'u_002', claimedMinor: 16000 }],
        totalClaimedMinor: 16000,
        targetAccountId: 'bank',
        transferReference: 'REV-TX-1',
        transferDate: '2026-01-12',
        status: 'submitted',
        createdAt: '2026-01-12T10:00:00.000Z',
      });
      const app = await executeApprovePaymentSubmission(store, {
        actorUid: 'uid_treas',
        submissionId: 'sub_rev_1',
        idempotencyKey: 'idem_sub_rev_1',
        postingDate: '2026-01-12',
      });
      assert(app.ok && app.data?.paymentIds.length === 1, 'Approval failed');
      const paymentId = app.data.paymentIds[0];

      // Month 2 consumes the 6000 advance credit
      await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'rev_m2',
        title: 'M2',
        billingPeriod: '2026-02',
        dueDate: '2026-02-10',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 20000,
      });

      const counterBefore = store.getDoc<ReceiptCounterDoc>('counters', 'receipts_2026')?.nextSeq;
      const rev = await executeReversePayment(store, {
        actorUid: 'uid_pres',
        paymentId,
        reason: 'Bank transfer bounced by clearing house',
        postingDate: '2026-02-15',
        idempotencyKey: 'idem_rev_p1',
      });
      assert(rev.ok && rev.data?.reopenedMinor === 16000, `Expected 16000 reopened, got ${rev.data?.reopenedMinor}`);
      const counterAfter = store.getDoc<ReceiptCounterDoc>('counters', 'receipts_2026')?.nextSeq;
      assert(counterAfter === counterBefore, 'Receipt counter must never decrement on reversal');

      const acc1200 = store.getDoc<FinancialAccountDoc>('financialAccounts', '1200')?.balanceMinor;
      const sumRem = store.listDocs<UnitChargeDoc>('unitCharges').reduce((s, c) => s + c.remainingMinor, 0);
      assert(acc1200 === 40000 && sumRem === 40000, `Post-cascade 1200 parity mismatch: acc=${acc1200}, sum=${sumRem}`);
      assertTrialBalanceZero(store);
      return `Reversed ${rev.data.reversalRef}, cascaded 6000 LIFO advance credit, 1200=40000, counter kept at ${counterAfter}`;
    }
  );

  // PF-07: Cash Reversal Overdraft Block
  await runTest(
    'PF-07',
    'Cash Reversal Overdraft Hard Block (REVERSAL_OVERDRAFT_BLOCKED)',
    async () => {
      const store = createBaseStore(1);
      store.seed<FinancialAccountDoc>('financialAccounts', '1010', {
        accountId: '1010',
        code: '1010',
        category: 'cash',
        balanceMinor: 0,
        isActive: true,
      });
      await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'cash_rev_asmt',
        title: 'Cash Test',
        billingPeriod: '2026-01',
        dueDate: '2026-01-05',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 10000,
      });
      store.seed<PaymentSubmissionDoc>('paymentSubmissions', 'sub_cash_1', {
        submissionId: 'sub_cash_1',
        submittedByUid: 'uid_owner1',
        unitAllocations: [{ unitId: 'u_001', claimedMinor: 10000 }],
        totalClaimedMinor: 10000,
        targetAccountId: 'cash',
        transferReference: 'CASH-01',
        transferDate: '2026-01-06',
        status: 'submitted',
        createdAt: '2026-01-06T09:00:00.000Z',
      });
      const app = await executeApprovePaymentSubmission(store, {
        actorUid: 'uid_treas',
        submissionId: 'sub_cash_1',
        idempotencyKey: 'idem_cash_1',
        postingDate: '2026-01-06',
      });
      assert(app.ok && app.data, 'Cash payment approval failed');

      // Spend 8000 from cash (leaving 2000)
      const exp = await executePostExpense(store, {
        actorUid: 'uid_treas',
        category: 'Cleaning',
        description: 'Supplies',
        amountMinor: 8000,
        paymentAccountId: 'cash',
        incurredDate: '2026-01-07',
        idempotencyKey: 'idem_cash_exp',
      });
      assert(exp.ok && exp.data?.status === 'posted_paid', 'Cash expense failed');

      // Reversing 10000 cash receipt when balance is 2000 must block
      const rev = await executeReversePayment(store, {
        actorUid: 'uid_pres',
        paymentId: app.data.paymentIds[0],
        reason: 'Attempt invalid negative cash reversal',
        postingDate: '2026-01-08',
        idempotencyKey: 'idem_rev_cash_block',
      });
      assert(!rev.ok && rev.code === 'REVERSAL_OVERDRAFT_BLOCKED', `Expected REVERSAL_OVERDRAFT_BLOCKED, got ${rev.code}`);
      assert(store.getDoc<FinancialAccountDoc>('financialAccounts', '1010')?.balanceMinor === 2000, 'Cash mutated');
      return `Blocked negative cash reversal with code=${rev.code}, cash preserved at 2000`;
    }
  );

  // PF-08: Dual-Control Expense Queueing & Self-Approval Enforcement
  await runTest(
    'PF-08',
    'Dual-Control Expense Queue, Self-Approval Block & Independent Approval',
    async () => {
      const store = createBaseStore(2);
      // 80000 > threshold 50000 => queues as pending_approval
      const queued = await executePostExpense(store, {
        actorUid: 'uid_treas',
        category: 'Elevator',
        description: 'Motor overhaul',
        amountMinor: 80000,
        paymentAccountId: 'bank',
        incurredDate: '2026-02-01',
        idempotencyKey: 'idem_exp_big',
      });
      assert(queued.ok && queued.data?.status === 'pending_approval', 'Expected pending_approval');
      assert(store.getDoc<FinancialAccountDoc>('financialAccounts', '1020')?.balanceMinor === 200000, 'Bank moved early');

      const expenseId = queued.data.expenseId;

      // Self-approval attempt by creator (treasurer) -> DUAL_CONTROL_VIOLATION
      const selfApprove = await executeApprovePendingExpense(store, {
        actorUid: 'uid_treas',
        expenseId,
        idempotencyKey: 'idem_self_app',
      });
      assert(!selfApprove.ok && selfApprove.code === 'DUAL_CONTROL_VIOLATION', `Expected DUAL_CONTROL_VIOLATION, got ${selfApprove.code}`);

      // Unauthorized manager approval -> APPROVER_ROLE_DENIED
      const mgrApprove = await executeApprovePendingExpense(store, {
        actorUid: 'uid_mgr',
        expenseId,
        idempotencyKey: 'idem_mgr_app',
      });
      assert(!mgrApprove.ok && mgrApprove.code === 'APPROVER_ROLE_DENIED', `Expected APPROVER_ROLE_DENIED, got ${mgrApprove.code}`);

      // Independent president approval -> posted_paid
      const presApprove = await executeApprovePendingExpense(store, {
        actorUid: 'uid_pres',
        expenseId,
        idempotencyKey: 'idem_pres_app',
      });
      assert(presApprove.ok && presApprove.data?.status === 'posted_paid', 'President approval failed');
      assert(store.getDoc<FinancialAccountDoc>('financialAccounts', '1020')?.balanceMinor === 120000, 'Bank balance wrong');
      assertTrialBalanceZero(store);
      return `Queued >50000, blocked self-approval & manager, president approved -> bank=120000`;
    }
  );

  // PF-09: Expense Overdraft Policies (Cash/Reserve Hard Block + Audited Bank Overdraft)
  await runTest(
    'PF-09',
    'Expense Overdraft Guards (Cash/Reserve Hard Block & Audited Bank Policy)',
    async () => {
      const store = createBaseStore(1);
      // Lower dual control threshold? Disable so immediate posting guards run directly
      const meta = store.getDoc<TenantMetadataDoc>('system', 'metadata')!;
      store.seed<TenantMetadataDoc>('system', 'metadata', {
        ...meta,
        expenseApprovalPolicy: { enabled: false, dualControlThresholdMinor: 0 },
      });

      const cashOver = await executePostExpense(store, {
        actorUid: 'uid_treas',
        category: 'Ops',
        description: 'Too large cash',
        amountMinor: 150000,
        paymentAccountId: 'cash',
        incurredDate: '2026-02-02',
        idempotencyKey: 'idem_ov_cash',
      });
      assert(!cashOver.ok && cashOver.code === 'CASH_OVERDRAFT_BLOCKED', 'Cash overdraft not blocked');

      const resOver = await executePostExpense(store, {
        actorUid: 'uid_treas',
        category: 'Capex',
        description: 'Too large reserve',
        amountMinor: 90000,
        paymentAccountId: 'reserve',
        incurredDate: '2026-02-02',
        idempotencyKey: 'idem_ov_res',
      });
      assert(!resOver.ok && resOver.code === 'RESERVE_OVERDRAFT_BLOCKED', 'Reserve overdraft not blocked');

      const bankBlock = await executePostExpense(store, {
        actorUid: 'uid_treas',
        category: 'Capex',
        description: 'Over bank policy block',
        amountMinor: 250000,
        paymentAccountId: 'bank',
        incurredDate: '2026-02-02',
        idempotencyKey: 'idem_ov_bank_blk',
      });
      assert(!bankBlock.ok && bankBlock.code === 'BANK_OVERDRAFT_BLOCKED', 'Bank block policy failed');

      // Switch policy to warn_with_authorization
      store.seed<TenantMetadataDoc>('system', 'metadata', {
        ...meta,
        bankOverdraftPolicy: 'warn_with_authorization',
        expenseApprovalPolicy: { enabled: false, dualControlThresholdMinor: 0 },
      });

      const bankNeedAuth = await executePostExpense(store, {
        actorUid: 'uid_treas',
        category: 'Capex',
        description: 'Missing overdraft auth',
        amountMinor: 250000,
        paymentAccountId: 'bank',
        incurredDate: '2026-02-02',
        idempotencyKey: 'idem_ov_bank_noauth',
      });
      assert(!bankNeedAuth.ok && bankNeedAuth.code === 'BANK_OVERDRAFT_REQUIRES_AUTH', 'Expected BANK_OVERDRAFT_REQUIRES_AUTH');

      const bankAuthOk = await executePostExpense(store, {
        actorUid: 'uid_pres',
        category: 'Capex',
        description: 'Emergency generator',
        amountMinor: 250000,
        paymentAccountId: 'bank',
        incurredDate: '2026-02-02',
        idempotencyKey: 'idem_ov_bank_ok',
        authorizeBankOverdraft: true,
        overdraftReason: 'Board resolution #14 credit line draw',
      });
      assert(bankAuthOk.ok && store.getDoc<FinancialAccountDoc>('financialAccounts', '1020')?.balanceMinor === -50000, 'Audited bank overdraft failed');
      assertTrialBalanceZero(store);
      return `Cash/Reserve hard-blocked; Bank block/require-auth/audited-overdraft (-50000) all verified`;
    }
  );

  // PF-10: Fiscal Period Closing Gate & Post-Close Mutation Lock
  await runTest(
    'PF-10',
    'Fiscal Period Close Gate (Pending Expense Block + Post-Close Lock)',
    async () => {
      const store = createBaseStore(2);
      const q = await executePostExpense(store, {
        actorUid: 'uid_mgr',
        category: 'Security',
        description: 'Pending gate repair',
        amountMinor: 10000,
        paymentAccountId: 'cash',
        incurredDate: '2026-03-10',
        idempotencyKey: 'idem_p10_q',
      });
      assert(q.ok && q.data?.status === 'pending_approval', 'Manager expense must queue');

      const closeBlocked = await executeCloseFiscalPeriod(store, {
        actorUid: 'uid_pres',
        periodId: '2026-03',
      });
      assert(!closeBlocked.ok && closeBlocked.code === 'PENDING_ITEMS_IN_PERIOD', 'Must block close with pending expense');

      // Approve pending expense, then close period
      const app = await executeApprovePendingExpense(store, {
        actorUid: 'uid_treas',
        expenseId: q.data.expenseId,
        idempotencyKey: 'idem_p10_app',
      });
      assert(app.ok, 'Approve failed');

      const closed = await executeCloseFiscalPeriod(store, {
        actorUid: 'uid_pres',
        periodId: '2026-03',
      });
      assert(closed.ok && closed.data?.trialBalanceHash.length === 64, 'Close failed');

      // Attempt new expense into closed 2026-03 period -> FISCAL_PERIOD_CLOSED
      const lateExp = await executePostExpense(store, {
        actorUid: 'uid_treas',
        category: 'Cleaning',
        description: 'Backdated expense',
        amountMinor: 5000,
        paymentAccountId: 'cash',
        incurredDate: '2026-03-20',
        idempotencyKey: 'idem_p10_late',
      });
      assert(!lateExp.ok && lateExp.code === 'FISCAL_PERIOD_CLOSED', `Expected FISCAL_PERIOD_CLOSED, got ${lateExp.code}`);
      return `Blocked close on pending item, closed 2026-03 (sha256=${closed.data.trialBalanceHash.slice(0, 12)}...), blocked late posting`;
    }
  );

  // PF-11: Server-Side Budget CRUD & RBAC
  await runTest(
    'PF-11',
    'Server-Side Budget Line Upsert & Role Enforcement',
    async () => {
      const store = createBaseStore(1);
      const denied = await executeUpsertBudgetLine(store, {
        actorUid: 'uid_owner1',
        fiscalYear: '2026',
        category: 'Elevator',
        plannedMinor: 1200000,
      });
      assert(!denied.ok && denied.code === 'ROLE_DENIED', 'Owner must not edit budget');

      const ok = await executeUpsertBudgetLine(store, {
        actorUid: 'uid_treas',
        fiscalYear: '2026',
        category: 'Elevator',
        plannedMinor: 1200000,
      });
      assert(ok.ok && ok.data && ok.data.budgetId.startsWith('bud_2026_'), 'Treasurer budget upsert failed');
      return `Denied owner (ROLE_DENIED), accepted treasurer upsert (${ok.data.budgetId})`;
    }
  );

  // PF-12: Salted SHA-256 Invite Redemption (Owner vs Tenant Scoping, Exhaustion & Expiry)
  await runTest(
    'PF-12',
    'Salted SHA-256 Invite Redemption, Tenant Liability Isolation & Expiry/Limit',
    async () => {
      const store = createBaseStore(2);
      const meta = store.getDoc<TenantMetadataDoc>('system', 'metadata')!;

      const tenantCode = 'MK-TENANT-2026';
      const tenantHash = hashInviteCode(tenantCode, meta.invitePepper);
      store.seed<InviteDoc>('inviteLookup', tenantHash, {
        inviteId: 'inv_t1',
        codeHash: tenantHash,
        intendedRole: 'tenant',
        unitIds: ['u_001'],
        maxUses: 1,
        usedCount: 0,
        expiresAt: '2026-12-31T23:59:59.000Z',
        status: 'active',
        requiresAdminApproval: false,
        createdByUid: 'uid_pres',
        createdAt: '2026-01-01T00:00:00.000Z',
      });

      const redeemed = await executeRedeemMemberInvite(store, {
        globalUid: 'uid_new_tenant',
        fullName: 'New Tenant',
        inviteCode: '  mk-tenant-2026 ',
        currentIsoTime: '2026-02-01T12:00:00.000Z',
      });
      assert(redeemed.ok && redeemed.data?.role === 'tenant' && redeemed.data?.status === 'active', 'Tenant invite redeem failed');

      const adminInviteMeta = store.getDoc<Record<string, unknown>>('invites', 'inv_t1');
      assert(adminInviteMeta !== null && !('codeHash' in adminInviteMeta), 'invites/{id} metadata must NEVER leak codeHash');

      const access = store.getDoc<UnitAccessDoc>('unitAccess', 'u_001_uid_new_tenant');
      assert(
        access !== null &&
          access.visibleLiabilityClasses.length === 1 &&
          access.visibleLiabilityClasses[0] === 'occupant_payable',
        'Tenant must ONLY see occupant_payable charges'
      );
      const member = store.getDoc<TenantMemberDoc>('members', 'uid_new_tenant');
      assert(member?.permissions.canViewReserveFund === false, 'Tenant must NOT view reserve fund');

      // Second use fails with INVITE_INACTIVE (status flipped to exhausted)
      const second = await executeRedeemMemberInvite(store, {
        globalUid: 'uid_other',
        fullName: 'Other User',
        inviteCode: tenantCode,
        currentIsoTime: '2026-02-02T12:00:00.000Z',
      });
      assert(!second.ok && second.code === 'INVITE_INACTIVE', `Expected INVITE_INACTIVE, got ${second.code}`);

      // Expired invite
      const expHash = hashInviteCode('MK-EXPIRED', meta.invitePepper);
      store.seed<InviteDoc>('inviteLookup', expHash, {
        inviteId: 'inv_exp',
        codeHash: expHash,
        intendedRole: 'owner',
        unitIds: ['u_002'],
        maxUses: 5,
        usedCount: 0,
        expiresAt: '2026-01-01T00:00:00.000Z',
        status: 'active',
        requiresAdminApproval: false,
        createdByUid: 'uid_pres',
        createdAt: '2025-12-01T00:00:00.000Z',
      });
      const expired = await executeRedeemMemberInvite(store, {
        globalUid: 'uid_late',
        fullName: 'Late Owner',
        inviteCode: 'MK-EXPIRED',
        currentIsoTime: '2026-02-01T00:00:00.000Z',
      });
      assert(!expired.ok && expired.code === 'INVITE_EXPIRED', `Expected INVITE_EXPIRED, got ${expired.code}`);

      return `Tenant scoped to occupant_payable only; exhausted & expired invites strictly blocked`;
    }
  );

  // PF-13: 4-Layer Immediate Revocation (Layer 1 Atomic Flip + Token Revoke Hook + Immediate Block)
  await runTest(
    'PF-13',
    '4-Layer Immediate Member Revocation & Post-Revocation Denial',
    async () => {
      const store = createBaseStore(2);
      store.seed<UnitAccessDoc>('unitAccess', 'u_001_uid_treas', {
        unitId: 'u_001',
        memberUid: 'uid_treas',
        accessType: 'owner',
        shareBps: 10000,
        isActive: true,
        visibleLiabilityClasses: ['occupant_payable', 'owner_only'],
      });

      const selfRev = await executeRevokeMemberAccess(store, {
        actorUid: 'uid_pres',
        targetUid: 'uid_pres',
        reason: 'Invalid self revoke',
      });
      assert(!selfRev.ok && selfRev.code === 'CANNOT_SELF_REVOKE', 'President self-revoke must block');

      let revokedTokenUid = '';
      const rev = await executeRevokeMemberAccess(store, {
        actorUid: 'uid_pres',
        targetUid: 'uid_treas',
        reason: 'Term ended by general assembly',
        onAfterCommitRevokeTokens: async (uid) => {
          revokedTokenUid = uid;
        },
      });
      assert(rev.ok && rev.data?.revokedUnitAccessCount === 1, 'Revoke failed');
      assert(revokedTokenUid === 'uid_treas', 'Token revocation hook not triggered');

      const treasDoc = store.getDoc<TenantMemberDoc>('members', 'uid_treas');
      assert(treasDoc?.status === 'revoked' && treasDoc.sessionEpoch === 2, 'Status/epoch flip failed');
      assert(store.getDoc<UnitAccessDoc>('unitAccess', 'u_001_uid_treas')?.isActive === false, 'unitAccess not deactivated');

      // Revoked treasurer immediately blocked on financial mutation
      const blocked = await executePostExpense(store, {
        actorUid: 'uid_treas',
        category: 'Ops',
        description: 'Unauthorized post-revoke spend',
        amountMinor: 1000,
        paymentAccountId: 'cash',
        incurredDate: '2026-02-15',
        idempotencyKey: 'idem_post_rev',
      });
      assert(!blocked.ok && blocked.code === 'MEMBER_NOT_ACTIVE', `Expected MEMBER_NOT_ACTIVE, got ${blocked.code}`);
      return `Flipped status=revoked, sessionEpoch=2, deactivated unitAccess, revoked tokens, blocked mutation`;
    }
  );

  // PF-14 & PF-15: 9-Point Clean-Room Restore Verifier (Clean Pass + Tamper/IAM-Leakage Rejections)
  await runTest(
    'PF-14',
    'Clean-Room Restore 9-Point Verifier — Clean Restore Approval',
    async () => {
      const store = createBaseStore(2);
      await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'dr_asmt',
        title: 'DR Test',
        billingPeriod: '2026-01',
        dueDate: '2026-01-10',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 20000,
      });
      store.seed<PaymentSubmissionDoc>('paymentSubmissions', 'sub_dr_1', {
        submissionId: 'sub_dr_1',
        submittedByUid: 'uid_owner1',
        unitAllocations: [{ unitId: 'u_001', claimedMinor: 12000 }],
        totalClaimedMinor: 12000,
        targetAccountId: 'bank',
        transferReference: 'DR-01',
        transferDate: '2026-01-12',
        status: 'submitted',
        createdAt: '2026-01-12T08:00:00.000Z',
      });
      await executeApprovePaymentSubmission(store, {
        actorUid: 'uid_treas',
        submissionId: 'sub_dr_1',
        idempotencyKey: 'idem_dr_1',
        postingDate: '2026-01-12',
      });

      const cols: RestoredTargetSnapshot['collections'] = {
        ledgerEntries: store.listDocs<LedgerEntryDoc>('ledgerEntries'),
        payments: store.listDocs<PaymentTransactionDoc>('payments'),
        unitCharges: store.listDocs<UnitChargeDoc>('unitCharges'),
        expenses: store.listDocs<ExpenseDoc>('expenses'),
        unitCredits: store.listDocs<UnitCreditDoc>('unitCredits'),
        financialAccounts: store.listDocs<FinancialAccountDoc>('financialAccounts'),
        counters: store.listDocs<ReceiptCounterDoc>('counters'),
        members: store.listDocs<TenantMemberDoc>('members'),
      };

      const manifest: BackupSourceManifest = {
        sourceProjectId: 'mk-tenant-old-prod',
        collectionCounts: {
          ledgerEntries: cols.ledgerEntries.length,
          payments: cols.payments.length,
          unitCharges: cols.unitCharges.length,
          expenses: cols.expenses.length,
          unitCredits: cols.unitCredits.length,
          financialAccounts: cols.financialAccounts.length,
          counters: cols.counters.length,
          members: cols.members.length,
        },
        canonicalLedgerSha256: computeCanonicalLedgerHash({
          ledgerEntries: cols.ledgerEntries,
          payments: cols.payments,
          unitCharges: cols.unitCharges,
          expenses: cols.expenses,
        }),
        storageArtifacts: [
          { path: 'payment-proofs/sub_dr_1/receipt.pdf', sizeBytes: 42000, checksum: 'sha256:abc123' },
        ],
        sourcePrincipals: ['serviceAccount:mk-tenant-fn-sa@mk-tenant-old-prod.iam.gserviceaccount.com'],
      };

      const target: RestoredTargetSnapshot = {
        targetProjectId: 'mk-tenant-clean-restored',
        collections: cols,
        storageArtifacts: [
          { path: 'payment-proofs/sub_dr_1/receipt.pdf', sizeBytes: 42000, checksum: 'sha256:abc123' },
        ],
        targetIamPrincipals: [
          'user:owner-a@example.com',
          'serviceAccount:mk-tenant-fn-sa@mk-tenant-clean-restored.iam.gserviceaccount.com',
        ],
        smokeChecks: {
          activeMemberAllowed: true,
          revokedMemberDeniedFirestore: true,
          revokedMemberDeniedStorage: true,
        },
      };

      const report = verifyCleanRoomRestore(manifest, target);
      assert(report.cutoverApproved && report.passedCount === 9, `Expected 9/9 PASS, got ${report.passedCount}/9: ${JSON.stringify(report.checks)}`);
      return `9/9 checks passed, cutoverApproved=true`;
    }
  );

  await runTest(
    'PF-15',
    'Clean-Room Restore Verifier — Rejects IAM Leakage, Counter Drift & Ledger Tamper',
    async () => {
      const store = createBaseStore(1);
      await executeApplyAssessmentRun(store, {
        actorUid: 'uid_treas',
        assessmentRunId: 'dr_bad',
        title: 'DR Bad',
        billingPeriod: '2026-01',
        dueDate: '2026-01-10',
        liabilityClass: 'occupant_payable',
        allocationMethod: 'equal',
        totalTargetMinor: 10000,
      });
      store.seed<PaymentSubmissionDoc>('paymentSubmissions', 'sub_dr_b', {
        submissionId: 'sub_dr_b',
        submittedByUid: 'uid_owner1',
        unitAllocations: [{ unitId: 'u_001', claimedMinor: 10000 }],
        totalClaimedMinor: 10000,
        targetAccountId: 'bank',
        transferReference: 'DR-B',
        transferDate: '2026-01-12',
        status: 'submitted',
        createdAt: '2026-01-12T08:00:00.000Z',
      });
      await executeApprovePaymentSubmission(store, {
        actorUid: 'uid_treas',
        submissionId: 'sub_dr_b',
        idempotencyKey: 'idem_dr_b',
        postingDate: '2026-01-12',
      });

      const baseCols: RestoredTargetSnapshot['collections'] = {
        ledgerEntries: store.listDocs<LedgerEntryDoc>('ledgerEntries'),
        payments: store.listDocs<PaymentTransactionDoc>('payments'),
        unitCharges: store.listDocs<UnitChargeDoc>('unitCharges'),
        expenses: store.listDocs<ExpenseDoc>('expenses'),
        unitCredits: store.listDocs<UnitCreditDoc>('unitCredits'),
        financialAccounts: store.listDocs<FinancialAccountDoc>('financialAccounts'),
        counters: store.listDocs<ReceiptCounterDoc>('counters'),
        members: store.listDocs<TenantMemberDoc>('members'),
      };

      const manifest: BackupSourceManifest = {
        sourceProjectId: 'mk-src-proj',
        collectionCounts: {
          ledgerEntries: baseCols.ledgerEntries.length,
          payments: baseCols.payments.length,
          unitCharges: baseCols.unitCharges.length,
          expenses: baseCols.expenses.length,
          unitCredits: baseCols.unitCredits.length,
          financialAccounts: baseCols.financialAccounts.length,
          counters: baseCols.counters.length,
          members: baseCols.members.length,
        },
        canonicalLedgerSha256: computeCanonicalLedgerHash({
          ledgerEntries: baseCols.ledgerEntries,
          payments: baseCols.payments,
          unitCharges: baseCols.unitCharges,
          expenses: baseCols.expenses,
        }),
        storageArtifacts: [],
        sourcePrincipals: ['serviceAccount:mk-tenant-fn-sa@mk-src-proj.iam.gserviceaccount.com'],
      };

      // Case A: Source IAM SA leaked into target
      const leakReport = verifyCleanRoomRestore(manifest, {
        targetProjectId: 'mk-dst-proj',
        collections: structuredClone(baseCols),
        storageArtifacts: [],
        targetIamPrincipals: ['serviceAccount:mk-tenant-fn-sa@mk-src-proj.iam.gserviceaccount.com'],
        smokeChecks: { activeMemberAllowed: true, revokedMemberDeniedFirestore: true, revokedMemberDeniedStorage: true },
      });
      assert(!leakReport.cutoverApproved && !leakReport.checks[7].passed, 'Check 8 must block source IAM leakage');

      // Case B: Receipt counter nextSeq <= maxSeq
      const badCounterCols = structuredClone(baseCols);
      badCounterCols.counters[0].nextSeq = 1; // payment has receiptSeq = 1
      const counterReport = verifyCleanRoomRestore(manifest, {
        targetProjectId: 'mk-dst-proj',
        collections: badCounterCols,
        storageArtifacts: [],
        targetIamPrincipals: ['serviceAccount:mk-tenant-fn-sa@mk-dst-proj.iam.gserviceaccount.com'],
        smokeChecks: { activeMemberAllowed: true, revokedMemberDeniedFirestore: true, revokedMemberDeniedStorage: true },
      });
      assert(!counterReport.cutoverApproved && !counterReport.checks[6].passed, 'Check 7 must block stale counter');

      // Case C: Tampered ledger entry breaks SHA-256 + Trial Balance
      const tamperedCols = structuredClone(baseCols);
      tamperedCols.ledgerEntries[0].lines[0].debitMinor += 500;
      const tamperReport = verifyCleanRoomRestore(manifest, {
        targetProjectId: 'mk-dst-proj',
        collections: tamperedCols,
        storageArtifacts: [],
        targetIamPrincipals: ['serviceAccount:mk-tenant-fn-sa@mk-dst-proj.iam.gserviceaccount.com'],
        smokeChecks: { activeMemberAllowed: true, revokedMemberDeniedFirestore: true, revokedMemberDeniedStorage: true },
      });
      assert(!tamperReport.cutoverApproved && !tamperReport.checks[1].passed && !tamperReport.checks[3].passed, 'Checks 2 & 4 must block tamper');

      return `Blocked IAM leakage (Check 8), stale counter (Check 7), and ledger tamper (Checks 2 & 4)`;
    }
  );

  // PF-16: RAM-Only TenantSessionManager & Layer 3 Immediate Revocation
  await runTest(
    'PF-16',
    'RAM-Only TenantSessionManager Isolation & Layer 3 Revocation Disposal',
    async () => {
      assert(resolveRuntimeMode() === 'demo', 'Default runtime mode must stay demo');
      const mgr = new TenantSessionManager();
      let b1UnsubCount = 0;
      let b2UnsubCount = 0;
      let revokedEvent = '';

      mgr.setRevocationHandler((bldId, reason) => {
        revokedEvent = `${bldId}:${reason}`;
      });

      const s1 = mgr.openSession({ buildingId: 'bld_1', tenantProjectId: 'proj_1', uid: 'uid_a' });
      assert(s1.cacheMode === 'memory_local_cache_only', 'Must enforce memory_local_cache_only');
      mgr.registerListener('bld_1', () => {
        b1UnsubCount += 1;
      });
      mgr.registerListener('bld_1', () => {
        b1UnsubCount += 1;
      });

      // Switch to building 2 -> must dispose building 1 listeners immediately
      const s2 = mgr.openSession({ buildingId: 'bld_2', tenantProjectId: 'proj_2', uid: 'uid_a' });
      assert(s1.disposed === true && b1UnsubCount === 2, 'Building switch did not dispose B1 listeners');
      assert(mgr.getActiveSession()?.buildingId === 'bld_2', 'Active session should be bld_2');

      mgr.registerListener('bld_2', () => {
        b2UnsubCount += 1;
      });

      // Layer 3 revocation on building 2
      mgr.handleMembershipRevoked('bld_2', 'MEMBER_STATUS_REVOKED');
      assert(s2.disposed === true && b2UnsubCount === 1, 'Revocation did not dispose B2 listener');
      assert(mgr.getActiveSession() === null, 'Active session must clear on revocation');
      assert(revokedEvent === 'bld_2:MEMBER_STATUS_REVOKED', 'Revocation callback not fired');
      return `Enforced demo default, RAM-only cache, B1->B2 listener teardown, and Layer 3 revocation`;
    }
  );

  // PF-17: Static Security Rules & Hosting Headers Audit
  await runTest(
    'PF-17',
    'Static Security Rules Audit (Blaze, Spark, Storage & Hosting Headers)',
    async () => {
      const root = process.cwd();
      const blaze = fs.readFileSync(path.join(root, 'firebase/firestore.blaze.rules'), 'utf8');
      const spark = fs.readFileSync(path.join(root, 'firebase/firestore.spark.rules'), 'utf8');
      const storage = fs.readFileSync(path.join(root, 'firebase/storage.rules'), 'utf8');
      const fbJson = JSON.parse(fs.readFileSync(path.join(root, 'firebase/firebase.json'), 'utf8')) as {
        hosting?: { headers?: Array<{ headers: Array<{ key: string; value: string }> }> };
      };

      // Blaze rules checks
      assert(
        blaze.includes('function isActiveMember()') &&
          blaze.includes('/databases/$(database)/documents/members/$(request.auth.uid)') &&
          blaze.includes("memberDoc().data.status == 'active'"),
        'Blaze missing activeMember status check'
      );
      for (const col of [
        'assessments',
        'unitCharges',
        'payments',
        'paymentAllocations',
        'unitCredits',
        'expenses',
        'budgets',
        'fiscalPeriods',
        'ledgerEntries',
        'financialAccounts',
        'counters',
        'idempotencyKeys',
        'auditLogs',
      ]) {
        assert(blaze.includes(`match /${col}/`), `Blaze missing match /${col}/`);
      }
      assert(blaze.includes('unitAllocations.size() <= 3'), 'Blaze missing <=3 unit cap for 10-call rules budget');
      assert(blaze.includes('allow read, write: if false;'), 'Blaze missing deny-by-default fallback');

      // Spark sandbox checks
      assert(spark.includes('paymentSubmissions') && spark.includes('allow read, write: if false;'), 'Spark must lock financial writes');

      // Storage checks
      assert(
        storage.includes("'image/jpeg'") &&
          storage.includes("'image/png'") &&
          storage.includes("'image/webp'") &&
          storage.includes("'application/pdf'"),
        'Storage MIME allowlist missing'
      );
      assert(!storage.includes('image/svg+xml') && !storage.includes('text/html'), 'Storage must exclude SVG/HTML');
      assert(storage.includes('5 * 1024 * 1024'), 'Storage missing 5 MiB payment proof limit');
      assert(storage.includes('allow update, delete: if false;'), 'Storage must block client update/delete');
      assert(storage.includes('firestore.get(/databases/(default)/documents/members/$(request.auth.uid))'), 'Storage missing cross-service active member check');

      // Hosting security headers
      const headerKeys = new Set(
        (fbJson.hosting?.headers ?? []).flatMap((h) => h.headers.map((x) => x.key))
      );
      for (const reqHeader of [
        'Strict-Transport-Security',
        'X-Content-Type-Options',
        'X-Frame-Options',
        'Content-Security-Policy',
      ]) {
        assert(headerKeys.has(reqHeader), `firebase.json missing header ${reqHeader}`);
      }
      return `Verified Blaze/Spark/Storage rules, MIME allowlist, <=3 unit cap, and HSTS/CSP/nosniff headers`;
    }
  );

  // PF-18: PWA Compliance, Sovereign Ops Scripts & Functions Security Static Audit
  await runTest(
    'PF-18',
    'PWA Assets/Workbox NetworkOnly, Ops Scripts & Cloud Functions Static Security Audit',
    async () => {
      const root = process.cwd();
      const pngFiles = [
        'public/apple-touch-icon.png',
        'public/pwa-192x192.png',
        'public/pwa-512x512.png',
        'public/pwa-maskable-512x512.png',
      ];
      for (const f of pngFiles) {
        const buf = fs.readFileSync(path.join(root, f));
        assert(buf.length > 200, `${f} too small`);
        assert(buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47, `${f} invalid PNG header`);
      }
      assert(fs.existsSync(path.join(root, 'public/icon.svg')), 'Missing public/icon.svg');

      const viteCfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
      assert(viteCfg.includes('VitePWA'), 'vite.config.ts missing VitePWA');
      assert(viteCfg.includes("handler: 'NetworkOnly'"), 'vite.config.ts missing Workbox NetworkOnly');
      assert(
        viteCfg.includes('(firestore|identitytoolkit|securetoken|firebasestorage)\\.googleapis\\.com') &&
          viteCfg.includes('cloudfunctions\\.net') &&
          viteCfg.includes('run\\.app'),
        'vite.config.ts missing Firebase/Cloud Functions NetworkOnly endpoints'
      );

      const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
      assert(indexHtml.includes('apple-touch-icon') && indexHtml.includes('theme-color'), 'index.html missing PWA meta/icon');

      const fnIndex = fs.readFileSync(path.join(root, 'firebase/functions/src/index.ts'), 'utf8');
      assert(fnIndex.includes('enforceAppCheck: true'), 'Functions missing enforceAppCheck: true');
      assert(fnIndex.includes('verifyIdToken(match[1], true)'), 'Functions missing checkRevoked=true token check');
      assert(
        fnIndex.includes('cors: ALLOWED_ORIGINS') && !fnIndex.includes('cors: true') && !fnIndex.includes("cors: '*'"),
        'Functions must enforce strict CORS allowlist'
      );

      for (const script of [
        'ops/mk-tenant-bootstrap.sh',
        'ops/mk-tenant-upgrade.sh',
        'ops/mk-tenant-teardown.sh',
      ]) {
        const content = fs.readFileSync(path.join(root, script), 'utf8');
        assert(content.startsWith('#!/usr/bin/env bash') && content.includes('set -euo pipefail'), `${script} missing strict bash header`);
        assert(!content.includes('allUsers'), `${script} must never grant allUsers`);
      }

      // Sanity check Hamilton helper directly for custom_override sum mismatch rejection
      const badCustom = computeHamiltonAllocationMinor(
        [
          {
            unitId: 'u1',
            unitCode: 'A1',
            areaMilliSqm: 100000,
            ownershipShareBps: 10000,
            occupancyStatus: 'occupied_by_owner',
            isActive: true,
            unpaidChargesMinor: 0,
            advanceCreditMinor: 0,
          },
        ],
        'custom_override',
        1000,
        0,
        { u1: 999 }
      );
      assert(!badCustom.ok && badCustom.code === 'CUSTOM_SUM_MISMATCH', 'Custom sum mismatch must reject');

      return `Verified 4 valid PNG icons, Workbox NetworkOnly, AppCheck+checkRevoked, strict bash ops scripts`;
    }
  );

  // PF-19: E1-DEF-014 (REV-ATK-06) Revoked Member Re-Entry via Invite Replay MUST Block
  await runTest(
    'PF-19',
    'E1-DEF-014 (REV-ATK-06): Revoked Member Cannot Self-Reinstate via Invite Code',
    async () => {
      const store = createBaseStore(2);
      const created = await executeCreateMemberInvite(store, {
        actorUid: 'uid_pres',
        intendedRole: 'owner',
        unitIds: ['u_001'],
        maxUses: 5,
        ttlHours: 72,
        currentIsoTime: '2026-03-01T10:00:00.000Z',
      });
      assert(created.ok && created.data?.plainCode.length === 10, 'Create invite failed');

      // Revoke uid_treas
      const rev = await executeRevokeMemberAccess(store, {
        actorUid: 'uid_pres',
        targetUid: 'uid_treas',
        reason: 'Removed from association',
      });
      assert(rev.ok, 'Revocation failed');

      // Revoked member attempts to redeem an active valid invite code -> MUST fail closed!
      const reentry = await executeRedeemMemberInvite(store, {
        globalUid: 'uid_treas',
        fullName: 'Revoked Treasurer Reentry Attempt',
        inviteCode: created.data.plainCode,
        currentIsoTime: '2026-03-01T12:00:00.000Z',
      });
      assert(
        !reentry.ok && reentry.code === 'MEMBER_REVOKED_REENTRY_BLOCKED',
        `Expected MEMBER_REVOKED_REENTRY_BLOCKED, got ${reentry.code}`
      );
      const stillRevoked = store.getDoc<TenantMemberDoc>('members', 'uid_treas');
      assert(stillRevoked?.status === 'revoked', 'Revoked status was tampered');
      return `Blocked REV-ATK-06 self-reinstatement with MEMBER_REVOKED_REENTRY_BLOCKED`;
    }
  );

  // PF-20: Privileged Invite Guardrails & One-Time Owner Bootstrap Lock
  await runTest(
    'PF-20',
    'Privileged Invite 24h/1-Use Cap & Permanent One-Time Owner Bootstrap Lock',
    async () => {
      const store = createBaseStore(2);
      // Privileged treasurer invite forces maxUses=1 and <=24h even if caller requests 10 uses / 500h
      const privInv = await executeCreateMemberInvite(store, {
        actorUid: 'uid_pres',
        intendedRole: 'treasurer',
        unitIds: [],
        maxUses: 10,
        ttlHours: 500,
        currentIsoTime: '2026-04-01T00:00:00.000Z',
      });
      assert(privInv.ok && privInv.data, 'Privileged invite creation failed');
      const metaView = store.getDoc<Record<string, unknown>>('invites', privInv.data.inviteId);
      assert(metaView !== null && metaView.maxUses === 1 && !('codeHash' in metaView), 'Privileged invite must cap maxUses=1 and hide codeHash');
      assert(privInv.data.expiresAt === '2026-04-02T00:00:00.000Z', `Privileged TTL must cap at 24h, got ${privInv.data.expiresAt}`);

      // Fresh empty building bootstrap locks permanently after first owner
      const freshStore = new InMemoryTransactionalStore();
      freshStore.seed<TenantMetadataDoc>('system', 'metadata', {
        schemaVersion: 1,
        rulesVersion: 'blaze-v1',
        functionsVersion: '1.0.0',
        buildingId: 'bld_fresh',
        currencyCode: 'EGP',
        currencyDecimals: 2,
        receiptPrefix: 'MK',
        receiptSeqPad: 4,
        completedAssessmentCount: 0,
        bankOverdraftPolicy: 'block',
        autoApplyAdvanceCredit: true,
        expenseApprovalPolicy: { enabled: true, dualControlThresholdMinor: 500000 },
        maintenanceMode: false,
        invitePepper: 'fresh-pepper-xyz',
      });
      const firstInit = await executeInitializeOwnerMembership(freshStore, {
        globalUid: 'uid_founder',
        fullName: 'Founder President',
        email: 'founder@example.com',
      });
      assert(firstInit.ok && firstInit.data?.role === 'association_president', 'Initial owner bootstrap failed');
      const secondInit = await executeInitializeOwnerMembership(freshStore, {
        globalUid: 'uid_attacker',
        fullName: 'Attacker',
      });
      assert(!secondInit.ok && secondInit.code === 'OWNER_BOOTSTRAP_LOCKED', `Second bootstrap must fail with OWNER_BOOTSTRAP_LOCKED, got ${secondInit.code}`);
      return `Enforced 24h/1-use privileged invite cap and permanent ownerBootstrapLocked=true`;
    }
  );

  // PF-21 & PF-22: Central Hub 4-Factor Auto-Pairing Protocol & Abuse Defenses (E1-DEF-006)
  function createHubMemoryStore(): HubTransactionalStore & { getDoc: <T>(c: string, id: string) => T | null } {
    const inner = new InMemoryTransactionalStore();
    return {
      runTransaction: <R>(fn: (tx: HubTxContext) => Promise<R>) => inner.runTransaction(fn),
      getDoc: <T>(c: string, id: string) => inner.getDoc<T>(c, id),
    };
  }

  await runTest(
    'PF-21',
    'E1-DEF-006: Hub 4-Factor Auto-Pairing Lifecycle & Email Mismatch Confirmation',
    async () => {
      const hubStore = createHubMemoryStore();
      const hubPepper = 'hub-test-pepper-32-bytes-minimum-secret';
      const created = await executeCreateBuildingPairingSession(hubStore, {
        ownerUid: 'hub_uid_owner1',
        ownerEmail: 'owner@building.eg',
        buildingName: 'برج النيل السكني',
        city: 'القاهرة',
        district: 'المعادي',
        deploymentMode: 'sovereign-blaze',
        hubPepper,
        currentIsoTime: '2026-05-01T10:00:00.000Z',
      });
      assert(created.ok && created.data, 'Create pairing session failed');

      const validCfg = {
        projectId: 'mk-nile-tower-01',
        apiKey: 'AIzaSyD1234567890abcdefghijklmnopqrstuv',
        authDomain: 'mk-nile-tower-01.firebaseapp.com',
        storageBucket: 'mk-nile-tower-01.firebasestorage.app',
        appId: '1:123456789012:web:abcdef1234567890',
        region: 'europe-west3',
      };

      const paired = await executeCompleteTenantPairing(hubStore, {
        sessionId: created.data.sessionId,
        pairingToken: created.data.pairingToken,
        publicConfig: validCfg,
        hubPepper,
        hubProjectId: 'mk-platform-hub',
        googleAccountEmail: 'different-gmail@gmail.com',
        currentIsoTime: '2026-05-01T10:05:00.000Z',
        verifyAttestation: async ({ tenantProjectId, expectedChallenge }) => ({
          valid: true,
          attestedProjectId: tenantProjectId,
          attestedChallenge: expectedChallenge,
          attestedHubProjectId: 'mk-platform-hub',
        }),
      });
      assert(
        paired.ok && paired.data?.status === 'awaiting_owner_confirmation' && paired.data.emailMismatchRequiresConfirm,
        'Pairing completion or mismatch flag failed'
      );

      // Must reject confirmation without explicit mismatch ack
      const missingAck = await executeConfirmOwnerLiveAccess(hubStore, {
        actorUid: 'hub_uid_owner1',
        sessionId: created.data.sessionId,
        confirmedProjectId: 'mk-nile-tower-01',
        acknowledgeEmailMismatch: false,
      });
      assert(!missingAck.ok && missingAck.code === 'EMAIL_MISMATCH_ACK_REQUIRED', 'Must require mismatch ack');

      // Confirm with explicit ack
      const confirmed = await executeConfirmOwnerLiveAccess(hubStore, {
        actorUid: 'hub_uid_owner1',
        sessionId: created.data.sessionId,
        confirmedProjectId: 'mk-nile-tower-01',
        acknowledgeEmailMismatch: true,
        currentIsoTime: '2026-05-01T10:06:00.000Z',
      });
      assert(confirmed.ok && confirmed.data?.status === 'active', 'Owner confirmation failed');
      const bld = hubStore.getDoc<HubBuildingDirectoryDoc>('buildings', created.data.buildingId);
      assert(bld?.status === 'active' && bld.tenantProjectId === 'mk-nile-tower-01', 'Building not activated');
      return `4-factor pairing completed with email mismatch ack gate and active directory binding`;
    }
  );

  await runTest(
    'PF-22',
    'E1-DEF-006: Hub Auto-Pairing Abuse Defenses (TTL, 3-Attempt Lock, Config/SSRF & Duplicate Project)',
    async () => {
      const hubStore = createHubMemoryStore();
      const hubPepper = 'hub-test-pepper-32-bytes-minimum-secret';

      // Invalid publicConfig (unexpected field & SSRF authDomain mismatch)
      assert(!validateTenantPublicConfig({ projectId: 'mk-good-01', evil: 1 }).ok, 'Extra field must reject');
      assert(
        !validateTenantPublicConfig({
          projectId: 'mk-good-01',
          apiKey: 'AIzaSyD1234567890abcdefghijklmnopqrstuv',
          authDomain: 'evil.attacker.com',
          storageBucket: 'mk-good-01.firebasestorage.app',
          appId: '1:123456789012:web:abcdef1234567890',
          region: 'europe-west3',
        }).ok,
        'Mismatched authDomain must reject'
      );

      const s1 = await executeCreateBuildingPairingSession(hubStore, {
        ownerUid: 'u1',
        ownerEmail: 'u1@test.eg',
        buildingName: 'عمارة 1',
        city: 'القاهرة',
        district: 'نصر',
        deploymentMode: 'sovereign-blaze',
        hubPepper,
        currentIsoTime: '2026-05-01T10:00:00.000Z',
      });
      assert(s1.ok && s1.data, 'Session 1 create failed');

      const validCfg = {
        projectId: 'mk-bldg-one-01',
        apiKey: 'AIzaSyD1234567890abcdefghijklmnopqrstuv',
        authDomain: 'mk-bldg-one-01.firebaseapp.com',
        storageBucket: 'mk-bldg-one-01.firebasestorage.app',
        appId: '1:123456789012:web:abcdef1234567890',
        region: 'europe-west3',
      };

      // 3 invalid tokens lock the session
      for (let i = 0; i < 3; i++) {
        const bad = await executeCompleteTenantPairing(hubStore, {
          sessionId: s1.data.sessionId,
          pairingToken: `wrong-token-${i}`,
          publicConfig: validCfg,
          hubPepper,
          hubProjectId: 'mk-hub',
          currentIsoTime: '2026-05-01T10:02:00.000Z',
        });
        assert(!bad.ok && bad.code === 'PAIRING_TOKEN_INVALID', 'Invalid token must fail');
      }
      const locked = await executeCompleteTenantPairing(hubStore, {
        sessionId: s1.data.sessionId,
        pairingToken: s1.data.pairingToken,
        publicConfig: validCfg,
        hubPepper,
        hubProjectId: 'mk-hub',
        currentIsoTime: '2026-05-01T10:03:00.000Z',
      });
      assert(!locked.ok && locked.code === 'SESSION_NOT_AWAITING', `Locked session must reject, got ${locked.code}`);

      // Expired 15-min TTL session
      const s2 = await executeCreateBuildingPairingSession(hubStore, {
        ownerUid: 'u2',
        ownerEmail: 'u2@test.eg',
        buildingName: 'عمارة 2',
        city: 'الجيزة',
        district: 'الدقي',
        deploymentMode: 'sovereign-blaze',
        hubPepper,
        currentIsoTime: '2026-05-01T10:00:00.000Z',
      });
      assert(s2.ok && s2.data, 'Session 2 failed');
      const exp = await executeCompleteTenantPairing(hubStore, {
        sessionId: s2.data.sessionId,
        pairingToken: s2.data.pairingToken,
        publicConfig: validCfg,
        hubPepper,
        hubProjectId: 'mk-hub',
        currentIsoTime: '2026-05-01T10:16:00.000Z',
      });
      assert(!exp.ok && exp.code === 'SESSION_EXPIRED', `Expected SESSION_EXPIRED, got ${exp.code}`);

      // Duplicate project pairing blocked
      const s3 = await executeCreateBuildingPairingSession(hubStore, {
        ownerUid: 'u3',
        ownerEmail: 'u3@test.eg',
        buildingName: 'عمارة 3',
        city: 'الإسكندرية',
        district: 'سموحة',
        deploymentMode: 'sovereign-blaze',
        hubPepper,
        currentIsoTime: '2026-05-01T10:00:00.000Z',
      });
      const s4 = await executeCreateBuildingPairingSession(hubStore, {
        ownerUid: 'u4',
        ownerEmail: 'u4@test.eg',
        buildingName: 'عمارة 4',
        city: 'الإسكندرية',
        district: 'رشدي',
        deploymentMode: 'sovereign-blaze',
        hubPepper,
        currentIsoTime: '2026-05-01T10:00:00.000Z',
      });
      assert(s3.ok && s3.data && s4.ok && s4.data, 'Sessions 3/4 failed');
      const okPair = await executeCompleteTenantPairing(hubStore, {
        sessionId: s3.data.sessionId,
        pairingToken: s3.data.pairingToken,
        publicConfig: validCfg,
        hubPepper,
        hubProjectId: 'mk-hub',
        currentIsoTime: '2026-05-01T10:01:00.000Z',
      });
      assert(okPair.ok, 'First valid pair failed');
      const dupPair = await executeCompleteTenantPairing(hubStore, {
        sessionId: s4.data.sessionId,
        pairingToken: s4.data.pairingToken,
        publicConfig: validCfg,
        hubPepper,
        hubProjectId: 'mk-hub',
        currentIsoTime: '2026-05-01T10:02:00.000Z',
      });
      assert(!dupPair.ok && dupPair.code === 'PROJECT_ALREADY_PAIRED', `Duplicate project must fail, got ${dupPair.code}`);

      return `Blocked invalid publicConfig, 3-attempt brute force lock, 15m TTL expiry, and duplicate project pairing`;
    }
  );

  // PF-23: Comprehensive Phase E.1 Static Security Audit (E1-DEF-001..016)
  await runTest(
    'PF-23',
    'Phase E.1 Static Audit: Split Persistence, Zero getDownloadURL, Hub Rules, Spark Config & Bootstrap Gates',
    async () => {
      const root = process.cwd();
      const tenantClient = fs.readFileSync(path.join(root, 'src/services/tenantFirebaseClient.ts'), 'utf8');
      assert(
        tenantClient.includes('persistence: inMemoryPersistence') &&
          tenantClient.includes('localCache: memoryLocalCache()') &&
          tenantClient.includes('getBlob('),
        'tenantFirebaseClient.ts must enforce inMemoryPersistence, memoryLocalCache, and getBlob'
      );

      // Verify ZERO getDownloadURL anywhere under src/
      const walk = (dir: string): string[] =>
        fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
          const full = path.join(dir, entry.name);
          return entry.isDirectory() ? walk(full) : [full];
        });
      for (const file of walk(path.join(root, 'src'))) {
        if (!/\.(ts|tsx)$/.test(file)) continue;
        const txt = fs.readFileSync(file, 'utf8');
        // Strip comments before checking for live getDownloadURL calls
        const stripped = txt.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        assert(!stripped.includes('getDownloadURL'), `Forbidden getDownloadURL() call found in ${file}`);
      }

      const fnIndex = fs.readFileSync(path.join(root, 'firebase/functions/src/index.ts'), 'utf8');
      assert(
        fnIndex.includes('serviceAccount: TENANT_SERVICE_ACCOUNT') &&
          fnIndex.includes('decoded.email_verified !== true') &&
          fnIndex.includes("signInProvider === 'anonymous'") &&
          fnIndex.includes('decoded.iss !== expectedIss'),
        'Tenant functions missing E1-DEF-003/004 hardening'
      );

      const hubRules = fs.readFileSync(path.join(root, 'firebase-hub/firestore.rules'), 'utf8');
      assert(hubRules.includes('allow list: if false;'), 'Hub firestore.rules missing allow list: if false on /buildings');

      const sparkCfg = fs.readFileSync(path.join(root, 'firebase/firebase.spark.json'), 'utf8');
      assert(sparkCfg.includes('"rules": "firestore.spark.rules"'), 'firebase.spark.json must reference firestore.spark.rules');

      const bootstrap = fs.readFileSync(path.join(root, 'ops/mk-tenant-bootstrap.sh'), 'utf8');
      assert(
        bootstrap.includes('firebase/firebase.spark.json') &&
          bootstrap.includes('[GATE 1/3]') &&
          bootstrap.includes('[GATE 2/3]') &&
          bootstrap.includes('[GATE 3/3]') &&
          bootstrap.includes('read -r -s') &&
          bootstrap.includes('trap cleanup EXIT INT TERM') &&
          bootstrap.indexOf('firebase deploy --only firestore:rules,firestore:indexes,storage,functions') <
            bootstrap.indexOf('set-cleanup-policies gcf-artifacts'),
        'ops/mk-tenant-bootstrap.sh missing E1-DEF-005/011/016 hardening'
      );

      const blazeRules = fs.readFileSync(path.join(root, 'firebase/firestore.blaze.rules'), 'utf8');
      assert(
        blazeRules.includes("request.resource.data.targetAccountId in ['cash', 'bank']") &&
          blazeRules.includes('keys().hasOnly(['),
        'firestore.blaze.rules missing E1-DEF-013 paymentSubmissions schema enforcement'
      );

      return `Verified all Phase E.1 invariants: inMemoryPersistence, zero getDownloadURL, SA binding, Hub rules, Spark config & post-deploy AR cleanup`;
    }
  );

  // PF-24: WhatsApp Sharing & Egypt Phone Normalization Verification
  await runTest(
    'PF-24',
    'Arabic WhatsApp Share Formatter (Receipt, Statements, Invite) & Egypt Phone Normalization',
    async () => {
      assert(normalizeWhatsAppPhone('0100-123-4567') === '201001234567', 'Egypt mobile normalization failed');
      assert(normalizeWhatsAppPhone('+20 111 222 3333') === '201112223333', 'International normalization failed');
      assert(normalizeWhatsAppPhone('invalid') === '', 'Invalid phone should return empty');

      const receiptMsg = buildReceiptWhatsAppMessage({
        buildingName: 'برج النيل',
        receiptNumber: 'MK-2026-0001',
        unitNumber: '302',
        payerName: 'أ. محمد علي',
        amount: 1500,
        currency: 'ج.م',
        paymentDate: '2026-05-01',
        paymentMethodLabel: 'إنستاباي',
      });
      assert(receiptMsg.includes('MK-2026-0001') && receiptMsg.includes('1,500 ج.م'), 'Receipt WA message incomplete');

      const unitMsg = buildUnitStatementWhatsAppMessage({
        buildingName: 'برج النيل',
        unitNumber: '302',
        ownerName: 'أ. محمد علي',
        asOfDate: '2026-05-01',
        currency: 'ج.م',
        totalBilled: 5000,
        totalPaid: 3500,
        outstandingBalance: 1500,
        advanceCredit: 0,
      });
      assert(unitMsg.includes('1,500 ج.م') && unitMsg.includes('شقة 302'), 'Unit statement WA message incomplete');

      const ownerMsg = buildConsolidatedOwnerWhatsAppMessage({
        buildingName: 'برج النيل',
        ownerName: 'م. أحمد',
        asOfDate: '2026-05-01',
        currency: 'ج.م',
        units: [
          { unitNumber: '101', outstanding: 0, advanceCredit: 500 },
          { unitNumber: '102', outstanding: 1200, advanceCredit: 0 },
        ],
        totalOutstanding: 1200,
        totalAdvanceCredit: 500,
      });
      assert(ownerMsg.includes('شقة 101') && ownerMsg.includes('شقة 102'), 'Consolidated WA message incomplete');

      const inviteMsg = buildInviteWhatsAppMessage({
        buildingName: 'برج النيل',
        roleLabel: 'مستأجر',
        unitLabel: 'شقة 201',
        inviteCode: 'MK-INV-1234',
        joinUrl: 'https://app.mkbuilding.com/join?b=b1&c=MK-INV-1234',
      });
      const waUrl = buildWhatsAppShareUrl(inviteMsg, '0100-123-4567');
      assert(waUrl.startsWith('https://wa.me/201001234567?text='), `Unexpected WA URL: ${waUrl}`);

      return `Verified Egypt phone normalization (+20), canonical wa.me URL, and all 4 Arabic WhatsApp templates`;
    }
  );

  // PF-25: Live Operating Mode Payment Proof Validation & Role Mapping
  await runTest(
    'PF-25',
    'Live Proof Upload Security Validation (MIME Allowlist, 5 MiB Cap, Path Sanitization) & Role Mapping',
    async () => {
      const okJpg = validatePaymentProofFile({
        name: '../../evil/instapay receipt 01.jpg',
        type: 'image/jpeg',
        size: 120_000,
      });
      assert(
        okJpg.ok && !okJpg.safeFileName.includes('..') && !okJpg.safeFileName.includes('/'),
        `Path traversal not sanitized: ${JSON.stringify(okJpg)}`
      );

      const okPdf = validatePaymentProofFile({
        name: 'bank-transfer.pdf',
        type: 'application/pdf',
        size: 5 * 1024 * 1024,
      });
      assert(okPdf.ok, 'Exact 5 MiB PDF must be allowed');

      const badSvg = validatePaymentProofFile({
        name: 'xss.svg',
        type: 'image/svg+xml',
        size: 1024,
      });
      assert(!badSvg.ok, 'SVG must be rejected to prevent XSS');

      const badHtml = validatePaymentProofFile({
        name: 'phish.html',
        type: 'text/html',
        size: 512,
      });
      assert(!badHtml.ok, 'HTML must be rejected');

      const tooBig = validatePaymentProofFile({
        name: 'huge.png',
        type: 'image/png',
        size: 5 * 1024 * 1024 + 1,
      });
      assert(!tooBig.ok, 'Files > 5 MiB must be rejected');

      const emptyFile = validatePaymentProofFile({
        name: 'empty.png',
        type: 'image/png',
        size: 0,
      });
      assert(!emptyFile.ok, 'Empty 0-byte files must be rejected');

      assert(mapBackendRoleToUiRole('association_president') === 'رئيس اتحاد الملاك', 'President mapping');
      assert(mapBackendRoleToUiRole('treasurer') === 'أمين الصندوق', 'Treasurer mapping');
      assert(mapBackendRoleToUiRole('manager') === 'عضو مجلس إدارة', 'Manager mapping');
      assert(mapBackendRoleToUiRole('auditor') === 'عضو مجلس إدارة', 'Auditor mapping');
      assert(mapBackendRoleToUiRole('owner') === 'مالك وحدة', 'Owner mapping');
      assert(mapBackendRoleToUiRole('tenant') === 'مستأجر', 'Tenant mapping');

      return `Allowed JPG/PDF <=5MiB with path sanitization, blocked SVG/HTML/>5MiB/0B, verified all role mappings`;
    }
  );

  // PF-26: Live Hub Bootstrap, Hosting Headers & Safe Browser API Static Audit
  await runTest(
    'PF-26',
    'Live Mode Static Audit: Hub Bootstrap, Strict Hosting CSP/HSTS Headers & Zero window.open/alert',
    async () => {
      const root = process.cwd();
      const hubBoot = fs.readFileSync(path.join(root, 'ops/mk-hub-bootstrap.sh'), 'utf8');
      assert(
        hubBoot.includes('set -euo pipefail') &&
          hubBoot.includes('firebase-hub/firebase.json') &&
          !hubBoot.includes('allUsers'),
        'ops/mk-hub-bootstrap.sh missing strict bash guards or Hub config deployment'
      );

      const hubHosting = fs.readFileSync(path.join(root, 'firebase-hub/firebase.json'), 'utf8');
      assert(
        hubHosting.includes('Strict-Transport-Security') &&
          hubHosting.includes('Content-Security-Policy') &&
          hubHosting.includes('X-Frame-Options') &&
          hubHosting.includes('DENY'),
        'firebase-hub/firebase.json missing mandatory security headers'
      );

      for (const rel of [
        'src/screens/AuthEntryScreen.tsx',
        'src/services/hubDirectoryService.ts',
        'src/services/tenantLiveRepository.ts',
      ]) {
        assert(fs.existsSync(path.join(root, rel)), `Missing Live Mode module: ${rel}`);
      }

      const walk = (dir: string): string[] =>
        fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
          const full = path.join(dir, entry.name);
          return entry.isDirectory() ? walk(full) : [full];
        });
      for (const file of walk(path.join(root, 'src'))) {
        if (!/\.(ts|tsx)$/.test(file)) continue;
        const txt = fs.readFileSync(file, 'utf8');
        const stripped = txt.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
        assert(!stripped.includes('window.alert('), `Forbidden window.alert() in ${file}`);
        assert(!stripped.includes('window.open('), `Forbidden window.open() in ${file}`);
      }

      return `Verified Hub bootstrap script, Hub Hosting CSP/HSTS/X-Frame-Options, Live Mode modules, and zero window.open/alert`;
    }
  );

  // Persist raw JSON evidence for Phase F report
  const outDir = '/tmp/mk-accounting-phase-f';
  fs.mkdirSync(outDir, { recursive: true });
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const evidence = {
    phase: 'PHASE_F_LOCAL_PRODUCTION_BACKEND_AND_PWA',
    executedAt: new Date().toISOString(),
    environment: 'LOCAL_NON_CLOUD_VERIFICATION',
    liveCloudPoCStatus: 'NOT_RUN_PENDING_OWNER_APPROVALS',
    summary: { total: results.length, passed, failed },
    results,
  };
  const outPath = path.join(outDir, 'phase_f_raw_evidence.json');
  fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2), 'utf8');

  console.log(`\nPhase F Verification Summary: ${passed}/${results.length} PASS, ${failed} FAIL`);
  console.log(`Raw evidence written to ${outPath}`);

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
