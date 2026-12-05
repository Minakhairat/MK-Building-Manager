# MK Building Manager — Phase E Completion Report
## Production Architecture & Security Design (**Architecture-Only / ZERO Cloud Execution**)

**Program Phase:** Phase E — Production Architecture & Security Design  
**Completion Date:** 2026-12-05  
**Scope:** DESIGN & DOCUMENTATION ONLY — Zero application source/config changes, zero backend implementation, zero cloud/Firebase provisioning.  
**Exit-Gate Decision:** **`PASS (ARCHITECTURE & DESIGN ONLY — NOT PRODUCTION READY; AWAITING OWNER APPROVAL & LIVE POC VALIDATION)`**

> **NON-SELF-CERTIFICATION NOTICE:**  
> This report certifies **only** that the Phase E architectural specifications (`E-01` through `E-10`) are complete, internally consistent, evidence-classified, and traceable to all 20 confirmed business decisions. **A design document is NOT proof that an external cloud capability works and does NOT certify production readiness.** All live cloud behaviors marked `[REQUIRES LIVE VALIDATION]` remain **`UNVERIFIED`** until executed under explicit independent owner authorization (`Accounts P, A, B, C`).

---

## 1. Deliverables Created & SHA-256 Integrity Manifest

| Deliverable ID | File Path | Action | SHA-256 Checksum |
|---|---|---|---|
| **E-01** | `docs/engineering/PRODUCTION_SYSTEM_ARCHITECTURE.md` | Created | `f458bc58ba28d78d00fc30ca02646233f4ee7a1e26c45506193b86f63cd0c789` |
| **E-02** | `docs/engineering/IDENTITY_AND_TENANT_MEMBERSHIP_SPEC.md` | Created | `22d6d99e5e626c0492ed6c5f26d3d7f7228fa1d97ecff9be196845f080b97028` |
| **E-03** | `docs/engineering/FIREBASE_PROJECT_AND_DEPLOYMENT_MODEL.md` | Created | `a3ad73b7e2c45bea37853312736bb657b2ecf9bee5302903bf8ebf9961995f24` |
| **E-04** | `docs/engineering/FINANCIAL_BACKEND_AND_LEDGER_SPEC.md` | Created | `c00e1b43714772d242b4fdb3375834d57f69acaa1c5505cd6812869cdb029aad` |
| **E-05** | `docs/engineering/FIRESTORE_AND_STORAGE_SECURITY_SPEC.md` | Created | `9b90348bf8328d344a3c15b5b765ec7c3be5fdf1cac255e8a236c5c64e79f215` |
| **E-06** | `docs/engineering/BACKUP_RESTORE_AND_DATA_PORTABILITY_SPEC.md` | Created | `1b4d7806791ec45206deea3d7707985f36f3f6902bb15e237ffabd55ae25f9d6` |
| **E-07** | `docs/engineering/SECURITY_THREAT_MODEL.md` | Upgraded / Expanded from Phase 0.1 (`T-01`..`T-08` preserved -> `TM-01`..`TM-13`) | `fc2aefce730788c3d23f56dc562b1619b1ef324eefcf2e9d3295c3703333aedc` |
| **E-08** | `docs/engineering/COST_AND_CAPACITY_MODEL.md` | Created | `e5a3760da2efeea62bf44eddc050ec438242df6b64d144740d8a43b057e67134` |
| **E-09** | `docs/engineering/PRODUCTION_REQUIREMENTS_TRACEABILITY.md` | Created | `2886d8917930e25d7795b5c5e3bd6a0d45200abc600d90716aea91323afdd53b` |
| **E-10** | `docs/engineering/PHASE_E_ARCHITECTURE_RISK_REGISTER.md` | Created | `0d931b1978d8b1e802e7d99f347e3401062fcf0fee6e94e55f1f55028db1f418` |
| **Report** | `docs/engineering/PHASE_E_COMPLETION_REPORT.md` | Created | *(Self-file; verify externally via `sha256sum`)* |

**Complete List of Modified/Created Files in Phase E:** Exclusively the 11 Markdown files listed above under `docs/engineering/`.  
**Protected Source & Configuration Files Check:** `sha256sum -c /tmp/phase_e_protected_before.sha256` -> **`22 / 22 OK`** (`src/**`, `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `metadata.json` **100% UNMODIFIED**).

---

## 2. Summary of 12 Mandatory Technical Decisions & Unresolved Questions

| # | Mandatory Technical Decision | Architectural Choice | What Is Known (`VERIFIED`) | What Remains Unknown (`UNVERIFIED / OPEN`) | Verification Plan | Blocks Implementation? |
|---|---|---|---|---|---|---|
| **1** | Cross-project Firebase Auth & custom-token feasibility | **Sovereign Blaze (`Model A`)** preferred: Tenant-local Cloud Function `exchangePlatformToken` verifies Hub `PlatformIdToken` via Google JWKS & mints local Custom Token (`TenantAuth.uid === globalUid`). | Firebase Auth tokens are strictly project-scoped; custom tokens expire in 1h. | Whether cross-project `signBlob` (`Model B`) succeeds on a zero-billing Spark tenant project. | Live PoC `L1` (Model B) & `L3` (Model A) | Blocks **Spark Broker Mode**; does **NOT** block Sovereign Blaze. |
| **2** | `iam.serviceAccounts.signBlob` requirements & ownership boundaries | Eliminated across projects in Sovereign Blaze (same-project local SA signs); strictly resource-scoped `TokenCreator` on zero-role `mk-auth-signer` if Standard Mode is ever used. | `createCustomToken` uses `iam.serviceAccounts.signBlob` via `roles/iam.serviceAccountTokenCreator`. | Whether `identitytoolkit` accepts tokens signed by a zero-project-role SA on Spark without `firebaseauth.admin`. | Live PoC `L1` & `L3` | Blocks **Spark Broker Mode** only. |
| **3** | Tenant-local signer vs central broker | **Tenant-local signer (Sovereign Blaze)** chosen as production standard (`BD-20`) to eliminate Hub-compromise cross-tenant blast radius (`TM-10`, `TM-11`). | Eliminates all Hub IAM bindings on customer projects. | Cold-start latency & operational upgrade UX of tenant-local function across fleet. | Live PoC `L3` | Does not block Phase F; blocks mass rollout (`>25` buildings). |
| **4** | Firestore transaction limits & concurrency guarantees | Single atomic tx for `<= 100` units; deterministic chunked saga (`<= 80` units/chunk, deterministic IDs, `posting_in_progress -> posted`) for `> 100` units (`E-04` §4.1). | 500 writes/tx, 10 MiB, 60s idle limit; Admin SDK uses server-side locking/retry. | Exact chunked saga retry timing & contention under > 250-unit compounds. | Phase F Emulator 250-unit saga test + `L3` | Does not block small/medium buildings; blocks `>100`-unit compounds. |
| **5** | Atomic receipt numbering | Per-building, per-year `/counters/receipts_{YYYY}` incremented strictly inside approval transaction; never decremented or reused (`E-04` §5). | Single-doc guideline ~1 write/sec; sufficient for manual HOA approvals (< 0.01/sec). | Behavior under simultaneous 10-way burst approvals (future gateway webhooks). | Live PoC `L3` 10-way concurrent race test | Blocks **production launch** (`L3` required). |
| **6** | Financial idempotency under retries & simultaneous requests | Mandatory UUIDv4 `idempotencyKey` / `assessmentRunId` stored in `/idempotencyKeys/{key}` inside same atomic tx + submission state guard (`E-04` §4.2). | Firestore transactions serialize conflicting writes to the same submission/key doc. | Exact retry/abort rate under mobile network drop-and-retry bursts. | Phase F Emulator + `L3` concurrency suite | Blocks **production launch**. |
| **7** | Revocation propagation to active clients | 4-layer revocation: atomic `/members/{uid}.status='revoked'` + `/unitAccess.isActive=false` -> Firestore Rules + cross-service Storage Rules (`firestore.get`) + `verifyIdToken(t,true)` + PWA `/members` watcher (`E-02` §7.2). | `revokeRefreshTokens` alone leaves 1h ID tokens valid; cross-service Storage Rules exist. | Exact propagation latency on active `onSnapshot` listeners & Storage cross-service read cost on iOS Safari PWA. | Live PoC `L1-REV-1..4`, `L2`, `L5` | **Blocks production launch**. |
| **8** | App Check enforcement on real HTTPS origins | reCAPTCHA Enterprise on Hub + Tenant Firestore/Storage/Functions; **7-day TTL**, Replay Protection OFF on routine reads, zero debug tokens (`E-05` §4). | 10,000 free assessments/month/billing account; 50% TTL refresh. | Whether iOS Safari ITP/Home-Screen PWA clears App Check token cache prematurely causing >10K assessments/mo. | Live PoC `L4` & `L5` (real HTTPS + physical iOS Safari) | **Blocks production launch**. |
| **9** | Backup & restore across independent tenant projects | 7-day PITR + daily/monthly same-region managed exports with Bucket Retention Lock + **Clean-Room Restore** + **9-Point Integrity Gate** (`E-06`). | Managed export/import & PITR require Blaze; Auth records are not in Firestore export (solved via `TenantAuth.uid === globalUid`). | Cross-account GCS bucket IAM handoff (`Account B -> Account C`) & custom Storage metadata survival via `rsync`. | Live PoC `L6` | **Blocks production launch**. |
| **10** | Data export without privileged cross-tenant access | Owner-run PWA CSV/Excel exporters (`RPT-003A`) + Tenant-local `mk-tenant-backup-sa` scheduled exports; Hub has zero read IAM on tenant data (`E-06` §1). | Export completely independent of Free/Paid subscription status (`BD-16`). | Standalone binary Arabic PDF export (`RPT-003B`) remains deferred (`BLOCKED`). | `RPT-003A` (DEMO `3/3 PASS`); `L6` backup check | Non-blocking for CSV/Excel; `RPT-003B` disclosed gap. |
| **11** | Sovereign Blaze Mode operational complexity | Open-source signed bootstrap & upgrader (`mk-tenant-upgrade`) run in Owner's Cloud Shell + `/system/metadata` version contract + `N-1` PWA compatibility + Artifact Registry cleanup (`keep 2`) (`E-03` §5). | Eliminates Platform IAM on tenant; AR `0.5 GiB` account-wide free tier fills up without cleanup policies. | Real-world onboarding/upgrade friction for non-technical HOA presidents & exact AR image size. | Live PoC `L3` (3 redeploys) + pilot UX test | Blocks **large scale (`>25` buildings)**. |
| **12** | Cost & quota behavior under realistic usage | Explicit ranges (`$0.10–$0.65` small, `$0.30–$1.75` medium, `$1.70–$16.25` large); Hub COGS `<$0.25/building/mo` (`E-08`). | Budget alerts are NOT hard caps; EU/ME Storage has ZERO Always Free; native spend caps exclude Firestore/Storage/AR/reCAPTCHA. | Measured 24–48h `europe-west3`/`me-central1` Billing Cost Table SKUs for Storage, Functions v2, PITR, AR & Exports. | Live PoC `L2`, `L3`, `L4` | Blocks **publishing hard pricing guarantees** & production launch. |

---

## 3. Architecture Validation Results & Mandatory Implementation Invariants

### 3.1 Documentation-Level Consistency Check Results
| # | Architecture Validation Criterion | Result | Evidence Cross-Reference |
|---|---|---|---|
| 1 | Every confirmed business requirement (`BD-01`–`BD-20`) maps to a component | **PASS** | `E-09` (`REQ-01`–`REQ-17`) |
| 2 | Every sensitive operation has an explicit server-side authorization boundary | **PASS** | `E-02` §4, `E-04` §3–4, `E-05` §1–3 |
| 3 | Every financial posting operation has a server-side enforcement point (Blaze Cloud Functions v2) | **PASS** | `E-04` §1, `E-05` §2 |
| 4 | No client can directly modify posted financial records or audit logs (`allow write: if false`) | **PASS** | `E-05` §2 (`SEC-FS-03`, `SEC-FS-04`) |
| 5 | No tenant can access another tenant's data (project isolation + `/members` + `memoryLocalCache`) | **PASS** | `E-01` §4, `E-02` §2, `E-07` `TM-01` |
| 6 | No Hub dependency silently becomes a SPOF for tenant financial data custody or export | **PASS** | `E-01` §6.2, `E-06` §1 |
| 7 | Every owner-controlled action has an explicit independent owner approval path (`Accounts P/A/B/C`) | **PASS** | `E-03` §1.1 & §3.2 |
| 8 | Zero secrets stored in PWA source code or handled as raw SA JSON in browser | **PASS** | `E-01` §5.3, `E-03` §4, `E-07` `TM-10` |
| 9 | Backup and restore preserve financial integrity & forbid IAM/credential carryover | **PASS** | `E-06` §3–4 (9-Point Gate, `ADR-018`) |
| 10 | Subscription state cannot lock an owner out of their own Firebase project or exported data | **PASS** | `E-06` §1, `E-08` §4.2 (`BD-16`) |

### 3.2 Mandatory Architectural Invariants for Future Implementation Phases (Phase F+)
1. **`INV-01` (Sovereign Project Boundary):** One independent Firebase project per building; Hub stores zero tenant financial rows, resident PII ledgers, or documents.
2. **`INV-02` (Identity Parity):** `TenantAuth.uid === PlatformAuth.uid === globalUid`; no global login grants tenant access without an active Tenant `/members/{uid}`.
3. **`INV-03` (Client Ledger Write Lock):** Both `firestore.blaze.rules` and `firestore.spark.rules` MUST keep `allow write: if false;` on all posted financial collections, `/counters`, `/idempotencyKeys`, and `/auditLogs`.
4. **`INV-04` (Minor-Unit Double-Entry Exactness):** Every posted journal entry uses safe integer minor units (`BigInt` in allocation) and satisfies `Sum(debitMinor) === Sum(creditMinor) > 0`.
5. **`INV-05` (Independent `1200`/`2100` Sub-Ledgers):** Gross Receivables (`1200`) and Advance Credits (`2100`) MUST remain separate; one unit's advance credit NEVER nets against another unit's unpaid arrears.
6. **`INV-06` (Append-Only Immutability & Dual Control):** Posted transactions are never edited or deleted; corrections use compensating reversals; dual-control expense approval enforces `approverUid !== createdByUid`.
7. **`INV-07` (Monotonic Non-Reused Receipt Sequence & Idempotency):** Every financial mutation carries an atomic `/idempotencyKeys/{key}`; `/counters/receipts_{YYYY}.nextSeq` increments strictly inside the posting transaction and is never decremented or reused.
8. **`INV-08` (Immediate 4-Layer Revocation & RAM-Only Client Cache):** Revocation flips `/members/{uid}.status = 'revoked'` + `/unitAccess.isActive = false` checked in Firestore Rules, Storage cross-service Rules, and Functions; Tenant Firestore uses `memoryLocalCache()` exclusively.
9. **`INV-09` (Clean-Room Restore & 9-Point Cutover Gate):** Restores never import source IAM bindings, service accounts, or OAuth tokens; Hub cutover is blocked until all 9 automated integrity checks pass.
10. **`INV-10` (Honest Billing Controls):** No documentation or UI may represent Cloud Billing budget alerts as hard spending caps; all Blaze tenant projects must deploy Artifact Registry cleanup (`keep 2`), `maxInstances` caps, and App Check enforcement.

---

## 4. Blocking Risks Requiring Closure Before Production Launch (`E-10`)

The following 7 critical/high risks **BLOCK PRODUCTION LAUNCH** (full details in `E-10`):
1. **`ARCH-RISK-02`** — Session revocation propagation across 1h ID tokens, active `onSnapshot` listeners & Storage (`L1-REV-1..4`, `L5`).
2. **`ARCH-RISK-03`** — Uncapped GCP regional billing exposure (EU/ME Storage Byte-1, AR, PITR) (`L2`, `L3`, `L4` 24–48h SKU verification).
3. **`ARCH-RISK-04`** — Cross-account clean-room restore & zero IAM leakage (`L6` 9-point integrity gate).
4. **`ARCH-RISK-06`** — Atomic receipt counter contention & concurrent approval safety (`L3` parallel concurrency test).
5. **`ARCH-RISK-07`** — App Check reCAPTCHA Enterprise assessment burn on physical iOS Safari HTTPS (`L4`, `L5`).
6. **`ARCH-RISK-09`** — Shared-device RAM/cache isolation on physical iOS Safari PWA (`L5`).
7. **`ARCH-RISK-01`** (Sovereign `L3` path for production; `L1` blocks optional Spark Broker mode only).

---

## 5. Official Documentation Evidence References (Accessed `2026-12-05`)

1. Firebase Auth Custom Tokens & `signBlob`: `https://firebase.google.com/docs/auth/admin/create-custom-tokens`
2. Firebase Auth Verify ID Tokens & Manage Sessions (`revokeRefreshTokens`, 1h ID token TTL): `https://firebase.google.com/docs/auth/admin/verify-id-tokens`, `https://firebase.google.com/docs/auth/admin/manage-sessions`
3. Google Cloud IAM Short-Lived Credentials (`iam.serviceAccounts.signBlob`): `https://cloud.google.com/iam/docs/creating-short-lived-credentials`
4. Cloud Firestore Transactions, Quotas & Security Rules Limits (500 writes/tx, 1 write/sec single-doc, 10 rule calls): `https://firebase.google.com/docs/firestore/manage-data/transactions`, `https://firebase.google.com/docs/firestore/quotas`, `https://firebase.google.com/docs/firestore/security/rules-conditions`
5. Cloud Firestore Offline Persistence (`memoryLocalCache()`): `https://firebase.google.com/docs/firestore/manage-data/enable-offline`
6. Firebase Pricing (Spark vs Blaze, Functions v2 & Storage Blaze requirements, regional Always Free exclusions): `https://firebase.google.com/pricing`
7. Cloud Storage Security Rules (Cross-service `firestore.get()`) & Pricing: `https://firebase.google.com/docs/storage/security/rules-conditions`, `https://cloud.google.com/storage/pricing`
8. Firebase App Check (reCAPTCHA Enterprise, TTL, Replay Protection) & Pricing: `https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider`, `https://cloud.google.com/security/products/recaptcha#pricing`
9. Cloud Billing Budgets vs Native Spend Cap Budgets: `https://cloud.google.com/billing/docs/how-to/budgets`, `https://cloud.google.com/billing/docs/how-to/spend-cap-budgets`
10. Cloud Firestore Export/Import, Backups & PITR: `https://firebase.google.com/docs/firestore/manage-data/export-import`, `https://cloud.google.com/firestore/docs/backups`, `https://cloud.google.com/firestore/docs/pitr`
11. Cloud Functions v2, Artifact Registry & Cloud Logging Pricing: `https://cloud.google.com/functions/pricing`, `https://cloud.google.com/artifact-registry/pricing`, `https://cloud.google.com/stackdriver/pricing`

---

## 6. Explicit Compliance & Mandatory Stop Confirmation

- **Zero Application Code / Config Changes:** Confirmed via `sha256sum -c /tmp/phase_e_protected_before.sha256` (`22 / 22 OK`).
- **Zero Cloud Operations Executed:** Confirmed — zero Firebase/GCP projects created, zero APIs enabled, zero billing attached, zero IAM changed, zero Functions/Hosting/Storage deployed.
- **Zero Credentials Requested or Exposed:** Confirmed — zero passwords, 2FA codes, OAuth tokens, private keys, or service-account JSON requested or stored.
- **Mandatory Stop Enforced:** Phase E is complete. Execution is **STOPPED** pending explicit owner review and authorization before starting Phase F (local emulator backend implementation) or any owner-executed Live PoC gate.
