import crypto from 'crypto';
import type {
  ExpenseDoc,
  FinancialAccountDoc,
  LedgerEntryDoc,
  PaymentTransactionDoc,
  ReceiptCounterDoc,
  TenantMemberDoc,
  UnitChargeDoc,
  UnitCreditDoc,
} from '../firebase/functions/src/types';

/**
 * MK Building Manager — Clean-Room Restore 9-Point Integrity Verifier (E-06 §4)
 *
 * Cutover of Hub `buildings/{id}.tenantProjectId` to a restored project is
 * STRICTLY BLOCKED unless ALL 9 automated integrity checks pass with 0 failures.
 */

export interface StorageArtifactRef {
  path: string;
  sizeBytes: number;
  checksum: string;
}

export interface BackupSourceManifest {
  sourceProjectId: string;
  collectionCounts: Record<string, number>;
  canonicalLedgerSha256: string;
  storageArtifacts: StorageArtifactRef[];
  sourcePrincipals: string[]; // Source IAM principals / SAs that MUST NOT appear in target!
}

export interface RestoredTargetSnapshot {
  targetProjectId: string;
  collections: {
    ledgerEntries: LedgerEntryDoc[];
    payments: PaymentTransactionDoc[];
    unitCharges: UnitChargeDoc[];
    expenses: ExpenseDoc[];
    unitCredits: UnitCreditDoc[];
    financialAccounts: FinancialAccountDoc[];
    counters: ReceiptCounterDoc[];
    members: TenantMemberDoc[];
  };
  storageArtifacts: StorageArtifactRef[];
  targetIamPrincipals: string[];
  smokeChecks: {
    activeMemberAllowed: boolean;
    revokedMemberDeniedFirestore: boolean;
    revokedMemberDeniedStorage: boolean;
  };
}

export interface IntegrityCheckResult {
  checkNumber: number;
  name: string;
  passed: boolean;
  details: string;
}

export interface CleanRoomRestoreVerificationReport {
  cutoverApproved: boolean;
  passedCount: number;
  totalChecks: 9;
  checks: IntegrityCheckResult[];
}

export function computeCanonicalLedgerHash(data: {
  ledgerEntries: LedgerEntryDoc[];
  payments: PaymentTransactionDoc[];
  unitCharges: UnitChargeDoc[];
  expenses: ExpenseDoc[];
}): string {
  const canonical = {
    ledgerEntries: [...data.ledgerEntries].sort((a, b) => a.entryId.localeCompare(b.entryId)),
    payments: [...data.payments].sort((a, b) => a.paymentId.localeCompare(b.paymentId)),
    unitCharges: [...data.unitCharges].sort((a, b) => a.chargeId.localeCompare(b.chargeId)),
    expenses: [...data.expenses].sort((a, b) => a.expenseId.localeCompare(b.expenseId)),
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

export function verifyCleanRoomRestore(
  manifest: BackupSourceManifest,
  target: RestoredTargetSnapshot
): CleanRoomRestoreVerificationReport {
  const checks: IntegrityCheckResult[] = [];

  // Check 1: Collection Document Counts
  const actualCounts: Record<string, number> = {
    ledgerEntries: target.collections.ledgerEntries.length,
    payments: target.collections.payments.length,
    unitCharges: target.collections.unitCharges.length,
    expenses: target.collections.expenses.length,
    unitCredits: target.collections.unitCredits.length,
    financialAccounts: target.collections.financialAccounts.length,
    counters: target.collections.counters.length,
    members: target.collections.members.length,
  };
  const countDiffs: string[] = [];
  for (const [col, expected] of Object.entries(manifest.collectionCounts)) {
    const actual = actualCounts[col] ?? -1;
    if (actual !== expected) {
      countDiffs.push(`${col}: expected ${expected}, got ${actual}`);
    }
  }
  checks.push({
    checkNumber: 1,
    name: 'Collection Document Counts',
    passed: countDiffs.length === 0,
    details: countDiffs.length === 0 ? 'All collection counts match source manifest.' : countDiffs.join('; '),
  });

  // Check 2: Canonical Payload SHA-256
  const actualHash = computeCanonicalLedgerHash({
    ledgerEntries: target.collections.ledgerEntries,
    payments: target.collections.payments,
    unitCharges: target.collections.unitCharges,
    expenses: target.collections.expenses,
  });
  checks.push({
    checkNumber: 2,
    name: 'Canonical Payload SHA-256',
    passed: actualHash === manifest.canonicalLedgerSha256,
    details:
      actualHash === manifest.canonicalLedgerSha256
        ? `Matched SHA-256 ${actualHash.slice(0, 16)}...`
        : `Mismatch: expected ${manifest.canonicalLedgerSha256}, got ${actualHash}`,
  });

  // Check 3: Storage Object Parity
  const targetStorageMap = new Map(target.storageArtifacts.map((a) => [a.path, a]));
  const missingOrChangedStorage: string[] = [];
  for (const srcObj of manifest.storageArtifacts) {
    const tObj = targetStorageMap.get(srcObj.path);
    if (!tObj || tObj.sizeBytes !== srcObj.sizeBytes || tObj.checksum !== srcObj.checksum) {
      missingOrChangedStorage.push(srcObj.path);
    }
  }
  checks.push({
    checkNumber: 3,
    name: 'Storage Object Parity',
    passed: missingOrChangedStorage.length === 0,
    details:
      missingOrChangedStorage.length === 0
        ? `All ${manifest.storageArtifacts.length} Storage objects verified.`
        : `Missing/mismatched objects: ${missingOrChangedStorage.join(', ')}`,
  });

  // Check 4: Global Trial Balance (Sum Debits === Sum Credits)
  let totalDebit = 0;
  let totalCredit = 0;
  for (const entry of target.collections.ledgerEntries) {
    for (const line of entry.lines) {
      totalDebit += line.debitMinor;
      totalCredit += line.creditMinor;
    }
  }
  checks.push({
    checkNumber: 4,
    name: 'Global Trial Balance',
    passed: totalDebit === totalCredit && totalDebit >= 0,
    details: `debits=${totalDebit}, credits=${totalCredit}, diff=${totalDebit - totalCredit}`,
  });

  // Check 5: Receivables (1200) Sub-Ledger Parity
  const sumUnitRem = target.collections.unitCharges
    .filter((c) => c.postingState === 'posted')
    .reduce((s, c) => s + c.remainingMinor, 0);
  const acc1200 = target.collections.financialAccounts.find((a) => a.accountId === '1200')?.balanceMinor ?? 0;
  checks.push({
    checkNumber: 5,
    name: 'Receivables (1200) Parity',
    passed: sumUnitRem === acc1200,
    details: `sum(unitCharges.remainingMinor)=${sumUnitRem}, account(1200)=${acc1200}`,
  });

  // Check 6: Advance Credits (2100) Sub-Ledger Parity
  const sumUnitCredits = target.collections.unitCredits.reduce((s, c) => s + c.availableCreditMinor, 0);
  const acc2100 = target.collections.financialAccounts.find((a) => a.accountId === '2100')?.balanceMinor ?? 0;
  checks.push({
    checkNumber: 6,
    name: 'Advance Credits (2100) Parity',
    passed: sumUnitCredits === acc2100,
    details: `sum(unitCredits)=${sumUnitCredits}, account(2100)=${acc2100}`,
  });

  // Check 7: Receipt Counter Monotonicity & Zero Duplicate Receipt Numbers
  const seenReceipts = new Set<string>();
  let dupFound = false;
  const maxSeqByYear = new Map<string, number>();
  for (const p of target.collections.payments) {
    if (seenReceipts.has(p.receiptNumber)) dupFound = true;
    seenReceipts.add(p.receiptNumber);
    const prev = maxSeqByYear.get(p.fiscalYear) ?? 0;
    if (p.receiptSeq > prev) maxSeqByYear.set(p.fiscalYear, p.receiptSeq);
  }
  const counterErrors: string[] = [];
  if (dupFound) counterErrors.push('Duplicate receiptNumber detected');
  for (const [year, maxSeq] of maxSeqByYear.entries()) {
    const counter = target.collections.counters.find((c) => c.fiscalYear === year);
    if (!counter || counter.nextSeq <= maxSeq) {
      counterErrors.push(`Year ${year}: counter nextSeq=${counter?.nextSeq ?? 'missing'} <= maxSeq=${maxSeq}`);
    }
  }
  checks.push({
    checkNumber: 7,
    name: 'Receipt Counter Monotonicity',
    passed: counterErrors.length === 0,
    details: counterErrors.length === 0 ? 'All fiscal-year counters strictly > max issued receiptSeq.' : counterErrors.join('; '),
  });

  // Check 8: Zero Source IAM / Service-Account Leakage (ADR-018)
  const leakedPrincipals = target.targetIamPrincipals.filter(
    (p) =>
      manifest.sourcePrincipals.includes(p) ||
      p.includes(manifest.sourceProjectId)
  );
  checks.push({
    checkNumber: 8,
    name: 'Zero IAM / Credential Leakage',
    passed: target.targetProjectId !== manifest.sourceProjectId && leakedPrincipals.length === 0,
    details:
      leakedPrincipals.length === 0
        ? 'Target IAM contains zero source-project principals or service accounts.'
        : `LEAKED SOURCE PRINCIPALS: ${leakedPrincipals.join(', ')}`,
  });

  // Check 9: Live Access Smoke Test (Active ALLOW + Revoked DENY)
  const smokeOk =
    target.smokeChecks.activeMemberAllowed &&
    target.smokeChecks.revokedMemberDeniedFirestore &&
    target.smokeChecks.revokedMemberDeniedStorage;
  checks.push({
    checkNumber: 9,
    name: 'Live Access Smoke Test',
    passed: smokeOk,
    details: `activeAllowed=${target.smokeChecks.activeMemberAllowed}, revokedFsDenied=${target.smokeChecks.revokedMemberDeniedFirestore}, revokedStDenied=${target.smokeChecks.revokedMemberDeniedStorage}`,
  });

  const passedCount = checks.filter((c) => c.passed).length;
  return {
    cutoverApproved: passedCount === 9,
    passedCount,
    totalChecks: 9,
    checks,
  };
}
