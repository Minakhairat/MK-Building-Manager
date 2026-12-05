# PHASE E.1 — Firebase Auth Persistence, Browser Storage & Immediate Revocation Specification
## MK Building Manager (`MK-teck`)
**Audit Status:** Prior blanket "RAM-only" claim **`FAILED`**; Corrected architecture below is **`DESIGN ONLY`** (except local logic tests **`VERIFIED LOCALLY ONLY`**; live browser/iOS behavior **`UNVERIFIED`**).

---

## 1. Critical Audit Finding: Why "RAM-Only" Was Inaccurate (`E1-DEF-001`)

The prior architectural narrative described the PWA tenant session as "RAM-only" based solely on Firestore `memoryLocalCache()` (`src/services/tenantSessionManager.ts:70`) and Workbox `NetworkOnly` (`vite.config.ts:61-65`).

**Independent Audit Verdict — `FAILED` on Blanket Claim:**
1. **`firebase` SDK is not yet installed (`package.json:13-24`)**, so neither `memoryLocalCache()` nor `inMemoryPersistence` is actually executed in the running app today.
2. **Firebase Auth Web SDK defaults to `indexedDBLocalPersistence` (`firebaseLocalStorageDb`)** `[VERIFIED BY OFFICIAL DOCUMENTATION: https://firebase.google.com/docs/auth/web/auth-state-persistence]`. If `getAuth(tenantApp)` is called instead of `initializeAuth(tenantApp, { persistence: inMemoryPersistence })`, **Tenant Auth refresh tokens and ID tokens WILL persist in IndexedDB**, violating the "RAM-only tenant session" claim!
3. **Firebase Storage `getDownloadURL()` bypasses Security Rules** (`E1-DEF-008`): download URLs carry static bearer tokens (`?alt=media&token=...`) that ignore `storage.rules` and `firestore.get()` revocation and can be cached by the browser HTTP cache if not carefully handled.
4. **Workbox Service Worker** (`vite.config.ts:59`) precaches static app shell assets (`js, css, html, png, svg`) in Cache Storage — which is expected and safe, **provided** no tenant data, URLs with invite codes, or signed storage blobs enter Cache Storage.

---

## 2. Corrected Split Persistence Policy (Hub vs Tenant)

To balance **high financial security** with **usable PWA UX** (preventing users from typing passwords on every page reload):

| Auth Layer | Required Firebase Auth Persistence | Rationale & Security Boundary |
| :--- | :--- | :--- |
| **Hub Auth (`hubApp`)** | `indexedDBLocalPersistence` (default PWA persistence, explicit sign-out clears it; optional `browserSessionPersistence` mode on shared devices) | Holds **ZERO financial data** (`BD-10`). Allows seamless PWA restart / browser refresh without re-typing passwords, while every building entry still requires fresh server-verified Tenant token exchange. |
| **Tenant Auth (`tenantApp`)** | **`inMemoryPersistence` MANDATORY** (`initializeAuth(tenantApp, { persistence: inMemoryPersistence })`) | **ZERO tenant refresh tokens or tenant ID tokens ever touch IndexedDB, `localStorage`, or `sessionStorage`.** On page refresh, PWA restart, or building switch, tenant memory vanishes automatically and re-acquires a token only if `/members/{uid}.status == 'active'` on the server! |
| **Tenant Firestore (`tenantDb`)** | **`memoryLocalCache()` MANDATORY** (`initializeFirestore(tenantApp, { localCache: memoryLocalCache() })`) | **ZERO tenant ledger, charge, receipt, expense, or owner statement documents ever touch IndexedDB.** |
| **Financial Drafts & Form Inputs** | **React Component State (RAM) ONLY** | Zero `localStorage`/`sessionStorage` autosave for payment proofs, assessment drafts, or expense amounts. Unposted assessment drafts may only be saved server-side to `/assessmentDrafts` (authorized roles only). |
| **Storage Attachments (Receipts/Vouchers)** | **In-Memory `Blob` via authenticated `getBlob()`/`getBytes()` ONLY** | `getDownloadURL()` is **strictly forbidden** (`E1-DEF-008`). Object URLs (`URL.createObjectURL(blob)`) are immediately revoked via `URL.revokeObjectURL()` on modal close, building switch, or revocation. |

---

## 3. Complete Data Storage, Retention & Deletion Matrix

| Data Type | Storage Location | Persistence Lifetime | Deletion / Clearing Mechanism | Can Claim "RAM-Only"? |
| :--- | :--- | :--- | :--- | :--- |
| **Static PWA Shell (`index.html`, JS, CSS, PNGs)** | Browser Cache Storage (Workbox) | Until next app update (`registerType: 'autoUpdate'`) | Replaced by Workbox precache cleanup | **NO** (Intentionally cached; contains zero user/financial data) |
| **Hub Global Auth Session (Refresh + ID Token, `globalUid`)** | Browser IndexedDB (`firebaseLocalStorageDb` for `hubApp`) | Until explicit Sign Out, token revocation, or user clears site data | `signOut(hubAuth)` + `indexedDB.deleteDatabase` on explicit device wipe | **NO** (Hub identity only; zero financial data) |
| **Hub Building Routing Hints (`buildingLinks`)** | React RAM (fetched live from Hub Firestore `memoryLocalCache`) | Current page session only | Cleared on reload / sign-out | **YES** (when Hub Firestore also uses `memoryLocalCache()`) |
| **Tenant Auth Session (`tenantCustomToken`, Tenant ID Token)** | **JS Heap / RAM ONLY** (`inMemoryPersistence`) | Active building view only; lost immediately on refresh/restart/switch | `signOut(tenantAuth)` + `deleteApp(tenantApp)` + GC | **YES** *(only after implementing `inMemoryPersistence`)* |
| **Tenant Financial Data (Ledger, Charges, Payments, Statements, AuditLogs)** | **JS Heap / RAM ONLY** (`memoryLocalCache()` + React state) | Active building view only | `unsubscribe()` all listeners + `terminate(tenantDb)` + `deleteApp(tenantApp)` + reset React state | **YES** *(only after implementing `memoryLocalCache()`)* |
| **Payment Proof / Expense Voucher Binary Previews** | **JS Heap / RAM `Blob` ONLY** (`getBlob()`) | Open viewer modal only | `URL.revokeObjectURL()` on close/switch/revocation | **YES** *(only if `getDownloadURL()` is banned)* |
| **Unsaved Form Inputs & Drafts** | **React Component RAM ONLY** | Until form submit / unmount / reload | Component unmount / reload | **YES** |
| **Invite Code in `/join?b=...&c=...`** | Transient URL during landing | Stripped immediately on mount via `window.history.replaceState({}, '', '/join')` | Stripped from URL/history before auth redirect; held in RAM only | **YES** *(once `replaceState` implemented)* |

---

## 4. Lifecycle Behavior & UX Compatibility Analysis

| Event | Exact System Behavior Under Split Persistence | UX Impact & Compatibility |
| :--- | :--- | :--- |
| **Browser Refresh (`F5`)** | Hub Auth restores silently from IndexedDB (~50ms); Tenant RAM is empty -> PWA calls `exchangePlatformToken(hubIdToken)` (~200–500ms) -> opens fresh `inMemoryPersistence` Tenant session and loads live data. | **Fully compatible:** User stays signed in with a brief loading spinner, while server re-verifies active membership on every reload! |
| **Browser / PWA Cold Restart (incl. iOS Home-Screen)** | Same as refresh: Hub Auth restores session (subject to iOS Safari 7-day ITP eviction if unused for 7 days in browser tab; Home-Screen PWA has higher durability — **`UNVERIFIED` on physical iOS**). Tenant re-exchanges token automatically. | **Compatible:** No technical input required; if revoked while app was closed, user is blocked immediately before loading any financial data. |
| **Building Switch (`B1 -> B2`)** | Unsubscribes all `B1` listeners -> `terminate(dbB1)` -> `signOut(authB1)` -> `deleteApp(appB1)` -> clears React financial state -> initializes `B2` in RAM -> calls `exchangePlatformToken` on `B2`. | **Compatible:** Zero cross-tenant state bleed. |
| **Device Switching** | User signs into Hub Auth on new device -> Hub returns `buildingLinks` -> each building opened exchanges token cleanly in RAM. Zero local data needed from old device. | **Fully compatible.** |
| **Reauthentication & Account Recovery** | Password reset & email verification run strictly through Hub Auth (`sendPasswordResetEmail` on `hubAuth`). Sensitive owner actions (e.g., revoking a president, offboarding) require recent `auth_time` (`< 5 min`) via `reauthenticateWithCredential` / `reauthenticateWithPopup`. | **Compatible:** Account recovery never resets or exposes Tenant financial data because `globalUid` remains stable. |
| **Offline Mode** | PWA shell loads cleanly and shows `OfflineIndicator` (`src/components/PWAInstallButton.tsx`). Financial views show "لا تتوفر بيانات مالية دون اتصال حفاظًا على الأمان" (zero stale cached financial balances). | **Compatible with `ADR-009` & financial accuracy rules.** |

---

## 5. Immediate Revocation — Server-Side vs Client-Side Authority Matrix (§2)

> **Hard Audit Rule:** Client-side `terminate()` and `deleteApp()` are **UX hygiene ONLY** — they are **NEVER** a security control because a malicious or modified client can simply skip calling them!

| Layer | Security Authority? | Enforcement Mechanism | Exact Enforcement Latency | Current Code Status |
| :--- | :--- | :--- | :--- | :--- |
| **1. Firestore Security Rules** | **YES (Primary Server Authority)** | Every rule calls `isActiveMember()` -> `get(/databases/$(database)/documents/members/$(request.auth.uid)).data.status == 'active'` (`firebase/firestore.blaze.rules:18-22`). | **Immediate (< 1s)** on every read/write and active listener re-evaluation (even with unexpired 60-min ID token). | `VERIFIED LOCALLY ONLY` (static audit `PF-17`; Emulator/Live listener cut **`UNVERIFIED`**) |
| **2. Cloud Functions v2 Authorization** | **YES (Primary Server Authority)** | Every callable runs: (a) fail-closed `auth.verifyIdToken(bearerToken, true)` (`checkRevoked = true`, `firebase/functions/src/index.ts:75-88`), AND (b) inside the transaction `requireActiveMember(tx, uid, allowedRoles)` checking `/members/{uid}.status == 'active'` (`ledgerCore.ts:98-111`). | **Immediate (< 1s)** — rejects even an unexpired ID token AND blocks in-flight transactions via Firestore optimistic concurrency on `/members/{uid}`. | `VERIFIED LOCALLY ONLY` (`PF-13` for `ledgerCore`; live `verifyIdToken(..., true)` **`UNVERIFIED`**) |
| **3. Storage Security Rules** | **YES — ONLY IF `getDownloadURL()` IS BANNED** | Cross-service `firestore.get(/databases/(default)/documents/members/$(request.auth.uid)).data.status == 'active'` (`firebase/storage.rules:5-11`). | **Immediate (< 1s)** on every SDK `getBlob()`/`getBytes()`/`uploadBytes()`. **BROKEN (`FAILED`) if `getDownloadURL()` is used (`E1-DEF-008`).** | `FAILED` (policy gap until `getDownloadURL` ban & download-token stripping enforced) / Live **`UNVERIFIED`** |
| **4. Firebase Auth Token Revocation** | **YES (Secondary Server Authority)** | `auth.revokeRefreshTokens(targetUid)` in `firebase/functions/src/index.ts:223` prevents new ID tokens from being minted and fails `verifyIdToken(token, true)`. | **Immediate** for refresh + `verifyIdToken(..., true)`; **up to 60 min lag** for systems that do NOT check `checkRevoked` or Firestore status. | `DESIGN ONLY` / Live **`UNVERIFIED`** |
| **5. Existing Active `onSnapshot` Listeners** | **Server-Enforced (Firestore) + Client Cleanup** | Firestore Rules re-evaluate active listeners when `/members/{uid}` changes and terminate the stream with `permission-denied` `[VERIFIED BY OFFICIAL DOCUMENTATION]`. | Documented immediate; exact ms/s latency on Chrome & iOS Safari PWA is **`UNVERIFIED`**. | **`UNVERIFIED`** (requires Live PoC `L1`/`L5`) |
| **6. Outstanding In-Flight Requests** | **Server-Enforced** | In-flight Firestore transactions read `/members/{uid}` inside `runTransaction()` -> Firestore aborts/retries transaction upon concurrent modification of `/members/{uid}` -> retry sees `status == 'revoked'` and fails with `MEMBER_NOT_ACTIVE`. | **Atomic (0-window race)** inside `ledgerCore.ts`. | `VERIFIED LOCALLY ONLY` (`PF-13`) |
| **7. Client Session Termination (`terminate`/`deleteApp`)** | **NO (UX & Memory Hygiene Only)** | `TenantSessionManager.handleMembershipRevoked()` (`src/services/tenantSessionManager.ts:92-95`) clears RAM and redirects UI. | Best-effort client cleanup. | `VERIFIED LOCALLY ONLY` (`PF-16`) |
| **8. Offline / Cached Data** | **Prevented by Design** | No tenant data in IndexedDB (`memoryLocalCache()`), no tenant auth tokens in IndexedDB (`inMemoryPersistence`), Workbox `NetworkOnly` for all Firebase domains (`vite.config.ts:61-65`). | Zero post-revocation offline access once RAM is cleared/reloaded. | **`UNVERIFIED`** (until client SDK wired & DevTools/iOS audited) |

### Operations Requiring Per-Request Server-Side Verification (Mandatory Checklist)
**100% of tenant operations** require server-side verification of active `/members/{uid}` + role/unit scope on **every single request**:
- Every Firestore document `get` / `list` / `onSnapshot` / `create` / `update` / `delete`.
- Every Storage object `create` / `getBlob` / `getBytes`.
- Every Cloud Function callable (`exchangePlatformToken`, `applyAssessmentRun`, `approvePaymentSubmission`, `reversePayment`, `postExpense`, `approvePendingExpense`, `upsertBudgetLine`, `closeFiscalPeriod`, `revokeMemberAccess`, `createMemberInvite`).
- **Exception:** `redeemMemberInvite` verifies Hub `PlatformIdToken` + hashed invite validity because the caller does not yet have `/members/{uid}` (must also reject if `/members/{uid}` ALREADY exists with `status == 'revoked'` so a revoked member cannot silently re-enter via an old multi-use invite! — **Defect `E1-DEF-014` caught in `ledgerCore.ts:1441-1516`!**).

---

## 6. Adversarial Revocation Test Scenarios (Required Before Cloud Cutover)

| Test ID | Attack Simulation (Using Stolen / Pre-Revocation Token — NO Client Cooperation) | Expected Server Result | Current Status |
| :--- | :--- | :--- | :--- |
| **`REV-ATK-01`** | Capture valid Tenant ID Token `T1` -> revoke member -> attacker calls `curl` directly against Firestore REST API (`GET /unitCharges`, `GET /ledgerEntries`) with `Authorization: Bearer T1`. | HTTP `403 PERMISSION_DENIED` within `< 1s`. | `NOT RUN` (Emulator + Live `L1`) |
| **`REV-ATK-02`** | Keep active `onSnapshot` listener open in headless client -> revoke member -> write new `unitCharge` & `payment`. | Listener receives `permission-denied` immediately and NEVER receives the new documents. | `NOT RUN` (Emulator + Live `L5`) |
| **`REV-ATK-03`** | Capture valid Tenant ID Token `T1` -> revoke member -> attacker sends raw HTTPS POST to `postExpense` / `approvePaymentSubmission` with `Authorization: Bearer T1`. | Rejected with `unauthenticated` (`verifyIdToken(..., true)`) AND/OR `MEMBER_NOT_ACTIVE`. Zero DB mutation. | `NOT RUN` (Emulator + Live `L1`) |
| **`REV-ATK-04`** | Capture Storage object path -> revoke member -> attacker calls Storage SDK `getBlob(ref)` with `T1` AND tests whether any unauthenticated `downloadTokens` exist on object metadata. | `403 Unauthorized` via `storage.rules` `firestore.get()`; object has zero public download token. | `NOT RUN` (Emulator + Live `L2`) |
| **`REV-ATK-05`** | Revoked member retains valid Hub `PlatformIdToken` -> calls `exchangePlatformToken` on Tenant project. | Rejected with `permission-denied` (`member.status !== 'active'`). | `NOT RUN` (Emulator + Live `L3`) |
| **`REV-ATK-06`** | Revoked member attempts to use an active multi-use building invite code via `redeemMemberInvite` to overwrite their own `status: 'revoked'` back to `'active'`! | **MUST BE REJECTED (`MEMBER_REVOKED_REENTRY_BLOCKED`)** — currently **`FAILED` in `ledgerCore.ts:1491`** (`E1-DEF-014`) because `executeRedeemMemberInvite` overwrites `members/{uid}` without checking prior `revoked` status! | **`FAILED` (Code Audit Catch!)** |
| **`REV-ATK-07`** | Browser DevTools inspection after revocation & reload: inspect IndexedDB, `localStorage`, `sessionStorage`, Cache Storage, and `performance.getEntries()`. | Zero tenant financial JSON, zero tenant auth refresh tokens, zero cached Storage proof blobs. | `NOT RUN` (Live `L5`) |
