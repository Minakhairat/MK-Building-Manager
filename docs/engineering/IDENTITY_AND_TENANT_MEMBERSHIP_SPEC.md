# E-02 — MK Building Manager: Identity & Tenant Membership Specification

**Document ID:** `E-02`  
**Program Phase:** Phase E — Production Architecture & Security Design (**Architecture-Only / ZERO Cloud Execution**)  
**Date:** 2026-12-05  
**Extends & Reconciles:** `IDENTITY_AND_ACCESS_MODEL.md` (Phase 0.1) + Mandatory Technical Decisions #1, #2, #3, #7  

---

## 1. Core Identity Problem & Verified Platform Constraints

1. **Firebase Auth Is Project-Scoped `[VERIFIED BY OFFICIAL DOCUMENTATION]`:**  
   An ID token issued by `mk-platform-hub` carries `aud: "mk-platform-hub"` and `iss: "https://securetoken.google.com/mk-platform-hub"`. A customer's Tenant Firestore (`bldg-alpha-01`) cryptographically rejects Hub ID tokens because both audience and signing keys differ (`https://firebase.google.com/docs/auth/admin/verify-id-tokens`, accessed `2026-12-05`).
2. **Custom Token Signing Requires `iam.serviceAccounts.signBlob` `[VERIFIED BY OFFICIAL DOCUMENTATION]`:**  
   When Firebase Admin SDK runs `createCustomToken()` without a downloaded private-key JSON file, it calls Google Cloud IAM Credentials API `projects.serviceAccounts.signBlob` requiring `roles/iam.serviceAccountTokenCreator` (`https://firebase.google.com/docs/auth/admin/create-custom-tokens`, `https://cloud.google.com/iam/docs/creating-short-lived-credentials`, accessed `2026-12-05`).
3. **ID Token 1-Hour Lifetime & Revocation Lag `[VERIFIED BY OFFICIAL DOCUMENTATION]`:**  
   Firebase ID tokens remain cryptographically valid for up to **1 hour** even after `admin.auth().revokeRefreshTokens(uid)` is called (`https://firebase.google.com/docs/auth/admin/manage-sessions`, accessed `2026-12-05`). Therefore, **revocation MUST NEVER rely solely on token expiry or custom claims**.

---

## 2. Global Identity + Tenant Membership Model

### 2.1 Canonical Identity Invariant (`[ARCHITECTURAL PROPOSAL]`)
$$\text{TenantAuth.uid} \equiv \text{PlatformAuth.uid} \equiv \text{globalUid}$$
- Users sign in **once** to the Hub (`hubApp`) via Email/Password or Google Sign-In (Phone SMS OTP deferred due to Blaze per-SMS MENA costs).
- Every Tenant Firebase project mints its tenant-local session using the exact same `uid = globalUid` string.
- **No Global Access Implies Tenant Access (`BD-09`):** Holding a valid `globalUid` grants **zero** access to any building until an active `/members/{globalUid}` document with `status == 'active'` exists inside that building's own Firestore.

### 2.2 Separation of Registry Hint vs Authoritative Membership
| Layer | Store | Authority | Purpose |
|---|---|---|---|
| **Global Identity** | Hub Auth + Hub `/users/{globalUid}` | Hub (`Account P`) | Authentication, locale, numeral preference, global suspension |
| **Building Routing Hint** | Hub `/users/{globalUid}/buildingLinks/{buildingId}` | **Non-Authoritative Hint Only** | Renders Building Switcher UI & public `firebaseWebConfig` |
| **Authoritative Membership & Role** | Tenant `/members/{globalUid}` | **Tenant Project (`Account A/B/C`)** | Sole source of truth for RBAC, `status`, `permissions`, `sessionEpoch` |
| **Constant-Time Unit Scope Index** | Tenant `/unitAccess/{unitId}_{globalUid}` | **Tenant Project (`Account A/B/C`)** | $O(1)$ Firestore Rules check (`exists()`/`get()`) for owner vs tenant unit visibility |

---

## 3. Cross-Project Authentication Architecture Analysis (Mandatory Decisions #1, #2, #3)

Every viable cross-project authentication model was evaluated against sovereignty (`BD-01`–`BD-07`), Spark vs Blaze (`BD-18`–`BD-20`), and blast radius:

| Option | Mechanism | Requires Firebase Auth in Each Tenant? | Requires Central Broker? | Uses Custom Tokens? | Requires Cross-Project `signBlob`? | Works on Spark? | Production Security Verdict |
|---|---|---|---|---|---|---|---|
| **Model A (Preferred — Sovereign Blaze)** | **Tenant-Local Signer Cloud Function (`exchangePlatformToken`)** inside Tenant Project verifies Hub `PlatformIdToken` via Google's public JWKS (`https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com`), checks Tenant `/members/{uid}` or `/inviteLookup/{hash}`, and calls `admin.auth().createCustomToken(uid)` **inside the Tenant project itself** (using the Tenant's own local service account). | **YES** | **NO** (Hub only issues `PlatformIdToken`) | **YES** (minted tenant-locally) | **NO** (same-project local signing only) | **NO** (Blaze required for Cloud Functions v2) | **RECOMMENDED PRODUCTION STANDARD (`BD-20`)** — Zero Platform IAM on tenant; Hub compromise cannot forge Tenant tokens without forging Google-signed Hub Auth JWTs & passing Tenant `/members` check. |
| **Model B (Standard / Spark Candidate — UNVERIFIED)** | **Central Identity Broker (`Hub BFF`)** validates `PlatformIdToken` and calls cross-project `iam.serviceAccounts.signBlob` against a tenant-local zero-role SA (`mk-auth-signer@<tenant>.iam.gserviceaccount.com`). | **YES** | **YES** | **YES** (minted centrally) | **YES** (`roles/iam.serviceAccountTokenCreator` granted by Tenant Owner to Hub SA) | **`[REQUIRES LIVE VALIDATION]`** (Test `L1`) | **CONDITIONAL / LOWER SOVEREIGNTY** — Not recommended for production finance because Hub compromise could mint custom tokens for existing active Tenant UIDs. Acceptable only if Spark non-financial sandbox validates `L1`. |
| **Model C (Fallback — Per-Tenant Direct Auth)** | User signs in directly to Tenant Firebase Auth (Google/Email) on first visit to each building; Tenant stores `/memberAuthLinks/{tenantUid} -> canonicalMemberId`. | **YES** | **NO** | **NO** | **NO** | **YES** | **FALLBACK #3 ONLY** — Preserves full sovereignty on Spark without cross-project `signBlob`, but degrades multi-building UX (`BD-09`). |
| **Model D (Custom OIDC Provider via Identity Platform)** | Tenant upgrades Auth to Identity Platform and trusts Hub as an OIDC IdP. | **YES** (Identity Platform) | **YES** (OIDC Issuer) | **NO** | **NO** | **NO** (Blaze + Identity Platform pricing) | **DEFERRED** — Higher operational complexity and cost than Model A with no sovereignty gain. |
| **Model E (Central Proxy for All Tenant Data)** | Hub backend queries Tenant Firestore on behalf of users. | No | Yes (Full Data Proxy) | No | No | No | **REJECTED (`ADR-012`)** — Violates `BD-10` (Hub processes financial data) & breaks direct tenant isolation. |

### 3.1 Explicit Honesty Statement on Cross-Project `signBlob` (Decision #2)
- **What is known `[VERIFIED BY OFFICIAL DOCUMENTATION]`:** `createCustomToken` uses `iam.serviceAccounts.signBlob` via `roles/iam.serviceAccountTokenCreator`, and the IAM Credentials API (`iamcredentials.googleapis.com`) does not carry a separate per-call fee.
- **What is unknown `[REQUIRES LIVE VALIDATION]`:**
  1. Whether cross-project `signBlob` targeting a **zero-project-role** `mk-auth-signer` inside a **Spark (no-billing)** tenant project succeeds end-to-end and is accepted by `identitytoolkit.googleapis.com` (`signInWithCustomToken`) without requiring `roles/firebaseauth.admin` or Blaze billing.
  2. Whether Tenant-Local `exchangePlatformToken` (Model A, Sovereign Blaze) succeeds using the Tenant's dedicated `mk-tenant-fn-sa` with same-project `roles/iam.serviceAccountTokenCreator` only.
- **How to verify:** Owner-authorized Live PoC Tests `L1` (Model B on `mk-tenant-spark-poc` + `mk-tenant-blaze-poc`) and `L3` (Model A on `mk-tenant-blaze-poc`). **Do NOT claim cross-project `signBlob` feasibility as proven until `L1` passes with raw evidence.**
- **Blocks implementation?** Blocks **Standard/Spark broker mode**; does **NOT** block Sovereign Blaze Mode (Model A uses same-project signing inside Tenant Cloud Functions v2, verified in `L3`).

---

## 4. Roles & Least-Privilege Authorization Matrix

Each active `/members/{globalUid}` inside a Tenant project holds **one primary role** plus explicit capability flags (aligned with Arabic governance roles & DEMO roles):

| Role Code | Arabic Governance Title | Scope | Financial Posting | Dual-Control Expense Approval | Member/Invite Admin | Data Visibility |
|---|---|---|---|---|---|---|
| `association_president` *(maps to `super_owner`)* | رئيس اتحاد الملاك | Full Building | Can post assessments, approve payments, approve/post expenses, reverse transactions | **YES** (can approve Treasurer's/Manager's pending expenses; **cannot self-approve**) | **YES** (incl. revoke members, change policies, export backups) | Full Building |
| `treasurer` | أمين الصندوق | Financial Ops | Can post assessments, approve payments, log expenses (<= threshold immediate; > threshold queues), reverse transactions | **YES** (can approve President's/Manager's pending expenses; **cannot self-approve**) | Read-only members | Full Financial & Statements |
| `manager` | مدير المبنى / عضو مجلس إدارة | Operational Ops | Can draft assessments & submit expenses (**all expenses queue for dual-control approval**); **cannot** approve payments or post ledger directly | **NO** | Can manage units, maintenance, announcements, resident invites (not finance roles) | Operational + Building Summary |
| `auditor` | مراقب مالي / مراجع | Read-Only Audit | **NONE** | **NO** | **NONE** | Read-only on Ledger, AuditLogs, Statements, Budgets, Vouchers |
| `owner` | مالك وحدة | Owned Units (1..N) | **NONE** (can only submit `PaymentSubmission` proofs for owned units) | **NO** | **NONE** | Own `UnitStatement` (1..N), `ConsolidatedOwnerStatement`, own `PaymentSubmissions`, optional building summary (`canViewBuildingLedgerSummary`) |
| `tenant` | مستأجر | Leased Unit(s) Only | **NONE** (can submit `PaymentSubmission` only if `tenantPermissions.canSubmitPaymentProof == true`) | **NO** | **NONE** | **Strictly Scoped:** Only `occupant_payable` charges on active leased unit + own receipts; **DENIED** owner arrears, capital reserve (`3020`), owner obligations, and building bank balances |

> **Least-Privilege Rule:** Every Tenant Cloud Function and Firestore Rule verifies `/members/$(uid).status == 'active'` AND explicit role/unit permissions on **every request**. Custom token claims are never treated as sufficient authorization without reading authoritative Firestore state.

---

## 5. Multi-Building Membership & Multi-Unit Ownership

1. **Multi-Building Membership:**
   - A user with `globalUid = U1` can be `association_president` in Building A, `owner` in Building B, and `tenant` in Building C.
   - Hub `users/U1/buildingLinks` lists `[A, B, C]` purely for navigation.
   - Each building maintains its own independent `/members/U1` document. Revoking `U1` in Building A changes zero state in Buildings B or C.
2. **Multi-Unit Ownership & Co-Ownership:**
   - An owner holding 3 units (e.g., `A-101`, `A-201`, `C-001`) has 3 active `/ownerships` records and 3 `/unitAccess/{unitId}_{uid}` index documents.
   - Separate **Unit Statements** query `unitCharges` & `payments` by `unitId` (authorized via `unitAccess/{unitId}_{uid}`).
   - **Consolidated Owner Statement** aggregates `ownerObligations` & unit balances across all `unitId`s owned by `ownerUid` (computing Gross Receivables `1200` and Advance Credits `2100` independently, never netting one unit's advance against another unit's debt unless explicitly configured).

---

## 6. Invitation Lifecycle & QR Onboarding Security

```mermaid
stateDiagram-v2
  [*] --> active: Admin creates invite\n(codeHash = SHA-256(10-char Base32 + buildingSalt),\nexpiresAt, maxUses, intendedRole, unitAssignments)
  active --> redeemed: Valid user redeems via Cloud Function\n(atomic usedCount++ check <= maxUses)
  redeemed --> active: usedCount < maxUses
  redeemed --> exhausted: usedCount == maxUses
  active --> expired: serverTimestamp() > expiresAt
  active --> revoked: Admin revokes invite immediately
  exhausted --> [*]
  expired --> [*]
  revoked --> [*]
```

### 6.1 Invitation Security Controls
1. **Entropy & Hashing:** Invite codes use **10-character Crockford Base32** (~50 bits entropy, omitting ambiguous `0/O/1/I/L`). Only `codeHash = SHA-256(normalizedCode + buildingInvitePepper)` is stored in Firestore (`/inviteLookup/{codeHash}`)—never plaintext codes after creation display.
2. **QR Payload Hygiene:** QR encodes strictly `https://app.mkbuilding.com/join?b={buildingId}&c={inviteCode}` — **zero** PII, tokens, unit balances, or admin secrets.
3. **Zero Pre-Auth Enumeration:** `/invites` and `/inviteLookup` set `allow list: if false;`. In Sovereign Blaze Mode, redemption executes exclusively inside Tenant Cloud Function `redeemMemberInvite` (App Check enforced + per-IP/UID exponential backoff: max 5 failures / 15 min) which atomically validates `status == 'active'`, `now <= expiresAt`, `usedCount < maxUses`, creates `/members/{globalUid}` (in `active` or `pending_approval` state), creates `/unitAccess` docs, increments `usedCount`, and appends an `AuditLog`.
4. **Role Escalation Prevention:** Invites for privileged roles (`association_president`, `treasurer`) can only be minted by `association_president`, enforce `maxUses == 1`, shorter TTL (<= 24 hours), and mandatory confirmation step.

---

## 7. Membership Revocation & Active Session Termination (Mandatory Decision #7)

### 7.1 Why Revocation Is Hard in Firebase (`[VERIFIED BY OFFICIAL DOCUMENTATION]`)
Calling `admin.auth().revokeRefreshTokens(uid)` prevents new ID tokens from being minted, **but existing ID tokens remain valid for up to 60 minutes** (`https://firebase.google.com/docs/auth/admin/manage-sessions`, accessed `2026-12-05`). Additionally, open Firestore `onSnapshot` listeners do not automatically disconnect solely from Auth refresh revocation unless a Security Rule re-evaluation fails.

### 7.2 Defense-in-Depth 4-Layer Immediate Revocation Architecture (`[ARCHITECTURAL PROPOSAL]`)
When an authorized admin executes `revokeMemberAccess(targetUid, reason)`:
1. **Layer 1 — Atomic Authoritative State Flip (Immediate, < 1 second):**
   - Tenant Cloud Function atomically sets `/members/{targetUid}.status = 'revoked'`, increments `/members/{targetUid}.sessionEpoch += 1`, sets `revokedAt = serverTimestamp()`, and flips all `/unitAccess/*_{targetUid}.isActive = false`, writing an immutable `AuditLog`.
   - **Immediate Enforcement:** Because every Tenant Firestore Rule and Storage Rule (or custom-token-checked Function) checks `get(/databases/$(database)/documents/members/$(request.auth.uid)).data.status == 'active'`, **every subsequent Firestore read/write and every Cloud Function call is denied immediately**, even with a non-expired ID token.
   - *Storage Caveat (Important Honesty):* Firebase Storage Security Rules (`storage.rules`) can read Firestore documents via cross-service rules `firestore.get(/databases/(default)/documents/members/$(request.auth.uid)).data.status == 'active'` (`[VERIFIED BY OFFICIAL DOCUMENTATION]`, `https://firebase.google.com/docs/storage/security/rules-conditions#cross-service_security_rules`, accessed `2026-12-05`). Enabling cross-service Firestore checks in `storage.rules` closes the 60-minute Storage gap! (Note: each cross-service `firestore.get()` counts as a billed Firestore read; verify latency/cost in `L1`/`L2`.)
2. **Layer 2 — Server-Side Token Revocation:**
   - Cloud Function calls `admin.auth().revokeRefreshTokens(targetUid)` inside the Tenant Project AND checks `verifyIdToken(idToken, true)` (`checkRevoked = true`) inside every Tenant Cloud Function (`[VERIFIED BY OFFICIAL DOCUMENTATION]`).
3. **Layer 3 — Active Client Listener & RAM Termination (PWA):**
   - The PWA maintains a dedicated real-time listener on `/members/{currentUid}` for the active building.
   - As soon as `status !== 'active'` (or Firestore returns `permission-denied` on any active listener), the PWA **immediately**:
     1. Calls `unsubscribe()` on all active Tenant Firestore listeners,
     2. Clears all React financial state and `memoryLocalCache()` via `terminate(tenantFirestore)` + `deleteApp(tenantApp)`,
     3. Signs out of `tenantAuth`,
     4. Redirects to the Building Switcher with a revocation notice.
4. **Layer 4 — Hub Routing Cleanup (Best-Effort Async):**
   - Hub marks `users/{targetUid}/buildingLinks/{buildingId}.linkStatus = 'revoked_hint'` (convenience UX only; never relied upon for security).

### 7.3 Unresolved Verification Question (Decision #7)
- **What is known:** Cross-service `firestore.get()` in Storage Rules and `verifyIdToken(token, true)` in Cloud Functions are documented Firebase capabilities; Firestore Rules re-evaluate active `onSnapshot` listeners when referenced documents change (`[VERIFIED BY OFFICIAL DOCUMENTATION]`).
- **What is unknown `[REQUIRES LIVE VALIDATION]`:** Exact propagation latency (ms/seconds) for active `onSnapshot` listener termination across Chrome and physical iOS Safari Home-Screen PWA, plus cross-service Storage Rule read rejection behavior on cached signed URLs vs Firebase SDK downloads.
- **How to verify:** Live PoC Tests `L1-REV-1..4` and `L5` (Chrome + physical iOS Safari).
- **Blocks implementation?** Blocks **production launch sign-off** (must pass in `L1`/`L5` before onboarding real buildings); does not block Phase F emulator implementation.
