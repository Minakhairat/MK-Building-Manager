# MK Building Manager — Phase 0.1.7 Revised Cost and Billing Controls

**Document Status:** Phase 0.1.7 Financial Safety Specification (**Zero Cloud Spend Incurred — Live PoC NOT Authorized**)  
**Supersedes Cost-Control Ambiguities In:** `PHASE_0_1_6_COST_AND_BILLING_RISK_ASSESSMENT.md` (which remains preserved for audit history)  

---

## 1. Critical Billing Mechanism Distinctions (Official Google Cloud Behavior)

### 1.1 Alerts-Only Cloud Billing Budgets
- **Behavior:** Send email notifications or Cloud Pub/Sub messages when accrued or forecasted spend crosses configured thresholds (e.g., `50%`, `90%`, `100%`).
- **Hard Enforcement:** **NONE.** Alerts-only budgets **never** pause APIs, unlink billing, stop container invocations, or block storage writes.

### 1.2 Spend Cap Budgets (Availability, Supported Scope & Limitations)
- **Availability & Scope:** Google Cloud offers native **spend cap budgets** only for **select eligible serverless/AI services** (e.g., Cloud Run, Cloud Run functions, Gemini API, and select Firebase services) within a single project.
- **What Spend Cap Budgets Do NOT Cover:** They do **NOT** globally cap **Cloud Storage, Cloud Firestore, Artifact Registry, Cloud Build, network egress, or reCAPTCHA Enterprise** in PoC projects `mk-hub-poc`, `mk-tenant-blaze-poc`, and `mk-tenant-restore-poc`.
- **Technical Limitations:**
  1. **Not Instantaneous:** Usage telemetry & reporting latency (several minutes or more) means charges incurred between hitting 100% and enforcement pausing the service are **still billed**.
  2. **Monthly Reset:** Spend caps automatically reset at the start of every calendar month; leaving a project alive across month boundaries restarts billable capacity.

### 1.3 Billing Reporting Latency & Pre-Enforcement Accrual
- GCP Cloud Billing SKU metrics and budget alerts lag behind real-time resource consumption (ranging from minutes on spend-cap telemetry up to **24–48 hours** for full regional Storage/SKU reconciliation in Billing Cost Tables).
- **Mandatory Consequence:** Neither alerts-only budgets, nor native spend-cap budgets, nor the Phase 0.1.6 `< $5` rough estimate are **guaranteed** or act as a **hard spend cap**. Only `mk-tenant-spark-poc` (no Cloud Billing account linked) has a true `$0.00` hard boundary.

### 1.4 Account-Wide Free-Tier Consumption & Service Cost Triggers
- **Account-Wide Free Tiers:** Artifact Registry (`0.5 GiB` storage/month) and reCAPTCHA Enterprise (`10,000` assessments/month) are evaluated across the **entire Cloud Billing Account / Organization**, NOT isolated per PoC project. Any pre-existing usage on non-PoC projects reduces or eliminates PoC free headroom immediately.
- **Regional Cloud Storage (`europe-west3` & `me-central1`):** Excluded from the `5 GB` Always Free tier. **Charged from byte 1** across three separate dimensions:
  1. **Storage at rest** (`~$0.02–$0.03/GB-mo` reported in prior docs; exact SKU `[UNKNOWN — VERIFY IN CONSOLE]`),
  2. **Class A & Class B API operations** (writes, metadata, reads, listings — `[UNKNOWN — VERIFY REGIONAL OPS SKU]`),
  3. **Network egress** (downloads to developer/mobile browsers outside the region — `[UNKNOWN — VERIFY EGRESS TIER]`).
- **Cloud Functions v2, Cloud Build & Artifact Registry:** Functions v2 deploys container images through Cloud Build (`2,500` build-min/mo free reported in prior docs) into regional `gcf-artifacts` (`0.5 GiB` billing-account free tier, `~$0.10/GB-mo` above reported in prior docs), plus underlying Cloud Run/Eventarc compute/invocation meters (`[UNKNOWN — VERIFY GEN2 REGIONAL SKU]`).

---

## 2. Revised Cost-Risk Control Matrix (All Projects & Services)

| Service & Project | Billing Owner | Cost Trigger | Free-Tier Dependency | Unknown Pricing Items (Verify Before Enablement) | Max Owner-Authorized Spend | Monitoring Checkpoint | Stop Condition | Teardown Action |
|---|---|---|---|---|---|---|---|---|
| **Auth + Firestore** (`mk-tenant-spark-poc`) | Owner A (**No Billing Account**) | None (Spark free quota limits only) | Spark plan daily limits; zero billing attached | Over-limit behavior = quota block (`$0.00`) | **`$0.00` (Hard Spark Limit)** | `T0` pre-flight + post-`L1`/`L2` billing-link check | **Immediate Abort** if Console requests billing card | Remove IAM binding, delete `mk-auth-signer`, delete `mk-tenant-spark-poc` |
| **Cloud Run BFF + Hosting** (`mk-hub-poc`) | Platform Admin `P` | HTTP requests, CPU/memory active time, Hosting bandwidth/storage | Cloud Run `2M` req/mo; Hosting free quota (account/project) | Exact Cloud Run CPU/GB-sec overage & Hosting GB overage `[UNKNOWN]` | Owner `P` Gate D Cap (`AUTH-BILL-HUB`) | `T0`, `T1` (end of `L1`/`L4`), `T3`, `T4` (72h) | `>= 90%` budget alert or unexpected traffic spike -> disable Cloud Run / Hosting | Delete Cloud Run service, Hosting site, unlink billing, delete `mk-hub-poc` |
| **Artifact Registry** (`mk-hub-poc` & `gcf-artifacts` on `mk-tenant-blaze-poc`, `mk-tenant-restore-poc`) | `P`, `B`, `C` (separate billing accounts) | Stored Docker/Functions v2 image layers & egress | **`0.5 GiB` shared across ENTIRE Billing Account** (shared with non-PoC projects!) | Exact AR image size (`L3` measures) & cross-region AR pull egress `[UNKNOWN]` | Within `P`, `B`, `C` Gate D Caps | `T0` baseline AR check + `T1` (`gcloud artifacts docker images list`) | `> 0.5 GiB` account-wide usage or unpruned layers -> halt redeploys & purge | Apply cleanup policy during `L3`; delete PoC AR repos **only** before project deletion |
| **Cloud Build** (`mk-hub-poc`, `mk-tenant-blaze-poc`, `mk-tenant-restore-poc`) | `P`, `B`, `C` | Container & Functions v2 build minutes | `2,500` build-min/mo free (billing account) | Machine-type / regional build-min overage `[UNKNOWN]` | Within `P`, `B`, `C` Gate D Caps | `T1`, `T2` (24–48h SKU table) | Alert threshold or failed build loop -> halt deploys | Stop builds; delete projects in Stage 5 |
| **Regional Cloud Storage** (`mk-tenant-blaze-poc` & `mk-tenant-restore-poc`) | `Owner B` (`L2`–`L6`), `Owner C` (`L6`) | **Byte 1** storage, Class A/B ops, internet egress, `L6` backup/import buckets | **ZERO Always Free** in `europe-west3` & `me-central1` | Exact regional GB-mo, Class A/B ops per 10K, and egress/GB `[UNKNOWN]` | Within `Owner B` & `Owner C` Gate D Caps | `T0` location check + `T2` (24–48h Billing SKU) + `T3` | Bucket defaults to `US` (delete/recreate), or alert triggers -> wipe bucket immediately | `gcloud storage rm -r gs://<exact-poc-bucket>` + `gcloud storage buckets delete` |
| **Cloud Functions v2 + Firestore** (`mk-tenant-blaze-poc` & `mk-tenant-restore-poc`) | `Owner B`, `Owner C` | Invocations, vCPU/RAM, Eventarc, Firestore reads/writes/deletes, `export`/`import` ops | Firestore daily free ops + Functions v2 free tier (regional differences apply) | Regional Gen2 vCPU/GB-sec & Firestore `export`/`import` doc-op fees `[UNKNOWN]` | Within `Owner B` & `Owner C` Gate D Caps | `T1`, `T2`, `T3`, `T4` (72h) | Runaway retries/infinite triggers or `>= 90%` alert -> delete functions | `gcloud functions delete ... --gen2`, unlink billing, delete PoC projects |
| **reCAPTCHA Enterprise & App Check** (`mk-hub-poc`, `mk-tenant-blaze-poc`) | `P`, `Owner B` | `assessment.create()` calls per token mint / ~50% TTL refresh | **`10,000` assessments/mo free across account/org** | Per-1,000 assessment rate above 10K/mo `[UNKNOWN]` | Within `P` & `Owner B` Gate D Caps | `T0`, `T1` (`L4` metrics check) | Assessments `> 20` across 2 test sessions (TTL failure) -> **abort `L4`** | Delete reCAPTCHA site keys & PoC apps; unlink & delete projects |

---

## 3. Reconciled 24–48h Billing Observation & Stage 5 Teardown Schedule

1. **Sequential Cost-Minimizing Schedule (Eliminating Conflicting Teardown Guidance):**
   - `Owner A` provisions `mk-tenant-spark-poc` (`AUTH-PROJ-SPARK`) -> runs `L1` & `L2-Spark` -> cleans up `mk-auth-signer` & deletes `mk-tenant-spark-poc` (`AUTH-TEAR-SPARK`) immediately after `L1`/`L2-Spark` evidence archival (`$0.00`).
   - `Platform Admin P` + `Owner B` run `L1` & `L2-Blaze` on `mk-hub-poc` & `mk-tenant-blaze-poc` (Day 1).
   - While the **24–48h GCP Billing Cost Table propagation window** runs for `L2`, `L3`–`L5` execute cleanly (provided `L1` & `L2` passed and physical iOS Safari is available for `L5`).
   - At `>= 24–48h`, `Owner B` captures `L2`/`L3` Billing Cost Table SKU screenshots (`T2`).
   - **Only if `L1`–`L5` (including physical iOS Safari `L5`) PASS**, `Owner C` provisions `mk-tenant-restore-poc` (`AUTH-PROJ-RESTORE` + `AUTH-BILL-RESTORE`) strictly for same-day `L6`.
   - **Immediately post-`L6` archival (same day):** Execute `AUTH-TEAR-RESTORE`, `AUTH-TEAR-BLAZE`, and `AUTH-TEAR-HUB`, followed by **T4 (72-hour post-deletion audit)** confirming `$0.00` daily spend across all 3 Blaze billing views.
2. **Non-Destruction Safeguards:**
   - **Exact Project IDs Only:** Never run wildcard deletions (`gs://*` or unlabeled project loops).
   - **Zero Impact on Pre-Existing User Projects:** Never delete billing-account-level objects outside the named PoC project IDs (`mk-hub-poc`, `mk-tenant-spark-poc`, `mk-tenant-blaze-poc`, `mk-tenant-restore-poc`).
   - **Preserve Sandbox Evidence:** Do **not** delete `/tmp/mk-poc-sandbox/` or Phase 0.1.4/0.1.5 logs until evidence archival is verified and explicit owner cleanup approval is given.
