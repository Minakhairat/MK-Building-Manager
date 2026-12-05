# E-06 — MK Building Manager: Backup, Restore & Data Portability Specification

**Document ID:** `E-06`  
**Program Phase:** Phase E — Production Architecture & Security Design (**Architecture-Only / ZERO Cloud Execution**)  
**Date:** 2026-12-05  
**Extends & Reconciles:** `FIREBASE_OWNERSHIP_AND_ISOLATION.md` §5, `ADR-018` + Mandatory Technical Decisions #9, #10  

---

## 1. Sovereign Data Ownership & Portability Guarantee (`BD-11`, `BD-16`)

1. **Every Building Owns Its Backups:** Backups reside in a dedicated, **same-region** Cloud Storage bucket (`gs://{tenantProjectId}-mk-backups`) inside the **Building Owner's own Google Cloud project**—never inside Platform Hub (`Account P`).
2. **Zero Subscription Lockout:** Whether a building is on Free, Pro, Grace Period, or Canceled status, the Building Owner can always trigger full Firestore + Storage + CSV/Excel exports and clean-room restores.
3. **Zero Cross-Tenant Access (Decision #10):** Platform Hub NEVER holds IAM read access to customer Firestore or backup buckets. Every automated backup runs under the Tenant Project's own `mk-tenant-backup-sa` service account, and every human-readable export runs either client-side in the authorized owner's PWA (`src/utils/exporters.ts`) or via a Tenant-local Cloud Function.

---

## 2. Backup Schedule, Retention, Encryption & RPO/RTO Targets

| Tier / Mode | Mechanism | Frequency | Retention Policy | Encryption | Target RPO | Target RTO |
|---|---|---|---|---|---|---|
| **Sovereign Blaze Production (Primary)** | **1. Firestore PITR** (`[VERIFIED BY OFFICIAL DOCUMENTATION]`, `https://cloud.google.com/firestore/docs/pitr`, accessed `2026-12-05`) | Continuous (1-minute granularity) | **7 days** rolling | Google-managed AES-256 at rest (optional CMEK for enterprise) + TLS 1.3 in transit | **<= 1 minute** (accidental logical corruption) | **<= 2 hours** |
| **Sovereign Blaze Production (Scheduled Export)** | **2. Managed Firestore Export** (`gcloud firestore export` via Cloud Scheduler + `mk-tenant-backup-sa` to same-region `gs://{tenant}-mk-backups`) + Storage versioned sync + IaC rules/indexes snapshot (`https://firebase.google.com/docs/firestore/manage-data/export-import`, accessed `2026-12-05`) | **Daily** at 02:00 local time + **Monthly** pre-close archive | **30 daily** + **12 monthly** + **7 yearly** (Cloud Storage Object Lifecycle + Bucket Retention Lock to prevent ransomware deletion) | Google-managed AES-256 + optional client-side AES-256-GCM passphrase wrap for off-cloud owner download | **<= 24 hours** (full project loss) | **<= 4 hours** (clean-room project restore) |
| **Spark Sandbox Mode (Non-Financial)** | Client-orchestrated paginated export from PWA (`mk-building-export-v1.zip` or AES-256-GCM `.mkbak` via Web Crypto) | Owner on-demand | Owner local storage | Optional owner passphrase AES-256-GCM | Manual / Best-effort | Manual |

> **Billing Honesty Note `[VERIFIED BY OFFICIAL DOCUMENTATION]`:** Managed Firestore exports bill Firestore document read operations (`goog-firestoremanaged:exportimport`), regional Storage GB-months, and PITR change-history storage (`https://cloud.google.com/firestore/docs/backups`, accessed `2026-12-05`). Same-region backup buckets eliminate cross-region network egress fees.

---

## 3. Clean-Room Restore Procedure (Strict IAM Non-Leakage — `ADR-018`)

**Hard Security Rule:** A restore MUST NEVER blindly import IAM policy bindings, old service accounts (`mk-auth-signer`, `mk-tenant-fn-sa`), old OAuth tokens, Cloud Run URLs, App Check debug tokens, or compromised Firebase Auth sessions from the source project!

### 3.1 Step-by-Step Clean-Room Recovery into a Fresh Tenant Project (`Project B_new`)
```mermaid
flowchart TB
  S1["1. Owner Provisions Fresh Project\n(Zero Inherited IAM / Zero Old SAs)"]
  S2["2. Deploy Clean Pinned Artifacts\n(firestore.rules, storage.rules, indexes, Functions v2, App Check)"]
  S3["3. Import Firestore Collections & Storage Objects\n(Explicit Allowlist of Data Collections ONLY — NO IAM/Auth Export)"]
  S4["4. Security & Membership Audit\n(Verify /members, revoke compromised UIDs, reset /system/metadata projectId)"]
  S5["5. Mandatory 9-Point Integrity Verifier\n(Trial Balance, Sub-Ledgers, Receipts, Checksums, IAM Diff)"]
  G{"All 9 Checks\n100% PASS?"}
  S6["6. Owner Authorizes Hub Cutover\n(Update buildings/{id}.tenantProjectId + firebaseWebConfig)"]
  ABORT["ABORT CUTOVER\nKeep Old/Maintenance State & Investigate"]

  S1 --> S2 --> S3 --> S4 --> S5 --> G
  G -- YES --> S6
  G -- NO --> ABORT
```

1. **Provision Clean Project:** Building Owner creates fresh Firebase project under their own Google account, links billing, and creates fresh least-privilege `mk-tenant-fn-sa` and `mk-tenant-backup-sa`.
2. **Deploy Clean Code & Rules:** Owner runs pinned open-source bootstrap (`vX.Y.Z`) deploying `firestore.rules`, `storage.rules`, `firestore.indexes.json`, and Sovereign Cloud Functions v2.
3. **Import Data & Storage Artifacts:**
   - Import Firestore export (`gcloud firestore import gs://.../export`) strictly for tenant data collections.
   - Sync binary Storage objects (`payment-proofs/`, `expense-vouchers/`, `building-docs/`) with preserved custom metadata (`uploadedByUid`, `entityId`).
   - **Firebase Auth Limitation `[VERIFIED BY OFFICIAL DOCUMENTATION]`:** Firestore exports do **NOT** include Firebase Auth user records. Because MK enforces `TenantAuth.uid === PlatformAuth.uid (globalUid)` (`E-02`), active non-revoked members automatically receive fresh tenant sessions inside `Project B_new` via `exchangePlatformToken` on next login—with zero password-hash migration required!
4. **Incident Hygiene (If Recovering from Compromise):**
   - Audit `/members` before enabling traffic; set any compromised member `status = 'revoked'` and `/unitAccess/*_{uid}.isActive = false`.
   - Do **not** restore any old `mk-auth-signer` or legacy Hub IAM bindings.

---

## 4. Mandatory 9-Point Post-Restore Integrity Verification Gate

Cutover of Hub `buildings/{buildingId}.tenantProjectId` to the restored project is **strictly blocked** unless all 9 automated checks pass (`0` discrepancies):

| Check # | Verification Invariant | Exact Pass Condition |
|---|---|---|
| **1** | **Collection Document Counts** | Restored count per collection === source `manifest.json` count. |
| **2** | **Canonical Payload SHA-256** | Deterministic canonical JSON hash of `/ledgerEntries`, `/payments`, `/unitCharges`, `/expenses` matches source manifest. |
| **3** | **Storage Object Parity** | Every `proofStoragePath` / `voucherStoragePath` referenced in Firestore exists in Target Storage with matching MD5/CRC32C & byte size. |
| **4** | **Global Trial Balance** | $\sum \text{ledgerEntries.debitMinor} \equiv \sum \text{ledgerEntries.creditMinor}$ (exact integer match, `0` piaster variance). |
| **5** | **Receivables (`1200`) Parity** | $\sum \text{unitCharges.remainingMinor} \equiv \text{Account}(1200).\text{balanceMinor}$. |
| **6** | **Advance Credits (`2100`) Parity** | $\sum \text{unitCredits.availableCreditMinor} \equiv \text{Account}(2100).\text{balanceMinor}$. |
| **7** | **Receipt Counter Monotonicity** | For every fiscal year `YYYY`: `counters/receipts_{YYYY}.nextSeq > max(payments[YYYY].receiptSeq)` and zero duplicate receipt numbers. |
| **8** | **Zero IAM / Credential Leakage** | Target project IAM policy diff contains **zero** principals, service accounts, or OAuth clients from the Source project. |
| **9** | **Live Access Smoke Test** | Active member `U1` reads own statement (`ALLOW`); revoked member `U_revoked` receives `DENY` on Firestore & Storage. |

---

## 5. Data Export, Offboarding & Migration Formats

1. **Human-Readable Financial Export Package (Available Anytime, Free or Paid):**
   - UTF-8 BOM RFC-4180 CSVs (formula-injection neutralized) for Financial Summary, Unit Receivables, Unit Statement, Owner Consolidated Statement, Income/Expenses, and Budget vs Actual.
   - 4-Sheet Arabic RTL Excel SpreadsheetML `.xls` workbook (`RPT-003A` verified in Phase D).
   - Full NDJSON dump of all collections + `manifest.json` (with `/members` contact emails/phones/roles so an owner leaving MK Platform entirely can re-import users into any external accounting/HOA system).
2. **Rollback / Cutover Conditions:**
   - **Pre-Cutover Freeze:** Put Source building into `/system/metadata.maintenanceMode = true` (Cloud Functions reject new financial writes) before taking the final cutover export so zero transactions are lost during migration.
   - **Cutover Rollback:** If any post-cutover smoke check fails within the verification window, revert Hub `buildings/{id}.tenantProjectId` back to Source project and lift `maintenanceMode` (zero writes occurred on Target before smoke verification passed).

---

## 6. Unresolved Verification Questions (Mandatory Decisions #9 & #10)

- **What is known:** Firestore managed export/import and PITR are documented Blaze features; cross-project import requires granting the Target project's Firestore service agent read access strictly to the export GCS path during restore (and revoking immediately afterward).
- **What is unknown `[REQUIRES LIVE VALIDATION]`:** Exact cross-account GCS bucket IAM handoff latency/permissions between Owner B's backup bucket and Owner C's clean-room restore project, exact export/import billing SKU cost for a representative building snapshot, and verification that Storage custom metadata survives `gcloud storage rsync` intact.
- **How to verify:** Live PoC Test `L6` (`mk-tenant-blaze-poc` under Account B -> `mk-tenant-restore-poc` under Account C executing all 9 checks).
- **Blocks implementation?** Blocks **production launch** (disaster recovery must be proven end-to-end in `L6` before real customer money is tracked).
