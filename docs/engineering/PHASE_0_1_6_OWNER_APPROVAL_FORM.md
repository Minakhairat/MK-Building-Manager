# MK Building Manager — Phase 0.1.6 Live Cloud PoC Owner Approval Form (`L1`–`L6`)

**Document Status:** Phase 0.1.7 Revised Decision Record (**Execution NOT Authorized Yet**)  
**Local Gate Prerequisite:** Local Emulator Hardening `E1`–`E4` & `E4b` (`18/18` PASSED, `/app/applet/` verified untouched)  
**Reconciled Reference Suite:** `PHASE_0_1_7_SAFETY_RECONCILIATION_REPORT.md`, `PHASE_0_1_7_REVISED_COST_AND_BILLING_CONTROLS.md`, `PHASE_0_1_7_OWNER_AUTHORIZATION_MATRIX.md`, `PHASE_0_1_7_FINAL_PRE_LIVE_ACCEPTANCE_MATRIX.md`  
**Phase 1 Application Build Gate:** **BLOCKED**  

> **Strict Rule Against Bundled Approval:** Approving any single action below authorizes **ONLY that exact action** for its named project and owner. Approval of one step **never** implies authorization for project creation, billing attachment, another live test `L*`, or teardown. Zero passwords, 2FA codes, OAuth refresh tokens, private keys, service-account `.json` files, or raw billing credentials may ever be requested or shared.

---

## 1. Designated Participants, Region & Device Inputs (Required Before Execution)

- **Platform Administrator (`Account P`):** `[ Distinct Google Account Email/ID — NO password ]`
- **Building Owner A (`Account A` — Spark Only):** `[ Distinct Google Account Email/ID ]`
- **Building Owner B (`Account B` — Blaze Source):** `[ Distinct Google Account Email/ID ]`
- **Building Owner C (`Account C` — Blaze Restore Target):** `[ Distinct Google Account Email/ID ]`
- **Developer / Test Operator:** `[ Operator Name / Contact ]`
- **Primary Cloud Region (Blaze Projects):** `[ ] europe-west3 (Frankfurt)` | `[ ] me-central1 (Doha)`
- **Physical iOS Safari Device (`L5` Mandatory — No Simulators):** `[ Model & iOS Version ]`

---

## 2. Granular Separated Authorizations (Six Distinct Authorization Gates)

### Gate A — Authorization to Modify Local `/tmp/mk-poc-sandbox/` Live-Harness Files
| Item ID | Responsible Owner / Operator | Exact Target Path | Exact Scope | Max Permitted Spend | Approval Status |
|---|---|---|---|---|---|
| **`AUTH-LOCAL-1`** | Test Operator / Developer (with Project Owner sign-off) | `/tmp/mk-poc-sandbox/live-harness/` & `/tmp/mk-poc-sandbox/functions/` (Blaze copy ONLY) | Implement `bff-server.ts` (`signBlob`), live `l1-replay-check.sh` / `l4-unattested-check.sh`, full `l6-restore-verifier.ts`, `pwa-client/` with mandatory `/members/{uid}` subscription + `memoryLocalCache()`, and Blaze-deployable Functions copy (`exchangePlatformToken` live). **Zero edits to `/app/applet/` or prior `E1`–`E4b` logs.** | `$0.00` (Local disk only) | **`NOT AUTHORIZED`** `[ ] APPROVED` |

### Gate B — Authorization to Create Disposable Spark Project
| Item ID | Responsible Owner | Exact Project ID | Exact Scope | Max Permitted Spend | Approval Status |
|---|---|---|---|---|---|
| **`AUTH-PROJ-SPARK`** | Building Owner A (`Account A`) | `mk-tenant-spark-poc` *(or exact suffixed ID: `__________`)* | Create Firebase/GCP project strictly on **Spark plan** with **NO Cloud Billing account attached**; enable `iam`, `iamcredentials`, `identitytoolkit`, `firestore`; create zero-role `mk-auth-signer` SA; deploy `firestore.spark.rules`. | **`$0.00` (Hard Spark Limit — Abort if billing requested)** | **`NOT AUTHORIZED`** `[ ] APPROVED` |

### Gate C — Authorization to Create Each Blaze Project (Project Creation Only — No Billing Attached Until Gate D)
| Item ID | Responsible Owner | Exact Project ID | Exact Scope | Max Permitted Spend | Approval Status |
|---|---|---|---|---|---|
| **`AUTH-PROJ-HUB`** | Platform Admin (`Account P`) | `mk-hub-poc` *(or `__________`)* | Create GCP/Firebase project for Platform Hub (`bff-server`, Hosting PWA origin, reCAPTCHA Enterprise). | `$0.00` prior to Gate D | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-PROJ-BLAZE`** | Building Owner B (`Account B`) | `mk-tenant-blaze-poc` *(or `__________`)* | Create Source Tenant project in chosen region (`europe-west3` or `me-central1`). | `$0.00` prior to Gate D | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-PROJ-RESTORE`** | Building Owner C (`Account C`) | `mk-tenant-restore-poc` *(or `__________`)* | Create clean Target Tenant project **ONLY when `L6` begins** under `Account C` (zero Source IAM). | `$0.00` prior to Gate D | **`NOT AUTHORIZED`** `[ ] APPROVED` |

### Gate D — Authorization to Attach Explicitly Identified Cloud Billing Account
*(Each owner confirms: (1) GCP alerts-only budgets do **not** stop spend; (2) native spend-cap budgets apply only to select serverless APIs, NOT Storage/Firestore/Artifact Registry/egress/reCAPTCHA, and suffer reporting latency; (3) the estimated `< $5` total is NOT a cap or guarantee; (4) `0.5 GiB` Artifact Registry & `10,000/mo` reCAPTCHA free tiers are shared across the entire Billing Account.)*

| Item ID | Responsible Owner | Exact Project ID | Explicitly Identified Billing Account (Redacted Display Name / Masked Last-4 ONLY — Never Raw ID) | Max Owner-Authorized Spend | Budget Alert Thresholds & Native Spend Cap Config | Approval Status |
|---|---|---|---|---|---|---|
| **`AUTH-BILL-HUB`** | Platform Admin (`Account P`) | `mk-hub-poc` | `[ Masked Billing Acct P: ________ ]` (Existing AR GiB: `___`) | `[ Enter Cap, e.g. $5.00 USD ]` | Alerts `50%/90%/100%` + native spend cap on Cloud Run (where available) | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-BILL-BLAZE`** | Building Owner B (`Account B`) | `mk-tenant-blaze-poc` | `[ Masked Billing Acct B: ________ ]` (Existing AR GiB: `___`) | `[ Enter Cap, e.g. $5.00 USD ]` | Alerts `50%/90%/100%` + native spend cap on Cloud Run functions (where available) | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-BILL-RESTORE`** | Building Owner C (`Account C`) | `mk-tenant-restore-poc` | `[ Masked Billing Acct C: ________ ]` (Existing AR GiB: `___`) | `[ Enter Cap, e.g. $3.00 USD ]` | Alerts `50%/90%/100%` + same-day teardown | **`NOT AUTHORIZED`** `[ ] APPROVED` |

### Gate E — Individual Authorization for Each Live Test (`L1`–`L6`)
| Item ID | Responsible Owner(s) | Exact Project ID(s) | Exact Scope & Mandatory Gate Condition | Max Permitted Spend (Incremental / Project Cap) | Approval Status |
|---|---|---|---|---|---|
| **`AUTH-TEST-L1`** | `P`, `Owner A`, `Owner B`, Operator | `mk-hub-poc`, `mk-tenant-spark-poc`, `mk-tenant-blaze-poc` | Cross-project `signBlob`, `UID === U1`, `/members/{uid}` subscription + `status=revoked` -> session/listener/RAM teardown -> new Firestore/Storage denial (`L1-REV-1..4`), `L1-REPLAY-1..2`. Pre-auth fallback branch if Spark rejects zero-role `signBlob`: `[ ] Allow roles/firebaseauth.admin test` / `[ ] Fallback 1/3 only`. | Spark `$0.00`; Hub/Blaze within Gate D caps | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-TEST-L2`** | `Owner A`, `Owner B`, Operator | `mk-tenant-spark-poc`, `mk-tenant-blaze-poc` | Spark Storage refusal (`402/403`) + `reference_only`; Blaze regional bucket (`europe-west3`/`me-central1` — abort if `US`), `storage.rules` live checks, 24–48h regional Billing SKU inspection. | Spark `$0.00`; Blaze within `Owner B` Gate D cap (byte-1 Storage) | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-TEST-L3`** | `Owner B`, Operator (`P` optional for Hub parity) | `mk-tenant-blaze-poc` | Blaze Functions v2 (`allow write: if false`, Hamilton, concurrency), live `exchangePlatformToken`, 3 redeployments + `gcf-artifacts` cleanup policy + AR/Build Billing SKU check. | Within `Owner B` Gate D cap | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-TEST-L4`** | `P`, `Owner B`, Operator | `mk-hub-poc`, `mk-tenant-blaze-poc` | Live Firebase Auth + App Check (`604800s` TTL) + reCAPTCHA Enterprise on real HTTPS origin (**zero debug tokens verified in Console**); token issuance/refresh/expiry, 500 attested ops, unattested `curl` block, measured assessment count & 10K/mo quota check. | Within `P` & `Owner B` Gate D caps | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-TEST-L5`** | `P`, `Owner B`, Operator | `mk-hub-poc`, `mk-tenant-blaze-poc` | Desktop Chrome + **mandatory physical iOS Safari** (tab + Home Screen PWA) `memoryLocalCache()`, Workbox `NetworkOnly`, crash/close/revocation checks. **(If physical iOS unavailable -> `L5` BLOCKED and `L6` PROHIBITED.)** | Within `P` & `Owner B` Gate D caps | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-TEST-L6`** | `Owner B`, `Owner C`, `P`, Operator | `mk-tenant-blaze-poc`, `mk-tenant-restore-poc`, `mk-hub-poc` | Clean-room export (`B`) -> fresh Blaze import (`C`), 9-point integrity verifier (100% doc/SHA-256, Storage, debits=credits, charges=`1200`, `nextSeq`, zero IAM/SA leakage, `U1` ok, `U_revoked` denied); Hub cutover strictly blocked until 100% pass. | Within `Owner B` & `Owner C` Gate D caps | **`NOT AUTHORIZED`** `[ ] APPROVED` |

### Gate F — Individual Authorization for Each Project's Teardown (Exact Project ID Scoping Only)
*(Strict safeguard: Teardown commands MUST reference exact PoC project IDs below only; zero wildcards; zero pre-existing user project edits; `/tmp/mk-poc-sandbox` evidence preserved until archival & explicit sign-off.)*

| Item ID | Responsible Owner | Exact Project ID to Clean & Delete | Exact Teardown Scope & Timing | Max Residual Spend Expected | Approval Status |
|---|---|---|---|---|---|
| **`AUTH-TEAR-SPARK`** | `Owner A` | `mk-tenant-spark-poc` *(or `__________`)* | Remove `roles/iam.serviceAccountTokenCreator`, delete `mk-auth-signer`, delete project after `L1`/`L2` evidence archived. | `$0.00` | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-TEAR-BLAZE`** | `Owner B` | `mk-tenant-blaze-poc` *(or `__________`)* | After `L2` 24–48h billing check + `L3`–`L6` archival: delete Functions v2, `gcf-artifacts`, Storage/backup buckets, `mk-auth-signer`, unlink billing, delete project + 72h audit. | Within Gate D cap until 72h `$0.00` verified | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-TEAR-RESTORE`** | `Owner C` | `mk-tenant-restore-poc` *(or `__________`)* | Immediately post-`L6` archival: delete Functions v2, `gcf-artifacts`, import buckets, `mk-auth-signer`, unlink billing, delete project + 72h audit. | Within Gate D cap until 72h `$0.00` verified | **`NOT AUTHORIZED`** `[ ] APPROVED` |
| **`AUTH-TEAR-HUB`** | `Platform Admin (P)` | `mk-hub-poc` *(or `__________`)* | Immediately post-`L6` archival: delete Cloud Run BFF, Hosting site, Hub AR repo, reCAPTCHA keys, unlink billing, delete project + 72h audit. | Within Gate D cap until 72h `$0.00` verified | **`NOT AUTHORIZED`** `[ ] APPROVED` |

---

## 3. Participant Decision Sign-Off

| Role | Account / Participant | Approved Gate IDs Explicitly Listed | Signature / Confirmation Date |
|---|---|---|---|
| **Platform Administrator (`P`)** | | | |
| **Building Owner A (`A` — Spark)** | | | |
| **Building Owner B (`B` — Blaze Source)** | | | |
| **Building Owner C (`C` — Blaze Restore)** | | | |
| **Test Operator / Developer** | | | |

---

## 4. Gate Status

- **Documentation & Decision Record Status:** **READY FOR OWNER APPROVAL**
- **Live Cloud `L1`–`L6`:** **NOT AUTHORIZED** (until specific Gate rows above are signed)
- **Phase 1 Application Build:** **BLOCKED**
