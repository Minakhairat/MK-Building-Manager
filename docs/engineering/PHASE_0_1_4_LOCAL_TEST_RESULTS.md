# MK Building Manager — Phase 0.1.4 Local Emulator Test Results (`E1`–`E3`)

**Document Status:** Actual Local Execution Record  
**Phase 1 Application Build Gate:** **BLOCKED**  
**Live Cloud PoC (`L1`–`L6`) Status:** **NOT EXECUTED** (Explicitly excluded from Phase 0.1.4 scope)

---

## 1. Execution Command & Environment Versions

- **Command Executed:**
  ```sh
  /tmp/mk-poc-sandbox/scripts/run-emulators.sh 2>&1 | tee /tmp/mk-poc-sandbox/emulator-run.log
  ```
  *(Internally runs `npm --prefix /tmp/mk-poc-sandbox/functions run build` followed by `firebase --config /tmp/mk-poc-sandbox/firebase.json emulators:exec --project demo-mk-bldg-1 --only auth,firestore,functions "npm --prefix /tmp/mk-poc-sandbox test"` with `JAVA_HOME=/tmp/mk-poc-sandbox/.jdk`.)*
- **Environment:** Node `v22.23.5`, npm `10.9.9`, `firebase-tools` `15.37.0`, Temurin OpenJDK `21.0.13.1+2`, Firestore Emulator `v1.22.0`, Vitest `3.2.7`, `@firebase/rules-unit-testing` `4.0.1`, `firebase` `11.10.0`, `firebase-admin` `13.10.0`, `firebase-functions` `6.6.0`.

---

## 2. Iterative Findings Caught During Local Execution

### Initial Run (5 Failures — Diagnosed & Fixed)
1. **`functions/src/index.ts` `firebase-admin` v13 `FieldValue` Error:** `generateAssessmentRun` failed with `TypeError: Cannot read properties of undefined (reading 'serverTimestamp')` because `firebase-admin@13.10.0` requires modular imports (`firebase-admin/firestore` `FieldValue`, `firebase-admin/app`, `firebase-admin/auth`). Fixed in PoC function harness.
2. **Vitest 5000ms Default Timeout:** Multi-call `E2` `httpsCallable` tests (`6` sequential negative/positive emulator calls + cold start) exceeded Vitest's default 5s timeout. Added `vitest.config.ts` (`testTimeout: 20000`, `hookTimeout: 20000`, `fileParallelism: false`).
3. **Important Firestore `onSnapshot` Architectural Finding (`E3`):** Subscribing *only* to `units/Unit_A1` while flipping referenced `members/u_owner_01.status = 'revoked'` does NOT automatically push a `PERMISSION_DENIED` error to the idle `units/Unit_A1` listener until `units/Unit_A1` itself is modified or re-read—whereas subscribing directly to `members/{uid}` pushes `status === 'revoked'` immediately! Updated `E3` to verify **both** the instant `/members/{uid}` revocation push and immediate `PERMISSION_DENIED` on `units/Unit_A1` re-evaluation/reads. *(Design confirmation for future Phase 1 client lifecycle: Tenant workspaces should subscribe to `/members/{globalUid}` alongside rules checks to trigger instant `terminate()`/`deleteApp()` without waiting for an unrelated unit write.)*

---

## 3. Final Verified Run Results (`exit code 0`)

- **Run Duration:** `29.94s` (`Test Files: 3 passed (3)` | `Tests: 11 passed (11)` | **0 failed**, **0 skipped**)
- **Full Raw Output Log Saved At:** `/tmp/mk-poc-sandbox/emulator-run.log`

| Suite | Test Case | Actual Result | Duration | Exact Security & Domain Assertions Verified |
|---|---|---|---|---|
| **E1** | `denies client writes to ALL posted financial collections & auditLogs across ALL roles` | **PASS** | `1624ms` | `super_owner`, `treasurer`, `owner`, `tenant`, `revoked` all received `PERMISSION_DENIED` on `create`/`update`/`delete` across all 12 collections (`assessments`, `unitCharges`, `ownerObligations`, `payments`, `paymentAllocations`, `unitCredits`, `ownerCredits`, `ledgerEntries`, `counters`, `idempotencyKeys`, `expenses`, `auditLogs`) under `rules/firestore.spark.rules`. |
| **E1** | `allows valid bounded (<=3) reference_only paymentSubmission create by active owner` | **PASS** | `59ms` | 2-unit owned `reference_only` `/paymentSubmissions` creation succeeded. |
| **E1** | `rejects all malformed, forged, multi-unit index-[1] bypass, float, duplicate, and oversized paymentSubmissions` | **PASS** | `304ms` | Empty `unitAllocations: []`, missing `claimedMinor`, duplicate `unitId`, float `10.5`, negative `-100`, sum mismatch, unowned `unitAllocations[1]` (`Unit_B1`), oversized `size() == 4`, `proofMode: 'storage_object'`, forged `status: 'approved'`, and `update`/`delete` ALL received `PERMISSION_DENIED`. |
| **E2** | `denies direct client SDK writes by treasurer and super_owner to posted financial collections` | **PASS** | `1095ms` | `treasurer`, `super_owner`, `owner`, and `tenant` all denied (`PERMISSION_DENIED`) writing directly to `/payments`, `/ledgerEntries`, `/counters`, `/assessments` under `rules/firestore.blaze.rules`. |
| **E2** | `denies residents (owner/tenant) from calling privileged financial Cloud Functions` | **PASS** | `9834ms` | `owner` and `tenant` calls to `generateAssessmentRun`, `approvePaymentSubmission`, `reverseTransaction` rejected with `permission-denied`. |
| **E2** | `executes 50-unit Hamilton assessment atomically and stays idempotent on repeat key` | **PASS** | `401ms` | 50 irregular-area units summed identically to `1000001` minor units (`diff === 0`); repeat invocation with identical `idempotencyKey` returned exact prior result without duplicate posting. |
| **E2** | `validates multi-unit (>3) submissions server-side and rejects all malformed/duplicate/reordered/unauthorized/oversized payloads` | **PASS** | `3552ms` | `submitPaymentSubmission` rejected empty, unexpected extra field, duplicate `unitId`, float, sum mismatch, unauthorized `Unit_B1`, `51`-unit oversized array, and a reordered duplicate 4-unit transfer (`already-exists`); valid **4-unit** submission (`Unit_A1..Unit_A4`) succeeded cleanly. |
| **E2** | `enforces concurrent approval idempotency, rejects re-approval with new key, supports reversals, and maintains zero Trial Balance diff` | **PASS** | `3360ms` | Concurrent `Promise.all` `approvePaymentSubmission` with same `idempotencyKey` posted once (`nextSeq === 5` for 4 receipts, NOT `9`), created `2100` advance credit on `Unit_A4`, rejected sequential re-approval with different `idempotencyKey` (`failed-precondition`), reversed `Unit_A1` payment cleanly, and verified full ledger Trial Balance `totalDebits > 0 && totalDebits - totalCredits === 0`. |
| **E3** | `blocks tenant from reading ownerObligations, ownerships, financialAccounts, and owner_only unitCharges` | **PASS** | `497ms` | `tenant` denied (`PERMISSION_DENIED`) on `ownerObligations`, `ownerships`, `financialAccounts`, and `owner_only` `unitCharges`; allowed on `occupant_payable` `unitCharges` (`chg_occ_b1`). |
| **E3** | `blocks revoked member and cross-building unauthorized member` | **PASS** | `126ms` | `u_revoked_01` denied on `units`/`unitCharges`; non-member `u_stranger_outside_bldg2` denied on `demo-mk-bldg-2-e3`. |
| **E3** | `detects live revocation via /members/{uid} listener, breaks updated unit onSnapshot, denies reads immediately, and leaves Building 2 unaffected` | **PASS** | `287ms` | Flipping `demo-mk-bldg-1-e3/members/u_owner_01.status = 'revoked'` pushed revoked status to `/members` listener, fired `permission-denied` on updated `units/Unit_A1` listener, blocked subsequent reads in Building 1, and left Building 2 (`demo-mk-bldg-2-e3`) fully readable. |

---

## 4. Failed, Skipped, or Blocked Tests Summary

- **Emulator Suites (`E1`–`E3`):** **0 failed, 0 skipped.**
- **Live Cloud Suites (`L1`–`L6` & `live-harness/*`):** **NOT EXECUTED (Blocked by Phase 0.1.4 Scope)** — Local emulator passing evidence proves Rules logic, Cloud Function math, and transaction idempotency ONLY. It does **not** prove cross-project IAM `signBlob`, Spark vs Blaze Storage billing blocks, live `identitytoolkit` token verification, Artifact Registry accumulation, 7-day App Check reCAPTCHA counts, real iOS Safari/Chrome `memoryLocalCache()` behavior, or `gcloud` clean-room backup/restore.

---

## 5. Final Gate Status

- **Phase 1 Application Build:** Remains **BLOCKED**.
- **Main Workspace Integrity:** Confirmed zero modifications to `src/`, `package.json`, `bun.lock`, or runtime configuration.
- **Next Recommended Action:** Review `/tmp/mk-poc-sandbox/` and these reports; if approved, authorize controlled **Live PoC Execution (`L1`–`L6`)** following `PHASE_0_1_2_OWNER_ACTION_CHECKLIST.md` and `PHASE_0_1_3_ACCEPTANCE_MATRIX.md` (and archive/clean `/tmp/mk-poc-sandbox` per Section 5 of `PHASE_0_1_4_POC_PREPARATION_REPORT.md` when finished).
