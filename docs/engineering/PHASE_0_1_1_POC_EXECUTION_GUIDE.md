# MK Building Manager — Phase 0.1.1 PoC Execution & Verification Guide

**Document Status:** Phase 0.1.3 Reconciled Execution Runbook (NOT YET EXECUTED; paired with `PHASE_0_1_3_ISOLATED_POC_DESIGN.md` & `PHASE_0_1_3_ACCEPTANCE_MATRIX.md`)  
**Purpose:** Provide an unambiguous, step-by-step live validation protocol separating **Firebase Local Emulator** tests from **Real Google Cloud / Firebase** tests, with explicit pass/fail criteria, evidence capture, and cleanup procedures.  
**Gate Rule:** Phase 1 application build remains **BLOCKED** until `L1`–`L6` and `E1`–`E3` complete with archived evidence.

---

## 1. Test Environment Separation (Critical Boundary)

| Environment | What It CAN Prove | What It CANNOT Prove |
|---|---|---|
| **Firebase Local Emulator Suite** (`E1`–`E3`) | Firestore & Storage Security Rules syntax/RBAC, Cloud Function atomic transactions, Hamilton rounding, idempotency, Spark-mode rule lockouts. | Cross-project IAM `signBlob`, Spark vs Blaze billing restrictions, real `identitytoolkit` custom token verification, App Check reCAPTCHA Enterprise scoring, `gcloud` export/restore. |
| **Real GCP / Firebase Sandbox** (`L1`–`L6`) | Everything above in live Google Cloud infrastructure across independently owned Google accounts & projects. | N/A (authoritative PoC proof). |

---

## 2. Local Emulator Test Specifications (`E1`–`E3`)

### `E1`: Spark Non-Production Financial Lockout Rules
- **Prerequisites:** Local Firebase Emulator Suite (`firestore` + `auth`); `firestore.spark.rules` loaded in isolated PoC sandbox.
- **Actions:** Authenticate as (a) `owner`/`resident`, (b) `tenant`, (c) `treasurer`, (d) `super_owner`. Attempt `create`/`update`/`delete` on `/assessments`, `/unitCharges`, `/ownerObligations`, `/payments`, `/paymentAllocations`, `/unitCredits`, `/ownerCredits`, `/ledgerEntries`, `/counters`, `/idempotencyKeys`, `/expenses`, `/auditLogs`. Also test valid 2-unit `reference_only` `/paymentSubmissions` creation plus negative attacks (empty `unitAllocations`, missing fields, duplicate `unitId`, float/negative `claimedMinor`, sum mismatch, unowned `unitAllocations[1]`, `size() == 4`).
- **Expected Result & Pass Criteria:** 100% of writes to posted financial collections and `/auditLogs` are **DENIED** (`PERMISSION_DENIED`) for all roles including `treasurer` and `super_owner`. Valid bounded (`<= 3`) `reference_only` `/paymentSubmissions` `create` succeeds; all 9 negative submission/update/delete attacks return `PERMISSION_DENIED`.
- **Evidence to Capture:** Vitest / `@firebase/rules-unit-testing` JSON test output (`0 failed`).
- **Fail Condition:** Any client write to posted financial collections or any invalid `unitAllocations` forgery succeeds in Spark rules.

### `E2`: Blaze Production Financial Cloud Functions & Rules Lockout
- **Prerequisites:** Local Emulator Suite (`firestore`, `auth`, `functions`); `firestore.blaze.rules` + PoC functions loaded.
- **Actions:**
  1. Direct client SDK writes as `treasurer`/`super_owner` to `/payments`, `/ledgerEntries`, `/counters`, `/assessments` (bypassing functions).
  2. Resident (`owner`/`tenant`) directly invokes `generateAssessmentRun`, `approvePaymentSubmission`, `reverseTransaction`.
  3. Call `generateAssessmentRun` (50 units, irregular `areaMilliSqm`), `submitPaymentSubmission` (4 units), `approvePaymentSubmission` concurrently (`Promise.all`) with identical `idempotencyKey`, re-call `approvePaymentSubmission` on the already-approved submission with a **different** `idempotencyKey`, and call `reverseTransaction`.
- **Expected Result & Pass Criteria:** Direct client SDK writes and resident Function calls fail (`PERMISSION_DENIED` / `permission-denied`); Function invocations succeed atomically with `Sum(debits) === Sum(credits)`, `Sum(unitCharges) === totalTargetMinor`, gapless `RCP-*` counters, concurrent identical call posts once, and already-approved re-approval with a new key fails (`failed-precondition`).
- **Evidence to Capture:** Emulator test log + assertion dump of trial balance (`diff === 0`) + concurrency log.
- **Fail Condition:** Any client write bypasses functions, resident executes admin function, rounding sum differs by >= 1 minor unit, or duplicate/already-approved payment posts twice.

### `E3`: Tenant vs. Owner & Active Revocation Rules Isolation
- **Prerequisites:** Local Emulator Suite (`singleProjectMode: false`) with `poc-bldg-1` and `poc-bldg-2` seeded (`owner` `U1`, `tenant` `U2`, `revoked` `U3`).
- **Actions:** `U2` queries `/ownerObligations`, `/financialAccounts`, and `owner_only` vs `occupant_payable` `/unitCharges`; `U3` queries any collection; hold live `onSnapshot` open on `poc-bldg-1/units` as `U1` (valid cached token) while flipping `poc-bldg-1/members/U1.status = 'revoked'`; query `poc-bldg-2/units` as `U1`.
- **Expected Result & Pass Criteria:** All unauthorized reads return `PERMISSION_DENIED`; `U2` reads only `occupant_payable` charges for their active unit; `U1` live listener terminates immediately with `PERMISSION_DENIED` while `poc-bldg-2` continues reading cleanly.
- **Evidence to Capture:** Rules unit test report + live `onSnapshot` revocation trace.

---

## 3. Live Google Cloud & Firebase Integration Tests (`L1`–`L6`)

*All `L*` tests require real Google Cloud / Firebase sandbox projects across two distinct Google accounts (Platform Operator Account + Building Owner Account).*

### `L1`: Cross-Project `signBlob` Identity PoC on Spark & Blaze (Replaces Abstract T1)
- **Prerequisites:**
  - `mk-hub-poc` (Platform Account, Blaze, Cloud Run BFF running as `mk-platform-broker@mk-hub-poc.iam.gserviceaccount.com`).
  - `mk-tenant-spark-poc` (**Owner Google Account A**, **strictly Spark plan**, NO billing linked; APIs enabled: `iam.googleapis.com`, `iamcredentials.googleapis.com`, `identitytoolkit.googleapis.com`, `firestore.googleapis.com`).
  - `mk-tenant-blaze-poc` (**Owner Google Account B**, **Blaze plan** in `europe-west3` or `me-central1`).
  - Inside each tenant project: create `mk-auth-signer@<tenant>.iam.gserviceaccount.com` with **zero project-level IAM roles**, and grant `roles/iam.serviceAccountTokenCreator` on that SA resource to `mk-platform-broker@...`.
- **Required Owner Permissions:** Building Owner holds `roles/owner` on the tenant project during setup to create `mk-auth-signer` and attach the resource-level IAM binding.
- **Exact Actions:**
  1. Sign in once to `mk-hub-poc` (`globalUid = U1`) -> capture `PlatformIdToken`.
  2. Call BFF to mint custom tokens via `projects/-/serviceAccounts/mk-auth-signer@<tenant>.iam.gserviceaccount.com:signBlob` for both `mk-tenant-spark-poc` and `mk-tenant-blaze-poc`.
  3. In browser PoC harness, execute `signInWithCustomToken` against both `FirebaseApp` instances.
  4. Verify `currentUser.uid` in both projects and query `/members/U1` in both Firestores.
  5. **Separated 4-Way Revocation Tests (Do NOT conflate user revocation with building IAM removal):**
     - `L1-REV-1` (Single-user membership revocation): Owner A flips `mk-tenant-spark-poc/members/U1.status = 'revoked'` **with `mk-auth-signer` IAM intact** while `U1` holds an open `onSnapshot` listener -> confirm immediate `PERMISSION_DENIED` for `U1`, while `U2` in Spark and `U1` in Blaze remain unaffected.
     - `L1-REV-2` (Auth refresh-token revocation): Owner B calls `revokeRefreshTokens(U1)` on `mk-tenant-blaze-poc` -> verify Blaze Function `verifyIdToken(..., true)` rejects `U1`.
     - `L1-REV-3` (Broker IAM revocation): Owner A removes `roles/iam.serviceAccountTokenCreator` from `mk-platform-broker` on `mk-auth-signer` -> verify building-wide `signBlob` fails `403` for ALL users while existing tenant data remains intact.
     - `L1-REV-4` (Signer SA disable/delete): Owner A disables/deletes `mk-auth-signer` at end of `L1`.
  6. **Replay Tests:** Replay expired (>300s) and post-revocation unused `CT_1` (`L1-REPLAY-1`); replay `CT_1 -> Tenant2`, `Tenant1 ID Token -> Tenant2 REST`, and `PlatformIdToken -> Tenant2 REST` (`L1-REPLAY-2`).
- **Expected Results & Pass Criteria:**
  - `signBlob` succeeds on **both** Spark and Blaze tenant projects (OR exact failure on Spark is recorded, confirming whether `roles/firebaseauth.admin` is required or Spark blocks cross-project `signBlob`).
  - `tenant1.auth.currentUser.uid === tenant2.auth.currentUser.uid === U1`.
  - Each of `L1-REV-1`..`L1-REV-4` exhibits its exact isolated blast radius; all replay attacks return `auth/invalid-custom-token`, `401`, `403`, or `PERMISSION_DENIED`.
- **Evidence to Capture:** Redacted `gcloud iam service-accounts get-iam-policy` output, decoded JWT claims (`iss`, `sub`, `aud`, `uid`, `exp` without signature), listener error logs, HTTP status codes, Firestore Rules evaluation response.
- **Failure Conditions & Branch Action:** If Spark `mk-tenant-spark-poc` rejects `signBlob` or `signInWithCustomToken` with zero-role SA: (a) test adding `roles/firebaseauth.admin` to `mk-auth-signer` (still zero Firestore/Storage access), (b) if Spark still blocks `signBlob`, mark Standard Spark `signBlob` `NOT FEASIBLE` and activate Fallback 1 (Blaze Tenant Function) / Fallback 3 (Local Auth Link).

### `L2`: Firebase Storage Provisioning & Regional Billing Observation
- **Prerequisites:** `mk-tenant-spark-poc` (Owner A, Spark) and `mk-tenant-blaze-poc` (Owner B, Blaze, bucket explicitly created in `europe-west3` or `me-central1`).
- **Required Owner Permissions:** Owner A (`roles/owner` Spark) + Owner B (`roles/owner` / Billing viewer Blaze).
- **Exact Actions:**
  1. Attempt default Storage bucket provisioning / upload on `mk-tenant-spark-poc`.
  2. Provision bucket in `europe-west3` or `me-central1` on `mk-tenant-blaze-poc`, verify actual region via `gcloud storage buckets describe gs://<bucket> --format="value(location)"` (must not be `US`), upload 5 compressed WebP receipts (<300 KB each) and 1 PDF, plus negative uploads (`.svg`, `.html`, >5 MiB).
  3. Inspect GCP Billing Cost Table after 24–48h.
- **Expected Results & Pass Criteria:** Spark returns documented `402`/`403` Blaze requirement; Blaze bucket region confirmed non-US, valid uploads succeed with Storage Rules rejecting `.svg`/`.html`/>5 MiB; Billing table confirms regional SKU accrual from byte 1.
- **Evidence to Capture:** Console/CLI error from Spark, `gcloud storage buckets describe` output, Storage Rules rejection log for `.svg`/`.html`, masked GCP Billing SKU screenshot.
- **Failure Conditions:** Bucket defaults silently to `US`, uploading `.html`/`.svg` succeeds, or undocumented charges appear.

### `L3`: Cloud Functions v2 Deployment & Artifact Registry Cost Check
- **Prerequisites:** `mk-tenant-blaze-poc` (Owner B, Blaze).
- **Required Owner Permissions:** Owner B `roles/owner` (or Cloud Functions Developer + Service Account User + Artifact Registry Admin).
- **Exact Actions:** Deploy `exchangePlatformToken` + financial Cloud Functions (`gen2`) + `firestore.blaze.rules`, run 3 redeployments, configure Artifact Registry cleanup policy on `gcf-artifacts` repository (noting 0.5 GiB free tier is shared across Owner B's entire billing account), test live `treasurer` SDK bypass + resident Function rejection + concurrent `approvePaymentSubmission`, inspect Artifact Registry storage size & Cloud Build minutes.
- **Expected Results & Pass Criteria:** Functions deploy cleanly, `allow write: if false` blocks direct client writes, Artifact Registry image size and `gcf-artifacts` cleanup policy verified.
- **Evidence to Capture:** `gcloud artifacts docker images list` size output, function invocation logs, masked billing SKU snapshot.
- **Failure Conditions:** Artifact Registry exceeds 0.5 GiB unchecked across routine deploys without cleanup policy working.

### `L4`: App Check & reCAPTCHA Enterprise 7-Day TTL Assessment Verification
- **Prerequisites:** `mk-hub-poc` + `mk-tenant-blaze-poc` registered with reCAPTCHA Enterprise on a **real HTTPS test origin** (NO App Check debug tokens!).
- **Exact Actions:** Set App Check Token TTL = 7 days (`604800s`), enforce App Check on Firestore & Storage, perform 500 reads/writes across 2 sessions, verify assessment count in reCAPTCHA dashboard; send 1 unattested REST request without `X-Firebase-AppCheck` header.
- **Expected Results & Pass Criteria:** Unattested request fails (`401`/`PERMISSION_DENIED`); reCAPTCHA assessment count remains <= 5 assessments (well within 10K/month free tier).
- **Evidence to Capture:** `curl` unattested failure output + reCAPTCHA Enterprise metrics screenshot.
- **Failure Conditions:** Debug token used by mistake (`0` assessments), every Firestore read triggers a reCAPTCHA assessment, or unattested REST request succeeds.

### `L5`: Shared-Device `memoryLocalCache()` Verification & iOS Safari PWA Test
- **Prerequisites:** Desktop Chrome + physical iOS Safari device (standalone Home Screen PWA + Safari tab) running HTTPS PoC PWA.
- **Exact Actions:** Sign in as User A -> view Building 1 financial ledger -> inspect Chrome DevTools `Application -> IndexedDB` & `CacheStorage` -> test: (a) clean sign-out -> User B sign-in, (b) abrupt tab close / crash -> reopen, (c) remote `/members/UserA.status = 'revoked'` while active -> `terminate(db)` + `deleteApp()` + workspace exit.
- **Expected Results & Pass Criteria:** **Zero** Firestore IndexedDB databases exist for Tenant Building 1 (`memoryLocalCache()` active); Workbox `CacheStorage` contains zero Firestore/Storage/`/v1/*` URLs; User B sees zero traces of User A. *(Note: RAM eviction/remote revocation cannot erase data already copied/screenshotted prior to close/revocation.)*
- **Evidence to Capture:** DevTools IndexedDB & CacheStorage screenshots on Chrome and Safari Web Inspector.
- **Failure Conditions:** Any tenant ledger document or signed Storage URL appears in IndexedDB or Workbox `CacheStorage`.

### `L6`: Live Backup, Clean-Room Restore & Permission Non-Leakage Verification
- **Prerequisites:** `mk-tenant-blaze-poc` (Source, Owner B) populated with 10 units, co-owners, tenants, 2 assessments, multi-unit payments, 1 reversal, Storage receipts, **1 revoked user `U_revoked`**, and **1 dummy collaborator IAM binding (`roles/viewer`)**; plus a fresh `mk-tenant-restore-poc` (Target, **Owner C — distinct 3rd Google account**).
- **Required Owner Permissions:** Source Owner B (`super_owner` + `roles/owner`) + Target Owner C (`roles/owner`).
- **Exact Actions:**
  1. Owner B exports Source Firestore + Storage + `firestore.rules` + `storage.rules` + `firestore.indexes.json` + SHA-256 `manifest.json` (and verifies export works even with `planTier = 'free'` / `'canceled'`).
  2. Intentionally verify old IAM bindings/service accounts (dummy collaborator + Source `mk-auth-signer`) from Source are **NOT** copied to Target.
  3. Owner C provisions fresh `mk-auth-signer` on Target, deploys clean rules/functions, runs idempotent Restore Importer + Post-Restore Integrity Verifier.
  4. Update Platform `buildings/{buildingId}.tenantProjectId` -> Target; log in as active `U1` (succeeds) and `U_revoked` (denied).
- **Expected Results & Pass Criteria:** 100% document count & SHA-256 match; `Sum(debits) === Sum(credits)`; `Sum(unitCharges.remainingMinor) === FinancialAccount(1200)`; `counters.nextSeq > max(receiptSeq)`; `U1` logs in seamlessly with identical `globalUid` and views restored receipts; `U_revoked` gets `PERMISSION_DENIED`; old Source IAM principals have **zero** access to Target.
- **Evidence to Capture:** Integrity verifier JSON report, `gcloud projects get-iam-policy` & `service-accounts list` diffs showing clean Target IAM, resident login + revoked denial verification logs.
- **Failure Conditions:** Trial balance mismatch >= 1 minor unit, broken Storage receipt paths, `U_revoked` succeeds, or leftover Source IAM principals on Target.

---

## 4. Mandatory Cleanup & Resource Deletion Procedure (After PoC)

To prevent orphaned cloud projects or ongoing Artifact Registry / Cloud Storage micro-charges after PoC completion:
1. **Unlink & Delete Cloud Functions / Containers:** `gcloud functions delete ...` and delete Artifact Registry repositories in `mk-tenant-blaze-poc` and `mk-hub-poc`.
2. **Empty & Delete Cloud Storage Buckets:** `gcloud storage rm -r gs://<poc-bucket>` to eliminate ongoing regional storage fees.
3. **Revoke Cross-Project IAM Bindings:** Delete `mk-auth-signer` service accounts and remove `roles/iam.serviceAccountTokenCreator` bindings.
4. **Unlink Billing & Delete Sandbox Projects:**
   - Unlink billing account from `mk-tenant-blaze-poc` and `mk-hub-poc` (`gcloud billing projects unlink <project-id>`).
   - Delete all PoC projects (`gcloud projects delete mk-hub-poc mk-tenant-spark-poc mk-tenant-blaze-poc mk-tenant-restore-poc`).
5. **Purge Local Test Artifacts:** Delete any temporary local emulator data and confirm zero test credentials remain on disk.
