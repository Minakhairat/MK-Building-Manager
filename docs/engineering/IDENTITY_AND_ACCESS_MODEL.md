# MK Building Manager — Identity, Federation & Access Model

**Document Status:** Phase 0.1 Reconciled Critical Architecture Analysis  
**Core Challenge:** Single Global User Identity across Multiple Independently Owned Firebase Projects  

---

## 1. The Core Technical Problem

In Firebase, **Authentication is strictly project-scoped** (`VERIFIED BY OFFICIAL DOCUMENTATION`):
- A user signing into the Platform Hub (`mk-platform-core`) receives a Firebase ID Token with `aud: "mk-platform-core"` and `iss: "https://securetoken.google.com/mk-platform-core"`.
- Building A's Firestore (`bldg-alpha-912`) ONLY accepts Firebase Auth tokens issued by `bldg-alpha-912`. Passing `mk-platform-core`'s ID Token directly to `bldg-alpha-912` Firestore results in `401 / permission-denied` because the project audience and signing keys do not match.
- Furthermore, Firebase Client SDK maintains separate `Auth` sessions per `FirebaseApp` instance (`getAuth(hubApp)` vs `getAuth(tenantApp)`).

**Design Objective:** Give each user **one global login** (`globalUid`) and seamless switching between Buildings A, B, and C in the PWA, **without** storing tenant credentials in the browser, **without** centrally storing tenant financial/resident data, and **without** trusting the Platform Hub blindly as a data bypass.

---

## 2. Evaluation of Viable Cross-Project Identity Approaches

### 2.1 `signJwt` vs `signBlob` vs `createCustomToken` (`VERIFIED BY OFFICIAL DOCUMENTATION`)
- Firebase Custom Tokens require an `RS256` JWT where `iss` and `sub` equal the tenant service account email, `aud` equals `https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit`, `exp <= iat + 3600`, and `uid` is 1–128 characters.
- When `firebase-admin` signs a custom token without a static private key JSON, it constructs the raw JWT bytes and calls **IAM Credentials `projects.serviceAccounts.signBlob`** (permission `iam.serviceAccounts.signBlob`, via `roles/iam.serviceAccountTokenCreator`)—**NOT** `signJwt` (`signJwt` imposes Google-managed JWT headers and validation incompatible with `firebase-admin`'s `IAMSigner`).

### Option 1: Platform-Brokered Custom Token Minting via Scoped IAM `signBlob` (`ARCHITECTURAL PROPOSAL` — `REQUIRES LIVE VALIDATION` on Spark)
**Mechanism:**
1. User authenticates once with `hubApp` (`Platform Auth`), obtaining `PlatformIdToken` (`sub = globalUid`).
2. When accessing Building A, the PWA calls `POST /v1/tenants/{buildingId}/session` with `PlatformIdToken`.
3. Platform Backend verifies `PlatformIdToken`, verifies building link or valid invitation intent, and signs a Firebase Custom Token (`uid: globalUid`) via **`projects.serviceAccounts.signBlob`** targeting a **tenant-local minimal service account** (`mk-auth-signer@bldg-alpha-912.iam.gserviceaccount.com`).
4. **Exact IAM Binding:** Building Owner grants `roles/iam.serviceAccountTokenCreator` to `mk-platform-broker@mk-platform-core.iam.gserviceaccount.com` **strictly on the `mk-auth-signer` service account resource** (NOT project-wide). Enabled APIs in Tenant Project: `iam.googleapis.com`, `iamcredentials.googleapis.com`, `identitytoolkit.googleapis.com`, `firestore.googleapis.com`.
5. PWA executes `signInWithCustomToken(getAuth(tenantApp), customToken)`.
6. **Building A's Firestore Security Rules remain the authoritative gatekeeper:** Rules check `request.auth.uid` against `/members/{request.auth.uid}` stored inside Building A's own Firestore.

- **Works on Spark (Free) Plan?** **`REQUIRES LIVE VALIDATION` (Test Suite T1).** IAM Credentials API has no per-request fee (`VERIFIED BY OFFICIAL DOCUMENTATION`), but cross-project `signBlob` on a Spark tenant project and acceptance of a zero-role `mk-auth-signer` `iss` by `identitytoolkit` have NOT been experimentally verified yet.
- **Security Implications & Revocation:** Platform Broker has zero Firestore/Storage IAM roles, and the Building Owner can revoke token-minting instantaneously by removing the IAM binding or deleting `mk-auth-signer`. However, while active, Platform Broker *can* mint a custom token for any `uid` for that tenant's Auth (mitigated in Option 2).

### Option 2: Tenant-Hosted Token Exchange Endpoint (Cloud Function v2 inside Tenant Project — Highest Sovereignty, Blaze Required)
**Mechanism:**
1. Building A deploys an open-source, MK-maintained HTTPS Cloud Function (`exchangePlatformToken`) inside Building A's own Firebase project.
2. PWA sends `PlatformIdToken` directly from browser to Building A's endpoint.
3. Building A's function verifies `PlatformIdToken` cryptographically against Google's public JWKS, checks Building A's `/members/{globalUid}` or `/invites`, and calls `admin.auth().createCustomToken(globalUid)` **entirely inside Building A**.

- **Works on Spark (Free) Plan?** **No (`VERIFIED BY OFFICIAL DOCUMENTATION`).** Cloud Functions v2 requires **Blaze**.
- **Security Implications:** **Maximum sovereignty.** Platform Backend has zero IAM access to Tenant Project and cannot mint tokens for Building A.

### Option 3: Custom OIDC Identity Provider via Firebase Identity Platform (Blaze Required)
- Custom OIDC providers require **Identity Platform** (Blaze tier) and add PWA redirect complexity. Deferred behind Option 2.

### Option 4 (Fallback #3 if PoC T1 Fails): Per-Tenant Federated Google/Email Sign-In with Local UID Mapping
- If cross-project `signBlob` fails on Spark AND an owner cannot enable Blaze, the user signs in globally on `hubApp` and completes a one-time Google/Email sign-in per tenant project, mapped via `/memberAuthLinks/{tenantAuthUid} -> canonicalMemberId`. Preserves strict tenant sovereignty at the cost of per-building first-time login prompts.

### Option 5: Central Platform Proxy for All Firestore Operations
- **Rejected:** Violates zero central processing/storage of financial/resident data and breaks offline persistence.

### Strategic Architecture Decision: **Dual-Mode Broker (`authBrokerMode`)**
- **Standard Mode:** Option 1 (Scoped IAM `signBlob` on `mk-auth-signer` — **gated on Test Suite T1 PoC**).
- **Sovereign Enterprise Mode (Blaze Required & Recommended for Production Financial Grade):** Option 2 (Tenant-Hosted Cloud Function token exchange).
- Both modes guarantee `TenantAuth.uid === PlatformAuth.uid (globalUid)`!

---

## 3. Global vs Tenant Identity Mapping & Lifecycle

### 3.1 Identity Invariant
`TenantAuth.uid === PlatformAuth.uid (globalUid)`

Maintaining identical UIDs across Platform Hub and every Tenant Project eliminates fragile cross-project UID translation tables and lets Building Firestore Security Rules work directly with `/members/$(request.auth.uid)`.

### 3.2 Account Deletion, Suspension & Recovery
- **Global Account Suspension (Platform-level abuse):** Platform stops issuing tenant session custom tokens for that `globalUid`; existing 1-hour Firebase ID tokens expire naturally.
- **Building Membership Removal (Tenant-level):** Building Admin sets `/members/{globalUid}.status = 'revoked'` inside Tenant Firestore (and in Blaze mode, the revocation Cloud Function calls `admin.auth().revokeRefreshTokens(globalUid)`). **Effect is immediate** in Firestore & Storage Security Rules and Cloud Functions (`status == 'active'` check fails regardless of cached ID token). Building B's project and `/members` are completely unaffected.
- **Global Account Deletion (GDPR/Right to Erasure):** Platform deletes `users/{globalUid}` and `userBuildingLinks`, and notifies active buildings or marks user tombstone; historical financial ledger references inside a building retain legal accounting attribution (`actorDisplayNameSnapshot` / `actorUid` immutable audit requirement—personal contact PII in `/members` can be anonymized by the Building Admin without breaking financial trial balances).

---

## 4. Building-Level RBAC & Permission Model

### 4.1 Role Hierarchy & Custom Capabilities
Every active member document `/members/{globalUid}` inside a Tenant Project carries:
- `role`: `'super_owner' | 'manager' | 'treasurer' | 'auditor' | 'owner' | 'tenant' | 'staff'`
- `isActive`: `boolean` (`status === 'active'`)
- `permissions`: Granular override flags (especially for `tenant` and `staff` accounts):
  - `canViewBuildingLedgerSummary` (boolean — typically `true` for owners, configurable `false` for tenants)
  - `canViewReserveFund` (boolean — typically `true` for owners, `false` for tenants)
  - `canViewUnitIds`: `string[]` (denormalized cache or verified via `/ownerships` & `/tenancies` docs)
  - `canSubmitPaymentProof`: `boolean`
  - `canApprovePayments`: `boolean` (strictly `treasurer` / `super_owner`)
  - `canManageUnitsAndMembers`: `boolean` (strictly `manager` / `super_owner`)
  - `canCreateMaintenance`: `boolean`
  - `canManageMaintenance`: `boolean`

### 4.2 Co-Owner & Multi-Unit Access Rules
- A user with `role: 'owner'` may hold 1..N active entries in `/unitOwnerships` (e.g., owns 100% of Apt 3A and 50% of Garage G-04).
- Security rules verify unit-scoped access by checking ownership/tenancy linkage documents (or deterministic composite-ID membership index docs like `/unitAccess/{unitId}_{globalUid}` maintained atomically during ownership/tenancy assignment so Firestore rules perform a fast, constant-cost `exists()` check without array scanning limits!).
- **Why `/unitAccess/{unitId}_{globalUid}`?** Firestore Security Rules cannot run queries (`where`) or loop over arbitrary arrays inside rules cleanly. Deterministic composite document IDs (`get(/databases/$(database)/documents/unitAccess/$(unitId + '_' + request.auth.uid))`) enable $O(1)$ rule verification of unit ownership, ownership share, and tenant permission flags!

### 4.3 Independent Tenant Accounts & Permission Isolation
- Tenants have their own `globalUid` and `/members/{globalUid}` (`role: 'tenant'`).
- A Tenant's `/unitAccess/{unitId}_{globalUid}` record includes `accessType: 'tenant'`, `tenancyId`, and `tenantPermissions`:
  - `visibleChargeCategories`: e.g., `['monthly_operating', 'water_meter', 'cleaning']` (excludes `'capital_reserve'`, `'facade_renovation'`).
  - `canViewOwnerBalance`: `false` (default — tenant sees only charges allocated to tenant responsibility, never the landlord's historical arrears or private owner statement).
  - `canPayOnlineOrSubmitProof`: `boolean`.
- When a lease ends (`tenancy.status = 'ended'`), `unitAccess` for that tenant is deactivated (`isActive = false`), immediately revoking access to new unit statements while preserving the tenant's own past payment receipts if configured.

---

## 5. Invitation & QR Onboarding Security

### 5.1 Two Distinct Invitation Types (Never Conflated)
1. **Platform Building Registration Invite (Platform Hub):**
   - Gates *who* can register a new building on MK Building Manager.
   - Stored hashed (`sha256(code + pepper)`) in Platform Firestore `/registrationInvites/{inviteId}`.
   - Redeemed atomically on Platform Backend (`POST /v1/buildings/register-intent`).
2. **Building Member Invite (Tenant Project):**
   - Gates *who* can join Building X and with *what* role/unit assignment.
   - Stored in Tenant Firestore `/invites/{inviteId}` with:
     - `codeHash` (SHA-256 of 8–10 char high-entropy alphanumeric code, e.g., Crockford Base32 excluding ambiguous `0/O, 1/I/L`).
     - `intendedRole`, `unitAssignments` (optional pre-linked units + ownership bps / tenant scope).
     - `expiresAt` (default 7 days, configurable 1h–30d).
     - `maxUses` (default 1; >1 allowed only for bounded general resident onboarding requiring admin approval).
     - `requiresAdminApproval` (boolean — if `true`, joining creates a `pending_approval` member record until admin confirms).

### 5.2 QR Code Payload Design
- QR encodes a universal HTTPS App Link:  
  `https://app.mkbuilding.com/join?b={buildingId}&c={inviteCode}`
- **Never** embed Firebase admin tokens, personal emails, phone numbers, or unit financial balances inside QR URLs.
- Rate-limiting: Platform Backend + Tenant invite redemption enforce exponential backoff / App Check to prevent brute-forcing 8-character invite codes.

### 5.3 Invite Redemption Sequence (Zero Pre-Auth Exposure)
Problem: A new user scanning a QR code isn't a member of Building A yet, so Building A's Firestore Rules must NOT let arbitrary authenticated users read `/invites`.
Solution:
- User signs into `hubApp` (`globalUid`).
- PWA submits `{ buildingId, inviteCode }` to `POST /v1/invitations/redeem-session`.
- Platform Backend verifies App Check + rate limit, mints a short-lived `customToken` with a custom claim `{ inviteRedeeming: true }`.
- Even better on Spark without reading `/invites` publicly: Store invite document ID deterministically or look up `/inviteHashes/{sha256(inviteCode)}` (readable ONLY via `get`—never `list`!—by authenticated users holding `inviteRedeeming` claim, or verified inside Tenant Cloud Function when on Blaze).
- Because `allow list: if false;` and `allow get: if request.auth != null;` on `/inviteLookup/{codeHash}` (containing only `inviteId`, `expiresAt`, `status`—no PII), guessing a high-entropy 10-char Crockford Base32 code (~50 bits of entropy) behind App Check + rate limiting is computationally infeasible, and **zero** member or unit data is exposed during redemption.

---

## 6. Open Technical Questions (Phase 0.1 Status)

1. **`[REQUIRES LIVE VALIDATION]` Cross-Project `signBlob` & Zero-Role Service Account Validation:** Execute Test Suite T1 (`ID-01`..`ID-06`) in a live GCP sandbox to confirm whether `iam.serviceAccounts.signBlob` works cross-project on a **Spark** tenant project and whether `identitytoolkit` accepts tokens signed by a service account with zero project-level roles (vs requiring `roles/firebaseauth.admin` on `mk-auth-signer`).
2. **`[VERIFIED/CLOSED IN 0.1.1]` Firestore Persistence Switching:** Tenant Firestore instances now mandate `memoryLocalCache()` (RAM-only) to avoid `clearIndexedDbPersistence` `failed-precondition` multi-tab locks and shared-device leakage; live test `L5` verifies zero tenant data on disk across user switches. Auth persistence (`browserLocalPersistence` vs `browserSessionPersistence` on shared devices) remains configurable.
3. **`[VERIFIED BY OFFICIAL DOCUMENTATION]` Phone SMS OTP Cost & Blaze Requirement:** Firebase Phone Auth requires Blaze and charges per SMS beyond ~10/day (high MENA rates); keep Email/Password + Google Sign-In as primary global auth methods.
