# MK Building Manager — Phase 0.1 Architecture Review & Corrections

**Document Status:** Phase 0.1 Critical Engineering Review  
**Scope:** Documentation-Only Audit & Reconciliation (No Application Code Written)  
**Evidence Taxonomy Used Throughout:**
- `VERIFIED BY OFFICIAL DOCUMENTATION`
- `VERIFIED BY EXECUTABLE PROOF OF CONCEPT` (none claimed in Phase 0.1)
- `REQUIRES LIVE VALIDATION`
- `ARCHITECTURAL PROPOSAL`
- `NOT FEASIBLE / UNSUPPORTED`

---

## Executive Summary of Critical Findings

A rigorous audit of the Phase 0 baseline against current official Firebase and Google Cloud Platform documentation exposed **four critical flaws** in the initial Phase 0 assumptions that **block Phase 1 implementation until corrected**:

1. **Cloud Storage on Spark is NOT an "open question"—it is discontinued:** New and existing projects using Cloud Storage for Firebase require the **Blaze plan** (enforced across existing buckets as of February 3, 2026). Furthermore, the Google Cloud Storage Always Free tier (5 GB) applies **only** to `us-central1`, `us-east1`, and `us-west1`—**not** `europe-west3` or `me-central1`.
2. **Browser-originated financial writes on Spark cannot enforce accounting integrity:** Phase 0's proposal to let Treasurer clients post ledger entries, multi-unit assessments, and allocations directly from the browser on Spark—relying on a client-side validator and post-hoc integrity auditor—is **security theater**. Firestore Security Rules cannot enforce multi-line double-entry balancing, batch allocation correctness, or reversal equivalence. Authoritative financial posting **requires trusted server-side execution**.
3. **Custom Token Minting uses `signBlob`, not `signJwt`:** Firebase Admin SDK (`createCustomToken`) signs tokens via `iam.serviceAccounts.signBlob`, not `signJwt`. Moreover, cross-project `signBlob` targeting a zero-role service account in a Spark-plan tenant project has **not** been proven by an executable PoC and **REQUIRES LIVE VALIDATION**.
4. **Offline PWA Cache & Multi-Unit Payment Gaps:** Global `persistentLocalCache` without strict per-user/per-building partitioning and sign-out IndexedDB clearing creates a cross-user/cross-building data-bleed risk on shared devices. Additionally, `DATA_MODEL.md` modeled `paymentSubmissions.unitId` as a scalar, contradicting multi-unit owner consolidated payments.

---

## Section A: Firebase Storage & Pricing Verification

| Technical Claim | Classification | Details & Implications |
|---|---|---|
| Cloud Storage for Firebase requires the **Blaze (pay-as-you-go)** plan to provision new default buckets (`*.firebasestorage.app`) and maintain access across projects (enforcement date Feb 3, 2026). Spark projects receive `402`/`403` errors. | `VERIFIED BY OFFICIAL DOCUMENTATION` | Spark-only buildings **cannot** store receipt images, expense vouchers, or building PDFs in Firebase Cloud Storage. |
| Google Cloud Storage "Always Free" tier (5 GB storage) applies **only** to `us-central1`, `us-east1`, and `us-west1`. | `VERIFIED BY OFFICIAL DOCUMENTATION` | Always Free Cloud Storage does **not** apply to `europe-west3` (Frankfurt) or `me-central1` (Doha). |
| Cloud Storage buckets provisioned in `europe-west3` or `me-central1` incur pay-as-you-go regional storage, operations, and egress charges from byte 1. | `VERIFIED BY OFFICIAL DOCUMENTATION` | Building owners selecting `europe-west3` or `me-central1` for latency/residency must have a Cloud Billing account (Blaze) and will see small monthly bills (e.g., ~$0.02–$0.03/GB-month + operations/egress) rather than $0.00 guaranteed. |
| Cloud Firestore Free Tier (1 GiB storage, 50K reads/day, 20K writes/day, 20K deletes/day, 10 GiB/mo egress) applies to 1 database per project including `europe-west3` and `me-central1`. | `VERIFIED BY OFFICIAL DOCUMENTATION` | Core structured Firestore data remains within free daily quotas in `europe-west3` and `me-central1` on both Spark and Blaze (with Blaze billing only overages). |

### Viable Spark-Mode Fallback & Consequences of Refusing Blaze
- **Spark Fallback (`proofMode: 'reference_only'`):** If an owner cannot or refuses to attach a billing card for Blaze:
  - Residents submit structured payment proof metadata (`paymentMethod`, `transferReference`, `transferDate`, `totalClaimedMinor`, `unitAllocations`, `senderReferenceName`, `notes`) **without** binary file upload (`proofStoragePath = null`).
  - Document Vault supports **metadata-only registry + optional owner-managed external URL** (never storing binary PDFs or large base64 images inside Firestore, which would rapidly exhaust the 1 GiB limit and inflate document read costs).
- **Consequences of Refusing Blaze (Explicit Product Boundary):**
  1. **No in-project receipt image / PDF attachment storage** (Cloud Storage unavailable).
  2. **No Tenant Cloud Functions** (prevents server-side authoritative financial posting—see Section B).
  3. **No Google-managed `firestore export` to GCS** (owner relies on client-orchestrated JSON export—see Section F).
  4. **No Firebase Phone/SMS OTP inside the tenant project** (`VERIFIED BY OFFICIAL DOCUMENTATION`: Phone Auth requires Blaze).

---

## Section B: Financial Ledger Security Review

### B.1 Can Firestore Security Rules Enforce Financial Invariants on Spark?

| Required Invariant | Enforceable via Firestore Rules Only? | Classification | Technical Reason |
|---|---|---|---|
| **Debit/credit consistency** (`Sum(debits) == Sum(credits)` on arbitrary `lines[]`) | **No** | `NOT FEASIBLE / UNSUPPORTED` | Firestore Rules lack loops/reducers (`for`/`reduce`) over dynamic arrays; rule expressions cannot sum arbitrary multi-line assessment journals. |
| **Assessment allocation correctness** (`Sum(unitCharges) == totalMinor`, Hamilton rounding, $m^2$ ratios) | **No** | `NOT FEASIBLE / UNSUPPORTED` | Rules evaluate per-document writes in isolation (with max 10–20 `get`/`exists` calls); cannot verify aggregate consistency across 50+ unit documents in a batch. |
| **Multi-charge payment approval integrity** (submission -> payment -> N allocations -> remainingMinor -> credit) | **No** (only trivial 1:1 cases via `getAfter()`) | `NOT FEASIBLE / UNSUPPORTED` | Multi-charge + partial + advance-credit splits span too many documents for `getAfter()` cross-doc rule budgets. |
| **Idempotency** (`/idempotencyKeys/{key}` non-existence) | **Partially** (for single-doc or small atomic batch) | `ARCHITECTURAL PROPOSAL` | Rules can assert `!exists(/idempotencyKeys/$(key))` and require `existsAfter(/idempotencyKeys/$(key))`, but still cannot validate the payload correctness of the accompanying multi-doc write. |
| **Receipt counter integrity** (strictly monotonic `nextSeq == old + 1`) | **Partially** (1:1 payment+counter via `getAfter()`) | `ARCHITECTURAL PROPOSAL` | Rules can require `getAfter(counter).data.nextSeq == get(counter).data.nextSeq + 1` on single payments, but cannot prevent a rogue Treasurer from creating a payment without updating all linked charges/ledger lines accurately. |
| **Reversal & adjustment correctness** (exact negation of prior allocations) | **No** | `NOT FEASIBLE / UNSUPPORTED` | Cannot iterate prior `paymentAllocations` inside Rules to verify exact inverse amounts. |
| **Prevention of unauthorized ledger creation** (blocking non-treasurers) | **Yes** (RBAC role check) | `ARCHITECTURAL PROPOSAL` | Rules reliably block residents, tenants, and auditors (`isFinanceAdmin()`), **but cannot constrain a compromised or rogue Treasurer client**. |
| **Prevention of duplicate/inconsistent postings** | **No** | `NOT FEASIBLE / UNSUPPORTED` | Deterministic IDs (`{assessmentId}_{unitId}`) stop duplicate charges *within* one assessment, not duplicate assessments for the same billing period. |

### B.2 Corrected Security Architecture for Financial Posting
- **Core Determination:** Client-side validators (`LedgerIntegrityValidator`) and post-hoc auditors are **NOT** preventive security boundaries.
- **Operations Requiring Trusted Server-Side Execution:**
  1. `generateAssessmentRun` (computing allocations + writing `/assessments`, `/unitCharges`, `/ownerObligations`, `/ledgerEntries`).
  2. `approvePaymentSubmission` & `recordManualPayment` (minting `/counters`, `/payments`, `/paymentAllocations`, `/unitCredits`, `/ledgerEntries`, updating `/unitCharges` & `/units` projections).
  3. `applyAdvanceCredit` (automatic or manual credit settlement).
  4. `reverseTransaction` & `postAdjustment` (compensating ledger entries + reopening charges).
  5. `postExpense` & `approveExpense` (dual-control threshold enforcement + fund balance update).
- **Mandatory Dual-Tier Financial Security Policy:**
  - **Production Financial Grade (Blaze — Tenant Cloud Functions v2):** All financial mutations execute exclusively inside **Tenant-Owned Cloud Functions** (which run inside the building's own Firebase project—zero central data access!). Client Firestore Security Rules set `allow create, update, delete: if false;` on `/assessments`, `/unitCharges`, `/ownerObligations`, `/payments`, `/paymentAllocations`, `/unitCredits`, `/ownerCredits`, `/ledgerEntries`, `/counters`, `/idempotencyKeys`, and `/expenses` (posted). This achieves **100% preventive financial enforcement + 100% tenant data sovereignty**.
  - **Spark Mode Product Limitation (`Phase 0.1.1 Strict Lockout`):** Because Spark lacks Cloud Functions, Spark projects **cannot** enforce multi-document accounting invariants. **Authoritative financial operations (posting assessments, approving payments, issuing final receipts, mutating ledger entries, reversals, posted expenses) are strictly DISABLED on Spark (`allow write: if false`).** Spark is restricted exclusively to **Non-Production Setup & Evaluation** (structure, unit/member onboarding, announcements, maintenance, and ephemeral preview calculations). Production financial management requires **Blaze Tenant Cloud Functions v2** (retaining Firestore's 50K/20K/1 GiB and Functions' 2M invocations/month free tiers).

---

## Section C: Cross-Project Global Identity Review

### C.1 Exact Cryptographic & API Mechanics
- **`IAM signJwt` vs `IAM signBlob` vs `createCustomToken`:**
  - `VERIFIED BY OFFICIAL DOCUMENTATION`: Firebase Custom Tokens require an RS256 JWT with `iss = <serviceAccountEmail>`, `sub = <serviceAccountEmail>`, `aud = "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit"`, `iat`, `exp` (`<= iat + 3600`), `uid` (1–128 chars), and optional `claims`.
  - `VERIFIED BY OFFICIAL DOCUMENTATION`: `firebase-admin` `createCustomToken()` without a static JSON private key signs tokens via **IAM Credentials `projects.serviceAccounts.signBlob`** (permission `iam.serviceAccounts.signBlob`, included in `roles/iam.serviceAccountTokenCreator`), **NOT** `signJwt`.
  - `REQUIRES LIVE VALIDATION`: Whether calling `signBlob` from Platform Cloud Run (Project B) on a minimal `mk-auth-signer` service account inside a **Spark-plan** Tenant Project (Project A) succeeds without billing errors AND whether Tenant Firebase Auth accepts a custom token whose `iss` service account has **zero** project-level IAM roles inside Project A (or whether it requires `roles/firebaseauth.admin` or self-`signBlob`).

### C.2 Exact IAM Permission Matrix (Standard Mode Proposal)
- **Principal receiving permission:** Platform Broker Runtime Service Account (`mk-platform-broker@mk-platform-core.iam.gserviceaccount.com`).
- **Target resource:** Tenant-local minimal Service Account (`mk-auth-signer@{tenantProjectId}.iam.gserviceaccount.com`) created inside the Building's Firebase project.
- **Role granted on target resource ONLY (resource-level IAM binding, NOT project-level):** `roles/iam.serviceAccountTokenCreator` (provides `iam.serviceAccounts.signBlob`).
- **APIs enabled in Tenant Project:** `iam.googleapis.com`, `iamcredentials.googleapis.com`, `identitytoolkit.googleapis.com`, `firestore.googleapis.com`.
- **Owner Revocation:** Building Owner executes 1 command (`gcloud iam service-accounts remove-iam-policy-binding`) or clicks Delete on `mk-auth-signer` in GCP Console IAM -> Platform token minting fails instantaneously.
- **Residual Risk (Honest Disclosure):** While `mk-auth-signer` has zero Firestore/Storage permissions, `roles/iam.serviceAccountTokenCreator` lets Platform Broker mint a Custom Token claiming any `uid` for that tenant's Firebase Auth. **In Sovereign Blaze Mode (Tenant-Hosted Cloud Function `exchangePlatformToken`)**, Platform Broker has **zero** IAM permissions on the tenant project—the tenant function verifies `PlatformIdToken` via Google's public JWKS and calls `admin.auth().createCustomToken(globalUid)` internally.

### C.3 Fallback Identity Architecture (If Cross-Project `signBlob` on Spark Fails PoC)
If Phase 0.1/Phase 1 PoC demonstrates that cross-project `signBlob` fails on Spark or requires unacceptable project-level permissions:
1. **Primary Fallback (Requires Blaze):** Tenant-Hosted `exchangePlatformToken` Cloud Function v2 inside each Tenant Project.
2. **Spark-Compatible Fallback (Lower UX, Zero Central Auth Trust):** User authenticates globally in `hubApp`, then performs a one-time OAuth/Email-Link sign-in per Tenant Project (`GoogleAuthProvider` / `EmailAuthProvider`), linking `tenantAuthUid` to `/memberAuthLinks/{tenantAuthUid}` inside Tenant Firestore via an invitation token (`TenantAuth.uid !== PlatformAuth.uid` mapped locally per building).

---

## Section D: Data Sovereignty & Central Control Plane Inventory

### D.1 Authoritative Sovereignty Boundary
- **Central Platform Authority:** Global authentication (`globalUid`), registration invitation validity, subscription/billing state, and public building discovery pointers (`buildingId -> tenantProjectId + public firebaseWebConfig`).
- **Exclusive Building Authority:** `/members/{globalUid}` (who belongs to the building, active/revoked status, role, granular permissions), `/unitAccess`, `/ownerships`, `/tenancies`, all financial records, all resident contact directories, all receipts/documents, and all audit logs.
- **Non-Authoritative Hint Rule:** `users/{globalUid}/buildingLinks/{buildingId}.roleHint` in Platform Control Firestore is strictly a UI rendering cache; Tenant Firestore Rules **never** read or trust it.

### D.2 Complete Field-by-Field Central Control Plane Inventory

| Collection & Field | Purpose | Contains PII? | Identifies User or Building? | Read / Write Access | Retention & Deletion Policy | Owner Export / Removal |
|---|---|---|---|---|---|---|
| `users/{uid}.schemaVersion` | Schema version | No | No | Read: Self + Platform; Write: Platform | Deleted on account deletion | User can delete global account |
| `users/{uid}.globalUid` | Canonical global ID | Pseudonymous ID | User | Read: Self + Platform; Write: Platform | Deleted on account deletion | User can delete global account |
| `users/{uid}.email` | Login / recovery identifier | **Yes** | User | Read: Self + Platform; Write: Auth sync | Deleted on account deletion | User-controlled |
| `users/{uid}.phoneNumber` | Optional login identifier | **Yes** | User | Read: Self + Platform; Write: Auth sync | Deleted on account deletion | User-controlled |
| `users/{uid}.displayName` | Global switcher greeting | **Yes** | User | Read: Self + Platform; Write: Self | Deleted on account deletion | User-controlled |
| `users/{uid}.preferredLocale` | `'ar' \| 'en'` UI pref | No | User | Read/Write: Self | Deleted on account deletion | User-controlled |
| `users/{uid}.numeralSystem` | `'latn' \| 'arab'` pref | No | User | Read/Write: Self | Deleted on account deletion | User-controlled |
| `users/{uid}.accountStatus` | `'active' \| 'suspended'` | No | User | Read: Self + Platform; Write: Platform | Retained for abuse audit if suspended; else deleted | Platform abuse control |
| `users/{uid}.createdAt / updatedAt` | Audit timestamps | No | User | Read: Self + Platform; Write: Platform | Deleted on account deletion | User-controlled |
| `buildingLinks/{bId}.buildingId` | Routing pointer | No | Building | Read: Self + Platform; Write: Platform | Removed on leave/unlink | User or Owner can unlink |
| `buildingLinks/{bId}.buildingDisplayName` | Switcher label | No (non-PII label) | Building | Read: Self + Platform; Write: Platform | Removed on leave/unlink | Owner can rename/unlink |
| `buildingLinks/{bId}.tenantProjectId` | Target Firebase project | No | Building | Read: Self + Platform; Write: Platform | Removed on unlink/disconnect | Owner can disconnect |
| `buildingLinks/{bId}.roleHint` | Unauthoritative UI badge | No | Both (role only) | Read: Self + Platform; Write: Platform | Removed on unlink | Owner controls actual role in Tenant |
| `buildingLinks/{bId}.linkStatus` | Routing hint state | No | Both | Read: Self + Platform; Write: Platform | Removed on unlink | User/Owner unlink |
| `buildingLinks/{bId}.joinedAt / lastAccessedAt` | Switcher sorting | No | Both | Read: Self + Platform; Write: Platform | Removed on unlink | User/Owner unlink |
| `buildings/{bId}.buildingId` | Platform building ID | No | Building | Read: Linked members + Platform; Write: Platform | Archived/purged on disconnect | Owner can disconnect |
| `buildings/{bId}.displayName / countryCode` | Directory & currency/region hint | No | Building | Read: Linked members; Write: Owner via API | Purged on disconnect | Owner-editable/removable |
| `buildings/{bId}.tenantProjectId` | Target Firebase project ID | No | Building | Read: Linked members; Write: Platform | Purged on disconnect | Owner-removable |
| `buildings/{bId}.firebaseWebConfig` | Public SDK config (`apiKey`, `projectId`, `appId`, etc.) | No (public client config) | Building | Read: Linked members; Write: Owner onboarding | Purged on disconnect | Owner-removable |
| `buildings/{bId}.authBrokerMode` | `'iam_delegated' \| 'tenant_function'` | No | Building | Read: Platform + Owner; Write: Owner via API | Purged on disconnect | Owner-controlled |
| `buildings/{bId}.signerServiceAccountEmail` | Tenant `mk-auth-signer` email | No | Building | Read: Platform + Owner; Write: Onboarding | Purged on disconnect | Owner-removable |
| `buildings/{bId}.tenantAuthExchangeUrl` | Cloud Function URL (if Sovereign mode) | No | Building | Read: Linked members; Write: Owner via API | Purged on disconnect | Owner-controlled |
| `buildings/{bId}.ownershipVerification` | `{ status, verifiedOwnerGlobalUid, verifiedAt }` | Pseudonymous UID | Both | Read: Owner + Platform; Write: Platform | Retained 90d after disconnect for dispute audit, then purged | Owner can revoke |
| `buildings/{bId}.rulesVersion / planTier / operationalStatus / schemaVersion / createdAt` | Compatibility & entitlement state | No | Building | Read: Linked members; Write: Platform | Purged on disconnect | Owner-viewable |
| `registrationInvites/{inviteId}` | Gates new building creation | No | Platform-only | Read/Write: Platform Admin only | 1 year after expiry | N/A (Platform asset) |
| `subscriptions/{buildingId}` | Billing tier, gateway customer ID, period end | Billing metadata only | Building | Read: Super Owner + Platform; Write: Platform | Retained per statutory tax/invoicing law (e.g., 5–7 yrs) | Owner can export invoices |

---

## Section E: Multi-Owner & Financial Liability Resolution

To avoid inventing legal rules (Egyptian Civil Code / Law 119/2008, Saudi Mullak regulations, UAE Mollak, etc. vary significantly), the domain separates **immutable accounting primitives** from **explicitly configurable building policies**:

1. **Multiple Owners & Co-Owner Shares:** `/ownerships` records `(unitId, ownerUid, shareBps, validFrom, validTo)` where active `shareBps` sum to `10,000` (100%).
2. **Joint & Several vs. Proportional Liability (Configurable Policy, Jurisdiction-Dependent Open Question):**
   - `proportional_share`: Splits each `UnitCharge` into discrete `OwnerObligation` rows (`amountMinor` allocated via Hamilton rounding by `shareBps`). Co-owner A paying their 50% clears A's Consolidated Owner Statement while leaving B's 50% open.
   - `joint_and_several`: Tracks 100% liability on the `UnitCharge` (and mirrors a shared joint-liability reference on co-owners' statements without double-counting building receivables).
3. **Ownership Transfer & Historical vs. New-Owner Liability (Configurable Cutoff Policy):**
   - Closing Seller's interval (`validTo = '2026-06-30'`) and opening Buyer's (`validFrom = '2026-07-01'`) binds all assessments with `effectivePeriod <= '2026-06-30'` to Seller's `OwnerObligation` and `'2026-07-01'+` to Buyer's.
   - **Jurisdiction-Dependent Open Policy (`arrearsTransferMode`):** Whether prior unpaid unit arrears remain legally with the **Seller** (`seller_retains_arrears`) or attach to the **Unit/Buyer** (`unit_carries_arrears`, common when HOA bylaws impose a lien on the unit until clearance certificate) is an explicit building configuration—never hardcoded as universal law!
4. **Multi-Unit Owners & Consolidated Statements + Multi-Unit Payments:**
   - Single owner holding Apt 101, Shop S-1, and Garage G-2 views individual **Unit Statements** AND a **Consolidated Owner Statement** summing all active `OwnerObligation` and `ownerCredit` rows across their units.
   - **Data Model Correction Applied:** Updated `paymentSubmissions` and `payments` to support **multi-unit split allocations** (`unitAllocations: Array<{ unitId, targetChargeIds?, allocatedMinor }>`) so a single bank transfer from a multi-unit owner settles multiple units atomically in one receipt/batch!
   - Configurable **Multi-Unit Auto-Allocation Policy:** `explicit_selection` (owner/treasurer picks units/charges), `oldest_due_global` (FIFO across all units), or `proportional_across_units`.
5. **Tenant Obligations vs. Owner Obligations:**
   - Assessments specify `liabilityClass: 'owner_only' | 'occupant_payable'`. Tenants see and pay only `occupant_payable` charges during their active `tenancies` interval; `owner_only` assessments (e.g., Capital Reserve / Elevator Overhaul) remain invisible to tenants and bind solely to owners.
6. **Reserve Funds vs. Operating Funds:**
   - Ring-fenced via distinct `FinancialAccount` records (`3010 Operating Fund` vs `3020 Reserve Fund`). Assessments route revenue explicitly to one target fund; expenses draw explicitly from an authorized fund. Whether Reserve Fund contributions are refundable upon unit sale is flagged as a jurisdiction/bylaw policy (default: non-refundable unit-attached capital).

---

## Section F: Verifiable Backup, Restore & Portability Strategy

A ZIP file without deterministic restore verification is **not** proof of recoverability.

1. **Backup Modes:**
   - **Blaze Mode (Recommended):** Native `gcloud firestore export` to a building-owned GCS bucket + GCS Storage mirror + IAM/Rules/Indexes IaC manifest. Supports consistent point-in-time/managed exports.
   - **Spark Mode (Client-Orchestrated Export):** Paginated browser export of all collections + `schemaVersion` + `rulesVersion` + `firestore.rules` + `storage.rules` + `firestore.indexes.json` + SHA-256 checksums. **Explicit Consistency Caveat:** Because Spark lacks atomic database-wide snapshot exports, the PWA displays a maintenance banner instructing admins to pause financial posting during export and includes `exportStartedAt` / `exportCompletedAt` bounds in `manifest.json`.
2. **Authentication & Membership Migration Limitation:**
   - Firebase Auth password hashes/OAuth tokens are **not** exported from Tenant Auth.
   - **Mitigation:** Because `TenantAuth.uid === PlatformAuth.uid`, `/members/{globalUid}` UIDs remain valid in a migrated MK Firebase project automatically—when members reconnect via Platform Hub, `signInWithCustomToken` creates their Auth user in the new project with the exact same `globalUid`. If migrating **off** MK Platform entirely, `/members` exports `email`, `phone`, `fullName`, and `role` so an external system can re-link accounts.
3. **Backup Encryption & Access Control:**
   - Client-generated portable archives support optional **AES-256-GCM passphrase encryption** (Web Crypto API, PBKDF2/Argon2 key derivation) before downloading so resident PII and financial ledgers are never left plaintext in device Downloads folders.
   - Export initiation is restricted to `super_owner` (and `auditor` for read-only financial audit packs without private auth metadata) and is **always unlocked regardless of Free/Pro subscription status**.
4. **Post-Restore Integrity Verification Protocol (Mandatory Before Activating Restored Project):**
   - Document count match per collection against `manifest.json`.
   - SHA-256 checksum verification of every imported NDJSON shard and Storage object.
   - Double-entry Trial Balance verification: `Sum(all ledgerEntries debits) === Sum(all ledgerEntries credits)`.
   - Sub-ledger reconciliation: `Sum(unitCharges.remainingMinor) === FinancialAccount(1200 Receivables)` and `Sum(unitCredits) === FinancialAccount(2100 AdvanceCredits)`.
   - Receipt counter continuity check (`counters/receipts_{year}.nextSeq > max(payments.receiptSeq)`).

---

## Section G: PWA & Offline Isolation Review (`Phase 0.1.1 Revision`)

Phase 0.1's partitioned `persistentLocalCache` design still risked shared-device exposure across tab crashes, multi-tab `clearIndexedDbPersistence()` `failed-precondition` locks, and offline-revoked members (`VERIFIED BY OFFICIAL DOCUMENTATION`). Phase 0.1.1 mandates:
1. **`memoryLocalCache()` Default for Tenant Firestore:** Tenant Firestore instances disable IndexedDB disk persistence (`initializeFirestore(app, { localCache: memoryLocalCache() })`), keeping financial ledgers and resident PII strictly in RAM.
2. **Sign-Out & User-Switch Cleanup:** Unsubscribe all listeners, execute `terminate(db)` + `deleteApp(tenantApp)`, and clear any non-financial Tier-2 draft stores.
3. **Live Membership Check:** Reconnect/session start reads `/members/{globalUid}` from server; if `status !== 'active'` or `PERMISSION_DENIED`, immediately terminate `tenantApp` and exit workspace.
4. **Service Worker Boundary:** Workbox caches **only** static app shell assets (HTML/JS/CSS/fonts/icons). Authenticated Firestore APIs, Storage download URLs, and Platform Backend `/v1/*` responses remain `NetworkOnly`.

---

## Section H: Operational Cost, Quotas & Billing Responsibilities

*(Important `VERIFIED BY OFFICIAL DOCUMENTATION` warning: Google Cloud Billing **Budget Alerts do NOT cap spending or stop billing**, and billing ingestion has reporting latency. Only Spark enforces a hard usage stop; Blaze accounts can incur charges beyond free tiers unless explicit programmatic billing-disable switches are configured—which halt all services.)*

| Service | Paid By | Free Quota (Official Docs) | Guaranteed $0 Operation? | Overage / Paid Triggers & Controls |
|---|---|---|---|---|
| **Firebase Auth (Email/Google)** | Platform (Hub) & Building (Tenant) | 50,000 MAU/month (`VERIFIED BY OFFICIAL DOCUMENTATION`) | Yes up to 50K MAU on Spark/Blaze | Standard buildings (10–200 units) stay well under 50K MAU ($0). |
| **Firebase Phone Auth (SMS)** | Platform (Hub) | Requires Blaze; ~10 free SMS/day (`VERIFIED BY OFFICIAL DOCUMENTATION`) | **No** (paid per SMS after 10/day) | Disabled by default on Free/low-cost onboarding; use Google/Email/Passkey primary; rate-limit SMS OTP strictly. |
| **Cloud Firestore** | Platform (Hub metadata) & Building (Tenant ledger) | 1 GiB, 50K reads/day, 20K writes/day, 20K deletes/day, 10 GiB/mo egress (`VERIFIED BY OFFICIAL DOCUMENTATION`, applies in `europe-west3` & `me-central1`) | Only on Spark (hard block at cap); Blaze bills overages | Enforce pagination (`limit(25)`), avoid collection-wide `onSnapshot`, configure early warning budget alerts on Blaze (not spending caps). |
| **Cloud Storage for Firebase** | Building Owner (Blaze only) | **0 free on Spark (unsupported)**; Blaze 5 GB Always Free ONLY in `us-central1`/`us-east1`/`us-west1` (`VERIFIED BY OFFICIAL DOCUMENTATION`) | **No** in `europe-west3` / `me-central1` | Compress receipt images client-side (<300 KB WebP/JPEG), cap uploads at 5 MiB, disclose regional billing before bucket creation. |
| **Cloud Functions v2 (Tenant)** | Building Owner (Blaze only) | 2M invocations/mo, 180K vCPU-s, 360K GiB-s; Cloud Build 2,500 min/mo; **Artifact Registry 0.5 GiB/mo** (`VERIFIED BY OFFICIAL DOCUMENTATION`) | Not on Spark (unavailable); Artifact Registry >0.5 GiB bills ~$0.10/GB-mo even at zero traffic | Essential for Sovereign Financial Enforcement; **must** attach Artifact Registry cleanup policies during onboarding to prune old container images. |
| **Platform Cloud Run (BFF)** | Platform Operator | 2M requests/month, 180K vCPU-sec free tier (`VERIFIED BY OFFICIAL DOCUMENTATION`) | Scaled to zero; paid above free tier | Funded by Freemium Pro subscriptions; protect with App Check + rate limits. |
| **IAM Credentials (`signBlob`)** | Platform / Tenant | No direct API request fee (`VERIFIED BY OFFICIAL DOCUMENTATION`) | Yes (unless Data Access audit logs enabled heavily) | Cache 50-min tenant ID tokens via SDK; avoid unnecessary custom token re-minting. |
| **App Check & reCAPTCHA Enterprise** | Platform & Building | 10,000 assessments/month per GCP Org/project (`VERIFIED BY OFFICIAL DOCUMENTATION`) | Only up to 10K/mo | Set App Check Token TTL to **7 days** (not 1 hour!) to minimize `assessment.create()` calls; avoid Replay Protection on routine reads. |
| **Backup & Data Egress** | Building Owner | Firestore 10 GiB/mo egress; Storage 1 GB Always Free US-only | **No** for large attachment exports | Client exports paginate on-demand; Blaze GCS backups stay in-region ($0 cross-region egress if bucket matches Firestore region). |
