# MK Building Manager — Phase B DEMO Accounting Test Execution Report

**Document Status:** Phase B Verification Evidence Report (DEMO-Only)  
**Execution Date:** 2026-12-05  
**Execution Harness:** Read-only TypeScript verification runner (`/tmp/mk-accounting-phase-b/run_phase_b_tests.ts`) executed via `npx tsx` importing live DEMO modules from `/app/applet/src/utils/calculations.ts` and `/app/applet/src/data/mockBuildings.ts`  
**Raw Evidence Log:** `/tmp/mk-accounting-phase-b/phase_b_raw_evidence.json`  
**Reference Domain Spec:** `docs/engineering/FINANCIAL_DOMAIN_SPECIFICATION.md`

> **SCOPE & LIMITATION STATEMENT:**  
> This execution report covers **DEMO-only client-side accounting behavior** running in local in-memory React state. It does **NOT** validate backend execution, Firestore Security Rules, concurrent transactions, Firebase Authentication, cloud persistence, or production financial readiness. No application code, formulas, or defects were modified or fixed during this phase.

---

## 1. Executive Execution Summary

| Category | Count | Details |
|---|---:|---|
| **Total Planned Tests** | **33** | Full Phase B accounting scope + 4 preserved defect regressions + production boundary |
| **Actually Executed Tests** | **27** | 13 `PASS` + 14 `FAIL` |
| `PASS` | **13** | Core positive calculations, clean reconciliations, single-session re-approval guard, live preview binding, E2E happy path |
| `FAIL` | **14** | 4 preserved Phase A defects confirmed + 8 newly discovered Phase B defects (12 total unique defects registered) |
| `BLOCKED` | **4** | Unimplemented DEMO features (`EXP-002`, `BUD-001`, `RCP-003`, `RPT-003`) |
| `NOT RUN` | **1** | Physical browser print-to-PDF rendering check (`RPT-002`) |
| `NOT APPLICABLE` | **1** | Backend/cloud/concurrency production controls (`PROD-001`) |

---

## 2. Clean Baseline Snapshots (Pre-Test Reference State)

Before every test depending on original balances, DEMO data was reset via `structuredClone(INITIAL_BUILDINGS[0 | 1])`.

### Building 1 — `برج النيل السكني والإداري — المعادي` (`bldg-nile-maadi`, Clean State)
- **Units:** 9 (`1,472 m²` total; ownership shares sum to `100.0%`)
- **Accounts:**
  - Cash (`cash`): Opening `14,500` + Inflow `12,050` − Outflow `4,800` = **`21,750 EGP`**
  - Bank (`bank`): Opening `118,000` + Inflow `75,600` − Outflow `29,900` = **`163,700 EGP`**
  - Reserve (`reserve`): Opening `85,000` + Inflow `0` − Outflow `0` = **`85,000 EGP`**
  - **Total Liquidity:** **`270,450 EGP`**
- **Billing & Collections:**
  - Total Billed (`charges`): **`101,700 EGP`**
  - Total Collected (`receipts`, 26 items `MK-2026-0701..1008`): **`82,250 EGP`**
  - Total Arrears: **`19,450 EGP`** (`80.88%` collection rate)
  - Total Expenses: **`34,700 EGP`** | Misc Income: **`5,400 EGP`**
  - Pending Payment Submissions: **3** (`sub-1`: `3,600`, `sub-2`: `3,800`, `sub-3`: `3,700`)

### Building 2 — `كمبوند الياسمين — الشيخ زايد (عمارة ٤)` (`bldg-yasmin-zayed`, Clean State)
- **Units:** 4 (`840 m²` total; ownership shares sum to `100.0%`)
- **Accounts:** Cash `8,250 EGP`, Bank `74,250 EGP`, Reserve `42,000 EGP`, **Total Liquidity: `124,500 EGP`**
- **Billing & Collections:** Billed `25,200 EGP`, Collected `16,950 EGP` (4 receipts `YZ-2026-101..104`), Arrears `8,250 EGP` (`67.26%`), Expenses `7,150 EGP`, Pending Submissions: `1` (`sz-1`: `3,600 EGP`).

---

## 3. Detailed Phase B Test Execution Results & Data State Log

### 3.1 Allocation Engine Tests (`ALLOC-001` – `ALLOC-007`)

| Test ID | Data State Used | Observed Output | Status |
|---|---|---|---|
| `ALLOC-001` | Clean Building 1 reset | Equal split of `18,000 EGP` across 9 units -> `2,000 EGP` each; exact sum `18,000 EGP`. | `PASS` |
| `ALLOC-002` | Clean Building 1 reset | Area split of `18,000 EGP` across `1,472 m²` -> exact sum `18,000 EGP`. | `PASS` |
| `ALLOC-003` | Clean Building 1 reset | Ownership % split of `18,000 EGP` -> exact sum `18,000 EGP`. | `PASS` |
| `ALLOC-004` | Clean Building 1 reset | Actual-expense weighted split (`0.7x` vacant factor) -> exact sum `18,000 EGP`; for `10,000 EGP`, occupied `A-101 (165 m²) = 1,196 EGP` while vacant `A-201 (180 m²) = 914 EGP`. | `PASS` |
| `ALLOC-005` | Clean Building 1 -> Building 2 switch | Custom amounts `[500, 1000, ..., 4500]` summed to `22,500 EGP` while ignoring passed target `18,000 EGP` with zero variance check. In `AssessmentsScreen`, `customAmounts` is initialized once via `useState` without resetting on `building.id` change, leaving all 4 Building 2 units at `0 EGP` (`sum = 0`) after switching buildings. | `FAIL` (`DEF-ACC-005`) |
| `ALLOC-006` | Clean Building 1 reset | Regression for `DEF-ACC-001`: Applying `9,000 EGP` equal assessment twice produced 18 charges (`+9` then `+9`); `totalBilled` jumped `101,700 -> 110,700 -> 119,700 EGP`; Unit `A-101` received 2 identical charges for the same `(title, period)`. | `FAIL` (`DEF-ACC-001`) |
| `ALLOC-007` | Clean Building 1 reset | (a) Incomplete custom (`u-a101=1000`, `u-a102=1500`, 7 units omitted) emitted **7 zero-amount `ChargeItem` records (`amountEgp: 0`)**; (b) Excessive custom (`5,000 x 9 = 45,000` vs `18,000`) accepted silently; (c) Negative total `-9,000` silently clamped to `0` with no error; (d) `NaN` total produced `amountEgp: NaN` for every unit. | `FAIL` (`DEF-ACC-002`, `DEF-ACC-005`, `DEF-ACC-006`) |

### 3.2 Expense, Approval, Budget & Negative Cash Balance Tests (`EXP-001` – `BUD-002`)

| Test ID | Data State Used | Observed Output | Status |
|---|---|---|---|
| `EXP-001` | Modified Building 1 (E2E Step 3) | Posting valid `2,500 EGP` cash expense reduced `cash` by `-2,500 EGP`, increased `totalExpenses` by `+2,500 EGP`, and reduced `totalLiquidity` by `-2,500 EGP`. | `PASS` |
| `EXP-002` | Clean Building 1 (code inspection) | No expense approval queue, no `pending_approval` status, and no dual-control threshold (`> 5,000 EGP`) exist in DEMO; all entries post immediately to live balances. | `BLOCKED` |
| `EXP-003` | Clean Building 1 reset | Editing already-posted expense `ie-1` (`5,200 EGP` -> `100 EGP`) via `handleUpdateIncomeExpense` silently mutated historical bank balance from `163,700` to `168,800 EGP` (`+5,100 EGP`) without reversal or audit entry. | `FAIL` (`DEF-ACC-007`) |
| `EXP-004` | Clean Building 1 reset | Regression for `DEF-ACC-002`: Submitting `-500` or `0` expense amount through `IncomeExpensesScreen` (`Math.max(1, Number(amountEgp) || 1)`) silently coerced both invalid inputs to **`1 EGP`** and posted them. | `FAIL` (`DEF-ACC-002`) |
| `BUD-001` | Clean Building 1 (code inspection) | No budget schema, category caps, or planned-vs-actual variance calculation exist in DEMO. | `BLOCKED` |
| `BUD-002` | Clean Building 1 reset | Regression for `DEF-ACC-003`: Posting `50,000 EGP` cash expense against `21,750 EGP` available cash succeeded with zero warning/block, driving `cash` to **`-28,250 EGP`** and `totalLiquidity` from `270,450` to `220,450 EGP`. | `FAIL` (`DEF-ACC-003`) |

### 3.3 Statement & Ledger Reconciliation Tests (`STMT-001` – `STMT-005`)

| Test ID | Data State Used | Observed Output | Status |
|---|---|---|---|
| `STMT-001` | Clean Building 1 reset | Every unit (`A-101`, `A-102`, `A-201`, `A-202`, `A-301`, `A-302`, `B-101`, `B-102`, `C-001`) reconciled exactly: `sum(unitBilled) = 101,700`, `sum(unitPaid) = 82,250`, `sum(unitDue) = 19,450`; all 9 unit running ledger balances matched `balanceDueEgp`. | `PASS` |
| `STMT-002` | Clean Building 1 reset | All 5 owners reconciled exactly with their owned units and combined running ledgers: `م. طارق المنياوي` (3 units: `32,700 / 25,700 / 7,000`), `أ. نادية الشريف` (2 units: `25,000 / 23,250 / 1,750`), `أ. حسام الدين فؤاد` (2 units: `22,000 / 11,300 / 10,700`), `د. كريم عبد الرحمن` (`9,500 / 9,500 / 0`), `م. سلمى الجوهري` (`12,500 / 12,500 / 0`). | `PASS` |
| `STMT-003` | Clean Building 1 reset | All 3 accounts satisfied `opening + inflow - outflow === currentBalance === topRow.runningBalance`: Cash `21,750`, Bank `163,700`, Reserve `85,000`; sum `270,450 === totalLiquidity`. | `PASS` |
| `STMT-004` | Modified Building 1 (`+15,000` receipt injected on settled `A-102`) | `A-102` balance became `-15,000 EGP` (credit), but `computeBuildingSummary` computed `Math.max(0, totalBilled - totalCollected) = 4,450 EGP` instead of true gross unit arrears `19,450 EGP` — **hiding `15,000 EGP` of unpaid arrears** owed by other units and inflating collection rate from `80.88%` to `95.62%`. | `FAIL` (`DEF-ACC-008`) |
| `STMT-005` | Clean Building 2 & Modified Building 1 (after approving `sub-1`) | Multi-month receipt period strings (`2026-10 / 2026-11`, `2026-10 / 2026-12`, `2026-11 / 2026-12`) created corrupted trend buckets with garbled Arabic labels **`"10 / 2026 2026"`** and **`"11 / 2026 2026"`**, reporting `0 EGP` collected in `2026-11` and `2026-12` on Building 2. | `FAIL` (`DEF-ACC-009`) |

### 3.4 Edge Cases (`EDGE-001` – `EDGE-006`)

| Test ID | Data State Used | Observed Output | Status |
|---|---|---|---|
| `EDGE-001` | Clean Building 1 + empty `units=[]` mutation | `computeAllocationPreview(..., 0)` returned sum `0` without crash; `units=[]` returned `[]` without division-by-zero; `handleApply` aborted cleanly (no UI feedback message shown). | `PASS` |
| `EDGE-002` | Clean Building 1 reset | Regression for `DEF-ACC-002`: `1000.75` equal allocation rounded to `1,001`; custom `[100.49, -250, 200.51]` became `[100, 0, 201]`; expense `125.75` yielded raw cash `21,624.25` displayed by `formatEgp` as `21,624 ج.م` (`-0.25 EGP` display drift). | `FAIL` (`DEF-ACC-002`) |
| `EDGE-003` | Modified Building 1 (`u-a101.areaSqm = 0`, `u-a102.areaSqm = -50`) | `Math.max(1, u.areaSqm)` silently treated both units as `1 m²` and charged each `8 EGP` out of `9,000 EGP` instead of rejecting invalid area. | `FAIL` (`DEF-ACC-006`) |
| `EDGE-004` | Modified Building 2 (`ownershipSharePct = [80, 60, 0, -10]`, raw sum `130%`) | `Math.max(0.1, u.ownershipSharePct)` silently assigned `0.1%` (`7 EGP`) to both `0%` and `-10%` units and renormalized effective `140.2%` sum to `100%` without warning. | `FAIL` (`DEF-ACC-006`) |
| `EDGE-005` | Clean Building 1 reset | Adding a second unit with code `A-101` via `handleAddUnit` succeeded without uniqueness check (`duplicateUnitCodeA101Count = 2`). | `FAIL` (`DEF-ACC-010`) |
| `EDGE-006` | Modified Building 2 (first 3 units) | `100 EGP` across 3 equal units produced `[34, 33, 33]`; `101 EGP` produced `[34, 34, 33]`. Sum is conserved, but rounding occurs at `1 EGP` granularity (not piasters) and always biases index `0` (`V-01`) with no `unitCode` tie-breaker or cycle rotation. | `FAIL` (`DEF-ACC-011`) |

### 3.5 Receipts, Reports & End-to-End Workflows (`RCP-001` – `PROD-001`)

| Test ID | Data State Used | Observed Output | Status |
|---|---|---|---|
| `RCP-001` | Clean Building 1 & Clean Building 2 resets | Regression for `DEF-ACC-004`: Building 1 seeded `MK-2026-0701..1008` shifted to `MK-DEMO-1027`, `MK-DEMO-1028`; Building 2 seeded `YZ-2026-101..104` shifted to `MK-DEMO-1005` (wrong building prefix, missing fiscal year, non-monotonic `receipts.length + 1`). | `FAIL` (`DEF-ACC-004`) |
| `RCP-002` | Modified Building 1 (after approving `sub-1`) | Second call to `handleApproveSubmissionDemo('sub-1')` returned unchanged state (`b1ReApproveAddedCount = 0`). Local single-session guard only; not concurrency-safe. | `PASS` |
| `RCP-003` | Clean Building 1 (code inspection) | Payment reversals and per-charge `PaymentAllocation` / `AdvanceCredit` records are not implemented in DEMO. | `BLOCKED` |
| `RPT-001` | Clean Building 1 (code + summary check) | `ReportsCenterScreen` preview modals bind dynamically to `computeBuildingSummary` (`cash`, `bank`, `reserve`, `totalLiquidity`, `totalBilled`, `totalCollected`, `totalArrears`) and `building.incomeExpenses`. | `PASS` |
| `RPT-002` | Code inspection (headless container) | Physical browser print output not executed in headless environment. Static audit noted `fixed inset-0 max-h-[85vh] overflow-y-auto` print clipping risk in `ReportsCenterScreen` & receipt modal (`DEF-ACC-012`). | `NOT RUN` |
| `RPT-003` | Code inspection (`package.json`, screens) | No PDF generator or Excel/CSV exporter exists in DEMO; `window.print()` preview is explicitly NOT counted as export proof. | `BLOCKED` |
| `E2E-001` | Clean Building 1 reset (multi-step sequence) | Step 0 (`liquidity=270,450`) -> Step 1 (`+9,000` assessment: billed `+9,000`, arrears `+9,000`, liquidity unchanged) -> Step 2 (approve `sub-1` `3,600` bank: bank `+3,600`, collected `+3,600`, Tariq due `10,000 -> 6,400`, pending `3 -> 2`) -> Step 3 (`2,500` cash expense: cash `-2,500`, liquidity `-2,500`) -> Step 4: final liquidity `271,550 === expectedLiquidity (271,550)` and ledger top rows reconciled. | `PASS` |
| `E2E-002` | Clean Building 1 & Building 2 resets | Independent summaries/ledgers (`270,450` vs `124,500 EGP`) verified across buildings; stale UI state in `AssessmentsScreen` tracked under `ALLOC-005`. | `PASS` |
| `PROD-001` | Out of scope | Backend concurrency, Firestore rules, Auth, and cloud persistence are not applicable to DEMO-only Phase B. | `NOT APPLICABLE` |

---

## 4. Unimplemented Features (Cannot Be Tested in DEMO)

The following accounting capabilities specified in `FINANCIAL_DOMAIN_SPECIFICATION.md` do **not** exist in the DEMO prototype and therefore remain `BLOCKED` (or `NOT APPLICABLE` for backend scope):
1. **Expense Approval & Dual-Control Workflow (`EXP-002`):** No `pending_approval` state, approver role check, or `> 5,000 EGP` dual-approval gate.
2. **Budget Planning & Variance Tracking (`BUD-001`):** No planned budget records, category caps, or variance/overrun alerts.
3. **Payment Reversals & Charge-Level Allocation (`RCP-003`):** No immutable reversal transactions, no per-charge `PaymentAllocation` (`partially_paid` / FIFO settlement), and no `2100 Advance Credits` liability ledger.
4. **Actual PDF & Excel/CSV Export (`RPT-003`):** Only `window.print()` browser print triggers exist; no downloadable `.pdf`, `.xlsx`, or `.csv` generation is implemented.
5. **Backend / Cloud Controls (`PROD-001`):** No Cloud Functions v2, Firestore Security Rules, server-side idempotency keys, real Firebase Auth, or persistent database.

---

## 5. Isolation & Integrity Confirmation

- Zero files in `/app/applet/src/`, `package.json`, `vite.config.ts`, `index.html`, `tsconfig.json`, or `metadata.json` were modified (SHA-256 baseline verified before and after execution).
- `/tmp/mk-poc-sandbox/` was not present in this fresh container and was not created or modified.
- Zero Firebase or Google Cloud operations were performed.
- No Phase C repairs were started.
