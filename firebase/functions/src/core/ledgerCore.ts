import crypto from 'crypto';
import type {
  AssessmentDoc,
  AuditLogDoc,
  BudgetLineDoc,
  ExpenseDoc,
  FinancialAccountDoc,
  FiscalPeriodDoc,
  IdempotencyRecordDoc,
  InviteDoc,
  LedgerActionResult,
  LedgerEntryDoc,
  LedgerLine,
  MemberStatus,
  PaymentAllocationDoc,
  PaymentSubmissionDoc,
  PaymentTransactionDoc,
  ReceiptCounterDoc,
  TenantMemberDoc,
  TenantMetadataDoc,
  TenantRole,
  TransactionalStore,
  TxContext,
  UnitAccessDoc,
  UnitChargeDoc,
  UnitCreditDoc,
  UnitDoc,
} from '../types';

/**
 * MK Building Manager — Sovereign Blaze Server-Authoritative Ledger Core (E-04)
 *
 * Enforces:
 * - Exact integer minor-unit arithmetic (zero floats; BigInt Hamilton allocation)
 * - Balanced double-entry LedgerEntry validation (Sum(debits) === Sum(credits) > 0)
 * - Atomic idempotencyKeys & monotonic non-reused receipt sequences
 * - Deterministic chunked saga for >100-unit assessments (staying safely under Firestore 500-write tx cap)
 * - Dual-control expense approvals (strict approverUid !== createdByUid)
 * - Unconditional cash/reserve overdraft blocks + configurable audited bank overdraft
 * - Fiscal period closing locks
 * - Salted SHA-256 invite redemption & 4-layer immediate member revocation
 */

const SINGLE_TX_UNIT_LIMIT = 100;
const SAGA_CHUNK_SIZE = 80;
const FINANCE_ROLES: TenantRole[] = ['association_president', 'treasurer'];
const DUAL_APPROVER_ROLES: TenantRole[] = ['association_president', 'treasurer'];

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export function assertSafePositiveMinor(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('INVALID_AMOUNT_MINOR');
  }
}

export function assertBalancedJournalLines(lines: LedgerLine[]): void {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new Error('UNBALANCED_JOURNAL_TOO_FEW_LINES');
  }
  let totalDebit = 0;
  let totalCredit = 0;
  for (const line of lines) {
    if (
      !Number.isSafeInteger(line.debitMinor) ||
      !Number.isSafeInteger(line.creditMinor) ||
      line.debitMinor < 0 ||
      line.creditMinor < 0
    ) {
      throw new Error('INVALID_JOURNAL_LINE_AMOUNT');
    }
    const hasDebit = line.debitMinor > 0;
    const hasCredit = line.creditMinor > 0;
    if (hasDebit === hasCredit) {
      throw new Error('INVALID_JOURNAL_LINE_DIRECTION');
    }
    totalDebit += line.debitMinor;
    totalCredit += line.creditMinor;
  }
  if (totalDebit <= 0 || totalDebit !== totalCredit) {
    throw new Error(`UNBALANCED_JOURNAL:${totalDebit}!=${totalCredit}`);
  }
}

export function hashInviteCode(code: string, pepper: string): string {
  const normalized = code.trim().toUpperCase().replace(/[\s-]/g, '');
  return crypto
    .createHash('sha256')
    .update(`${normalized}:${pepper}`, 'utf8')
    .digest('hex');
}

async function requireActiveMember(
  tx: TxContext,
  uid: string,
  allowedRoles?: TenantRole[]
): Promise<{ ok: true; member: TenantMemberDoc } | { ok: false; code: string; error: string }> {
  const member = await tx.get<TenantMemberDoc>('members', uid);
  if (!member || member.status !== 'active') {
    return { ok: false, code: 'MEMBER_NOT_ACTIVE', error: 'Active building membership required.' };
  }
  if (allowedRoles && !allowedRoles.includes(member.role)) {
    return { ok: false, code: 'ROLE_DENIED', error: `Role ${member.role} is not authorized.` };
  }
  return { ok: true, member };
}

async function assertPeriodOpen(
  tx: TxContext,
  isoDate: string
): Promise<{ ok: true } | { ok: false; code: string; error: string }> {
  const periodId = isoDate.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(periodId)) {
    return { ok: false, code: 'INVALID_DATE', error: 'Posting date must be YYYY-MM-DD.' };
  }
  const period = await tx.get<FiscalPeriodDoc>('fiscalPeriods', periodId);
  if (period && period.status === 'closed') {
    return {
      ok: false,
      code: 'FISCAL_PERIOD_CLOSED',
      error: `Fiscal period ${periodId} is closed. Post an adjustment in an open period.`,
    };
  }
  return { ok: true };
}

function appendAudit(
  tx: TxContext,
  actor: TenantMemberDoc,
  action: string,
  targetCollection: string,
  targetDocId: string,
  opts?: { idempotencyKey?: string; reason?: string; metadata?: Record<string, unknown> }
): void {
  const auditId = makeId('aud');
  const log: AuditLogDoc = {
    auditId,
    action,
    actorUid: actor.globalUid,
    actorRoleSnapshot: actor.role,
    timestamp: nowIso(),
    idempotencyKey: opts?.idempotencyKey,
    targetCollection,
    targetDocId,
    reason: opts?.reason,
    metadata: opts?.metadata,
  };
  tx.set('auditLogs', auditId, log);
}

function appendLedgerEntry(
  tx: TxContext,
  entry: Omit<LedgerEntryDoc, 'entryId' | 'postedAt'>
): LedgerEntryDoc {
  assertBalancedJournalLines(entry.lines);
  const full: LedgerEntryDoc = {
    ...entry,
    entryId: makeId('led'),
    postedAt: nowIso(),
  };
  tx.set('ledgerEntries', full.entryId, full);
  return full;
}

/**
 * Deterministic BigInt Hamilton (largest-remainder) allocation with rotating unitCode tie-break.
 */
export function computeHamiltonAllocationMinor(
  units: UnitDoc[],
  method: AssessmentDoc['allocationMethod'],
  totalTargetMinor: number,
  rotationOffset: number,
  customMapMinor?: Record<string, number>
): { ok: true; shares: Array<{ unit: UnitDoc; amountMinor: number }> } | { ok: false; code: string; error: string } {
  if (!Number.isSafeInteger(totalTargetMinor) || totalTargetMinor <= 0) {
    return { ok: false, code: 'INVALID_AMOUNT', error: 'Total assessment amount must be a positive integer minor value.' };
  }
  const activeUnits = units
    .filter((u) => u.isActive)
    .sort((a, b) => a.unitCode.localeCompare(b.unitCode, 'en'));
  if (activeUnits.length === 0) {
    return { ok: false, code: 'NO_ELIGIBLE_UNITS', error: 'No active units available for allocation.' };
  }

  if (method === 'custom_override') {
    const map = customMapMinor ?? {};
    let sum = 0;
    const shares: Array<{ unit: UnitDoc; amountMinor: number }> = [];
    for (const unit of activeUnits) {
      const val = map[unit.unitId] ?? 0;
      if (!Number.isSafeInteger(val) || val < 0) {
        return { ok: false, code: 'INVALID_CUSTOM_AMOUNT', error: `Invalid negative/non-integer custom amount on ${unit.unitCode}.` };
      }
      sum += val;
      if (val > 0) {
        shares.push({ unit, amountMinor: val });
      }
    }
    if (sum !== totalTargetMinor) {
      return { ok: false, code: 'CUSTOM_SUM_MISMATCH', error: `Custom allocation sum ${sum} != target ${totalTargetMinor}.` };
    }
    return { ok: true, shares };
  }

  const weights: bigint[] = [];
  let sumWeight = 0n;
  for (const u of activeUnits) {
    let w = 0n;
    if (method === 'equal') {
      w = 1n;
    } else if (method === 'area_sqm') {
      if (!Number.isSafeInteger(u.areaMilliSqm) || u.areaMilliSqm <= 0) {
        return { ok: false, code: 'INVALID_UNIT_AREA', error: `Unit ${u.unitCode} has invalid area.` };
      }
      w = BigInt(u.areaMilliSqm);
    } else if (method === 'ownership_weight') {
      if (!Number.isSafeInteger(u.ownershipShareBps) || u.ownershipShareBps <= 0) {
        return { ok: false, code: 'INVALID_OWNERSHIP_SHARE', error: `Unit ${u.unitCode} has invalid ownership share.` };
      }
      w = BigInt(u.ownershipShareBps);
    }
    weights.push(w);
    sumWeight += w;
  }

  if (method === 'ownership_weight' && (sumWeight < 9999n || sumWeight > 10001n)) {
    return { ok: false, code: 'OWNERSHIP_SUM_NOT_100', error: `Ownership shares sum to ${sumWeight} bps (expected 10000 ± 1).` };
  }

  const totalBig = BigInt(totalTargetMinor);
  const n = activeUnits.length;
  const shift = ((rotationOffset % n) + n) % n;

  const parts = activeUnits.map((unit, idx) => {
    const num = totalBig * weights[idx];
    const floorVal = num / sumWeight;
    const rem = num % sumWeight;
    const tieRank = (idx - shift + n) % n;
    return { unit, floorMinor: Number(floorVal), rem, tieRank };
  });

  let distributed = parts.reduce((acc, p) => acc + p.floorMinor, 0);
  let leftover = totalTargetMinor - distributed;

  const ranked = [...parts].sort((a, b) => {
    if (b.rem !== a.rem) return b.rem > a.rem ? 1 : -1;
    return a.tieRank - b.tieRank;
  });

  for (let i = 0; i < leftover; i++) {
    ranked[i].floorMinor += 1;
    distributed += 1;
  }

  if (distributed !== totalTargetMinor) {
    return { ok: false, code: 'ROUNDING_INVARIANT_FAILURE', error: 'Exact conservation violated.' };
  }

  return {
    ok: true,
    shares: parts
      .filter((p) => p.floorMinor > 0)
      .map((p) => ({ unit: p.unit, amountMinor: p.floorMinor })),
  };
}

/**
 * Apply Assessment Run — single atomic tx for <=100 units, deterministic chunked saga for >100 units (E-04 §4.1).
 */
export async function executeApplyAssessmentRun(
  store: TransactionalStore,
  input: {
    actorUid: string;
    assessmentRunId: string;
    title: string;
    billingPeriod: string;
    dueDate: string;
    liabilityClass: 'owner_only' | 'occupant_payable';
    allocationMethod: AssessmentDoc['allocationMethod'];
    totalTargetMinor: number;
    customMapMinor?: Record<string, number>;
    /** Optional test hook to simulate crash after N chunks so saga idempotency can be proven */
    failAfterChunk?: number;
  }
): Promise<LedgerActionResult<{ assessmentId: string; postedUnitCount: number; sagaChunks: number }>> {
  const idemKey = `assess_${input.assessmentRunId}`;

  // Step 0: Check idempotency, permissions, fiscal period, compute deterministic shares
  const prep = await store.runTransaction(async (tx) => {
    const existing = await tx.get<IdempotencyRecordDoc>('idempotencyKeys', idemKey);
    if (existing) {
      return { kind: 'replay' as const, response: existing.response };
    }
    const auth = await requireActiveMember(tx, input.actorUid, FINANCE_ROLES);
    if (!auth.ok) return { kind: 'error' as const, code: auth.code, error: auth.error };

    const periodCheck = await assertPeriodOpen(tx, input.dueDate);
    if (!periodCheck.ok) return { kind: 'error' as const, code: periodCheck.code, error: periodCheck.error };

    const meta = await tx.get<TenantMetadataDoc>('system', 'metadata');
    if (!meta || meta.maintenanceMode) {
      return { kind: 'error' as const, code: 'MAINTENANCE_MODE', error: 'Building is in maintenance freeze.' };
    }

    const units = await tx.list<UnitDoc>('units');
    const alloc = computeHamiltonAllocationMinor(
      units,
      input.allocationMethod,
      input.totalTargetMinor,
      meta.completedAssessmentCount,
      input.customMapMinor
    );
    if (!alloc.ok) return { kind: 'error' as const, code: alloc.code, error: alloc.error };

    const assessmentId = `asmt_${input.assessmentRunId}`;
    const existingAsmt = await tx.get<AssessmentDoc>('assessments', assessmentId);

    // Fast path: <= 100 units -> single atomic Firestore transaction
    if (alloc.shares.length <= SINGLE_TX_UNIT_LIMIT) {
      const createdAt = nowIso();
      const lines: LedgerLine[] = [];
      let totalAutoCreditApplied = 0;

      for (const { unit, amountMinor } of alloc.shares) {
        const chargeId = `chg_${assessmentId}_${unit.unitId}`;
        let paidMinor = 0;
        let remainingMinor = amountMinor;
        let status: UnitChargeDoc['status'] = 'unpaid';

        if (meta.autoApplyAdvanceCredit) {
          const creditDoc = (await tx.get<UnitCreditDoc>('unitCredits', unit.unitId)) ?? {
            unitId: unit.unitId,
            availableCreditMinor: 0,
            updatedAt: createdAt,
          };
          if (creditDoc.availableCreditMinor > 0) {
            const applyMinor = Math.min(creditDoc.availableCreditMinor, amountMinor);
            paidMinor = applyMinor;
            remainingMinor = amountMinor - applyMinor;
            status = remainingMinor === 0 ? 'paid' : 'partially_paid';
            totalAutoCreditApplied += applyMinor;

            tx.set<UnitCreditDoc>('unitCredits', unit.unitId, {
              unitId: unit.unitId,
              availableCreditMinor: creditDoc.availableCreditMinor - applyMinor,
              updatedAt: createdAt,
            });
            const allocId = `alloc_adv_${chargeId}`;
            tx.set<PaymentAllocationDoc>('paymentAllocations', allocId, {
              allocationId: allocId,
              paymentId: `adv_auto_${assessmentId}`,
              unitId: unit.unitId,
              chargeId,
              amountMinor: applyMinor,
              source: 'advance_credit',
              isReversed: false,
              createdAt,
            });
            unit.advanceCreditMinor = creditDoc.availableCreditMinor - applyMinor;
          }
        }

        tx.set<UnitChargeDoc>('unitCharges', chargeId, {
          chargeId,
          assessmentId,
          unitId: unit.unitId,
          unitCodeSnapshot: unit.unitCode,
          billingPeriod: input.billingPeriod,
          dueDate: input.dueDate,
          liabilityClass: input.liabilityClass,
          amountMinor,
          paidMinor,
          remainingMinor,
          status,
          postingState: 'posted',
          createdAt,
        });

        tx.set<UnitDoc>('units', unit.unitId, {
          ...unit,
          unpaidChargesMinor: unit.unpaidChargesMinor + remainingMinor,
        });

        lines.push({ accountId: '1200', unitId: unit.unitId, debitMinor: amountMinor, creditMinor: 0 });
      }

      lines.push({ accountId: '4010', debitMinor: 0, creditMinor: input.totalTargetMinor });
      appendLedgerEntry(tx, {
        transactionType: 'assessment',
        postingDate: input.dueDate,
        actorUid: auth.member.globalUid,
        description: input.title,
        lines,
        idempotencyKey: idemKey,
      });

      if (totalAutoCreditApplied > 0) {
        appendLedgerEntry(tx, {
          transactionType: 'credit_apply',
          postingDate: input.dueDate,
          actorUid: auth.member.globalUid,
          description: `Auto-apply advance credits for ${input.title}`,
          lines: [
            { accountId: '2100', debitMinor: totalAutoCreditApplied, creditMinor: 0 },
            { accountId: '1200', debitMinor: 0, creditMinor: totalAutoCreditApplied },
          ],
          idempotencyKey: `${idemKey}_adv`,
        });
      }

      const acc1200 = (await tx.get<FinancialAccountDoc>('financialAccounts', '1200')) ?? {
        accountId: '1200',
        code: '1200',
        category: 'receivable',
        balanceMinor: 0,
        isActive: true,
      };
      tx.set<FinancialAccountDoc>('financialAccounts', '1200', {
        ...acc1200,
        balanceMinor: acc1200.balanceMinor + input.totalTargetMinor - totalAutoCreditApplied,
      });

      if (totalAutoCreditApplied > 0) {
        const acc2100 = (await tx.get<FinancialAccountDoc>('financialAccounts', '2100')) ?? {
          accountId: '2100',
          code: '2100',
          category: 'liability',
          balanceMinor: 0,
          isActive: true,
        };
        tx.set<FinancialAccountDoc>('financialAccounts', '2100', {
          ...acc2100,
          balanceMinor: acc2100.balanceMinor - totalAutoCreditApplied,
        });
      }

      tx.set<AssessmentDoc>('assessments', assessmentId, {
        assessmentId,
        assessmentRunId: input.assessmentRunId,
        title: input.title,
        billingPeriod: input.billingPeriod,
        dueDate: input.dueDate,
        liabilityClass: input.liabilityClass,
        allocationMethod: input.allocationMethod,
        totalTargetMinor: input.totalTargetMinor,
        expectedUnitCount: alloc.shares.length,
        postedUnitCount: alloc.shares.length,
        status: 'posted',
        createdByUid: auth.member.globalUid,
        postedAt: createdAt,
      });

      tx.set<TenantMetadataDoc>('system', 'metadata', {
        ...meta,
        completedAssessmentCount: meta.completedAssessmentCount + 1,
      });

      const response = { assessmentId, postedUnitCount: alloc.shares.length, sagaChunks: 1 };
      tx.set<IdempotencyRecordDoc>('idempotencyKeys', idemKey, {
        key: idemKey,
        operation: 'applyAssessmentRun',
        status: 'completed',
        response,
        createdAt,
      });
      appendAudit(tx, auth.member, 'ASSESSMENT_POSTED', 'assessments', assessmentId, {
        idempotencyKey: idemKey,
        metadata: { totalTargetMinor: input.totalTargetMinor, units: alloc.shares.length },
      });
      return { kind: 'done' as const, response };
    }

    // Large compound path (>100 units): initialize deterministic saga header in posting_in_progress
    if (!existingAsmt) {
      tx.set<AssessmentDoc>('assessments', assessmentId, {
        assessmentId,
        assessmentRunId: input.assessmentRunId,
        title: input.title,
        billingPeriod: input.billingPeriod,
        dueDate: input.dueDate,
        liabilityClass: input.liabilityClass,
        allocationMethod: input.allocationMethod,
        totalTargetMinor: input.totalTargetMinor,
        expectedUnitCount: alloc.shares.length,
        postedUnitCount: 0,
        status: 'posting_in_progress',
        createdByUid: auth.member.globalUid,
      });
    }
    return { kind: 'saga' as const, assessmentId, shares: alloc.shares, actor: auth.member };
  });

  if (prep.kind === 'replay') {
    return {
      ok: true,
      replayed: true,
      data: prep.response as { assessmentId: string; postedUnitCount: number; sagaChunks: number },
    };
  }
  if (prep.kind === 'error') {
    return { ok: false, code: prep.code, error: prep.error };
  }
  if (prep.kind === 'done') {
    return { ok: true, data: prep.response };
  }

  // Deterministic chunked saga execution (<= 80 units per Firestore transaction)
  const { assessmentId, shares } = prep;
  let chunkIndex = 0;
  for (let offset = 0; offset < shares.length; offset += SAGA_CHUNK_SIZE) {
    chunkIndex += 1;
    const chunk = shares.slice(offset, offset + SAGA_CHUNK_SIZE);
    await store.runTransaction(async (tx) => {
      const createdAt = nowIso();
      let newlyAdded = 0;
      for (const { unit, amountMinor } of chunk) {
        const chargeId = `chg_${assessmentId}_${unit.unitId}`;
        const existingCharge = await tx.get<UnitChargeDoc>('unitCharges', chargeId);
        if (existingCharge) continue; // Idempotent deterministic doc ID skip on retry!
        tx.set<UnitChargeDoc>('unitCharges', chargeId, {
          chargeId,
          assessmentId,
          unitId: unit.unitId,
          unitCodeSnapshot: unit.unitCode,
          billingPeriod: input.billingPeriod,
          dueDate: input.dueDate,
          liabilityClass: input.liabilityClass,
          amountMinor,
          paidMinor: 0,
          remainingMinor: amountMinor,
          status: 'unpaid',
          postingState: 'posting_in_progress',
          createdAt,
        });
        const freshUnit = await tx.get<UnitDoc>('units', unit.unitId);
        if (freshUnit) {
          tx.set<UnitDoc>('units', unit.unitId, {
            ...freshUnit,
            unpaidChargesMinor: freshUnit.unpaidChargesMinor + amountMinor,
          });
        }
        newlyAdded += 1;
      }
      if (newlyAdded > 0) {
        const asmt = await tx.get<AssessmentDoc>('assessments', assessmentId);
        if (asmt) {
          tx.set<AssessmentDoc>('assessments', assessmentId, {
            ...asmt,
            postedUnitCount: asmt.postedUnitCount + newlyAdded,
          });
        }
      }
    });

    if (input.failAfterChunk !== undefined && chunkIndex === input.failAfterChunk) {
      throw new Error(`SIMULATED_SAGA_CRASH_AFTER_CHUNK_${chunkIndex}`);
    }
  }

  // Finalization transaction: verify exact unit count & total, mark posted, write LedgerEntry
  const finalResult = await store.runTransaction(async (tx) => {
    const auth = await requireActiveMember(tx, input.actorUid, FINANCE_ROLES);
    if (!auth.ok) return { ok: false as const, code: auth.code, error: auth.error };

    const asmt = await tx.get<AssessmentDoc>('assessments', assessmentId);
    const meta = await tx.get<TenantMetadataDoc>('system', 'metadata');
    if (!asmt || !meta) return { ok: false as const, code: 'SAGA_STATE_MISSING', error: 'Missing saga header.' };

    const charges = await tx.list<UnitChargeDoc>('unitCharges', (c) => c.assessmentId === assessmentId);
    const sumPosted = charges.reduce((s, c) => s + c.amountMinor, 0);
    if (charges.length !== shares.length || sumPosted !== input.totalTargetMinor) {
      return {
        ok: false as const,
        code: 'SAGA_RECONCILIATION_MISMATCH',
        error: `Expected ${shares.length}/${input.totalTargetMinor}, found ${charges.length}/${sumPosted}.`,
      };
    }

    const postedAt = nowIso();
    for (const c of charges) {
      if (c.postingState !== 'posted') {
        tx.set<UnitChargeDoc>('unitCharges', c.chargeId, { ...c, postingState: 'posted' });
      }
    }

    appendLedgerEntry(tx, {
      transactionType: 'assessment',
      postingDate: input.dueDate,
      actorUid: auth.member.globalUid,
      description: `${input.title} (Saga ${charges.length} units)`,
      lines: [
        { accountId: '1200', debitMinor: input.totalTargetMinor, creditMinor: 0 },
        { accountId: '4010', debitMinor: 0, creditMinor: input.totalTargetMinor },
      ],
      idempotencyKey: idemKey,
    });

    const acc1200 = (await tx.get<FinancialAccountDoc>('financialAccounts', '1200')) ?? {
      accountId: '1200',
      code: '1200',
      category: 'receivable',
      balanceMinor: 0,
      isActive: true,
    };
    tx.set<FinancialAccountDoc>('financialAccounts', '1200', {
      ...acc1200,
      balanceMinor: acc1200.balanceMinor + input.totalTargetMinor,
    });

    tx.set<AssessmentDoc>('assessments', assessmentId, {
      ...asmt,
      postedUnitCount: charges.length,
      status: 'posted',
      postedAt,
    });
    tx.set<TenantMetadataDoc>('system', 'metadata', {
      ...meta,
      completedAssessmentCount: meta.completedAssessmentCount + 1,
    });

    const response = { assessmentId, postedUnitCount: charges.length, sagaChunks: chunkIndex };
    tx.set<IdempotencyRecordDoc>('idempotencyKeys', idemKey, {
      key: idemKey,
      operation: 'applyAssessmentRun',
      status: 'completed',
      response,
      createdAt: postedAt,
    });
    appendAudit(tx, auth.member, 'ASSESSMENT_SAGA_FINALIZED', 'assessments', assessmentId, {
      idempotencyKey: idemKey,
      metadata: response,
    });
    return { ok: true as const, data: response };
  });

  return finalResult;
}

/**
 * Atomic Payment Submission Approval:
 * - Concurrent-approval safe (submission status check + monotonic counter inside same tx)
 * - Supports multi-unit unitAllocations, FIFO charge settlement, and AdvanceCredit (2100) surplus
 */
export async function executeApprovePaymentSubmission(
  store: TransactionalStore,
  input: {
    actorUid: string;
    submissionId: string;
    idempotencyKey: string;
    postingDate: string;
  }
): Promise<LedgerActionResult<{ paymentIds: string[]; receiptNumbers: string[] }>> {
  return store.runTransaction(async (tx) => {
    const idem = await tx.get<IdempotencyRecordDoc>('idempotencyKeys', input.idempotencyKey);
    if (idem) {
      return {
        ok: true,
        replayed: true,
        data: idem.response as { paymentIds: string[]; receiptNumbers: string[] },
      };
    }

    const auth = await requireActiveMember(tx, input.actorUid, FINANCE_ROLES);
    if (!auth.ok) return { ok: false, code: auth.code, error: auth.error };

    const periodCheck = await assertPeriodOpen(tx, input.postingDate);
    if (!periodCheck.ok) return { ok: false, code: periodCheck.code, error: periodCheck.error };

    const meta = await tx.get<TenantMetadataDoc>('system', 'metadata');
    if (!meta || meta.maintenanceMode) {
      return { ok: false, code: 'MAINTENANCE_MODE', error: 'Building is in maintenance freeze.' };
    }

    const submission = await tx.get<PaymentSubmissionDoc>('paymentSubmissions', input.submissionId);
    if (!submission) {
      return { ok: false, code: 'SUBMISSION_NOT_FOUND', error: 'Payment submission not found.' };
    }
    if (submission.status !== 'submitted' && submission.status !== 'under_review') {
      return { ok: false, code: 'ALREADY_PROCESSED', error: `Submission already ${submission.status}.` };
    }

    const allocSum = submission.unitAllocations.reduce((s, a) => s + a.claimedMinor, 0);
    if (
      submission.unitAllocations.length === 0 ||
      allocSum !== submission.totalClaimedMinor ||
      !Number.isSafeInteger(submission.totalClaimedMinor) ||
      submission.totalClaimedMinor <= 0
    ) {
      return { ok: false, code: 'INVALID_SUBMISSION_TOTAL', error: 'Submission unitAllocations do not match totalClaimedMinor.' };
    }

    const fiscalYear = input.postingDate.slice(0, 4);
    const counterId = `receipts_${fiscalYear}`;
    const counter = (await tx.get<ReceiptCounterDoc>('counters', counterId)) ?? {
      fiscalYear,
      prefix: meta.receiptPrefix,
      padWidth: meta.receiptSeqPad,
      nextSeq: 1,
      updatedAt: nowIso(),
    };

    const postedAt = nowIso();
    const batchId = makeId('pbatch');
    const paymentIds: string[] = [];
    const receiptNumbers: string[] = [];
    let currentSeq = counter.nextSeq;
    let totalAllocatedAcrossBatch = 0;
    let totalAdvanceAcrossBatch = 0;

    for (const alloc of submission.unitAllocations) {
      assertSafePositiveMinor(alloc.claimedMinor);
      const unit = await tx.get<UnitDoc>('units', alloc.unitId);
      if (!unit) {
        return { ok: false, code: 'UNIT_NOT_FOUND', error: `Unit ${alloc.unitId} not found.` };
      }

      const openCharges = (
        await tx.list<UnitChargeDoc>(
          'unitCharges',
          (c) =>
            c.unitId === alloc.unitId &&
            c.postingState === 'posted' &&
            c.remainingMinor > 0 &&
            (c.status === 'unpaid' || c.status === 'partially_paid')
        )
      ).sort((a, b) => {
        const prefA = alloc.preferredChargeIds?.includes(a.chargeId) ? 0 : 1;
        const prefB = alloc.preferredChargeIds?.includes(b.chargeId) ? 0 : 1;
        if (prefA !== prefB) return prefA - prefB;
        if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
        return a.chargeId.localeCompare(b.chargeId);
      });

      const paymentId = makeId('pay');
      const seq = currentSeq;
      currentSeq += 1;
      const receiptNumber = `${counter.prefix}-${fiscalYear}-${String(seq).padStart(counter.padWidth, '0')}`;

      let remainingToAllocate = alloc.claimedMinor;
      let allocatedMinor = 0;

      for (const chg of openCharges) {
        if (remainingToAllocate <= 0) break;
        const settleMinor = Math.min(remainingToAllocate, chg.remainingMinor);
        remainingToAllocate -= settleMinor;
        allocatedMinor += settleMinor;

        const nextPaid = chg.paidMinor + settleMinor;
        const nextRem = chg.remainingMinor - settleMinor;
        tx.set<UnitChargeDoc>('unitCharges', chg.chargeId, {
          ...chg,
          paidMinor: nextPaid,
          remainingMinor: nextRem,
          status: nextRem === 0 ? 'paid' : 'partially_paid',
        });

        const allocDocId = makeId('palloc');
        tx.set<PaymentAllocationDoc>('paymentAllocations', allocDocId, {
          allocationId: allocDocId,
          paymentId,
          unitId: alloc.unitId,
          chargeId: chg.chargeId,
          amountMinor: settleMinor,
          source: 'payment',
          isReversed: false,
          createdAt: postedAt,
        });
      }

      const advanceCreditMinor = remainingToAllocate;
      totalAllocatedAcrossBatch += allocatedMinor;
      totalAdvanceAcrossBatch += advanceCreditMinor;

      const existingCredit = (await tx.get<UnitCreditDoc>('unitCredits', alloc.unitId)) ?? {
        unitId: alloc.unitId,
        availableCreditMinor: 0,
        updatedAt: postedAt,
      };
      if (advanceCreditMinor > 0) {
        tx.set<UnitCreditDoc>('unitCredits', alloc.unitId, {
          unitId: alloc.unitId,
          availableCreditMinor: existingCredit.availableCreditMinor + advanceCreditMinor,
          updatedAt: postedAt,
        });
      }

      tx.set<UnitDoc>('units', alloc.unitId, {
        ...unit,
        unpaidChargesMinor: Math.max(0, unit.unpaidChargesMinor - allocatedMinor),
        advanceCreditMinor: existingCredit.availableCreditMinor + advanceCreditMinor,
      });

      tx.set<PaymentTransactionDoc>('payments', paymentId, {
        paymentId,
        paymentBatchId: batchId,
        receiptNumber,
        receiptSeq: seq,
        fiscalYear,
        unitId: alloc.unitId,
        payerUid: submission.submittedByUid,
        submissionId: submission.submissionId,
        destinationAccountId: submission.targetAccountId,
        amountMinor: alloc.claimedMinor,
        allocatedMinor,
        advanceCreditMinor,
        paymentDate: submission.transferDate,
        postedAt,
        postedByUid: auth.member.globalUid,
        idempotencyKey: `${input.idempotencyKey}_${alloc.unitId}`,
        reversalStatus: 'none',
      });

      paymentIds.push(paymentId);
      receiptNumbers.push(receiptNumber);
    }

    // Persist monotonic counter (never decremented!)
    tx.set<ReceiptCounterDoc>('counters', counterId, {
      ...counter,
      nextSeq: currentSeq,
      updatedAt: postedAt,
    });

    // Update financial accounts (1010/1020, 1200, 2100)
    const destAccId = submission.targetAccountId === 'cash' ? '1010' : '1020';
    const destAcc = (await tx.get<FinancialAccountDoc>('financialAccounts', destAccId)) ?? {
      accountId: destAccId,
      code: destAccId,
      category: submission.targetAccountId,
      balanceMinor: 0,
      isActive: true,
    };
    tx.set<FinancialAccountDoc>('financialAccounts', destAccId, {
      ...destAcc,
      balanceMinor: destAcc.balanceMinor + submission.totalClaimedMinor,
    });

    const lines: LedgerLine[] = [
      { accountId: destAccId, debitMinor: submission.totalClaimedMinor, creditMinor: 0 },
    ];
    if (totalAllocatedAcrossBatch > 0) {
      lines.push({ accountId: '1200', debitMinor: 0, creditMinor: totalAllocatedAcrossBatch });
      const acc1200 = (await tx.get<FinancialAccountDoc>('financialAccounts', '1200')) ?? {
        accountId: '1200',
        code: '1200',
        category: 'receivable',
        balanceMinor: 0,
        isActive: true,
      };
      tx.set<FinancialAccountDoc>('financialAccounts', '1200', {
        ...acc1200,
        balanceMinor: acc1200.balanceMinor - totalAllocatedAcrossBatch,
      });
    }
    if (totalAdvanceAcrossBatch > 0) {
      lines.push({ accountId: '2100', debitMinor: 0, creditMinor: totalAdvanceAcrossBatch });
      const acc2100 = (await tx.get<FinancialAccountDoc>('financialAccounts', '2100')) ?? {
        accountId: '2100',
        code: '2100',
        category: 'liability',
        balanceMinor: 0,
        isActive: true,
      };
      tx.set<FinancialAccountDoc>('financialAccounts', '2100', {
        ...acc2100,
        balanceMinor: acc2100.balanceMinor + totalAdvanceAcrossBatch,
      });
    }

    appendLedgerEntry(tx, {
      transactionType: 'payment',
      postingDate: input.postingDate,
      actorUid: auth.member.globalUid,
      description: `Approved payment submission ${submission.submissionId} (${receiptNumbers.join(', ')})`,
      lines,
      idempotencyKey: input.idempotencyKey,
    });

    tx.set<PaymentSubmissionDoc>('paymentSubmissions', submission.submissionId, {
      ...submission,
      status: 'approved',
      reviewedByUid: auth.member.globalUid,
      reviewedAt: postedAt,
      resultingPaymentIds: paymentIds,
    });

    const response = { paymentIds, receiptNumbers };
    tx.set<IdempotencyRecordDoc>('idempotencyKeys', input.idempotencyKey, {
      key: input.idempotencyKey,
      operation: 'approvePaymentSubmission',
      status: 'completed',
      response,
      createdAt: postedAt,
    });
    appendAudit(tx, auth.member, 'PAYMENT_APPROVED', 'paymentSubmissions', submission.submissionId, {
      idempotencyKey: input.idempotencyKey,
      metadata: response,
    });

    return { ok: true, data: response };
  });
}

/**
 * Immutable Payment Reversal (E-04 §3.2):
 * - Preserves original payment & monotonic receipt counter (never reuses numbers)
 * - Blocks cash overdraft on reversal
 * - Reopens settled charges and cascades excess advance_credit allocations LIFO
 */
export async function executeReversePayment(
  store: TransactionalStore,
  input: {
    actorUid: string;
    paymentId: string;
    reason: string;
    postingDate: string;
    idempotencyKey: string;
  }
): Promise<LedgerActionResult<{ reversalRef: string; reopenedMinor: number }>> {
  return store.runTransaction(async (tx) => {
    const idem = await tx.get<IdempotencyRecordDoc>('idempotencyKeys', input.idempotencyKey);
    if (idem) {
      return {
        ok: true,
        replayed: true,
        data: idem.response as { reversalRef: string; reopenedMinor: number },
      };
    }

    const auth = await requireActiveMember(tx, input.actorUid, FINANCE_ROLES);
    if (!auth.ok) return { ok: false, code: auth.code, error: auth.error };

    if (!input.reason || input.reason.trim().length < 5) {
      return { ok: false, code: 'REASON_REQUIRED', error: 'Reversal reason must be at least 5 characters.' };
    }

    const periodCheck = await assertPeriodOpen(tx, input.postingDate);
    if (!periodCheck.ok) return { ok: false, code: periodCheck.code, error: periodCheck.error };

    const payment = await tx.get<PaymentTransactionDoc>('payments', input.paymentId);
    if (!payment) return { ok: false, code: 'PAYMENT_NOT_FOUND', error: 'Payment not found.' };
    if (payment.reversalStatus === 'reversed') {
      return { ok: false, code: 'ALREADY_REVERSED', error: 'Payment is already reversed.' };
    }

    const destAccId = payment.destinationAccountId === 'cash' ? '1010' : '1020';
    const destAcc = await tx.get<FinancialAccountDoc>('financialAccounts', destAccId);
    if (payment.destinationAccountId === 'cash' && (!destAcc || destAcc.balanceMinor < payment.amountMinor)) {
      return {
        ok: false,
        code: 'REVERSAL_OVERDRAFT_BLOCKED',
        error: 'Reversing this cash receipt would drive physical cash negative.',
      };
    }

    const now = nowIso();
    const reversalRef = `REV-${payment.receiptNumber}`;
    let reopenedMinor = 0;

    // 1. Reverse direct allocations from this payment
    const directAllocs = await tx.list<PaymentAllocationDoc>(
      'paymentAllocations',
      (a) => a.paymentId === payment.paymentId && !a.isReversed
    );
    for (const a of directAllocs) {
      const chg = await tx.get<UnitChargeDoc>('unitCharges', a.chargeId);
      if (chg) {
        const nextPaid = Math.max(0, chg.paidMinor - a.amountMinor);
        const nextRem = chg.amountMinor - nextPaid;
        tx.set<UnitChargeDoc>('unitCharges', chg.chargeId, {
          ...chg,
          paidMinor: nextPaid,
          remainingMinor: nextRem,
          status: nextPaid === 0 ? 'unpaid' : 'partially_paid',
        });
        reopenedMinor += a.amountMinor;
      }
      tx.set<PaymentAllocationDoc>('paymentAllocations', a.allocationId, {
        ...a,
        isReversed: true,
      });
    }

    // 2. Reverse advance credit portion (cascading LIFO over advance_credit allocations if credit was already consumed)
    const unitCredit = (await tx.get<UnitCreditDoc>('unitCredits', payment.unitId)) ?? {
      unitId: payment.unitId,
      availableCreditMinor: 0,
      updatedAt: now,
    };
    let creditTakenFromAvailable = Math.min(unitCredit.availableCreditMinor, payment.advanceCreditMinor);
    let shortfallToCascade = payment.advanceCreditMinor - creditTakenFromAvailable;
    const nextAvailableCredit = unitCredit.availableCreditMinor - creditTakenFromAvailable;

    if (shortfallToCascade > 0) {
      const advAllocs = (
        await tx.list<PaymentAllocationDoc>(
          'paymentAllocations',
          (a) => a.unitId === payment.unitId && a.source === 'advance_credit' && !a.isReversed
        )
      ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      for (const adv of advAllocs) {
        if (shortfallToCascade <= 0) break;
        const unwind = Math.min(shortfallToCascade, adv.amountMinor);
        const chg = await tx.get<UnitChargeDoc>('unitCharges', adv.chargeId);
        if (chg) {
          const nextPaid = Math.max(0, chg.paidMinor - unwind);
          const nextRem = chg.amountMinor - nextPaid;
          tx.set<UnitChargeDoc>('unitCharges', chg.chargeId, {
            ...chg,
            paidMinor: nextPaid,
            remainingMinor: nextRem,
            status: nextPaid === 0 ? 'unpaid' : 'partially_paid',
          });
          reopenedMinor += unwind;
        }
        if (unwind === adv.amountMinor) {
          tx.set<PaymentAllocationDoc>('paymentAllocations', adv.allocationId, { ...adv, isReversed: true });
        } else {
          tx.set<PaymentAllocationDoc>('paymentAllocations', adv.allocationId, {
            ...adv,
            amountMinor: adv.amountMinor - unwind,
          });
        }
        shortfallToCascade -= unwind;
      }
    }

    tx.set<UnitCreditDoc>('unitCredits', payment.unitId, {
      unitId: payment.unitId,
      availableCreditMinor: nextAvailableCredit,
      updatedAt: now,
    });

    const unit = await tx.get<UnitDoc>('units', payment.unitId);
    if (unit) {
      tx.set<UnitDoc>('units', payment.unitId, {
        ...unit,
        unpaidChargesMinor: unit.unpaidChargesMinor + reopenedMinor,
        advanceCreditMinor: nextAvailableCredit,
      });
    }

    if (destAcc) {
      tx.set<FinancialAccountDoc>('financialAccounts', destAccId, {
        ...destAcc,
        balanceMinor: destAcc.balanceMinor - payment.amountMinor,
      });
    }
    if (reopenedMinor > 0) {
      const acc1200 = await tx.get<FinancialAccountDoc>('financialAccounts', '1200');
      if (acc1200) {
        tx.set<FinancialAccountDoc>('financialAccounts', '1200', {
          ...acc1200,
          balanceMinor: acc1200.balanceMinor + reopenedMinor,
        });
      }
    }
    if (creditTakenFromAvailable > 0) {
      const acc2100 = await tx.get<FinancialAccountDoc>('financialAccounts', '2100');
      if (acc2100) {
        tx.set<FinancialAccountDoc>('financialAccounts', '2100', {
          ...acc2100,
          balanceMinor: acc2100.balanceMinor - creditTakenFromAvailable,
        });
      }
    }

    const lines: LedgerLine[] = [];
    if (reopenedMinor > 0) lines.push({ accountId: '1200', debitMinor: reopenedMinor, creditMinor: 0 });
    if (creditTakenFromAvailable > 0) {
      lines.push({ accountId: '2100', debitMinor: creditTakenFromAvailable, creditMinor: 0 });
    }
    lines.push({ accountId: destAccId, debitMinor: 0, creditMinor: payment.amountMinor });

    const led = appendLedgerEntry(tx, {
      transactionType: 'reversal',
      postingDate: input.postingDate,
      actorUid: auth.member.globalUid,
      description: `Reversal ${reversalRef}: ${input.reason.trim()}`,
      lines,
      idempotencyKey: input.idempotencyKey,
    });

    tx.set<PaymentTransactionDoc>('payments', payment.paymentId, {
      ...payment,
      reversalStatus: 'reversed',
      reversedByTransactionId: led.entryId,
      reversalReason: input.reason.trim(),
    });

    const response = { reversalRef, reopenedMinor };
    tx.set<IdempotencyRecordDoc>('idempotencyKeys', input.idempotencyKey, {
      key: input.idempotencyKey,
      operation: 'reversePayment',
      status: 'completed',
      response,
      createdAt: now,
    });
    appendAudit(tx, auth.member, 'PAYMENT_REVERSED', 'payments', payment.paymentId, {
      idempotencyKey: input.idempotencyKey,
      reason: input.reason.trim(),
      metadata: response,
    });

    return { ok: true, data: response };
  });
}

/**
 * Expense Creation + Dual-Control Queueing (EXP-002 server-side)
 */
export async function executePostExpense(
  store: TransactionalStore,
  input: {
    actorUid: string;
    category: string;
    description: string;
    amountMinor: number;
    paymentAccountId: 'cash' | 'bank' | 'reserve';
    incurredDate: string;
    idempotencyKey: string;
    authorizeBankOverdraft?: boolean;
    overdraftReason?: string;
  }
): Promise<LedgerActionResult<{ expenseId: string; status: ExpenseDoc['status'] }>> {
  return store.runTransaction(async (tx) => {
    const idem = await tx.get<IdempotencyRecordDoc>('idempotencyKeys', input.idempotencyKey);
    if (idem) {
      return {
        ok: true,
        replayed: true,
        data: idem.response as { expenseId: string; status: ExpenseDoc['status'] },
      };
    }

    const auth = await requireActiveMember(tx, input.actorUid);
    if (!auth.ok) return { ok: false, code: auth.code, error: auth.error };

    if (!['association_president', 'treasurer', 'manager'].includes(auth.member.role)) {
      return { ok: false, code: 'EXPENSE_ROLE_DENIED', error: 'Role cannot create building expenses.' };
    }

    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      return { ok: false, code: 'INVALID_AMOUNT', error: 'Expense amount must be a positive integer minor value.' };
    }

    const periodCheck = await assertPeriodOpen(tx, input.incurredDate);
    if (!periodCheck.ok) return { ok: false, code: periodCheck.code, error: periodCheck.error };

    const meta = await tx.get<TenantMetadataDoc>('system', 'metadata');
    if (!meta || meta.maintenanceMode) {
      return { ok: false, code: 'MAINTENANCE_MODE', error: 'Building is in maintenance freeze.' };
    }

    const requiresApproval =
      auth.member.role === 'manager' ||
      (meta.expenseApprovalPolicy.enabled &&
        input.amountMinor > meta.expenseApprovalPolicy.dualControlThresholdMinor);

    const now = nowIso();
    const expenseId = makeId('exp');

    if (requiresApproval) {
      tx.set<ExpenseDoc>('expenses', expenseId, {
        expenseId,
        category: input.category.trim(),
        description: input.description.trim(),
        amountMinor: input.amountMinor,
        paymentAccountId: input.paymentAccountId,
        incurredDate: input.incurredDate,
        status: 'pending_approval',
        createdByUid: auth.member.globalUid,
        createdByRole: auth.member.role,
        createdAt: now,
      });
      const response = { expenseId, status: 'pending_approval' as const };
      tx.set<IdempotencyRecordDoc>('idempotencyKeys', input.idempotencyKey, {
        key: input.idempotencyKey,
        operation: 'postExpense',
        status: 'completed',
        response,
        createdAt: now,
      });
      appendAudit(tx, auth.member, 'EXPENSE_QUEUED_FOR_APPROVAL', 'expenses', expenseId, {
        idempotencyKey: input.idempotencyKey,
        metadata: { amountMinor: input.amountMinor },
      });
      return { ok: true, data: response };
    }

    // Immediate posting: check overdraft guards
    const accId =
      input.paymentAccountId === 'cash'
        ? '1010'
        : input.paymentAccountId === 'bank'
          ? '1020'
          : '3020';
    const acc = await tx.get<FinancialAccountDoc>('financialAccounts', accId);
    const bal = acc?.balanceMinor ?? 0;

    if (bal < input.amountMinor) {
      if (input.paymentAccountId === 'cash') {
        return { ok: false, code: 'CASH_OVERDRAFT_BLOCKED', error: 'Physical cash cannot go negative.' };
      }
      if (input.paymentAccountId === 'reserve') {
        return { ok: false, code: 'RESERVE_OVERDRAFT_BLOCKED', error: 'Reserve fund cannot go negative.' };
      }
      if (meta.bankOverdraftPolicy === 'block') {
        return { ok: false, code: 'BANK_OVERDRAFT_BLOCKED', error: 'Bank overdraft is blocked by building policy.' };
      }
      if (!input.authorizeBankOverdraft || !input.overdraftReason || input.overdraftReason.trim().length < 5) {
        return { ok: false, code: 'BANK_OVERDRAFT_REQUIRES_AUTH', error: 'Explicit authorization and reason required.' };
      }
    }

    tx.set<FinancialAccountDoc>('financialAccounts', accId, {
      accountId: accId,
      code: accId,
      category: input.paymentAccountId,
      balanceMinor: bal - input.amountMinor,
      isActive: true,
    });

    tx.set<ExpenseDoc>('expenses', expenseId, {
      expenseId,
      category: input.category.trim(),
      description: input.description.trim(),
      amountMinor: input.amountMinor,
      paymentAccountId: input.paymentAccountId,
      incurredDate: input.incurredDate,
      status: 'posted_paid',
      createdByUid: auth.member.globalUid,
      createdByRole: auth.member.role,
      approvedByUid: auth.member.globalUid,
      approvedAt: now,
      createdAt: now,
    });

    appendLedgerEntry(tx, {
      transactionType: 'expense',
      postingDate: input.incurredDate,
      actorUid: auth.member.globalUid,
      description: `${input.category}: ${input.description}`,
      lines: [
        { accountId: '5010', debitMinor: input.amountMinor, creditMinor: 0 },
        { accountId: accId, debitMinor: 0, creditMinor: input.amountMinor },
      ],
      idempotencyKey: input.idempotencyKey,
    });

    const response = { expenseId, status: 'posted_paid' as const };
    tx.set<IdempotencyRecordDoc>('idempotencyKeys', input.idempotencyKey, {
      key: input.idempotencyKey,
      operation: 'postExpense',
      status: 'completed',
      response,
      createdAt: now,
    });
    appendAudit(tx, auth.member, 'EXPENSE_POSTED', 'expenses', expenseId, {
      idempotencyKey: input.idempotencyKey,
      reason: input.overdraftReason,
      metadata: { amountMinor: input.amountMinor, accountId: accId },
    });
    return { ok: true, data: response };
  });
}

/**
 * Dual-Control Pending Expense Approval (Strict approverUid !== createdByUid)
 */
export async function executeApprovePendingExpense(
  store: TransactionalStore,
  input: {
    actorUid: string;
    expenseId: string;
    idempotencyKey: string;
  }
): Promise<LedgerActionResult<{ expenseId: string; status: 'posted_paid' }>> {
  return store.runTransaction(async (tx) => {
    const idem = await tx.get<IdempotencyRecordDoc>('idempotencyKeys', input.idempotencyKey);
    if (idem) {
      return {
        ok: true,
        replayed: true,
        data: idem.response as { expenseId: string; status: 'posted_paid' },
      };
    }

    const auth = await requireActiveMember(tx, input.actorUid, DUAL_APPROVER_ROLES);
    if (!auth.ok) return { ok: false, code: 'APPROVER_ROLE_DENIED', error: auth.error };

    const expense = await tx.get<ExpenseDoc>('expenses', input.expenseId);
    if (!expense) return { ok: false, code: 'EXPENSE_NOT_FOUND', error: 'Expense not found.' };
    if (expense.status !== 'pending_approval') {
      return { ok: false, code: 'EXPENSE_NOT_PENDING', error: `Expense status is ${expense.status}.` };
    }
    if (expense.createdByUid === auth.member.globalUid) {
      return {
        ok: false,
        code: 'DUAL_CONTROL_VIOLATION',
        error: 'Creator cannot self-approve their own queued expense.',
      };
    }

    const periodCheck = await assertPeriodOpen(tx, expense.incurredDate);
    if (!periodCheck.ok) return { ok: false, code: periodCheck.code, error: periodCheck.error };

    const accId =
      expense.paymentAccountId === 'cash'
        ? '1010'
        : expense.paymentAccountId === 'bank'
          ? '1020'
          : '3020';
    const acc = await tx.get<FinancialAccountDoc>('financialAccounts', accId);
    const bal = acc?.balanceMinor ?? 0;

    if (bal < expense.amountMinor) {
      if (expense.paymentAccountId === 'cash') {
        return { ok: false, code: 'CASH_OVERDRAFT_BLOCKED', error: 'Insufficient cash at approval time.' };
      }
      if (expense.paymentAccountId === 'reserve') {
        return { ok: false, code: 'RESERVE_OVERDRAFT_BLOCKED', error: 'Insufficient reserve at approval time.' };
      }
      return { ok: false, code: 'BANK_OVERDRAFT_BLOCKED', error: 'Insufficient bank balance at approval time.' };
    }

    const now = nowIso();
    tx.set<FinancialAccountDoc>('financialAccounts', accId, {
      accountId: accId,
      code: accId,
      category: expense.paymentAccountId,
      balanceMinor: bal - expense.amountMinor,
      isActive: true,
    });

    tx.set<ExpenseDoc>('expenses', expense.expenseId, {
      ...expense,
      status: 'posted_paid',
      approvedByUid: auth.member.globalUid,
      approvedAt: now,
    });

    appendLedgerEntry(tx, {
      transactionType: 'expense',
      postingDate: expense.incurredDate,
      actorUid: auth.member.globalUid,
      description: `Dual-approved expense: ${expense.category} — ${expense.description}`,
      lines: [
        { accountId: '5010', debitMinor: expense.amountMinor, creditMinor: 0 },
        { accountId: accId, debitMinor: 0, creditMinor: expense.amountMinor },
      ],
      idempotencyKey: input.idempotencyKey,
    });

    const response = { expenseId: expense.expenseId, status: 'posted_paid' as const };
    tx.set<IdempotencyRecordDoc>('idempotencyKeys', input.idempotencyKey, {
      key: input.idempotencyKey,
      operation: 'approvePendingExpense',
      status: 'completed',
      response,
      createdAt: now,
    });
    appendAudit(tx, auth.member, 'EXPENSE_DUAL_APPROVED', 'expenses', expense.expenseId, {
      idempotencyKey: input.idempotencyKey,
      metadata: { createdByUid: expense.createdByUid, amountMinor: expense.amountMinor },
    });
    return { ok: true, data: response };
  });
}

/**
 * Close Fiscal Period (E-04 §6.3): blocks if pending expenses exist or Trial Balance fails.
 */
export async function executeCloseFiscalPeriod(
  store: TransactionalStore,
  input: { actorUid: string; periodId: string }
): Promise<LedgerActionResult<{ periodId: string; trialBalanceHash: string }>> {
  return store.runTransaction(async (tx) => {
    const auth = await requireActiveMember(tx, input.actorUid, FINANCE_ROLES);
    if (!auth.ok) return { ok: false, code: auth.code, error: auth.error };

    if (!/^\d{4}-\d{2}$/.test(input.periodId)) {
      return { ok: false, code: 'INVALID_PERIOD', error: 'Period must be YYYY-MM.' };
    }

    const pendingInPeriod = await tx.list<ExpenseDoc>(
      'expenses',
      (e) => e.status === 'pending_approval' && e.incurredDate.startsWith(input.periodId)
    );
    if (pendingInPeriod.length > 0) {
      return {
        ok: false,
        code: 'PENDING_ITEMS_IN_PERIOD',
        error: 'Resolve all pending expenses before closing fiscal period.',
      };
    }

    const entries = await tx.list<LedgerEntryDoc>('ledgerEntries');
    let totalDebit = 0;
    let totalCredit = 0;
    for (const e of entries) {
      for (const l of e.lines) {
        totalDebit += l.debitMinor;
        totalCredit += l.creditMinor;
      }
    }
    if (totalDebit !== totalCredit) {
      return { ok: false, code: 'TRIAL_BALANCE_MISMATCH', error: 'Trial balance is unbalanced.' };
    }

    const hash = crypto
      .createHash('sha256')
      .update(`${input.periodId}:${entries.length}:${totalDebit}:${totalCredit}`)
      .digest('hex');

    const now = nowIso();
    tx.set<FiscalPeriodDoc>('fiscalPeriods', input.periodId, {
      periodId: input.periodId,
      status: 'closed',
      closedAt: now,
      closedByUid: auth.member.globalUid,
      trialBalanceHash: hash,
    });
    appendAudit(tx, auth.member, 'FISCAL_PERIOD_CLOSED', 'fiscalPeriods', input.periodId, {
      metadata: { entries: entries.length, totalDebit, trialBalanceHash: hash },
    });

    return { ok: true, data: { periodId: input.periodId, trialBalanceHash: hash } };
  });
}

const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PRIVILEGED_INVITE_ROLES: TenantRole[] = ['association_president', 'treasurer', 'manager', 'auditor'];

function generateCrockfordCode(length = 10): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CROCKFORD_ALPHABET[bytes[i] % CROCKFORD_ALPHABET.length];
  }
  return out;
}

/**
 * One-time Owner Bootstrap Lock (initializes the very first association_president on a new building).
 * Fails closed permanently once system/metadata.ownerBootstrapLocked === true.
 */
export async function executeInitializeOwnerMembership(
  store: TransactionalStore,
  input: {
    globalUid: string;
    fullName: string;
    email?: string;
    currentIsoTime?: string;
  }
): Promise<LedgerActionResult<{ role: TenantRole; status: MemberStatus }>> {
  return store.runTransaction(async (tx) => {
    const meta = await tx.get<TenantMetadataDoc>('system', 'metadata');
    if (!meta) return { ok: false, code: 'METADATA_MISSING', error: 'Building metadata missing.' };
    if (meta.ownerBootstrapLocked) {
      return {
        ok: false,
        code: 'OWNER_BOOTSTRAP_LOCKED',
        error: 'Initial owner bootstrap has already been completed and permanently locked.',
      };
    }

    const existingPresidents = await tx.list<TenantMemberDoc>(
      'members',
      (m) => m.role === 'association_president' && m.status === 'active'
    );
    if (existingPresidents.length > 0) {
      return {
        ok: false,
        code: 'OWNER_ALREADY_EXISTS',
        error: 'An active association president already exists.',
      };
    }

    const now = input.currentIsoTime ?? nowIso();
    const president: TenantMemberDoc = {
      schemaVersion: 1,
      globalUid: input.globalUid,
      fullName: input.fullName.trim() || 'رئيس اتحاد الملاك',
      email: input.email,
      role: 'association_president',
      status: 'active',
      sessionEpoch: 1,
      permissions: {
        canViewBuildingLedgerSummary: true,
        canViewReserveFund: true,
        canSubmitPaymentProof: true,
        canApprovePayments: true,
        canManageUnitsAndMembers: true,
        canManageExpenses: true,
        canManageMaintenance: true,
      },
      updatedAt: now,
    };

    tx.set<TenantMemberDoc>('members', input.globalUid, president);
    tx.set<TenantMetadataDoc>('system', 'metadata', {
      ...meta,
      ownerBootstrapLocked: true,
    });
    appendAudit(tx, president, 'OWNER_BOOTSTRAP_COMPLETED', 'members', input.globalUid, {
      metadata: { locked: true },
    });

    return { ok: true, data: { role: 'association_president', status: 'active' } };
  });
}

/**
 * Create Member Invitation (E-02 §6 & E1-DEF-012)
 * Stores salted SHA-256 lookup in server-only `inviteLookup/{codeHash}` and non-secret metadata in `invites/{inviteId}`.
 * Enforces single-use (maxUses=1) and max 24h TTL for privileged roles.
 */
export async function executeCreateMemberInvite(
  store: TransactionalStore,
  input: {
    actorUid: string;
    intendedRole: TenantRole;
    unitIds: string[];
    maxUses?: number;
    ttlHours?: number;
    requiresAdminApproval?: boolean;
    currentIsoTime?: string;
  }
): Promise<LedgerActionResult<{ inviteId: string; plainCode: string; expiresAt: string }>> {
  return store.runTransaction(async (tx) => {
    const auth = await requireActiveMember(tx, input.actorUid, ['association_president', 'manager']);
    if (!auth.ok) return { ok: false, code: auth.code, error: auth.error };

    const meta = await tx.get<TenantMetadataDoc>('system', 'metadata');
    if (!meta) return { ok: false, code: 'METADATA_MISSING', error: 'Building metadata missing.' };

    const isPrivileged = PRIVILEGED_INVITE_ROLES.includes(input.intendedRole);
    if (isPrivileged && auth.member.role !== 'association_president') {
      return {
        ok: false,
        code: 'PRIVILEGED_INVITE_REQUIRES_PRESIDENT',
        error: 'Only association president may create privileged role invites.',
      };
    }

    const maxUses = isPrivileged ? 1 : Math.max(1, Math.min(25, Math.floor(input.maxUses ?? 1)));
    const maxTtlHours = isPrivileged ? 24 : 24 * 30;
    const ttlHours = Math.max(1, Math.min(maxTtlHours, Math.floor(input.ttlHours ?? (isPrivileged ? 24 : 168))));
    const nowDate = input.currentIsoTime ? new Date(input.currentIsoTime) : new Date();
    const now = nowDate.toISOString();
    const expiresAt = new Date(nowDate.getTime() + ttlHours * 3600 * 1000).toISOString();

    const plainCode = generateCrockfordCode(10);
    const codeHash = hashInviteCode(plainCode, meta.invitePepper);
    const inviteId = `INV-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    const fullDoc: InviteDoc = {
      inviteId,
      codeHash,
      intendedRole: input.intendedRole,
      unitIds: Array.from(new Set(input.unitIds)),
      maxUses,
      usedCount: 0,
      expiresAt,
      status: 'active',
      requiresAdminApproval: Boolean(input.requiresAdminApproval),
      createdByUid: auth.member.globalUid,
      createdAt: now,
    };

    // Server-only hash lookup (Firestore rules: allow read, write: if false)
    tx.set<InviteDoc>('inviteLookup', codeHash, fullDoc);
    // Admin-readable metadata WITHOUT codeHash (E1-DEF-012)
    tx.set<Omit<InviteDoc, 'codeHash'>>('invites', inviteId, {
      inviteId: fullDoc.inviteId,
      intendedRole: fullDoc.intendedRole,
      unitIds: fullDoc.unitIds,
      maxUses: fullDoc.maxUses,
      usedCount: fullDoc.usedCount,
      expiresAt: fullDoc.expiresAt,
      status: fullDoc.status,
      requiresAdminApproval: fullDoc.requiresAdminApproval,
      createdByUid: fullDoc.createdByUid,
      createdAt: fullDoc.createdAt,
    });

    appendAudit(tx, auth.member, 'INVITE_CREATED', 'invites', inviteId, {
      metadata: { intendedRole: input.intendedRole, maxUses, expiresAt, unitCount: fullDoc.unitIds.length },
    });

    return { ok: true, data: { inviteId, plainCode, expiresAt } };
  });
}

/**
 * Salted SHA-256 Invite Redemption (E-02 §6, hardened for E1-DEF-012 & E1-DEF-014)
 */
export async function executeRedeemMemberInvite(
  store: TransactionalStore,
  input: {
    globalUid: string;
    fullName: string;
    inviteCode: string;
    currentIsoTime?: string;
  }
): Promise<LedgerActionResult<{ role: TenantRole; status: MemberStatus }>> {
  return store.runTransaction(async (tx) => {
    const meta = await tx.get<TenantMetadataDoc>('system', 'metadata');
    if (!meta) return { ok: false, code: 'METADATA_MISSING', error: 'Building metadata missing.' };

    // E1-DEF-014 (CRITICAL): Block revoked/suspended member self-reinstatement via invite replay
    const existingMember = await tx.get<TenantMemberDoc>('members', input.globalUid);
    if (existingMember && (existingMember.status === 'revoked' || existingMember.status === 'suspended')) {
      return {
        ok: false,
        code: 'MEMBER_REVOKED_REENTRY_BLOCKED',
        error: 'Revoked or suspended members cannot self-reinstate via invitation code. Explicit president restoration is required.',
      };
    }

    const codeHash = hashInviteCode(input.inviteCode, meta.invitePepper);
    // E1-DEF-012: Server-only lookup collection aligned with firestore.blaze.rules
    const invite = await tx.get<InviteDoc>('inviteLookup', codeHash);
    if (!invite) {
      return { ok: false, code: 'INVITE_INVALID', error: 'Invalid invitation code.' };
    }
    const now = input.currentIsoTime ?? nowIso();
    if (invite.status !== 'active') {
      return { ok: false, code: 'INVITE_INACTIVE', error: `Invite is ${invite.status}.` };
    }
    if (now > invite.expiresAt) {
      return { ok: false, code: 'INVITE_EXPIRED', error: 'Invitation has expired.' };
    }
    if (invite.usedCount >= invite.maxUses) {
      return { ok: false, code: 'INVITE_EXHAUSTED', error: 'Invitation usage limit reached.' };
    }

    const memberStatus: MemberStatus = invite.requiresAdminApproval ? 'pending_approval' : 'active';
    const isTenant = invite.intendedRole === 'tenant';
    const member: TenantMemberDoc = {
      schemaVersion: 1,
      globalUid: input.globalUid,
      fullName: input.fullName.trim(),
      role: invite.intendedRole,
      status: memberStatus,
      sessionEpoch: existingMember ? existingMember.sessionEpoch + 1 : 1,
      permissions: {
        canViewBuildingLedgerSummary: !isTenant,
        canViewReserveFund: !isTenant,
        canSubmitPaymentProof: true,
        canApprovePayments: FINANCE_ROLES.includes(invite.intendedRole),
        canManageUnitsAndMembers: ['association_president', 'manager'].includes(invite.intendedRole),
        canManageExpenses: ['association_president', 'treasurer', 'manager'].includes(invite.intendedRole),
        canManageMaintenance: true,
      },
      updatedAt: now,
    };

    tx.set<TenantMemberDoc>('members', input.globalUid, member);
    for (const unitId of invite.unitIds) {
      tx.set<UnitAccessDoc>('unitAccess', `${unitId}_${input.globalUid}`, {
        unitId,
        memberUid: input.globalUid,
        accessType: isTenant ? 'tenant' : 'owner',
        shareBps: isTenant ? 0 : 10000,
        isActive: memberStatus === 'active',
        visibleLiabilityClasses: isTenant ? ['occupant_payable'] : ['occupant_payable', 'owner_only'],
      });
    }

    const nextUsed = invite.usedCount + 1;
    const nextStatus: InviteDoc['status'] = nextUsed >= invite.maxUses ? 'exhausted' : 'active';
    tx.set<InviteDoc>('inviteLookup', codeHash, {
      ...invite,
      usedCount: nextUsed,
      status: nextStatus,
    });
    tx.set<Omit<InviteDoc, 'codeHash'>>('invites', invite.inviteId, {
      inviteId: invite.inviteId,
      intendedRole: invite.intendedRole,
      unitIds: invite.unitIds,
      maxUses: invite.maxUses,
      usedCount: nextUsed,
      expiresAt: invite.expiresAt,
      status: nextStatus,
      requiresAdminApproval: invite.requiresAdminApproval,
      createdByUid: invite.createdByUid,
      createdAt: invite.createdAt,
    });

    appendAudit(tx, member, 'INVITE_REDEEMED', 'invites', invite.inviteId, {
      metadata: { role: invite.intendedRole, unitCount: invite.unitIds.length },
    });

    return { ok: true, data: { role: invite.intendedRole, status: memberStatus } };
  });
}

/**
 * 4-Layer Immediate Membership Revocation — Layer 1 Atomic State Flip (E-02 §7.2)
 */
export async function executeRevokeMemberAccess(
  store: TransactionalStore,
  input: {
    actorUid: string;
    targetUid: string;
    reason: string;
    onAfterCommitRevokeTokens?: (targetUid: string) => Promise<void>;
  }
): Promise<LedgerActionResult<{ targetUid: string; revokedUnitAccessCount: number }>> {
  const result = await store.runTransaction(async (tx) => {
    const auth = await requireActiveMember(tx, input.actorUid, ['association_president']);
    if (!auth.ok) return { ok: false as const, code: auth.code, error: auth.error };

    if (input.actorUid === input.targetUid) {
      return { ok: false as const, code: 'CANNOT_SELF_REVOKE', error: 'President cannot self-revoke without handover.' };
    }
    const target = await tx.get<TenantMemberDoc>('members', input.targetUid);
    if (!target) return { ok: false as const, code: 'MEMBER_NOT_FOUND', error: 'Target member not found.' };

    const now = nowIso();
    tx.set<TenantMemberDoc>('members', input.targetUid, {
      ...target,
      status: 'revoked',
      sessionEpoch: target.sessionEpoch + 1,
      revokedAt: now,
      revocationReason: input.reason.trim(),
      updatedAt: now,
    });

    const accessDocs = await tx.list<UnitAccessDoc>(
      'unitAccess',
      (a) => a.memberUid === input.targetUid && a.isActive
    );
    for (const a of accessDocs) {
      tx.set<UnitAccessDoc>('unitAccess', `${a.unitId}_${a.memberUid}`, {
        ...a,
        isActive: false,
      });
    }

    appendAudit(tx, auth.member, 'MEMBER_REVOKED', 'members', input.targetUid, {
      reason: input.reason.trim(),
      metadata: { revokedUnitAccessCount: accessDocs.length, sessionEpoch: target.sessionEpoch + 1 },
    });

    return {
      ok: true as const,
      data: { targetUid: input.targetUid, revokedUnitAccessCount: accessDocs.length },
    };
  });

  if (result.ok && input.onAfterCommitRevokeTokens) {
    await input.onAfterCommitRevokeTokens(input.targetUid);
  }
  return result;
}

/**
 * Budget CRUD (BUD-001 server-side)
 */
export async function executeUpsertBudgetLine(
  store: TransactionalStore,
  input: {
    actorUid: string;
    fiscalYear: string;
    category: string;
    plannedMinor: number;
  }
): Promise<LedgerActionResult<{ budgetId: string }>> {
  return store.runTransaction(async (tx) => {
    const auth = await requireActiveMember(tx, input.actorUid, FINANCE_ROLES);
    if (!auth.ok) return { ok: false, code: auth.code, error: auth.error };

    if (!/^\d{4}$/.test(input.fiscalYear)) {
      return { ok: false, code: 'INVALID_FISCAL_YEAR', error: 'Fiscal year must be 4 digits.' };
    }
    if (!Number.isSafeInteger(input.plannedMinor) || input.plannedMinor <= 0) {
      return { ok: false, code: 'INVALID_AMOUNT', error: 'Planned budget must be positive integer minor units.' };
    }
    const cat = input.category.trim();
    if (cat.length < 2) return { ok: false, code: 'INVALID_CATEGORY', error: 'Category name required.' };

    const budgetId = `bud_${input.fiscalYear}_${crypto.createHash('sha256').update(cat.toLowerCase()).digest('hex').slice(0, 12)}`;
    const now = nowIso();
    tx.set<BudgetLineDoc>('budgets', budgetId, {
      budgetId,
      fiscalYear: input.fiscalYear,
      category: cat,
      plannedMinor: input.plannedMinor,
      updatedByUid: auth.member.globalUid,
      updatedAt: now,
    });
    appendAudit(tx, auth.member, 'BUDGET_UPSERTED', 'budgets', budgetId, {
      metadata: { fiscalYear: input.fiscalYear, category: cat, plannedMinor: input.plannedMinor },
    });
    return { ok: true, data: { budgetId } };
  });
}
