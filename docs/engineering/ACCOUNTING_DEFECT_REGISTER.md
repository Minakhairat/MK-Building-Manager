# MK Building Manager — Accounting Defect Register & Regression Suite (Phase B — DEMO-Only)

**Document Status:** Phase B Defect Register (Read-Only Audit — Zero Fixes Applied)  
**Verification Date:** 2026-12-05  
**Scope:** Local In-Memory DEMO Prototype Only (`src/`)  
**Total Confirmed Defects:** **12** (4 preserved Phase A defects + 8 newly confirmed Phase B defects)

> **PRESERVATION RULE:** All defects below remain **OPEN / UNFIXED** in the DEMO codebase in strict compliance with Phase B rules. Phase C repairs MUST NOT begin until these reports are reviewed and explicitly approved.

---

## 1. Defect Summary Table

| Defect ID | Severity | Origin | Short Title | Linked Tests | Primary Code Location | Status |
|---|---|---|---|---|---|---|
| `DEF-ACC-001` | **Critical** | Phase A (Preserved) | Duplicate claim application (no idempotency / duplicate-run guard) | `ALLOC-006` | `src/screens/AssessmentsAndTransactionsScreens.tsx:52-68`, `src/App.tsx:213-235` | **OPEN** |
| `DEF-ACC-002` | **High** | Phase A (Preserved) | Decimal precision loss & silent negative/zero amount coercion | `ALLOC-007`, `EXP-004`, `EDGE-002` | `src/utils/calculations.ts:9-14,332-349`, `src/screens/AssessmentsAndTransactionsScreens.tsx:315,324` | **OPEN** |
| `DEF-ACC-003` | **High** | Phase A (Preserved) | Negative cash balance accepted with no overdraft guard or warning | `BUD-002` | `src/screens/AssessmentsAndTransactionsScreens.tsx:305-334`, `src/utils/calculations.ts:45-122` | **OPEN** |
| `DEF-ACC-004` | **High** | Phase A (Preserved) | Receipt numbering inconsistency & non-monotonic length-based sequence | `RCP-001` | `src/App.tsx:261-275`, `src/data/mockBuildings.ts` | **OPEN** |
| `DEF-ACC-005` | **High** | Phase B (New) | Custom allocation ignores target total, creates `0 EGP` charges, and breaks on building switch | `ALLOC-005`, `ALLOC-007` | `src/utils/calculations.ts:328-347`, `src/screens/AssessmentsAndTransactionsScreens.tsx:34-42` | **OPEN** |
| `DEF-ACC-006` | **High** | Phase B (New) | Missing/negative area, invalid ownership % sum, and `NaN` input silently fabricated or propagated | `ALLOC-007`, `EDGE-003`, `EDGE-004` | `src/utils/calculations.ts:349-355` | **OPEN** |
| `DEF-ACC-007` | **Critical** | Phase B (New) | In-place mutation of posted expenses/income violates append-only ledger (plus no approval gate) | `EXP-003`, `EXP-002` | `src/App.tsx:249-255`, `src/screens/AssessmentsAndTransactionsScreens.tsx:305-334` | **OPEN** |
| `DEF-ACC-008` | **High** | Phase B (New) | Building-level arrears netting bug (unit overpayments hide other units' unpaid arrears) | `STMT-004` | `src/utils/calculations.ts:211-212` | **OPEN** |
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
- **Actual Result (Confirmed Failure):** Second click succeeds with no guard; 9 duplicate `ChargeItem` records are appended (`totalBilled = 119,700 EGP`); Unit `A-101` holds `2` identical charges for `("مطالبة صيانة مصاعد مكررة", "2026-12")`.
- **Expected Behavior:** Prevent duplicate claim application using a unique run/idempotency key `(buildingId, period, title, method)` or explicit confirmation/disable guard; repeated clicks must not double-bill units.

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
  - Expense `125.75` produces raw cash `21,624.25` while `formatEgp` renders `21,624 ج.م` (`-0.25 EGP` display drift).
- **Expected Behavior:** Store all monetary values in exact integer minor units (piasters, `0.01 EGP` per `FINANCIAL_DOMAIN_SPECIFICATION.md` §1.3), display decimals consistently without silent rounding drift, and strictly reject `<= 0` or non-numeric amounts with an inline validation error (never coerce to `1` or `0`).

### `DEF-ACC-003` — Negative Cash Balance Acceptance (High)
- **Linked Test:** `BUD-002`
- **Data State:** Clean Building 1 (`cash = 21,750 EGP`, `totalLiquidity = 270,450 EGP`).
- **Exact Reproduction Steps:**
  1. Reset DEMO state to clean Building 1.
  2. Navigate to `income-expenses` -> `إضافة قيد مالي`.
  3. Select `type = "مصروف"`, `accountId = "cash"`, `amountEgp = 50000`, `description = "مصروف يتجاوز رصيد الصندوق"`.
  4. Submit form and inspect `accounts` (`الحسابات المالية`) and `dashboard`.
- **Actual Result (Confirmed Failure):** Expense posts with zero warning or block; `cash` drops to **`-28,250 EGP`** and `totalLiquidity` drops to `220,450 EGP`.
- **Expected Behavior:** Petty cash (`cash`) disbursements exceeding available balance MUST be blocked (physical cash cannot be negative); bank overdrafts, if ever enabled by policy, require explicit warning/authorization flag.

### `DEF-ACC-004` — Receipt Numbering Inconsistency & Length-Based Sequence (High)
- **Linked Test:** `RCP-001`
- **Data State:** Clean Building 1 (26 seeded receipts `MK-2026-0701..MK-2026-1008`) and Clean Building 2 (4 seeded receipts `YZ-2026-101..YZ-2026-104`).
- **Exact Reproduction Steps:**
  1. On clean Building 1, navigate to `payments` and approve `sub-1`, then `sub-2`. Inspect generated `receiptNumber`.
  2. Switch to clean Building 2 (`كمبوند الياسمين`), navigate to `payments`, and approve `sz-1`. Inspect generated `receiptNumber`.
- **Actual Result (Confirmed Failure):**
  - Building 1 generates `MK-DEMO-1027` and `MK-DEMO-1028` (breaks seeded `MK-2026-xxxx` series).
  - Building 2 generates `MK-DEMO-1005` (overwrites Building 2's `YZ-2026-xxx` prefix with `MK-DEMO-`, omits fiscal year, diverges from spec `RCP-2026-000001`, and uses `1000 + b.receipts.length + 1` which is vulnerable to collision if any entry is removed or across fiscal years).
- **Expected Behavior:** Maintain a per-building, per-fiscal-year monotonic sequence counter (`nextReceiptSeq`) formatted consistently (e.g., `RCP-2026-000001` or building-configured prefix + fiscal year + zero-padded sequence).

---

## 3. Newly Confirmed Phase B Defects

### `DEF-ACC-005` — Custom Allocation Target Mismatch, Zero-Amount Charges & Building-Switch Bug (High)
- **Linked Tests:** `ALLOC-005`, `ALLOC-007`
- **Reproduction:**
  1. On clean Building 1, select `method = 'custom'` and fill only `u-a101 = 1000`, `u-a102 = 1500` (omitting 7 units) -> apply creates **7 `ChargeItem` rows with `amountEgp: 0`**.
  2. Fill all 9 units with `5,000 EGP` (`45,000` vs `18,000` target) -> accepted silently with no reconciliation against target total.
  3. Switch active building from Building 1 to Building 2 while `AssessmentsScreen` holds Building 1 unit IDs in `customAmounts` -> all Building 2 units evaluate to `0 EGP` (`sum = 0`).
- **Expected Behavior:** Sync `customAmounts` and `method` on `building.id` / `building.units` change; provide optional target-total reconciliation mode showing remaining unallocated variance; skip `0 EGP` units (or block incomplete allocation when required) instead of writing `0 EGP` charges.

### `DEF-ACC-006` — Missing Area, Invalid Ownership % & `NaN` Allocation Input Silently Corrupted (High)
- **Linked Tests:** `ALLOC-007`, `EDGE-003`, `EDGE-004`
- **Reproduction:**
  1. Set `u-a101.areaSqm = 0` and `u-a102.areaSqm = -50`, run `area` allocation for `9,000 EGP` -> both units silently get `1 m²` and `8 EGP`.
  2. Set Building 2 `ownershipSharePct = [80, 60, 0, -10]` (sum `130%`), run `ownership` allocation for `10,000 EGP` -> `0%` and `-10%` silently get `0.1%` (`7 EGP` each) and shares renormalize silently.
  3. Pass `Number.NaN` as `totalAmountEgp` -> every unit receives `amountEgp: NaN`.
- **Expected Behavior:** Validate `Number.isFinite(totalAmountEgp) && totalAmountEgp > 0`, require `areaSqm > 0` for area allocation, and require all `ownershipSharePct > 0` with `Math.abs(sum - 100) <= 0.01` before allowing allocation.

### `DEF-ACC-007` — In-Place Mutation of Posted Expenses/Income Violates Append-Only Ledger (Critical)
- **Linked Tests:** `EXP-003`, `EXP-002`
- **Reproduction:** On clean Building 1, edit posted expense `ie-1` (`5,200 EGP` -> `100 EGP`) in `IncomeExpensesScreen`. Bank balance silently jumps `163,700 -> 168,800 EGP` (`+5,100 EGP`) with no reversal record or audit trail.
- **Expected Behavior:** Enforce append-only accounting (`FINANCIAL_DOMAIN_SPECIFICATION.md` §1.1): disallow editing posted entries and require a compensating reversal/adjustment entry with mandatory reason and audit record.

### `DEF-ACC-008` — Building-Level Arrears Netting Bug Under Unit Overpayment (High)
- **Linked Test:** `STMT-004`
- **Reproduction:** On clean Building 1 (`totalArrears = 19,450 EGP`), add a `15,000 EGP` advance payment receipt for already-settled Unit `A-102`. `computeBuildingSummary` returns `totalArrears = 4,450 EGP` (`Math.max(0, totalBilled - totalCollected)`), masking `15,000 EGP` of real debt owed by other units.
- **Expected Behavior:** Compute gross building receivables as `sum(max(0, unit.balanceDueEgp))` across all units, and track negative unit balances separately as `totalAdvanceCredits = sum(max(0, -unit.balanceDueEgp))` (`Account 2100`).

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

## 4. Recommended Phase C Repair Order (Pending Owner Review & Approval)

1. **P0 — Core Accounting Integrity & Ledger Safety (Critical):**
   - Fix `DEF-ACC-002` (migrate DEMO arithmetic & `formatEgp` to exact integer minor units / piasters + strict `> 0` finite input validation).
   - Fix `DEF-ACC-001` (prevent duplicate claim application via run-key / idempotency guard).
   - Fix `DEF-ACC-007` (remove silent in-place editing of posted expenses/income; replace with append-only reversal/adjustment flow).
2. **P1 — Balance Accuracy, Overdraft Guard & Allocation Validation (High):**
   - Fix `DEF-ACC-003` (block petty cash overdraft / negative cash balance; explicit warning on bank overdraft).
   - Fix `DEF-ACC-008` (separate gross unit receivables from `2100 Advance Credits`; stop netting unit overpayments against other units' arrears).
   - Fix `DEF-ACC-005` & `DEF-ACC-006` (strict validation for `NaN`, missing area, invalid ownership % sum, custom target reconciliation, zero-charge omission, and building-switch state reset).
   - Fix `DEF-ACC-004` (per-building fiscal-year monotonic receipt counter).
3. **P2 — Reporting Accuracy & Operational Hygiene (Medium / Low):**
   - Fix `DEF-ACC-009` (canonical `YYYY-MM` grouping for monthly trends).
   - Fix `DEF-ACC-010` (building-scoped unique `unit.code` validation).
   - Fix `DEF-ACC-011` & `DEF-ACC-012` (minor-unit Hamilton tie-breaker rotation, dynamic/selectable dates, and clean `@media print` modal styles).
4. **P3 — Missing DEMO Capabilities (If Approved for Scope Expansion):**
   - Expense approval queue (`EXP-002`), Budget vs Actual module (`BUD-001`), Charge-level `PaymentAllocation` & reversals (`RCP-003`), and real client-side CSV/PDF export (`RPT-003`).
