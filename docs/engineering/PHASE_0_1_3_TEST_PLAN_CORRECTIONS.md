# MK Building Manager — Phase 0.1.3 PoC Test Plan Corrections

**Document Status:** Phase 0.1.3 Test Plan Reconciliation (Documentation-Only)  
**Phase 1 Application Build Gate:** **BLOCKED**  
**Scope:** Resolves every contradiction, security rule defect, and operational ambiguity identified in Phase 0.1.2 across `E1`–`E3`, `L1`–`L6`, and legacy `T1`–`T4` specs. Zero code, dependencies, configs, or GCP resources were modified.

---

## 1. Correction 1: `PWA-02` & Shared-Device `memoryLocalCache()` Alignment

### 1.1 Defect Corrected
`PHASE_0_1_FEASIBILITY_TEST_PLAN.md` (`PWA-02`) previously required verifying that live revocation *"purges `tenant_U1_B1` IndexedDB cache immediately"*. This contradicted `ADR-009`, `PHASE_0_1_1_GAP_CLOSURE_REPORT.md` Gap 4, and `L5`, which mandate **`memoryLocalCache()`** (zero Tenant Firestore IndexedDB disk persistence).

### 1.2 Actual Security Guarantees & Explicit Limitations of `memoryLocalCache()`
| Scenario | Expected System Behavior | Security Guarantee | Explicit Limitation (Never Overclaim) |
|---|---|---|---|
| **Explicit Sign-Out** | Unsubscribe all active `onSnapshot` listeners -> call `await terminate(tenantDb)` -> `await deleteApp(tenantApp)` -> wipe any user-scoped Tier-2 non-financial draft store -> sign out `hubApp`. | In-memory Firestore cache and `FirebaseApp` instance are destroyed; zero tenant records exist in IndexedDB or Workbox `CacheStorage`. | Cannot erase text/screenshots the user manually copied or photographed before signing out. |
| **Account Switching (`User A -> User B`)** | Trigger full tenant cleanup above before initializing `tenant_${userB}_${buildingId}` with fresh `memoryLocalCache()`. | User B receives a brand-new in-memory Firestore cache; zero User A financial data or Tier-2 drafts are reachable. | Shared browser OS clipboard remains outside web-app control. |
| **Tab Closure** | Browser tab terminates JS execution context. | Tenant `memoryLocalCache()` RAM is reclaimed by the browser/OS; reopening the app finds **zero** Tenant Firestore records in IndexedDB. | Tier-2 non-financial drafts (if any) must be scoped to active `globalUid` or `sessionStorage` and cleared on user mismatch on next load. |
| **Browser Crash / Forced Kill** | Process terminates abruptly without running sign-out hooks. | **Zero** Tenant Firestore ledger or resident PII survives on disk because `memoryLocalCache()` never writes Firestore records to IndexedDB. | In-flight unsaved UI form state in RAM is lost (acceptable trade-off vs plaintext disk leakage). |
| **Remote Revocation While Active** | Next live server read/write or active `onSnapshot` hits `/members/{uid}.status != 'active'` -> `PERMISSION_DENIED` -> client calls `terminate(tenantDb)` + `deleteApp(tenantApp)` and exits workspace. | Prevents further reads/writes and clears RAM cache once `PERMISSION_DENIED` triggers cleanup. | **Remote revocation CANNOT erase data already rendered on screen, cached in browser DOM before unmount, printed, screenshotted, or copied by the user.** |

### 1.3 Corrected `PWA-02` Specification
- **Precondition:** User A opens Building 1 financial views (`memoryLocalCache()`), confirms **0** Tenant Firestore IndexedDB databases and **0** Firestore/Storage/`/v1/*` entries in Workbox `CacheStorage`.
- **Verification Steps:**
  1. **Active Revocation While Open:** Admin sets `/members/UserA.status = 'revoked'` -> active `onSnapshot` / next read immediately returns `PERMISSION_DENIED` -> PWA runs `terminate(db)` + `deleteApp(tenantApp)` + exits workspace.
  2. **Tab Close / Crash Simulation:** Force-close tab while viewing Building 1 -> reopen PWA -> verify **0** Tenant Firestore IndexedDB DBs exist and User B login shows zero User A data or Tier-2 drafts.
  3. **Pass Criteria:** Zero disk persistence across Chrome & iOS Safari (tab + standalone PWA); immediate RAM teardown on `PERMISSION_DENIED` or logout; zero cross-user leakage.

---

## 2. Correction 2: `L1` Identity & Revocation Decomposition

### 2.1 Defect Corrected
`PHASE_0_1_1_POC_EXECUTION_GUIDE.md` (`L1` Step 5) previously combined `/members/U1.status = 'revoked'`, `revokeRefreshTokens`, and removing the `mk-auth-signer` IAM binding into a single step. Removing the building-wide IAM binding breaks Platform Broker custom-token minting for **all users** in that building and must **never** be used or conflated with single-user membership revocation.

### 2.2 Four Strictly Separated Revocation Operations & Expected Blast Radius

| Op ID | Operation | Where Executed | Expected Blast Radius | Separate Verification Test |
|---|---|---|---|---|
| **`L1-REV-1`** | **Revoke One User's Membership in One Building** (`/members/{U1}.status = 'revoked'`) | Tenant Firestore (`/members/U1`) inside Building 1 only. | **Strictly `U1` inside Building 1.** Other members (`U2`) in Building 1 continue operating normally; `U1` continues operating normally in Building 2 (`mk-tenant-blaze-poc`); `mk-auth-signer` IAM binding remains 100% intact. | Hold open `onSnapshot` + cached 1h ID token for `U1` in Building 1 while Owner A sets `/members/U1.status = 'revoked'`. Assert immediate `PERMISSION_DENIED` on active listener and new reads/writes, while `U2` in Building 1 and `U1` in Building 2 remain unaffected. |
| **`L1-REV-2`** | **Revoke User's Tenant Auth Refresh Tokens** (`admin.auth().revokeRefreshTokens(U1)`) | Tenant Auth via Blaze Admin SDK / Cloud Function / Owner CLI. | **Strictly `U1`'s Tenant Auth sessions in Building 2.** Invalidates `U1`'s refresh tokens (`tokensValidAfterTime` updated) and fails `verifyIdToken(token, true)` (`checkRevoked: true`) in Blaze Cloud Functions immediately; does NOT affect Building 1 or other Building 2 users. | Owner B triggers `revokeRefreshTokens(U1)` on `mk-tenant-blaze-poc`. Verify Blaze Cloud Function rejecting revoked token with `auth/id-token-revoked` and forced refresh failure (`400 TOKEN_EXPIRED` / invalid grant), while Building 1 Spark project is untouched. |
| **`L1-REV-3`** | **Revoke Platform Broker's Resource-Level IAM Permission** (`remove-iam-policy-binding` for `roles/iam.serviceAccountTokenCreator` on `mk-auth-signer`) | Building's GCP IAM (strictly on `mk-auth-signer` SA resource). | **Building-wide Platform Broker disconnect.** Platform BFF `signBlob` calls fail with `403 PERMISSION_DENIED` for **all** users requesting new sessions for that building. Already-minted active 1h Firebase ID tokens in browsers remain valid until expiry/rules revocation; tenant Firestore/Storage data remains 100% intact. | Run **after** `L1-REV-1` and `L1-REV-2`. Owner removes binding on `mk-tenant-spark-poc/mk-auth-signer`; assert `U2` new session mint from Platform BFF fails `403`, then re-grant only if needed before teardown (or leave disconnected). |
| **`L1-REV-4`** | **Disable or Delete Tenant Signing Service Account (`mk-auth-signer`)** | Building's GCP IAM & Admin -> Service Accounts. | **Building-wide custom-token signing termination.** Both `signBlob` (Platform Broker) and any locally signed tokens trusting that SA fail (`403`/`404`/invalid signing key). Disabling is reversible; deleting permanently breaks old key references. Building database and local Google/Email Auth users remain intact. | Run strictly at end of `L1` (or teardown readiness check). Owner disables/deletes `mk-auth-signer`; verify `signBlob` fails and confirm Firestore data remains readable via Owner Cloud Shell / Console. |

### 2.3 Additional Required `L1` Security Checks
- **`/members` Bootstrap Clarity:** Before `L1` test reads execute, Building Owner A and Owner B explicitly seed `/members/U1` (`status: 'active'`, `role: 'owner'`/`'tenant'`), `/members/U2` (`status: 'active'`), and `/unitAccess` docs using their own Owner Cloud Shell / Admin SDK session (without sharing Owner credentials).
- **Old Custom-Token Replay (`L1-REPLAY-1`):**
  1. Capture a 300-second Custom Token `CT_1` for `U1` on Building 1, let `> 300s` elapse, and attempt `signInWithCustomToken` -> must fail (`auth/invalid-custom-token` / expired).
  2. Mint a fresh `CT_1_unused` before revoking `U1`; execute `L1-REV-1` (`/members/U1.status = 'revoked'` + Platform `linkStatus = 'revoked_hint'`); attempt **(a)** requesting a new session from Platform BFF (must return `403`), and **(b)** replaying `CT_1_unused` directly via `signInWithCustomToken` on Spark -> even if Firebase Auth exchanges the unrevoked JWT within its 5-min window, **100% of Firestore reads/writes MUST fail with `PERMISSION_DENIED`** because `/members/U1.status != 'active'`.
- **Cross-Tenant Token Replay (`L1-REPLAY-2`):**
  1. Pass Tenant 1 Custom Token `CT_1` to `signInWithCustomToken(tenant2Auth, CT_1)` -> `auth/invalid-custom-token`.
  2. Pass Tenant 1 Firebase ID Token to Tenant 2 Firestore REST API -> `401`/`403` (`aud` mismatch).
  3. Pass `PlatformIdToken` (`mk-hub-poc`) directly to Tenant 2 Firestore REST API -> `401`/`403`.

---

## 3. Correction 3: `unitAllocations` Security Boundary (Firestore Rules vs. Cloud Functions)

### 3.1 Defect Corrected
`SECURITY_THREAT_MODEL.md` (line 140) previously checked only `hasUnitAccess(request.resource.data.unitAllocations[0].unitId)`. A resident owning Unit A could append `{ unitId: 'Unit_B_Neighbor', claimedMinor: 10000 }` at index `[1]` and pass the Security Rule.

### 3.2 Grounded Evaluation of Firestore Security Rules Capabilities (`VERIFIED BY OFFICIAL DOCUMENTATION`)
Firestore Security Rules impose two strict architectural limits:
1. **No loops or array reducers:** Rules do **NOT** support `for`/`while`, list comprehensions, `.map()`, `.filter()`, or `.sum()`/`reduce()`.
2. **10-call `get()`/`exists()`/`getAfter()` ceiling:** Single-document rule evaluation allows at most **10** `get()`, `exists()`, or `getAfter()` calls total (20 for batches/transactions).

Therefore, here is the exact division of enforcement across all 10 required `unitAllocations` invariants:

| Invariant | Enforceable in Firestore Rules? | Exact Rules vs. Trusted Cloud Function Assignment |
|---|---|---|
| **1. Empty allocation lists** | **Yes** | Rules: `allocs is list && allocs.size() >= 1`. Also validated in Cloud Function. |
| **2. Missing fields** | **Bounded only (`<= 3` items)** | Rules enforce `keys().hasAll([...])` and `keys().hasOnly([...])` on root submission doc and statically unrolled indices `0..2`. Dynamic `N >= 4` requires **Trusted Cloud Function**. |
| **3. Duplicate `unitId`s** | **Tiny bounded only / Fragile** | Checking uniqueness in Rules requires $O(N^2)$ explicit pairwise comparisons (`a[0].unitId != a[1].unitId ...`). Practically maintainable only up to `N <= 3` in Spark/direct rules; **authoritatively enforced via `Set<unitId>` in Trusted Cloud Function**. |
| **4. Invalid or negative amounts** | **Bounded only (`<= 3` items)** | Rules check `totalClaimedMinor > 0` and unrolled `allocs[i].claimedMinor > 0` for `i < 3`. Arbitrary `N` requires **Trusted Cloud Function**. |
| **5. Invalid numeric values (`float`, `NaN`, strings, overflow)** | **Bounded only (`<= 3` items)** | Rules enforce `is int` (rejects floats/NaN/strings) and `<= 100000000000` on `totalClaimedMinor` and bounded `i < 3`. Arbitrary `N` + schema bounds enforced in **Trusted Cloud Function**. |
| **6. Sum of allocations vs payment amount** | **NOT reliably in Rules** (`NOT FEASIBLE / UNSUPPORTED` dynamically) | Rules lack `.sum()`. An unrolled branch helper only covers hardcoded `size() == 1..3`. **Authoritatively enforced in Trusted Cloud Function** (`submitPaymentSubmission` + `approvePaymentSubmission`). |
| **7. Unauthorized unit references** | **Bounded `<= 3` only** (10-call ceiling!) | Checking `/members/$(uid)` (`exists` + `get` = 2 calls) plus checking `/unitAccess/{unitId}_{uid}` (`exists` + `get` = 2 calls/unit) hits **8 calls at `N = 3`** and **exceeds the 10-call limit at `N >= 5`** (`VERIFIED BY OFFICIAL DOCUMENTATION`). Direct client create MUST cap `size() <= 3`; **portfolios with 4+ units MUST use Trusted Cloud Function (`submitPaymentSubmission`)**. |
| **8. Maximum allocation count** | **Yes** | Direct Firestore Rule caps `allocs.size() <= 3` (keeps total `exists/get` calls at `<= 8` within the 10-call hard cap); Trusted Cloud Function allows up to `50` units per batch. |
| **9. Rounding & currency precision** | **NO** (`NOT FEASIBLE / UNSUPPORTED` in Rules) | Rules can check `is int`, but cannot load `/system/metadata.currencyDecimals`, validate unit/charge remainder alignment, or apply building currency precision/allocation rules. **Assigned strictly to Trusted Cloud Function.** |
| **10. Repeated or reordered allocations** | **NO** (`NOT FEASIBLE / UNSUPPORTED` in Rules) | Rules cannot canonicalize `[B, A]` vs `[A, B]`, detect duplicate `transferReference` replay across submissions, or guard concurrent state transitions. **Assigned strictly to Trusted Cloud Function** (`idempotencyKey`, canonical unit sorting, state-machine guard). |

### 3.3 Corrected Rules Pattern & Production Recommendation
- **Direct Client `/paymentSubmissions` Create Rule (Used in `E1` Spark non-production evaluation & bounded `<= 3` fallback):**
  Enforce `unitAllocations.size() >= 1 && unitAllocations.size() <= 3`, `validAllocItem(allocs[0])` + `(size() < 2 || validAllocItem(allocs[1]))` + `(size() < 3 || validAllocItem(allocs[2]))`, pairwise `unitId` inequality for size 2 and 3, exact unrolled sum equality (`allocs[0].claimedMinor + ... == totalClaimedMinor`), and `proofMode == 'reference_only'` on Spark (`<= 8` total `exists`/`get` calls).
- **Blaze Production Grade Recommendation:** Execute both `submitPaymentSubmission` (for 1..50 units, checking all 10 invariants cleanly) AND `approvePaymentSubmission` via **Blaze Tenant Cloud Functions v2** (or cap direct client creates strictly at `<= 3` units while **always** enforcing all 10 invariants inside `approvePaymentSubmission` before any ledger entry or receipt is created).

---

## 4. Correction 4: `BKP-01` / `L2`–`L6` Consistency Fixes
1. **`BKP-01` vs `L6` Scale:** PoC `L6` uses **10 units, 2 assessments, multi-unit payments, 1 reversal, Storage receipts, 1 dummy collaborator IAM binding, and 1 revoked user `U_revoked`**. Phase 2 acceptance expands this to **20 units / 3 assessment cycles**.
2. **`L2` Regional Verification:** Owner B MUST run `gcloud storage buckets describe gs://<bucket> --format="value(location)"` to verify `EUROPE-WEST3` or `ME-CENTRAL1` before uploading test objects (preventing silent `US` multi-region default).
3. **`L3` Artifact Registry Policy:** Explicitly target repository `gcf-artifacts` in the deployment region and warn Owner B that the **0.5 GiB free tier applies across Owner B's entire Cloud Billing account**.
4. **`L4` HTTPS Origin Mandate:** App Check debug tokens bypass reCAPTCHA Enterprise (`0` assessments recorded). `L4` MUST use a real HTTPS origin (`*.web.app` / Cloud Run) with real reCAPTCHA Enterprise keys.
5. **`L6` Account Isolation:** Provision `mk-tenant-restore-poc` under **Owner C (a 3rd independent Google account)** so Owner A's `mk-tenant-spark-poc` stays 100% Spark/billing-free and Owner B's Source IAM principals (`mk-auth-signer`, dummy viewer IAM) are verified absent on Target.
