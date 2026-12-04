# MK Building Manager — Phase 0.1.7 Final Pre-Live Acceptance Matrix (`L1`–`L6`)

**Document Status:** Phase 0.1.7 Reconciled Pre-Live Acceptance Gate (**NOT YET EXECUTED**)  
**Local Precondition Status:** Emulator Suites `E1`–`E4` & `E4b` **PASSED (`18/18`)**  
**Live Cloud PoC (`L1`–`L6`) Status:** **NOT AUTHORIZED** (Awaiting Owner Sign-Off in `PHASE_0_1_6_OWNER_APPROVAL_FORM.md`)  
**Phase 1 Application Build Gate:** **BLOCKED**  

---

## 1. Reconciled Live Pre-Execution Gate Rules

1. **No Live Claim Without Live Evidence:** Local emulator passes (`E1`–`E4`/`E4b`) do NOT satisfy any `L1`–`L6` criterion.
2. **Mandatory `L1` Revocation Architecture (Reconciled with `E3`):** Because an idle Firestore `onSnapshot` on another collection (`units/*`) does **not** automatically fire `PERMISSION_DENIED` when `/members/{uid}` updates, the live client **must** maintain a direct `onSnapshot` listener on `/members/{uid}` to detect `status === 'revoked'` immediately and run full session/listener/RAM cleanup.
3. **Mandatory `L4` Anti-Bypass Rule:** Zero debug tokens allowed in code or Firebase Console; actual reCAPTCHA Enterprise assessments must be **measured** (never assumed), and the `10,000/mo` account-wide free tier remains an explicit billing risk.
4. **Mandatory `L5` Physical iOS Gate:** A simulator or desktop browser does **not** satisfy `L5`. If a physical iOS Safari device is unavailable, `L5` iOS checks are marked **`BLOCKED`** and progression to `L6` is **PROHIBITED**.
5. **Mandatory `L6` Cutover Blocker:** Hub `buildings/{bId}.tenantProjectId` MUST NOT be switched to `mk-tenant-restore-poc` unless **all 9** restore integrity & IAM non-leakage checks pass 100%.

---

## 2. Final Reconciled `L1`–`L6` Acceptance Matrix

### `L1` — Cross-Project `signBlob` Identity, Membership Revocation & Session Termination
| Field | Reconciled Acceptance Specification |
|---|---|
| **Projects / Roles** | `mk-hub-poc` (`P`), `mk-tenant-spark-poc` (`Owner A` — **$0.00 no billing**), `mk-tenant-blaze-poc` (`Owner B`), residents `U1`, `U2`. |
| **Mandatory Pass Criteria** | 1. `signBlob` mints `CT_1` (Spark) & `CT_2` (Blaze) via zero-role `mk-auth-signer` (or records exact Spark failure & executes pre-authorized fallback branch without adding billing to Spark).<br>2. `Tenant1.uid === Tenant2.uid === Platform.uid === U1`; `ID-04` role isolation (`owner` Spark vs restricted `tenant` Blaze) enforced.<br>3. **Reconciled `L1-REV-1` End-to-End Sequence:** Client holds open `/members/{U1}` subscription + `units/*` listener using `memoryLocalCache()`. Owner A flips `mk-tenant-spark-poc/members/U1.status = 'revoked'` (IAM intact). Client **must**: (a) detect `status === 'revoked'` via `/members/{U1}` listener, (b) terminate user session & unsubscribe **all** active listeners, (c) run `terminate(tenantDb)` + `deleteApp(tenantApp)` RAM-only cleanup & clear Tier-2 drafts, (d) verify **new Firestore and Storage requests** return `PERMISSION_DENIED` / `403`, and (e) verify `U2` in Spark AND `U1` in Blaze remain unaffected.<br>4. **`L1-REV-2..4` & `L1-REPLAY-1..2`:** Blaze `revokeRefreshTokens(U1)` rejects `verifyIdToken(..., true)`; removing `TokenCreator` (`L1-REV-3`) & deleting `mk-auth-signer` (`L1-REV-4`) stop new mints without corrupting data; expired `CT_1`, post-revocation `CT_1`, `CT_1 -> Tenant2`, `Tenant1 ID -> Tenant2 REST`, `Platform ID -> Tenant2 REST` ALL rejected. |
| **Evidence Required** | Redacted `get-iam-policy` outputs before/after `L1-REV-1`/`L1-REV-3`, decoded JWT claims (no signatures), `/members/{uid}` revocation detection + listener teardown log + post-revocation Firestore & Storage denial logs, `U2`/Blaze unaffected proof, `curl` `401`/`403` outputs. |
| **Stop / Fail Condition** | Any cross-tenant replay succeeds, `L1-REV-1` fails to terminate listeners/RAM cache or breaks `U2`/Blaze, or Owner A attaches billing to Spark. |

### `L2` — Spark vs. Blaze Cloud Storage Provisioning, Live Rules & Regional Billing
| Field | Reconciled Acceptance Specification |
|---|---|
| **Projects / Roles** | `mk-tenant-spark-poc` (`Owner A`), `mk-tenant-blaze-poc` (`Owner B`, `europe-west3` or `me-central1`). |
| **Mandatory Pass Criteria** | 1. Spark Storage provisioning fails (`402/403`); Spark `proofMode: 'reference_only'` submission succeeds.<br>2. Blaze bucket verified via `gcloud storage buckets describe` strictly in `EUROPE-WEST3` or `ME-CENTRAL1` (never silent `US`).<br>3. Live hardened `storage.rules` (active member + submission ownership + role reads + `resource == null` immutability + MIME `jpeg/png/webp/pdf` + `<= 5 MiB`) permits valid WebP/PDF uploads and denies `.svg`, `.html`, `>5 MiB`, overwrites, `updateMetadata`, `deleteObject`, unauthorized residents, and `U_revoked`.<br>4. After 24–48h, `Owner B` verifies real byte-1 regional Storage SKUs in Billing Cost Table. |
| **Evidence Required** | Spark `402/403` capture, `gcloud storage buckets describe` output, positive/negative HTTP trace logs, masked 24–48h Billing SKU screenshot. |
| **Stop / Fail Condition** | Bucket created in `US`, any negative upload/overwrite succeeds, or Spark accepts billing/Storage. |

### `L3` — Blaze Cloud Functions v2, Sovereign Auth Parity & Artifact Registry Controls
| Field | Reconciled Acceptance Specification |
|---|---|
| **Projects / Roles** | `mk-tenant-blaze-poc` (`Owner B`), `U_super`, `U_treas`, `U1`, `U2`. |
| **Mandatory Pass Criteria** | 1. Live `firestore.blaze.rules` blocks direct client writes (`PERMISSION_DENIED`) across all posted financial collections even for `treasurer`/`super_owner`.<br>2. Live Blaze Functions v2 (`generateAssessmentRun`, `submitPaymentSubmission`, `approvePaymentSubmission`, `reverseTransaction`, `revokeTenantUserAuth`, live `exchangePlatformToken`) reject residents (`permission-denied`), enforce Hamilton rounding, maintain `Sum(debits) === Sum(credits)`, enforce concurrency idempotency, and prove Sovereign `exchangePlatformToken` custom-token parity.<br>3. After 3 redeployments, `gcf-artifacts` cleanup policy (`keep-most-recent-versions: 2`/untagged purge) reduces image footprint cleanly; `Owner B` documents exact image sizes vs billing-account `0.5 GiB` limit and inspects Cloud Build/AR SKUs. |
| **Evidence Required** | Live Function logs, client bypass `PERMISSION_DENIED` log, `gcloud artifacts docker images list` before/after cleanup, cleanup policy config, masked Billing SKU screenshot. |
| **Stop / Fail Condition** | Any client write bypasses rules, duplicate posting occurs, Trial Balance != 0, or Artifact Registry grows unmanaged past budget cap. |

### `L4` — Live Firebase Auth & App Check 7-Day TTL Enforcement & Quota Telemetry
| Field | Reconciled Acceptance Specification |
|---|---|
| **Projects / Roles** | `mk-hub-poc` (`P`) + `mk-tenant-blaze-poc` (`Owner B`) on real HTTPS origin (**NO debug tokens**). |
| **Mandatory Pass Criteria** | 1. **Debug-Token Prohibition Verified:** Zero debug tokens configured in client code AND Firebase Console App Check debug-token list verified empty (`0` tokens).<br>2. **Lifecycle & Enforcement Telemetry Recorded:** Explicitly capture and record (a) initial App Check token issuance, (b) token refresh behavior (~50% TTL / new-session issuance) & expiry handling, (c) `500` attested authenticated Firebase Auth + Firestore/Storage operations succeeding, and (d) unattested & tampered-header `curl` REST rejections (`401`/`PERMISSION_DENIED`).<br>3. **Measured Quota Verification:** Actual reCAPTCHA Enterprise assessment count is **measured** directly from GCP Metrics (never assumed); expected `1 <= count <= 5` (noting `0` alone is neither accepted as proof nor treated as sole debug-token proof). Explicitly log remaining monthly `10,000` billing-account quota headroom. |
| **Evidence Required** | Firebase Console empty debug-token screenshot, App Check `604800s` TTL & enforcement screenshot, token issuance/refresh trace, `curl` rejection logs, reCAPTCHA Enterprise metrics screenshot showing measured non-zero minimal count. |
| **Stop / Fail Condition** | Any debug token present, unattested request returns `200 OK`, or measured reCAPTCHA count spikes (`> 20` for 2 test sessions), risking `10,000/mo` account quota exhaustion. |

### `L5` — Shared-Device `memoryLocalCache()`, Chrome & Mandatory Physical iOS Safari PWA
| Field | Reconciled Acceptance Specification |
|---|---|
| **Projects / Roles** | `mk-hub-poc` + `mk-tenant-blaze-poc`; Test Operator with Desktop Chrome + **physical iOS Safari device** (`User A`, `User B`). |
| **Mandatory Pass Criteria** | 1. **Mandatory Physical iOS Device Gate:** Tested on BOTH Desktop Chrome AND **physical iOS Safari** (both Safari tab AND installed Home Screen standalone PWA). Desktop/iOS simulators are **strictly rejected**.<br>2. Zero Tenant Firestore IndexedDB databases and zero Firestore/Storage/`identitytoolkit`/`/v1/*` Workbox `CacheStorage` entries at rest.<br>3. Explicit sign-out (`PWA-01`), abrupt tab close/forced browser kill (`PWA-02a`), and live `/members/UserA` revocation -> `terminate()`/`deleteApp()` (`PWA-02b`) leave zero accessible User A financial records or Tier-2 drafts for User B. *(Documented boundary: does not retroactively erase screenshots/clipboard copies taken prior to revocation/close.)* |
| **Evidence Required** | Chrome DevTools IndexedDB/CacheStorage screenshots, Mac-tethered physical iOS Safari Web Inspector screenshots (tab + standalone PWA), revocation cleanup trace. |
| **Stop / Fail Condition** | Any Tenant Firestore IndexedDB or Workbox API cache hit; cross-user leakage; **OR physical iOS Safari device unavailable -> mark `L5` `BLOCKED` and PROHIBIT starting `L6`.** |

### `L6` — Clean-Room Backup, Cross-Account Restore, Integrity & Hard Cutover Gate
| Field | Reconciled Acceptance Specification |
|---|---|
| **Projects / Roles** | `Owner B` (`mk-tenant-blaze-poc` Source) -> `Owner C` (**3rd distinct Google account**, `mk-tenant-restore-poc` Target), `P` (Hub pointer cutover **ONLY after 100% pass**). |
| **Mandatory Pass Criteria** | 1. Export succeeds cleanly with `planTier: 'free'`/`'canceled'` flags (`l6-restore-seed.ts` dataset + dummy collaborator `roles/viewer` on Source).<br>2. Target `mk-tenant-restore-poc` provisioned fresh by `Owner C` with brand-new `mk-auth-signer` (never importing Source IAM/SAs).<br>3. **9 Mandatory Verification Gates (ALL MUST PASS BEFORE HUB CUTOVER):** (a) 100% document count & SHA-256 `manifest.json` match; (b) Storage object & receipt hash/path integrity; (c) `Sum(debits) === Sum(credits)`; (d) `Sum(unitCharges.remainingMinor) === FinancialAccount(1200)`; (e) `counters.nextSeq > max(receiptSeq)`; (f) Target `get-iam-policy` & `service-accounts list` show **zero** Source collaborator IAM or Source `mk-auth-signer`; (g) active `U1` logs in against Target with matching `globalUid` and reads restored Storage receipts; (h) `U_revoked` is denied (`PERMISSION_DENIED`) on restored Firestore & Storage; (i) **No Hub `buildings/{bId}.tenantProjectId` pointer cutover occurs before checks (a)–(h) pass 100%**. |
| **Evidence Required** | SHA-256 `manifest.json`, `l6-restore-verifier.ts` JSON report (`0` discrepancies), Source vs Target `get-iam-policy` & `service-accounts list` diffs, `U1` success & `U_revoked` denial logs, dry-run cutover block verification. |
| **Stop / Fail Condition** | Any discrepancy across (a)–(i) halts cutover immediately (`FAIL`); do not update Hub pointer. Immediately execute Stage 5 Teardown (`AUTH-TEAR-*`) after archival and verify `$0.00` spend at 72h. |

---

## 3. Final Phase 0.1.7 Pre-Live Gate

**Status:** **`READY FOR OWNER APPROVAL`** *(Live Cloud `L1`–`L6` remain **NOT AUTHORIZED**; Phase 1 remains **BLOCKED**.)*
