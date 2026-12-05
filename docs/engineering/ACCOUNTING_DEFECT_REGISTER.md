# MK Building Manager — Accounting Defect Register & Regression Suite (Phase B & B.1 Reconciled — DEMO-Only)

**Document Status:** Phase B Defect Register — **Reconciled in Phase B.1** (Read-Only Audit — Zero Code Fixes Applied)  
**Original Verification Date:** 2026-12-05  
**Phase B.1 Reconciliation Date:** 2026-12-05  
**Scope:** Local In-Memory DEMO Prototype Only (`src/`)  
**Total Confirmed Defects:** **12** (4 preserved Phase A defects + 8 newly confirmed Phase B defects)

> **PRESERVATION RULE:** All 12 defects below remain **OPEN / UNFIXED** in the DEMO codebase in strict compliance with Phase B and Phase B.1 rules. Phase C repairs MUST NOT begin until the Phase B.1 exit gate and isolated DEMO target path are confirmed and approved.

---

## 1. Defect Summary Table

| Defect ID | Severity | Origin | Short Title | Linked Tests | Primary Code Location | Status |
|---|---|---|---|---|---|---|
| `DEF-ACC-001` | **Critical** | Phase A (Preserved) | Duplicate claim application (missing unique `assessmentRunId` operation idempotency) | `ALLOC-006` | `src/screens/AssessmentsAndTransactionsScreens.tsx:52-68`, `src/App.tsx:213-235` | **OPEN** |
| `DEF-ACC-002` | **High** | Phase A (Preserved) | Decimal precision loss (missing integer minor units) & silent negative/zero amount coercion | `ALLOC-007`, `EXP-004`, `EDGE-002` | `src/utils/calculations.ts:9-14,332-349`, `src/screens/AssessmentsAndTransactionsScreens.tsx:315,324` | **OPEN** |
| `DEF-ACC-003` | **High** | Phase A (Preserved) | Physical cash overdraft accepted & missing configurable bank overdraft policy | `BUD-002` | `src/screens/AssessmentsAndTransactionsScreens.tsx:305-334`, `src/utils/calculations.ts:45-122` | **OPEN** |
| `DEF-ACC-004` | **High** | Phase A (Preserved) | Receipt numbering inconsistency & non-persistent length-based sequence | `RCP-001` | `src/App.tsx:261-275`, `src/data/mockBuildings.ts` | **OPEN** |
| `DEF-ACC-005` | **High** | Phase B (New) | Custom allocation posts unreconciled totals, creates `0`-value charges, lacks draft mode, and breaks on building switch | `ALLOC-005`, `ALLOC-007` | `src/utils/calculations.ts:328-347`, `src/screens/AssessmentsAndTransactionsScreens.tsx:34-42` | **OPEN** |
| `DEF-ACC-006` | **High** | Phase B (New) | Missing/negative area, invalid ownership % sum, and `NaN` input silently fabricated or propagated | `ALLOC-007`, `EDGE-003`, `EDGE-004` | `src/utils/calculations.ts:349-355` | **OPEN** |
| `DEF-ACC-007` | **Critical** | Phase B (New) | In-place mutation of posted expenses/income violates append-only ledger immutability | `EXP-003` | `src/App.tsx:249-255`, `src/screens/AssessmentsAndTransactionsScreens.tsx:305-334` | **OPEN** |
| `DEF-ACC-008` | **High** | Phase B (New) | Building-level arrears netting bug (unit advance credits hide other units' unpaid arrears) | `STMT-004` | `src/utils/calculations.ts:211-212` | **OPEN** |
| `DEF-ACC-009` | **Medium** | Phase B (New) | Multi-month receipt period strings corrupt monthly trend chart buckets and labels | `STMT-005` | `src/utils/calculations.ts:253-305`, `src/data/mockBuildings.ts` | **OPEN** |
| `DEF-ACC-010` | **Medium** | Phase B (New) | Duplicate unit code accepted without building-scoped uniqueness validation | `EDGE-005` | `src/App.tsx:185-190`, `src/screens/UnitsAndOwnersScreens.tsx:66-86` | **OPEN** |
| `DEF-ACC-011` | **Low** | Phase B (New) | Largest-remainder tie-breaker permanently biases index `0` and rounds at whole-EGP granularity | `EDGE-006` | `src/utils/calculations.ts:360-370` | **OPEN** |
| `DEF-ACC-012` | **Low** | Phase B (New) | Hardcoded transaction dates (`2026-12-04`) and print modal clipping risk (`max-h-[85vh]`) | `RPT-002` | `src/App.tsx:221,273`, `src/screens/AssessmentsAndTransactionsScreens.tsx:308`, `src/screens/OperationsAndGovernanceScreens.tsx:614` | **OPEN** |

---

## 2. Preserved Phase A Defects — Formal Regression Test Cases

### `DEF-ACC-001` — Duplicate Claim Application (Critical)
- **Linked Test:** `ALLOC-006`
- **Data State:** Clean Building 1 (`INITIAL_BUILDINGS[0]`, `totalBilled = 101,700 EGP`, `54` charges).
- **Exact Reproduction Steps:**
  1. Reset DEMO state to clean Building 1 (`برج النيل السكني والإداري — المعادي`).
  2. Navigate to `assessments` (`المطالبات وتوزيع المصروفات`).
  3. Set `title = "مطالبة صيانة مصاعد مكررة"`, `period = "2026-12"`, `method = "equal"`, `totalAmountEgp = 9000`.
  4. Click `تطبيق المطالبة تجريبياً` once. Observe `totalBilled = 110,700 EGP` (+9 charges).
  5. Click `تطبيق المطالبة تجريبياً` a second time immediately with identical inputs.
- **Actual Result (Confirmed Failure):** Second click succeeds with no guard; 9 duplicate `ChargeItem` records are appended (`totalBilled = 119,700 EGP`); Unit `A-101` holds `2` duplicate charges from the same unguarded submission.
- **Expected Behavior *(Reconciled in Phase B.1)*:** Assign a unique **`assessmentRunId`** to every assessment creation operation and enforce operation-level idempotency so repeated execution/clicks of the **same** `assessmentRunId` never create duplicate charges. Do **NOT** treat identical `title` and `period` across distinct assessment runs as automatically duplicate business operations (separate legitimate assessments in the same period must remain supported).

### `DEF-ACC-002` — Decimal Precision Loss & Silent Negative/Zero Amount Coercion (High)
- **Linked Tests:** `ALLOC-007`, `EXP-004`, `EDGE-002`
- **Data State:** Clean Building 1 (`cash = 21,750 EGP`).
- **Exact Reproduction Steps:**
  1. **Allocation decimals:** Call `computeAllocationPreview(b1, 'equal', 1000.75, {})` and custom `{ 'u-a101': 100.49, 'u-a102': -250, 'u-a201': 200.51 }`.
  2. **Negative/zero expense via UI:** Open `income-expenses` (`الإيرادات والمصروفات`) -> `إضافة قيد مالي` -> submit `amountEgp = -500`, then repeat with `amountEgp = 0`.
  3. **Decimal expense display drift:** Submit cash expense `amountEgp = 125.75` and compare raw `computeAccountDetails(b1, 'cash').currentBalance` against `formatEgp(...)`.
- **Actual Result (Confirmed Failure):**
  - `1000.75` silently rounds to `1,001 EGP`; custom amounts silently become `100`, `0`, `201`.
  - Expense `-500` and `0` are silently coerced via `Math.max(1, Number(amountEgp) || 1)` into posted `1 EGP` expenses.
  - Expense `125.75` produces raw float cash `21,624.25` while `formatEgp` renders `21,624 ج.م` (`-0.25 EGP` display drift).
- **Expected Behavior *(Reconciled in Phase B.1)*:** Represent all internal financial values in **integer minor units (piasters)** (e.g., `100.75 EGP = 10,075 piasters`, per `FINANCIAL_DOMAIN_SPECIFICATION.md` §1.3) with explicitly defined rules for **input conversion, validation, rounding, allocation, storage, display formatting, and export formatting**. Prohibit floating-point arithmetic for authoritative financial postings. Strictly reject non-finite values (`NaN`, `Infinity`) and reject zero or negative amounts for ordinary postings (permitting negative/offsetting entries only in explicitly authorized reversal or adjustment workflows), never silently coercing to `1` or `0`.

### `DEF-ACC-003` — Physical Cash Overdraft Acceptance & Missing Bank Overdraft Policy (High)
- **Linked Test:** `BUD-002`
- **Data State:** Clean Building 1 (`cash = 21,750 EGP`, `totalLiquidity = 270,450 EGP`).
- **Exact Reproduction Steps:**
  1. Reset DEMO state to clean Building 1.
  2. Navigate to `income-expenses` -> `إضافة قيد مالي`.
  3. Select `type = "مصروف"`, `accountId = "cash"`, `amountEgp = 50000`, `description = "مصروف يتجاوز رصيد الصندوق"`.
  4. Submit form and inspect `accounts` (`الحسابات المالية`) and `dashboard`.
- **Actual Result (Confirmed Failure):** Expense posts with zero warning or block; `cash` drops to **`-28,250 EGP`** and `totalLiquidity` drops to `220,450 EGP`.
- **Expected Behavior *(Reconciled in Phase B.1)*:**
  - **Default Cash Policy (`cash` / `1010`):** Physical cash disbursements exceeding available cash MUST be **blocked** by default (physical cash cannot be negative).
  - **Bank Overdraft Policy (`bank` / `1020`):** Bank overdraft behavior MUST be **configurable** according to the building owner's approved accounting policy (do not hardcode a single bank overdraft behavior without an explicit business decision).
  - **Exception Control:** Any authorized overdraft exception must be permission-controlled and recorded in an immutable audit trail.

### `DEF-ACC-004` — Receipt Numbering Inconsistency & Non-Persistent Length-Based Sequence (High)
- **Linked Test:** `RCP-001`
- **Data State:** Clean Building 1 (26 seeded receipts `MK-2026-0701..MK-2026-1008`) and Clean Building 2 (4 seeded receipts `YZ-2026-101..YZ-2026-104`).
- **Exact Reproduction Steps:**
  1. On clean Building 1, navigate to `payments` and approve `sub-1`, then `sub-2`. Inspect generated `receiptNumber`.
  2. Switch to clean Building 2 (`كمبوند الياسمين`), navigate to `payments`, and approve `sz-1`. Inspect generated `receiptNumber`.
- **Actual Result (Confirmed Failure):**
  - Building 1 generates `MK-DEMO-1027` and `MK-DEMO-1028` (breaks seeded `MK-2026-xxxx` series).
  - Building 2 generates `MK-DEMO-1005` (overwrites Building 2's `YZ-2026-xxx` prefix with `MK-DEMO-`, omits fiscal year, diverges from spec `RCP-2026-000001`, and uses `1000 + b.receipts.length + 1` which breaks monotonicity and risks collision if any entry is removed or across fiscal years).
- **Expected Behavior *(Reconciled in Phase B.1)*:** Maintain a **persistent monotonic receipt sequence** scoped by **building and fiscal year**, preserving building-specific prefixes and fiscal-year formatting (e.g., `{buildingPrefix}-{fiscalYear}-{zeroPaddedSeq}`). Never derive the next receipt number from the current receipt record count (`receipts.length`), and never reuse an issued receipt number after deletion, cancellation, or reversal.

---

## 3. Newly Confirmed Phase B Defects

### `DEF-ACC-005` — Custom Allocation Target Mismatch, Zero-Value Charges, Missing Draft Flow & Building-Switch Bug (High)
- **Linked Tests:** `ALLOC-005`, `ALLOC-007`
- **Reproduction:**
  1. On clean Building 1, select `method = 'custom'` and fill only `u-a101 = 1000`, `u-a102 = 1500` (omitting 7 units) -> apply posts directly and creates **7 `ChargeItem` rows with `amountEgp: 0`**.
  2. Fill all 9 units with `5,000 EGP` (`45,000` vs `18,000` target) -> posts silently with no reconciliation against target total.
  3. Switch active building from Building 1 to Building 2 while `AssessmentsScreen` holds Building 1 unit IDs in `customAmounts` -> all Building 2 units evaluate to `0 EGP` (`sum = 0`).
- **Expected Behavior *(Reconciled in Phase B.1)*:**
  - Allow incomplete custom allocations to be saved as editable **drafts** prior to posting.
  - **Block posting** unless the sum of allocated amounts reconciles **exactly** to the target amount in integer minor units.
  - **Never create zero-value (`0`) charges** for units with `0` allocated amount.
  - Reset/synchronize custom allocation state whenever `building.id` or `building.units` changes so Building 1 unit IDs never leak into Building 2.

### `DEF-ACC-006` — Missing Area, Invalid Ownership % & `NaN` Allocation Input Silently Corrupted (High)
- **Linked Tests:** `ALLOC-007`, `EDGE-003`, `EDGE-004`
- **Reproduction:**
  1. Set `u-a101.areaSqm = 0` and `u-a102.areaSqm = -50`, run `area` allocation for `9,000 EGP` -> both units silently get `1 m²` and `8 EGP`.
  2. Set Building 2 `ownershipSharePct = [80, 60, 0, -10]` (sum `130%`), run `ownership` allocation for `10,000 EGP` -> `0%` and `-10%` silently get `0.1%` (`7 EGP` each) and shares renormalize silently.
  3. Pass `Number.NaN` as `totalAmountEgp` -> every unit receives `amountEgp: NaN`.
- **Expected Behavior:** Validate finite positive amounts (`Number.isFinite(totalAmount) && totalAmount > 0`), require strictly positive `areaSqm > 0` for area allocation, and require all `ownershipSharePct > 0` with total within approved tolerance of `100%` (`Math.abs(sum - 100) <= 0.01`) — rejecting invalid data instead of silently fabricating values.

### `DEF-ACC-007` — In-Place Mutation of Posted Expenses/Income Violates Append-Only Ledger Immutability (Critical)
- **Linked Test:** `EXP-003` *(Phase B.1 reconciliation: strictly separated from `EXP-002`, which tracks the missing expense approval & dual-control workflow as a `BLOCKED` unimplemented feature rather than an immutability defect.)*
- **Reproduction:** On clean Building 1, edit posted expense `ie-1` (`5,200 EGP` -> `100 EGP`) in `IncomeExpensesScreen`. Bank balance silently jumps `163,700 -> 168,800 EGP` (`+5,100 EGP`) with no reversal record or audit trail.
- **Expected Behavior:** Enforce append-only accounting (`FINANCIAL_DOMAIN_SPECIFICATION.md` §1.1): posted financial entries MUST be immutable (drafts may be edited only before posting). Corrections must be recorded via compensating reversal/adjustment transactions preserving the original entry, referencing the original transaction ID, and capturing mandatory reason, actor identity, timestamp, and audit record.

### `DEF-ACC-008` — Building-Level Arrears Netting Bug Under Unit Overpayment (High)
- **Linked Test:** `STMT-004`
- **Reproduction:** On clean Building 1 (`totalArrears = 19,450 EGP`), add a `15,000 EGP` advance payment receipt for already-settled Unit `A-102`. `computeBuildingSummary` returns `totalArrears = 4,450 EGP` (`Math.max(0, totalBilled - totalCollected)`), masking `15,000 EGP` of real debt owed by other units.
- **Expected Behavior *(Reconciled in Phase B.1)*:** Calculate receivables and advance credits independently:
  - **Gross Receivables (`1200`)** = `Sum of positive unit balances` (`∑ max(0, unitBalanceMinor)`).
  - **Advance Credits (`2100 Advance Credits` liability)** = `Sum of absolute values of negative unit balances` (`∑ max(0, -unitBalanceMinor)`).
  - One unit's advance credit must never net against or conceal another unit's arrears.

### `DEF-ACC-009` — Multi-Month Receipt Period Strings Corrupt Monthly Trends & Labels (Medium)
- **Linked Test:** `STMT-005`
- **Reproduction:** Inspect `computeMonthlyTrends(INITIAL_BUILDINGS[1])` (clean Building 2) or approve `sub-1` (`period: '2026-11 / 2026-12'`) on Building 1.
- **Actual Result:** Spawns invalid buckets with garbled Arabic labels `"10 / 2026 2026"` and `"11 / 2026 2026"`, distorting monthly collection bars and mixing billing-period receipts with cash-date expenses.
- **Expected Behavior:** Group monthly cashflow trends strictly by canonical `YYYY-MM` cash date (`r.issuedAt.slice(0, 7)`) or normalize/split multi-period references before aggregation.

### `DEF-ACC-010` — Duplicate Unit Code Accepted Without Validation (Medium)
- **Linked Test:** `EDGE-005`
- **Reproduction:** On clean Building 1, open `units` -> `إضافة وحدة` -> enter `code = "A-101"` and save. Second `A-101` is created (`count = 2`).
- **Expected Behavior:** Enforce case-insensitive trimmed uniqueness on `unit.code` within each building.

### `DEF-ACC-011` — Largest-Remainder Tie-Breaker Bias & Whole-EGP Granularity (Low)
- **Linked Test:** `EDGE-006`
- **Reproduction:** Allocate `100 EGP` equally across 3 units -> `[34, 33, 33]`, always charging index `0` (`V-01`) the extra `1 EGP`.
- **Expected Behavior:** Perform allocation in integer minor units (piasters) and apply deterministic `unitCode` / cycle-rotating tie-breaking (`FINANCIAL_DOMAIN_SPECIFICATION.md` §4.2).

### `DEF-ACC-012` — Hardcoded Transaction Dates (`2026-12-04`) & Modal Print Clipping Risk (Low)
- **Linked Test:** `RPT-002`
- **Reproduction:** Create an assessment, approve a payment, or log an expense -> all stamp hardcoded `'2026-12-04'`. In `ReportsCenterScreen` and `PaymentsScreen`, `window.print()` is triggered while displaying a `fixed inset-0 max-h-[85vh] overflow-y-auto` modal.
- **Expected Behavior:** Default to current date (or explicit user-selected date in DEMO) and add dedicated `@media print` rules removing `fixed`/`max-h`/`overflow` constraints on printable documents.

---

## 4. Recommended Phase C Repair Order (Reconciled in Phase B.1 — Pending Gate Acceptance)

1. **P0 — Critical Accounting Safety:**
   - Fix `DEF-ACC-002` (exact integer minor-unit / piaster arithmetic across input conversion, validation, rounding, allocation, storage, display, and export; strict finite positive validation; zero silent rounding or coercion).
   - Fix `DEF-ACC-001` (unique `assessmentRunId` per assessment creation operation; idempotent duplicate-run prevention while preserving legitimate separate assessments that share a title and period).
   - Fix `DEF-ACC-007` (prevent in-place editing of posted entries; preserve original entries; provide DEMO-labeled reversal/adjustment workflow with mandatory correction reason; keep separate from `EXP-002`).
2. **P1 — Allocation & Balance Integrity:**
   - Fix `DEF-ACC-003` (block physical cash overdrafts by default; support configurable bank overdraft policy per building owner's approved accounting policy with permission-controlled, auditable exceptions — do not hardcode bank policy without a business decision).
   - Fix `DEF-ACC-008` (calculate `Gross Receivables = Sum(positive unit balances)` and `Advance Credits (2100) = Sum(|negative unit balances|)` independently).
   - Fix `DEF-ACC-005` (support saving incomplete custom drafts; block posting unless reconciled exactly to target in minor units; never create `0`-value charges; synchronize state cleanly on building switch).
   - Fix `DEF-ACC-006` (strict finite positive amount validation, positive `areaSqm` validation, and ownership % validation within approved tolerance of `100%`; reject invalid data instead of fabricating values).
   - Fix `DEF-ACC-004` (persistent-style DEMO monotonic receipt counter scoped by building and fiscal year, preserving building prefixes and fiscal-year formatting, never using array length and never reusing issued numbers).
3. **P2 — Reporting & Data Hygiene:**
   - Fix `DEF-ACC-009` (canonical `YYYY-MM` keys for monthly trends; separate cash transaction dates from billing-period references).
   - Fix `DEF-ACC-010` (case-insensitive, trimmed, building-scoped unique `unit.code` validation).
   - Fix `DEF-ACC-011` (largest-remainder allocation in integer minor units with deterministic, fair tie-breaking and exact amount conservation).
   - Fix `DEF-ACC-012` (replace hardcoded `'2026-12-04'` dates and add clean `@media print` modal CSS; verify print behavior in a real browser where possible).
4. **P3 — Missing DEMO Capabilities (Out of Phase C Defect-Repair Scope Unless Explicitly Approved):**
   - Expense approval & dual-control workflow (`EXP-002`), Budget vs Actual (`BUD-001`), Charge-level `PaymentAllocation` & payment reversals (`RCP-003`), and real PDF/Excel/CSV export (`RPT-003`).

---

## 5. Phase B.1 Reconciliation Audit Log (2026-12-05)

- **Preserved Status:** All 12 defects (`DEF-ACC-001` through `DEF-ACC-012`) remain **`OPEN / UNFIXED`**; original Phase B reproduction steps and observed failures remain intact and traceable.
- **Reconciled Specifications:** Updated expected behavior definitions for `DEF-ACC-001` (`assessmentRunId`), `DEF-ACC-002` (integer minor-unit lifecycle), `DEF-ACC-003` (cash block vs owner-configurable bank overdraft policy), `DEF-ACC-004` (persistent monotonic building/fiscal-year receipt sequence with non-reuse), `DEF-ACC-005` (draft vs exact-reconciled posting & zero-charge prohibition), `DEF-ACC-007` (strict separation from missing `EXP-002` approval feature), and `DEF-ACC-008` (independent Gross Receivables & `2100 Advance Credits`).
- **Code Protection:** Zero application source files or config files modified in Phase B.1; Phase C has **NOT** started.

---

## 6. Phase C — DEMO Accounting Defect Repairs & Verification Addendum (2026-12-05)

**Phase C Target Workspace:** `/tmp/mk-building-manager-preview/` (isolated clone of `/app/applet/` created exclusively for Phase C repairs)  
**Protected Workspace Status:** `/app/applet/` (`23/23` files) **100% UNMODIFIED** (SHA-256 verified against `/tmp/mk-phase-c-protected-before.sha256`); `/tmp/mk-poc-sandbox/` does not exist and was never touched.  
**Cloud / External Services:** Zero Firebase, GCP, IAM, billing, or live deployment operations performed.  
**Phase C Automated Suite:** `/tmp/mk-building-manager-preview/tests/phase_c_regression.test.ts` (`26/26 PASS`, `0 FAIL`)  
**Phase C Raw Evidence:** `/tmp/mk-building-manager-preview/tests/phase_c_raw_evidence.json` (SHA-256: `46187bcc9e0e9fe21d87536308030de4df7dcbe12bc2ff54075cb88d1d00f707`)

> **NON-PRODUCTION & PROMOTION NOTICE:** All 12 defects below are **FIXED & VERIFIED (DEMO-ONLY)** inside `/tmp/mk-building-manager-preview/` only. Because `/app/applet/` was strictly protected during Phase C, those repairs have **NOT** yet been promoted into `/app/applet/`. Passing DEMO tests do **NOT** constitute backend, security, concurrency, Firestore rules, or production acceptance.

### 6.1 Phase C Before / After Defect Closure Matrix

| Defect ID | Phase B/B.1 Status | Phase C Status (`/tmp/mk-building-manager-preview/`) | Phase C Fix Summary | Verification Evidence |
|---|---|---|---|---|
| `DEF-ACC-001` | `OPEN` | **FIXED & VERIFIED (DEMO-ONLY)** | Added unique `assessmentRunId` per assessment operation (`generateAssessmentRunId`) enforced in `applyAssessmentRun` & UI double-submit guard + "بدء مطالبة جديدة" action; distinct runs sharing `(title, period)` remain supported. | `REG-001`, `E2E-001` (`PASS`) |
| `DEF-ACC-002` | `OPEN` | **FIXED & VERIFIED (DEMO-ONLY)** | Implemented integer minor-unit (piaster) lifecycle (`parseEgpToMinor`, `resolveAmountMinor`, `minorToEgp`, `formatMinorEgp`, `formatMinorExport`); rejects `0`, negatives, `NaN`, `Infinity`, and `> 2` decimals without silent clamping. | `REG-002`, `ALLOC-001..005`, `E2E-001..002` (`PASS`) |
| `DEF-ACC-003` | `OPEN` | **FIXED & VERIFIED (DEMO-ONLY)** | Physical cash (`cash`) & reserve (`reserve`) overdrafts unconditionally blocked (`CASH_OVERDRAFT_BLOCKED`, `RESERVE_OVERDRAFT_BLOCKED`); bank (`bank`) policy configurable in Settings (`block` default vs `warn_with_authorization` requiring authorized role `رئيس اتحاد الملاك` / `أمين الصندوق`, explicit authorization, mandatory reason, and audit event). | `REG-003`, `EXP-004B`, `E2E-002` (`PASS`) |
| `DEF-ACC-004` | `OPEN` | **FIXED & VERIFIED (DEMO-ONLY)** | Persistent per-building, per-fiscal-year monotonic counter (`receiptPrefix`, `receiptSeqPad`, `receiptSequences`) in `approvePaymentSubmission`; never uses `receipts.length`, never reuses numbers after deletion, handles fiscal year rollover (`MK-2027-0001`), preserves Building 2 prefix (`YZ-2026-105`). | `REG-004`, `E2E-001` (`PASS`) |
| `DEF-ACC-005` | `OPEN` | **FIXED & VERIFIED (DEMO-ONLY)** | `evaluateAllocation` + `saveCustomAllocationDraft` allow saving incomplete custom allocations as drafts without ledger mutation; posting blocks unless `varianceMinor === 0`; only `nonZeroRows` are posted (zero `0`-value charges); `useEffect` syncs state on `building.id` / unit roster changes. | `ALLOC-005`, `ALLOC-007` (`PASS`) |
| `DEF-ACC-006` | `OPEN` | **FIXED & VERIFIED (DEMO-ONLY)** | Rejects missing/zero/negative `areaSqm`, zero eligible units, non-finite/non-positive amounts, and `ownershipSharePct` sums outside `100% ± 0.01%` (`OWNERSHIP_SUM_TOLERANCE_PCT`). | `EDGE-004`, `EDGE-005`, `EDGE-006` (`PASS`) |
| `DEF-ACC-007` | `OPEN` | **FIXED & VERIFIED (DEMO-ONLY)** | Removed `handleUpdateIncomeExpense` and UI edit button on posted entries; `attemptEditPostedIncomeExpense()` returns `POSTED_ENTRY_IMMUTABLE`; added DEMO reversal/adjustment workflow (`reverseIncomeExpenseEntry`) preserving original entry, restoring account balances & netting expenses/misc income cleanly without cross-inflating totals, blocking double reversals and reversal-induced cash overdrafts. | `EXP-004`, `EXP-004B`, `E2E-002`, `DEF-ACC-012-STATIC` (`PASS`) |
| `DEF-ACC-008` | `OPEN` | **FIXED & VERIFIED (DEMO-ONLY)** | `computeBuildingSummary`, `computeUnitFinancials`, and `computeOwnerConsolidated` compute Gross Receivables (`1200`: `∑ max(0, unitBalanceMinor)`) and Advance Credits (`2100`: `∑ max(0, -unitBalanceMinor)`) independently; surfaced in Dashboard, Reports, and Statements. | `DEF-ACC-008-REG`, `STMT-001..003` (`PASS`) |
| `DEF-ACC-009` | `OPEN` | **FIXED & VERIFIED (DEMO-ONLY)** | `computeMonthlyTrends` strictly keys on canonical `YYYY-MM` and groups receipts by cash date (`r.issuedAt.slice(0, 7)`) instead of multi-month `r.period` strings. | `RPT-001`, `E2E-001` (`PASS`) |
| `DEF-ACC-010` | `OPEN` | **FIXED & VERIFIED (DEMO-ONLY)** | `addUnitToBuilding` & `updateUnitInBuilding` enforce case-insensitive trimmed unique `unit.code` per building (`DUPLICATE_UNIT_CODE`) and strict validation of area, ownership %, and monthly dues (removing silent clamping in `UnitsScreen`). | `EDGE-007` (`PASS`) |
| `DEF-ACC-011` | `OPEN` | **FIXED & VERIFIED (DEMO-ONLY)** | Implemented BigInt Hamilton / largest-remainder allocation in integer piasters with deterministic cycle-rotating `unitCode` tie-breaker (`assessmentRuns.length % n`), eliminating permanent index-0 bias. | `EDGE-008`, `ALLOC-001..004` (`PASS`) |
| `DEF-ACC-012` | `OPEN` | **FIXED & VERIFIED (STATIC / DEMO-ONLY; `RPT-002` Physical Print `NOT RUN`)** | Replaced all hardcoded `'2026-12-04'` operational dates with dynamic `getTodayIsoDate()` + user-selectable date inputs; added `@media print` CSS rules for `.print-modal-backdrop` and `.print-modal-content` in `src/index.css` and applied them in receipt & report preview modals. Physical browser print rendering remains `NOT RUN` in headless Linux. | `DEF-ACC-012-STATIC` (`PASS`); `RPT-002` (`NOT RUN`) |

### 6.2 Remaining Out-of-Scope / Unimplemented Capabilities (Unchanged)

- `EXP-002` (Expense approval & dual-control workflow) — remains **`BLOCKED`** (not implemented in DEMO).
- `BUD-001` (Planned vs actual budget & variance) — remains **`BLOCKED`** (not implemented in DEMO).
- `RCP-003` (Payment reversals & per-charge `PaymentAllocation`) — remains **`BLOCKED`** (not implemented in DEMO).
- `RPT-003` (Real downloadable PDF / Excel / CSV export) — remains **`BLOCKED`** (not implemented in DEMO).
- `RPT-002` (Physical browser print rendering) — remains **`NOT RUN`** (headless container limitation).
- `PROD-001` (Backend concurrency, Firestore rules, Auth, cloud persistence) — remains **`NOT APPLICABLE`**.

### 6.3 User-Approved Promotion into `/app/applet/` (2026-12-05)

- **Authorization:** User explicitly approved Option 1 (`موافق ، الاختيار الاول`) to promote all 12 verified Phase C DEMO repairs from `/tmp/mk-building-manager-preview/src/` into `/app/applet/src/` so they are active in the live preview and GitHub Pages build.
- **Post-Promotion Verification (`/app/applet/`):**
  - All 12 promoted source files verified byte-identical (SHA-256 matched 12/12 against `/tmp/mk-building-manager-preview/src/`).
  - Promoted automated suite (`tests/phase_c_regression.test.ts`, SHA-256: `c9812c32218bdcca75ea7513ae52c754af389d40410112b46b522f95efa5f435`): **`26 / 26 PASS` (`0 FAIL`)**; raw evidence at `/tmp/mk-accounting-phase-c-promoted/phase_c_promoted_evidence.json` (SHA-256: `a749152f75ac7d568b3070a42a508f462c0c0e58d8ab8ed81902b21ab4c4d383`).
  - `DEF-ACC-001` through `DEF-ACC-012` are now **`FIXED & VERIFIED (DEMO-ONLY — Promoted in /app/applet/)`**.
  - Scope boundary unchanged: DEMO / NON-PRODUCTION only; zero cloud/Firebase/production actions performed.

---

## 7. Phase D — Capability Closure & Defects Caught During Verification (2026-12-05)

**Scope:** DEMO-only implementation and verification of the 4 remaining DEMO accounting capabilities (`EXP-002`, `BUD-001`, `RCP-003`, `RPT-003A`) inside `/app/applet/` (zero Firebase/GCP/cloud actions).  
**Verification Evidence:** `tests/phase_c_regression.test.ts` (**`26/26 PASS`**) + `tests/phase_d_accounting.test.ts` (**`20/20 PASS`**) = **`46/46 PASS, 0 FAIL`**; raw evidence at `/tmp/mk-accounting-phase-d/phase_d_raw_evidence.json` (SHA-256: `4574dc83207523611ffc050b78038daf57492d0956b14db6f82396ede9dd87fc`).

### 7.1 Previously `BLOCKED` Capabilities Closure Status

| Capability ID | Description | Phase C Status | Phase D Status (DEMO-Only) | Verification Tests |
|---|---|---|---|---|
| `EXP-002` | Expense Approval & Dual-Control Workflow (`pending_approval` -> `posted_paid` / `rejected`) | `BLOCKED` | **IMPLEMENTED & VERIFIED (DEMO-ONLY)** | `EXP-002A` .. `EXP-002G` (`7/7 PASS`) |
| `BUD-001` | Budget Planning CRUD & Planned-vs-Actual Variance Engine | `BLOCKED` | **IMPLEMENTED & VERIFIED (DEMO-ONLY)** | `BUD-001A` .. `BUD-001D` (`4/4 PASS`) |
| `RCP-003` | Per-Charge FIFO `PaymentAllocation`, `AdvanceCredit (2100)` Auto-Apply Toggle & Immutable `reverseReceipt` | `BLOCKED` | **IMPLEMENTED & VERIFIED (DEMO-ONLY)** | `RCP-003A` .. `RCP-003F` (`6/6 PASS`) |
| `RPT-003A` | Real Downloadable UTF-8 BOM CSV & 4-Sheet Arabic RTL Excel SpreadsheetML (`.xls`) Export | `BLOCKED` | **IMPLEMENTED & VERIFIED (DEMO-ONLY)** | `RPT-003A-CSV`, `RPT-003A-INJECTION`, `RPT-003A-EXCEL` (`3/3 PASS`) |
| `RPT-003B` | Standalone Binary Arabic `.pdf` Export (outside `window.print()`) | `BLOCKED` | **`BLOCKED` (Honest Deferral)** | Not implemented; never marked `PASS` |
| `RPT-002` | Physical Browser Print Rendering | `NOT RUN` | **`NOT RUN`** | Headless container limitation |
| `PROD-001` | Backend Concurrency, Firestore Rules, Real Auth & Cloud Persistence | `NOT APPLICABLE` | **`NOT APPLICABLE`** | Out of DEMO scope; requires owner authorization |

### 7.2 Implementation Defects Caught & Fixed During Phase D Verification (Before Exit Gate)

In accordance with evidence-driven engineering integrity, the following 4 implementation defects were detected during Phase D automated testing and code review, fixed immediately, and re-verified to **`46/46 PASS`** + `0` TypeScript errors:

| Internal Catch ID | Area | Defect Caught During Phase D Testing | Root Fix Applied & Re-Verified |
|---|---|---|---|
| `PHD-CATCH-001` | `src/utils/accountingEngine.ts` (`RCP-003F`) | `reverseReceipt` compared only explicit `paymentAllocations` against post-reversal unit net paid (`unitNetPaidAfter`), ignoring `legacyPoolMinor` already absorbed by seeded legacy receipts — leaving excess `advance_credit` allocations un-cascaded on units with mixed legacy + new receipts. | Updated `reverseReceipt` to evaluate `computeUnitChargeLedger(tempBuilding, original.unitId).totalAllocatedMinor - unitNetPaidAfter` and cascade excess `advance_credit` allocations LIFO until `totalAllocatedMinor <= unitNetPaidAfter`. Re-verified in `RCP-003F` (`PASS`: `remMinor=245000 === finDueMinor=245000`). |
| `PHD-CATCH-002` | `src/utils/exporters.ts` (`RPT-003A-INJECTION`) | `escapeCsvCell(-1200.5)` treated a JavaScript `number` without explicit `isNumeric = true` as a text formula starting with `-` and prefixed `'`. | Updated `escapeCsvCell` with `const treatAsNumeric = isNumeric \|\| typeof value === 'number'` so negative JS numbers export cleanly (`-1200.5`) while formula-prefixed text strings (`=`, `+`, `-`, `@`) are strictly neutralized and RFC-4180 quoted. Re-verified in `RPT-003A-INJECTION` (`PASS`). |
| `PHD-CATCH-003` | `src/utils/exporters.ts` (`RPT-003A-EXCEL`) | Sheet 4 (`الميزانية مقابل الفعلي`) of the Excel SpreadsheetML `.xls` workbook omitted the `الإجمالي` summary row (`41500.00` planned / `34700.00` actual / `6800.00` variance). | Added the reconciled `الإجمالي` totals row to Sheet 4. Re-verified in `RPT-003A-EXCEL` (`PASS`). |
| `PHD-CATCH-004` | `FinancialAccountsAndStatementsScreens.tsx` & `OperationsAndGovernanceScreens.tsx` | 7 UI download button handlers invoked `triggerFileDownload(content, filename, mimeType)` with swapped `filename`/`content` arguments relative to `triggerFileDownload(filename, content, mimeType)`. | Corrected all 7 UI call sites to `(filename, content, mimeType)` and verified clean TypeScript + Vite build (`tsc --noEmit` = `0` errors). |




