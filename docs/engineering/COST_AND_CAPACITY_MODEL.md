# E-08 — MK Building Manager: Cost & Capacity Model

**Document ID:** `E-08`  
**Program Phase:** Phase E — Production Architecture & Security Design (**Architecture-Only / ZERO Cloud Execution**)  
**Date:** 2026-12-05  
**Extends & Reconciles:** `PHASE_0_1_7_REVISED_COST_AND_BILLING_CONTROLS.md` + Mandatory Technical Decision #12  

> **CRITICAL BILLING HONESTY NOTICE `[VERIFIED BY OFFICIAL DOCUMENTATION]`:**  
> 1. **Google Cloud Billing Budget Alerts are NOT hard spending caps.** Alerts send emails or Pub/Sub notices only and NEVER stop Firestore reads/writes, Cloud Storage, Artifact Registry, or network egress (`https://cloud.google.com/billing/docs/how-to/budgets`, accessed `2026-12-05`).  
> 2. **Native Spend Cap Budgets** apply only to select services (e.g., Cloud Run, Cloud Run functions), do **NOT** cover Cloud Firestore, Cloud Storage, Artifact Registry, or reCAPTCHA Enterprise, reset monthly, and experience reporting latency so slight overages can still be billed (`https://cloud.google.com/billing/docs/how-to/spend-cap-budgets`, accessed `2026-12-05`).  
> 3. **All estimates below are planning ranges based on published list pricing as of `2026-12-05` and explicit usage assumptions.** Exact regional SKUs (`europe-west3` vs `me-central1`) MUST be empirically verified against 24–48h GCP Billing Cost Tables during Live PoC `L2`/`L3` (`[REQUIRES LIVE VALIDATION]`).

---

## 1. Reference Building Capacity Profiles (Explicit Assumptions)

| Profile | Units | Active Residents (MAU) | Monthly Billing Runs | Monthly Payments + Proofs | Monthly Expenses | Monthly Active Views (Reads) | Monthly Writes | New Storage / Month |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Small Building** | 20 | 35 | 1 | 20 (1 MiB avg proof) | 10 | ~25,000 | ~1,500 | ~30 MiB |
| **Medium Building (Baseline)** | 60 | 110 | 2 | 65 (1.2 MiB avg) | 25 | ~120,000 | ~6,000 | ~100 MiB |
| **Large Compound** | 300 | 550 | 3 | 320 (1.5 MiB avg) | 80 | ~900,000 | ~35,000 | ~550 MiB |

*Assumptions:* Each member opens the PWA ~8–12 times/month; queries strictly paginated (`limit(50)`); no unbounded `onSnapshot` listeners on historical collections; 12-month accumulated storage (`0.4 GB` / `1.2 GB` / `6.6 GB`); daily managed Firestore exports retained 30 days.

---

## 2. Per-Service Published Pricing & Free-Tier Boundaries (`[VERIFIED BY OFFICIAL DOCUMENTATION]`)

| Service | Published Free Allowance | Post-Free Indicative Rate (US/EU Regional Range) | Critical Gotchas & Unknowns |
|---|---|---|---|
| **Firebase Authentication** | **50,000 MAU/month** (Email/Password, Google Sign-In) (`https://firebase.google.com/pricing`) | Free below 50K MAU (Phone SMS OTP excluded — billed per SMS) | Zero cost for buildings up to 50K users if SMS OTP is disabled. |
| **Cloud Firestore** | **1 GiB** storage, **50K reads/day** (~1.5M/mo), **20K writes/day** (~600K/mo), **20K deletes/day**, **10 GiB/mo** egress (`https://firebase.google.com/pricing`) | ~$0.03–$0.06 / 100K reads; ~$0.09–$0.18 / 100K writes; ~$0.15–$0.22 / GiB-mo (regional multiplier varies in `europe-west3` / `me-central1`) | **Daily** free quota resets at midnight Pacific Time; bursty export/import reads (`goog-firestoremanaged:exportimport`) count as billable reads! PITR adds storage fees `[OPEN — VERIFY REGIONAL SKU]`. |
| **Cloud Functions v2 (Blaze)** | **2M invocations/mo**, **400K GB-sec**, **200K GHz-sec**, **5 GB** egress (`https://cloud.google.com/functions/pricing`) | ~$0.40 / 1M invocations beyond free tier + compute | **Requires Blaze.** Underlying Cloud Build (`2,500` min/mo account-wide free) + Artifact Registry `gcf-artifacts` (**0.5 GiB account-wide free**, ~$0.10/GB-mo overage — `https://cloud.google.com/artifact-registry/pricing`). |
| **Cloud Storage for Firebase (Blaze)** | **ZERO Always Free** in `europe-west3` & `me-central1` (5 GB Always Free is `us-central1`/`us-east1`/`us-west1` ONLY!) (`https://firebase.google.com/pricing`, `https://cloud.google.com/storage/pricing`) | **Charged from Byte 1** in EU/ME regions: ~$0.020–$0.030/GB-mo storage + Class A/B ops (~$0.05 / 10K A, ~$0.004 / 10K B) + internet egress (~$0.12/GB after 1 GB or regional tier) | **Must be disclosed transparently** to owners choosing `europe-west3` or `me-central1`. Exact regional SKU verified in `L2`. |
| **App Check (reCAPTCHA Enterprise)** | **10,000 assessments/month** across billing account/org (`https://cloud.google.com/security/products/recaptcha#pricing`) | ~$8/mo tier up to 100K assessments (verify current Console tier) | With **7-day TTL** (refreshes every ~3.5 days = ~9 refreshes/mo per active device), 550 users ≈ **5,000 assessments/mo** (inside 10K free tier) **ONLY IF** Replay Protection is OFF and iOS Safari does not clear token cache (`L4` validates!). |
| **Cloud Logging & Monitoring** | **50 GiB/mo** Cloud Logging ingestion free per project (`https://cloud.google.com/stackdriver/pricing`) | ~$0.50/GiB beyond 50 GiB | Keep function logs structured & concise (no full payload dumps) to stay < 0.2 GiB/mo. |
| **Backups (Firestore PITR + Daily Export)** | None beyond standard daily Firestore free reads (if export < 50K docs/day) | PITR storage (~Firestore storage rate for 7d history) + regional GCS backup bucket storage (~$0.023/GB-mo) | Small/Medium buildings (< 15K docs total) fit daily export reads inside the 50K/day free read allowance! Large compounds (> 50K docs) incur export read fees. |

---

## 3. Estimated Monthly Cloud Cost per Building (Owner's Own Blaze Project)

*Ranges reflect low-usage baseline (`europe-west3` / `me-central1` with 12 months accumulated data) vs high-activity upper bound (including PITR, daily exports, occasional redeploys, and non-US regional Storage):*

| Cost Component (Owner's Billing Account) | Small Building (20 units) | Medium Building (60 units) | Large Compound (300 units) |
|---|---:|---:|---:|
| Firebase Auth (Email/Google, no SMS) | `$0.00` | `$0.00` | `$0.00` |
| Cloud Firestore (Reads/Writes/Storage) | `$0.00` (within free tier) | `$0.00 – $0.20` | `$0.25 – $1.50` |
| Cloud Functions v2 (Ledger + Auth Exchange) | `$0.00` (within 2M free) | `$0.00` (within 2M free) | `$0.00 – $0.50` |
| Artifact Registry (`gcf-artifacts`, w/ cleanup `keep 2`) | `$0.00 – $0.10` | `$0.00 – $0.15` | `$0.05 – $0.25` |
| Regional Cloud Storage (Proofs + Vouchers + Egress) | `$0.05 – $0.30` | `$0.15 – $0.80` | `$0.80 – $3.50` |
| Backups (PITR + Same-Region Export Bucket) | `$0.05 – $0.25` | `$0.15 – $0.60` | `$0.60 – $2.50` |
| App Check (reCAPTCHA Enterprise, 7d TTL) | `$0.00` (< 10K/mo) | `$0.00` (< 10K/mo) | `$0.00 – $8.00` *(if >10K)* |
| Cloud Logging / Monitoring | `$0.00` (< 50 GiB) | `$0.00` (< 50 GiB) | `$0.00` (< 50 GiB) |
| **Estimated Monthly Tenant Cloud Bill (Range)** | **`$0.10 – $0.65 / mo`** | **`$0.30 – $1.75 / mo`** | **`$1.70 – $16.25 / mo`** |

*Spark Sandbox Mode (`Account S`, no billing linked):* **`$0.00` hard ceiling** (non-financial setup only; no Cloud Functions, no Cloud Storage).

---

## 4. Platform Hub (`Account P`) Cost Model & Subscription Economics

### 4.1 Platform Hub Monthly Infrastructure Cost (Account P)
Because every building hosts its own data plane, Platform Hub only serves static PWA hosting, global login, lightweight building-link lookups, and subscription billing:
- **100 Buildings (~6,000 active residents):** Firebase Auth (`$0` < 50K MAU) + Hosting CDN (`$0–$5`) + Hub Firestore (`$0–$3`) + Hub Cloud Run BFF (`$0–$10`) ≈ **`$5 – $25 / month total`** (`~$0.05 – $0.25` per building!).
- **1,000 Buildings (~60,000 active residents):** Auth overage above 50K MAU + Hosting + Cloud Run + Hub Firestore ≈ **`$80 – $220 / month total`** (`~$0.08 – $0.22` per building!).

### 4.2 Free vs Paid Subscription Economics (Non-Hostage Model — `BD-16`)
| Plan Tier | Target Customer | MK SaaS Price (Illustrative Proposal) | Owner's Direct GCP Bill | Included Capabilities | Data Ownership & Export |
|---|---|---:|---:|---|---|
| **Free / Sandbox** | Small HOA (`<= 12` units) or Sandbox Evaluation | `$0 / mo` | `$0` (Spark non-financial) or `~$0.10–$0.50` (Blaze) | Core building setup, units, announcements, maintenance; full ledger if owner enables Blaze | **100% Owner-Owned & Unrestricted Export** |
| **Pro Building** | Standard Building (13–120 units) | `$15 – $29 / mo` *(business pricing TBD)* | `~$0.30 – $1.75 / mo` | Unlimited units, automated WhatsApp/Email reminders, batch PDF statement engine (Phase 2), priority onboarding/upgrade support, automated audit pack | **100% Owner-Owned & Unrestricted Export** |
| **Portfolio / Compound** | Property Management Co. (Multi-building / 300+ units) | `$79 – $199 / mo` *(business pricing TBD)* | `~$1.70 – $16.25 / mo` per project | Multi-building portfolio analytics, gateway webhook integrations, delegated fleet upgrade tooling, SLA | **100% Owner-Owned & Unrestricted Export** |

- **Gross Margin Advantage:** Sovereign per-building Firebase projects decouple MK Platform's Hub COGS (`<$0.25/building/month`) from heavy document storage and financial compute, allowing sustainable SaaS margins without ever holding customer data hostage.

---

## 5. Unresolved Verification Question (Mandatory Decision #12)

- **What is known:** Official Firebase/GCP pricing tiers, regional Cloud Storage exclusion from Always Free, Artifact Registry `0.5 GiB` account-wide free tier, and non-capping behavior of budget alerts.
- **What is unknown `[REQUIRES LIVE VALIDATION]`:**
  1. Exact measured `europe-west3` vs `me-central1` Storage + Functions v2 + PITR + Export SKU line items over a 24–48h GCP Billing Cost Table cycle (`L2`, `L3`).
  2. Exact Artifact Registry container size (MiB) of MK's Tenant Cloud Functions v2 bundle across 3 deployments (`L3`).
  3. Exact reCAPTCHA Enterprise assessment count under real iOS Safari PWA usage (`L4`).
- **Blocks implementation?** Does **not** block Phase F emulator implementation; **blocks publishing customer-facing pricing guarantees** until `L2`/`L3`/`L4` billing observations complete.
