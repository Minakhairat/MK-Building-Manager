# MK Building Manager — Phase 0.1.3 PoC Acceptance Matrix & Dependency Execution Sequence

**Document Status:** Phase 0.1.3 Complete Acceptance Specification (**NOT YET EXECUTED**)  
**Phase 1 Application Build Gate:** **BLOCKED**  
**Scope Notice:** Emulator tests (`E1`–`E3`) validate security rules logic, Cloud Function math, and transaction atomicity ONLY; they **never** prove real GCP IAM `signBlob`, Spark vs Blaze billing blocks, live `identitytoolkit` token verification, App Check reCAPTCHA scoring, browser memory/iOS behavior, or `gcloud` clean-room restore.

---

## 1. Dependency-Aware Execution Sequence

```
[Stage 0: Documentation Readiness]  <-- CURRENT STATE (Phase 0.1.3 Complete)
               │
               ▼
[Stage 1: Isolated PoC Preparation] (Create disposable /tmp/mk-poc-sandbox outside src/; NO Phase 1 code)
               │
       ┌───────┴───────┬───────────────┐
       ▼               ▼               ▼
    [E1: Spark]    [E2: Blaze Fn]  [E3: Isolation]   (Run locally in parallel or sequence; NO cloud cost)
       └───────┬───────┴───────────────┘
               │  (Gate: 100% pass in Emulator before provisioning cloud projects)
               ▼
[Stage 3: Live GCP Setup] (Owner A Spark, Owner B Blaze, Platform Admin Hub, Owner C later for L6)
       │
       ├──────────────────────────────────────┐
       ▼                                      ▼
  [L2-Spark] (Independent on Owner A)   [L1: Cross-Project signBlob & 4-Way Revocation]
                                              │
                              ┌───────────────┼───────────────┐
                              ▼                               ▼
                      [L2-Blaze Storage]           [L3: Blaze Functions v2 & Artifact Registry]
                              │                               │
                              └───────────────┬───────────────┘
                                              ▼
                                      [L4: App Check 7-Day TTL] (Requires real HTTPS origin + Blaze)
                                              │
                                              ▼
                     [Stage 4: Browser & Mobile Validation — L5] (Chrome + physical iOS Safari PWA)
                                              │
                                              ▼
                              [L6: Clean-Room Backup & Restore] (Owner B Source -> Owner C Target)
                                              │
                                              ▼
                              [Stage 5: Mandatory Teardown & 72h Zero-Billing Check]
                                              │
                                              ▼
                              [Stage 6: Final Acceptance Review & ADR Log Update]
```

### Parallelism & Hard Dependency Rules
- **Run Independently:** `E1`, `E2`, and `E3` are mutually independent once `/tmp/mk-poc-sandbox` exists; `L2-Spark` (Spark bucket `402/403` failure) runs independently of `L1` once Owner A creates `mk-tenant-spark-poc`.
- **Sequential Dependencies:**
  - `E1`–`E3` MUST pass before provisioning paid Blaze resources (`L1`–`L6` setup).
  - `L1` MUST pass (or select Fallback) before running `L3`, `L5`, and `L6`.
  - `L2-Blaze` + `L3` establish the populated Blaze tenant + rules/functions required by `L4` and `L6`.
  - `L4` (HTTPS origin + real reCAPTCHA) precedes or pairs with `L5` Browser/iOS Safari PWA testing on that HTTPS origin.
  - `L6` MUST run last before Mandatory Teardown so `mk-tenant-blaze-poc` holds full realistic test data.

---

## 2. Complete PoC Acceptance Matrix (`E1`–`E3` and `L1`–`L6`)

### `E1` — Spark Non-Production Financial Lockout & Bounded Submission Rules
| Field | Specification |
|---|---|
| **Unique Test ID** | `E1` (`E1.1` Lockout, `E1.2` Valid `reference_only` Submit, `E1.3` `unitAllocations` Negative Checks) |
| **Objective** | Prove `firestore.spark.rules` blocks 100% of direct writes to posted financial collections/audit logs across all roles while validating bounded `unitAllocations` on `/paymentSubmissions`. |
| **Preconditions** | Local Java JDK (>= 17) + Firebase Emulator Suite (`auth`, `firestore`); disposable PoC sandbox created (`PHASE_0_1_3_ISOLATED_POC_DESIGN.md`). |
| **Required Isolated Artifacts** | `rules/firestore.spark.rules`, `firebase.json`, `fixtures/seed-emulator.ts`, `emulator-tests/e1-spark-lockout.test.ts`. |
| **Required Roles & Permissions** | Local developer only (emulated auth contexts: `super_owner`, `treasurer`, `owner`, `tenant`, `revoked`). |
| **Exact Execution Steps** | 1. Start Firestore/Auth emulators. 2. Seed `poc-bldg-1` structure, members, `/unitAccess`. 3. Run `vitest run emulator-tests/e1-spark-lockout.test.ts`. |
| **Expected Results** | Every `create`/`update`/`delete` on `/assessments`, `/unitCharges`, `/ownerObligations`, `/payments`, `/paymentAllocations`, `/unitCredits`, `/ownerCredits`, `/ledgerEntries`, `/counters`, `/idempotencyKeys`, `/expenses`, `/auditLogs` returns `PERMISSION_DENIED` for all roles; valid 2-unit `reference_only` `/paymentSubmissions` create succeeds. |
| **Negative Test Cases** | Resident/Owner submits `/paymentSubmissions` with: (a) `unitAllocations: []`, (b) missing `claimedMinor`, (c) duplicate `unitId`, (d) negative or float (`10.5`) `claimedMinor`, (e) sum mismatch vs `totalClaimedMinor`, (f) unowned `unitAllocations[1]`, (g) `unitAllocations.size() == 4`, (h) `status == 'approved'`, (i) `update`/`delete` after create -> ALL MUST return `PERMISSION_DENIED`. |
| **Evidence to Retain** | Vitest JSON report (`0 failed`) + Firestore Rules evaluation log. |
| **Cleanup Procedure** | Stop emulator, wipe emulator temp state, keep/delete `/tmp/mk-poc-sandbox` after Stage 5. |
| **Cost & Security Risks** | **$0.00 cost.** Security limitation: does NOT prove Spark billing behavior or IAM `signBlob`. |

---

### `E2` — Blaze Production Financial Cloud Functions & Ledger Invariants
| Field | Specification |
|---|---|
| **Unique Test ID** | `E2` (`E2.1` Client Lock, `E2.2` Resident RBAC Denial, `E2.3` Hamilton & Trial Balance, `E2.4` Concurrency & State-Machine Idempotency) |
| **Objective** | Prove Blaze Rules (`allow write: if false`) prevent client ledger bypass while Tenant Cloud Functions v2 enforce multi-unit allocations, Hamilton rounding, double-entry balance, and strict idempotency. |
| **Preconditions** | Local Emulator Suite (`auth`, `firestore`, `functions`); Java JDK (>= 17); PoC functions compiled. |
| **Required Isolated Artifacts** | `rules/firestore.blaze.rules`, `functions/src/index.ts`, `fixtures/seed-emulator.ts` (50 irregular-area units), `emulator-tests/e2-blaze-functions.test.ts`. |
| **Required Roles & Permissions** | Local developer only (emulated `super_owner`, `treasurer`, `owner`, `tenant`). |
| **Exact Execution Steps** | 1. Start Auth+Firestore+Functions emulators. 2. Attempt direct SDK financial writes as `treasurer`/`super_owner`. 3. Attempt Cloud Function calls as `owner`/`tenant`. 4. Execute `generateAssessmentRun` (50 units), `submitPaymentSubmission` (4 units), `approvePaymentSubmission` (partial + advance credit), concurrent `Promise.all` duplicate `approvePaymentSubmission`, re-approve with new `idempotencyKey`, and `reverseTransaction`. |
| **Expected Results** | Direct SDK writes fail (`PERMISSION_DENIED`); `generateAssessmentRun` produces exact `Sum(unitCharges) === totalTargetMinor`; Trial Balance `Sum(debits) === Sum(credits)`; gapless `RCP-2026-000001`; concurrent duplicate yields 1 payment & 1 counter increment; `reverseTransaction` nets balance cleanly. |
| **Negative Test Cases** | (a) `owner`/`tenant` invokes `generateAssessmentRun`/`approvePaymentSubmission`/`reverseTransaction` -> `permission-denied`; (b) `submitPaymentSubmission` with duplicate `unitId`, reordered duplicate submission, unowned unit, float/negative amount, or precision > `currencyDecimals` -> rejected; (c) Re-calling `approvePaymentSubmission` on already-`approved` submission with **different** `idempotencyKey` -> `failed-precondition`. |
| **Evidence to Retain** | Vitest JSON report, Trial Balance assertion dump (`diff === 0`), concurrent execution log. |
| **Cleanup Procedure** | Terminate emulator processes and purge ephemeral emulator data. |
| **Cost & Security Risks** | **$0.00 cost.** Limitation: emulator runs local Functions without real Cloud Build, Artifact Registry, or real Auth `revokeRefreshTokens` JWT validation. |

---

### `E3` — Tenant vs. Owner Isolation & Active Session Revocation
| Field | Specification |
|---|---|
| **Unique Test ID** | `E3` (`E3.1` Tenant RBAC Isolation, `E3.2` Live `onSnapshot` Revocation, `E3.3` Dual-Building Isolation) |
| **Objective** | Prove Firestore Rules isolate tenant-restricted data from owners and immediately break active `onSnapshot` sessions on membership revocation in one building without affecting a second building. |
| **Preconditions** | Local Emulator Suite with `singleProjectMode: false` seeding `poc-bldg-1` and `poc-bldg-2`. |
| **Required Isolated Artifacts** | `rules/firestore.blaze.rules`, `fixtures/seed-emulator.ts`, `emulator-tests/e3-isolation-revocation.test.ts`. |
| **Required Roles & Permissions** | Local developer only (emulated `owner` `U1`, `tenant` `U2`, `revoked` `U3`). |
| **Exact Execution Steps** | 1. Query `/ownerObligations`, `/financialAccounts`, `owner_only` vs `occupant_payable` `/unitCharges` as `U2` and `U3`. 2. Attach live `onSnapshot` listener on `poc-bldg-1/units` as `U1` (active cached ID token). 3. Flip `poc-bldg-1/members/U1.status = 'revoked'`. 4. Read `poc-bldg-2/units` as `U1`. |
| **Expected Results** | `U2` reads only `occupant_payable` charges for leased unit; `U1` live listener receives immediate `PERMISSION_DENIED` without waiting for token expiry; `U1` continues reading `poc-bldg-2` cleanly. |
| **Negative Test Cases** | `U2` reads `/ownerObligations`, `/ownerships`, `/financialAccounts`, or `owner_only` `/unitCharges` -> `PERMISSION_DENIED`; `U3` (`revoked`) reads/writes any collection -> `PERMISSION_DENIED`. |
| **Evidence to Retain** | Vitest JSON output + live `onSnapshot` error event capture. |
| **Cleanup Procedure** | Stop emulators and purge local temp files. |
| **Cost & Security Risks** | **$0.00 cost.** Does not test real network token refresh or cross-project IAM. |

---

### `L1` — Live Cross-Project `signBlob` Identity & 4-Way Revocation Separation
| Field | Specification |
|---|---|
| **Unique Test ID** | `L1` (`L1-ID` Join & UID Match, `L1-REV-1`..`L1-REV-4` Separated Revocations, `L1-REPLAY-1` & `L1-REPLAY-2`) |
| **Objective** | Prove `TenantAuth.uid === PlatformAuth.uid` via cross-project `iam.serviceAccounts.signBlob` on Spark and Blaze, verify 4 distinct revocation blast radii, and test all token replay vectors. |
| **Preconditions** | `E1`–`E3` passed; `mk-hub-poc` (Platform Admin, Blaze, Cloud Run BFF + HTTPS origin); `mk-tenant-spark-poc` (Owner A, **Spark**, zero billing); `mk-tenant-blaze-poc` (Owner B, Blaze). |
| **Required Isolated Artifacts** | `live-harness/bff-server.ts`, `Dockerfile`, `live-harness/pwa-client/`, `rules/firestore.spark.rules`, `rules/firestore.blaze.rules`, `live-harness/l1-replay-check.sh`. |
| **Required Roles & Permissions** | Platform Admin (`roles/owner` on `mk-hub-poc`), Owner A (`roles/owner` on `mk-tenant-spark-poc` — zero credentials shared!), Owner B (`roles/owner` on `mk-tenant-blaze-poc`), Developer (test user accounts `U1`, `U2` + CLI/browser). |
| **Exact Execution Steps** | 1. Owners A & B create zero-role `mk-auth-signer` SAs, grant `roles/iam.serviceAccountTokenCreator` strictly on `mk-auth-signer` to `mk-platform-broker`, and seed `/members/U1`, `/members/U2`, `/unitAccess`.<br>2. Developer logs into `mk-hub-poc` (`U1`), exchanges `PlatformIdToken` via BFF `signBlob` for `CT_1` (Spark) & `CT_2` (Blaze), runs `signInWithCustomToken` in dual `FirebaseApp` client.<br>3. Execute **`L1-REV-1`**: Owner A sets `mk-tenant-spark-poc/members/U1.status = 'revoked'` (IAM intact); verify open `onSnapshot` fails immediately while `U2` in Spark and `U1` in Blaze keep working.<br>4. Execute **`L1-REPLAY-1`** (expired `CT_1` >300s & unused `CT_1` post-revocation) and **`L1-REPLAY-2`** (cross-tenant `CT_1 -> Tenant2`, `Tenant1 ID Token -> Tenant2 REST`, `Platform ID Token -> Tenant2 REST`).<br>5. Execute **`L1-REV-2`**: Owner B calls `revokeRefreshTokens(U1)` on Blaze (`verifyIdToken(..., true)` fails).<br>6. Execute **`L1-REV-3`**: Owner A removes `mk-platform-broker` IAM binding on `mk-auth-signer` (`signBlob` returns `403` for ALL users in Spark; data intact).<br>7. Execute **`L1-REV-4`**: Owner A disables/deletes `mk-auth-signer` SA cleanly. |
| **Expected Results** | `signBlob` succeeds on Blaze & Spark (or records exact Spark error to trigger `roles/firebaseauth.admin` / Fallback 1/3 branch); `uid === U1` across projects; each `L1-REV-1..4` matches exact blast radius; all replay attacks rejected. |
| **Negative Test Cases** | Expired `CT_1`, post-revocation `CT_1` replay, `CT_1 -> Tenant2`, `Tenant1 ID Token -> Tenant2 REST`, `Platform ID Token -> Tenant2 REST`, `U1` trying `U2` unit reads after `L1-REV-1`, `U2` requesting new session after `L1-REV-3`. |
| **Evidence to Retain** | Redacted `get-iam-policy` outputs, decoded JWT claims (`iss`, `sub`, `aud`, `uid`, `exp` — never signatures), listener `PERMISSION_DENIED` logs, `curl` HTTP status captures. |
| **Cleanup Procedure** | Remove IAM bindings, delete `mk-auth-signer` (Owner A keeps/deletes Spark project after `L2-Spark`; Platform keeps Hub until Stage 5 teardown). |
| **Cost & Security Risks** | Owner A = **$0.00**. Platform Hub Cloud Run/Artifact Registry incurs Blaze micro-charges. Risk: **never** share SA JSON keys or Owner passwords; re-enable/recreate nothing permanently. |

---

### `L2` — Firebase Storage Provisioning & Regional Billing Observation
| Field | Specification |
|---|---|
| **Unique Test ID** | `L2` (`L2-Spark` Storage Refusal & `reference_only`, `L2-Blaze` Regional Storage & Billing SKU) |
| **Objective** | Confirm Spark rejects Storage (`402/403`), verify `storage.rules` enforcement, and measure real byte-1 billing in `europe-west3`/`me-central1`. |
| **Preconditions** | `mk-tenant-spark-poc` (Owner A, Spark) & `mk-tenant-blaze-poc` (Owner B, Blaze). |
| **Required Isolated Artifacts** | `rules/storage.rules`, sample test files (5 WebP <300 KB, 1 PDF, 1 `.svg`, 1 `.html`, 1 >5 MiB binary). |
| **Required Roles & Permissions** | Owner A (`roles/owner` Spark), Owner B (`roles/owner` + Billing viewer Blaze), Developer (uploads). |
| **Exact Execution Steps** | 1. Owner A attempts default Storage bucket setup on Spark. 2. Owner B provisions bucket explicitly in `europe-west3` or `me-central1` and runs `gcloud storage buckets describe` to confirm location != `US`. 3. Owner B deploys `storage.rules`. 4. Developer uploads valid & invalid test files + Spark `reference_only` metadata doc. 5. Owner B captures GCP Billing SKU table after 24–48h. |
| **Expected Results** | Spark blocks Storage (`402`/`403`); Blaze bucket verified in `europe-west3`/`me-central1`; valid WebP/PDF succeed; billing shows non-zero regional SKU charges. |
| **Negative Test Cases** | Upload `.svg`, `.html`, >5 MiB file, or unauthenticated/revoked upload -> MUST be denied by `storage.rules`. |
| **Evidence to Retain** | Spark error screenshot/log, `gcloud storage buckets describe` output, `.svg`/`.html` rule rejection trace, masked Billing SKU table screenshot. |
| **Cleanup Procedure** | Included in Stage 5 (`gcloud storage rm -r gs://<bucket>`). |
| **Cost & Security Risks** | **PAID BLAZE:** 5 GB Always Free excludes `europe-west3` & `me-central1` (charged from byte 1). Budget alerts do NOT cap spending. |

---

### `L3` — Cloud Functions v2 Deployment & Artifact Registry Accumulation
| Field | Specification |
|---|---|
| **Unique Test ID** | `L3` (`L3.1` Live Function Enforcement, `L3.2` Artifact Registry Retention & Cost Check) |
| **Objective** | Validate live Blaze Functions v2 financial enforcement, `allow write: if false` lock, and Artifact Registry `gcf-artifacts` cleanup policy behavior. |
| **Preconditions** | `L1` & `L2-Blaze` active on `mk-tenant-blaze-poc`; `E2` passed locally. |
| **Required Isolated Artifacts** | `functions/src/index.ts`, `rules/firestore.blaze.rules`. |
| **Required Roles & Permissions** | Owner B deploys Functions v2 + configures Artifact Registry cleanup policy; Developer invokes live endpoints. |
| **Exact Execution Steps** | 1. Owner B deploys `exchangePlatformToken` + financial Functions v2 + `firestore.blaze.rules`. 2. Owner B runs 3 redeployments, inspects `gcloud artifacts docker images list`, and applies cleanup policy on `gcf-artifacts`. 3. Developer tests client SDK bypass, resident Function denial, and concurrent duplicate `approvePaymentSubmission` live. 4. Owner B inspects Cloud Build & Artifact Registry Billing SKUs. |
| **Expected Results** | Direct writes denied; Functions balance & enforce idempotency live; `gcf-artifacts` cleanup prunes superseded images cleanly. |
| **Negative Test Cases** | Treasurer direct SDK write -> `PERMISSION_DENIED`; resident Function call -> `permission-denied`; concurrent duplicate approval -> 1 payment only. |
| **Evidence to Retain** | `gcloud artifacts docker images list` output, cleanup policy config, Function execution logs, masked Billing SKU screenshot. |
| **Cleanup Procedure** | Stage 5 deletes Functions & `gcf-artifacts` repo immediately after `L6`. |
| **Cost & Security Risks** | **PAID BLAZE:** Artifact Registry free tier is **0.5 GiB across Owner B's entire billing account** (~$0.10/GB-mo above). |

---

### `L4` — App Check & reCAPTCHA Enterprise 7-Day TTL Assessment Verification
| Field | Specification |
|---|---|
| **Unique Test ID** | `L4` (`L4.1` Unattested Block, `L4.2` 7-Day TTL Volume Check) |
| **Objective** | Prove App Check rejects unattested requests while 7-day Token TTL keeps reCAPTCHA Enterprise assessments within the 10K/month free tier. |
| **Preconditions** | `mk-hub-poc` + `mk-tenant-blaze-poc`; real HTTPS origin deployed (**NO debug tokens**). |
| **Required Isolated Artifacts** | `live-harness/pwa-client/`, `live-harness/l4-unattested-check.sh`. |
| **Required Roles & Permissions** | Platform Admin & Owner B enable App Check + reCAPTCHA Enterprise; Developer runs browser reads & `curl`. |
| **Exact Execution Steps** | 1. Configure reCAPTCHA Enterprise keys on HTTPS origin with Token TTL = `604800s` (7 days) and enforce App Check on Firestore & Storage. 2. Execute 500 reads/writes across 2 sessions in browser. 3. Run `l4-unattested-check.sh` omitting `X-Firebase-AppCheck`. 4. Check reCAPTCHA Enterprise metrics. |
| **Expected Results** | Unattested `curl` fails (`401`/`PERMISSION_DENIED`); reCAPTCHA assessments stay `<= 5` (NOT ~500). |
| **Negative Test Cases** | Unattested Firestore REST read, unattested Storage upload, tampered `X-Firebase-AppCheck` token -> ALL rejected. |
| **Evidence to Retain** | `curl` rejection output + reCAPTCHA Enterprise dashboard screenshot. |
| **Cleanup Procedure** | Stage 5 project deletion. |
| **Cost & Security Risks** | Blaze required on `mk-tenant-blaze-poc`; free up to 10K assessments/mo/org. Using debug tokens would falsify test. |

---

### `L5` — Shared-Device `memoryLocalCache()` & iOS Safari PWA Validation (`PWA-01` & Corrected `PWA-02`)
| Field | Specification |
|---|---|
| **Unique Test ID** | `L5` (`PWA-01` Shared-Device Switch, `PWA-02` Tab Close / Crash / Live Revocation RAM Isolation) |
| **Objective** | Prove `memoryLocalCache()` + Workbox `NetworkOnly` leave zero tenant data on disk across Chrome and iOS Safari across sign-out, account switching, tab closure, browser crash, and live revocation. |
| **Preconditions** | `L1` + HTTPS PWA harness (`L4`) deployed; Desktop Chrome + physical iOS Safari device available. |
| **Required Isolated Artifacts** | `live-harness/pwa-client/` (`vite-plugin-pwa`, Workbox `NetworkOnly`, `memoryLocalCache()`, `terminate()`/`deleteApp()`). |
| **Required Roles & Permissions** | Developer / Test Operator (using test accounts `User A`, `User B`). |
| **Exact Execution Steps** | 1. On Chrome & iOS Safari (tab + installed Home Screen PWA), sign in as `User A` -> load Building 1 financial data -> inspect DevTools/Web Inspector IndexedDB & `CacheStorage`.<br>2. **Account Switch / Sign-Out (`PWA-01`):** Sign out `User A` -> sign in `User B` -> verify zero User A data/drafts.<br>3. **Tab Closure & Crash Simulation (`PWA-02a`):** Open Building 1 as `User A` -> force-kill tab/browser without signing out -> reopen -> verify `0` Tenant IndexedDB DBs.<br>4. **Remote Revocation (`PWA-02b`):** Hold Building 1 open as `User A` -> flip `/members/UserA.status = 'revoked'` -> trigger listener/read -> verify `PERMISSION_DENIED` -> `terminate(db)` + `deleteApp(tenantApp)` -> workspace exit. |
| **Expected Results** | Zero Tenant Firestore IndexedDB DBs exist at any time; zero Firestore/Storage/`/v1/*` URLs in `CacheStorage`; User B sees zero User A data or Tier-2 drafts. *(Documented limitation: cannot erase data manually copied/screenshotted prior to revocation/close.)* |
| **Negative Test Cases** | Check for residual `firestore/*` IndexedDB entries or Workbox cached API JSON after forced kill or sign-out -> any hit FAILS test. |
| **Evidence to Retain** | Chrome DevTools & Safari Web Inspector IndexedDB + CacheStorage screenshots; revocation exit log. |
| **Cleanup Procedure** | Uninstall test PWA from iOS Home Screen + wipe local site data + Stage 5 project deletion. |
| **Cost & Security Risks** | Zero incremental storage cost. Risk: testing only in simulator/desktop misses iOS Safari WebKit quirks. |

---

### `L6` — Clean-Room Backup, Restore & IAM Non-Leakage Verification
| Field | Specification |
|---|---|
| **Unique Test ID** | `L6` (`BKP-01` Export/Clean-Room Import, `BKP-02` Trial Balance & IAM Non-Carryover Audit) |
| **Objective** | Prove a building exports cleanly regardless of subscription tier and restores into a new owner's Blaze project with 100% accounting fidelity and **zero** inherited IAM bindings, source SAs, or revoked-user bypasses. |
| **Preconditions** | `L1`–`L3` passed on `mk-tenant-blaze-poc` (Source); fresh `mk-tenant-restore-poc` (Target) created by **Owner C (3rd distinct Google account)**. |
| **Required Isolated Artifacts** | `fixtures/l6-restore-seed.ts`, `live-harness/l6-restore-verifier.ts`, `rules/firestore.blaze.rules`, `rules/storage.rules`, `functions/src/index.ts`. |
| **Required Roles & Permissions** | Owner B (Source export & IAM capture), Owner C (Target creation, fresh `mk-auth-signer`, import & IAM capture), Platform Admin (pointer cutover after verification), Developer (seed & verifier scripts). |
| **Exact Execution Steps** | 1. Seed Source with 10 units, co-owners, tenants, 2 assessments, multi-unit payments, 1 reversal, receipts, `U_revoked`, and 1 dummy collaborator IAM (`roles/viewer` test principal).<br>2. Owner B captures `get-iam-policy` + SA list and runs `gcloud firestore export` + Storage export + SHA-256 `manifest.json` (testing export with `planTier: 'free'`/`'canceled'`).<br>3. Owner C creates fresh `mk-tenant-restore-poc` + brand-new `mk-auth-signer`, deploys rules/functions, imports ONLY Firestore data/Storage objects (NO IAM/SA export!).<br>4. Run `l6-restore-verifier.ts` & IAM diff; only after pass, Platform points `buildings/{bId}.tenantProjectId` -> Target; test `U1` login (succeeds) and `U_revoked` login (denied). |
| **Expected Results** | 100% doc count & SHA-256 match; `Sum(debits) === Sum(credits)`; `Sum(unitCharges.remainingMinor) === FinancialAccount(1200)`; `nextSeq > max(receiptSeq)`; Target IAM shows **zero** Source collaborator IAM or Source `mk-auth-signer`; `U1` views restored receipts; `U_revoked` remains `PERMISSION_DENIED`. |
| **Negative Test Cases** | Check Target IAM for dummy collaborator or Source `mk-auth-signer` (any match FAILS); attempt read as `U_revoked` on Target (`PERMISSION_DENIED`); verify pre-cutover pointer block if balance mismatch forced in dry test. |
| **Evidence to Retain** | `l6-restore-verifier.ts` JSON report, Source vs Target `get-iam-policy` & `service-accounts list` diffs, `U1` success + `U_revoked` denial logs. |
| **Cleanup Procedure** | Proceed immediately to **Stage 5 Mandatory Teardown** across ALL 4 GCP projects (`OWNER_ACTION_CHECKLIST` Section 5). |
| **Cost & Security Risks** | **PAID BLAZE on BOTH Source & Target:** Regional GCS export/import buckets in `europe-west3`/`me-central1` + Target Functions/Artifact Registry charged from byte 1 until deleted. |
