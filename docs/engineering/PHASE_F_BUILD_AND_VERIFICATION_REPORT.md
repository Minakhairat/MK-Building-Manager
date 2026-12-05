# PHASE F — PRODUCTION BACKEND, SOVEREIGN OPS, SECURITY RULES & PWA BUILD REPORT
## MK Building Manager (`MK-teck`)

- **Report Date:** 2026-12-05
- **Program Phase:** Phase F — Local Production Backend Implementation, Security Rules, Sovereign Ops Tooling, PWA Compliance & Automated Verification
- **Execution Boundary:** **LOCAL BUILD & AUTOMATED VERIFICATION ONLY — ZERO LIVE CLOUD OPERATIONS EXECUTED**
- **Exit-Gate Decision:**
  - **Local Engineering Build & Automated Verification Gate:** **PASS (`64/64 PASS`, `0 FAIL`, `tsc --noEmit` 0 errors, Vite+PWA build clean, `bash -n` clean)**
  - **Live Cloud PoC (`L1`–`L6`) & Production Cutover Gate:** **NOT RUN / BLOCKED PENDING INDEPENDENT PROJECT-OWNER APPROVALS (`Accounts P, A, B, C`)**

---

## 1. Executive Summary & Non-Self-Certification Notice

All local production-ready engineering artifacts designed in Phase E (`E-01` through `E-10`) have been implemented and verified locally without executing any prohibited cloud, IAM, billing, or deployment action:

1. **PWA Compliance & Offline-Safe App Shell (`ADR-009` / `E-01`):**
   - Configured `vite-plugin-pwa` (`registerType: 'autoUpdate'`, RTL Arabic manifest, relative `./` paths for both preview and GitHub Pages).
   - Generated all brand PNG icons (`apple-touch-icon.png` 180×180, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`) and `icon.svg`.
   - Enforced Workbox **`NetworkOnly`** across all Firebase Auth, Firestore, Storage, Cloud Functions, and Cloud Run endpoints so **zero** tenant financial documents or authentication tokens are cached by the Service Worker.
   - Added install prompt UI (`PWAInstallButton` with iOS Safari modal guide) and `OfflineIndicator` in `Layout.tsx`.
2. **Sovereign Blaze Server-Authoritative Backend & Security Rules (`/firebase/`):**
   - Implemented `firebase/functions/src/core/ledgerCore.ts`: exact integer minor-unit arithmetic (`BigInt` Hamilton allocation with rotating tie-break), balanced double-entry `LedgerEntry` validation, atomic `idempotencyKeys`, monotonic non-reused `counters/receipts_{YYYY}`, deterministic 80-unit chunked saga for `>100`-unit assessments with crash-resume idempotency, multi-unit FIFO payment approval + `AdvanceCredit (2100)` + LIFO cascade reversals, dual-control expense queueing (`approverUid !== createdByUid`), fiscal period closing locks, salted SHA-256 invite redemption, and Layer 1 atomic member revocation.
   - Implemented `firebase/functions/src/index.ts` (Cloud Functions v2): `enforceAppCheck: true`, `maxInstances: 5`, strict `ALLOWED_PWA_ORIGINS` CORS allowlist, fail-closed `verifyIdToken(token, true)` revocation checking, Sovereign Model A tenant-local `exchangePlatformToken` (zero Hub IAM on tenant project), and Hub-verified `redeemMemberInvite`.
   - Authored production `firebase/firestore.blaze.rules`, `firebase/firestore.spark.rules` (non-financial sandbox lock), `firebase/storage.rules` (MIME allowlist excluding SVG/HTML, 5/10/15 MiB caps, immutable uploads, cross-service `firestore.get()` revocation), `firebase/firestore.indexes.json` (10 composite indexes), and `firebase/firebase.json` (HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, strict CSP with `frame-ancestors 'none'`).
3. **Sovereign Owner Ops Tooling, 9-Point Restore Verifier & Client RAM Session Manager:**
   - Authored owner-run Cloud Shell scripts (`ops/mk-tenant-bootstrap.sh`, `ops/mk-tenant-upgrade.sh`, `ops/mk-tenant-teardown.sh`) enforcing exact Project ID checks, least-privilege service accounts, same-region Retention Lock backups, Artifact Registry `keep 2` cleanup policy, and zero Hub IAM grants.
   - Implemented `ops/cleanRoomRestoreVerifier.ts` enforcing all 9 post-restore integrity checks (`E-06` §4), strictly blocking cutover on any count mismatch, canonical SHA-256 tamper, Storage mismatch, Trial Balance drift, `1200`/`2100` sub-ledger drift, stale receipt counter, source IAM/SA leakage, or smoke-check failure.
   - Implemented `src/services/tenantSessionManager.ts` defaulting safely to `'demo'` mode, enforcing `memory_local_cache_only`, disposing all tenant listeners on building switch, and executing Layer 3 immediate revocation teardown.

> **Honest Boundary Statement (Master Directive §1.1–§1.3):**
> Passing all 64 local automated tests, TypeScript checks, shell syntax checks, and production bundle compilation **does NOT certify live Firebase / GCP cloud execution**. Live Cloud PoC drills (`L1`–`L6`) and live deployment remain explicitly classified as **`NOT RUN`** until the independent project owners (`Accounts P, A, B, C`) explicitly authorize and execute their respective project steps.

---

## 2. Automated Verification Summary

| Verification Gate | Command / Tool | Status | Result |
| :--- | :--- | :--- | :--- |
| **Phase C Regression Suite (DEMO)** | `npx tsx tests/phase_c_regression.test.ts` | **PASS** | `26/26 PASS`, `0 FAIL` |
| **Phase D Accounting Suite (DEMO)** | `npx tsx tests/phase_d_accounting.test.ts` | **PASS** | `20/20 PASS`, `0 FAIL` |
| **Phase F Production Backend, Rules, Ops & PWA Suite** | `npx tsx tests/phase_f_production_backend.test.ts` | **PASS** | `18/18 PASS`, `0 FAIL` |
| **Combined Local Automated Tests** | All 3 suites | **PASS** | **`64/64 PASS`, `0 FAIL`** |
| **Ops Shell Script Syntax** | `bash -n ops/mk-tenant-*.sh` | **PASS** | `0` syntax errors across all 3 scripts |
| **TypeScript Static Check** | `lint_applet` (`tsc --noEmit`) | **PASS** | `0` errors |
| **Production Vite + PWA Build** | `compile_applet` (`vite build`) | **PASS** | `dist/manifest.webmanifest` (657B), `dist/sw.js` (2481B), 4 PNG icons + SVG emitted cleanly |
| **Dependency Audit** | `bun audit` | **INFO (0 Critical / 0 High)** | `0 critical`, `0 high`; `4 moderate` build-time-only advisories in `vite-plugin-pwa > workbox-build > glob/minimatch` (not bundled in client runtime or Functions) |
| **Live Cloud PoC (`L1`–`L6`)** | Requires real Hub + Tenant Firebase projects | **NOT RUN** | Blocked awaiting explicit independent owner approvals (`Accounts P, A, B, C`) |

---

## 3. Phase F Test Case Breakdown (`18/18 PASS`)

| Test ID | Verification Scope | Status |
| :--- | :--- | :--- |
| `PF-01` | Balanced double-entry small assessment (`<=100` units), `BigInt` Hamilton allocation, rotating tie-break & idempotent replay | **PASS** |
| `PF-02` | 250-unit large compound chunked saga (`4` chunks), injected crash at chunk 2 (`160/250`), idempotent resume (`0` duplicates, exact sum) | **PASS** |
| `PF-03` | 10-way concurrent payment approval race condition on same submission (`1` approved, `9` `ALREADY_PROCESSED`, `nextSeq=2`) | **PASS** |
| `PF-04` | 10-way concurrent distinct payment approvals (contiguous unique `MK-2026-0001`..`MK-2026-0010`, `0` duplicates, `0` gaps) | **PASS** |
| `PF-05` | Multi-unit `unitAllocations` + FIFO + `AdvanceCredit (2100)` overpayment + auto-apply on next assessment + `1200`/`2100` parity | **PASS** |
| `PF-06` | Immutable payment reversal + LIFO `advance_credit` cascade + non-reused monotonic receipt counter | **PASS** |
| `PF-07` | Physical cash reversal overdraft hard block (`REVERSAL_OVERDRAFT_BLOCKED`) | **PASS** |
| `PF-08` | Dual-control expense queueing (`>50000` minor), self-approval block (`DUAL_CONTROL_VIOLATION`), unauthorized role block & independent approval | **PASS** |
| `PF-09` | Expense overdraft policies: Cash/Reserve unconditional block + Bank `block` vs `warn_with_authorization` with mandatory reason | **PASS** |
| `PF-10` | Fiscal period close gate (blocks when pending expenses exist, seals with SHA-256 `trialBalanceHash`, blocks late postings) | **PASS** |
| `PF-11` | Server-side budget upsert (`BUD-001`) + RBAC denial for non-finance roles | **PASS** |
| `PF-12` | Salted SHA-256 invite redemption, tenant `occupant_payable`-only isolation, reserve visibility block, exhausted/expired rejection | **PASS** |
| `PF-13` | 4-Layer immediate revocation (Layer 1 atomic flip, `sessionEpoch++`, `/unitAccess` deactivation, token-revoke callback, immediate mutation denial) | **PASS** |
| `PF-14` | 9-Point Clean-Room Restore Verifier (`ops/cleanRoomRestoreVerifier.ts`) — clean target passes `9/9` (`cutoverApproved=true`) | **PASS** |
| `PF-15` | 9-Point Clean-Room Restore Verifier — strictly blocks source IAM leakage (Check 8), stale receipt counter (Check 7), and ledger tamper (Checks 2 & 4) | **PASS** |
| `PF-16` | RAM-only `TenantSessionManager` (`demo` default, `memory_local_cache_only`, B1→B2 listener disposal, Layer 3 revocation callback) | **PASS** |
| `PF-17` | Static security rules & headers audit (`firestore.blaze.rules`, `firestore.spark.rules`, `storage.rules`, `firebase.json`) | **PASS** |
| `PF-18` | PWA PNG headers, Workbox `NetworkOnly` rules, Cloud Functions AppCheck + fail-closed `verifyIdToken(..., true)` + strict CORS, and `ops/*.sh` audit | **PASS** |

---

## 4. Artifact Inventory & SHA-256 Checksums

| File | SHA-256 |
| :--- | :--- |
| `vite.config.ts` | `1fe57722a465de05db58cc03852b94f8c08dc907c53dac3a46e8d7a83466ac6d` |
| `index.html` | `55127898decdd9bf03398c305beca26035703f620ad251c802c6aa8d72355088` |
| `tsconfig.json` | `92adee646ca49c16e3f1efc603a864ca8ed8536295e14034cf7eb284cc6ef3d3` |
| `.env.example` | `21691a6261f94b6bd6403970a31be3d8937066af03b578f890f364312e4f1fe5` |
| `src/hooks/usePWAInstall.ts` | `d6bd3d2caeb079ead26e41cf52f95d9dce17486cef180a2efaa717992f901425` |
| `src/hooks/useOnlineStatus.ts` | `0ca8ea180e4be615a2bc44d990e039d1858b0c606cd5202fd5467c4684a44f7f` |
| `src/components/PWAInstallButton.tsx` | `a1dc2d4eddaca6f585104cfc7ffc22dfb3e72bc80bb768b2950ede8f6b89ad6e` |
| `src/components/Layout.tsx` | `2bb2db1388c40d0525cc491a63cac48ee3ab8154cec68d7d7fc29735c7f53fb2` |
| `src/services/tenantSessionManager.ts` | `cfb8705157e605c459a528e91fcf072e0d76e592d9db6157e7ea3ea7664fde80` |
| `firebase/firebase.json` | `4f577da1e23ddc24b7d5deb30b0d7410e6cf7c9f25748ce195cf404808890e3f` |
| `firebase/firestore.blaze.rules` | `caa6b033b95d5d908202d31f37a5e37b00e02647ef10430f5408426739a61934` |
| `firebase/firestore.spark.rules` | `e56c19fb913241a52154ca710153b97f3818caf6bab36a0925e26297b93586a9` |
| `firebase/storage.rules` | `f5e8c2d15c3d0afc0a9ed11660b2f61df3424c37b630a086fac2185bf37c2a98` |
| `firebase/firestore.indexes.json` | `ff3ec904e98d2a72e88a3f4726ceefd21593f4645e7580fc32e9b49aa2faf209` |
| `firebase/functions/package.json` | `5e0d27c7a425a8a309c21a305eb06627230201a1b4af1e9b6b48095feffde4c3` |
| `firebase/functions/tsconfig.json` | `1f666452da3efeab76bffb9c406bc99cc062a59a2671e52641f3564f3c90fa63` |
| `firebase/functions/src/types.ts` | `d469e4668bdfbdf994192bf362567b1dd22ebcf34c965fce568620f3acf4f114` |
| `firebase/functions/src/core/ledgerCore.ts` | `50ff3a616fcdeaf9d4b85fc9360a0f6fbdfc52bd90ffc84dbf41a1459ed3255e` |
| `firebase/functions/src/index.ts` | `33d24d1c57057ed5c218f730c12baefd9d57ccf3e1943a43ba8b72bcbb1f9003` |
| `ops/mk-tenant-bootstrap.sh` | `0d42b664490936f97f22611d4bfdb21a26a3692d7de4db9b05165ca395a36519` |
| `ops/mk-tenant-upgrade.sh` | `0b5af93e359ca521804a548e5ec66652ae48365278a1d8a45c2904ccdcc99b73` |
| `ops/mk-tenant-teardown.sh` | `19c16f46e2cd80d13fb46cf47afbcb5c35c6bf616907427d9f2a2551c8fb6afb` |
| `ops/cleanRoomRestoreVerifier.ts` | `2e73814a6a31ac852fd4a1e72dff4dfd23b00d50517827c3dc110889bab2e7cb` |
| `/tmp/mk-accounting-phase-f/phase_f_raw_evidence.json` | `2ae690df1cc5b1712cf0a8fa2603d31db50884578e062e9e91c49c060754e26c` |

---

## 5. Remaining Owner-Controlled Cloud Gate (Next Step When Ready)

No further local code build is required to begin Live Cloud PoC verification (`E-07` Stage `L1`–`L6`). When the independent project owners are ready to proceed:

1. **Account P (Hub Owner):** Creates the Platform Hub Firebase project, configures Firebase Auth + Hosting + public web config in `.env` (`VITE_HUB_FIREBASE_*`), and deploys the PWA.
2. **Accounts A / B / C (Building Owners):** Each owner independently creates their own Firebase project, enables Blaze billing with budget alerts, and runs `ops/mk-tenant-bootstrap.sh` in their own Cloud Shell (`npm ci && npm run build` inside `firebase/functions/` before deploying).
3. **Live Verification (`L1`–`L6`):** Execute live Firebase Emulator / Staging PoC tests for Sovereign token exchange, immediate 4-layer revocation, Storage MIME/size enforcement, 10-way live Firestore contention, clean-room backup restore + 9-point verifier (`ops/cleanRoomRestoreVerifier.ts`), and 72-hour teardown billing audit (`ops/mk-tenant-teardown.sh`).
