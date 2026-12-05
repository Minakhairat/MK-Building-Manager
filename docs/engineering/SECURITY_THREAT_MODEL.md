# E-07 — MK Building Manager: Production Security Threat Model (STRIDE)

**Document ID:** `E-07`  
**Program Phase:** Phase E — Production Architecture & Security Design (**Architecture-Only / ZERO Cloud Execution**)  
**Date:** 2026-12-05  
**Methodology:** STRIDE (Spoofing, Tampering, Repudiation, Information Disclosure, Denial of Service, Elevation of Privilege) + Multi-Tenant Trust Boundary Analysis  
**Supersedes & Extends:** Phase 0.1 `SECURITY_THREAT_MODEL.md` (preserving full traceability to prior threats `T-01`–`T-08` and expanding to all 13 production threat classes `TM-01`–`TM-13`)  

---

## 1. Trust Boundaries & Security Assumptions

1. **TB-1 (Browser PWA ↔ Platform Hub):** Untrusted browser over HTTPS -> Hub Auth, Hub Firestore, Hub BFF. Enforced by `PlatformIdToken`, App Check, CSP, and rate limiting.
2. **TB-2 (Browser PWA ↔ Tenant Firebase Project):** Untrusted browser -> Tenant Auth, App Check, Tenant Firestore/Storage Rules, and Sovereign Tenant Cloud Functions v2.
3. **TB-3 (Platform Hub ↔ Tenant IAM — Eliminated in Sovereign Blaze Mode):** Present ONLY in optional Standard `signBlob` mode; **zero** trust boundary exists in Sovereign Blaze Mode (`BD-20`).
4. **TB-4 (Building Owner ↔ Own GCP Console):** The Building Owner legally owns their Firebase project (`BD-02`). Security controls protect against external attackers, malicious residents, compromised admins/staff, cross-tenant actors, and Hub compromise—NOT against the legal Google Cloud Owner modifying their own database in GCP Console.

---

## 2. Comprehensive STRIDE Threat Register (`TM-01` – `TM-13`)

### `TM-01` — Cross-Tenant Data Leakage *(Phase 0.1 `T-01`)* — `[Information Disclosure / Spoofing]`
- **Asset:** Building B's financial ledger, unit statements, resident PII, and Storage documents.
- **Threat Actor:** Authenticated `association_president` or resident of Building A; or compromised PWA client state.
- **Attack Path:** Actor swaps `buildingId` / `firebaseWebConfig` in browser DevTools, replays Building A's ID token against Building B's Firestore/Functions, or switches buildings in PWA leaving stale cached data in IndexedDB/React state.
- **Impact:** **Critical** (multi-tenant confidentiality breach).
- **Likelihood:** **Medium** (common SaaS attack vector).
- **Mitigation:**
  1. Independent Firebase projects per building (`BD-01`) enforce cryptographic `aud`/`iss` token separation (`[VERIFIED BY OFFICIAL DOCUMENTATION]`).
  2. Tenant Firestore Rules independently require `/members/$(request.auth.uid).status == 'active'`.
  3. PWA mandates `memoryLocalCache()` (RAM-only, `ADR-009`), Workbox `NetworkOnly` on API/Auth/Storage, and `terminate()` + `deleteApp()` state reset on building switch/sign-out.
- **Residual Risk:** **Low** (bounded to physical screen observation/copying on a shared unlocked device).
- **Verification Test:** `SEC-FS-02` (Emulator/Live `L1`), `L5` (Chrome + physical iOS Safari RAM isolation).

### `TM-02` — Privilege Escalation *(Phase 0.1 `T-02`, `T-06`)* — `[Elevation of Privilege]`
- **Asset:** Tenant RBAC (`/members/{uid}`), `/unitAccess`, financial approval powers, owner-only capital reserve data.
- **Threat Actor:** Malicious unit owner, leaseholder (`tenant`), or building `manager`.
- **Attack Path:** Actor writes directly to `/members/{self}` to set `role: 'treasurer'`, modifies `/unitAccess`, calls `approvePaymentSubmission` directly, or queries `/ownerObligations` / `/financialAccounts` as a `tenant`.
- **Impact:** **Critical** (unauthorized financial approvals or owner PII/financial exposure).
- **Likelihood:** **High** (trivial against UI-only controls).
- **Mitigation:**
  1. Firestore Rules set `allow write: if false;` on `/members`, `/unitAccess`, `/ownerships`, `/tenancies`, and all posted financial collections (`E-05`).
  2. Every Cloud Function verifies active `/members/{uid}.role` server-side from Firestore (never trusting client claims/UI).
  3. `tenant` reads are denied on `/ownerObligations`, `/financialAccounts`, `/ledgerEntries`, `/expenses`, and any `unitCharges` with `liabilityClass != 'occupant_payable'`.
- **Residual Risk:** **Low**.
- **Verification Test:** `SEC-FS-08`, `SEC-FS-09`, `SEC-FS-10`, plus Cloud Function RBAC unit tests (`EXP-002C` server equivalent).

### `TM-03` — Forged or Brute-Forced Invitations *(Phase 0.1 `T-05`)* — `[Spoofing / Elevation of Privilege]`
- **Asset:** Building membership onboarding & unit/role assignment.
- **Threat Actor:** External unauthenticated or low-privilege authenticated attacker.
- **Attack Path:** Attacker enumerates `buildingId`s, brute-forces short invite codes, replays a single-use or revoked QR link, or lists `/invites` via Firestore SDK.
- **Impact:** **High** (unauthorized membership or unit access).
- **Likelihood:** **Medium**.
- **Mitigation:**
  1. 10-char Crockford Base32 invite codes (~50 bits entropy) stored exclusively as salted SHA-256 hashes; `/invites` and `/inviteLookup` set `allow list: if false;` (`E-02`, `E-05`).
  2. Sovereign Cloud Function `redeemMemberInvite` enforces App Check, exponential per-IP/UID rate limit (5 attempts / 15 min), `expiresAt`, `status == 'active'`, and transactional `usedCount < maxUses`.
  3. Privileged invites (`treasurer`/`association_president`) force `maxUses == 1`, `<= 24h` TTL, and optional `requiresAdminApproval`.
- **Residual Risk:** **Low**.
- **Verification Test:** Automated brute-force / expired / revoked / exhausted invite test suite in Phase F Emulator + `L4` App Check gate.

### `TM-04` — Replay Attacks (Tokens, Invites, Webhooks & Financial Commands) — `[Spoofing / Tampering]`
- **Asset:** Financial ledger integrity, payment receipts, assessment runs, session auth.
- **Threat Actor:** Network MITM, malicious client resending captured requests, or buggy mobile retry loop.
- **Attack Path:** Attacker or unstable network replays `applyAssessmentRun`, `approvePaymentSubmission`, `postExpense`, or an already-used `PlatformIdToken` / `customToken`.
- **Impact:** **High** (duplicate charges, double receipts, inflated liquidity).
- **Likelihood:** **High** (mobile network retries happen routinely even without malice).
- **Mitigation:**
  1. Mandatory UUIDv4 `idempotencyKey` (and `assessmentRunId`) persisted inside `/idempotencyKeys/{key}` within the **same atomic Firestore transaction** (`E-04`).
  2. Strict TLS 1.3 HTTPS transport; `customToken` expires after 1 hour (`[VERIFIED BY OFFICIAL DOCUMENTATION]`); `PlatformIdToken` verified against `aud`, `iss`, `exp`, and `checkRevoked = true`.
  3. Future gateway webhooks enforce HMAC timestamp tolerance (`<= 5 min`) + `gatewayTransactionId` idempotency key.
- **Residual Risk:** **Low**.
- **Verification Test:** `REG-001` server equivalent + `L1-REPLAY-1..2` + `L3` idempotency replay test.

### `TM-05` — Payment Duplication & Double-Counting — `[Tampering / Repudiation]`
- **Asset:** Cash/Bank balances (`1010`/`1020`), Unit Receivables (`1200`), Receipt sequence.
- **Threat Actor:** Malicious resident submitting duplicate transfer screenshots, or careless treasurer approving the same submission/transfer twice.
- **Attack Path:** Resident submits the same bank transfer reference twice under two `paymentSubmissions`; or two treasurers approve the same `paymentSubmission` simultaneously.
- **Impact:** **High** (overstated cash/bank balance, false debt clearance).
- **Likelihood:** **High**.
- **Mitigation:**
  1. `PaymentSubmission` (`submitted`) has **zero** ledger impact (`BD-17`).
  2. Approval executes atomically inside a Firestore transaction checking `submission.status in ['submitted', 'under_review']` and marking it `approved` atomically (`E-04`).
  3. Server deduplication index on normalized `(targetAccountId, transferReference, transferDate, totalClaimedMinor)` flags duplicate transfer references to the treasurer before approval.
- **Residual Risk:** **Low–Medium** (a resident uploading two different forged screenshots without bank reconciliation requires treasurer bank-statement verification).
- **Verification Test:** `L3` concurrent approval race test + duplicate transfer reference unit test.

### `TM-06` — Race Conditions & Transaction Contention — `[Tampering / Denial of Service]`
- **Asset:** Monotonic receipt numbers (`counters/receipts_{YYYY}`), cash overdraft balance (`1010`), dual-control expense approval, advance credit (`2100`) allocation.
- **Threat Actor:** Concurrent legitimate treasurers or automated burst attacker firing simultaneous requests.
- **Attack Path:** Two concurrent cash expenses each check `cash = 20,000 EGP` and both deduct `15,000 EGP` driving cash to `-10,000 EGP`; or two simultaneous approvals read the same `nextSeq` and mint duplicate receipt numbers.
- **Impact:** **Critical** (negative cash overdraft, duplicate receipt numbers, corrupted balances).
- **Likelihood:** **Medium** without transactions; **Very Low** with transactional reads.
- **Mitigation:**
  1. All balance checks, `counters/receipts_{YYYY}` increments, `paymentSubmission` state transitions, and `unitCredits` deductions occur **strictly inside a single Firestore transaction** (read-then-write locking in Admin SDK, `[VERIFIED BY OFFICIAL DOCUMENTATION]`).
  2. Transaction reads `financialAccounts/{id}` inside the tx before checking overdraft, guaranteeing serialized execution on the same account doc.
  3. Burst webhook throttling via Cloud Tasks (`1/sec` per building) if compound scale exceeds single-doc contention thresholds.
- **Residual Risk:** **Low** (bounded transient `ABORTED` retries under extreme burst).
- **Verification Test:** `L3` parallel concurrency harness (10 simultaneous approvals + 5 simultaneous cash disbursements exceeding balance).

### `TM-07` — Unauthorized Financial Posting & Ledger Tampering *(Phase 0.1 `T-03`)* — `[Tampering / Repudiation]`
- **Asset:** Double-entry ledger (`/ledgerEntries`), charges, receipts, expenses, audit trail.
- **Threat Actor:** Compromised `treasurer` using direct REST/SDK calls, rogue resident, or buggy client code.
- **Attack Path:** Actor attempts to edit a historical posted expense, delete an unfavorable audit log, post an unbalanced journal entry, bypass dual-control approval (`> 5,000 EGP`), or post into a closed fiscal period.
- **Impact:** **Critical** (accounting fraud, audit failure).
- **Likelihood:** **Medium**.
- **Mitigation:**
  1. `allow write: if false;` on ALL posted financial collections & `/auditLogs` in both `firestore.blaze.rules` and `firestore.spark.rules` (`E-05`).
  2. Server-side Cloud Functions enforce balanced debits == credits, dual-control `approverUid !== createdByUid`, closed-period lock (`FISCAL_PERIOD_CLOSED`), and append-only reversals (`E-04`).
- **Residual Risk:** **Low** against application actors; **Accepted** against the legal GCP Project Owner (`TB-4`, `BD-02`).
- **Verification Test:** `SEC-FS-03`, `SEC-FS-04`, `L3` direct-client financial bypass test suite.

### `TM-08` — Session Revocation Failure (1-Hour ID Token Window) — `[Elevation of Privilege / Information Disclosure]`
- **Asset:** Post-revocation confidentiality of building ledger, unit statements, and uploaded vouchers.
- **Threat Actor:** Fired building manager, removed treasurer, or ex-tenant retaining an open browser tab or copied 1-hour Firebase ID token.
- **Attack Path:** Admin removes member; attacker continues firing Firestore queries, Storage downloads, or Cloud Function calls using cached ID token for up to 59 minutes.
- **Impact:** **High** (unauthorized data exfiltration or actions after termination).
- **Likelihood:** **High** if relying on `revokeRefreshTokens` alone.
- **Mitigation:**
  1. 4-layer immediate revocation (`E-02` §7.2): atomic `/members/{uid}.status = 'revoked'` + `/unitAccess.isActive = false` -> immediate DENY in Firestore Rules, cross-service Storage Rules (`firestore.get()`), and Cloud Functions (`verifyIdToken(token, true)` + Firestore member check) + PWA active `/members/{uid}` watcher terminating listeners & RAM cache.
- **Residual Risk:** **Low** (brief sub-second propagation window + already-rendered screen pixels on attacker's device cannot be remotely erased).
- **Verification Test:** `SEC-FS-11`, `SEC-ST-04`, `L1-REV-1..4`, `L5` (Chrome + physical iOS Safari).

### `TM-09` — Malicious File Uploads *(Phase 0.1 `T-07`)* — `[Tampering / Denial of Service / Information Disclosure]`
- **Asset:** Resident browsers (XSS), Storage quota, evidence authenticity.
- **Threat Actor:** Malicious resident or compromised staff member.
- **Attack Path:** Uploads `.svg` or `.html` with embedded `<script>` to steal Firebase Auth tokens from local origin; uploads 500 MiB file to exhaust storage; overwrites an approved payment proof with an altered image.
- **Impact:** **High** (account takeover via stored XSS, storage bill spike, evidence tampering).
- **Likelihood:** **Medium**.
- **Mitigation:**
  1. `storage.rules` strict MIME allowlist (`image/jpeg`, `image/png`, `image/webp`, `application/pdf` — explicitly blocking `svg+xml` & `text/html`), size caps (`5`/`10`/`15` MiB), metadata validation, and `allow update, delete: if false;` (`E-05`).
  2. Safe rendering (`<img>` / sandboxed download `Content-Disposition: attachment`), strict CSP headers on Hosting, zero `dangerouslySetInnerHTML`.
- **Residual Risk:** **Low** (polyglot PDF/image parser vulnerabilities remain mitigated by browser sandboxing and optional future Cloud Run AV scanning).
- **Verification Test:** `SEC-ST-01`..`SEC-ST-03`, `L2` live Storage Rules test.

### `TM-10` — Credential & Secret Leakage *(Phase 0.1 `T-04`)* — `[Information Disclosure / Spoofing]`
- **Asset:** Owner Google Cloud accounts, Hub BFF service account, OAuth tokens, App Check keys.
- **Threat Actor:** External attacker inspecting PWA bundle, compromised CI pipeline, or social engineering.
- **Attack Path:** Hardcoded private key or service account JSON in PWA repo; persisted owner OAuth refresh tokens leaked from Hub DB; Hub compromise abusing Standard-Mode `signBlob` across tenants.
- **Impact:** **Critical** (full project takeover).
- **Likelihood:** **Low–Medium** (if onboarding is careless).
- **Mitigation:**
  1. Zero secrets in PWA (only public Firebase web configs); zero raw service-account JSON keys ever handled by browser or stored in Hub DB (`BD-07`).
  2. Sovereign Blaze Mode (`BD-20`) gives Hub **zero IAM bindings** on tenant projects.
  3. Primary onboarding uses Owner-Run Cloud Shell (`E-03`), keeping all owner credentials strictly inside the owner's own Google session; CI uses OIDC Workload Identity Federation (no static keys).
- **Residual Risk:** **Low**.
- **Verification Test:** Static secret scanning (`gitleaks`/CI grep) + IAM policy audit in `L1`/`L3`/`L6`.

### `TM-11` — Insider Threats (Malicious Treasurer, Manager, or Rogue Platform Operator) — `[Tampering / Repudiation / Information Disclosure]`
- **Asset:** Association funds, accounting truthfulness, customer privacy.
- **Threat Actor:** (a) Dishonest building treasurer/manager; (b) Rogue MK Platform operator (`Account P`).
- **Attack Path:** (a) Treasurer posts a fake `20,000 EGP` cash expense or quietly edits last month's receipt; (b) Rogue MK operator attempts to inspect or tamper with Building A's financial records.
- **Impact:** **Critical**.
- **Likelihood:** **Medium** (internal association disputes are real-world common).
- **Mitigation:**
  1. **Against Dishonest Treasurer/Manager:** Dual-control expense approval (`approverUid !== createdByUid` above threshold), immutable append-only ledger + audit logs visible to `auditor` & `association_president`, and independent owner statement transparency.
  2. **Against Rogue Platform Operator:** In Sovereign Blaze Mode, `Account P` has **zero IAM access** to Building A's Firestore, Storage, Functions, or Backups (`BD-03`, `BD-10`, `BD-20`).
- **Residual Risk:** **Medium** for collusion between both `association_president` AND `treasurer` (mitigated operationally via read-only `auditor` role & member transparency).
- **Verification Test:** Dual-control tests (`EXP-002C/D`), immutable audit tests (`SEC-FS-04`), and Sovereign IAM zero-binding verification (`L3`/`L6`).

### `TM-12` — Billing Abuse / Denial of Wallet *(Phase 0.1 `T-08`)* — `[Denial of Service]`
- **Asset:** Building Owner's Blaze Cloud Billing account (`Account A/B/C`) and Hub Billing (`Account P`).
- **Threat Actor:** Unauthenticated bot scraping public `apiKey`/`projectId`, malicious resident spamming queries/uploads, or buggy infinite Cloud Function retry loop.
- **Impact:** **High** (unexpected monthly cloud bill; budget alerts do **not** hard-cap Firestore/Storage/AR spend `[VERIFIED BY OFFICIAL DOCUMENTATION]`).
- **Likelihood:** **Medium**.
- **Mitigation:**
  1. Zero unauthenticated Firestore/Storage/Function reads; Firebase App Check enforced (`reCAPTCHA Enterprise`, 7-day TTL, `E-05`).
  2. Strict Cloud Functions `maxInstances` cap (e.g., `maxInstances: 5` per tenant function) and `retry: false` on event triggers to prevent infinite loops.
  3. Strict pagination (`limit(50)`), upload size caps (`5 MiB`), Artifact Registry cleanup policy (`keep 2`), native spend-cap budgets on eligible Cloud Run/Functions services, and `50%/80%/100%` billing alerts (`E-08`).
- **Residual Risk:** **Medium** (an authenticated malicious member can still generate moderate read volume before admin revocation; Firestore/Storage lack native hard billing caps).
- **Verification Test:** `L4` unattested `curl` block test + `L3` Artifact Registry cleanup & `maxInstances` config audit.

### `TM-13` — Data Loss, Ransomware / Accidental Project Deletion — `[Denial of Service / Tampering]`
- **Asset:** Historical financial ledger, receipts, legal ownership records, and vouchers.
- **Threat Actor:** Accidental owner misconfiguration, compromised owner Google account, or corrupted deployment script.
- **Impact:** **Critical** (loss of association financial history).
- **Likelihood:** **Low–Medium**.
- **Mitigation:**
  1. 7-day Firestore PITR + daily/monthly managed exports to a same-region backup bucket with **Cloud Storage Bucket Retention Lock** (prevents early deletion/overwrite even by compromised automation) (`E-06`).
  2. Periodic owner off-cloud archive download (CSV/Excel + encrypted `.mkbak`) + verified clean-room restore runbook with 9-point integrity gate (`E-06`).
  3. 2FA enforcement guidance for Owner Google accounts; strict exact-project-ID teardown checklists.
- **Residual Risk:** **Low–Medium** (if an owner deletes their entire Google account without an off-cloud backup, cloud buckets are also deleted after GCP's 30-day grace period).
- **Verification Test:** `L6` end-to-end clean-room restore + 9-point integrity verifier.
