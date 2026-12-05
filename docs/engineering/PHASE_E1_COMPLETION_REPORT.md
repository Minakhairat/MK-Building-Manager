# PHASE E.1 — Independent Security & Architecture Verification Completion Report
## MK Building Manager (`MK-teck`)

- **Audit Date:** 2026-12-05
- **Audit Role:** Independent Security & Multi-Tenant Financial Architecture Audit Team (**Read-Only / ZERO CODE / ZERO CLOUD EXECUTION**)
- **Final Gate Decision:** **`C. BLOCKED — ARCHITECTURE CORRECTIONS REQUIRED`**

---

## 1. Final Decision & Justification

### Selected Decision: **`C. BLOCKED — ARCHITECTURE CORRECTIONS REQUIRED`**

Why **Option C** is the only honest, evidence-backed decision:
1. **Concrete Blocking Code & Architecture Defects Found (`11 FAILED` items across `E1-DEF-001`–`E1-DEF-016`):**
   - **`E1-DEF-014` (CRITICAL — Revocation Bypass in Code):** `firebase/functions/src/core/ledgerCore.ts:1441-1516` (`executeRedeemMemberInvite`) overwrites `/members/{globalUid}` without checking if the caller already exists with `status: 'revoked'` or `'suspended'`, enabling a revoked member holding an active multi-use invite to re-activate themselves and reset `sessionEpoch`.
   - **`E1-DEF-004` (CRITICAL — Wrong Runtime SA & Missing Env Vars):** `firebase/functions/src/index.ts:38-43` omits `serviceAccount` in `CALLABLE_OPTS` (causing Cloud Functions v2 to deploy under the Default Compute Engine SA instead of `mk-tenant-fn-sa`), and `ops/mk-tenant-bootstrap.sh` omits `MK_HUB_PROJECT_ID` and `ALLOWED_PWA_ORIGINS` runtime injection (causing 100% failure of `exchangePlatformToken`).
   - **`E1-DEF-005` (CRITICAL — Spark Sandbox Rules Deployment Bug):** `ops/mk-tenant-bootstrap.sh:82` deploys `firebase/firebase.json:3` (`firestore.blaze.rules`) during `--mode spark-sandbox` instead of `firestore.spark.rules`.
   - **`E1-DEF-001` (CRITICAL — Invalid Blanket "RAM-Only" Claim):** `firebase` SDK is not yet installed (`package.json`), and default Firebase Web Auth persists tokens in IndexedDB (`indexedDBLocalPersistence`). Architecture MUST explicitly enforce `inMemoryPersistence` for Tenant Auth (separate from Hub Auth) + `memoryLocalCache()` for Tenant Firestore.
   - **`E1-DEF-006` (CRITICAL — Insufficient Auto-Pairing Ownership Proof):** Prior Auto-Pairing proposal relied on `pairingToken` alone without cryptographic proof of tenant project ownership, lacked script signature verification, and risked CLI-arg token exposure in Cloud Shell logs. Replaced with 4-factor ownership-proof protocol in `PHASE_E1_PAIRING_PROTOCOL_SPEC.md`.
   - **`E1-DEF-008` (CRITICAL — Storage Revocation Bypass via `getDownloadURL()`):** Firebase Storage download URLs (`?alt=media&token=...`) bypass `storage.rules` and `firestore.get()` revocation permanently. Client MUST ban `getDownloadURL()` in favor of authenticated `getBlob()`/`getBytes()` and strip object download tokens.
   - **`E1-DEF-003`, `E1-DEF-009`, `E1-DEF-011`, `E1-DEF-012`, `E1-DEF-013`, `E1-DEF-016` (HIGH/MEDIUM):** Missing `iss`/`sub`/`email_verified` checks in `verifyHubPlatformToken`; CSP missing `apis.google.com` & `recaptcha.net`; `invites` vs `inviteLookup` collection mismatch; `paymentSubmissions` missing strict field allowlist; bootstrap missing separate Project vs Billing consent gates, `billingEnabled` check, `already_bootstrapped` guard, post-deploy Artifact Registry cleanup ordering, and API Key restrictions.
2. **Secondary Gate (Post-Correction Unverified Cloud Assumptions):**
   Even after all architecture and code defects above are fixed and re-verified locally + on Firebase Emulators, **live cloud promotion remains `BLOCKED` until `UNVERIFIED` live cloud assumptions pass owner-authorized Live PoC (`L1`–`L6`)**:
   - `E1-DEF-010`: Live Cloud Functions v2 running as `mk-tenant-fn-sa` calling same-project `iam.serviceAccounts.signBlob` via `createCustomToken()` without JSON keys (`L3`), and cross-project Spark `signBlob` (`L1`, currently `BLOCKED` for finance).
   - `E1-DEF-009`: Dynamic multi-tenant `reCAPTCHA Enterprise` App Check switching (`Hub -> Tenant A -> Tenant B`) and `onSnapshot` immediate revocation latency on Chrome & physical iOS Safari Home-Screen PWA (`L3`/`L5`).
   - `E1-RISK-004`: Cross-service Storage `firestore.get()` read latency/cost & verified download-token absence (`L2`).

> **Non-Self-Certification Notice:** Existing local test suites (`64/64 PASS` across Phases C, D, and F) are explicitly **NOT** accepted as evidence of live cloud security, live IAM behavior, live App Check enforcement, or browser persistence compliance.

---

## 2. Phase E.1 Audit Deliverables Index (`9/9 Complete`)

All 9 required deliverables were created strictly inside `docs/engineering/`:

| # | Deliverable File | Audit Scope | Key Statuses |
| :--- | :--- | :--- | :--- |
| 1 | `docs/engineering/PHASE_E1_SECURITY_AUDIT.md` | Master 8-domain independent audit, Sovereign Ownership/Portability (§5), App Check & Dynamic Config (§6), Code Contradictions | `FAILED` / `DESIGN ONLY` / `UNVERIFIED` |
| 2 | `docs/engineering/PHASE_E1_PAIRING_PROTOCOL_SPEC.md` | Hardened 4-factor Cloud Shell Auto-Pairing cryptographic ownership proof, 256-bit hashed single-use token, stdin delivery, Cosign/SHA-256 verification, strict `publicConfig` validation (§3) | `DESIGN ONLY` (replaces `FAILED` draft) |
| 3 | `docs/engineering/PHASE_E1_SESSION_AND_REVOCATION_SPEC.md` | Split Hub vs Tenant Auth persistence matrix, complete browser storage table, server-side revocation authority matrix, 7 adversarial attack scenarios incl. `REV-ATK-06` (`E1-DEF-014`) (§1, §2) | `FAILED` (`E1-DEF-001`, `008`, `014`) / `UNVERIFIED` (iOS) |
| 4 | `docs/engineering/PHASE_E1_IAM_AND_OWNER_AUTHORIZATION_MATRIX.md` | Full execution-time & permanent runtime GCP IAM permission matrix, narrow custom role recommendation, 5 separate non-delegable Owner Approval Gates (§4) | `FAILED` (`E1-DEF-004`, `005`, `011`) / `UNVERIFIED` (custom role) |
| 5 | `docs/engineering/PHASE_E1_CROSS_PROJECT_IDENTITY_REVIEW.md` | Exact Custom Token signing topology (where/who/which SA/who owns it), `exchangePlatformToken` audit (`E1-DEF-002..004`), Spark vs Blaze honest `UNVERIFIED` disclosure (§7) | `FAILED` (code gaps) / `UNVERIFIED` (live `signBlob`) |
| 6 | `docs/engineering/PHASE_E1_FAILURE_RECOVERY_MATRIX.md` | Theoretical stress-test & idempotent recovery procedures for all 11 mandatory provisioning/pairing failure scenarios (§8) | `FAILED` (`E1-DEF-016`) -> `DESIGN ONLY` |
| 7 | `docs/engineering/PHASE_E1_REQUIREMENTS_TRACEABILITY.md` | 20-item requirements & security traceability matrix (`E1-REQ-01`–`E1-REQ-20`) linking every requirement to exact file/line/test evidence | Mixed (`VERIFIED` / `VERIFIED LOCALLY ONLY` / `DESIGN ONLY` / `UNVERIFIED` / `FAILED`) |
| 8 | `docs/engineering/PHASE_E1_DEFECT_AND_RISK_REGISTER.md` | Complete catalog of `16` confirmed defects (`E1-DEF-001`–`E1-DEF-016`) and `6` architectural/operational risks (`E1-RISK-001`–`E1-RISK-006`) | `6 CRITICAL`, `5 HIGH`, `5 MEDIUM` defects |
| 9 | `docs/engineering/PHASE_E1_COMPLETION_REPORT.md` | This completion report, cryptographic before/after SHA-256 integrity proof, and formal Gate Decision (`C`) | **BLOCKED (`C`)** |

---

## 3. Execution Boundary Compliance & Before/After SHA-256 Integrity Proof (§10)

### 3.1 Boundary Verification
- **Source / Config / Rules / Functions / Ops / Tests Modified:** **`0` files (`50/50` protected files byte-for-byte identical)**
- **Dependencies Installed:** **`0`**
- **Cloud Projects Created / APIs Enabled / Billing Linked / Deployments Executed:** **`0`**
- **Credentials / Secrets Requested or Accessed:** **`0`**
- **Accounts `P, A, B, C` Touched:** **`0`**

### 3.2 Cryptographic Before/After SHA-256 Proof (`50` Protected Project Files)

All 50 files across `src/`, `firebase/`, `ops/`, `tests/`, `public/`, plus root `package.json`, `vite.config.ts`, `index.html`, `tsconfig.json`, `.env.example`, and `metadata.json` were hashed immediately **before** creating any Phase E.1 audit document (`/tmp/phase_e1_before.sha256`) and re-hashed **after** completing all audit documents (`/tmp/phase_e1_after.sha256`):

- **Manifest SHA-256 (BEFORE Audit):** `571b30925bceb5ce4c0492f72dff1b2e0ada2ba95ec57875c912cf5514a25b5a`
- **Manifest SHA-256 (AFTER Audit):** `571b30925bceb5ce4c0492f72dff1b2e0ada2ba95ec57875c912cf5514a25b5a`
- **`diff -u` Result:** **Empty (`0` byte delta across all `50/50` files)**

#### Key Protected Files Verified Unchanged (Excerpt from 50-File Manifest)

| Protected File | SHA-256 (Identical Before & After Audit) |
| :--- | :--- |
| `.env.example` | `21691a6261f94b6bd6403970a31be3d8937066af03b578f890f364312e4f1fe5` |
| `package.json` | `05d742f9c66b15f7df788a0649cbde5c55244777898ab94da4c4f75c4b8035f6` |
| `vite.config.ts` | `1fe57722a465de05db58cc03852b94f8c08dc907c53dac3a46e8d7a83466ac6d` |
| `firebase/firebase.json` | `4f577da1e23ddc24b7d5deb30b0d7410e6cf7c9f25748ce195cf404808890e3f` |
| `firebase/firestore.blaze.rules` | `caa6b033b95d5d908202d31f37a5e37b00e02647ef10430f5408426739a61934` |
| `firebase/firestore.spark.rules` | `e56c19fb913241a52154ca710153b97f3818caf6bab36a0925e26297b93586a9` |
| `firebase/storage.rules` | `f5e8c2d15c3d0afc0a9ed11660b2f61df3424c37b630a086fac2185bf37c2a98` |
| `firebase/functions/src/core/ledgerCore.ts` | `50ff3a616fcdeaf9d4b85fc9360a0f6fbdfc52bd90ffc84dbf41a1459ed3255e` |
| `firebase/functions/src/index.ts` | `33d24d1c57057ed5c218f730c12baefd9d57ccf3e1943a43ba8b72bcbb1f9003` |
| `ops/mk-tenant-bootstrap.sh` | `0d42b664490936f97f22611d4bfdb21a26a3692d7de4db9b05165ca395a36519` |
| `ops/mk-tenant-upgrade.sh` | `0b5af93e359ca521804a548e5ec66652ae48365278a1d8a45c2904ccdcc99b73` |
| `ops/mk-tenant-teardown.sh` | `19c16f46e2cd80d13fb46cf47afbcb5c35c6bf616907427d9f2a2551c8fb6afb` |
| `ops/cleanRoomRestoreVerifier.ts` | `2e73814a6a31ac852fd4a1e72dff4dfd23b00d50517827c3dc110889bab2e7cb` |
| `src/services/tenantSessionManager.ts` | `cfb8705157e605c459a528e91fcf072e0d76e592d9db6157e7ea3ea7664fde80` |
| `tests/phase_f_production_backend.test.ts` | `182932b65e1c3c76348dac11524748c26069e869fbb72b87358fc76ab14ecfe7` |

---

## 4. Mandatory Exit Criteria to Unblock Gate `C` (Required Next Step Once Authorized)

Before approving Phase F.2 local implementation of Hub/Client Auth & Auto-Pairing, the engineering team MUST resolve all **CRITICAL & HIGH** defects from `PHASE_E1_DEFECT_AND_RISK_REGISTER.md` locally with regression tests:
1. Fix **`E1-DEF-014`** (`ledgerCore.ts`: block revoked/suspended member re-entry via `redeemMemberInvite`) + add unit test `REV-ATK-06`.
2. Fix **`E1-DEF-004`** & **`E1-DEF-003`** (`firebase/functions/src/index.ts`: bind `serviceAccount: mk-tenant-fn-sa`, fail closed on missing `MK_HUB_PROJECT_ID`/`ALLOWED_PWA_ORIGINS`, enforce `iss`/`sub`/`email_verified`/non-anonymous checks).
3. Fix **`E1-DEF-005`**, **`E1-DEF-011`**, & **`E1-DEF-016`** (`ops/mk-tenant-bootstrap.sh`: separate Spark rules deploy config, separate Gates 1–3, `billingEnabled` pre-flight check, `already_bootstrapped` guard, post-deploy Artifact Registry cleanup policy, Web App idempotent creation & API Key restrictions, stdin `read -r -s` pairing delivery).
4. Fix **`E1-DEF-012`**, **`E1-DEF-013`**, & **`E1-DEF-009` (CSP)** (`firestore.blaze.rules`: align `/inviteLookup` vs `/invites`, lock `paymentSubmissions` allowed fields; `firebase.json`: update CSP for Google Sign-In & `recaptcha.net`).
5. Implement **`E1-DEF-001`**, **`E1-DEF-006`**, **`E1-DEF-007`**, & **`E1-DEF-008`** (Hub backend `firebase-hub/` with 4-factor ownership-proof Auto-Pairing, PWA split persistence with Tenant `inMemoryPersistence` + `memoryLocalCache()`, strict ban on `getDownloadURL()`).
6. **Do NOT claim cloud readiness** until owner-authorized Live PoC `L1`–`L6` passes all `UNVERIFIED` cloud tests (`E1-DEF-009` multi-tenant App Check on iOS Safari, `E1-DEF-010` live `mk-tenant-fn-sa` self-`signBlob`, and `REV-ATK-01..07`).
