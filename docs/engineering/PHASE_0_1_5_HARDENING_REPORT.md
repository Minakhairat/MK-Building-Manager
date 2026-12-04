# MK Building Manager — Phase 0.1.5 PoC Evidence Hardening Report

**Document Status:** Phase 0.1.5 Hardening & Pre-Live Gate Audit (Strictly Isolated in `/tmp/mk-poc-sandbox/`)  
**Phase 1 Application Build Gate:** **BLOCKED**  
**Live Cloud PoC (`L1`–`L6`) Status:** **NOT EXECUTED** (Awaiting Owner Authorization under `PHASE_0_1_2_OWNER_ACTION_CHECKLIST.md`)  

---

## 1. Concurrent Approval Race Protection (Different `idempotencyKey` Values)

### 1.1 Hardening Implementation
- Added an automated `Promise.allSettled` concurrency race test inside `/tmp/mk-poc-sandbox/emulator-tests/e2-blaze-functions.test.ts` (preserving the prior same-key `Promise.all` test untouched).
- Both concurrent `approvePaymentSubmission` calls target the exact same pending submission (`sub_race_diff_keys`) using two **distinct** valid keys (`idem_race_diff_A` and `idem_race_diff_B`).

### 1.2 Observed Transactional Behavior
- Because `approvePaymentSubmission` reads and checks `paymentSubmissions/{submissionId}.status` **inside** `db.runTransaction(...)` before posting receipts, ledger entries, counters, or audit logs, Firestore's optimistic concurrency control retries/serializes the second transaction after the first commits `status: 'approved'`.
- **Verified Outcomes:**
  - `fulfilled.length === 1` and `rejected.length === 1`
  - Losing caller deterministically receives `functions/failed-precondition` (`"Payment submission is already in terminal status: approved."`)
  - Exactly **1** `/payments` document, **1** `/ledgerEntries` document (`10000` debit = `10000` credit), **+1** increment on `counters/receipts_2026.nextSeq`, **1** `/auditLogs` record, and **1** winning document in `/idempotencyKeys` (`0` written for loser)
  - Building-wide Trial Balance remains exact (`totalDebits - totalCredits === 0`).

---

## 2. Emulator ADC Isolation Audit & Fail-Closed Hardening

### 2.1 SDK & Process Initialization Trace
Audited every credential/SDK initialization path across `/tmp/mk-poc-sandbox/`:
1. **Cloud Functions Harness (`/tmp/mk-poc-sandbox/functions/src/index.ts`):**
   - Added fail-closed `assertEmulatorEnvironment()` executed at module initialization AND inside `requireActiveMember(...)`.
   - Aborts immediately unless `FUNCTIONS_EMULATOR === 'true'`, `GCLOUD_PROJECT`/`GCP_PROJECT` starts with `demo-`, and both `FIRESTORE_EMULATOR_HOST` and `FIREBASE_AUTH_EMULATOR_HOST` target loopback (`127.0.0.1:` or `localhost:`).
   - Initializes `firebase-admin/app` once with `{ projectId: EMULATOR_PROJECT_ID }`, and routes all Admin calls through `firebase-admin/firestore` and `firebase-admin/auth` over emulator host env vars.
   - `exchangePlatformToken` remains a non-executing `501` placeholder (`signBlob` / IAM live APIs are absent from local emulator code).
2. **Test Harness & Helpers (`/tmp/mk-poc-sandbox/emulator-tests/helpers.ts` & `e1`–`e4`):**
   - Hardened `assertEmulatorSafety(projectId, opts)` to fail closed if `!projectId.startsWith('demo-')` or if `FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`, `FUNCTIONS_EMULATOR_HOST` (when `requireFunctions`), or `FIREBASE_STORAGE_EMULATOR_HOST` (when `requireStorage`) are missing or non-loopback.
   - Added an explicit negative test in `e2-blaze-functions.test.ts` proving `assertEmulatorSafety('mk-production-building-01')` and `assertEmulatorSafety('random-gcp-project')` throw `SAFETY ABORT`.
   - Every Firebase JS Client SDK app connects exclusively via `connectAuthEmulator`, `connectFirestoreEmulator`, `connectFunctionsEmulator`, and `@firebase/rules-unit-testing` loopback hosts (`127.0.0.1`).
3. **Runner Script (`/tmp/mk-poc-sandbox/scripts/run-emulators.sh` & `run-in-sandbox.mjs`):**
   - Exports `GOOGLE_APPLICATION_CREDENTIALS=""`, `GCE_METADATA_HOST="127.0.0.1:0"`, `GCE_METADATA_IP="127.0.0.1"`, `METADATA_SERVER_DETECTION="none"`, `CLOUDSDK_CORE_DISABLE_PROMPTS="1"`.
   - Preserves local emulator JAR cache via `FIREBASE_EMULATORS_PATH` while isolating `HOME="/tmp/mk-poc-sandbox/.sandbox-home"` and `CLOUDSDK_CONFIG="/tmp/mk-poc-sandbox/.sandbox-home/.config/gcloud"`.
   - Launches `firebase emulators:exec` inside `cwd: '/tmp/mk-poc-sandbox'` via `run-in-sandbox.mjs` so `firestore-debug.log` stays inside `/tmp/mk-poc-sandbox/` without touching `/app/applet/`.

### 2.2 Investigation of `Application Default Credentials detected` CLI Warning & Residual Risk
- **Root Cause Identified:** In `firebase-tools` (`lib/emulator/env.js` -> `getCredentialsEnvironment()` -> `lib/defaultCredentials.js` -> `hasDefaultCredentials()`), the CLI invokes `google-auth-library`'s `auth.getApplicationDefault()` while initializing the Functions Emulator environment. In this container runtime, ambient platform credential/metadata detection inside `firebase-tools` caused `getCredentialsEnvironment()` to log `⚠ functions: Application Default Credentials detected. Non-emulated services will access production using these credentials. Be careful!` even with `GOOGLE_APPLICATION_CREDENTIALS=""`, `METADATA_SERVER_DETECTION="none"`, `GCE_METADATA_HOST="127.0.0.1:0"`, `GCE_METADATA_IP="127.0.0.1"`, and isolated `HOME`.
- **Actual Risk & Controls:** Inside the sandboxed Functions and Vitest processes, all Firestore, Auth, Functions, and Storage traffic is explicitly bound to loopback (`127.0.0.1`) and gated by fail-closed `demo-` + loopback assertions. Zero non-emulated GCP SDKs are initialized or invoked.
- **Residual Risk to Track for Phase 1 / Live PoC:** Any *future* Phase 1 Cloud Function or test calling a non-emulated GCP API (such as Cloud Storage signed URLs, IAM `signBlob`, or Cloud Tasks without an emulator host) from a developer workstation or CI runner that holds ambient ADC would hit real GCP if not blocked by environment assertions and isolated non-privileged identities. Keep fail-closed project-ID guards and never execute non-emulated GCP clients inside emulator test suites.

---

## 3. Local Storage Rules Verification (`E4`) & Bugs Caught

Enabling the Firebase Storage Emulator (`127.0.0.1:9199`) exposed **two important real behaviors** during hardening:

1. **Real Storage Rules Immutability Bug Caught & Fixed (`/tmp/mk-poc-sandbox/rules/storage.rules`):**
   - Initially, `storage.rules` relied solely on `allow update, delete: if false;` to block overwrites.
   - **Finding:** Both Cloud Storage for Firebase and the Storage Emulator (`StorageLayer.uploadObject` in `firebase-tools`) evaluate `uploadBytes(...)` against `allow create` (passing existing object metadata as `resource != null`), whereas `allow update` governs metadata `PATCH` (`updateMetadata`) only. Without `resource == null` inside `allow create`, an active submitter could overwrite an already-uploaded proof object!
   - **Fix Applied:** Added `resource == null` to `allow create` in `/tmp/mk-poc-sandbox/rules/storage.rules` and added assertions verifying **both** `uploadBytes` overwrite denial and `updateMetadata` denial alongside `deleteObject` denial.

2. **Storage Emulator Single-`_projectId` Cross-Service Constraint (`E4` + `E4b`):**
   - **Finding:** `firebase-tools` (`StorageLayer` + `StorageRulesRuntime.fetchFirestoreDocument`) binds Storage Rules cross-service `firestore.exists(...)` / `firestore.get(...)` lookups to the emulator startup `--project` ID (`this._projectId`), rather than deriving project ID from the target bucket name.
   - **Verification Design:**
     - **Pass 1 (`--project demo-mk-bldg-1`):** `e4-storage-rules.test.ts` verifies Building 1 Storage Rules against Building 1 Firestore (`demo-mk-bldg-1`) and confirms an active Building 2 owner (`u_bldg2_only_01` owning `sub_storage_owner_01` in `demo-mk-bldg-2` Firestore only) is denied (`403 storage/unauthorized`) reading or uploading to Building 1 Storage.
     - **Pass 2 (`--project demo-mk-bldg-2`):** `e4-bldg2-storage.bldg2.test.ts` starts a dedicated Building 2 Storage+Firestore+Auth emulator instance and proves the symmetric reverse case: `u_bldg2_only_01` succeeds on Building 2 Storage while `u_owner_01` (active only in Building 1) is denied (`403 storage/unauthorized`).

---

## 4. Workspace Isolation & File Integrity Proof (`/app/applet/`)

### 4.1 Pre-Execution vs. Post-Execution `sha256sum` Comparison
All 10 pre-existing source, dependency, lockfile, and runtime configuration files in `/app/applet/` are **100% byte-for-byte identical** before and after Phase 0.1.5 execution:

| File in `/app/applet/` | Pre-Execution SHA-256 | Post-Execution SHA-256 | Match |
|---|---|---|---|
| `package.json` | `1dde28eccd794865b44b8aa7918594f5eff1371e33238c9a3f94c713a1e4fe6e` | `1dde28eccd794865b44b8aa7918594f5eff1371e33238c9a3f94c713a1e4fe6e` | **EXACT** |
| `bun.lock` | `2bcb6475a26bc50cfcbf8129e98fc1b0f0208f5c06f40a46a125a95edbc1d86b` | `2bcb6475a26bc50cfcbf8129e98fc1b0f0208f5c06f40a46a125a95edbc1d86b` | **EXACT** |
| `tsconfig.json` | `cbc914147cc208c35cb5f6d405f0f0bc3c1c76ae76bf45bbc4f588b924492d2a` | `cbc914147cc208c35cb5f6d405f0f0bc3c1c76ae76bf45bbc4f588b924492d2a` | **EXACT** |
| `vite.config.ts` | `5c317b39e41ca016ab32286f970e72d6a20a8df2f7db81ac61e661a7d3e4760d` | `5c317b39e41ca016ab32286f970e72d6a20a8df2f7db81ac61e661a7d3e4760d` | **EXACT** |
| `index.html` | `ce81120a744e4a591a80cabcac0f31373e34598ebc6e264798ba238f7503b11a` | `ce81120a744e4a591a80cabcac0f31373e34598ebc6e264798ba238f7503b11a` | **EXACT** |
| `metadata.json` | `eef286e56b9aeff4edc0221fd2ee252874fd1d8e5ea79e83c3c04026ba55b5b2` | `eef286e56b9aeff4edc0221fd2ee252874fd1d8e5ea79e83c3c04026ba55b5b2` | **EXACT** |
| `.env.example` | `b6d12c728de0aac8b0bc6239e53aa8088c1431bcb4f9a3d61e5e8a2df1c7c400` | `b6d12c728de0aac8b0bc6239e53aa8088c1431bcb4f9a3d61e5e8a2df1c7c400` | **EXACT** |
| `src/App.tsx` | `26753d3d5863cc8285d5ae26507f492ff9476602b293abbc71aa8f3c61006137` | `26753d3d5863cc8285d5ae26507f492ff9476602b293abbc71aa8f3c61006137` | **EXACT** |
| `src/index.css` | `42070e0b45bb201b2b838a52aaaa6e965f964e0b542d97f1fe517fe59c4b75a8` | `42070e0b45bb201b2b838a52aaaa6e965f964e0b542d97f1fe517fe59c4b75a8` | **EXACT** |
| `src/main.tsx` | `30d02ee59cb6576973dea4368093b2dcae692a40668f288fdbc66a114873fcd3` | `30d02ee59cb6576973dea4368093b2dcae692a40668f288fdbc66a114873fcd3` | **EXACT** |

*(Note: An initial `firestore-debug.log` emitted into `/app/applet/` before `run-in-sandbox.mjs` was added was moved to `/tmp/mk-poc-sandbox/firestore-debug-hardening-initial.log`, leaving `/app/applet/` completely clean outside `docs/engineering/`.)*

### 4.2 Sandbox File Inventory Added/Updated in Phase 0.1.5 (`/tmp/mk-poc-sandbox/`)
- **Modified:**
  - `/tmp/mk-poc-sandbox/rules/storage.rules` (cross-service Firestore active-member/submission-owner/role enforcement, `resource == null` immutability, strict MIME & `<= 5 MiB` bounds)
  - `/tmp/mk-poc-sandbox/functions/src/index.ts` & rebuilt `functions/lib/index.js` (`assertEmulatorEnvironment()` fail-closed guard)
  - `/tmp/mk-poc-sandbox/emulator-tests/helpers.ts` (`assertEmulatorSafety` loopback + `demo-` guard, `createStorageAndFirestoreTestEnv`)
  - `/tmp/mk-poc-sandbox/emulator-tests/e2-blaze-functions.test.ts` (added different-key `Promise.allSettled` race test & non-demo safety guard negative test)
  - `/tmp/mk-poc-sandbox/scripts/run-emulators.sh`, `/tmp/mk-poc-sandbox/vitest.config.ts`, `/tmp/mk-poc-sandbox/package.json`
- **Created:**
  - `/tmp/mk-poc-sandbox/emulator-tests/e4-storage-rules.test.ts`
  - `/tmp/mk-poc-sandbox/emulator-tests/e4-bldg2-storage.bldg2.test.ts`
  - `/tmp/mk-poc-sandbox/vitest.bldg2.config.ts`
  - `/tmp/mk-poc-sandbox/scripts/run-in-sandbox.mjs`
  - `/tmp/mk-poc-sandbox/emulator-hardening-run.log`, `/tmp/mk-poc-sandbox/emulator-hardening-final.log`, `/tmp/mk-poc-sandbox/firestore-debug-hardening-initial.log` (all Phase 0.1.4 artifacts, `emulator-run.log`, lockfiles, and `.jdk/` preserved intact).

### 4.3 Live-Cloud & Credential Non-Execution Confirmation
- Zero `gcloud`, `firebase deploy`, or live Firebase/GCP API commands were executed.
- Zero real Firebase or GCP projects were created or modified, zero paid operations occurred, and zero credentials or service account JSON files were accessed or generated.
- Unexecuted `/tmp/mk-poc-sandbox/live-harness/` templates were left untouched.
