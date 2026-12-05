# E-04 — MK Building Manager: Financial Backend & Ledger Specification

**Document ID:** `E-04`  
**Program Phase:** Phase E — Production Architecture & Security Design (**Architecture-Only / ZERO Cloud Execution**)  
**Date:** 2026-12-05  
**Extends & Reconciles:** `FINANCIAL_DOMAIN_SPECIFICATION.md`, `DATA_MODEL.md`, Phase C & Phase D Verified Accounting Semantics + Mandatory Technical Decisions #4, #5, #6  

---

## 1. Core Architectural Mandate: Server-Authoritative Finance (`BD-17`–`BD-19`)

**Verified Platform Constraint `[VERIFIED BY OFFICIAL DOCUMENTATION]`:**  
Firestore Security Rules cannot iterate unbounded arrays, verify multi-line double-entry sums across dynamic journal entries, execute Hamilton allocation, enforce atomic cross-collection FIFO payment settlement, or run `> 10` `get()`/`exists()` calls per single-document write (`https://firebase.google.com/docs/firestore/quotas#security_rules`, accessed `2026-12-05`).

**Non-Negotiable Enforcement Rule:**
1. **Client-side validation and Firestore Security Rules alone are NEVER sufficient for financial integrity.**
2. Every authoritative financial collection (`/assessments`, `/unitCharges`, `/ownerObligations`, `/payments`, `/paymentAllocations`, `/unitCredits`, `/ledgerEntries`, `/expenses` [posted], `/budgets`, `/fiscalPeriods`, `/counters`, `/idempotencyKeys`, `/auditLogs`) sets **`allow write: if false;`** in Firestore Security Rules.
3. All financial state transitions execute **exclusively inside Blaze Tenant Cloud Functions v2** using the Firebase Admin SDK inside atomic Firestore transactions.
4. On Spark (no Cloud Functions), posted financial mutations remain **hard-locked** (`BD-18`).

---

## 2. Monetary Representation & Double-Entry Accounting Model

### 2.1 Exact Integer Minor-Unit Representation
- Every monetary field is stored as a **safe integer (`Number.isSafeInteger`)** in the currency's minor unit (`amountMinor`, e.g., EGP piasters: `100.75 EGP = 10075`; SAR halalas; KWD fils via `currencyDecimals`).
- Input parsing strictly rejects `NaN`, `Infinity`, scientific notation, `> currencyDecimals` decimal digits, and non-positive values (`<= 0`) on ordinary postings (`DEF-ACC-002` standard carried from Phase C).
- Floating-point arithmetic is **prohibited** in authoritative calculations; allocation division uses `BigInt` exact integer math.

### 2.2 Canonical Chart of Accounts & Journal Entry Templates
Every posted financial transaction MUST write an immutable `/ledgerEntries/{entryId}` whose lines strictly satisfy:
$$\sum_{i} \text{lines}[i].\text{debitMinor} \equiv \sum_{i} \text{lines}[i].\text{creditMinor} > 0$$
with `debitMinor >= 0`, `creditMinor >= 0`, and `(debitMinor > 0) XOR (creditMinor > 0)` per line.

| Event / Command | Debit Line(s) | Credit Line(s) |
|---|---|---|
| **Post Assessment Run (Recurring / Exceptional)** | `1200` Unit Receivables (per `unitId`) | `4010` Recurring Revenue or `4020` Exceptional Revenue (or `3020` Reserve Levy) |
| **Auto-Apply Advance Credit on Assessment** | `2100` Advance Credits (`unitId`) | `1200` Unit Receivables (`unitId`) |
| **Approve Payment Submission / Manual Payment** | `1010` Cash or `1020` Bank (`destinationAccountId`) | `1200` Unit Receivables (allocated portion) + `2100` Advance Credits (surplus portion, if any) |
| **Reverse Approved Payment** | `1200` Unit Receivables (reopened charges) + `2100` Advance Credits (unallocated surplus reversed) | `1010` Cash or `1020` Bank (`destinationAccountId`) |
| **Post / Approve Operating Expense** | `50xx` Expense Category Account | `1010` Cash or `1020` Bank (`paymentAccountId`) |
| **Reverse Posted Expense** | `1010` Cash or `1020` Bank (`paymentAccountId`) | `50xx` Expense Category Account |
| **Post Misc Income** | `1010` Cash or `1020` Bank | `4030` Misc Building Income |
| **Waiver / Discount Adjustment on Charge** | `4080` Assessment Waivers / Contra-Revenue | `1200` Unit Receivables (`unitId`) |
| **Fiscal Year Closing Entry** | `40xx` Revenue Accounts (net credit balances) | `50xx` Expense Accounts + `3010` Operating Fund Balance (net surplus/deficit) |

### 2.3 Independent Gross Receivables (`1200`) vs Advance Credits (`2100`)
- For every unit: `unpaidChargesMinor = ∑ open unitCharges.remainingMinor` (`1200`), and `advanceCreditMinor = unitCredits/{unitId}.availableCreditMinor` (`2100`).
- **Invariant:** Building Gross Receivables = $\sum \text{unit.unpaidChargesMinor}$; Building Advance Credits = $\sum \text{unit.advanceCreditMinor}$. One unit's advance credit NEVER nets against or hides another unit's arrears (`DEF-ACC-008`).

---

## 3. Immutability, Reversals, Adjustments & Dual-Control Expenses

### 3.1 Append-Only Immutability
- Posted `assessments`, `unitCharges`, `payments`, `expenses` (`status: 'posted_paid'`), `ledgerEntries`, and `auditLogs` are **never updated in-place for financial values and never physically deleted**.
- Only explicit non-monetary lifecycle link fields set atomically by Cloud Functions during reversal (`reversalStatus: 'reversed'`, `reversedByTransactionId`, `reversedAt`) or charge settlement (`paidMinor`, `remainingMinor`, `status`) transition through strict server-side state machines.

### 3.2 Reversal & Adjustment Rules
- **Reversing a Posted Expense:** Requires `treasurer` or `association_president`, mandatory reason (`>= 5` chars), blocks reversing `pending_approval`/`rejected` or already-reversed entries, posts a compensating `LedgerEntry` (`reversesEntryId`), and preserves both original and reversal records.
- **Reversing an Approved Payment (`reversePayment`):**
  1. Checks fiscal period is `open` (closed period requires a current-period adjustment entry, never mutating closed-period totals).
  2. Checks destination account overdraft policy: **Cash (`1010`) and Reserve (`3020`) reversals that would drive balance `< 0` are unconditionally blocked (`REVERSAL_OVERDRAFT_BLOCKED`)**.
  3. Reverses all `paymentAllocations` tied to the payment (reopening settled `unitCharges` back to `unpaid`/`partially_paid`).
  4. **Advance-Credit Cascade Protection (Verified in Phase D `RCP-003F`):** If surplus from the original payment had already been auto-applied as `advance_credit` to later charges, the reversal transaction cascades LIFO across those `advance_credit` allocations so `unitAllocated <= unitNetPaid` always holds.
  5. Issues a distinct reversal reference (`REV-{originalReceiptNumber}`) without ever decrementing or reusing `counters/receipts_{year}.nextSeq`.

### 3.3 Expense Approval & Dual Control (`EXP-002` Server-Side)
- Configurable per building in `/system/metadata.expenseApprovalPolicy`: `{ enabled: boolean, dualControlThresholdMinor: number }`.
- **Creation Rules:**
  - `owner`, `tenant`, `auditor` -> **HARD DENIED (`EXPENSE_ROLE_DENIED`)**.
  - `manager` -> **Always queues** as `pending_approval` (zero cash/bank/budget impact).
  - `treasurer` / `association_president` -> Posts immediately (`posted_paid`) if `amountMinor <= dualControlThresholdMinor` (or policy disabled); queues as `pending_approval` if `amountMinor > dualControlThresholdMinor`.
- **Approval Rules (`approvePendingExpense`):**
  - Approver MUST hold `association_president` or `treasurer` AND **`approverUid !== expense.createdByUid`** (enforced strictly on `uid`, stronger than DEMO's role-only check!).
  - Re-validates cash/bank overdraft guard **at approval time** (in case cash was drained while expense was queued).
  - Rejection (`rejectPendingExpense`) requires reason `>= 5` chars and leaves balances untouched.
- **Overdraft Policy:**
  - Physical Cash (`1010`) and Reserve (`3020`): **Blocked unconditionally when balance would drop `< 0`**.
  - Bank (`1020`): Configurable (`block` default vs `warn_with_authorization` requiring `association_president` or `treasurer`, explicit authorization flag, mandatory reason, and `BANK_OVERDRAFT_AUTHORIZED` audit log).

---

## 4. Assessment Runs, Hamilton Allocation & Multi-Unit Payment Settlement

### 4.1 Assessment Run Idempotency & Firestore 500-Write Transaction Boundary (Mandatory Decisions #4, #6)
**Verified Platform Constraint `[VERIFIED BY OFFICIAL DOCUMENTATION]`:**  
A single Firestore transaction or batched write supports at most **500 document writes** and **10 MiB** payload, with a **60-second idle timeout** (`https://firebase.google.com/docs/firestore/manage-data/transactions`, `https://firebase.google.com/docs/firestore/quotas`, accessed `2026-12-05`).

- **Impact on Large Buildings:** Posting an assessment creates 1 `unitCharge` + 1..K `ownerObligations` + 1 `unit` projection update + optional `creditApplication` per unit (≈ 3–4 writes per unit).
  - **Buildings with `<= 100` units (~350–400 writes):** Execute inside **one atomic Firestore transaction** (`assessmentRunId` checked against `/idempotencyKeys/assess_{assessmentRunId}`).
  - **Large Compounds (`> 100` units, e.g., 101–2,000 units) `[ARCHITECTURAL PROPOSAL]`:** Use a **Deterministic Saga / Chunked Batch State Machine**:
    1. Transaction 0 locks `/idempotencyKeys/assess_{assessmentRunId}` and writes `/assessments/{assessmentId}` in `status: 'posting_in_progress'` containing the deterministic Hamilton allocation manifest (computed in full before any write).
    2. Deterministic chunks of `<= 80` units each execute idempotently using deterministic document IDs (`charge_{assessmentId}_{unitId}`, `obl_{assessmentId}_{unitId}_{ownerUid}`) so retries never double-create charges.
    3. Finalization transaction validates `postedUnitCount === expectedUnitCount` & `sum(postedMinor) === totalTargetMinor`, writes the summary `LedgerEntry`, and transitions `assessment.status = 'posted'`. Statements filter strictly on `assessment.status == 'posted'` (or unitCharge `postingState == 'posted'`) so partial in-flight runs are invisible until finalized.
- **Hamilton / Largest-Remainder Allocation (`BigInt`):**
  - Validates strictly positive finite `totalTargetMinor`, valid `areaMilliSqm > 0`, valid `ownershipShareBps` summing to `10000 ± 1` (`100% ± 0.01%`), and exact reconciliation for `custom_override` (zero-value charges are never emitted).
  - Tie-breaks deterministically by rotating `unitCode` offset `(building.completedAssessmentCount % eligibleUnits.length)` so no unit permanently bears remainder bias.

### 4.2 `PaymentSubmission` vs `PaymentTransaction`, Multi-Unit `unitAllocations` & FIFO
1. **Strict Separation:** Resident uploads proof -> creates `/paymentSubmissions/{subId}` (`status: 'submitted'`, **ZERO ledger impact**). Submissions with `1..3` units may be created via validated Firestore Rules (`<= 8` `get()/exists()` calls); portfolios with `4..50` units submit via `submitPaymentSubmission` Cloud Function.
2. **Concurrent Approval Protection (Mandatory Decision #6):**
   - Suppose two Treasurers click **Approve** on `sub-1` at the exact same millisecond, or one browser retries after a network timeout.
   - `approvePaymentSubmission(submissionId, idempotencyKey)` runs inside a single Firestore transaction:
     1. Reads `/idempotencyKeys/{idempotencyKey}` -> if `status == 'completed'`, returns the **exact previously committed response** (idempotent replay, zero duplicate writes).
     2. Reads `/paymentSubmissions/{submissionId}` -> if `status !== 'submitted' && status !== 'under_review'`, aborts immediately with `ALREADY_PROCESSED`.
     3. Firestore's **pessimistic server-side locking / optimistic concurrency control** guarantees that if two concurrent transactions read the same `paymentSubmission` document, only **one** commits; the second automatically retries inside Admin SDK, sees `status === 'approved'`, and aborts cleanly with `ALREADY_PROCESSED` (`[VERIFIED BY OFFICIAL DOCUMENTATION]`, `https://firebase.google.com/docs/firestore/manage-data/transactions`, accessed `2026-12-05`).
3. **Multi-Unit `unitAllocations` & FIFO Allocation:**
   - Inside the approval transaction, for each `{ unitId, claimedMinor, preferredChargeIds }` in `submission.unitAllocations`:
     - Allocates `claimedMinor` to `preferredChargeIds` (if valid and open) and then **FIFO** across open `unitCharges` ordered by `(dueDate ASC, createdAt ASC, chargeId ASC)`.
     - Creates immutable `PaymentAllocation` docs and updates `unitCharge.paidMinor`, `remainingMinor`, and `status` (`partially_paid` / `paid`).
     - Any unallocated remainder increases `/unitCredits/{unitId}.availableCreditMinor` (`2100 Advance Credits`).
     - Posts a balanced `LedgerEntry` (`DEBIT 1010/1020`, `CREDIT 1200` + `CREDIT 2100`) and updates `financialAccounts/{dest}.balanceMinor` and `units/{unitId}` projections.

---

## 5. Atomic Receipt Sequencing & Contention Analysis (Mandatory Decision #5)

- **Mechanism:** Each building maintains `/counters/receipts_{fiscalYear}` containing `{ prefix, padWidth, nextSeq, updatedAt }`.
- **Inside the Approval Transaction:** Read `counters/receipts_{YYYY}` -> allocate `seq = doc.nextSeq` -> write `nextSeq: seq + 1` -> format `{prefix}-{YYYY}-{pad(seq, padWidth)}` (e.g., `MK-2026-1009`).
- **Non-Reuse Guarantee:** `nextSeq` is strictly monotonic and is NEVER decremented on reversal, cancellation, or error.
- **Contention Reality (`[VERIFIED BY OFFICIAL DOCUMENTATION]`):**
  - Firestore recommends at most **~1 sustained write/second per single document** (`https://firebase.google.com/docs/firestore/quotas`, accessed `2026-12-05`).
  - For a residential building / HOA (typically 10–300 units, peaking at ~5–30 approvals/hour), a single per-building, per-year counter document experiences **< 0.01 writes/sec average**—well below the 1 write/sec ceiling—and Firestore Admin SDK transactions automatically retry up to 5 times on transient contention.
  - **Unresolved Edge Case (`[REQUIRES LIVE VALIDATION]`):** Burst approvals (e.g., 10 simultaneous gateway webhook settlements in 1 second on a 1,000-unit mega-compound) could trigger `ABORTED` contention errors. Mitigation if bursts occur: queue gateway webhook settlements through Cloud Tasks with `maxDispatchesPerSecond: 1` per building (`[ARCHITECTURAL PROPOSAL]`).
  - **Verification:** Live PoC `L3` concurrent approval stress test (5–10 parallel requests on the same building verifying zero duplicate receipt numbers and zero lost increments).

---

## 6. Trial Balance Invariants, Audit Logging & Fiscal Period Closing

### 6.1 Mandatory Accounting Invariants (Verified Continuously & Post-Restore)
1. **Per-Entry Balance:** $\forall e \in \text{ledgerEntries}: \sum e.\text{debitMinor} \equiv \sum e.\text{creditMinor}$.
2. **Global Trial Balance:** $\sum_{\text{all posted entries}} \text{debitMinor} \equiv \sum_{\text{all posted entries}} \text{creditMinor}$.
3. **Receivables Sub-Ledger Parity:** $\sum_{c \in \text{unitCharges}} c.\text{remainingMinor} \equiv \text{Account}(1200).\text{balanceMinor}$.
4. **Advance Credits Sub-Ledger Parity:** $\sum_{u \in \text{unitCredits}} u.\text{availableCreditMinor} \equiv \text{Account}(2100).\text{balanceMinor}$.
5. **Liquidity Identity:** $\text{Cash}(1010) + \text{Bank}(1020) + \text{Reserve}(3020) \equiv \text{OpeningLiquidity} + \text{NetCollections} + \text{NetMiscIncome} - \text{NetPostedExpenses}$.
6. **Receipt Monotonicity:** `counters/receipts_{YYYY}.nextSeq > max(payments[YYYY].receiptSeq)` and zero duplicate `receiptNumber` values.

### 6.2 Immutable Audit Logging
Every state-changing Cloud Function appends `/auditLogs/{logId}` inside the **same atomic transaction** as the financial write:
- `auditId`, `action`, `actorUid`, `actorRoleSnapshot`, `timestamp: serverTimestamp()`, `idempotencyKey`, `targetCollection`, `targetDocId`, `reason`, `beforeSnapshotHash`, `afterSnapshotHash`, `metadata`.
- Security Rules enforce `allow write: if false;` on `/auditLogs`—even `association_president` cannot alter or delete audit rows from the client.

### 6.3 Fiscal Period Closing (`[ARCHITECTURAL PROPOSAL]`)
- Collection `/fiscalPeriods/{YYYY-MM}` (and annual `/fiscalYears/{YYYY}`) tracks `status: 'open' | 'soft_closed' | 'closed'`, `closedAt`, `closedByUid`, `trialBalanceSnapshotHash`, `closingLedgerEntryId`.
- **Enforcement inside Every Financial Function:**
  - Before posting any assessment, payment, expense, or reversal with `postingDate` in period `P`, the function reads `/fiscalPeriods/{P}`.
  - If `status === 'closed'`, posting is **hard-rejected (`FISCAL_PERIOD_CLOSED`)**. Corrections to closed periods MUST be posted as prior-period adjustment entries dated in the **current open period** referencing the original closed-period transaction.
  - Closing a period requires `association_president` + `treasurer` sign-off (or explicit close workflow), zero `pending_approval` items dated inside that period, and passing all 6 Trial Balance invariants above.
