# E-03 — MK Building Manager: Firebase Project & Deployment Model

**Document ID:** `E-03`  
**Program Phase:** Phase E — Production Architecture & Security Design (**Architecture-Only / ZERO Cloud Execution**)  
**Date:** 2026-12-05  
**Extends & Reconciles:** `FIREBASE_OWNERSHIP_AND_ISOLATION.md`, `PHASE_0_1_7_OWNER_AUTHORIZATION_MATRIX.md`, `PHASE_0_1_7_REVISED_COST_AND_BILLING_CONTROLS.md` + Mandatory Technical Decisions #11  

---

## 1. Independent Project Ownership Topology (`BD-01`–`BD-07`)

```mermaid
flowchart LR
  subgraph AccP["Google Account P — Platform Owner"]
    BillP["Billing Account P (Blaze)"]
    HubProj["mk-platform-hub\n• Global Auth\n• Hub Firestore (Routing/Billing)\n• PWA Firebase Hosting\n• Hub BFF Cloud Run"]
    BillP --- HubProj
  end

  subgraph AccA["Google Account A — Building A Owner"]
    BillA["Billing Account A (Blaze)"]
    ProjA["bldg-nile-maadi\n• Tenant Auth & App Check\n• Tenant Firestore (Ledger)\n• Tenant Cloud Functions v2\n• Tenant Cloud Storage\n• Same-Region Backup Bucket"]
    BillA --- ProjA
  end

  subgraph AccB["Google Account B — Building B Owner"]
    BillB["Billing Account B (Blaze)"]
    ProjB["bldg-yasmin-zayed\n• Independent Sovereign Blaze Stack"]
    BillB --- ProjB
  end

  subgraph AccS["Google Account S — Sandbox Evaluator"]
    NoBill["NO Billing Account (Spark $0.00)"]
    ProjS["bldg-sandbox-eval\n• Spark Non-Financial Sandbox ONLY"]
    NoBill --- ProjS
  end

  AccP -. "ZERO Cross-Account Billing / IAM Authority" .- AccA
  AccA -. "ZERO Cross-Tenant Visibility or Authority" .- AccB
```

### 1.1 Hard Governance Rules
1. **No Automatic Project Creation Assumed:** Programmatic GCP project creation via Google APIs requires either a Google Cloud Organization + Billing Account permissions or explicit owner OAuth consent (subject to Google OAuth sensitive-scope verification and per-account GCP project quotas of ~5–30 projects `[VERIFIED BY OFFICIAL DOCUMENTATION]`). Therefore, **the architecture NEVER assumes MK Platform can silently create projects on an owner's behalf**.
2. **Strict Non-Delegation (`BD-04`–`BD-07`):**
   - `Account P` cannot create projects, attach billing, grant IAM, or delete projects for `Account A`, `B`, or `C`.
   - `Account A/B/C` cannot authorize or alter `Account P` or each other.
   - The technical operator cannot click approvals or link billing on behalf of any owner.
   - Zero shared Google passwords, 2FA codes, OAuth refresh tokens, raw Billing Account IDs, or downloaded Service Account JSON files.

---

## 2. Spark Mode vs Blaze Mode vs Sovereign Blaze Mode

| Capability | Spark Mode (No Billing Linked) | Standard Blaze Mode (`iam_delegated_signblob`) | Sovereign Blaze Mode (`tenant_cloud_function` — **PREFERRED**) |
|---|---|---|---|
| **Official Billing Requirement** | `$0.00` hard quota cap (`[VERIFIED BY OFFICIAL DOCUMENTATION]`) | Blaze pay-as-you-go (`Account A/B/C`) | Blaze pay-as-you-go (`Account A/B/C`) |
| **Building Setup, Units, Announcements, Maintenance** | **Allowed** | **Allowed** | **Allowed** |
| **Authoritative Financial Posting (Ledger, Payments, Receipts, Reversals, Expenses)** | **HARD-BLOCKED** (`allow write: if false` in `firestore.spark.rules`; preview math only) (`BD-18`) | **Allowed** (via Tenant Cloud Functions v2) | **Allowed** (via Tenant Cloud Functions v2) |
| **Cloud Storage Binary Uploads (Receipts/Vouchers/Docs)** | **UNAVAILABLE** (Blaze required since Feb 3, 2026 `[VERIFIED BY OFFICIAL DOCUMENTATION]`; falls back to `reference_only`) | **Allowed** (Regional bucket) | **Allowed** (Regional bucket) |
| **Managed Firestore Export / PITR Backups** | **UNAVAILABLE** (Client-orchestrated JSON/ZIP export only) | **Allowed** | **Allowed** |
| **Platform Hub IAM Access on Tenant Project** | Resource-scoped `TokenCreator` on `mk-auth-signer` *(gated on Live PoC `L1`)* | Resource-scoped `TokenCreator` on `mk-auth-signer` | **ZERO Platform IAM** (`exchangePlatformToken` runs inside Tenant Project) (`BD-20`) |
| **Production Financial Grade Eligibility** | **NO (Non-Financial Sandbox Only)** | **Conditional** (higher Hub blast radius) | **YES — Recommended Production Standard** |

---

## 3. Independent Tenant Provisioning & Owner Approval Workflow

Because automatic silent provisioning is neither guaranteed nor authorized, provisioning uses a **5-Gate Owner-Executed Workflow** with two supported execution paths:

### 3.1 Execution Paths
1. **Path A — Owner-Run Cloud Shell / Open-Source Bootstrap CLI (Primary Zero-Trust Path, Ready Day 1):**
   - Owner signs into their own Google account in Firebase Console / Google Cloud Shell.
   - Owner creates the Firebase project, selects data region (`europe-west3` or `me-central1`), and (for production finance) links their own Cloud Billing Account.
   - Owner runs MK's pinned, SHA-256-verified open-source bootstrap script (`mk-tenant-bootstrap`) inside **their own authenticated Cloud Shell** (zero credentials ever leave the owner's session).
   - Script enables required APIs, creates Firestore DB, regional Storage bucket, same-region backup bucket, deploys signed `firestore.rules`, `storage.rules`, `firestore.indexes.json`, deploys Tenant Cloud Functions v2 (including `exchangePlatformToken` in Sovereign Blaze Mode), configures App Check reCAPTCHA Enterprise, writes `/system/metadata` + `/system/verification` (`challengeToken`), and outputs the public `firebaseWebConfig` + function endpoint URL.
   - Owner pastes the public config into MK Onboarding Wizard -> Hub verifies `challengeToken` and activates the building.
2. **Path B — Ephemeral OAuth-Assisted Wizard (Optional Post-Verification UX):**
   - Deferred until Google OAuth verification for sensitive scopes is formally approved. Uses PKCE + RAM-only <60s OAuth token (never persisted, immediately revoked after setup) and still requires explicit owner consent screens for project selection and billing.

### 3.2 Mandatory 6-Class Owner Approval Gate Model (Carried from Phase 0.1.7)
Every cloud lifecycle milestone requires an **independent, explicit owner approval** by the specific account holder (approving Step $N$ never authorizes Step $N+1$):
1. **Gate 1 — Project Creation** (Owner creates named project in own Google account).
2. **Gate 2 — Billing Attachment & Budget Alerts** (Owner attaches own Billing Account, sets 50%/90%/100% alerts + eligible native spend caps, acknowledges alerts are NOT hard spending caps).
3. **Gate 3 — IAM & API Enablement** (Owner enables minimal APIs and binds strictly least-privilege local SAs).
4. **Gate 4 — Rules & Functions Deployment** (Owner deploys pinned release tag `vX.Y.Z` after reviewing changelog & SHA-256 manifest).
5. **Gate 5 — Verification & Cutover** (Post-deploy health check, App Check verification, Trial Balance = 0 check before onboarding residents).
6. **Gate 6 — Teardown / Offboarding** (Owner independently unlinks billing, archives final backup, and deletes exact named project).

---

## 4. IAM Boundaries (Least-Privilege Matrix)

### 4.1 Platform Hub Project (`Account P`)
| Principal | Role / Permission | Scope |
|---|---|---|
| `Account P` (Human Owner) | `roles/owner` (protected by hardware/app 2FA) | `mk-platform-hub` ONLY |
| `mk-hub-bff-sa@mk-platform-hub.iam.gserviceaccount.com` | `roles/datastore.user` (Hub Firestore), `roles/firebaseauth.viewer` | `mk-platform-hub` ONLY (ZERO IAM on Sovereign Blaze tenants) |
| CI/CD Deployer (OIDC Workload Identity Federation — no static JSON keys) | `roles/firebasehosting.admin`, `roles/run.admin` | `mk-platform-hub` ONLY |

### 4.2 Tenant Project (`Account A/B/C` — Sovereign Blaze Mode)
| Principal | Role / Permission | Scope |
|---|---|---|
| `Account A/B/C` (Human Building Owner) | `roles/owner` (protected by 2FA) | Own Tenant Project ONLY |
| `mk-tenant-fn-sa@<tenant>.iam.gserviceaccount.com` (Runtime SA for Tenant Cloud Functions v2) | `roles/datastore.user`, `roles/storage.objectAdmin` (bucket-scoped), `roles/firebaseauth.admin` (for `revokeRefreshTokens`), `roles/iam.serviceAccountTokenCreator` **strictly on itself** (same-project `createCustomToken`) | Own Tenant Project ONLY |
| `mk-tenant-backup-sa@<tenant>.iam.gserviceaccount.com` | `roles/datastore.importExportAdmin`, `roles/storage.objectCreator` (strictly on backup bucket — append-only retention lock) | Own Tenant Project ONLY |
| **Platform Hub SAs (`Account P`)** | **NONE (`0` IAM bindings in Sovereign Blaze Mode)** | **NO ACCESS** |

---

## 5. Fleet Deployment, Versioning & Sovereign Blaze Operational Complexity (Mandatory Decision #11)

### 5.1 The Sovereign Fleet Problem (`[ARCHITECTURAL PROPOSAL]` / `[OPEN / UNVERIFIED]` at Scale)
Because MK Platform holds **zero IAM** on Sovereign Blaze tenant projects, MK cannot silently push breaking Cloud Functions or Security Rules updates across 100+ customer projects.
- **Version Contract (`/system/metadata`):** Every tenant project stores `schemaVersion`, `rulesVersion`, `functionsVersion`, `deploymentMode`, and `minCompatiblePwaVersion`.
- **Release Channels & Compatibility Window:**
  - The PWA maintains backward compatibility for at least `N-1` minor tenant versions (`functionsVersion` & `rulesVersion`).
  - When MK publishes a release (`v1.2.0`), an immutable GitHub Release publishes the signed deployment bundle + SHA-256 manifest + one-line Cloud Shell upgrade command (`mk-tenant-upgrade --version v1.2.0`).
  - Building Owners see an in-app **"Upgrade Available"** banner (non-blocking for minor updates; blocking sensitive financial UI with clear instructions only for critical security patches where `rulesVersion < MIN_SAFE_RULES_VERSION`).
- **Hidden Operational Cost & Hygiene (`[VERIFIED BY OFFICIAL DOCUMENTATION]`):**
  - Every Cloud Functions v2 deployment builds a container image via Cloud Build and pushes layers to regional Artifact Registry (`gcf-artifacts`). Without an Artifact Registry cleanup policy, old container images accumulate indefinitely past the `0.5 GiB` account-wide free tier (`https://cloud.google.com/artifact-registry/pricing`, accessed `2026-12-05`).
  - **Mandatory Provisioning Step:** Every tenant bootstrap script configures an Artifact Registry cleanup policy keeping only the latest `2` function image versions and purging untagged/older images > `7` days.

### 5.2 Unresolved Question Analysis (Decision #11)
- **What is known:** Sovereign Blaze eliminates Platform IAM blast radius completely, and Artifact Registry accumulates stale layers without cleanup policies.
- **What is unknown `[REQUIRES LIVE VALIDATION]`:** Real-world Cloud Shell upgrade friction for non-technical HOA presidents, exact cold-start latency and Artifact Registry storage size (MB) of the MK financial functions bundle after 3 consecutive redeployments.
- **How to verify:** Live PoC `L3` (3 consecutive deployments + cleanup policy measurement) + pilot onboarding usability test with 2–3 non-technical building owners.
- **Blocks implementation?** Does **not** block Phase F backend code; **blocks large-scale (> 25 buildings) fleet onboarding** until automated upgrade UX & cleanup policies are verified.

---

## 6. Rollback & Teardown Procedures

### 6.1 Function & Rules Rollback (Zero Data Loss)
1. **Never roll back Firestore data automatically on a code rollback** (ledger is append-only; schema migrations must be strictly additive/backward-compatible).
2. Re-deploy previous pinned git release tag (`vX.Y.(Z-1)`) for `firestore.rules`, `storage.rules`, and Cloud Functions v2 (`firebase deploy --only functions,firestore:rules,storage` from owner's Cloud Shell).
3. Verify `/system/metadata` version and run read-only Trial Balance check (`Sum(Debits) === Sum(Credits)`).

### 6.2 Sovereign Building Offboarding & Teardown Procedure (Owner-Executed)
1. **Export First (`BD-11`, `BD-16`):** Owner executes full managed Firestore export + Storage archive + human-readable CSV/Excel financial package and verifies SHA-256 checksums locally.
2. **Disconnect Hub Pointer:** Owner clicks **"Disconnect Building from MK"** -> Hub sets `buildings/{id}.operationalStatus = 'offboarded'` and removes routing pointers (Hub never deletes the owner's project).
3. **Owner-Controlled Cleanup (Exact Project ID Only — Never Wildcards):**
   - Delete Cloud Functions v2 (`gcloud functions delete ... --gen2 --project=<EXACT_ID>`).
   - Purge `gcf-artifacts` repository and Cloud Storage buckets inside `<EXACT_ID>`.
   - Delete any `mk-*` service accounts and remove billing linkage.
   - Delete `<EXACT_ID>` in Google Cloud Console (30-day GCP recovery grace period) and perform **72-hour post-teardown Cloud Billing check** confirming `$0.00` daily spend.
