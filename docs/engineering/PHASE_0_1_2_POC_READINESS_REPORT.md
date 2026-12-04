# MK Building Manager — Phase 0.1.2 PoC Readiness & Test Execution Preparation Report

**Document Status:** Phase 0.1.2 Readiness Audit (Documentation-Only)  
**Phase 1 Application Build Gate:** **BLOCKED**  
**Immediate PoC Execution Readiness Verdict:** **NOT READY FOR IMMEDIATE EXECUTION** — Controlled PoC execution requires (1) resolving the documented test-plan contradictions/gaps below and (2) provisioning a **disposable, isolated PoC sandbox** outside `src/` before running `E1`–`E3` and `L1`–`L6`.  
**Workspace Integrity Confirmation:** Zero modifications were made to `src/`, `package.json`, `bun.lock`, runtime configuration, or any Firebase/GCP project. Zero tests have been executed and zero test pass claims are made.

---

## 1. Test Plan Inspection Findings (Contradictions, Missing Prerequisites & Ambiguities)

Inspection of `PHASE_0_1_FEASIBILITY_TEST_PLAN.md`, `PHASE_0_1_1_POC_EXECUTION_GUIDE.md`, `PHASE_0_1_1_GAP_CLOSURE_REPORT.md`, `PHASE_0_1_DECISION_LOG.md`, and `ENGINEERING_RISK_REGISTER.md` (cross-checked against `SECURITY_THREAT_MODEL.md`, `IDENTITY_AND_ACCESS_MODEL.md`, `FIREBASE_OWNERSHIP_AND_ISOLATION.md`, and `package.json`) surfaced the following concrete defects:

### 1.1 Document Naming & Cross-Reference Discrepancies
1. **`PHASE_0_1_1_DECISION_LOG.md` vs `PHASE_0_1_DECISION_LOG.md`:** Phase 0.1.2 instructions reference `PHASE_0_1_1_DECISION_LOG.md`; the actual file in `/docs/engineering/` is `PHASE_0_1_DECISION_LOG.md` (whose subtitle says *"Phase 0.1 Reconciled Decision Registry"* even though ADRs `004`, `005`, `009`, `017`, `018` reflect Phase 0.1.1 updates).
2. **Legacy Test IDs (`T1`–`T4`) vs Execution IDs (`E1`–`E3`, `L1`–`L6`):** `PHASE_0_1_FEASIBILITY_TEST_PLAN.md` uses `ID-01`..`ID-06`, `ST-01`..`ST-04`, `FIN-01`..`FIN-04`, `BKP-01`..`BKP-02`, `PWA-01`..`PWA-02`, while `PHASE_0_1_1_POC_EXECUTION_GUIDE.md` replaces or regroups them into `E1`–`E3` and `L1`–`L6` without a complete 1:1 traceability table.
3. **Dataset Scale Mismatch (`BKP-01` vs `L6`):** `PHASE_0_1_FEASIBILITY_TEST_PLAN.md` (`BKP-01`) specifies **20 units and 3 assessment cycles**, whereas `PHASE_0_1_1_POC_EXECUTION_GUIDE.md` (`L6`) specifies **10 units and 2 assessments**. Both documents must align on **10 units / 2 assessments** for PoC `L6` (keeping 20 units / 3 cycles for Phase 2 pilot acceptance).

### 1.2 Technical Contradictions Found
4. **CRITICAL CONTRADICTION — `PWA-02` Still References Purging `tenant_U1_B1` IndexedDB Cache:**
   - `PHASE_0_1_FEASIBILITY_TEST_PLAN.md` (`PWA-02`, line 67) states: *"User A has Building 1 cached offline; Admin revokes User A; User A reconnects. Live server check detects `revoked`/`PERMISSION_DENIED`, purges `tenant_U1_B1` IndexedDB cache immediately, and exits workspace."*
   - This **directly contradicts** `ADR-009`, `PHASE_0_1_1_GAP_CLOSURE_REPORT.md` (Gap 4), and `L5` in `PHASE_0_1_1_POC_EXECUTION_GUIDE.md`, which mandate **`memoryLocalCache()`** (zero Tenant IndexedDB persistence).
   - **Required Correction:** `PWA-02` must test live revocation detection on reconnect -> immediate `terminate(db)` + `deleteApp(tenantApp)` (purging RAM cache) + wiping any Tier-2 non-financial draft store + verifying **zero** Tenant Firestore IndexedDB databases exist.
5. **CRITICAL AMBIGUITY — `L1` Step 5 Conflates User Revocation with Building-Wide IAM Revocation:**
   - `PHASE_0_1_1_POC_EXECUTION_GUIDE.md` (`L1` Step 5, line 60) states: *"Revoke `/members/U1.status = 'revoked'` in `mk-tenant-spark-poc` (and remove IAM binding / call `revokeRefreshTokens` in Blaze)."*
   - Removing the `roles/iam.serviceAccountTokenCreator` binding on `mk-auth-signer` revokes **the entire building's Platform Broker trust** (affecting ALL users in that building), NOT just user `U1`! Mixing that into `L1` Step 5 invalidates subsequent user tests (and fails to prove independent single-user revocation).
   - **Required Correction:** Separate `L1` Step 5a (**single-user revocation** via `/members/U1.status = 'revoked'` + `revokeRefreshTokens(U1)` on Blaze, leaving `mk-auth-signer` IAM intact and verifying `U2` or Building 2 continues working) from `L1` Step 5b (**building-level disconnect** via removing `mk-auth-signer` IAM binding).
6. **SECURITY RULE BUG EXPOSED BY TEST REVIEW — Multi-Unit `paymentSubmissions` Rule Checks Only Index `[0]`:**
   - `SECURITY_THREAT_MODEL.md` (line 140) enforces `hasUnitAccess(request.resource.data.unitAllocations[0].unitId)`.
   - An attacker owning Unit A can craft `unitAllocations: [{ unitId: 'Unit_A', ... }, { unitId: 'Unit_B_Neighbor', ... }]` and pass the Security Rule check!
   - **Required Correction:** Either validate all allowed bounded indices in Firestore Rules (e.g., max 10 allocations verified explicitly or via Cloud Function `submitPaymentProof` on Blaze) and add an explicit negative test case in `E1`/`E2`/`E3` testing index `[1]` cross-unit injection.
7. **Incomplete Baseline Rules Skeleton:**
   - `SECURITY_THREAT_MODEL.md` Section 3 defines rules for only 5 collections (`/ledgerEntries`, `/payments`, `/unitCharges`, `/paymentSubmissions`, `/auditLogs`), leaving `/assessments`, `/ownerObligations`, `/paymentAllocations`, `/unitCredits`, `/ownerCredits`, `/counters`, `/idempotencyKeys`, `/expenses`, `/members`, `/unitAccess`, `/ownerships`, `/tenancies`, `/financialAccounts`, `/units`, `/invites`, `/inviteLookup`, and `/system/metadata` unspecified. Neither `firestore.spark.rules`, `firestore.blaze.rules`, nor `storage.rules` exists yet.

### 1.3 Missing Prerequisites & Unspecified Operational Mechanics
8. **Zero Emulator / PoC Harness Dependencies Installed:** `package.json` currently contains only React 19, Vite 8, Tailwind CSS v4, Express, Lucide, Motion, TypeScript, and `@google/genai`. It lacks `firebase`, `firebase-admin`, `firebase-functions`, `@firebase/rules-unit-testing`, `vitest`, `firebase-tools`, `firebase.json`, and local JDK verification.
9. **`L1` Bootstrap Gap (Who Seeds `/members/U1` on Spark and How?):** `L1` assumes `/members/U1` exists in `mk-tenant-spark-poc` and gets flipped to `'revoked'`, without specifying how Owner A seeds `/members/U1` if `firestore.spark.rules` is active, nor how Owner A runs test setup without sharing Owner A credentials with the Developer.
10. **`L2` Regional Bucket Default Trap:** Firebase Console default bucket provisioning frequently creates buckets in `us-central1` unless region selection is bound early or a regional bucket is explicitly created in `europe-west3` / `me-central1`. `L2` lacks an explicit `gcloud storage buckets describe` location verification step before uploading test files.
11. **`L3` Artifact Registry Policy & Shared Billing Quota Risk:** `L3` does not specify the default Firebase Functions v2 repository name (`gcf-artifacts` in the function region) or exact cleanup policy rule, nor warn Owner B that the **0.5 GiB free tier is shared across the entire Cloud Billing account** (other existing GCP projects on the same billing account can eat into it).
12. **`L4` App Check Debug Token Pitfall:** Using a local App Check debug token on `localhost` bypasses reCAPTCHA Enterprise and produces **zero** reCAPTCHA assessments—invalidating `L4`. `L4` MUST run on a real HTTPS origin (e.g., Firebase Hosting `.web.app` / Cloud Run URL) with real reCAPTCHA Enterprise web keys.
13. **`L6` Distinct-Account Conflict (`L1`/`L2` vs `L6`):** `L1` assigns Account A to Spark (billing-free) and Account B to `mk-tenant-blaze-poc`, while `L6` requires `mk-tenant-restore-poc` to be on Blaze under a **different** Google account from `mk-tenant-blaze-poc`. Either a **3rd Owner Account (Owner C)** is required for `mk-tenant-restore-poc`, or Account A temporarily activates Blaze strictly after `L1` & `L2` Spark checks finish and close. Using **Owner C** prevents cross-contamination of Spark evidence.

---

## 2. Master Readiness Classification Matrix

*(Allowed classifications per Phase 0.1.2 directive: **Ready to execute** | **Blocked by missing prerequisite** | **Requires isolated PoC implementation** | **Requires building owner action** | **Requires paid Blaze resources**)*

| Suite / Test ID | Mapped Feasibility IDs | Readiness Classification(s) | Exact Blocking Reasons & Required Actions Before Execution |
|---|---|---|---|
| **E1** (Spark Rules Lockout) | `FIN-01`, Spark rules boundary | **Blocked by missing prerequisite**<br>**Requires isolated PoC implementation** | Missing `firebase.json`, Java JDK check, `firebase-tools`, `@firebase/rules-unit-testing`, `vitest`, and complete `firestore.spark.rules` + multi-unit `paymentSubmissions` negative test in an isolated disposable PoC folder. |
| **E2** (Blaze Financial Cloud Functions & Rules) | `FIN-01`, `FIN-02`, `FIN-03` | **Blocked by missing prerequisite**<br>**Requires isolated PoC implementation** | Missing emulator tooling, `firestore.blaze.rules`, minimal isolated PoC Functions (`generateAssessmentRun`, `approvePaymentSubmission`, `reverseTransaction`), and concurrency/duplicate-approval/resident-RBAC unit tests. |
| **E3** (Tenant/Owner Isolation & Active Revocation) | `FIN-04`, `ID-04`, `ID-05` | **Blocked by missing prerequisite**<br>**Requires isolated PoC implementation** | Missing emulator tooling, `/members` + `/unitAccess` + `/ownerObligations` + `/financialAccounts` rules, and active `onSnapshot` revocation + dual-building isolation harness tests. |
| **L1** (Cross-Project `signBlob` on Spark & Blaze) | `T1` (`ID-01`..`ID-06`) | **Blocked by missing prerequisite**<br>**Requires isolated PoC implementation**<br>**Requires building owner action**<br>**Requires paid Blaze resources** | Missing `mk-hub-poc` Cloud Run BFF (`signBlob`) + minimal 2-app browser PoC harness; requires Owner A (`mk-tenant-spark-poc`, Spark) and Owner B (`mk-tenant-blaze-poc`, Blaze) to create projects, `mk-auth-signer`, IAM bindings, and seed `/members`; `mk-hub-poc` + Owner B require Blaze. |
| **L2** (Storage Provisioning & Regional Billing) | `T2` (`ST-01`, `ST-02`, `ST-03`) | **Blocked by missing prerequisite**<br>**Requires isolated PoC implementation**<br>**Requires building owner action**<br>**Requires paid Blaze resources** | Missing `storage.rules`; requires Owner A to verify Spark `402/403` refusal and Owner B to provision regional bucket (`europe-west3`/`me-central1`), verify bucket location, upload test payloads, and inspect 24–48h GCP Billing SKUs (paid from byte 1). |
| **L3** (Cloud Functions v2 & Artifact Registry) | `FIN-02`, `FIN-03` (Live) | **Blocked by missing prerequisite**<br>**Requires isolated PoC implementation**<br>**Requires building owner action**<br>**Requires paid Blaze resources** | Depends on `L1`/`L2` Blaze project + isolated PoC Cloud Functions (`exchangePlatformToken` + financial endpoints) + `gcf-artifacts` cleanup policy config; requires Owner B Blaze deployment & billing inspection (Artifact Registry >0.5 GiB across billing account incurs fees). |
| **L4** (App Check & 7-Day reCAPTCHA TTL) | `T2` (`ST-04`) | **Blocked by missing prerequisite**<br>**Requires isolated PoC implementation**<br>**Requires building owner action**<br>**Requires paid Blaze resources** | Must NOT use debug tokens; requires real HTTPS PoC origin, reCAPTCHA Enterprise keys, unattested `curl` script, and Owner B enabling/enforcing App Check on `mk-tenant-blaze-poc` (Blaze project; free up to 10K assessments/mo). |
| **L5** (Shared-Device `memoryLocalCache()` & iOS Safari PWA) | `T4` (`PWA-01`, corrected `PWA-02`) | **Blocked by missing prerequisite**<br>**Requires isolated PoC implementation**<br>**Requires building owner action** | Requires minimal hosted HTTPS PoC PWA (`vite-plugin-pwa`, Workbox `NetworkOnly`, `memoryLocalCache()`, `terminate()`/`deleteApp()`, Tier-2 draft wipe) + Chrome & physical iOS Safari (installed Home Screen PWA + browser tab). Can run against Spark or Blaze tenant after `L1`. |
| **L6** (Clean-Room Backup, Restore & IAM Non-Leakage) | `T4` (`BKP-01`, `BKP-02`) | **Blocked by missing prerequisite**<br>**Requires isolated PoC implementation**<br>**Requires building owner action**<br>**Requires paid Blaze resources** | Depends on `L1`–`L3` + **Owner C** (distinct Google account for `mk-tenant-restore-poc` on Blaze) + isolated PoC seed, restore importer, Trial Balance/counter verifier, and IAM policy diff scripts. Requires paid Blaze GCS export bucket & Cloud Functions on both Source & Target. |

**Overall Project Readiness Statement:** **NO test (`E1`–`E3` or `L1`–`L6`) is currently `Ready to execute`.** The project is **NOT ready** to start uncontrolled PoC execution today; it IS ready to enter a **controlled Pre-PoC Sandbox Preparation step** (building the disposable PoC artifacts strictly outside `src/`), after which `E1`–`E3` execute locally first, followed by Owner-assisted `L1`–`L6`.

---

## 3. Emulator Test Readiness (`E1`–`E3`)

### 3.1 Can `E1`–`E3` Run Today Without Application Implementation?
**No.** Current workspace inspection confirms `package.json` contains zero Firebase SDKs, zero emulator testing libraries, zero `.rules` files, and zero Cloud Function files. However, **`E1`–`E3` do NOT require Phase 1 application implementation.** All three can be implemented inside a **strictly disposable, isolated PoC directory** (e.g., `/tmp/mk-poc-emulator/` or a temporary non-production sandbox folder deleted before Phase 1 starts) with its own isolated `package.json` so the main applet (`src/`, root `package.json`, `bun.lock`, `vite.config.ts`) remains 100% untouched.

### 3.2 Minimum Isolated PoC Code Required (Do Not Create in Phase 0.1.2)
1. **Shared Emulator Tooling (Disposable Harness Only):**
   - Local `firebase-tools`, Java JDK (>= 17) for Firestore/Auth emulators, `firebase.json` configuring `auth` (9099), `firestore` (8080), `functions` (5001), `storage` (9199).
   - Isolated `poc-tests/package.json` with `vitest`, `@firebase/rules-unit-testing`, `firebase-admin`, `firebase-functions`, `firebase`.
2. **Minimum PoC Code for `E1` (Spark Rules Lockout):**
   - `firestore.spark.rules`: Complete collection coverage (`/system/metadata`, `/units`, `/members`, `/unitAccess`, `/ownerships`, `/tenancies`, `/invites`, `/inviteLookup`, `/assessments`, `/unitCharges`, `/ownerObligations`, `/payments`, `/paymentAllocations`, `/unitCredits`, `/ownerCredits`, `/ledgerEntries`, `/counters`, `/idempotencyKeys`, `/expenses`, `/auditLogs`, `/paymentSubmissions`) with `allow write: if false;` on all posted financial collections and `/auditLogs`, and strict validation (including bounded `unitAllocations` ownership check across all submitted elements) on `/paymentSubmissions` (`proofMode == 'reference_only'`).
   - `e1-spark-lockout.test.ts`: Tests all 4 roles (`owner/resident`, `tenant`, `treasurer`, `super_owner`) plus multi-unit `paymentSubmissions` index-`[1]` forgery test.
3. **Minimum PoC Code for `E2` (Blaze Financial Cloud Functions & Rules):**
   - `firestore.blaze.rules`: Hard `allow write: if false;` on all posted financial collections and `/auditLogs` (allowing `paymentSubmissions` `create` with `proofMode: 'storage_object' | 'reference_only'`).
   - Minimal isolated PoC Cloud Functions v2 (`functions-poc/index.ts`):
     - `generateAssessmentRun` (integer `areaMilliSqm`, Hamilton largest-remainder rounding, double-entry `1200`/`4010` ledger lines, `idempotencyKeys`).
     - `approvePaymentSubmission` (multi-unit `unitAllocations`, partial payment + `2100` advance credit, atomic `/counters/receipts_2026` increment, submission state transition `submitted/under_review -> approved`, `idempotencyKeys`).
     - `reverseTransaction` (compensating negative `ledgerEntries`, reopens `unitCharges`, marks original payment `reversalStatus = 'reversed'`).
   - `e2-blaze-functions.test.ts`: Tests direct SDK bypass denial for `treasurer`/`super_owner`, resident function call rejection (`permission-denied`), trial balance (`Sum(debits) === Sum(credits)`), Hamilton sum invariant, concurrent `Promise.all` duplicate approvals with identical `idempotencyKey`, and re-approving an already-approved submission with a *different* `idempotencyKey` (must fail).
4. **Minimum PoC Code for `E3` (Tenant/Owner Isolation & Revocation):**
   - Seeded dataset across two isolated emulated project IDs (`poc-bldg-1`, `poc-bldg-2`) with `owner` (`U1`), `tenant` (`U2`), `revoked` (`U3`), and `unitAccess` composite docs.
   - `e3-isolation-revocation.test.ts`: Tests `tenant` denial on `/ownerObligations`, `/financialAccounts`, and `owner_only` `/unitCharges`; tests **live `onSnapshot` listener cancellation / `PERMISSION_DENIED`** the moment `/members/U1.status` flips to `'revoked'`; tests that revoking `U1` in `poc-bldg-1` leaves `U1` active in `poc-bldg-2`.

### 3.3 Expected Evidence & Cleanup (`E1`–`E3`)
- **Evidence:** Vitest JSON/console report (`0 failed` across all suites), Firestore Rules coverage report, Trial Balance assertion log (`diff === 0`), and concurrent idempotency trace (`1` payment created, `1` receipt counter increment).
- **Cleanup:** Stop emulator processes (`Ctrl+C`), remove temporary emulator export/data directories, and delete/archive the disposable PoC directory before starting Phase 1 cleanly.

---

## 4. Live GCP Test Readiness (`L1`–`L6`)

### 4.1 Account & Project Separation Model
To test true ownership isolation without credential sharing:
1. **Platform Administrator Account:** Owns **`mk-hub-poc`** (Blaze plan; Cloud Run BFF running as `mk-platform-broker@mk-hub-poc.iam.gserviceaccount.com`; Firebase Hosting HTTPS PoC origin; reCAPTCHA Enterprise key for Hub).
2. **Building Owner A (Independent Google Account A):** Owns **`mk-tenant-spark-poc`** (**strictly Spark plan**, **ZERO billing account attached**).
3. **Building Owner B (Independent Google Account B):** Owns **`mk-tenant-blaze-poc`** (**Blaze plan**, Firestore + Storage + Functions v2 in `europe-west3` or `me-central1`).
4. **Building Owner C (Independent Google Account C — for `L6` Restore Non-Leakage):** Owns **`mk-tenant-restore-poc`** (**Blaze plan**, clean target project with **zero** prior IAM/service accounts from Owner B). *(Note: Using Account C guarantees `mk-tenant-spark-poc` under Account A remains untouched on Spark throughout the entire PoC.)*

### 4.2 Paid Resources & Billing Risk Disclosure (Mandatory Pre-Creation)

| Project & Owner | Paid Services Used | Free Quota / Regional Caveat (`VERIFIED BY OFFICIAL DOCUMENTATION`) | Exact Billing Risk Before Creation |
|---|---|---|---|
| **`mk-hub-poc`** (Platform Admin) | Cloud Run BFF, Cloud Build, Artifact Registry, Firebase Hosting, reCAPTCHA Enterprise | Cloud Run 2M req/mo; Cloud Build 2,500 min/mo; **Artifact Registry 0.5 GiB across billing account**; reCAPTCHA 10K assessments/mo. | Artifact Registry storage >0.5 GiB billed ~$0.10/GB-mo. **Budget alerts do NOT stop billing.** |
| **`mk-tenant-spark-poc`** (Owner A) | Firebase Auth, Cloud Firestore | Spark hard-capped ($0.00). No billing account linked. | **$0.00 financial risk** (API calls beyond free daily caps return quota errors instead of charging). |
| **`mk-tenant-blaze-poc`** (Owner B) | Cloud Storage (`europe-west3`/`me-central1`), Cloud Functions v2, Cloud Build, Artifact Registry (`gcf-artifacts`), App Check reCAPTCHA Enterprise, `gcloud firestore export` (`L6`) | **Cloud Storage 5 GB Always Free EXCLUDES `europe-west3` & `me-central1` (charged from byte 1)**. Functions 2M/mo free; **Artifact Registry only 0.5 GiB across entire billing account**. | **Immediate non-zero micro-billing** on Storage objects + GCS export + any Artifact Registry container layers >0.5 GiB (shared across Owner B's billing account!). **GCP Budget Alerts are notifications only, NOT spending caps.** |
| **`mk-tenant-restore-poc`** (Owner C) | Cloud Storage (`europe-west3`/`me-central1`), Cloud Functions v2, Artifact Registry, `gcloud firestore import` | Same Blaze limits as Owner B. | Charged from byte 1 on Storage/GCS import bucket + Artifact Registry over 0.5 GiB until **Section 5 Mandatory Teardown** deletes the project. |

### 4.3 Non-Sharing Credential Boundary
- **Developer / Test Operator** NEVER asks any Building Owner for: Google account passwords, 2FA/backup codes, private keys, downloaded Service Account `.json` private key files, OAuth refresh tokens, or billing/credit-card details.
- Owners execute project creation, IAM bindings, rule/function deploys, and cleanup inside **their own authenticated Google Cloud Shell / GCP Console**, sharing **only** public config (`projectId`, `firebaseWebConfig`, `mk-auth-signer` email, function URL) and **redacted** verification outputs (`get-iam-policy`, billing SKU screenshots).

*(See `PHASE_0_1_2_OWNER_ACTION_CHECKLIST.md` for the complete step-by-step owner/admin/developer runbook.)*

---

## 5. Required Security Test Enhancements (Closing Phase 0.1.2 Gaps)

Before marking PoC execution complete, the following **8 mandatory security scenarios** must be explicitly executed across `E1`–`E3` and `L1`–`L6`:

| # | Security Scenario | Current Plan Coverage & Gap | Required Test Addition (`E*` / `L*`) |
|---|---|---|---|
| **1** | **Active Session After Membership Revocation** | `ID-05`/`L1` checked "refresh views"; `E3` only checked post-revocation query. Missing live listener test while 1h ID token is still valid. | Keep an active `onSnapshot` listener + cached 1h ID token open for `U1`; Admin sets `/members/U1.status = 'revoked'` (and calls `revokeRefreshTokens(U1)` on Blaze). Assert active listener fires `PERMISSION_DENIED` within seconds and subsequent reads/writes fail immediately without waiting for token expiry. |
| **2** | **Old Custom-Token Replay** | Not explicitly tested in `L1`/`ID-06`. | Capture Custom Token `CT_1` (`exp = iat + 300`). **(a)** Wait >300s (or test expired token) -> `signInWithCustomToken` rejects (`auth/invalid-custom-token` / expired). **(b)** Revoke `U1` (`/members/U1.status = 'revoked'` + Hub `linkStatus = 'revoked_hint'`) -> replay fresh unused `CT_1` -> Platform refuses minting a new token, and even if `CT_1` is replayed directly to Tenant Auth on Spark, Tenant Firestore Rules reject 100% of reads/writes (`PERMISSION_DENIED`). |
| **3** | **Cross-Tenant Token Replay** | Partially covered in `ID-06`/`L1` Step 6. | Explicitly execute 3 vectors: (a) Tenant 1 Custom Token -> `signInWithCustomToken(tenant2Auth, CT_1)` (`auth/invalid-custom-token`), (b) Tenant 1 Firebase ID Token -> Firestore REST `GET` against Tenant 2 (`401`/`403` audience mismatch), (c) Platform `hubApp` ID Token -> Tenant 2 Firestore REST (`401`/`403`). |
| **4** | **Independent Membership Revocation** | `L1` Step 5 mixed IAM binding deletion with `/members/U1` revocation. | Revoke **only** `/members/U1` inside Tenant 1 (leaving Tenant 1 `mk-auth-signer` IAM intact!). Confirm Tenant 1 rejects `U1` while **(a)** `U2` in Tenant 1 still works and **(b)** `U1` in Tenant 2 (`mk-tenant-blaze-poc`) continues reading/writing normally. |
| **5** | **Unauthorized Financial Writes** | `E1`/`E2` covered treasurer direct writes & resident doc writes, but missed resident Cloud Function calls and multi-unit `unitAllocations[1]` forgery. | Test: (a) Resident & Treasurer direct SDK writes to all posted financial collections (`PERMISSION_DENIED` in both `E1` Spark & `E2` Blaze), (b) Resident invoking `generateAssessmentRun` / `approvePaymentSubmission` / `reverseTransaction` Cloud Functions (`permission-denied`), (c) Resident submitting `paymentSubmissions` with `unitAllocations[0]` owned + `unitAllocations[1]` unowned (`PERMISSION_DENIED`). |
| **6** | **Duplicate Payment Approval & Idempotency** | `E2` only checked sequential same-`idempotencyKey`. | Test: (a) **Concurrent** `Promise.all([approve(sub1, K1), approve(sub1, K1)])` -> 1 payment, `nextSeq` increments by 1, 1 ledger entry, (b) Sequential `approve(sub1, K2)` using a **different** `idempotencyKey` after `sub1` is already `approved` -> MUST fail (`failed-precondition`) and never double-post. |
| **7** | **Backup Restoration Without Inherited IAM Permissions** | `L6` mentioned verifying clean IAM, but lacked explicit rogue-principal & revoked-user carry-forward tests. | Seed `mk-tenant-blaze-poc` with a dummy viewer IAM principal (`test-auditor-iam`) + `mk-auth-signer-src` + revoked user `U_revoked`. Run export -> clean-room restore to `mk-tenant-restore-poc` (Owner C). Diff `gcloud projects get-iam-policy` + `gcloud iam service-accounts list`: assert **zero** source IAM principals/SAs exist on Target; assert `U_revoked` remains `PERMISSION_DENIED` on Target; assert Trial Balance, sub-ledgers, SHA-256, and `nextSeq > max(receiptSeq)`. |
| **8** | **Shared-Device Logout & Memory Cache Isolation** | `PWA-02` still referenced obsolete `tenant_U1_B1` IndexedDB purge. | Update `PWA-02`/`L5`: Verify `memoryLocalCache()` produces **zero** Tenant IndexedDB DBs on Chrome DevTools & Safari Web Inspector; verify Workbox `CacheStorage` holds **zero** Firestore/Storage/`/v1/*` entries; test normal sign-out (`terminate` + `deleteApp` + draft wipe), abrupt tab close/reopen, and offline-revocation reconnect -> User B sees zero traces of User A. |

---

## 6. Controlled Pre-PoC Transition Path (Phase 1 Remains Blocked)

To move safely from **Phase 0.1.2 (Current)** to **Passing PoC Gate**:
1. **Step 1 (Pre-PoC Fixes — Docs Only, if authorized):** Patch the `PWA-02`, `L1` Step 5, `L6` Owner C, and `SECURITY_THREAT_MODEL.md` `[0..N]` rule defects identified in Section 1.
2. **Step 2 (Disposable PoC Sandbox Build — Isolated from `src/`):** Build the minimum emulator tests (`E1`–`E3`) + live PoC BFF/Functions/PWA harness (`L1`–`L6`) in a disposable test-only location.
3. **Step 3 (Local Gate):** Run `E1`–`E3` locally via Firebase Emulator Suite until 100% pass with archived JSON/log evidence.
4. **Step 4 (Owner-Operated Live Gate):** Execute `PHASE_0_1_2_OWNER_ACTION_CHECKLIST.md` across `L1`–`L6`, capture redacted evidence, and immediately execute **Mandatory Post-PoC Teardown** to eliminate ongoing Blaze charges.
5. **Step 5 (Gate Decision):** Update `PHASE_0_1_DECISION_LOG.md` with actual `L1`–`L6` outcomes (`VERIFIED BY EXECUTABLE PROOF OF CONCEPT` or fallback selection) before lifting the Phase 1 block.
