# MK Building Manager — Phase 0.1.4 Isolated PoC Preparation Report

**Document Status:** Phase 0.1.4 Execution & Isolation Report (Local Emulator Complete; Live Cloud NOT Started)  
**Phase 1 Application Build Gate:** **BLOCKED**  
**PoC Workspace Status:** Prepared and retained at `/tmp/mk-poc-sandbox/` for user review (NOT deleted yet).  
**Next Possible Approval:** Controlled Live PoC Execution (`L1`–`L6`) under `PHASE_0_1_2_OWNER_ACTION_CHECKLIST.md` after reviewing this report and `PHASE_0_1_4_LOCAL_TEST_RESULTS.md`.

---

## 1. Exact Files Created (Strictly Outside `/app/applet/`)

All PoC files were created exclusively inside `/tmp/mk-poc-sandbox/`:

### 1.1 Root PoC Configuration & Tooling
- `/tmp/mk-poc-sandbox/package.json` — Isolated test dependencies (`vitest`, `@firebase/rules-unit-testing`, `firebase`, `firebase-admin`, `express`, `dotenv`, `tsx`, `typescript`).
- `/tmp/mk-poc-sandbox/package-lock.json` — Isolated lockfile (never merged into workspace `bun.lock` or `package.json`).
- `/tmp/mk-poc-sandbox/tsconfig.json` — Strict TypeScript config scoped to `/tmp/mk-poc-sandbox/`.
- `/tmp/mk-poc-sandbox/vitest.config.ts` — Sequential test execution (`fileParallelism: false`, `testTimeout: 20000`, `hookTimeout: 20000`).
- `/tmp/mk-poc-sandbox/firebase.json` — Local Firebase Emulator Suite configuration.
- `/tmp/mk-poc-sandbox/.firebaserc.example` — Demo-only project alias template (`demo-mk-hub-poc`, `demo-mk-bldg-1`, `demo-mk-bldg-2`).
- `/tmp/mk-poc-sandbox/.jdk/` — Isolated portable Eclipse Temurin OpenJDK `21.0.13.1+2` JRE (required because host environment had no `java` binary installed; avoids any OS-level runtime modification).

### 1.2 Security Rules (`/tmp/mk-poc-sandbox/rules/`)
- `/tmp/mk-poc-sandbox/rules/firestore.spark.rules` — Spark non-production lockout (`allow write: if false` on all 12 posted financial collections + `/auditLogs`, plus bounded `<= 3` `reference_only` `/paymentSubmissions` validation within Firestore's 10-call ceiling).
- `/tmp/mk-poc-sandbox/rules/firestore.blaze.rules` — Blaze production lockout (`allow write: if false` on all posted financial collections + `/auditLogs`, tenant/owner RBAC isolation, bounded `<= 3` direct submission check).
- `/tmp/mk-poc-sandbox/rules/storage.rules` — 5 MiB limit + MIME allowlist (`jpeg`/`png`/`webp`/`pdf`), blocking `.svg`/`.html`.

### 1.3 Minimal Disposable Cloud Functions (`/tmp/mk-poc-sandbox/functions/`)
- `/tmp/mk-poc-sandbox/functions/package.json` & `package-lock.json` & `tsconfig.json`
- `/tmp/mk-poc-sandbox/functions/src/index.ts` & compiled `functions/lib/index.js`:
  - `generateAssessmentRun` (50-unit `BigInt` Hamilton rounding, double-entry `1200`/`4010`, `idempotencyKeys`)
  - `submitPaymentSubmission` (authoritative trusted validation for `1..50` `unitAllocations`: empty, malformed, extra fields, duplicate `unitId`, canonical sorting/digest duplicate check, safe integer & precision check, sum equality, `/unitAccess` verification)
  - `approvePaymentSubmission` (Finance Admin RBAC, transactional `idempotencyKeys`, strict terminal-status guard rejecting duplicate approvals even with new keys, gapless `RCP-2026-*` counter, partial payment + `2100` advance credit, double-entry `1020`/`1200`/`2100`, `/auditLogs`)
  - `reverseTransaction` (compensating negative ledger entry, charge reopening, `reversalStatus: 'reversed'`)
  - `exchangePlatformToken` (non-executed placeholder for `L1`/`L3`) & `revokeTenantUserAuth`

### 1.4 Fixtures, Automated Suites & Scripts
- `/tmp/mk-poc-sandbox/fixtures/seed-emulator.ts` & `l6-restore-seed.ts`
- `/tmp/mk-poc-sandbox/emulator-tests/helpers.ts` (enforces `projectId.startsWith('demo-')` safety check)
- `/tmp/mk-poc-sandbox/emulator-tests/e1-spark-lockout.test.ts`
- `/tmp/mk-poc-sandbox/emulator-tests/e2-blaze-functions.test.ts`
- `/tmp/mk-poc-sandbox/emulator-tests/e3-isolation-revocation.test.ts`
- `/tmp/mk-poc-sandbox/scripts/run-emulators.sh`, `archive-poc.sh`, `cleanup-poc.sh`
- `/tmp/mk-poc-sandbox/emulator-run.log` & `firestore-debug.log` (captured local run outputs)

### 1.5 Non-Executed Live Harness Templates (`/tmp/mk-poc-sandbox/live-harness/`)
- `bff-server.ts`, `Dockerfile`, `l1-replay-check.sh`, `l4-unattested-check.sh`, `l6-restore-verifier.ts`, and `pwa-client/` (`package.json`, `vite.config.ts`, `index.html`, `src/main.tsx`). *(Created strictly as uninstalled/non-deployed templates matching `PHASE_0_1_3_ISOLATED_POC_DESIGN.md`; zero `live-harness/` dependencies were installed and zero cloud commands were run.)*

---

## 2. Isolation Verification

- **Separate Filesystem Path:** `/tmp/mk-poc-sandbox` sits completely outside `/app/applet/`.
- **Application Source & Runtime Untouched:** Verified via `ls -la /app/applet /app/applet/src`:
  - `src/` (`App.tsx`, `index.css`, `main.tsx`), `package.json`, `bun.lock`, `tsconfig.json`, `vite.config.ts`, `index.html`, `metadata.json`, `.env.example`, and `node_modules/` retain original pre-Phase-0.1.4 timestamps (`Dec 4 18:45`) with zero edits.
  - Note: Firebase CLI initially wrote `firestore-debug.log` into `/app/applet/`; it was immediately moved to `/tmp/mk-poc-sandbox/firestore-debug.log` leaving `/app/applet/` clean.
  - Note: An initial `npm install` attempt without `--prefix` aborted cleanly with `ERESOLVE` before writing anything when `run_command` resolved CWD to `/app/applet`; all dependencies were subsequently installed exclusively via `npm --prefix /tmp/mk-poc-sandbox` and `npm --prefix /tmp/mk-poc-sandbox/functions`.
- **Zero Application Imports:** No PoC file imports anything from `/app/applet/src`.

---

## 3. Dependency Versions & Lockfile Locations

- **Lockfiles:** `/tmp/mk-poc-sandbox/package-lock.json` and `/tmp/mk-poc-sandbox/functions/package-lock.json` (plus `~/.cache/firebase/emulators/cloud-firestore-emulator-v1.22.0.jar`).
- **Host / Isolated Tool Versions:**
  - Node.js: `v22.23.5` | npm: `10.9.9` | `firebase-tools`: `15.37.0`
  - Isolated OpenJDK: Eclipse Temurin JRE `21.0.13.1+2` (`/tmp/mk-poc-sandbox/.jdk`)
  - Firestore Emulator JAR: `cloud-firestore-emulator-v1.22.0.jar`
- **Installed PoC Package Versions:**
  - `vitest`: `3.2.7`
  - `@firebase/rules-unit-testing`: `4.0.1`
  - `firebase`: `11.10.0`
  - `firebase-admin`: `13.10.0` (both sandbox root & functions)
  - `firebase-functions`: `6.6.0`

---

## 4. Emulator Configuration (`/tmp/mk-poc-sandbox/firebase.json`)

- **Auth Emulator:** `127.0.0.1:9099`
- **Firestore Emulator:** `127.0.0.1:8080`
- **Functions Emulator:** `127.0.0.1:5001`
- **Storage Emulator:** `127.0.0.1:9199` (configured in `firebase.json`; not started during `E1`–`E3` since Storage tests belong to Live `L2`)
- **Emulator UI:** disabled (`enabled: false`, port `4000`)
- **`singleProjectMode`:** `false` (enables isolated multi-building project namespaces `demo-mk-bldg-1-e1`, `demo-mk-bldg-1`, `demo-mk-bldg-1-e3`, `demo-mk-bldg-2-e3`)
- **Demo Project Guard:** Executed strictly with `--project demo-mk-bldg-1` and asserted via `assertEmulatorSafety()` (`projectId.startsWith('demo-')`).

---

## 5. Archiving & Cleanup Instructions

*(The workspace `/tmp/mk-poc-sandbox` has been intentionally preserved for your inspection.)*
1. **Archive sources and test logs before deleting:**
   ```sh
   /tmp/mk-poc-sandbox/scripts/archive-poc.sh
   ```
   *(Creates `/tmp/mk-poc-sandbox-archive-YYYYMMDD-HHMMSS.tar.gz` excluding heavy `node_modules/`, `.jdk/`, and `functions/lib/`.)*
2. **Delete PoC workspace after review:**
   ```sh
   /tmp/mk-poc-sandbox/scripts/cleanup-poc.sh
   ```
   *(Optional: remove cached emulator binary via `rm -rf ~/.cache/firebase/emulators` if desired.)*

---

## 6. Unexpected External Access or Billing Risks

- **Zero Paid Cloud Operations Executed:** Zero GCP projects were created, zero `gcloud` / `firebase deploy` commands were executed, and `$0.00` cloud billing occurred.
- **Expected Outbound Tooling Downloads (Non-Cloud-Project):** Installing PoC tooling fetched npm packages from `registry.npmjs.org`, Temurin 21 JRE from `api.adoptium.net`, and `cloud-firestore-emulator-v1.22.0.jar` via `firebase setup:emulators:firestore` into local disk only.
- **ADC Environment Warning Observed in Emulator Log:** Firebase Functions Emulator logged `⚠ functions: Application Default Credentials detected. Non-emulated services will access production using these credentials. Be careful!`. Verified by explicit inspection that every Firestore/Auth/Functions client and Admin call targeted `127.0.0.1` emulator ports with `demo-mk-*` project IDs only, touching zero non-emulated services.
