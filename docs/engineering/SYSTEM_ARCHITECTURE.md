# MK Building Manager — System Architecture

**Document Status:** Phase 0.1 Reconciled Architecture Specification  
**Architecture Style:** Federated Control Plane / Sovereign Tenant Data Plane (PWA + Multi-Project Firebase)  

---

## 1. Architectural Thesis

MK Building Manager solves a rare structural requirement: **multi-tenant SaaS UX with single-tenant data ownership**.

Instead of a classic multi-tenant database where every building shares tables partitioned by `building_id`, MK Building Manager separates the system into two strictly isolated planes:

1. **Platform Control Plane (Central Platform Project + Platform Backend API):**
   - Owns **Global User Identity**, **Building Registration Invitations**, **Tenant Directory Pointers** (project ID + public Firebase config + unauthoritative UI routing hints), **Freemium Subscriptions & Entitlements**, and **Cross-Tenant Token Federation Broker**.
   - **Prohibition:** Never stores financial ledgers, invoices, receipts, maintenance photos, resident lists, or private building documents.

2. **Sovereign Tenant Data Plane (One Independent Firebase Project per Building):**
   - Owned by the building owner's Google account.
   - Hosts its own **Firebase Authentication** (federated identities), **Cloud Firestore** (units, memberships, ownerships, assessments, append-only financial ledger, audit logs), **Firebase App Check**, and—when on Blaze—**Cloud Storage** (payment proofs, expense vouchers, building documents) and **Tenant Cloud Functions v2** (required for server-side preventive financial posting).
   - Enforces all data access independently via **Tenant Firestore & Storage Security Rules**, and enforces accounting invariants inside **Tenant Cloud Functions** (Blaze Production Grade).

---

## 2. High-Level Topology

```
+-----------------------------------------------------------------------------------+
|                        CLIENT: MK Building Manager PWA                            |
|  [React + TypeScript + Vite PWA]  [RTL/LTR i18n]  [RAM memoryLocalCache / App Shell]   |
|                                                                                   |
|  Firebase App Registry (In-Memory):                                               |
|   ├── hubApp    --> Platform Central Firebase Project (Auth + Minimal Profile)    |
|   └── tenantApp --> Active Building Firebase Project (Auth + Firestore + Storage) |
+-------------------+---------------------------------------+-----------------------+
                    |                                       |
     1. Global Auth | 2. Token Exchange &                   | 4. Direct Encrypted
        & Hub Ops   |    Onboarding / Billing               |    Data Plane Ops
                    v                                       v
+---------------------------------------+   +---------------------------------------+
|       PLATFORM CONTROL PLANE          |   |    TENANT DATA PLANE (Building N)     |
|                                       |   |    (Owned by Building Owner Account)  |
|  [Platform Auth Project]              |   |                                       |
|   - Global UIDs & Login Methods       |   |  [Tenant Firebase Auth]               |
|                                       |   |   - Accepts Custom Tokens / OIDC      |
|  [Platform Backend (BFF / Cloud Run)] |   |                                       |
|   - Verifies Platform ID Tokens       |   |  [Tenant Cloud Firestore]             |
|   - Validates Tenant Link & Invites   |   |   - Units, Owners, Tenants, RBAC      |
|   - Mints Tenant Custom Tokens*       |   |   - Invoices, Ledger, Payments, Audit |
|   - Orchestrates Firebase Onboarding  |   |   - Strict Security Rules Gatekeeper  |
|   - Manages Freemium Billing/Webhooks |   |                                       |
|                                       |   |  [Tenant Cloud Storage]               |
|  [Platform Control Firestore]         |   |   - Payment Proofs, Expense Receipts  |
|   - buildingRegistry (pointers only)  |   |   - Bylaws, Contracts                 |
|   - userBuildingLinks (routing only)  |   |                                       |
|   - registrationInvites, subscriptions|   |  [Optional: Tenant Functions (Blaze)] |
+---------------------------------------+   +---------------------------------------+
```

*\*See `IDENTITY_AND_ACCESS_MODEL.md` for the critical architectural comparison between Platform-delegated token minting (works on Spark) vs Tenant-hosted Cloud Function token exchange (requires Blaze) vs Identity Platform OIDC.*

---

## 3. Core Architectural Components & Domain Boundaries

### 3.1 PWA Client Shell (`src/`)
Structured around strict domain isolation and dependency inversion:
- **`platform-client` module:** Manages global authentication (`hubApp`), user profile preferences (locale `ar`/`en`, active building pointer), building switcher metadata, and registration invite redemption.
- **`tenant-connection` module:** Dynamically initializes, isolates, switches, and terminates secondary `FirebaseApp` instances (`tenant_${globalUid}_${buildingId}`) configured with **`memoryLocalCache()`** (RAM-only cache for financial/resident data—zero IndexedDB disk persistence for sensitive tenant collections).
- **`domain/financial` module:** Pure, deterministic TypeScript financial engine (minor-unit integer arithmetic, allocation calculators, rounding remainder distribution, statement aggregators) shared by client previews and Tenant Cloud Functions.
- **`domain/property` module:** Unit hierarchy, ownership intervals, basis-point splits, tenant lease scopes.
- **`repositories/` layer:** Adapter implementations against Tenant Firestore, Tenant Storage (Blaze), and Tenant Cloud Functions, enforcing `idempotencyKey` and online-only guards for financial mutations.
- **`pwa/` layer:** Workbox-powered Service Worker (`NetworkOnly` for authenticated Firebase/API/Storage traffic), Web App Manifest (`dir="rtl"`, `lang="ar"`), app shell precaching, update prompt lifecycle, and isolated offline draft storage.

### 3.2 Platform Backend Service (Control Plane API)
Why is a lightweight stateless Platform Backend (Node.js/TypeScript on Cloud Run) mandatory rather than a pure SPA?
1. **Safe Firebase Onboarding:** Browser clients must NEVER hold long-lived Google OAuth tokens, Firebase Admin SDK credentials, or service account private keys.
2. **Cross-Project Identity Bridging:** Minting a Firebase Custom Token for `TenantProject` via IAM `signBlob` (`ARCHITECTURAL PROPOSAL`, `REQUIRES LIVE VALIDATION` on Spark) requires authenticated server-to-GCP IAM credentials—impossible and unsafe in browser JS.
3. **Registration Invitation Enforcement:** Preventing unauthorized creation of buildings on the platform requires server-verified single-use invitation validation.
4. **Subscription & Payment Gateway Webhooks:** Stripe/Paymob/Fawry/Moyasar billing webhooks must be verified server-side using webhook secrets before updating entitlements.
5. **Signed Entitlement Issuance:** Issuing short-lived cryptographically signed entitlement claims (`BuildingEntitlementJWT`) prevents trivial client-side tampering with paid-tier limits.

### 3.3 Platform Control Database (Minimal Metadata Only)
Stores strictly non-sensitive routing and commercial state:
- `users/{globalUid}`: `displayName`, `preferredLocale`, `createdAt`, `lastSeenAt` (NO resident unit details, NO balances).
- `users/{globalUid}/buildingLinks/{buildingId}`: `buildingId`, `buildingDisplayName`, `tenantProjectId`, `roleHint`, `joinedAt`, `status`.
- `buildings/{buildingId}`: `tenantProjectId`, `firebaseWebConfig` (public keys only: `apiKey`, `authDomain`, `projectId`, `storageBucket`, `appId`), `onboardingStatus`, `ownershipVerificationStatus`, `authBrokerMode`, `planTier`, `entitlementVersion`, `ownerGlobalUid`.
- `registrationInvites/{inviteHash}`: Hashed invite code, `maxUses`, `usedCount`, `expiresAt`, `createdBy`.
- `subscriptions/{buildingId}`: Plan state, billing customer ID, grace period, feature flags.

---

## 4. End-to-End Critical Flows

### 4.1 Global Login & Building Workspace Initialization
1. User opens MK Building Manager PWA -> authenticates against `hubApp` (`Platform Auth`).
2. PWA fetches `users/{globalUid}/buildingLinks` (or queries Platform Backend `/v1/me/buildings`).
3. User selects Building A (or auto-loads last active building).
4. PWA calls Platform Backend `POST /v1/tenants/{buildingId}/session` with `Authorization: Bearer <PlatformIdToken>`.
5. Platform Backend verifies `PlatformIdToken`, confirms `buildingId` is active and not suspended for abuse, checks `userBuildingLinks` (or member invite token if joining), and returns a short-lived `tenantCustomToken` (scoped to `globalUid`) + public `firebaseWebConfig` + signed `entitlementToken`.
6. PWA initializes `tenantApp = initializeApp(firebaseWebConfig, buildingId)` and runs `signInWithCustomToken(getAuth(tenantApp), tenantCustomToken)`.
7. **Authoritative Gatekeeper:** PWA reads `/members/{globalUid}` from **Building A's own Firestore**. Building A's Firestore Security Rules independently verify `request.auth.uid == globalUid` and `member.status == 'active'`. If the building admin revoked the user locally in Building A even before Platform link cleanup, Building A's Firestore immediately denies all reads and writes!

### 4.2 Member Joining via Invitation Code / QR
1. Building Admin generates an invite in Building A:
   - Creates `/invites/{inviteId}` inside **Building A's Firestore** (storing `codeHash`, `role`, `unitIds`, `ownershipBps`, `expiresAt`, `maxUses`, `status: 'active'`).
   - QR / Share link encodes `{ buildingId, inviteCode }` (never sensitive PII).
2. Invited Resident scans QR or enters code in PWA (after authenticating with Global Account).
3. PWA calls `POST /v1/invitations/resolve` -> looks up `buildings/{buildingId}` public config + mints a **restricted onboarding custom token** (or `pre_member` claim) for `globalUid` on Building A.
4. PWA signs into Building A with `signInWithCustomToken`, then executes an atomic Firestore transaction (or tenant Cloud Function) in Building A:
   - Reads `/invites/{inviteId}` where `codeHash == sha256(inviteCode)` and `status == 'active'` and `now < expiresAt`.
   - Creates `/members/{globalUid}` with the invite's scoped role and unit links.
   - Marks invite consumed (increments `uses` / sets `status: 'redeemed'`).
5. PWA notifies Platform Hub `POST /v1/me/buildings/{buildingId}/register-link` to add the routing pointer to `userBuildingLinks` for future quick switching.

---

## 5. Offline PWA Behavior, Cache Security & Synchronization Policy

Progressive Web Apps run in unreliable mobile networks (basements, elevators, weak 4G). However, **financial ledgers cannot tolerate blind offline eventual consistency**, and **shared devices / multi-tab browsers cannot safely rely on plaintext Firestore IndexedDB persistence (`VERIFIED BY OFFICIAL DOCUMENTATION`: `clearIndexedDbPersistence` fails with `failed-precondition` while active or across open tabs)**. Therefore, MK Building Manager enforces **`memoryLocalCache()`** for Tenant Firestore plus a **Three-Tier Operation Policy**:

| Tier | Connectivity Requirement | Examples | Cache & Sync Mechanism |
|---|---|---|---|
| **Tier 1: Offline App Shell & Online RAM Read Cache** | App shell works offline; live financial/resident data requires online session (`memoryLocalCache()`) | Unit statements, owner statements, announcements, unit directory | Workbox caches static app shell only; Tenant Firestore uses `memoryLocalCache()` (RAM-only, evaporates on tab close/sign-out) |
| **Tier 2: Offline-Queueable Non-Financial Drafts** | Queued offline, synced on reconnect | Maintenance request drafts (strictly non-ledger, scoped to current session/user) | User-scoped local draft store wiped unconditionally on sign-out (`NetworkOnly` in Workbox) |
| **Tier 3: Strictly Online Server-Enforced** | **Blocked offline** (and **unavailable on Spark**) | Approving/rejecting payment proofs, recording manual cash payments, generating monthly assessments, creating reversals, editing ownership splits, redeeming invites | UI disables commit when `!navigator.onLine`; executes strictly inside **Blaze Tenant Cloud Functions v2** with `idempotencyKey` |

### 5.1 Mandatory Shared-Device, Multi-Tab & Stale-Membership Safeguards
1. **Zero Disk Persistence for Sensitive Tenant Collections:** Because `memoryLocalCache()` stores zero Firestore records in IndexedDB, tab crashes, unclosed sessions, iOS Safari WebKit lock bugs, and multi-tab `clearIndexedDbPersistence` `failed-precondition` errors cannot leak prior user/building financial records on disk.
2. **Sign-Out & User-Switch Cleanup:** Signing out or switching `globalUid` unsubscribes all listeners, executes `terminate(db)` + `deleteApp(tenantApp)`, wipes any Tier-2 draft stores, and forces a clean re-initialization.
3. **Live Membership Verification & Limitations:** On session start, active `onSnapshot` listeners, and reconnect, the PWA verifies `/members/{globalUid}` from server. If `status !== 'active'` or `PERMISSION_DENIED`, the PWA immediately terminates `tenantApp` and exits the building workspace. *(Security boundary note: remote revocation and RAM eviction prevent subsequent access and leave zero disk residue, but **cannot** erase data already displayed, screenshotted, printed, or copied by a user while viewing an active session.)*
4. **Service Worker Boundary:** Authenticated Firestore, Storage URLs, and `/v1/*` API traffic MUST remain `NetworkOnly` in Workbox—never cached in shared `CacheStorage`.

### 5.2 Why Tier 3 Must Block Offline Writes
If two treasurers are offline and both approve the same payment proof or issue sequential receipt numbers (`RCP-2026-000041`), offline Firestore optimistic writes would overwrite each other or create duplicate receipt numbers upon reconnect. Blocking financial posting offline and requiring online execution guarantees strict serializability on account balances and receipt sequence counters.

---

## 6. Recommended Technology Stack

| Layer | Selection | Rationale |
|---|---|---|
| **Frontend Framework** | React 19 + TypeScript (Strict Mode) + Vite 8 | Existing project baseline; strong ecosystem, modular hooks, fast bundle splitting. |
| **Styling & RTL** | Tailwind CSS v4 + CSS Logical Properties | Native `ms-*`/`me-*`/`ps-*`/`pe-*`/`start-*`/`end-*` support for seamless Arabic RTL / English LTR mirroring. |
| **PWA Layer** | `vite-plugin-pwa` (Workbox) + Web App Manifest | Automated precaching, versioned service worker lifecycle, install prompt management. |
| **Internationalization** | `i18next` + `react-i18next` | Namespace lazy-loading, Arabic pluralization rules (0, 1, 2, 3-10, 11-99, 100+), BiDi utilities. |
| **Client State & Validation** | Zod + TanStack Query (or scoped React stores) | Runtime schema validation on Firestore snapshots (protects against manual DB edits in owner-controlled projects) + clean cache invalidation per `buildingId`. |
| **PDF / Export Generation** | Client-side `@react-pdf/renderer` or HTML Print-to-PDF + `xlsx`/CSV | Zero central server processing of sensitive financial statements! Owner data stays in browser + tenant project. |
| **QR Scanning / Generation** | `qrcode` + Web `BarcodeDetector` (with `html5-qrcode` fallback) | Native-like QR onboarding inside mobile PWA. |
| **Control Plane Backend** | Node.js + TypeScript + Express/Fastify on Google Cloud Run | Stateless, auto-scales to zero, native GCP IAM / Firebase Admin / KMS integration. |
| **Testing** | Vitest (unit/domain) + Firebase Local Emulator Suite (security rules & transactions) + Playwright (RTL/LTR E2E) | Financial domain & Firestore Security Rules require automated emulator regression testing before any release. |

---

## 7. Open Technical Questions (Phase 0.1 Status)

1. **`[REQUIRES LIVE VALIDATION]` Cross-Project `IAM signBlob` on Spark:** Validate in Test Suite T1 whether `projects.serviceAccounts.signBlob` targeting a zero-role `mk-auth-signer` inside a **Spark-tier** tenant project succeeds without billing restrictions and is accepted by `signInWithCustomToken`.
2. **`[REQUIRES LIVE VALIDATION]` Google OAuth Sensitive Scope Verification Timeline:** Automated Firebase provisioning via OAuth triggers Google's restricted/sensitive OAuth app verification. Launch Phase 1/2 with Pattern B (Owner Cloud Shell / CLI script) while OAuth verification runs in parallel.
3. **`[VERIFIED/CLOSED IN 0.1.1]` Offline IndexedDB Isolation:** Replaced `persistentLocalCache` with **`memoryLocalCache()`** for Tenant Firestore to eliminate multi-tab `clearIndexedDbPersistence` `failed-precondition` failures, iOS Safari IndexedDB lock/eviction risks, and shared-device leakage.
4. **`[REQUIRES LIVE VALIDATION]` Multi-Project Connection Disposal:** Benchmark memory and WebSocket cleanup when switching rapidly across 10+ independent tenant `FirebaseApp` instances (`terminate()` + `deleteApp()`).
*(Note: Cloud Storage on Spark was resolved in Phase 0.1 as `VERIFIED BY OFFICIAL DOCUMENTATION`: Cloud Storage strictly requires Blaze.)*
