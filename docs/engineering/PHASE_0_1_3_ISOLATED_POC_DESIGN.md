# MK Building Manager — Phase 0.1.3 Isolated PoC Workspace Design

**Document Status:** Phase 0.1.3 Architecture Specification (Design Only — **NO PoC Files Created Yet**)  
**Phase 1 Application Build Gate:** **BLOCKED**  
**Isolation Mandate:** The disposable PoC workspace MUST remain completely outside `src/`, NEVER modify root `package.json`, `bun.lock`, `tsconfig.json`, or `vite.config.ts`, and NEVER import or depend on future application modules.

---

## 1. Purpose & Environment Boundary

This design defines the **minimum disposable code and configuration** required to execute Emulator Tests (`E1`–`E3`) and Live GCP/Firebase Integration Tests (`L1`–`L6`) without starting Phase 1 implementation.

| Boundary | Local Emulator Sandbox (`E1`–`E3`) | Live GCP / Firebase Harness (`L1`–`L6`) |
|---|---|---|
| **Can Prove** | Firestore/Storage Security Rules syntax, RBAC, bounded `unitAllocations` validation, Blaze Cloud Functions atomicity, Hamilton rounding, concurrent idempotency, active `onSnapshot` revocation response. | Cross-project IAM `signBlob`, Spark vs Blaze Storage `402/403` enforcement, `europe-west3`/`me-central1` byte-1 billing, `identitytoolkit` custom-token verification, Artifact Registry container accumulation, 7-day App Check reCAPTCHA Enterprise counts, `memoryLocalCache()` on Chrome/iOS Safari, `gcloud` clean-room restore. |
| **CANNOT Prove** | **NEVER** proves real GCP IAM `signBlob`, Spark billing limits, real JWT `aud`/`iss` signature verification, App Check reCAPTCHA scoring, browser IndexedDB/iOS WebKit behavior, or `gcloud firestore export` IAM non-carryover. | N/A (authoritative live proof). |

---

## 2. Disposable Directory Structure (To Be Created Outside `src/`)

Place the entire disposable sandbox in an external temporary directory (recommended: `/tmp/mk-poc-sandbox/` or a standalone non-repo workspace outside the applet tree) so root workspace cleanliness is guaranteed:

```text
/tmp/mk-poc-sandbox/                     # Completely isolated from applet root & src/
├── package.json                         # Test harness deps: vitest, @firebase/rules-unit-testing, firebase, firebase-admin, tsx
├── tsconfig.json                        # Strict TS config scoped strictly to PoC directory
├── firebase.json                        # Emulator suite ports + rules/functions pointers
├── .firebaserc.example                  # Sample project aliases (never commit real private project IDs)
├── rules/
│   ├── firestore.spark.rules            # E1 / L1 Spark Non-Production Rules (all posted financial collections locked)
│   ├── firestore.blaze.rules            # E2 / E3 / L3 Blaze Production Rules (hard client ledger lock + bounded submissions)
│   └── storage.rules                    # L2 Storage Rules (5 MiB limit, strict JPEG/PNG/WebP/PDF allowlist, blocks SVG/HTML)
├── functions/                           # Minimal isolated PoC Cloud Functions v2 (Blaze / Emulator)
│   ├── package.json                     # firebase-functions, firebase-admin, typescript
│   ├── tsconfig.json
│   └── src/
│       └── index.ts                     # exchangePlatformToken, submitPaymentSubmission, generateAssessmentRun,
│                                        # approvePaymentSubmission, reverseTransaction, revokeTenantUserAuth
├── fixtures/
│   ├── seed-emulator.ts                 # Seeds poc-bldg-1 & poc-bldg-2 (/members, /unitAccess, /units, /financialAccounts, /unitCharges)
│   └── l6-restore-seed.ts               # Seeds 10 units, co-owners, tenants, 2 assessments, multi-unit payment, 1 reversal, U_revoked
├── emulator-tests/
│   ├── helpers.ts                       # RulesTestEnvironment loader + assertFails/assertSucceeds wrappers
│   ├── e1-spark-lockout.test.ts         # E1: Spark rule lockout + bounded unitAllocations[0..2] forgery checks
│   ├── e2-blaze-functions.test.ts       # E2: Blaze client bypass lock, resident RBAC denial, Hamilton math, concurrent idempotency
│   └── e3-isolation-revocation.test.ts  # E3: Tenant vs Owner isolation, live onSnapshot revocation, dual-building isolation
└── live-harness/
    ├── bff-server.ts                    # Minimal Node/Express Cloud Run service minting 300s custom tokens via IAM signBlob
    ├── Dockerfile                       # Minimal container for deploying bff-server.ts to mk-hub-poc Cloud Run
    ├── pwa-client/                      # Disposable minimal Vite + vite-plugin-pwa shell for L1/L4/L5 (memoryLocalCache + NetworkOnly)
    │   ├── package.json
    │   ├── vite.config.ts               # Workbox NetworkOnly for firestore/storage/identitytoolkit/v1 APIs
    │   ├── index.html
    │   └── src/main.tsx                 # Dual FirebaseApp lifecycle (hubApp + tenantApp with memoryLocalCache + terminate/deleteApp)
    ├── l1-replay-check.sh               # curl checks for Tenant1 ID Token -> Tenant2 REST & Platform ID Token -> Tenant2 REST
    ├── l4-unattested-check.sh           # curl Firestore REST call without X-Firebase-AppCheck header
    └── l6-restore-verifier.ts           # Post-restore doc count, SHA-256, Trial Balance, counter, and IAM diff verifier
```

---

## 3. Emulator & Harness Configuration Specifications

### 3.1 `firebase.json` (Local Emulator Ports)
```json
{
  "emulators": {
    "auth": { "port": 9099 },
    "firestore": { "port": 8080 },
    "functions": { "port": 5001 },
    "storage": { "port": 9199 },
    "ui": { "enabled": true, "port": 4000 },
    "singleProjectMode": false
  },
  "functions": { "source": "functions" },
  "firestore": { "rules": "rules/firestore.blaze.rules" },
  "storage": { "rules": "rules/storage.rules" }
}
```
*(Note: `singleProjectMode: false` allows `E3` to test two separate emulated project contexts `poc-bldg-1` and `poc-bldg-2` cleanly; `E1` loads `rules/firestore.spark.rules` explicitly via `initializeTestEnvironment({ firestore: { rules: fs.readFileSync('rules/firestore.spark.rules', 'utf8') } })`.)*

### 3.2 Minimal Security Rules Test Harness (`rules/` & `emulator-tests/`)
- **`rules/firestore.spark.rules`:**
  - `allow write: if false;` on `/assessments`, `/unitCharges`, `/ownerObligations`, `/payments`, `/paymentAllocations`, `/unitCredits`, `/ownerCredits`, `/ledgerEntries`, `/counters`, `/idempotencyKeys`, `/expenses`, `/auditLogs`.
  - `/paymentSubmissions`: `allow read` scoped to submitter/finance admins/auditors; `allow create` requires `isActiveMember()`, `status == 'submitted'`, `proofMode == 'reference_only'`, `totalClaimedMinor is int && totalClaimedMinor > 0`, `unitAllocations is list && unitAllocations.size() >= 1 && unitAllocations.size() <= 3`, unrolled validation of every present element `0..2` (`unitId` access via `/unitAccess`, `claimedMinor is int > 0`, pairwise distinct `unitId`s, and exact sum equality `== totalClaimedMinor`) — keeping total `exists()`/`get()` calls at `<= 8` (under the 10-call ceiling); `allow update, delete: if false;`.
- **`rules/firestore.blaze.rules`:**
  - `allow write: if false;` on all posted financial collections + `/auditLogs`.
  - `/paymentSubmissions`: `allow create` supports `proofMode in ['storage_object', 'reference_only']` with the same bounded `<= 3` unrolled validator (or `allow write: if false` when using `submitPaymentSubmission` Cloud Function for 1..50 units); `allow update, delete: if false;`.
  - `/unitCharges`, `/ownerObligations`, `/financialAccounts`, `/ownerships`: `role == 'tenant'` denied on `ownerObligations`, `ownerships`, `financialAccounts`, and `owner_only` `unitCharges`.
- **`rules/storage.rules`:**
  - Requires `request.auth != null` + active Firestore `/members/$(request.auth.uid)` lookup (`firestore.get(...)`), `request.resource.size < 5 * 1024 * 1024`, and strict `request.resource.contentType.matches('image/(jpeg|png|webp)|application/pdf')` (blocking `image/svg+xml` and `text/html`).

### 3.3 Minimal Cloud Functions Test Harness (`functions/src/index.ts`)
Strictly disposable PoC functions (no production UI or shared `src/` imports):
1. **`generateAssessmentRun`:** Checks caller `/members/{uid}.role in ['super_owner', 'treasurer']` (`status == 'active'`), validates `idempotencyKey`, runs `db.runTransaction` with Hamilton largest-remainder integer rounding over `areaMilliSqm`, writes `/assessments`, `/unitCharges`, `/ownerObligations`, and balanced `/ledgerEntries` (`DEBIT 1200`, `CREDIT 4010`).
2. **`submitPaymentSubmission`:** Validates 1..50 `unitAllocations` (empty check, required fields, `Set<unitId>` duplicate rejection, positive integer `claimedMinor`, sum `== totalClaimedMinor`, currency precision against `/system/metadata.currencyDecimals`, canonical sorting, active `/unitAccess` ownership/tenant permission for every unit), and writes `/paymentSubmissions`.
3. **`approvePaymentSubmission`:** Checks Finance Admin role, validates `idempotencyKey` inside `db.runTransaction`, enforces state-machine precondition (`submission.status in ['submitted', 'under_review']` — rejects already-`approved`/`rejected` even with a new `idempotencyKey`!), re-validates all `unitAllocations`, increments `/counters/receipts_2026`, posts immutable `/payments`, `/paymentAllocations`, optional `/unitCredits` (`2100`), balanced `/ledgerEntries` (`DEBIT 1020`, `CREDIT 1200/2100`), and `/auditLogs`.
4. **`reverseTransaction`:** Checks Finance Admin role + `idempotencyKey`, creates compensating negative `/ledgerEntries`, reopens affected `/unitCharges`, sets `reversalStatus: 'reversed'`.
5. **`exchangePlatformToken` & `revokeTenantUserAuth`:** Used in `L1`/`L3` Blaze Sovereign validation.

### 3.4 Test Data Fixtures (`fixtures/seed-emulator.ts`)
- **Users:** `U_super` (`super_owner`), `U_treas` (`treasurer`), `U_owner` (`owner` of `Unit_A1`, `Unit_A2` — NOT `Unit_B1`), `U_tenant` (`tenant` of `Unit_B1`, `occupant_payable` only), `U_revoked` (`status: 'revoked'`).
- **Units:** 50 units with irregular `areaMilliSqm` (e.g., `113750`, `147333`, `89250`) to force non-zero remainders in Hamilton rounding (`E2`).
- **Two Buildings:** `poc-bldg-1` and `poc-bldg-2` (`E3` cross-building revocation isolation).

### 3.5 Automated Assertions (`emulator-tests/`)
- `e1-spark-lockout.test.ts`: Loops through all 12 posted financial/audit collections × 4 roles -> asserts 100% `PERMISSION_DENIED`; asserts valid 2-unit `reference_only` submission succeeds; asserts 4 negative `paymentSubmissions` attacks (`unitAllocations: []`, unowned `unitAllocations[1]`, duplicate `unitId`, mismatched sum, `claimedMinor: 10.5` float, `update`/`delete`) ALL fail (`PERMISSION_DENIED`).
- `e2-blaze-functions.test.ts`: Asserts direct SDK write bypass fails; resident calling `approvePaymentSubmission`/`generateAssessmentRun`/`reverseTransaction` throws `permission-denied`; 50-unit Hamilton sum matches `totalTargetMinor` (`diff === 0`); Trial Balance (`Sum(debits) === Sum(credits)`) holds after assessment + multi-unit partial/advance payment + reversal; `Promise.all` concurrent duplicate approval with same `idempotencyKey` yields exactly 1 payment and `nextSeq + 1`; follow-up approval of same submission with *new* `idempotencyKey` throws `failed-precondition`.
- `e3-isolation-revocation.test.ts`: Asserts `U_tenant` denied on `/ownerObligations`, `/financialAccounts`, and `owner_only` `/unitCharges` while reading `occupant_payable`; holds open `onSnapshot` on `U_owner` in `poc-bldg-1`, flips `/members/U_owner.status = 'revoked'`, asserts listener error callback fires `PERMISSION_DENIED` while `U_owner` in `poc-bldg-2` continues reading cleanly.

---

## 4. Cleanup & Deletion Procedures

1. **Local Sandbox Deletion (After `E1`–`E3` & `L1`–`L6` Complete):**
   - Terminate all running Firebase Emulator / Node processes.
   - Delete the entire disposable directory (`rm -rf /tmp/mk-poc-sandbox`) and temporary emulator caches/exports.
   - Run `git status` in the main applet workspace to confirm **zero** modified or untracked source/config/dependency files outside `docs/`.
2. **Live Cloud Teardown:** Execute Section 5 of `PHASE_0_1_2_OWNER_ACTION_CHECKLIST.md` immediately after capturing `L1`–`L6` evidence (deleting Functions, Artifact Registry `gcf-artifacts`, Storage buckets, `mk-auth-signer` SAs, unlinking billing, and deleting all 4 PoC projects).
