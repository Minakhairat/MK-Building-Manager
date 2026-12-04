# MK Building Manager — Financial Domain Specification

**Document Status:** Phase 0 Financial Engineering Specification  
**Accounting Model:** Append-Only Double-Entry Fund & Unit Sub-Ledger  
**Precision Standard:** Exact Integer Minor Units (`amountMinor`) — Zero Floating-Point Currency Arithmetic  

---

## 1. Core Financial Integrity Principles

1. **Strict Immutability (Append-Only Ledger):** Approved financial transactions, posted charges, and ledger entries are **NEVER updated or deleted**. Any error (wrong amount, wrong unit, bounced check, duplicate manual entry) MUST be corrected solely via a compensating **Reversal / Adjustment Transaction** referencing the original `transactionId`.
2. **Payment Proof != Confirmed Payment:** Uploading a bank transfer screenshot, InstaPay receipt, or deposit slip creates a `PaymentSubmission` document (`status: 'submitted'`). It has **ZERO effect** on cash/bank balances, unit balances, or owner statements until an authorized Treasurer/Admin executes an atomic approval transaction.
3. **Exact Minor-Unit Arithmetic:** All monetary amounts are stored as signed 64-bit-safe integers in the currency's smallest unit (e.g., EGP piasters: `150000` = `1,500.00 EGP`; SAR halalas; KWD fils using currency exponent `decimals = 2` or `3`).
4. **Deterministic Trial Balance:** Every financial posting balances cleanly (`Sum(Debits) === Sum(Credits)`), and every expense allocation guarantees `Sum(UnitCharges) === TotalAllocatedAmount` via deterministic remainder distribution.
5. **Chronological Auditability:** Every state change writes an immutable `AuditLog` record containing `actorUid`, `actorRoleSnapshot`, `timestamp`, `action`, `targetEntity`, `previousState`, and `newState`.

---

## 2. Chart of Accounts & Fund Architecture

Each building defines its own Chart of Accounts (seeded with standard HOA defaults on onboarding):

| Account Code | Account Name (AR / EN) | Type | Normal Balance | Purpose |
|---|---|---|---|---|
| `1010` | الخزينة النقدية / Petty Cash Vault | Asset | Debit | Physical cash collected by building staff/treasurer |
| `1020` | الحساب البنكي الرئيسي / Main Bank Account | Asset | Debit | Association bank account(s) (1..N sub-accounts supported) |
| `1200` | ذمم الوحدات والملاك / Unit & Owner Receivables | Asset | Debit | Unpaid recurring and exceptional assessments owed by units/owners |
| `2100` | دفعات مقدمة وأرصدة دائنة / Advance Payments & Credits | Liability | Credit | Overpayments & prepayments held on behalf of a unit/owner |
| `3010` | صندوق التشغيل العام / Operating Fund Balance | Equity/Fund | Credit | General building operational surplus |
| `3020` | صندوق الصيانة والاحتياطي / Reserve & Maintenance Fund | Equity/Fund | Credit | Ring-fenced capital reserve (elevator, facade, major works) |
| `4010` | إيرادات الاشتراكات الدورية / Recurring Assessment Revenue | Revenue | Credit | Monthly/quarterly service fees |
| `4020` | إيرادات المطالبات الاستثنائية / Exceptional Assessment Revenue | Revenue | Credit | Special levies for capital projects |
| `4090` | فروقات التقريب / Rounding Variance | Revenue/Exp | Credit/Debit | Optional absorption if rounding policy chooses fund absorption (default allocates to units) |
| `5010..5090` | مصروفات المبنى / Building Expenses (Electricity, Water, Security, Elevator, Cleaning, Repairs) | Expense | Debit | Categorized building expenditures |

*Design Note:* Multiple physical Cash Drawers and Bank Accounts (`1021`, `1022`...) are modeled as distinct `FinancialAccount` entities under Asset `1010`/`1020`, each tracking its live reconciled balance.

---

## 3. Dual-Level Accounting: Unit Account vs Consolidated Owner Account

### 3.1 The Architectural Challenge
In real-world buildings:
- **Case A:** Owner Ali owns Apt 101 (100%), Shop S-1 (100%), and Garage G-02 (100%). He wants **one Consolidated Owner Statement** showing total owed across all 3 units, plus **individual Unit Statements** for each unit.
- **Case B:** Unit Apt 204 is co-owned by Mona (50% = `5,000 bps`) and Karim (50% = `5,000 bps`). Who owes the assessment? And what if Mona pays her 50% while Karim defaults?
- **Case C:** Unit Apt 302 is sold from Seller Tarek to Buyer Hany on `2026-07-01`. Tarek still owes Jan–Jun arrears; Hany owes Jul–Dec onward.
- **Case D:** Unit Apt 105 is rented to Tenant Sara. Sara pays the monthly `500 EGP` operating fee, while Owner Nabil owes the `5,000 EGP` elevator replacement special assessment.

### 3.2 Domain Resolution Model (Separating Accounting Primitives from Jurisdiction Policies)
To model Cases A–D cleanly without inventing local legal rules, **charges (`UnitCharge`) are anchored to a `Unit` + an `Assessment` + explicit `ObligationAssignments`**, while legal/bylaw rules remain explicitly configurable per building:

1. **Unit Sub-Ledger (`UnitStatement`):**
   - Aggregates every `UnitCharge`, `PaymentAllocation`, `CreditApplication`, and `Adjustment` tied to `unitId`.
   - Answers: *"What is the total financial status of Unit Apt 204?"*
2. **Co-Ownership & Liability Policy (Configurable Open Policy per Building/Bylaw):**
   - **Mode 1 — Proportional Split (`proportional_share`):** When an assessment generates a `1,000.00 EGP` charge on Apt 204 during an active ownership interval (`Mona: 5000 bps`, `Karim: 5000 bps`), the system records two `OwnerObligation` records (`500.00 EGP` for Mona, `500.00 EGP` for Karim) allocated deterministically via Hamilton rounding. Each co-owner's **Consolidated Owner Statement** reflects *only* their proportional share and payments.
   - **Mode 2 — Joint & Several (`joint_and_several`):** The full `1,000.00 EGP` unit charge appears on the Unit Statement and is linked to all active co-owners with a joint-liability indicator (explicitly excluded from double-counting in building-level receivable totals).
3. **Ownership Transfer & Arrears Cutoff (`arrearsTransferMode` — Jurisdiction-Dependent Open Policy):**
   - Closing Seller's `OwnershipInterval` (`validTo = '2026-06-30'`) and opening Buyer's (`validFrom = '2026-07-01'`) binds assessments with `effectivePeriod <= '2026-06-30'` to Seller and `'2026-07-01'+` to Buyer.
   - Whether prior unpaid arrears remain legally enforceable against the **Seller** (`seller_retains_arrears`) or follow the **Unit / Buyer** (`unit_carries_arrears`) is jurisdiction-dependent and explicitly configured per building (never assumed as universal law). Similarly, whether Reserve Fund (`3020`) equity is refundable on sale is building-bylaw defined (default: non-refundable unit-attached fund).
4. **Multi-Unit Consolidated Owner Statements & Lump-Sum Payments:**
   - Owners holding multiple units receive both per-unit statements and a **Consolidated Owner Statement** across all units/shares.
   - A single transfer (`PaymentSubmission`) can specify `unitAllocations` across 1..N units; on approval, the server posts atomic per-unit `PaymentAllocation` and `LedgerEntry` splits under one batch receipt/settlement.
   - Configurable **Multi-Unit Auto-Allocation Policy:** `explicit_selection` (default), `oldest_due_global` (FIFO across all owned units), or `proportional_across_units`.
5. **Tenant Charge Responsibility (`liabilityClass`):**
   - `'owner_only'` (e.g., Capital Reserve, Elevator Replacement) — invisible to tenant, billed to Owner(s).
   - `'occupant_payable'` (e.g., Monthly Security/Cleaning/Shared Water) — visible to active Tenant (if unit is leased and building enables tenant billing) AND tracked on the Unit Statement; payments made by the Tenant settle that `UnitCharge` directly.

---

## 4. Assessment & Expense Allocation Engine

### 4.1 Supported Allocation Policies
Every `AssessmentRun` (recurring or exceptional) computes exact per-unit amounts via a pure deterministic TypeScript function `allocateAssessment(input): AllocationResult`:

1. **`equal` (توزيع متساوٍ):** `totalMinor / includedUnits.length`.
2. **`area_sqm` (حسب المساحة بالمتر المربع):** Proportional to `unit.areaSqm` (stored as integer `areaCm2` or `areaMilliSqm` to avoid float drift).
3. **`ownership_weight` (حسب الحصة / الوزن النسبي):** Proportional to `unit.allocationWeight` (e.g., building bylaws share).
4. **`unit_type_multiplier` (حسب معامل نوع الوحدة):** Uses `unitType.defaultMultiplier` (e.g., Apartment = `1.0`, Shop = `1.5`, Office = `1.25`, Garage = `0.3`, Storage = `0.2`, Custom = configurable).
5. **`floor_tiered` (حسب الطابق / شرائح):** Weight curve by `unit.floorNumber` (e.g., elevator overhaul excludes Ground Floor `0`, weights floors `1..N` linearly or by custom tier map).
6. **`metered_consumption` (حسب قراءة العداد):** `(currentReading - previousReading) * unitRateMinor + optionalFixedFeeMinor`.
7. **`fixed_per_unit_type` (مبلغ ثابت لكل نوع وحدة):** E.g., All Apartments = `500 EGP`, All Shops = `900 EGP`, All Garages = `150 EGP`.
8. **`custom_override` (توزيع مخصص يدويًا):** Explicit per-unit minor amounts validated to match `totalTargetMinor` (or sum freely when generating non-pool fixed charges).

### 4.2 Deterministic Rounding Algorithm (Hamilton / Largest Remainder Method)
When allocating `T = 100,000` minor units (`1,000.00 EGP`) across 3 equal units:
1. Exact floor share per unit $i$: $q_i = \lfloor \frac{T \cdot w_i}{\sum w} \rfloor$ -> `33,333` each (`Sum = 99,999`).
2. Remainder $R = T - \sum q_i = 1$ minor unit.
3. Sort units by fractional remainder descending; tie-break deterministically by `unitCode` ascending (or rotating `assessmentIndex % N` across billing cycles so the same unit doesn't always absorb the extra 1 piaster!).
4. Distribute `1` minor unit to the top $R$ units -> `[33334, 33333, 33333]`, guaranteeing `Sum === 100,000`!

---

## 5. Payment Lifecycle, Partial Payments & Advance Credits

### 5.1 State Machine: Payment Submission vs Confirmed Payment

```
[Resident Uploads Proof]
          |
          v
  (submitted)  <--- ZERO impact on Ledger or Balances
          |
          |  [Treasurer opens review]
          v
  (under_review) <--- ZERO impact on Ledger or Balances
      /       \
 [Approve]   [Reject]
    |            |
    v            v
(approved)   (rejected + mandatory reason)
    |
    +--> ATOMIC TRANSACTION:
         1. Generate sequential Receipt # (e.g., RCP-2026-000142)
         2. Create immutable PaymentTransaction (channel, amountMinor, accountId)
         3. Create LedgerEntry: DEBIT Cash/Bank (accountId), CREDIT Unit/Owner
         4. Allocate against open UnitCharges (selected or FIFO oldest-due)
         5. Any remaining surplus -> CREDIT Unit/Owner AdvanceCredit balance (`2100`)
         6. Update cached summary projections (`unitBalance`, `accountBalance`)
         7. Write immutable AuditLog
```

### 5.2 Handling Partial Payments
- Suppose Unit A1 has Charge #1 (`500.00 EGP`, due Jan 1) and Charge #2 (`500.00 EGP`, due Feb 1).
- Owner pays `300.00 EGP` (partial payment).
- `PaymentAllocation` links `300.00 EGP` to Charge #1:
  - Charge #1: `amountMinor: 50000`, `paidMinor: 30000`, `remainingMinor: 20000`, `status: 'partially_paid'`.
  - Charge #2: `status: 'unpaid'`.
  - Unit A1 balance: `-700.00 EGP` (owed).

### 5.3 Handling Advance Payments & Credit Balances
- Owner pays `2,000.00 EGP` upfront for the year while only `500.00 EGP` is currently billed.
- `500.00 EGP` settles Charge #1 (`status: 'paid'`).
- Remaining `1,500.00 EGP` creates/increases `AdvanceCredit` (`creditBalanceMinor = 150000`) in account `2100`.
- When the next monthly assessment (`500.00 EGP`) is posted, the building's configured **Auto-Apply Credit Policy** (`auto_apply_on_charge` = true/false) automatically creates a `CreditApplication` ledger transfer (`DEBIT 2100 AdvanceCredits`, `CREDIT 1200 Receivables`), settling the new charge immediately with zero manual work!

### 5.4 Reversals & Adjustments
- **Never edit** an approved `PaymentTransaction` or posted `UnitCharge`.
- **Payment Reversal (e.g., Check Bounced / Duplicate Entry):**
  - Treasurer initiates `reversePayment(paymentId, reasonCode, notes)`.
  - Atomically creates a `ReversalTransaction` (`amountMinor: -originalAmount`), reverses `PaymentAllocation` records (reopening the affected `UnitCharge` back to `unpaid`/`partially_paid`), debits/credits the corresponding Cash/Bank account back, marks original payment `reversalStatus: 'reversed'` (while keeping original amounts intact), and records an `AuditLog`.
- **Assessment Waiver / Discount / Credit Memo:**
  - Modeled as an explicit `AdjustmentEntry` (`type: 'waiver' | 'discount' | 'penalty_correction'`) referencing the `unitChargeId`, reducing `remainingMinor` cleanly with full audit attribution.

---

## 6. Expense Management & Disbursement Controls

1. **Expense Recording:** Building Treasurer/Manager logs an expense (`vendorName`, `category`, `amountMinor`, `fundAccountId`, `paymentAccountId`, `incurredDate`, `voucherAttachmentRef`).
2. **Optional Dual-Control Approval:** Buildings can require a second approval (e.g., President approves expenses > `5,000 EGP`) before status transitions from `pending_approval` -> `posted_paid` and hits Cash/Bank balances.
3. **Linkage to Maintenance & Assessments:** An expense can optionally link to a `MaintenanceTicket` and/or serve as the basis for generating an `ExceptionalAssessment` to recover the cost from units.

---

## 7. Electronic Payment Gateway Boundary (Future Integration)

To keep Phase 2/3 electronic payments (Fawry, Paymob, Stripe, Moyasar, Mada) cleanly decoupled:
- Define a strict `PaymentGatewayAdapter` interface:
  - `createCheckoutIntent(unitChargeIds, amountMinor, currency, idempotencyKey)` -> returns redirect/iframe/reference token.
  - `verifyWebhookSignature(rawBody, headers)` -> cryptographic HMAC verification.
  - `parseSettlementEvent(payload)` -> normalized `{ gatewayTransactionId, amountMinor, feeMinor, status }`.
- **Crucial Data Sovereignty Rule:** Merchant keys belong to the **building's own gateway account** (encrypted per-building in Tenant/Platform secret vault if Platform relays webhooks) OR processed via Tenant Cloud Function (Blaze), and settlement posts into the exact same `approveAndPostPayment()` domain pipeline using `gatewayTransactionId` as the `idempotencyKey`.

---

## 8. Concurrency, Idempotency, Receipt Numbering & Trusted Execution Boundary

- **Mandatory Server-Side Execution for Preventive Integrity (`Phase 0.1.1`):**
  - Operations that mutate `/assessments`, `/unitCharges`, `/ownerObligations`, `/payments`, `/paymentAllocations`, `/unitCredits`, `/ledgerEntries`, `/counters`, or `/expenses` (posted) **cannot** have multi-line double-entry or batch allocation invariants enforced by Firestore Security Rules alone (`NOT FEASIBLE / UNSUPPORTED`).
  - Therefore, authoritative financial operations **strictly require Blaze Tenant Cloud Functions v2** with `allow write: if false;` on client SDK access to posted financial collections.
  - **Spark Non-Production Financial Mode:** Spark-only projects (lacking Cloud Functions) **cannot** post assessments, approve payments, issue final receipts, mutate ledger entries, or record reversals/expenses. Only non-authoritative draft/preview calculations and non-financial setup are permitted on Spark.
- Every financial commit requires:
  1. `idempotencyKey` (UUIDv4 checked against `/idempotencyKeys/{key}` inside the atomic Firestore transaction).
  2. Monotonic sequence counter `/counters/receipts_{fiscalYear}` incremented exclusively inside the online server transaction (`RCP-2026-000001`).
  3. Server-assigned `postedAt: serverTimestamp()` (never trusting client device clock).
