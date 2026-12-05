# PHASE E.1 — Cloud Shell IAM, Billing & Owner Authorization Matrix
## MK Building Manager (`MK-teck`)
**Audit Status:** Current `ops/mk-tenant-bootstrap.sh` **`FAILED`** on 4 concrete defects (`E1-DEF-004`, `E1-DEF-005`, `E1-DEF-011`, `E1-DEF-015`); Corrected least-privilege IAM & Billing matrix below is **`DESIGN ONLY`** / **`VERIFIED` (Official GCP Docs)** where cited.

---

## 1. Critical Audit Defects Found in Existing `ops/mk-tenant-bootstrap.sh`

| Defect ID | Exact File & Line | Audit Status | Finding |
| :--- | :--- | :--- | :--- |
| **`E1-DEF-004`** | `ops/mk-tenant-bootstrap.sh:88-130` & `firebase/functions/src/index.ts:38-43` | **`FAILED`** | Bootstrap creates `mk-tenant-fn-sa`, **but `CALLABLE_OPTS` in `index.ts` does NOT pass `serviceAccount`!** Cloud Functions v2 will deploy using the over-privileged Default Compute Engine SA (`<number>-compute@developer.gserviceaccount.com`) instead of `mk-tenant-fn-sa`, breaking both least-privilege and same-project `createCustomToken`! Furthermore, bootstrap never injects `MK_HUB_PROJECT_ID` or `ALLOWED_PWA_ORIGINS` runtime env vars. |
| **`E1-DEF-005`** | `ops/mk-tenant-bootstrap.sh:82` & `firebase/firebase.json:3` | **`FAILED`** | In `--mode spark-sandbox`, line 82 runs `firebase deploy --only firestore:rules --config firebase/firebase.json`, **which points to `firestore.blaze.rules` instead of `firestore.spark.rules`!** Spark sandbox deployments would silently push the wrong ruleset. |
| **`E1-DEF-011`** | `ops/mk-tenant-bootstrap.sh:56-138` | **`FAILED`** | Bootstrap does not create the Firebase Web App, does not configure HTTP Referrer & API Restrictions on the auto-created Web API Key, and leaves App Check & Cloud Scheduler backups as manual steps (`lines 134-137`). |
| **`E1-DEF-015`** | `ops/mk-tenant-bootstrap.sh:98` | **`DESIGN ONLY` (Tightening Required)** | `mk-tenant-fn-sa` is granted broad `roles/firebaseauth.admin` (which allows deleting arbitrary users & altering Auth providers) instead of a custom narrow role limited to `firebaseauth.users.get` + `firebaseauth.users.update` (the exact permissions needed for `verifyIdToken(..., true)` and `revokeRefreshTokens`), and lacks bucket-scoped Storage permissions if server-side voucher checks are added. |

---

## 2. Complete Google Cloud Permission Matrix for Tenant Bootstrap & Runtime (§4)

### 2.1 Execution-Time Permissions (Held ONLY by Owner `Account A/B/C` Inside Owner's Cloud Shell — Temporary Session Only)

**Zero permissions in this table are ever granted to Hub (`Account P`), to the PWA browser, or to any MK operator.**

| Operation | Google Cloud Permission(s) Required | Target Resource | Duration | Can Be Narrowed Further? | Owner Review & Revocation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Create GCP Project** *(Gate 1)* | `resourcemanager.projects.create` | Owner's GCP account (or Folder/Org if any) | **Temporary** (one-time owner Cloud Shell session) | Already minimal atomic permission. | Owner executes in own Cloud Shell; project can be deleted anytime (`gcloud projects delete <EXACT_ID>`). |
| **2. Link Cloud Billing Account (Blaze)** *(Gate 2 — Separate Consent!)* | `billing.resourceAssociations.create` (on Project) + `billing.accounts.get` / `roles/billing.user` (on Billing Account) | Exact `<tenantProjectId>` + Owner's Billing Account | **Temporary** (one-time) | Already minimal; **must never be combined with project creation without separate explicit prompt**. | Owner can unlink billing anytime in Google Cloud Billing Console (`gcloud billing projects unlink`). |
| **3. Add Firebase to GCP Project** | `firebase.projects.update`, `serviceusage.services.enable` | Exact `<tenantProjectId>` | **Temporary** | Minimal for Firebase activation. | Visible in Cloud Audit Logs; removable via project teardown. |
| **4. Enable Minimal Required APIs** | `serviceusage.services.enable` | Exact `<tenantProjectId>` (strict 12-API allowlist in `mk-tenant-bootstrap.sh:60-73`) | **Temporary** | Yes — remove `recaptchaenterprise.googleapis.com` if standard reCAPTCHA v3 is chosen; never enable unneeded APIs (Compute, BigQuery, etc.). | Owner can disable any API via `gcloud services disable`. |
| **5. Create Regional Firestore DB & Storage Bucket** | `datastore.databases.create`, `storage.buckets.create`, `storage.buckets.update` (30d Retention Lock) | `<tenantProjectId>/(default)` & `gs://<projectId>-mk-backups` | **Temporary** | Minimal for DB/bucket provisioning. | Visible in Firestore & Cloud Storage Consoles. |
| **6. Create Tenant-Local Service Accounts & Bind Least-Privilege IAM** *(Gate 3)* | `iam.serviceAccounts.create`, `iam.serviceAccounts.setIamPolicy`, `resourcemanager.projects.setIamPolicy` | `<tenantProjectId>` ONLY (specifically `mk-tenant-fn-sa` and `mk-tenant-backup-sa`) | **Temporary** | Owner's `roles/owner` holds this during Cloud Shell run; **never delegated to Hub or browser**. | Owner inspects exact IAM bindings via `gcloud projects get-iam-policy <EXACT_ID>` and can delete SAs anytime. |
| **7. Deploy Rules, Indexes & Cloud Functions v2** *(Gate 4)* | `firebaserules.releases.create`, `cloudfunctions.functions.create`, `run.services.setIamPolicy`, `cloudbuild.builds.create`, `iam.serviceAccounts.actAs` (strictly on `mk-tenant-fn-sa`) | Exact `<tenantProjectId>` | **Temporary** (during bootstrap & owner-run upgrades) | Yes — scope `iam.serviceAccounts.actAs` to `mk-tenant-fn-sa` only. | Owner reviews signed git release SHA-256 before running `mk-tenant-upgrade.sh`. |
| **8. Configure Artifact Registry Cleanup Policy** | `artifactregistry.repositories.update` | `gcf-artifacts` repo in `<region>` | **Temporary** | Minimal; prevents unbounded container image billing past 0.5 GiB free tier. | Visible in Artifact Registry Console. |
| **9. Register Web App, Restrict API Key & Enable App Check** | `firebase.clients.create`, `apikeys.keys.update`, `firebaseappcheck.services.update` | `<tenantProjectId>` Web App & API Key | **Temporary** | Minimal; locks API Key to platform HTTP Referrers + required APIs. | Owner can rotate/delete Web API Key or change App Check settings in Firebase Console anytime. |

---

### 2.2 Permanent Runtime Service Account Permissions (Strictly Inside `<tenantProjectId>` — ZERO Hub IAM!)

| Principal (Owned by `Account A/B/C`) | Current Permission in `mk-tenant-bootstrap.sh` | Recommended Narrower Permission | Resource Scope | Permanent or Temporary? | Owner Revocable? |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`mk-tenant-fn-sa@<tenant>.iam.gserviceaccount.com`** (Cloud Functions v2 Runtime SA) | `roles/datastore.user` (`line 97`) | `roles/datastore.user` (standard Firestore read/write) | `<tenantProjectId>` Firestore ONLY | **Permanent** (while building active) | Yes — instant deletion or IAM removal in owner's GCP Console. |
| **`mk-tenant-fn-sa@<tenant>.iam.gserviceaccount.com`** | `roles/firebaseauth.admin` (`line 98`) — **TOO BROAD (`E1-DEF-015`)** | **Custom Role `mkTenantAuthRevoker`** with strictly: `firebaseauth.users.get`, `firebaseauth.users.update` *(verify in Live PoC `L3` whether `revokeRefreshTokens` requires any additional perm)* | `<tenantProjectId>` Firebase Auth ONLY | **Permanent** | Yes. |
| **`mk-tenant-fn-sa@<tenant>.iam.gserviceaccount.com`** | `roles/iam.serviceAccountTokenCreator` **strictly on itself** (`line 100`) | Already narrowest possible — **same-project self-binding ONLY** (required for `createCustomToken` & pairing attestation `signJwt` without JSON key). | `projects/<tenant>/serviceAccounts/mk-tenant-fn-sa@...` ONLY | **Permanent** | Yes. |
| **`mk-tenant-backup-sa@<tenant>.iam.gserviceaccount.com`** (Scheduled Export SA) | `roles/datastore.importExportAdmin` (`line 101`) + `roles/storage.objectCreator` on backup bucket (`line 111`) | Already tight (append-only `objectCreator` on 30d Retention Lock bucket — cannot delete/overwrite backups!). Note: can narrow `datastore.importExportAdmin` to export-only custom role (`datastore.databases.export`). | `<tenantProjectId>` Firestore + `gs://<tenant>-mk-backups` ONLY | **Permanent** | Yes. |
| **Platform Hub (`Account P` / `mk-hub-bff-sa`)** | **NONE (`0` bindings)** | **NONE (`0` bindings — HARD INVARIANT)** | **NO ACCESS** | N/A | Guaranteed by architecture (`BD-20`). |

---

## 3. Mandatory Separate Owner Approval Gates (Non-Delegable)

Every privileged cloud milestone requires a **separate, explicit confirmation by the project owner (`Account A/B/C`)**:

1. **Gate 1 — Project Ownership & Creation Consent:** Owner explicitly confirms exact `<tenantProjectId>` and acknowledges they are creating/using a project inside **their own** Google account (`Account P` cannot approve).
2. **Gate 2 — Independent Billing & Blaze Consent (STRICTLY SEPARATE FROM GATE 1):**
   - Explicitly displays: exact Billing Account Name/ID selected by owner, Blaze pay-as-you-go nature, estimated monthly cost band, and explicit acknowledgment that **Cloud Billing Budget Alerts (50%/80%/100%) are notifications ONLY and NOT hard spending caps**.
   - Requires typing an explicit confirmation string (e.g., `I-OWN-BILLING-<EXACT_PROJECT_ID>`).
   - If the user declines Gate 2, workflow offers **Spark Non-Financial Sandbox Mode** (`$0.00` hard boundary, financial posting hard-locked via `firestore.spark.rules`).
3. **Gate 3 — IAM & Deployment Consent:** Displays exact list of 2 local Service Accounts (`mk-tenant-fn-sa`, `mk-tenant-backup-sa`), exact zero-Hub-IAM confirmation, and SHA-256 of pinned release bundle before running `firebase deploy`.
4. **Gate 4 — Live Pairing Activation Consent (In-Browser):** Owner confirms paired `<tenantProjectId>` and active Google Cloud email inside their authenticated PWA session before Hub flips the building to `active`.
5. **Gate 5 — Teardown Consent:** Separate owner-only destructive confirmation (`EXPORTED-AND-DELETE-<EXACT_PROJECT_ID>` in `ops/mk-tenant-teardown.sh:27`) + mandatory 72-hour post-teardown billing check.

---

## 4. Verification Status Summary

| Audit Item | Status | Evidence |
| :--- | :--- | :--- |
| Zero permanent Hub IAM on Sovereign Blaze tenants | `VERIFIED` | `ops/mk-tenant-bootstrap.sh:87-111`, `ops/cleanRoomRestoreVerifier.ts:215-228` (`PF-14`/`PF-15`). |
| `mk-tenant-fn-sa` bound to deployed Cloud Functions v2 | **`FAILED`** | Missing `serviceAccount` in `firebase/functions/src/index.ts:38-43` (`E1-DEF-004`). |
| Spark mode deploys `firestore.spark.rules` | **`FAILED`** | `ops/mk-tenant-bootstrap.sh:82` uses `firebase/firebase.json:3` (`firestore.blaze.rules`) (`E1-DEF-005`). |
| Separate Project Creation vs Billing Owner Consent Gates | **`FAILED` (Not Yet in Script)** | `ops/mk-tenant-bootstrap.sh:48-52` has only 1 combined prompt and does not handle project creation or billing attachment (`E1-DEF-011`). |
| Custom narrow Auth role replacing `roles/firebaseauth.admin` | `UNVERIFIED` | Requires Live PoC `L3` test of `revokeRefreshTokens` + `verifyIdToken(..., true)` with custom role. |
