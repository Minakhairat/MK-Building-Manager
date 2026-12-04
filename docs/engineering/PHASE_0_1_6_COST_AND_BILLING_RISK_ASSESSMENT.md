# MK Building Manager — Phase 0.1.6 Cost and Billing Risk Assessment (`L1`–`L6`)

**Document Status:** Phase 0.1.6 Financial & Billing Safety Plan (**Planning Only — Zero Cloud Spend Incurred**)  
**Final Gate Status:** **READY FOR OWNER REVIEW** (Requires Owner Spend Caps & Budget Alert Acknowledgments Before Execution)  

---

## 1. Purpose & Core Billing Safety Principles

1. **No Unbilled Surprise Assumption:** Never assume a PoC test is `$0.00` unless the project has **zero Cloud Billing account attached** (Spark plan only).
2. **GCP Budget Alerts Do NOT Cap Spend:** Budget alerts on `mk-hub-poc`, `mk-tenant-blaze-poc`, and `mk-tenant-restore-poc` send **notification emails/PubSub messages only** (with billing reporting latency); they do **not** automatically disable APIs or freeze charges.
3. **Billing-Account-Wide Free Tier Sharing:** Free tiers (especially Artifact Registry `0.5 GiB` and reCAPTCHA `10,000` assessments/mo) apply at the **Cloud Billing Account / Organization level**, not solely per PoC project. If an owner already uses those services on another project under the same Billing Account, the PoC starts paying from byte/unit 1.
4. **Project Deletion Does Not Erase Prior Charges:** Deleting a Firebase/GCP project enters a ~30-day pending deletion state and stops *new* compute/storage accrual once resources are purged, but all already-incurred usage, egress, or unbilled reporting-lag charges still settle on the billing cycle.

---

## 2. Operation-by-Operation Cost, Quota & Pricing Dependency Breakdown

*(Values marked `[VERIFIED IN PRIOR DOCS]` come directly from existing reconciled architecture specs (`PHASE_0_1_2_OWNER_ACTION_CHECKLIST.md`, `ENGINEERING_RISK_REGISTER.md`); exact SKU unit rates or dynamic regional prices not pinned in repo docs are explicitly marked **`[UNKNOWN — VERIFY IN GCP PRICING SHEET BEFORE ENABLEMENT]`** rather than guessed.)*

| Project & Owner | Operation / Service (`L*`) | Generates Charges? | Pricing / Free-Tier & Quota Dependencies | Conservative PoC Cost Estimate | Risk Level & Mitigation |
|---|---|---|---|---|---|
| **`mk-tenant-spark-poc`** (Owner A — **Spark Only**) | Firebase Auth, Firestore (`L1`), Storage refusal probe (`L2-Spark`), `mk-auth-signer` SA, `signBlob` IAM test (`L1`). | **NO (`$0.00` hard-capped)** | Strictly Spark free limits; **no Cloud Billing account attached**. Storage creation returns `402/403`. | **`$0.00`** (guaranteed while billing remains unlinked). | **Low** — Verify zero billing link before and after `L1`/`L2`. |
| **`mk-hub-poc`** (Platform Admin `P` — Blaze) | Cloud Run BFF (`L1`), Firebase Hosting (`L4`/`L5`), Cloud Build, Artifact Registry (`L1`/`L4`), reCAPTCHA Enterprise (`L4`). | **POTENTIALLY YES** (beyond free tiers / account-wide limits) | - Cloud Run: `2M` req/mo free `[VERIFIED IN PRIOR DOCS]`; CPU/memory free-tier & min-instance rules `[VERIFY IN CLOUD RUN PRICING]`.<br>- Cloud Build: `2,500` build-min/mo free `[VERIFIED IN PRIOR DOCS]`.<br>- **Artifact Registry:** Only **`0.5 GiB` free across entire Billing Account**, **`~$0.10/GB-mo`** above `[VERIFIED IN PRIOR DOCS]`.<br>- reCAPTCHA Enterprise: **`10,000` assessments/mo free** `[VERIFIED IN PRIOR DOCS]`; overage rate `[UNKNOWN — VERIFY IN RECAPTCHA PRICING]`.<br>- Hosting: Spark/Blaze free GB quotas `[VERIFY CURRENT HOSTING FREE QUOTA]`. | **`$0.00 – $1.00`** if `min-instances=0`, <1,000 req, <=5 reCAPTCHA checks, and Hub Artifact Registry cleaned within 72h *(higher if `P`'s billing account already exceeds `0.5 GiB` AR)*. | **Medium** — Enforce `min-instances=0`, `max-instances=2`, zero debug tokens, delete BFF image & repo in Stage 5. |
| **`mk-tenant-blaze-poc`** (Owner B — Blaze, `europe-west3` / `me-central1`) | **Regional Cloud Storage (`L2`)**: bucket creation, 5 WebP (<300 KB) + 1 PDF, downloads (`L2`/`L5`/`L6`), GCS export staging (`L6`). | **YES (from Byte 1)** | **5 GB Always Free EXCLUDES `europe-west3` and `me-central1`** `[VERIFIED IN PRIOR DOCS]`. Storage **`~$0.02–$0.03/GB-mo`** `[VERIFIED IN PRIOR DOCS]`; Class A/B ops & cross-region/internet egress `[UNKNOWN — VERIFY REGIONAL GCS SKU TABLE]`. | **`< $0.25`** for ~10–20 MB held 2–5 days *(assuming no public hotlinking or multi-GB re-uploads)*. | **High visibility trap** — Confirm bucket region is `europe-west3`/`me-central1` (never `US`), keep test files <5 MiB, enforce App Check, delete bucket immediately after `L6`. |
| **`mk-tenant-blaze-poc`** (Owner B — Blaze) | **Cloud Functions v2 (`L3`)**: deploy + 3 redeployments, Cloud Build, **Artifact Registry (`gcf-artifacts`)**, Firestore reads/writes (`L1`–`L6`). | **YES (AR/Build/Functions risk)** | - **Artifact Registry (`gcf-artifacts`):** **`0.5 GiB` free across Owner B's ENTIRE Billing Account**, **`~$0.10/GB-mo`** above `[VERIFIED IN PRIOR DOCS]`. 4 deploys without cleanup can easily accumulate `>0.5 GiB` total image layers.<br>- Cloud Build: `2,500` min/mo free `[VERIFIED IN PRIOR DOCS]`.<br>- Functions v2 compute/invocations & Eventarc `[UNKNOWN — VERIFY GEN2 FREE TIER IN SELECTED REGION]`.<br>- Firestore free daily ops + `gcloud firestore export` read cost `[VERIFY FIRESTORE REGIONAL PRICING]`. | **`$0.00 – $2.00`** if `gcf-artifacts` cleanup policy runs in `L3` and project deleted within 72h *(uncleaned images across months or pre-existing AR usage raise cost)*. | **High** — Apply `keep-most-recent-versions: 2` / untagged delete policy on `gcf-artifacts` during `L3`; limit redeployments strictly to `3` planned tests. |
| **`mk-tenant-blaze-poc`** (Owner B — Blaze) | **reCAPTCHA Enterprise & App Check (`L4`)**: 500 reads/writes across 2 browser sessions (TTL `604800s`). | **Potentially if quota exceeded** | **`10,000` assessments/mo free** `[VERIFIED IN PRIOR DOCS]`. Expected PoC count: **`<= 5` assessments**. Overage SKU `[UNKNOWN — VERIFY]`. | **`$0.00`** if TTL caching works (`<= 5` checks) and billing account is under `10,000/mo`. | **Medium** — **Abort test immediately** if metrics show assessments climbing with each Firestore call. |
| **`mk-tenant-restore-poc`** (Owner C — Blaze, `L6` only) | GCS import staging bucket + `gcloud firestore import` + fresh Functions v2 deploy + `gcf-artifacts` + `U1`/`U_revoked` checks (`L6`). | **YES (from Byte 1)** | Same regional Storage (`~$0.02–$0.03/GB-mo` byte-1, no Always Free) + Artifact Registry `0.5 GiB` billing-account free tier + Functions v2 / Cloud Build `[VERIFY IN CONSOLE]`. | **`$0.00 – $1.00`** if provisioned strictly for `L6` and deleted same day after verifier passes. | **Medium** — Create `mk-tenant-restore-poc` ONLY when `L6` begins; delete immediately after `L6` evidence capture. |

### Total Estimated Cost Envelope & Explicit Unknowns
- **Owner A (`mk-tenant-spark-poc`):** **$0.00** (enforced by Spark no-billing state).
- **Combined Blaze Accounts (`P` + `B` + `C`) Conservative Estimate:** Typically **`< $5.00 USD` total** across all 3 Blaze projects combined when held strictly for the 2–5 day PoC window, with <20 MB storage, `min-instances=0`, `gcf-artifacts` cleanup, and prompt Stage 5 deletion.
- **Explicit Unknowns (Must Not Be Assumed Free):** Exact regional Class A/B GCS operation fees, cross-region egress if test operator downloads from outside region, Cloud Functions v2 minimum-memory/idle billing nuances in `me-central1` vs `europe-west3`, reCAPTCHA overage rates above `10,000/mo`, and whether `P`/`B`/`C` already consume free-tier quotas on non-PoC projects under the same billing accounts.

---

## 3. Budget Alerts, Maximum Spend Limits & Monitoring Governance

### 3.1 Proposed Maximum Permitted Spend & Alert Thresholds
*(Exact currency/caps must be entered and signed by each account owner in `PHASE_0_1_6_OWNER_APPROVAL_FORM.md` before provisioning.)*

| Account | Suggested Max Permitted Spend (PoC Total) | Budget Alert Thresholds (Email Notifications) | Hard Stop Rule |
|---|---|---|---|
| **Platform Admin (`P`) — `mk-hub-poc`** | Owner-defined cap (recommended ceiling: **`$5 USD`**) | `50%`, `90%`, `100%` of cap on `mk-hub-poc` budget | Immediately tear down Cloud Run / Hosting / AR if spend exceeds 90% of cap. |
| **Building Owner A (`A`) — `mk-tenant-spark-poc`** | **`$0.00` (No Billing Linked)** | N/A (must never attach billing) | **Abort immediately** if Console ever prompts to attach a billing card for `L1` or `L2`. |
| **Building Owner B (`B`) — `mk-tenant-blaze-poc`** | Owner-defined cap (recommended ceiling: **`$5 USD`**) | `50%`, `90%`, `100%` of cap on `mk-tenant-blaze-poc` | Stop Functions redeployments / delete buckets & functions immediately if alert triggers. |
| **Building Owner C (`C`) — `mk-tenant-restore-poc`** | Owner-defined cap (recommended ceiling: **`$3 USD`**) | `50%`, `90%`, `100%` of cap on `mk-tenant-restore-poc` | Provision only at `L6` start; run teardown same day regardless of alert state. |

### 3.2 Who Monitors Billing & Exact Checkpoints

| Checkpoint | Responsible Owner(s) | Exact Verification Action |
|---|---|---|
| **T0 (Pre-Flight Setup)** | `P`, `B`, `C` (and `A` checks zero billing) | Verify billing budgets configured; check existing Billing Account Artifact Registry usage (`>= 0.5 GiB` check!). |
| **T1 (End of `L2` / `L3` Day 1)** | `P`, `B` | Check `gcloud artifacts docker images list` sizes and reCAPTCHA assessment counter (`<= 5`). |
| **T2 (24–48h post-`L2`)** | `B` | Inspect Billing Cost Table filtered strictly to `mk-tenant-blaze-poc` for regional Storage & Build/AR SKUs (`L2`/`L3` evidence). |
| **T3 (Immediately Post-`L6`)** | `P`, `A`, `B`, `C` | Execute Stage 5 Teardown across all 4 projects; verify zero remaining buckets, Functions, Cloud Run services, or AR repos. |
| **T4 (72h Post-Teardown)** | `P`, `B`, `C` | Re-inspect GCP Billing Cost Table to verify daily spend on all 3 Blaze PoC projects returned to **`$0.00`**. |

---

## 4. Safe Cleanup & Non-Destruction Protocol

### 4.1 Guardrails Protecting User-Owned Production/Personal Resources
1. **Strict Project-ID Scoping:** Every teardown command MUST target ONLY the exact newly created PoC project IDs (`mk-hub-poc`, `mk-tenant-spark-poc`, `mk-tenant-blaze-poc`, `mk-tenant-restore-poc` or their unique suffixed names recorded in the Approval Form). **NEVER** run wildcard bucket/project deletions or unlink a billing account without `--project` / explicit `PROJECT_ID` confirmation.
2. **Pre-Existing Billing-Account Resources Untouched:** Owners `P`, `B`, and `C` must NOT alter Artifact Registry repositories, buckets, or IAM policies belonging to any pre-existing personal or business projects on their billing accounts. Delete **only** the `gcf-artifacts` / Cloud Run repositories *inside* the PoC projects.
3. **Separate Operator Responsibilities:** `P` cleans ONLY `mk-hub-poc`; `A` cleans ONLY `mk-tenant-spark-poc`; `B` cleans ONLY `mk-tenant-blaze-poc`; `C` cleans ONLY `mk-tenant-restore-poc`. Developer cleans ONLY `/tmp/mk-poc-sandbox/` after archiving logs.

### 4.2 Ordered Non-Destructive Cleanup Sequence (Stage 5)
1. **Before `gcloud projects delete`:** Explicitly delete Cloud Functions (`--gen2`), Cloud Run services, Artifact Registry repositories (`gcf-artifacts`, Hub container repo), Storage buckets (`gcloud storage rm -r gs://<poc-bucket>` + bucket delete), and `mk-auth-signer` service accounts + `roles/iam.serviceAccountTokenCreator` bindings. *(Deleting these explicitly ensures zero lingering storage or orphaned images during GCP's ~30-day project soft-delete period.)*
2. **Unlink Billing:** Run `gcloud billing projects unlink <exact-poc-project-id>` on each Blaze PoC project (`P`, `B`, `C`).
3. **Delete PoC Projects:** Run `gcloud projects delete <exact-poc-project-id>` for all 4 PoC projects.
4. **72-Hour Trailing Audit:** Confirm `$0.00` daily spend on all 3 Blaze billing views before closing the PoC dossier.
