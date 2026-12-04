# MK Building Manager — Phase 0.1.1 Architecture Gap Closure Report

**Document Status:** Phase 0.1.1 Gap Closure (Documentation & Feasibility Clarification Only)  
**Phase 1 Gate:** **BLOCKED** pending live PoC execution (`PHASE_0_1_1_POC_EXECUTION_GUIDE.md`)  
**Evidence Taxonomy:** `VERIFIED BY OFFICIAL DOCUMENTATION` | `VERIFIED BY EXECUTABLE PROOF OF CONCEPT` (none in Phase 0.1.1) | `REQUIRES LIVE VALIDATION` | `ARCHITECTURAL PROPOSAL` | `NOT FEASIBLE / UNSUPPORTED`

---

## 1. Closure of Remaining Architectural Gaps

Phase 0.1 exposed critical discrepancies around Cloud Storage, Spark financial writes, `signBlob`, and offline caching, but left **six operational/security gaps** insufficiently tight. Phase 0.1.1 closes every gap conservatively:

### Gap 1: Spark Financial Mode Closure (Eliminating the "Single-Admin Trust Mode" Loophole)
- **Previous Gap:** Phase 0.1 allowed Spark projects to write financial transactions from the browser under a "Single-Admin Trust Mode" disclaimer.
- **Phase 0.1.1 Correction:** **Spark is strictly a Non-Production Financial Mode** (Setup, Structure, Evaluation & Draft Preview ONLY).
- **Explicit Matrix on Spark:**
  - **Permitted:** Building onboarding; `/system/metadata` setup; blocks, floors, unit types, units; member directory & QR/code invitations; ownership & tenancy intervals; announcements & maintenance tickets; **ephemeral client-side assessment calculation previews** (not saved as charges); non-financial configuration JSON exports.
  - **Prohibited / Disabled (`allow write: if false` / UI & Rules locked):** Posting assessments (`generateAssessmentRun`), approving/rejecting payment submissions into ledger entries (`approvePaymentSubmission`), recording manual cash/bank payments (`recordManualPayment`), issuing final sequential receipts (`RCP-*`), applying advance credits, posting expenses (`postExpense`), creating reversals/adjustments (`reverseTransaction`), and uploading binary receipts/documents (`Cloud Storage` unavailable on Spark).
  - **Rationale:** Client-side validation is never a security boundary. Authoritative financial operations **must not exist** without trusted server-side enforcement (**Blaze Tenant Cloud Functions v2**).

### Gap 2: Cross-Project Identity Mechanics (`signBlob`) & Revocation Precision
- **Signing Service Account:** `mk-auth-signer@{tenantProjectId}.iam.gserviceaccount.com` (inside the building's Firebase project; zero exported JSON key files).
- **Principal Receiving `iam.serviceAccounts.signBlob`:** Platform Broker Cloud Run runtime service account (`mk-platform-broker@{platformProjectId}.iam.gserviceaccount.com`).
- **Exact Resource Scope of IAM Grant:** Resource-level IAM binding **exclusively** on `projects/{tenantProjectId}/serviceAccounts/mk-auth-signer@{tenantProjectId}.iam.gserviceaccount.com` granting `roles/iam.serviceAccountTokenCreator` (which provides `iam.serviceAccounts.signBlob`). Zero project-wide IAM, zero Firestore/Storage IAM.
- **Target Project Requirements:**
  - `VERIFIED BY OFFICIAL DOCUMENTATION`: APIs `identitytoolkit.googleapis.com`, `iam.googleapis.com`, and `iamcredentials.googleapis.com` must be enabled in `{tenantProjectId}`. Custom token JWT must contain `iss = sub = mk-auth-signer email`, `aud = "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit"`, `exp <= iat + 3600` (we mint **300s** short-lived exchange tokens), and `uid = globalUid`.
  - `REQUIRES LIVE VALIDATION` (PoC T1): Whether cross-project `signBlob` from Blaze Platform Cloud Run targeting `mk-auth-signer` inside a Spark tenant project succeeds without billing attached, AND whether `identitytoolkit` accepts a custom token signed by a service account with **zero** project-level roles inside `{tenantProjectId}` (vs needing `roles/firebaseauth.admin` or self-signing).
- **Revocation, Refresh, Replay & Isolation:**
  - **Single-Building Revocation:** Setting `/members/{globalUid}.status = 'revoked'` inside Building A immediately blocks Building A Firestore/Storage/Cloud Function calls on the next request (`status == 'active'` check in Rules & Functions). On Blaze, the revocation function also calls `admin.auth().revokeRefreshTokens(globalUid)` on Building A so cached ID/refresh tokens are invalidated. Platform Hub sets `buildingLinks/{buildingA}.linkStatus = 'revoked_hint'` and refuses future session tokens for Building A. Building B's project and `/members` are completely unaffected.
  - **Token Refresh & Replay:** Custom tokens are single-purpose **5-minute** exchange tokens; `signInWithCustomToken` exchanges them for Building A's 1-hour ID token (`aud = tenantAProjectId`). Tenant A ID tokens fail signature and audience validation against Tenant B.

### Gap 3: Firebase Billing, Hidden Cloud Functions Costs & Budget Alerts Warning (`VERIFIED BY OFFICIAL DOCUMENTATION`)
- **Spark vs. Blaze Eligibility:**
  - *Spark ($0, hard-capped):* Auth (Email/Google up to 50K MAU), Firestore (1 GiB, 50K reads/20K writes/20K deletes per day, 10 GiB/mo egress — applies in `europe-west3` & `me-central1`), Hosting, App Check (10K reCAPTCHA Enterprise assessments/mo, 4 risk thresholds). **No Cloud Storage, no Cloud Functions v2, no Phone SMS Auth, no `gcloud firestore export`.**
  - *Blaze (Billing account required):* Unlocks Cloud Storage, Cloud Functions v2, Phone Auth, and GCS exports while keeping Firestore/Auth/Functions free tiers.
- **Hidden & Regional Blaze Costs:**
  - **Cloud Storage Regional Exclusion:** 5 GB Always Free applies **only** in `us-central1`, `us-east1`, `us-west1`. Buckets in `europe-west3` or `me-central1` charge from byte 1 (~$0.02–$0.03+/GB-month + operations + egress).
  - **Cloud Functions v2 Infrastructure Costs:** Even with 2M free invocations/month (180K vCPU-s, 360K GiB-s), Cloud Functions v2 builds containers via **Cloud Build** (2,500 build-min/mo free) and stores container images in **Artifact Registry** (**0.5 GiB free across billing account**, ~$0.10/GB-month thereafter!). Repeated deployments without an Artifact Registry cleanup policy create compounding storage charges even at zero function traffic.
  - **Platform BFF (Cloud Run):** Paid by Platform Operator (2M requests/mo free tier, then pay-as-you-go).
- **Budget Alerts Are NOT Spending Caps (`VERIFIED BY OFFICIAL DOCUMENTATION`):**
  - Google Cloud Billing **budget alerts only send notifications**; they do **not** stop usage or cap billing, and billing data has reporting latency so spend can exceed alert thresholds before an email arrives.
  - Actual automated stopping requires a Pub/Sub + Cloud Function billing kill-switch (which disables billing on the entire project and halts all services, risking downtime/data-access interruption—must never be enabled silently without owner awareness).

### Gap 4: Offline Cache Security Revision (Switching Tenant Default to `memoryLocalCache()`)
- **Evaluation of Phase 0.1 Partitioned IndexedDB Proposal (`VERIFIED BY OFFICIAL DOCUMENTATION`):**
  1. Firestore Web SDK names IndexedDB databases using `firestore/<persistenceKey>/<projectId>[.<databaseId>]/main` (where `persistenceKey` defaults to `app.name`).
  2. `clearIndexedDbPersistence(db)` **rejects with `failed-precondition`** if the Firestore instance is still active (must call `await terminate(db)` first, which permanently kills `db`) OR if **another browser tab** still holds an active lock under `persistentMultipleTabManager()`.
  3. If a user closes the tab, crashes, or walks away from a shared device without clicking Sign Out, plaintext IndexedDB data remains on disk indefinitely, and an offline-revoked user can read stale cached ledger data until reconnecting.
  4. iOS Safari enforces aggressive 7-day storage eviction on non-Home-Screen PWAs and exhibits WebKit IndexedDB locking quirks across backgrounding.
- **Phase 0.1.1 Safer Architecture Decision (`memoryLocalCache()` Default):**
  - **All Tenant Firestore instances initialize with `memoryLocalCache()`** (the Firebase Web SDK security default for sensitive financial/PII data). Zero tenant financial records or resident PII are written to IndexedDB on disk.
  - **Impact on Offline Behavior:** The PWA App Shell remains offline-ready via Workbox (instant boot + clear Arabic/English offline indicator), and non-sensitive UI preferences remain cached, while **live financial ledgers and resident records live strictly in RAM** and evaporate immediately upon tab close or sign-out—completely eliminating cross-user cache bleed, stale revoked-member reads, and `clearIndexedDbPersistence` multi-tab `failed-precondition` failures.
  - *(Any future Phase 3+ offline statement viewing on personal devices must use explicit user opt-in with Web Crypto AES-256-GCM encrypted snapshots wiped on sign-out, never plaintext Firestore IndexedDB.)*

### Gap 5: PoC Test Plan Rigor (Emulator vs. Live GCP Boundary)
- Firebase Local Emulator Suite **cannot** test cross-project IAM `signBlob`, Spark vs Blaze billing blocks (`402`/`403`), real Identity Toolkit custom-token signature verification, real App Check reCAPTCHA Enterprise quotas, or `gcloud firestore export`.
- `PHASE_0_1_1_POC_EXECUTION_GUIDE.md` separates Emulator tests (`E1`–`E3`) from Live GCP Integration tests (`L1`–`L6`), adding explicit prerequisites, owner permissions, exact commands/actions, captured evidence artifacts, fail conditions, and resource deletion cleanup procedures.

### Gap 6: Data Ownership, Permission Non-Leakage & Secure Building Recovery
- Backup/restore **must never** copy source-project IAM policies, service accounts (`mk-auth-signer`), OAuth tokens, or Cloud Function URLs into a restored project.
- Defined a formal **Building Recovery Procedure** covering: (a) clean project migration, (b) compromised admin / lost Google account recovery, (c) pre-cutover security audit (verifying `/members`, revoking compromised UIDs + calling `revokeRefreshTokens`, fresh `mk-auth-signer` IAM setup, rules/functions deployment, and Trial Balance + receipt counter verification before updating Platform `buildings/{buildingId}`).

---

## 2. Summary of Affected & Updated Documentation
All updates were strictly documentation-only:
- **Created:** `docs/engineering/PHASE_0_1_1_GAP_CLOSURE_REPORT.md`, `docs/engineering/PHASE_0_1_1_POC_EXECUTION_GUIDE.md`
- **Updated:** `PRODUCT_REQUIREMENTS_DOCUMENT.md`, `SYSTEM_ARCHITECTURE.md`, `FIREBASE_OWNERSHIP_AND_ISOLATION.md`, `IDENTITY_AND_ACCESS_MODEL.md`, `FINANCIAL_DOMAIN_SPECIFICATION.md`, `DATA_MODEL.md`, `SECURITY_THREAT_MODEL.md`, `PHASE_ROADMAP.md`, `ENGINEERING_RISK_REGISTER.md`, `PHASE_0_1_ARCHITECTURE_REVIEW.md`, `PHASE_0_1_FEASIBILITY_TEST_PLAN.md`, `PHASE_0_1_DECISION_LOG.md`.
