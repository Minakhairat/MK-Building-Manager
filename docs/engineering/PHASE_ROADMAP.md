# MK Building Manager — Phased Development Roadmap

**Document Status:** Phase 0.1 Reconciled Execution Plan  
**Delivery Format:** PWA-Only (Arabic RTL Primary, English Secondary)  

---

## Phase Overview

```
Phase 0.1.1 Gate ──> Phase 1 (Core) ──> Phase 2 (MVP HOA & Ledger) ──> Phase 3 (Governance & Freemium) ──> Phase 4 (Scale & Payments)
PoC E1-E3 & L1-L6    Identity + Fn      Unit/Owner Statements         Polls, Automation, PDF Packs       E-Payments, Portfolio,
(BLOCKS Phase 1)     Onboarding+Shell   Multi-Unit Pay + Restore      Rule Fleet Sync                    Advanced Integrations
```

---

## Phase 0.1.1 Exit Gate (Mandatory Before Phase 1 Application Build)
*Refer to `PHASE_0_1_1_POC_EXECUTION_GUIDE.md` for full pass/fail criteria, evidence capture, and cleanup.*
1. Execute Live Suites **`L1`–`L6`** across real GCP/Firebase projects proving cross-project `signBlob` (or activating Fallback 1/3), Storage/Artifact Registry billing behavior, 7-day App Check TTL, `memoryLocalCache()` shared-device isolation, and clean-room backup/restore.
2. Execute Emulator Suites **`E1`–`E3`** verifying Spark financial lockout, Blaze Cloud Function ledger invariants, and tenant vs. owner isolation.

---

## Phase 1: Core Foundations, Sovereign Financial Functions & Onboarding
**Goal:** Establish verified cross-project identity, server-side financial integrity, and isolated PWA shell.

### Scope
1. **Control Plane & Identity Federation:**
   - Platform Hub Firebase Project + stateless Cloud Run BFF (`signBlob` broker + registration invites).
   - Tenant-hosted `exchangePlatformToken` Cloud Function option for Sovereign Blaze mode.
2. **Safe Firebase Onboarding:**
   - Implement Onboarding Pattern B (Owner Cloud Shell / CLI script + challenge verification) as Day-1 zero-dependency path.
   - Implement Onboarding Pattern A (ephemeral OAuth provisioning) and initiate Google OAuth verification in parallel.
3. **Domain & Server-Side Financial Enforcement:**
   - Implement pure TypeScript `domain/financial` library (minor units, allocation engine, Hamilton rounding, multi-unit splits, unit/owner statement calculator) with >95% unit test coverage.
   - Implement **Tenant Cloud Functions v2 (Blaze Production Financial Grade)** for `generateAssessmentRun`, `approvePaymentSubmission`, `recordManualPayment`, `reverseTransaction`, and `postExpense`.
   - Implement `firestore.rules` (Blaze hard-locked ledger + `firestore.spark.rules` non-financial setup profile) and `storage.rules` with **Firebase Local Emulator Suite** tests (`E1`–`E3`).
4. **Isolated PWA & Arabic RTL App Shell:**
   - Installable PWA manifest, Workbox (`NetworkOnly` for auth/API/Storage; static shell only), Tailwind CSS logical-property theme (`ar` RTL / `en` LTR), Tenant Firestore **`memoryLocalCache()`** default + clean `terminate()`/`deleteApp()` sign-out disposal.

---

## Phase 2: MVP — Building Operations, Ledger & Verifiable Portability
**Goal:** Deliver a production-usable Freemium building management PWA for pilot buildings.

### Scope
1. **Building Structure & Member Onboarding:**
   - Blocks, floors, built-in + custom unit types, units (`areaMilliSqm`, `allocationWeightBps`).
   - Ownership intervals (multi-unit owners, co-owners with `shareBps`, configurable transfer cutoff policies).
   - Independent tenant accounts with configurable permissions; QR code generation & camera scanning.
2. **Financial Core (Blaze Server-Enforced Production Grade; Unavailable on Spark):**
   - Cash & Bank accounts + Operating/Reserve funds.
   - Recurring & exceptional assessments (Equal, Area $m^2$, Unit Type Multiplier, Fixed per Type, Custom).
   - Single-unit & multi-unit Payment Proof Submission -> Treasurer Approval/Rejection workflow (Blaze Storage `storage_object`; Spark permits only non-financial setup & draft previews).
   - Manual cash/bank recording, partial payments, advance credits, and reversals/adjustments.
   - **Unit Statements** & **Consolidated Owner Statements** (print-ready & CSV exports).
   - Building Expense tracking + Audit Log viewer.
3. **Resilience, Backup & Restore Verification:**
   - Announcements, Maintenance Requests (Tier-2 isolated offline drafts), Document Vault (Blaze Storage / Spark metadata).
   - Encrypted portability backup export (`mk-building-backup-v1.zip` / `.mkbak`) + **deterministic Restore Importer & Trial Balance Verifier** (Test Suite T4).

### Exit Criteria
- 3–5 pilot residential/mixed-use buildings onboarded on independently owned Firebase projects (Blaze Production Grade for financial enforcement).
- Test Suites T1–T4 pass with zero ledger discrepancies or cross-user cache leaks.

---

## Phase 3: Governance, Advanced Allocations, Freemium & Rule Fleet Sync
**Goal:** Monetize Pro tier cleanly and harden operational governance across buildings.

### Scope
1. **Freemium Commercial Engine:** Platform subscription checkout, webhook verification, signed `entitlementJwt` enforcement (zero data lock-in).
2. **Advanced Financial & Governance:** Metered consumption & floor-tiered allocations, dual-control expense approval thresholds, branded Arabic/English client-side PDF packs, weighted voting, and opt-in Pro notification relays.
3. **Operations:** Security Rules & Cloud Functions Fleet Upgrade Assistant for Super Owners.

---

## Phase 4: Electronic Payments & Portfolio Management
**Goal:** Support large management companies and automated payment settlement.

### Scope
1. **Electronic Payment Gateway Integration:** `PaymentGatewayAdapter` implementations (Paymob, Fawry, Moyasar, Stripe) using building-owned merchant accounts and idempotent webhook settlement.
2. **Portfolio & Management Company Workspace:** Client-aggregated multi-building executive dashboard with strict `FirebaseApp` lifecycle disposal.
