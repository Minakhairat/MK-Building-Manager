# MK Building Manager — Phase 0.1.6 Live Cloud PoC Execution Plan (`L1`–`L6`)

**Document Status:** Phase 0.1.6 Planning & Audit Deliverable (**Planning Only — Zero Live Cloud Operations Executed**)  
**Final Phase 0.1.6 Gate Status:** **READY FOR OWNER REVIEW**  
**Live Cloud PoC (`L1`–`L6`) Execution Status:** **NOT AUTHORIZED / NOT STARTED**  
**Phase 1 Application Build Gate:** **BLOCKED**  

---

## 1. Mandatory Document Reconciliation & Gap Audit

This section reconciles `PHASE_0_1_2_OWNER_ACTION_CHECKLIST.md`, `PHASE_0_1_3_ACCEPTANCE_MATRIX.md`, `PHASE_0_1_4_POC_PREPARATION_REPORT.md`, `PHASE_0_1_4_LOCAL_TEST_RESULTS.md`, `PHASE_0_1_5_HARDENING_REPORT.md`, `PHASE_0_1_5_LOCAL_TEST_RESULTS.md`, and the supporting Phase 0.1.1/0.1.3 specs (`PHASE_0_1_1_POC_EXECUTION_GUIDE.md`, `PHASE_0_1_3_ISOLATED_POC_DESIGN.md`, `PHASE_0_1_FEASIBILITY_TEST_PLAN.md`) alongside read-only inspection of `/tmp/mk-poc-sandbox/live-harness/`.

### 1.1 Preserved `L1`–`L6` Definitions vs. Phase 0.1.6 Prompt Responsibility Discrepancies

Per engineering governance, existing canonical definitions in `PHASE_0_1_2_OWNER_ACTION_CHECKLIST.md` and `PHASE_0_1_3_ACCEPTANCE_MATRIX.md` are **preserved without silent renumbering**, and every discrepancy between them and the Phase 0.1.6 prompt scope summary is documented below:

| Test ID | Canonical Definition (`0.1.2` / `0.1.3` Docs) | Phase 0.1.6 Prompt Summary Description | Discrepancy & Reconciliation Rule |
|---|---|---|---|
| **`L1`** | Cross-project `iam.serviceAccounts.signBlob`, custom-token exchange (`mk-tenant-spark-poc` + `mk-tenant-blaze-poc`), `UID === U1`, 4-way revocation (`L1-REV-1..4`), replay tests (`L1-REPLAY-1..2`). | IAM, service-account signing, custom-token exchange and revocation. | **Aligned.** |
| **`L2`** | Spark Storage refusal (`402/403`) + `reference_only` fallback; Blaze Storage bucket provisioning in `europe-west3`/`me-central1`, `storage.rules` enforcement, and 24–48h regional Billing SKU check. | Real Spark/Blaze Storage provisioning, access and billing constraints. | **Aligned** (with local `E4`/`E4b` rules verification now already passed in Phase 0.1.5). |
| **`L3`** | **Blaze Cloud Functions v2 financial enforcement** (`allow write: if false` + `generateAssessmentRun`, `approvePaymentSubmission`, `reverseTransaction`, `exchangePlatformToken` Sovereign Blaze deployment) **and Artifact Registry (`gcf-artifacts`) retention/cost check**. | *"Cross-project identity and authentication behavior."* | **DISCREPANCY:** Existing docs place cross-project identity (`signBlob`) in **`L1`** and reserve **`L3`** for Blaze Cloud Functions v2 + `exchangePlatformToken` Sovereign Blaze deployment + Artifact Registry. **Resolution:** Retain canonical `L3` scope (Functions v2 + `exchangePlatformToken` live cross-project/Sovereign Blaze identity parity + Artifact Registry), and ensure both cross-project identity parity (`L1`) and Sovereign Blaze `exchangePlatformToken` (`L3`) are explicitly verified. |
| **`L4`** | **App Check enforcement & reCAPTCHA Enterprise 7-day TTL (`604800s`) assessment check** (unattested REST block + `<= 5` assessments across 500 reads/writes). | *"Live Firebase Auth and App Check verification."* | **DISCREPANCY (Partial):** Existing docs test live Firebase Auth (`signInWithCustomToken` / `revokeRefreshTokens`) in **`L1`** and focus **`L4`** on App Check + reCAPTCHA Enterprise. **Resolution:** Retain canonical `L4` ID and explicitly test **live Firebase Auth session persistence/token refresh + App Check enforcement together** on the deployed HTTPS origin. |
| **`L5`** | **Shared-device `memoryLocalCache()` & iOS Safari / Chrome PWA validation** (`PWA-01` & `PWA-02`, Workbox `NetworkOnly`, tab close/crash/revocation RAM cleanup). | *"App Check quotas, Artifact Registry and browser/PWA behavior, including iOS Safari and Chrome."* | **DISCREPANCY:** Existing docs measure **Artifact Registry (`gcf-artifacts`)** in **`L3`** and **App Check / reCAPTCHA 10K/mo quota** in **`L4`**, keeping **`L5`** strictly for Chrome + physical iOS Safari PWA behavior. **Resolution:** Keep `L3` (Artifact Registry), `L4` (App Check quotas), and `L5` (Chrome + iOS Safari PWA) in their canonical test IDs, while adding an explicit cross-reference summary verifying all three before `L6`. |
| **`L6`** | Clean-room Firestore + Storage export/restore across distinct Google accounts (`Owner B` -> `Owner C`), Trial Balance & counter integrity, IAM/SA non-carryover, `U1` vs `U_revoked` verification. | Firestore backup, clean-room restore, data integrity and recovery verification. | **Aligned.** |

### 1.2 Additional Contradictions, Outdated Instructions & Readiness Gaps Found

1. **`live-harness/` Files Are Non-Functional Templates (Not Ready to Deploy As-Is):**
   - `/tmp/mk-poc-sandbox/live-harness/bff-server.ts` currently returns HTTP `501` (`Phase 0.1.4 local preparation only`) and does not yet verify `PlatformIdToken` or call `iamcredentials.googleapis.com` `signBlob`.
   - `/tmp/mk-poc-sandbox/live-harness/l1-replay-check.sh` and `l4-unattested-check.sh` are echo-only stubs (`exit 0`) with no live `curl` verification commands yet.
   - `/tmp/mk-poc-sandbox/live-harness/l6-restore-verifier.ts` implements only `verifyLedgerBalance(...)`; it does not yet verify `Sum(unitCharges.remainingMinor) === FinancialAccount(1200)`, `nextSeq > max(receiptSeq)`, 100% document count & SHA-256 `manifest.json`, or `get-iam-policy` diffs.
   - `/tmp/mk-poc-sandbox/live-harness/pwa-client/` lacks installed `node_modules` and lacks minimal Auth/App Check/`onSnapshot` revocation UI wiring.
   - `/tmp/mk-poc-sandbox/functions/src/index.ts` enforces `assertEmulatorEnvironment()` (`FUNCTIONS_EMULATOR === 'true'` and `demo-` project prefix) and leaves `exchangePlatformToken` as a `501` stub. Deploying it verbatim to `mk-tenant-blaze-poc` will abort immediately. **A Blaze-targeted live harness build inside `/tmp/mk-poc-sandbox/` (still isolated from `/app/applet/src/`) must be explicitly authorized before `L1`–`L6` starts.**
2. **Account Count Contradiction in `PHASE_0_1_1_POC_EXECUTION_GUIDE.md`:**
   - Line 47 states *"across two distinct Google accounts (Platform Operator Account + Building Owner Account)"*, whereas line 108, `PHASE_0_1_2_OWNER_ACTION_CHECKLIST.md`, and `PHASE_0_1_3_ACCEPTANCE_MATRIX.md` mandate **four distinct Google accounts** (`Platform Admin P`, `Owner A` Spark-only, `Owner B` Blaze Source, `Owner C` Blaze Restore Target). **Governing rule:** Enforce **4 distinct Google accounts** (`P`, `A`, `B`, `C`).
3. **`E1`–`E3` vs `E1`–`E4`/`E4b` Pre-Live Gate Documentation Lag:**
   - Phase 0.1.2/0.1.3 docs describe `E1`–`E3` (`11` tests) as the local gate and place Storage Rules validation solely in `L2`. Phase 0.1.5 added `E4` + `E4b` locally (`18/18` passing tests total) and caught/fixed a real immutability bug in `/tmp/mk-poc-sandbox/rules/storage.rules` (`resource == null` required on `allow create` because `uploadBytes` overwrites evaluate `create` rather than `update`). Also note `PHASE_0_1_3_ISOLATED_POC_DESIGN.md` wrote `< 5 * 1024 * 1024`, whereas `rules/storage.rules` & `E4` enforce `<= 5 * 1024 * 1024` (exact 5 MiB allowed, `5 MiB + 1 byte` denied).
4. **Teardown Timing Contradiction (`L2` 24–48h Billing Wait vs. Immediate Teardown):**
   - `L2` Step 6 requires waiting **24–48 hours** for GCP Billing SKU reporting on `mk-tenant-blaze-poc`, whereas Section 5 instructs executing teardown *"immediately after evidence archival"*. **Resolution:** Keep `mk-tenant-blaze-poc` alive only through `L2`–`L6` (during which the 24–48h `L2` billing delay elapses naturally while `L3`–`L5` execute), verify `L2`/`L3` SKUs, run `L6`, and then immediately execute Stage 5 teardown across all 4 projects, followed by the 72h post-deletion zero-spend check.
5. **Missing Owner Decisions Blocking Live Start:**
   - Named assignment of the 4 separate Google accounts (`P`, `A`, `B`, `C`).
   - Region choice (`europe-west3` vs `me-central1`) after verifying all required services (`Cloud Run`, `Cloud Functions v2`, `Artifact Registry`, `Firestore`, `Cloud Storage`) exist in the chosen region.
   - Explicit max spend limits and billing alert confirmation per Blaze account (`P`, `B`, `C`).
   - Pre-authorization of the Spark `L1` failure fallback branch (`roles/firebaseauth.admin` vs Fallback 1/3).
   - Physical iOS Safari device availability confirmation for `L5`.

---

## 2. Complete `L1`–`L6` Execution Matrix

### Cross-Reference Map (Preserving Canonical IDs + Prompt Topics)
- **`L1`:** IAM, `mk-auth-signer`, `signBlob` custom-token exchange, 4-way revocation (`L1-REV-1..4`), token replay (`L1-REPLAY-1..2`).
- **`L2`:** Spark vs Blaze Storage provisioning (`402/403` vs `europe-west3`/`me-central1`), `storage.rules` live enforcement, 24–48h billing SKU check.
- **`L3`:** Blaze Cloud Functions v2 financial enforcement, `exchangePlatformToken` live Sovereign Blaze identity parity check, Artifact Registry (`gcf-artifacts`) retention policy & cost check.
- **`L4`:** Live Firebase Auth + App Check 7-day TTL (`604800s`) enforcement & reCAPTCHA Enterprise 10K/mo quota check.
- **`L5`:** Browser/PWA behavior on Desktop Chrome + physical iOS Safari (tab & Home Screen PWA), `memoryLocalCache()`, Workbox `NetworkOnly`, tab close/crash/revocation isolation (referencing `L3` Artifact Registry & `L4` App Check quota metrics as final pre-restore readiness).
- **`L6`:** Firestore + Storage clean-room export/restore (`Owner B` -> `Owner C`), accounting integrity, IAM/SA non-carryover, recovery login verification.

---

### `L1` — Live Cross-Project IAM, `signBlob` Custom-Token Exchange & 4-Way Revocation

| Dimension | Specification |
|---|---|
| **Exact Objective** | Prove `TenantAuth.uid === PlatformAuth.uid` via cross-project `iam.serviceAccounts.signBlob` on both Spark (`mk-tenant-spark-poc`) and Blaze (`mk-tenant-blaze-poc`), verify 4 isolated revocation blast radii (`L1-REV-1..4`), and verify token expiry/cross-tenant replay rejection (`L1-REPLAY-1..2`). |
| **Firebase/GCP Services Involved** | `mk-hub-poc`: Firebase Auth, Cloud Run (BFF), Firebase Hosting (HTTPS origin), IAM/IAM Credentials. `mk-tenant-spark-poc` (Spark): Identity Toolkit, Firestore, IAM/IAM Credentials. `mk-tenant-blaze-poc` (Blaze): Identity Toolkit, Firestore, IAM/IAM Credentials. |
| **Required Project Ownership & Permissions** | `Platform Admin (P)`: `roles/owner` on `mk-hub-poc`. `Owner A`: `roles/owner` on `mk-tenant-spark-poc` (zero billing linked). `Owner B`: `roles/owner` on `mk-tenant-blaze-poc`. **No cross-owner project roles; zero Owner secrets shared.** |
| **Exact Resources to Create** | Projects `mk-hub-poc` (Blaze), `mk-tenant-spark-poc` (Spark), `mk-tenant-blaze-poc` (Blaze); runtime SA `mk-platform-broker@mk-hub-poc...`; signer SAs `mk-auth-signer@mk-tenant-spark-poc...` & `mk-auth-signer@mk-tenant-blaze-poc...` (zero project roles); resource-level `roles/iam.serviceAccountTokenCreator` binding on each `mk-auth-signer` granted to `mk-platform-broker`; seeded `/members/U1`, `/members/U2`, `/unitAccess`. |
| **Expected API Operations** | `iam.projects.serviceAccounts.create`, `iam.projects.serviceAccounts.setIamPolicy`, `iamcredentials.projects.serviceAccounts.signBlob`, `identitytoolkit.googleapis.com` (`signInWithCustomToken`, `revokeRefreshTokens`), Firestore document reads/`onSnapshot`/REST API calls. |
| **Required Test Identities & Roles** | `P`, `Owner A`, `Owner B` (project owners); Test Resident `U1` (`owner` of `Unit A-1` in Spark, restricted `tenant` of `Unit B-2` in Blaze); Test Resident `U2` (`active` member in Spark). |
| **Security Assertions** | (1) `mk-auth-signer` holds zero Firestore/Storage/project-level IAM roles. (2) `Tenant1.uid === Tenant2.uid === Platform.uid === U1`. (3) `L1-REV-1` breaks only `U1` in Spark without touching `U2` or Blaze. (4) `L1-REV-2` invalidates Blaze refresh tokens & `verifyIdToken(..., true)`. (5) `L1-REV-3` stops building-wide `signBlob` (`403`) without corrupting data. (6) `L1-REV-4` permanently terminates `mk-auth-signer` signing cleanly. |
| **Positive & Negative Test Cases** | **Positive:** Single sign-in on `mk-hub-poc`; exchange for `CT_1` (Spark) & `CT_2` (Blaze); `U1` reads `Unit A-1` in Spark & `occupant_payable` on `Unit B-2` in Blaze; `U2` in Spark & `U1` in Blaze remain working during `L1-REV-1`.<br>**Negative:** `U1` reads `/ownerObligations` in Blaze (`PERMISSION_DENIED`); expired `CT_1` (>300s) -> `auth/invalid-custom-token`; post-revocation unused `CT_1` -> platform refuses mint (`403`) and direct Spark Firestore reads return `PERMISSION_DENIED`; `CT_1 -> Tenant2` (`auth/invalid-custom-token`); `Tenant1 ID Token -> Tenant2 REST` (`401/403`); `PlatformIdToken -> Tenant2 REST` (`401/403`); `U2` mint after `L1-REV-3` (`403`). |
| **Expected Evidence & Logs** | Redacted `gcloud iam service-accounts get-iam-policy` outputs before/after `L1-REV-1` & `L1-REV-3`; decoded JWT claims (`iss`, `sub`, `aud`, `uid`, `exp` — never signatures/private keys); active `onSnapshot` `PERMISSION_DENIED` log; `curl` HTTP `401`/`403` traces (`l1-replay-check.sh`); exact Spark `signBlob` result/error if fallback needed. |
| **Cleanup & Rollback Steps** | Run `L1-REV-3` -> `L1-REV-4` (remove `roles/iam.serviceAccountTokenCreator` and disable/delete `mk-auth-signer` on Spark after `L1`; keep Blaze `mk-auth-signer` only until `L6`/Stage 5). If `L1` aborts mid-way, Owners immediately delete `mk-auth-signer` SAs. |
| **Acceptance Criteria** | `UID === U1` across both tenants (or documented Spark `signBlob` failure triggers approved fallback branch); 100% of `L1-REV-1..4` match exact blast radius; 100% of `L1-REPLAY-1..2` rejected. |
| **Failure & Stop Conditions** | **Stop & Branch:** If Spark rejects zero-role `signBlob`, test adding `roles/firebaseauth.admin` on `mk-auth-signer` (still zero Firestore/Storage access); if still rejected, record `NOT FEASIBLE` on Standard Spark and halt Standard Spark `signBlob` (evaluate Fallback 1/3). **Hard Fail:** Any cross-tenant token replay succeeds, or `L1-REV-1` breaks `U2`/Blaze. |

---

### `L2` — Real Spark/Blaze Storage Provisioning, Access & Regional Billing Constraints

| Dimension | Specification |
|---|---|
| **Exact Objective** | Prove Spark blocks default Cloud Storage bucket creation (`402/403`) while `reference_only` submissions work on Spark, verify regional Blaze Storage bucket location (`europe-west3` or `me-central1`), enforce `storage.rules` live (including `resource == null` immutability), and observe real byte-1 billing SKUs. |
| **Firebase/GCP Services Involved** | `mk-tenant-spark-poc` (Firebase Storage provisioning check + Firestore `reference_only`); `mk-tenant-blaze-poc` (Cloud Storage for Firebase, Firestore for cross-service rules, Cloud Billing). |
| **Required Project Ownership & Permissions** | `Owner A`: `roles/owner` on Spark project (NO billing account). `Owner B`: `roles/owner` + Billing Viewer (`roles/billing.viewer`) on Blaze project/billing account. |
| **Exact Resources to Create** | Blaze Storage bucket explicitly created in `europe-west3` or `me-central1` on `mk-tenant-blaze-poc`; deployed hardened `/tmp/mk-poc-sandbox/rules/storage.rules`; test `/paymentSubmissions/{submissionId}` documents; 5 compressed WebP receipts (<300 KB) + 1 PDF. |
| **Expected API Operations** | Storage bucket provisioning attempt on Spark (expected failure), `gcloud storage buckets create/describe`, `firebase deploy --only storage` (Storage Rules), Firebase Storage client `uploadBytes` / `getBytes` / `updateMetadata` / `deleteObject`, Billing Cost Table query. |
| **Required Test Identities & Roles** | `Owner A` (Spark console/CLI); `Owner B` (Blaze bucket & Billing Console); Resident `U1` (`owner` submitter), `U_treas` (`treasurer`), `U_other` (unauthorized neighbor), `U_revoked`. |
| **Security Assertions** | (1) Spark cannot provision Storage without Blaze. (2) Blaze bucket location is strictly `EUROPE-WEST3` or `ME-CENTRAL1` (never silent `US`). (3) Cross-service `firestore.get()` restricts create to active submitter and read to submitter/`treasurer`/`super_owner`/`auditor`. (4) `resource == null` blocks overwrites; `updateMetadata` and `deleteObject` fail; `.svg`/`.html`/spoofed MIME/>5 MiB rejected. |
| **Positive & Negative Test Cases** | **Positive:** Spark `proofMode: 'reference_only'` submission create; Blaze upload of 5 WebP (<300 KB) + 1 PDF by submitter; reads by submitter & treasurer.<br>**Negative:** Spark bucket creation (`402/403`); upload `.svg`, `.html`, `.js`, `0`-byte, `5 MiB + 1 byte`; overwrite existing proof path; `updateMetadata`/`deleteObject`; read/upload by unauthorized resident or `U_revoked` -> ALL denied (`403`). |
| **Expected Evidence & Logs** | Spark `402/403` error screenshot/CLI output; `gcloud storage buckets describe gs://<bucket> --format="value(location)"` output; upload/rejection HTTP logs; masked Billing Cost Table SKU screenshot after 24–48h showing byte-1 regional Storage accrual. |
| **Cleanup & Rollback Steps** | If bucket accidentally defaulted to `US`, immediately delete & recreate in `europe-west3`/`me-central1` before test uploads. Full bucket wipe & deletion (`gcloud storage rm -r gs://<bucket>` -> `gcloud storage buckets delete`) executes in Stage 5 after `L6`. |
| **Acceptance Criteria** | Spark blocks Storage; Blaze bucket region confirmed non-US; valid WebP/PDF succeed and all negative MIME/size/overwrite/RBAC vectors fail; Billing table shows non-zero byte-1 regional Storage SKU. |
| **Failure & Stop Conditions** | **Stop & Fix Immediately:** If bucket location is `US` multi-region, abort uploads and recreate bucket in target region. **Hard Fail:** Any `.svg`/`.html`/overwrite/unauthorized upload succeeds, or Spark provisions Storage without billing. |

---

### `L3` — Blaze Cloud Functions v2 Financial Enforcement, Cross-Project/Sovereign Auth & Artifact Registry

| Dimension | Specification |
|---|---|
| **Exact Objective** | Verify live Blaze Cloud Functions v2 (`allow write: if false` + transactional financial posting/idempotency + Sovereign `exchangePlatformToken` custom-token endpoint) and measure Artifact Registry (`gcf-artifacts`) container image accumulation & cleanup policy enforcement. *(Covers canonical `L3` + prompt's cross-project/Sovereign auth execution check.)* |
| **Firebase/GCP Services Involved** | `mk-tenant-blaze-poc`: Cloud Functions (2nd gen / Cloud Run underlying), Cloud Build, Artifact Registry (`gcf-artifacts`), Firestore, Identity Toolkit, Eventarc/PubSub (if triggered). `mk-hub-poc` (optional verification comparing Standard `signBlob` vs Sovereign `exchangePlatformToken`). |
| **Required Project Ownership & Permissions** | `Owner B`: `roles/owner` (or Cloud Functions Admin + Artifact Registry Admin + Service Account User) on `mk-tenant-blaze-poc`. |
| **Exact Resources to Create** | Live-ready Blaze functions bundle (stripped of `FUNCTIONS_EMULATOR === 'true'` abort guard, preserving production `projectId` checks) deploying `generateAssessmentRun`, `submitPaymentSubmission`, `approvePaymentSubmission`, `reverseTransaction`, `revokeTenantUserAuth`, and live `exchangePlatformToken`; deployed `firestore.blaze.rules`; Artifact Registry cleanup policy on `gcf-artifacts`. |
| **Expected API Operations** | `firebase deploy --only functions,firestore:rules` (initial + 3 redeployments), `gcloud artifacts docker images list`, `gcloud artifacts repositories set-cleanup-policies`, HTTPS `onCall` / `onRequest` calls, Firestore transactions. |
| **Required Test Identities & Roles** | `Owner B` (deployer & Billing viewer); `U_super` (`super_owner`), `U_treas` (`treasurer`), `U1` (`owner`), `U2` (`tenant`). |
| **Security Assertions** | (1) Direct client SDK writes by `treasurer`/`super_owner` to posted collections fail (`PERMISSION_DENIED`). (2) Resident `onCall` to admin financial functions fails (`permission-denied`). (3) Concurrent same-key and different-key `approvePaymentSubmission` post once only (`failed-precondition` on loser). (4) Sovereign `exchangePlatformToken` (if invoked on Blaze) issues tenant custom token verifying `uid` parity without exposing Platform IAM. (5) Artifact Registry cleanup policy prunes superseded `gcf-artifacts` images. |
| **Positive & Negative Test Cases** | **Positive:** Live 50-unit Hamilton assessment; 4-unit `submitPaymentSubmission`; `approvePaymentSubmission`; `reverseTransaction` with balanced ledger; Sovereign `exchangePlatformToken` smoke call; 3 redeployments followed by `gcf-artifacts` cleanup policy pruning.<br>**Negative:** `treasurer` direct `addDoc` to `/payments` or `/ledgerEntries`; `owner`/`tenant` calling `approvePaymentSubmission`; concurrent duplicate approvals -> exact single posting. |
| **Expected Evidence & Logs** | Cloud Functions execution logs; client `PERMISSION_DENIED` traces; `gcloud artifacts docker images list` before & after cleanup policy; cleanup policy JSON/screenshot; masked Cloud Build & Artifact Registry SKU Billing screenshot. |
| **Cleanup & Rollback Steps** | Delete superseded images via `gcf-artifacts` cleanup policy during test; delete all Functions (`gcloud functions delete ... --gen2`) and delete `gcf-artifacts` repository in Stage 5 immediately after `L6`. |
| **Acceptance Criteria** | All live financial invariants & locks pass identically to `E2`; `gcf-artifacts` cleanup policy runs/configures cleanly and total image storage footprint is documented against the 0.5 GiB account-wide free tier. |
| **Failure & Stop Conditions** | **Hard Fail:** Any client write bypasses `allow write: if false`, double payment posts, or Trial Balance != 0. **Cost Stop:** If Owner B's billing account shows unexpected non-free Artifact Registry growth across deploys, stop redeployments and purge images immediately. |

---

### `L4` — Live Firebase Auth Session Behavior & App Check 7-Day TTL / Quota Enforcement

| Dimension | Specification |
|---|---|
| **Exact Objective** | Prove live Firebase Auth token/session behavior paired with App Check + reCAPTCHA Enterprise (`604800s` = 7-day TTL) enforces attestation on Firestore & Storage while keeping reCAPTCHA assessments within the 10K/month free tier (`<= 5` assessments across 500 reads/writes). |
| **Firebase/GCP Services Involved** | `mk-hub-poc` & `mk-tenant-blaze-poc`: Firebase App Check, reCAPTCHA Enterprise, Firebase Auth (`identitytoolkit`), Cloud Firestore, Cloud Storage. *(Plus Firebase Hosting / Cloud Run real HTTPS origin.)* |
| **Required Project Ownership & Permissions** | `Platform Admin (P)`: `roles/owner` on `mk-hub-poc`. `Owner B`: `roles/owner` on `mk-tenant-blaze-poc`. |
| **Exact Resources to Create** | Real HTTPS PoC origin (`*.web.app` / Cloud Run URL — **strictly ZERO App Check debug tokens!**); reCAPTCHA Enterprise site keys bound to that HTTPS origin; App Check TTL set to `604800s` (7 days) and enforced on Firestore & Storage in `mk-tenant-blaze-poc`. |
| **Expected API Operations** | Browser reCAPTCHA Enterprise score exchange -> App Check token issuance -> 500 authenticated Firestore reads/writes + live Storage read across 2 sessions; unattested `curl` REST calls (`l4-unattested-check.sh`) omitting or tampering `X-Firebase-AppCheck`. |
| **Required Test Identities & Roles** | `Platform Admin (P)`, `Owner B` (App Check & reCAPTCHA console); Test Operator (`U1` authenticated via real Auth session). |
| **Security Assertions** | (1) Unattested Firestore REST & Storage requests fail (`401`/`PERMISSION_DENIED`). (2) Tampered `X-Firebase-AppCheck` token fails. (3) Real Auth + App Check browser sessions succeed across 500 operations without re-triggering reCAPTCHA per Firestore read (`<= 5` total assessments). |
| **Positive & Negative Test Cases** | **Positive:** 500 authenticated Firestore reads/writes + Storage read across 2 browser sessions on HTTPS origin; verify Auth session stays valid and reCAPTCHA assessments `<= 5`.<br>**Negative:** `curl` Firestore REST without `X-Firebase-AppCheck`; `curl` Storage upload without `X-Firebase-AppCheck`; tampered App Check header -> ALL rejected (`401`/`403`/`PERMISSION_DENIED`). |
| **Expected Evidence & Logs** | App Check 7-day TTL & Enforcement screenshots; `curl` rejection responses; reCAPTCHA Enterprise Metrics dashboard screenshot showing exact assessment count (`<= 5` and non-zero, proving no debug token bypass). |
| **Cleanup & Rollback Steps** | Unenforce App Check only if reverting a broken diagnostic test; full cleanup removes keys/apps/origin in Stage 5. |
| **Acceptance Criteria** | 100% of unattested/tampered requests rejected; 500 attested operations succeed; reCAPTCHA Enterprise count `1 <= count <= 5` (never `0` from debug tokens and never `~500`). |
| **Failure & Stop Conditions** | **Hard Fail:** `0` reCAPTCHA assessments (indicates debug token accidentally left active), `> 20` assessments for 2 sessions (indicates TTL caching broken -> risk of exceeding 10K/mo quota in production), or unattested REST request returns `200 OK`. |

---

### `L5` — Shared-Device `memoryLocalCache()`, Chrome & iOS Safari PWA + Quota/Registry Readiness

| Dimension | Specification |
|---|---|
| **Exact Objective** | Prove `memoryLocalCache()` + Workbox `NetworkOnly` leave zero tenant Firestore or Storage data on disk across Desktop Chrome AND physical iOS Safari (Safari tab + installed Home Screen PWA) through sign-out, user switching, abrupt tab close/crash, and live revocation — and confirm final pre-`L6` quota/registry posture (`L3` Artifact Registry + `L4` reCAPTCHA quotas). |
| **Firebase/GCP Services Involved** | `mk-hub-poc` (Firebase Hosting serving HTTPS PoC PWA shell); `mk-tenant-blaze-poc` (Firestore, Auth, Storage with App Check active). |
| **Required Project Ownership & Permissions** | `Platform Admin (P)` deploys HTTPS PWA shell; `Owner B` triggers `/members/UserA.status = 'revoked'` during live revocation sub-test. |
| **Exact Resources to Create** | Deployed `live-harness/pwa-client/` build (`vite-plugin-pwa`, Workbox `NetworkOnly` for `firestore.googleapis.com`, `firebasestorage.googleapis.com`, `identitytoolkit.googleapis.com`, `/v1/*`, `memoryLocalCache()`, `terminate()` + `deleteApp()`, and Tier-2 draft cleanup). |
| **Expected API Operations** | Browser PWA install & SW registration; Firestore `onSnapshot` / reads; Storage proof download; admin `/members/UserA` status update; DevTools/Web Inspector inspection. |
| **Required Test Identities & Roles** | Test Operator using two test residents (`User A` with Building 1 financial access, `User B` on same device/browser). |
| **Security Assertions** | (1) Zero Tenant Firestore IndexedDB databases exist at rest on Chrome or iOS Safari. (2) Zero Firestore/Storage/`identitytoolkit`/`/v1/*` responses in Workbox `CacheStorage`. (3) Sign-out (`PWA-01`), tab close/forced crash (`PWA-02a`), and live revocation `PERMISSION_DENIED` (`PWA-02b`) leave zero accessible User A records or Tier-2 drafts for User B. *(Documented limitation: cannot erase data already copied/screenshotted prior to close/revocation.)* |
| **Positive & Negative Test Cases** | **Positive:** `User A` loads Building 1 ledger -> signs out -> `User B` signs in cleanly; abrupt kill & reopen shows empty state.<br>**Negative:** Inspect IndexedDB (`firestore/*`) and `CacheStorage` after `User A` load, crash, and revocation -> **ANY** tenant financial doc or signed URL found on disk FAILS; `User B` seeing `User A` Tier-2 draft FAILS. |
| **Expected Evidence & Logs** | Chrome DevTools (`Application -> IndexedDB` & `CacheStorage`) screenshots; Safari Web Inspector (Mac-tethered iOS device) screenshots for both Safari tab & Home Screen PWA; revocation `terminate()`/`deleteApp()` console capture. |
| **Cleanup & Rollback Steps** | Uninstall test PWA from iOS Home Screen, clear browser site data on test devices, verify no personal Google accounts remained signed into test browsers. |
| **Acceptance Criteria** | Both Desktop Chrome and physical iOS Safari (tab + standalone PWA) pass `PWA-01`, `PWA-02a`, `PWA-02b` with zero disk leakage; `L3` Artifact Registry and `L4` App Check quota metrics remain within budget. |
| **Failure & Stop Conditions** | **Hard Fail:** Any Tenant Firestore IndexedDB store created, Workbox caches Firestore/Storage responses, or iOS WebKit retains `User A` financial/draft state across `User B` switch or crash. **Stop:** If physical iOS Safari device is unavailable, mark `L5` iOS check `BLOCKED — MISSING TEST DEVICE` (desktop simulator alone is insufficient). |

---

### `L6` — Live Firestore/Storage Clean-Room Backup, Cross-Account Restore & IAM Non-Leakage

| Dimension | Specification |
|---|---|
| **Exact Objective** | Prove a building exports cleanly regardless of subscription tier and restores into an independent third owner's clean Blaze project (`mk-tenant-restore-poc`) with 100% accounting/data fidelity and **zero** carried-over IAM bindings, source service accounts, or revoked-user bypasses. |
| **Firebase/GCP Services Involved** | Source `mk-tenant-blaze-poc` (Owner B): Firestore (`export`), Cloud Storage, IAM. Target `mk-tenant-restore-poc` (Owner C): Firestore (`import`), Cloud Storage, Cloud Functions v2, Artifact Registry, Identity Toolkit, IAM. Hub `mk-hub-poc` (Platform Admin): building pointer config. |
| **Required Project Ownership & Permissions** | `Owner B`: `roles/owner` on Source `mk-tenant-blaze-poc`. `Owner C` (**3rd distinct Google account**): `roles/owner` on Target `mk-tenant-restore-poc`. `Platform Admin (P)`: updates Hub `buildings/{bId}.tenantProjectId` pointer after verifier passes. |
| **Exact Resources to Create** | Source seed data (`l6-restore-seed.ts`: 10 units, co-owners, tenants, 2 assessments, multi-unit payments, 1 reversal, Storage receipts, `U_revoked`, dummy collaborator `roles/viewer` IAM binding) + export GCS bucket in `europe-west3`/`me-central1`. Target project `mk-tenant-restore-poc` (Blaze), fresh `mk-auth-signer@mk-tenant-restore-poc...`, clean rules/functions, Target import bucket. |
| **Expected API Operations** | `gcloud firestore export`, `gcloud storage cp` (receipt objects), `gcloud projects get-iam-policy`, `gcloud iam service-accounts list`, `gcloud firestore import`, Cloud Functions v2 deploy on Target, `l6-restore-verifier.ts` checks, Hub pointer update, `U1` & `U_revoked` login tests. |
| **Required Test Identities & Roles** | `Owner B`, `Owner C`, `Platform Admin (P)`, Developer (`l6-restore-verifier.ts`), active `U1`, revoked `U_revoked`, dummy collaborator (`roles/viewer` on Source ONLY). |
| **Security Assertions** | (1) 100% doc count & SHA-256 `manifest.json` match. (2) `Sum(debits) === Sum(credits)`, `Sum(unitCharges.remainingMinor) === FinancialAccount(1200)`, `counters.nextSeq > max(receiptSeq)`. (3) Target `get-iam-policy` & `service-accounts list` show **zero** Source collaborator IAM or Source `mk-auth-signer`. (4) `U1` reads restored receipts seamlessly; `U_revoked` receives `PERMISSION_DENIED`. |
| **Positive & Negative Test Cases** | **Positive:** Export with `planTier = 'free'`/`'canceled'` flags succeeds; import & verifier pass 100%; `U1` logs in against Target with identical `globalUid` and reads restored Storage receipt.<br>**Negative:** Check Target IAM for dummy collaborator or Source `mk-auth-signer` (any presence FAILS); attempt read on Target as `U_revoked` (`PERMISSION_DENIED`); verify dry-run cutover gate blocks pointer switch if simulated Trial Balance mismatch is injected. |
| **Expected Evidence & Logs** | Export `manifest.json` with SHA-256 checksums; Source vs Target `get-iam-policy` & `service-accounts list` diffs; `l6-restore-verifier.ts` JSON report (`diff === 0`); `U1` success & `U_revoked` `PERMISSION_DENIED` captures. |
| **Cleanup & Rollback Steps** | Upon `L6` completion, **immediately execute full Stage 5 Teardown** across all 4 projects (`mk-tenant-blaze-poc`, `mk-tenant-restore-poc`, `mk-tenant-spark-poc`, `mk-hub-poc`), then execute 72h post-deletion billing verification. |
| **Acceptance Criteria** | 100% document/receipt/ledger/counter fidelity, zero IAM/SA leakage from Source to Target, `U1` restored access succeeds, `U_revoked` denied, and all 4 PoC projects scheduled/executed for clean Stage 5 teardown. |
| **Failure & Stop Conditions** | **Hard Fail:** Accounting mismatch `>= 1` minor unit, broken Storage links, any Source IAM/SA principal present on Target, or `U_revoked` authorized after restore. **Abort & Halt Cutover:** Do not repoint Hub pointer if verifier returns non-zero errors. |

---

## 3. Identity, Permissions & Ownership Model

### 3.1 Minimum Permissions Matrix (Least Privilege)

| Actor / Service Identity | Scope | Minimum Required Permissions / Roles | Explicitly Forbidden |
|---|---|---|---|
| **Building Owner A** (`mk-tenant-spark-poc`) | Owner A's Spark project | `roles/owner` during PoC setup (`iam`, `iamcredentials`, `identitytoolkit`, `firestore` API enablement, SA creation, rules deploy, `L1-REV-*`). | Sharing password/2FA/gcloud tokens; linking any Cloud Billing Account to Spark PoC. |
| **Building Owner B** (`mk-tenant-blaze-poc`) | Owner B's Blaze project | `roles/owner` + Billing Account Viewer/User (to attach billing, create regional Storage, deploy Functions v2, configure `gcf-artifacts` cleanup, inspect Billing SKUs, export `L6`). | Sharing Owner B credentials, SA `.json` keys, or billing account IDs; granting Platform Admin `roles/owner` on Owner B's project. |
| **Building Owner C** (`mk-tenant-restore-poc`) | Owner C's Blaze Target | `roles/owner` + Billing Account access for fresh `L6` Target creation, clean `mk-auth-signer`, rules/functions deploy, `firestore import`, teardown. | Inheriting Source IAM policies or Source `mk-auth-signer` emails from Owner B. |
| **Platform Broker** (`mk-platform-broker@mk-hub-poc...`) | Hub Cloud Run + Target `mk-auth-signer` SA resource ONLY | Hub-internal minimal runtime roles (Cloud Run invoker/logging/Firebase Auth verify); **strictly resource-level `roles/iam.serviceAccountTokenCreator` on `mk-auth-signer` SA ONLY**. | **ZERO** project-level roles (`viewer`/`editor`/`owner`/Firestore/Storage) on any Building Owner's project. |
| **Tenant-Local Signer** (`mk-auth-signer@<tenant>...`) | Each building project (`A`, `B`, `C`) | **Zero project-level IAM roles** by default (`L1` tests whether Spark requires `roles/firebaseauth.admin` — still zero Firestore/Storage access). | Exported `.json` private key files; Firestore/Storage data access roles. |
| **Test Administrator / Operator** | `mk-hub-poc` + test harnesses | Hub project admin (if delegated by `P`) + local CLI/`curl`/Chrome/iOS Web Inspector operator using non-privileged test resident accounts. | Accessing Owner `A`/`B`/`C` consoles/passwords/billing admin or holding SA private keys. |
| **Test Resident Identities** (`U1`, `U2`, `U_revoked`, `User A`, `User B`) | Application level only | Firebase Auth user accounts + Firestore `/members/{uid}` (`owner`, `tenant`, `treasurer`, `super_owner`, `auditor`, `revoked`) and `/unitAccess/{unitId}_{uid}` documents. **ZERO GCP IAM roles.** | Any GCP IAM / Cloud Console / billing permissions. |

### 3.2 Distinction: GCP IAM Permissions vs. Auth Token Revocation vs. Firestore Membership Revocation

| Control Layer | Mechanism | Scope / Blast Radius | When Used |
|---|---|---|---|
| **1. Firestore Membership Revocation (`L1-REV-1`)** | Set `/members/{uid}.status = 'revoked'` inside one building's Firestore. | **One user inside one building.** Immediately fails Firestore/Storage Security Rules (`onSnapshot` & requests) without touching other users, other buildings, or IAM. | Standard resident/staff removal from a building. |
| **2. Firebase Auth Refresh-Token Revocation (`L1-REV-2`)** | `getAuth().revokeRefreshTokens(uid)` (Blaze Admin SDK / Cloud Function). | **One user's Auth session inside that tenant project.** Invalidates refresh tokens (`tokensValidAfterTime` updated) and triggers `auth/id-token-revoked` on Functions calling `verifyIdToken(..., true)`. | Immediate Auth session invalidation on Blaze. |
| **3. Resource-Level IAM Revocation (`L1-REV-3` / `L1-REV-4`)** | Remove `roles/iam.serviceAccountTokenCreator` on `mk-auth-signer` (`L1-REV-3`) or disable/delete `mk-auth-signer` (`L1-REV-4`). | **Building-wide Platform disconnect.** Stops new `signBlob` custom-token minting for **ALL** users in that building; does NOT delete building data or invalidate already-issued 1h ID tokens until expiry/membership revocation. | Owner disconnecting building from Platform Broker (`R-08` mitigation) or PoC teardown. |

**Strict Credential Non-Sharing Mandate:** At no point during Phase 0.1.6 or Live `L1`–`L6` may anyone request or transmit Google account passwords, 2FA recovery codes, OAuth refresh tokens, private keys, downloaded Service Account `.json` files, or raw Billing Account IDs. Only public `firebaseWebConfig`, `projectId`, `mk-auth-signer` email addresses, deployed PoC HTTPS URLs, and redacted CLI/billing outputs may be shared.

---

## 4. Pre-Execution Readiness & Workspace Isolation State

- **Local Sandbox Preserved Intact:** `/tmp/mk-poc-sandbox/` (`18/18` passing `E1`–`E4`/`E4b` tests, `emulator-run.log`, `emulator-hardening-run.log`, `emulator-hardening-final.log`, lockfiles, `.jdk/`) remains untouched.
- **Main Applet Workspace Verified Untouched:** `/app/applet/src/`, `package.json`, `bun.lock`, `tsconfig.json`, `vite.config.ts`, `index.html`, `metadata.json`, `.env.example` remain unmodified (`sha256sum` verified in Phase 0.1.5).
- **Mandatory Pre-Execution Live-Harness Completion Gate (After Owner Approval Only):**
  Before executing `L1`, authorized work inside `/tmp/mk-poc-sandbox/` ONLY must implement the currently stubbed `live-harness/` files:
  1. Replace `501` stub in `live-harness/bff-server.ts` with real `PlatformIdToken` verification + `iamcredentials.signBlob` custom-token minting.
  2. Prepare a Blaze-deployable Functions copy (without `FUNCTIONS_EMULATOR === 'true'` guard and with real `exchangePlatformToken` Sovereign handler) for `mk-tenant-blaze-poc` and `mk-tenant-restore-poc`.
  3. Populate `live-harness/l1-replay-check.sh`, `live-harness/l4-unattested-check.sh`, and full assertions in `live-harness/l6-restore-verifier.ts`.
  4. Install & wire minimal Auth/App Check/`onSnapshot` UI in `live-harness/pwa-client/` for Chrome & iOS Safari testing.

---

## 5. Final Phase 0.1.6 Gate Status

**Gate Verdict:** **READY FOR OWNER REVIEW**

- **Live Cloud PoC (`L1`–`L6`):** Remains **NOT AUTHORIZED / NOT STARTED** until `docs/engineering/PHASE_0_1_6_OWNER_APPROVAL_FORM.md` is explicitly completed and approved by all designated owners.
- **Phase 1 Application Build Gate:** Remains **BLOCKED** pending Live Cloud PoC (`L1`–`L6`) completion and evidence sign-off.
