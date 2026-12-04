# MK Building Manager — Phase 0.1 / 0.1.1 Feasibility & Acceptance Test Plan

**Document Status:** Phase 0.1.3 Reconciled Specification (Detailed execution commands, fail criteria, and cleanup procedures are in `PHASE_0_1_1_POC_EXECUTION_GUIDE.md` and `PHASE_0_1_3_ACCEPTANCE_MATRIX.md`)  
**Execution Status:** **NOT EXECUTED** (Documentation-Only Phase; zero tests have been run)  
**Gate Policy:** Phase 1 application development remains **BLOCKED** until Emulator Suites `E1`–`E3` and Live GCP Suites `L1`–`L6` execute with recorded passing evidence.

---

## 1. Test Suite T1: Cross-Project Global Identity PoC (Live GCP/Firebase Sandbox)

*Objective: Prove whether `TenantAuth.uid === PlatformAuth.uid` via cross-project `iam.serviceAccounts.signBlob` works reliably on both Spark and Blaze tenant projects.*

### Preconditions
- 1 Platform Hub Firebase Project (`mk-hub-poc`, Blaze for Cloud Run BFF).
- 2 Independently Owned Tenant Firebase Projects created under **different** Google accounts:
  - `mk-tenant-spark-poc` (**strictly Spark plan**, no billing account attached).
  - `mk-tenant-blaze-poc` (Blaze plan, `europe-west3` or `me-central1`).
- Minimal `mk-auth-signer` service account inside each tenant project with **zero** project-level IAM roles, and `roles/iam.serviceAccountTokenCreator` granted on that service account resource to `mk-platform-broker@mk-hub-poc.iam.gserviceaccount.com`.

### Mandatory 6-Step Verification Scenarios

| Test ID | Scenario | Exact Verification Steps & Expected Result | Pass Criteria |
|---|---|---|---|
| **ID-01** | **Single Global Sign-In** | User signs in once via `hubApp` (Email/Password or Google Sign-In) and receives `PlatformIdToken` (`globalUid = U1`). | `hubApp.auth.currentUser.uid === U1`; no second login prompt occurs. |
| **ID-02** | **Join Two Independent Projects** | Using valid building invites, user redeems membership in `mk-tenant-spark-poc` and `mk-tenant-blaze-poc` via BFF custom-token exchange (`signBlob`). | Both `signInWithCustomToken` calls succeed (`200 OK`); verify specifically whether Spark tenant project accepts `signBlob` custom token signed by zero-role `mk-auth-signer`. |
| **ID-03** | **Identical UID Invariant** | Inspect `getAuth(tenant1App).currentUser.uid` and `getAuth(tenant2App).currentUser.uid` and Firestore `request.auth.uid`. | Both equal `U1` (`Tenant1.uid === Tenant2.uid === Platform.uid`). |
| **ID-04** | **Independent Memberships & Unit Permissions** | Assign `U1` as `owner` of Unit `A-1` in Tenant 1 and `tenant` (restricted) of Unit `B-2` in Tenant 2. Query `/ownerObligations` and `/unitCharges` in both. | Tenant 1 allows owner reads on `A-1`; Tenant 2 blocks `/ownerObligations` and `owner_only` charges on `B-2` via Firestore Rules. |
| **ID-05** | **Separated Revocation Controls (`L1-REV-1..4`)** | Test independently: (1) Single-user `/members/U1.status = 'revoked'` in Tenant 1 with active `onSnapshot` (IAM intact), (2) `revokeRefreshTokens(U1)` on Blaze Tenant 2, (3) Removing `mk-platform-broker` IAM binding on `mk-auth-signer`, (4) Disabling/deleting `mk-auth-signer`. | `L1-REV-1` immediately breaks `U1` active listener/reads in Tenant 1 while `U2` in Tenant 1 and `U1` in Tenant 2 remain unaffected; `L1-REV-3`/`4` stop new building-wide `signBlob` minting without corrupting data. |
| **ID-06** | **Old & Cross-Tenant Token Replay Prevention** | Replay expired (>300s) and post-revocation unused Custom Token `CT_1`; pass `CT_1` to Tenant 2 `signInWithCustomToken`; pass Tenant 1 ID Token and `PlatformIdToken` to Tenant 2 Firestore REST. | Expired `CT_1` fails (`auth/invalid-custom-token`); post-revocation `CT_1` replay yields 100% `PERMISSION_DENIED` on Firestore Rules; cross-tenant/Platform replays fail with `auth/invalid-custom-token` / `401` / `403`. |

### Recorded Branch Outcomes
- **If ID-02 fails on Spark (e.g., `signBlob` rejected without billing or zero-role SA rejected by Identity Toolkit):** Record exact error code, test granting `roles/firebaseauth.admin` on `mk-auth-signer` (still zero Firestore/Storage access) vs switching Standard Mode to Fallback 1 (Blaze Tenant Cloud Function) or Fallback 3 (local Auth link mapping).

---

## 2. Test Suite T2: Firebase Storage, Spark Limits & App Check Verification

| Test ID | Scenario | Pass / Observation Criteria |
|---|---|---|
| **ST-01** | **Spark Storage Provisioning Check** | Attempt to provision default Cloud Storage bucket on `mk-tenant-spark-poc` -> confirm documented `402/403` Blaze requirement. |
| **ST-02** | **Spark Fallback Proof Flow** | Submit `PaymentSubmission` with `proofMode: 'reference_only'` on Spark project -> verify zero Storage dependency and clean Treasurer approval flow. |
| **ST-03** | **Blaze Regional Billing Check** | Provision Storage bucket in `europe-west3` / `me-central1` on `mk-tenant-blaze-poc`, upload 5 receipts, inspect GCP Billing SKU breakdown to verify real unit costs. |
| **ST-04** | **App Check 7-Day TTL Assessment Count** | Configure reCAPTCHA Enterprise with 7-day App Check TTL across 2 tenant apps; verify assessment count stays minimal (1–2 per user/week, not per Firestore read). |

---

## 3. Test Suite T3: Financial Security Boundary & Ledger Integrity (Emulator + Sandbox)

*Objective: Prove preventive enforcement in Blaze Server-Side Mode and verify exact boundaries of Spark Mode.*

| Test ID | Scenario | Expected Enforcement |
|---|---|---|
| **FIN-01** | **Resident Forgery & Multi-Unit Allocation Attacks** | Resident attempts direct SDK write to `/payments`, `/ledgerEntries`, `/unitCharges`, `/counters`, updating `/paymentSubmissions/{id}.status = 'approved'`, or submitting `unitAllocations` with empty list, duplicate `unitId`, float/negative amount, sum mismatch, or unowned `unitAllocations[1]`. | **DENIED** by Firestore Rules in both Blaze and Spark modes (`size() <= 3` bounded rules; `1..50` via Cloud Function). |
| **FIN-02** | **Blaze Preventive Ledger Lock & Function RBAC** | Authenticated `treasurer` attempts direct client SDK `addDoc` to `/ledgerEntries` or `/payments` (bypassing Tenant Cloud Function); `owner`/`tenant` attempts invoking financial Cloud Functions directly. | **DENIED** (`allow write: if false` on client writes; `permission-denied` on unauthorized Cloud Function callers). |
| **FIN-03** | **Tenant Cloud Function Invariant & Concurrency Tests** | Invoke `generateAssessmentRun` (50 units, Hamilton rounding), `submitPaymentSubmission` (multi-unit), `approvePaymentSubmission` concurrently (`Promise.all`) with same `idempotencyKey`, re-approve approved submission with *new* `idempotencyKey`, and `reverseTransaction`. | `Sum(debits) === Sum(credits)`, `Sum(unitCharges) === totalTargetMinor`, gapless receipt numbers, concurrent identical calls post once, already-approved submission rejects new key (`failed-precondition`). |
| **FIN-04** | **Tenant Isolation in Financial Views** | `tenant` member attempts to `get` or `list` `/ownerObligations`, `/financialAccounts`, or `owner_only` `unitCharges`. | **DENIED** by Firestore Security Rules. |

---

## 4. Test Suite T4: Backup, Restore & PWA Cache Isolation Test Plan

| Test ID | Scenario | Pass Criteria |
|---|---|---|
| **BKP-01** | **Clean-Room Export & Cross-Account Restore** | Populate Source Tenant Project (PoC `L6`: 10 units, 2 assessments, `U_revoked`, dummy collaborator IAM; Phase 2 pilot: 20 units, 3 cycles) with co-owners, tenants, partial payments, advance credits, 1 reversal, and Storage receipts. Export -> Restore into Owner C's fresh Target Project -> Update Platform pointer. |
| **BKP-02** | **Post-Restore Audit & IAM Non-Carryover** | Run automated verifier on Target Project: (a) 100% doc count & SHA-256 match, (b) `Sum(debits) === Sum(credits)`, (c) `Sum(unitCharges.remainingMinor) === Receivables 1200`, (d) `counters.nextSeq > max(receiptSeq)`, (e) Zero Source IAM principals or Source `mk-auth-signer` exist on Target, (f) `U1` reads restored receipts while `U_revoked` gets `PERMISSION_DENIED`. |
| **PWA-01** | **User & Building RAM Cache Isolation** | User A loads Building 1 financial views (`memoryLocalCache()`) -> signs out (`terminate()` + `deleteApp()`) -> User B signs in on same Chrome & iOS Safari PWA. | Zero Tenant Firestore IndexedDB DBs exist; Workbox `CacheStorage` holds zero Firestore/Storage/`/v1/*` entries; User B sees zero traces of User A. |
| **PWA-02** | **Tab Close, Crash & Live Revocation RAM Isolation** | (a) Force-close/crash browser while User A views Building 1, then reopen; (b) Keep Building 1 open as User A while Admin sets `/members/UserA.status = 'revoked'`. | Crash/close leaves **zero** Tenant Firestore records on disk (`memoryLocalCache()`); live revocation `PERMISSION_DENIED` triggers `terminate(db)` + `deleteApp()` + Tier-2 draft wipe and exits workspace. *(Limitation: cannot erase content manually copied/screenshotted prior to close/revocation.)* |
