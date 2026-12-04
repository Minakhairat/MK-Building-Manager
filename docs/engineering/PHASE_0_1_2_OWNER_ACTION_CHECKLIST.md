# MK Building Manager — Phase 0.1.2 Owner-Operated Live PoC Checklist (`L1`–`L6`)

**Document Status:** Phase 0.1.2 Operational Checklist (Pre-Execution — NOT YET EXECUTED)  
**Prerequisite Gate:** Local Emulator Suites **`E1`–`E3`** and isolated PoC harness artifacts must be ready before starting **`L1`–`L6`**. Phase 1 application build remains **BLOCKED**.

---

## 1. Strict Role Separation & Non-Sharing Security Rules

### 1.1 Participants (4 Separate Identities / Google Accounts)
1. **Platform Administrator** (Google Account `P`): Owns **`mk-hub-poc`** (Blaze plan; Cloud Run BFF, Hosting PoC origin, reCAPTCHA Enterprise).
2. **Building Owner A** (Google Account `A`, distinct from `P`): Owns **`mk-tenant-spark-poc`** (**strictly Spark plan — ZERO billing account attached**).
3. **Building Owner B** (Google Account `B`, distinct from `P` and `A`): Owns **`mk-tenant-blaze-poc`** (**Blaze plan**, `europe-west3` or `me-central1`).
4. **Building Owner C** (Google Account `C`, distinct from `B`, used in **`L6`**): Owns **`mk-tenant-restore-poc`** (**Blaze plan**, clean target project with zero prior IAM from `mk-tenant-blaze-poc`).
5. **Developer / Test Operator** (may be same team as Platform Admin or test operator): Builds disposable PoC scripts/browser harness, executes `curl`/browser/DevTools checks, and archives redacted evidence.

### 1.2 Absolute Credential Non-Sharing Rules (Read Before Starting)
**Building Owners (`A`, `B`, `C`) MUST NEVER share with the Developer, Platform Admin, or any third party:**
- Google account passwords or 2FA/recovery codes.
- Private keys or downloaded Service Account `.json` key files (`mk-auth-signer` uses IAM `signBlob` with **zero exported JSON keys**!).
- OAuth refresh tokens or personal `gcloud auth` credentials.
- Credit card numbers, Cloud Billing Account IDs, or billing admin credentials.

**What Owners DO share (non-secret public identifiers & redacted evidence only):**
- `projectId` and public `firebaseWebConfig` (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `appId`).
- Signer service account **email address** (`mk-auth-signer@<project>.iam.gserviceaccount.com`).
- Deployed Cloud Function HTTPS URL (`exchangePlatformToken`).
- Redacted `get-iam-policy` CLI outputs, error responses, and GCP Billing SKU screenshots (with Billing Account IDs masked).

---

## 2. Paid Resources & Pre-Creation Billing Risk Checklist

**Stop and verify before any Blaze project or resource is created:**

| Role | Project | Paid Resources / Services | Exact Cost & Quota Risk (`VERIFIED BY OFFICIAL DOCUMENTATION`) | Owner Acknowledgment Required |
|---|---|---|---|---|
| **Owner A** | `mk-tenant-spark-poc` | None (Spark Auth + Firestore only) | **$0.00 hard-capped.** Do **NOT** attach any Cloud Billing account. | [ ] Confirmed NO billing account linked. |
| **Platform Admin** | `mk-hub-poc` | Cloud Run BFF, Cloud Build, Artifact Registry, Hosting, reCAPTCHA Enterprise | Cloud Run (2M req/mo free) + Cloud Build (2,500 min/mo free) + **Artifact Registry (0.5 GiB across billing account, ~$0.10/GB-mo above)** + reCAPTCHA (10K assessments/mo free). | [ ] Confirmed billing risk & post-PoC deletion plan. |
| **Owner B** | `mk-tenant-blaze-poc` | Cloud Storage (`europe-west3` or `me-central1`), Cloud Functions v2, Cloud Build, **Artifact Registry (`gcf-artifacts`)**, `gcloud firestore export` (`L6`) | **1. Regional Storage Exclusion:** 5 GB Always Free excludes `europe-west3` & `me-central1` — **charged from byte 1** (~$0.02–$0.03/GB-mo + ops/egress).<br>**2. Artifact Registry Trap:** Only **0.5 GiB free across Owner B's entire billing account** — Functions v2 container images can trigger ~$0.10/GB-mo fees immediately if uncleaned or shared with other projects.<br>**3. Budget Alerts != Caps:** GCP budget alerts only email notifications and **do NOT stop billing** (reporting latency applies). | [ ] Confirmed byte-1 regional Storage charges.<br>[ ] Confirmed Artifact Registry 0.5 GiB billing-account-wide limit.<br>[ ] Confirmed budget alerts do NOT cap spend. |
| **Owner C** | `mk-tenant-restore-poc` | Same as Owner B (`L6` only: GCS import bucket, Cloud Functions v2, Artifact Registry) | Charged from byte 1 for GCS + any Artifact Registry >0.5 GiB until Section 5 Teardown deletes the project. | [ ] Confirmed `L6` temporary Blaze charges & immediate post-test deletion. |

---

## 3. Pre-Flight Setup Checklist (Before Running `L1`–`L6`)

### 3.1 Platform Administrator Actions
- [ ] Create `mk-hub-poc` (Blaze), enable `run.googleapis.com`, `artifactregistry.googleapis.com`, `cloudbuild.googleapis.com`, `iam.googleapis.com`, `iamcredentials.googleapis.com`, `identitytoolkit.googleapis.com`, `recaptchaenterprise.googleapis.com`.
- [ ] Create runtime SA `mk-platform-broker@mk-hub-poc.iam.gserviceaccount.com` (never export JSON key).
- [ ] Deploy disposable PoC Cloud Run BFF + HTTPS PoC browser harness on Firebase Hosting (no App Check debug tokens!).
- [ ] Share `mk-platform-broker@mk-hub-poc.iam.gserviceaccount.com` email and PoC HTTPS origin URL with Owners A, B, C.

### 3.2 Building Owner A Actions (`mk-tenant-spark-poc` — Spark Only)
- [ ] Under **Google Account A**, create `mk-tenant-spark-poc` on **Spark** (verify **no billing account** attached).
- [ ] Enable Firestore (`eur3` / `europe-west3` / `me-central1`) and Firebase Auth (Email/Password + Google).
- [ ] Enable required APIs in Cloud Shell: `iam.googleapis.com`, `iamcredentials.googleapis.com`, `identitytoolkit.googleapis.com`, `firestore.googleapis.com`.
- [ ] Create zero-role signer SA: `mk-auth-signer@mk-tenant-spark-poc.iam.gserviceaccount.com` (grant **NO** project-level roles).
- [ ] Grant `roles/iam.serviceAccountTokenCreator` **strictly on that SA resource** to `mk-platform-broker@mk-hub-poc.iam.gserviceaccount.com`.
- [ ] Deploy disposable `firestore.spark.rules` from Cloud Shell and register Web App -> send **public** `firebaseWebConfig` + signer SA email to Developer.

### 3.3 Building Owner B Actions (`mk-tenant-blaze-poc` — Blaze)
- [ ] Under **Google Account B**, create `mk-tenant-blaze-poc` and upgrade to **Blaze** (acknowledge Section 2 risks; configure optional notification-only budget alert).
- [ ] Enable Firestore (`europe-west3` or `me-central1`) and Firebase Auth.
- [ ] Enable APIs: `iam.googleapis.com`, `iamcredentials.googleapis.com`, `identitytoolkit.googleapis.com`, `firestore.googleapis.com`, `cloudfunctions.googleapis.com`, `cloudbuild.googleapis.com`, `artifactregistry.googleapis.com`, `storage.googleapis.com`.
- [ ] Create zero-role `mk-auth-signer@mk-tenant-blaze-poc.iam.gserviceaccount.com` and grant `roles/iam.serviceAccountTokenCreator` on that SA resource to `mk-platform-broker@mk-hub-poc.iam.gserviceaccount.com`.
- [ ] Send **public** `firebaseWebConfig` + signer SA email to Developer.

---

## 4. Role-Separated Live Execution Checklists (`L1`–`L6`)

### `L1`: Cross-Project `signBlob` Identity & Security Replay/Revocation Tests
| Role | Exact Checklist Actions | Evidence Captured |
|---|---|---|
| **Developer / Test Operator** | 1. Sign into `mk-hub-poc` once (`globalUid = U1`) -> capture `PlatformIdToken`.<br>2. Request custom tokens `CT_1` (Spark) & `CT_2` (Blaze) via BFF `signBlob`; capture `CT_1` JWT header/payload (never signature/secret).<br>3. Execute `signInWithCustomToken` on both `tenantApp` instances -> assert `uid === U1` in both.<br>4. Test **ID-04** (`owner` in Spark, restricted `tenant` in Blaze). | Redacted decoded JWT claims (`iss`, `sub`, `aud`, `uid`, `exp`), HTTP statuses, `uid` match log. |
| **Owner A & Owner B** | 5. Seed `/members/U1` (`active`), `/members/U2` (`active`), and `/unitAccess` in respective Firestores via Cloud Shell/Admin script (or approved bootstrap).<br>6. **Owner A Only (Independent Single-User Revocation):** Flip `/members/U1.status = 'revoked'` inside `mk-tenant-spark-poc` **WITHOUT** touching `mk-auth-signer` IAM binding! | Cloud Shell command timestamp + redacted `get-iam-policy` proving IAM binding untouched. |
| **Developer / Test Operator** | 7. **Active Session Test:** Hold open `onSnapshot` listener on `mk-tenant-spark-poc` as `U1` while Owner A flips status -> verify immediate `PERMISSION_DENIED`.<br>8. **Independent Isolation:** Verify `U2` in Spark AND `U1` in `mk-tenant-blaze-poc` continue working normally.<br>9. **Old Custom-Token Replay:** Replay `CT_1` after >300s expiry (expect expiry error) and replay fresh unused `CT_1` after `/members/U1` revocation (Platform refuses new mint; direct Spark read/write returns `PERMISSION_DENIED`).<br>10. **Cross-Tenant Token Replay:** Pass `CT_1` to `tenant2Auth` (`auth/invalid-custom-token`), pass Tenant 1 ID Token to Tenant 2 Firestore REST (`401`/`403`), pass `PlatformIdToken` to Tenant 2 REST (`401`/`403`).<br>11. **Blaze `revokeRefreshTokens` + Optional Building Disconnect:** Owner B revokes `U1` refresh tokens; afterward Owner A tests removing `mk-auth-signer` IAM binding (building disconnect). | Listener error log, `curl` `401`/`403` outputs, error code log (`auth/invalid-custom-token`). *(If Spark `signBlob` fails with zero-role SA, record exact error and test `roles/firebaseauth.admin` branch per `L1` spec.)* |

### `L2`: Firebase Storage Provisioning & Regional Billing Check
| Role | Exact Checklist Actions | Evidence Captured |
|---|---|---|
| **Owner A** | 1. Attempt to initialize default Cloud Storage bucket (`*.firebasestorage.app`) in `mk-tenant-spark-poc` Console/CLI -> verify Spark blocks with `402`/`403`. | Screenshot / CLI error showing Blaze requirement. |
| **Owner B** | 2. Provision Storage bucket in `mk-tenant-blaze-poc` explicitly in **`europe-west3` or `me-central1`**. Verify actual location via `gcloud storage buckets describe gs://<bucket> --format="value(location)"` (abort/recreate if defaulted to `US`!).<br>3. Deploy `storage.rules` (5 MiB cap, MIME `image/(jpeg|png|webp)|application/pdf`, block `.svg`/`.html`). | `gcloud storage buckets describe` location output. |
| **Developer / Test Operator** | 4. Run Spark `proofMode: 'reference_only'` submission test.<br>5. On Blaze: upload 5 compressed WebP receipts (<300 KB) + 1 PDF (expect success) + 1 `.svg` + 1 `.html` + 1 >5 MiB file (expect rule rejection). | Storage Rules rejection logs for `.svg`/`.html`/oversized. |
| **Owner B** | 6. Wait 24–48h -> capture **GCP Billing Cost Table** filtered to `mk-tenant-blaze-poc` showing regional Storage SKUs (non-zero byte-1 accrual). | Masked Billing SKU screenshot. |

### `L3`: Cloud Functions v2 Deployment & Artifact Registry Cost Check
| Role | Exact Checklist Actions | Evidence Captured |
|---|---|---|
| **Owner B** | 1. Deploy disposable PoC Cloud Functions v2 (`exchangePlatformToken`, `generateAssessmentRun`, `approvePaymentSubmission`, `reverseTransaction`) + `firestore.blaze.rules` (`allow write: if false` on posted financial collections) in `europe-west3`/`me-central1`.<br>2. Run 3 redeployments to simulate routine updates.<br>3. Configure Artifact Registry cleanup policy on `gcf-artifacts` repository (`keep-most-recent-versions: 2` / delete untagged/old images) and run `gcloud artifacts docker images list`. | `gcloud artifacts docker images list` size output & cleanup policy screenshot. |
| **Developer / Test Operator** | 4. Execute live Blaze client SDK bypass tests (`treasurer` direct write -> `PERMISSION_DENIED`), Resident calling financial Cloud Function (`permission-denied`), and concurrent duplicate `approvePaymentSubmission` call. | Function logs & client rejection trace. |
| **Owner B** | 5. Inspect Cloud Build minutes & Artifact Registry SKU line items in Billing Console. | Masked Billing SKU screenshot. |

### `L4`: App Check & reCAPTCHA Enterprise 7-Day TTL Verification
| Role | Exact Checklist Actions | Evidence Captured |
|---|---|---|
| **Platform Admin & Owner B** | 1. Register real HTTPS PoC origin (`*.web.app` / Cloud Run URL — **NO debug tokens!**) in reCAPTCHA Enterprise on `mk-hub-poc` and `mk-tenant-blaze-poc`.<br>2. Set App Check Token TTL = **7 days** (`604800s`) and enforce App Check on Firestore & Storage in `mk-tenant-blaze-poc`. | App Check TTL & enforcement console screenshot. |
| **Developer / Test Operator** | 3. Perform 500 authenticated Firestore reads/writes across 2 browser sessions using real App Check token.<br>4. Send 1 unattested `curl` Firestore REST request omitting `X-Firebase-AppCheck` header. | `curl` `401`/`PERMISSION_DENIED` output. |
| **Owner B & Platform Admin** | 5. Inspect reCAPTCHA Enterprise Metrics dashboard and verify assessment count remained minimal (<= 5 assessments, not ~500). | reCAPTCHA Enterprise metrics screenshot. |

### `L5`: Shared-Device `memoryLocalCache()` & iOS Safari PWA Verification
| Role | Exact Checklist Actions | Evidence Captured |
|---|---|---|
| **Platform Admin** | 1. Ensure PoC PWA shell (Workbox `NetworkOnly` for auth/Firestore/Storage/BFF, `memoryLocalCache()` for Tenant Firestore, Tier-2 draft cleanup) is live on HTTPS PoC origin. | Workbox route config verification. |
| **Developer / Test Operator** | 2. On **Desktop Chrome** and **physical iOS Safari** (both Safari tab AND installed Home Screen PWA):<br>   - Sign in as User A -> load Building 1 financial data -> inspect Chrome DevTools (`Application -> IndexedDB` & `Cache Storage`) and Safari Web Inspector.<br>   - Confirm **0** Tenant Firestore IndexedDB databases and **0** Firestore/Storage/API URLs in Workbox `CacheStorage`.<br>   - Test (a) clean Sign Out -> User B sign in, (b) abrupt tab close -> reopen, and (c) offline-revoked User A reconnect -> confirm `terminate()`/`deleteApp()`, Tier-2 draft wipe, and zero User A leakage to User B. | Chrome DevTools & Safari Web Inspector screenshots. |

### `L6`: Clean-Room Backup, Restore & IAM Non-Leakage Verification
| Role | Exact Checklist Actions | Evidence Captured |
|---|---|---|
| **Owner B** | 1. Populate `mk-tenant-blaze-poc` (Source) with 10 units, co-owners, tenants, 2 assessments, multi-unit payments, 1 reversal, Storage receipts, **1 revoked member `U_revoked`**, and **1 dummy collaborator IAM binding** (e.g., `roles/viewer` on a test identity) to prove non-carryover.<br>2. Capture Source IAM policy: `gcloud projects get-iam-policy mk-tenant-blaze-poc` & `gcloud iam service-accounts list`.<br>3. Run `gcloud firestore export gs://<source-backup-bucket>` + Storage copy + `firestore.rules`/`storage.rules`/`firestore.indexes.json` + SHA-256 `manifest.json` (verifying export works with `planTier: 'free'` / `'canceled'` flags). | Source IAM snapshot + SHA-256 `manifest.json`. |
| **Owner C** | 4. Under **Google Account C**, create fresh `mk-tenant-restore-poc` (Blaze, clean IAM), create fresh `mk-auth-signer@mk-tenant-restore-poc.iam.gserviceaccount.com`, deploy clean rules/functions, and run `gcloud firestore import` + Storage restore from Owner B's exported archive (importing data/rules/objects ONLY — **never** IAM policies or source SA emails!).<br>5. Capture Target IAM policy & SA list after restore. | Target `get-iam-policy` + `service-accounts list` showing zero Owner B principals or `mk-tenant-blaze-poc` SAs. |
| **Platform Admin & Developer** | 6. Run Post-Restore Integrity Verifier (`Sum(debits) === Sum(credits)`, `Sum(unitCharges.remainingMinor) === FinancialAccount(1200)`, `nextSeq > max(receiptSeq)`, 100% doc count & SHA-256 match).<br>7. Point Platform `buildings/{bId}.tenantProjectId` -> `mk-tenant-restore-poc`; log in once as `U1` (succeeds, receipts readable) and as `U_revoked` (denied `PERMISSION_DENIED`). | Integrity Verifier JSON report, IAM diff report, `U1` success + `U_revoked` denial logs. |

---

## 5. Mandatory Post-PoC Teardown & Zero-Billing Verification

Execute **immediately** after evidence archival so no Blaze micro-charges persist:

1. **Owner B (`mk-tenant-blaze-poc`) & Owner C (`mk-tenant-restore-poc`):**
   - [ ] Delete Cloud Functions (`gcloud functions delete ... --gen2`) and delete Artifact Registry repository (`gcloud artifacts repositories delete gcf-artifacts --location=<region>`).
   - [ ] Empty & delete ALL Cloud Storage and backup buckets (`gcloud storage rm -r gs://<bucket>` then `gcloud storage buckets delete gs://<bucket>`).
   - [ ] Delete `mk-auth-signer` service account and remove any cross-project IAM bindings.
   - [ ] Unlink Cloud Billing (`gcloud billing projects unlink <project-id>`) and delete PoC projects (`gcloud projects delete <project-id>`).
2. **Owner A (`mk-tenant-spark-poc`):**
   - [ ] Remove `roles/iam.serviceAccountTokenCreator` binding, delete `mk-auth-signer`, and delete `mk-tenant-spark-poc`.
3. **Platform Admin (`mk-hub-poc`) & Developer:**
   - [ ] Delete Cloud Run service, Artifact Registry repo, Hosting site, unlink billing, delete `mk-hub-poc`, and wipe temporary local emulator/PoC test directories.
4. **Final Verification (72h post-teardown):**
   - [ ] Platform Admin, Owner B, and Owner C check GCP Billing Console to confirm daily spend returned to **$0.00**.
