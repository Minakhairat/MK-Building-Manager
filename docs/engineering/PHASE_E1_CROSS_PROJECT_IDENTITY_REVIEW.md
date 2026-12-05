# PHASE E.1 — Cross-Project Identity Exchange Security Review
## MK Building Manager (`MK-teck`)
**Audit Status:** Sovereign Model A is **`DESIGN ONLY` / `UNVERIFIED` in Live Cloud** with **3 concrete code defects found (`E1-DEF-002`, `E1-DEF-003`, `E1-DEF-004`)**. Spark Model B (cross-project `signBlob`) remains **`UNVERIFIED`** and **`BLOCKED`** for financial use.

---

## 1. Fundamental Firebase Identity Constraint (`VERIFIED`)

Firebase Authentication identities and ID tokens **CANNOT** be shared or exchanged automatically between two independent Firebase projects (`mk-platform-hub` and `<tenantProjectId>`) `[VERIFIED BY OFFICIAL DOCUMENTATION: https://firebase.google.com/docs/auth/admin/verify-id-tokens]`:
- A Hub ID Token (`PlatformIdToken`) is signed by Google for `aud = "mk-platform-hub"` and `iss = "https://securetoken.google.com/mk-platform-hub"`.
- `<tenantProjectId>`'s Firestore Security Rules and Storage Security Rules cryptographically reject Hub ID tokens because `aud` and `iss` do not match `<tenantProjectId>`.
- Therefore, **every Tenant project MUST maintain its own Firebase Authentication instance** and mint a tenant-scoped session whose `uid` equals `globalUid`.

---

## 2. Exact Custom Token Signing Topology (Where, Who, Which SA, Who Owns It)

| Attribute | Sovereign Blaze Mode — **Model A (Preferred)** | Standard / Spark Candidate — **Model B (NOT Recommended for Finance)** |
| :--- | :--- | :--- |
| **Where is the Custom Token created?** | **Inside the Tenant Firebase Project (`<tenantProjectId>`)** inside Cloud Function v2 `exchangePlatformToken` (`firebase/functions/src/index.ts:116-130`). | Inside the Platform Hub Backend (`mk-platform-hub`). |
| **Who cryptographically signs the Custom Token?** | Google Cloud IAM Credentials API (`iam.serviceAccounts.signBlob`) invoked **within `<tenantProjectId>`** (same-project signing, no downloaded JSON key). | Cross-project `iam.serviceAccounts.signBlob` called by Hub SA against a Tenant SA. |
| **Which Service Account is the signer?** | **`mk-tenant-fn-sa@<tenantProjectId>.iam.gserviceaccount.com`** | `mk-auth-signer@<tenantProjectId>.iam.gserviceaccount.com` |
| **Who owns the signing Service Account?** | **Building Owner (`Account A/B/C`) exclusively.** | Building Owner (`Account A/B/C`), **but** grants cross-project `TokenCreator` IAM to Hub (`Account P`). |
| **Who holds `roles/iam.serviceAccountTokenCreator`?** | **`mk-tenant-fn-sa` strictly on itself** (`ops/mk-tenant-bootstrap.sh:100`). **Hub holds ZERO IAM.** | `mk-hub-bff-sa@mk-platform-hub...` (increases Hub blast radius!). |
| **Requires Blaze Billing on Tenant?** | **YES** (Cloud Functions v2 requires Blaze `[VERIFIED BY OFFICIAL DOCUMENTATION]`). | **`UNVERIFIED`** on Spark (must prove in Live PoC `L1` whether zero-role SA `signBlob` + `signInWithCustomToken` succeeds without Blaze). |
| **Current Verification Status** | **`FAILED` (missing `serviceAccount` binding in `index.ts:38-43`) + `UNVERIFIED` in live GCP (`L3`)** | **`UNVERIFIED` (`L1`) & `BLOCKED` for financial operations (`BD-18`)** |

---

## 3. Code-Level Audit of `exchangePlatformToken` & `verifyHubPlatformToken`

Direct inspection of `firebase/functions/src/index.ts:89-130` revealed **4 concrete security/correctness issues**:

### Issue 1 — Missing `serviceAccount` Binding (`E1-DEF-004` — `FAILED`)
- **Evidence:** `firebase/functions/src/index.ts:38-43` defines `CALLABLE_OPTS = { region, enforceAppCheck: true, maxInstances: 5, cors: ALLOWED_ORIGINS }` with **NO `serviceAccount` field**.
- **Impact:** Cloud Functions v2 deploys under the Default Compute Engine Service Account instead of `mk-tenant-fn-sa@<tenant>.iam.gserviceaccount.com`. `auth.createCustomToken()` will either fail with `PERMISSION_DENIED` on `iam.serviceAccounts.signBlob` (if default SA lacks `TokenCreator`) or run with overly broad `roles/editor` permissions!
- **Required Fix:** Explicitly configure `serviceAccount: \`mk-tenant-fn-sa@${process.env.GCLOUD_PROJECT}.iam.gserviceaccount.com\`` (or via `firebase-functions/params`) AND verify live in `L3`.

### Issue 2 — Hub Token Revocation Blind Spot (`E1-DEF-002` — `VERIFIED` Architectural Trade-Off / `DESIGN ONLY` Mitigation)
- **Evidence:** `firebase/functions/src/index.ts:104`: `const decoded = await hubApp.auth().verifyIdToken(platformIdToken, false);`
- **Why `false`?** Checking `checkRevoked = true` calls Google Identity Toolkit Admin API on `mk-platform-hub`, which requires Hub IAM credentials that a Sovereign Tenant (`0` Hub IAM) intentionally does NOT possess.
- **Threat Scenario:** If a user's **global Hub account** is disabled/compromised by `Account P`, their existing `PlatformIdToken` remains cryptographically valid against `exchangePlatformToken` for up to **60 minutes** (its natural JWT `exp` lifetime).
- **Important Nuance:** If the user is revoked **inside the building** (`/members/{uid}.status = 'revoked'`), `exchangePlatformToken` (`line 119-121`) blocks them **immediately (< 1s)** regardless of Hub token status!
- **Required Mitigations:**
  1. Never claim "0-second global Hub disable propagation" without disclosing the <=60 min Hub JWT `exp` window (or optionally adding an authenticated Hub revocation-timestamp check / forcing short `auth_time` for sensitive actions).
  2. Enforce `decoded.exp - decoded.iat <= 3600` and reject tokens with missing `iat`/`exp`.

### Issue 3 — Missing Strict Claim Assertions (`E1-DEF-003` — `FAILED`)
- **Evidence:** `firebase/functions/src/index.ts:103-112` checks only `decoded.aud !== HUB_PROJECT_ID`.
- **Missing Checks:**
  1. `decoded.iss !== \`https://securetoken.google.com/${HUB_PROJECT_ID}\`` (explicit defense-in-depth issuer check).
  2. `decoded.sub !== decoded.uid || !decoded.uid || decoded.uid.length > 128` (strict subject/UID consistency).
  3. **`decoded.email_verified !== true`** (if Hub allows Email/Password sign-up, an attacker could register an unverified email or redeem an invite before verifying ownership of their email!).
  4. Missing check for `decoded.firebase?.sign_in_provider !== 'anonymous'` (must explicitly block anonymous Hub sessions).

### Issue 4 — Token Substitution, Replay & Custom Token Lifetime Analysis
| Threat | Current Defense | Audit Verdict |
| :--- | :--- | :--- |
| **Token Substitution (Attacker passes User A's Hub Token to Tenant B)** | Tenant checks `members/{decoded.uid}` inside Tenant B. Even with User A's token, attacker only gets User A's Tenant B membership (if any) — **ONLY** if attacker already stole User A's Hub token (XSS/device compromise). | `VERIFIED` (Standard JWT trust boundary; requires strict CSP + zero XSS + App Check). |
| **Cross-Tenant Token Replay (Tenant A ID Token replayed to Tenant B)** | Rejected cryptographically by Firebase Auth / Firestore / Storage because `aud = tenantA != tenantB`. | `VERIFIED` (`[VERIFIED BY OFFICIAL DOCUMENTATION]`). |
| **Custom Token Replay (Intercepted `tenantCustomToken`)** | Firebase Custom Tokens expire in **1 hour** and can be exchanged via `signInWithCustomToken` multiple times within that hour unless bound/shortened. **Improvement:** Set custom token `exp` to minimum safe window or rely on TLS + App Check + `inMemoryPersistence` + immediate `/members/{uid}` check on every subsequent request. | `DESIGN ONLY` / `UNVERIFIED` |
| **Missing `MK_HUB_PROJECT_ID` Env Var** | `firebase/functions/src/index.ts:36` defaults to `''`; `ops/mk-tenant-bootstrap.sh` never injects `MK_HUB_PROJECT_ID`, so `exchangePlatformToken` fails 100% of calls until fixed (`E1-DEF-004`). | **`FAILED`** |
| **Tenant UID Consistency (`TenantAuth.uid === globalUid`)** | `auth.createCustomToken(globalUid, ...)` (`index.ts:127`) preserves exact `uid === globalUid`, matching `members/{globalUid}` and `unitAccess/{unitId}_{globalUid}`. | `VERIFIED LOCALLY ONLY` / Live **`UNVERIFIED`** |

---

## 4. Spark vs Blaze Cross-Project Identity Matrix (Honest Unverified Disclosure)

| Mode | Financial Posting | Cross-Project Identity Status | Unverified Assumptions |
| :--- | :--- | :--- | :--- |
| **Sovereign Blaze (Model A)** | **Enabled (Server-Authoritative)** | `DESIGN ONLY` + Fix `E1-DEF-002..004` | **UNVERIFIED:** Live Cloud Functions v2 running as `mk-tenant-fn-sa` calling `admin.auth().createCustomToken(uid)` via same-project `iam.serviceAccounts.signBlob` without downloaded JSON key (requires Live PoC `L3`). |
| **Spark Sandbox (Model B — Cross-Project `signBlob`)** | **HARD-LOCKED (`BD-18`)** | **`UNVERIFIED` & `BLOCKED`** | **UNVERIFIED:** Whether `mk-hub-bff-sa` calling cross-project `signBlob` on zero-role `mk-auth-signer` in a Spark ($0) project works without Blaze or `roles/firebaseauth.admin` (requires Live PoC `L1`). **Do NOT assume feasible until `L1` passes.** |
| **Spark Sandbox Fallback (Model C — Direct Tenant Auth)** | **HARD-LOCKED (`BD-18`)** | `DESIGN ONLY` | Requires separate sign-in per Spark sandbox building (degrades multi-building UX; no cross-project `signBlob` needed). |
