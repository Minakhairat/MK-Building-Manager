# MK Building Manager — Phase 0.1.5 Local Hardened Test Results (`E1`–`E4` & `E4b`)

**Document Status:** Actual Local Hardened Execution Record  
**Phase 1 Application Build Gate:** **BLOCKED**  
**Live Cloud PoC Gate (`L1`–`L6`):** **READY FOR CONTROLLED OWNER AUTHORIZATION** *(Not Executed in Phase 0.1.5)*  

---

## 1. Execution Command & Tool Versions

- **Command Executed:**
  ```sh
  bash -o pipefail -c '/tmp/mk-poc-sandbox/scripts/run-emulators.sh 2>&1 | tee /tmp/mk-poc-sandbox/emulator-hardening-final.log'
  ```
  Internally builds `functions/` and executes two isolated emulator runs in `cwd: /tmp/mk-poc-sandbox`:
  1. **Pass 1 (`demo-mk-bldg-1`):** `firebase --config /tmp/mk-poc-sandbox/firebase.json emulators:exec --project demo-mk-bldg-1 --only auth,firestore,functions,storage "npm --prefix /tmp/mk-poc-sandbox test"` (`E1`–`E4`)
  2. **Pass 2 (`demo-mk-bldg-2`):** `firebase --config /tmp/mk-poc-sandbox/firebase.json emulators:exec --project demo-mk-bldg-2 --only auth,firestore,storage "npm --prefix /tmp/mk-poc-sandbox run test:e4:bldg2"` (`E4b`)
- **Tool Versions:** Node `v22.23.5`, npm `10.9.9`, `firebase-tools` `15.37.0`, OpenJDK `21.0.13.1+2` (`/tmp/mk-poc-sandbox/.jdk`), Firestore Emulator `v1.22.0`, Cloud Storage Rules Runtime `v1.1.3`, Vitest `3.2.7`, `@firebase/rules-unit-testing` `4.0.1`, `firebase` `11.10.0`, `firebase-admin` `13.10.0`, `firebase-functions` `6.6.0`.

---

## 2. Iterative Findings Caught During Hardening Runs

1. **Initial Hardening Run (`emulator-hardening-run.log` — 15/17 passed, 2 failed):**
   - `E4` failed (`403 storage/unauthorized`) because `e4-storage-rules.test.ts` seeded `demo-mk-bldg-1-e4` while `StorageEmulator` hard-binds cross-service `firestore.get()` calls to startup `--project demo-mk-bldg-1`. Fixed by aligning Building 1 Storage tests with `demo-mk-bldg-1` and adding dedicated Pass 2 (`demo-mk-bldg-2`) for symmetric cross-building verification.
2. **Second Hardening Run (16/17 passed, 1 failed — Real Rules Vulnerability Caught):**
   - `E4` caught that `uploadBytes` on an existing path evaluates `allow create` with `resource != null` rather than `allow update`, allowing an owner to overwrite their already-uploaded receipt.
   - **Fix Verified:** Added `resource == null` to `allow create` in `/tmp/mk-poc-sandbox/rules/storage.rules` and verified denial of `uploadBytes` overwrites, `updateMetadata`, and `deleteObject`.

---

## 3. Final Verified Run Results (`exit code 0`)

- **Pass 1 (`demo-mk-bldg-1`, `E1`–`E4`):** `Test Files: 4 passed (4)` | `Tests: 17 passed (17)` | Duration: `37.84s` | Exit Code: `0`
- **Pass 2 (`demo-mk-bldg-2`, `E4b`):** `Test Files: 1 passed (1)` | `Tests: 1 passed (1)` | Duration: `6.14s` | Exit Code: `0`
- **Combined Totals:** **5/5 Test Files PASSED**, **18/18 Tests PASSED**, **0 failed**, **0 skipped**.
- **Full Raw Log Paths:** `/tmp/mk-poc-sandbox/emulator-hardening-final.log` *(and prior `/tmp/mk-poc-sandbox/emulator-hardening-run.log`, `/tmp/mk-poc-sandbox/emulator-run.log` preserved)*.

| Suite | Test Case | Result | Duration | Exact Security & Domain Assertions Verified |
|---|---|---|---|---|
| **E1** | `denies client writes to ALL posted financial collections & auditLogs across ALL roles` | **PASS** | `1766ms` | All 5 roles denied (`PERMISSION_DENIED`) across all 12 posted financial collections + `/auditLogs` under `firestore.spark.rules`. |
| **E1** | `allows valid bounded (<=3) reference_only paymentSubmission create by active owner` | **PASS** | `193ms` | 2-unit owned `reference_only` submission creation permitted. |
| **E1** | `rejects all malformed, forged, multi-unit index-[1] bypass, float, duplicate, and oversized paymentSubmissions` | **PASS** | `442ms` | Empty, missing fields, duplicate `unitId`, float/negative, sum mismatch, unauthorized `unitAllocations[1]`, 4-unit client payload, `storage_object` on Spark, forged `approved` status, and `update`/`delete` all denied. |
| **E2** | `denies direct client SDK writes by treasurer and super_owner to posted financial collections` | **PASS** | `1268ms` | Direct writes to `/payments`, `/ledgerEntries`, `/counters`, `/assessments` denied for all client roles under `firestore.blaze.rules`. |
| **E2** | `denies residents (owner/tenant) from calling privileged financial Cloud Functions` | **PASS** | `10948ms` | `owner` and `tenant` rejected (`permission-denied`) on `generateAssessmentRun`, `approvePaymentSubmission`, `reverseTransaction`. |
| **E2** | `executes 50-unit Hamilton assessment atomically and stays idempotent on repeat key` | **PASS** | `450ms` | 50 irregular-area units summed identically to `1000001` minor units; repeat call with same `idempotencyKey` stayed idempotent. |
| **E2** | `validates multi-unit (>3) submissions server-side and rejects all malformed/duplicate/reordered/unauthorized/oversized payloads` | **PASS** | `4041ms` | Rejected malformed/duplicate/reordered/unauthorized/51-unit payloads; approved 4-unit server-validated submission. |
| **E2** | `enforces concurrent approval idempotency, rejects re-approval with new key, supports reversals, and maintains zero Trial Balance diff` | **PASS** | `3543ms` | Same-key concurrent `Promise.all` posted once; `2100` advance credit posted; sequential re-approval rejected; `Unit_A1` reversed cleanly; full Trial Balance diff `=== 0`. |
| **E2** | `enforces concurrent approval race protection when two different idempotencyKeys race via Promise.allSettled` | **PASS** | `584ms` | **NEW:** Concurrent `Promise.allSettled` race with `idem_race_diff_A` & `idem_race_diff_B`: 1 fulfilled, 1 rejected (`functions/failed-precondition`, `"terminal status: approved"`), 1 `/payments`, 1 `/ledgerEntries`, `+1` receipt counter, 1 `/auditLogs`, 1 `/idempotencyKeys` doc, Trial Balance diff `=== 0`. |
| **E2** | `rejects non-demo project IDs and enforces fail-closed emulator safety guard` | **PASS** | `2ms` | **NEW:** `assertEmulatorSafety()` threw `SAFETY ABORT` on `mk-production-building-01` and `random-gcp-project`. |
| **E3** | `blocks tenant from reading ownerObligations, ownerships, financialAccounts, and owner_only unitCharges` | **PASS** | `225ms` | Tenant blocked from owner/building financial docs; allowed on `occupant_payable` charge. |
| **E3** | `blocks revoked member and cross-building unauthorized member` | **PASS** | `101ms` | Revoked member and outside-building user denied (`PERMISSION_DENIED`). |
| **E3** | `detects live revocation via /members/{uid} listener, breaks updated unit onSnapshot, denies reads immediately, and leaves Building 2 unaffected` | **PASS** | `393ms` | Revocation pushed immediately via `/members/{uid}`, broke updated `units/Unit_A1` listener (`permission-denied`), left Building 2 readable. |
| **E4** | `allows authorized owner to upload permitted MIME types (webp/jpeg/png/pdf) up to 5 MiB and allows submitter/treasurer/auditor reads` | **PASS** | `1315ms` | **NEW:** Active submitter uploaded `webp`/`jpeg`/`png`/`pdf` + exact `5 MiB` file; reads permitted for submitter, treasurer, and auditor. |
| **E4** | `rejects SVG, HTML, JS, spoofed MIME types, empty files, and uploads exceeding 5 MiB` | **PASS** | `758ms` | **NEW:** Denied `image/svg+xml`, `text/html`, `application/javascript`, `image/jpeg+html`, `0`-byte upload, and `5 MiB + 1 byte`. |
| **E4** | `denies unauthorized within-building reads/writes, revoked members, overwrites/deletes, missing submissions, and arbitrary paths` | **PASS** | `617ms` | **NEW:** Denied unauthenticated, tenant, other owner, revoked member, `uploadBytes` overwrite, `updateMetadata`, `deleteObject`, nonexistent `submissionId`, and arbitrary Storage paths. |
| **E4** | `denies active Building 2 owner from reading or uploading to Building 1 storage` | **PASS** | `97ms` | **NEW:** Active owner of `sub_storage_owner_01` in Building 2 (`demo-mk-bldg-2`) denied (`storage/unauthorized`) on Building 1 (`demo-mk-bldg-1`) Storage. |
| **E4b** | `allows Building 2 owner on Building 2 storage and denies active Building 1 owner` | **PASS** | `921ms` | **NEW:** Dedicated `--project demo-mk-bldg-2` Storage Emulator run confirmed Building 2 owner succeeds on Building 2 Storage while Building 1 owner (`u_owner_01`) is denied (`storage/unauthorized`). |

---

## 4. What Is Proven Locally vs. Unexecuted Live Cloud Requirements (`L1`–`L6`)

| Scope | Status | Covered vs. Remaining Unproven Realities |
|---|---|---|
| **Local Emulator Suites (`E1`–`E4`, `E4b`)** | **PASS (18/18)** | Spark/Blaze Firestore & Storage Rules, cross-service `firestore.get()` proof ownership, MIME/5 MiB/write-once immutability, Hamilton rounding, same-key & different-key concurrency races, reversals, Trial Balance, tenant/owner isolation, local live revocation. |
| **Live Cloud PoC (`L1`–`L6`)** | **NOT EXECUTED** | Real IAM `iam.serviceAccounts.signBlob` custom-token exchange (`L1`/`L3`), real Spark vs. Blaze Storage bucket provisioning & billing limits (`L2`), real 4-way revocation + `memoryLocalCache()` across iOS Safari/Chrome tab close/crash (`L1`), live Firebase Auth + App Check reCAPTCHA v3 (`L4`), real Artifact Registry image cleanup/quotas (`L5`), and `gcloud firestore export/import` clean-room restore (`L6`). |

---

## 5. Final Pre-Live & Build Gate Verdict

- **Local Evidence Hardening Gate (`E1`–`E4` / `E4b`):** **PASS** (`18/18` tests, exit code `0`, `/app/applet/` SHA-256 verified untouched).
- **Controlled Live Cloud PoC Gate (`L1`–`L6`):** **READY FOR OWNER AUTHORIZATION** (proceed only if/when explicitly approved per `PHASE_0_1_2_OWNER_ACTION_CHECKLIST.md`).
- **Phase 1 Application Build Gate:** **REMAINS BLOCKED** pending Live Cloud PoC (`L1`–`L6`) sign-off.
