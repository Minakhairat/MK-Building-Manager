# PHASE E.1 — Independent Security & Architecture Audit
## MK Building Manager (`MK-teck`)
**Audit Type:** Independent Read-Only Security & Architecture Audit (**ZERO CODE CHANGES / ZERO CLOUD EXECUTION**)  
**Audit Date:** 2026-12-05  
**Scope:** Independent adversarial verification of the proposed Central Hub + Sovereign Blaze Tenant architecture, Cloud Shell Auto-Pairing, Dynamic Tenant Config, App Check, Cross-Project Identity, Immediate Revocation, Sovereign Ownership & Data Portability against actual repository artifacts.

---

## 1. Status Taxonomy (Applied Strictly Across All Phase E.1 Deliverables)

| Status | Meaning |
| :--- | :--- |
| `VERIFIED` | Confirmed directly by official platform specifications and/or cryptographic/static repository inspection with zero contradiction. |
| `VERIFIED LOCALLY ONLY` | Confirmed via automated local execution (e.g., `tests/phase_c_regression.test.ts`, `phase_d_accounting.test.ts`, `phase_f_production_backend.test.ts`), **NOT** executed against live GCP/Firebase infrastructure. |
| `DESIGN ONLY` | Specified in architecture documents (`docs/engineering/`), with no wired end-to-end production code in `src/` or `firebase-hub/`. |
| `UNVERIFIED` | Depends on live Google Cloud / Firebase / iOS Safari runtime behavior that has NOT been executed and cannot be proven locally. |
| `FAILED` | Audited claim or existing implementation violates security, architectural, or functional requirements. |
| `BLOCKED` | Cannot proceed safely until prerequisite defects are fixed or explicit independent owner cloud approvals (`P, A, B, C`) are granted. |

> **Audit Integrity Rule:** Existing local test results (`64/64 PASS` across Phases C, D, and F) are **NOT** accepted as proof of live cloud security, live IAM behavior, live App Check enforcement, live iOS Safari PWA persistence, or live cross-project token exchange.

---

## 2. Executive Audit Findings Summary (All 8 Domains)

| # | Audit Domain | Audit Status | Critical Findings & Evidence |
| :--- | :--- | :--- | :--- |
| **1** | **Firebase Auth & Session Persistence** | **`FAILED`** | Previous claim of blanket "RAM-only" is **false**: `firebase` SDK is not yet installed (`package.json:13-24`), and default Firebase Auth uses `indexedDBLocalPersistence`. Tenant Auth MUST explicitly use `inMemoryPersistence` while Hub Auth uses bounded global persistence, and `getDownloadURL()` must be banned. See `PHASE_E1_SESSION_AND_REVOCATION_SPEC.md`. |
| **2** | **Immediate Revocation (Server-Side)** | **`VERIFIED LOCALLY ONLY` / `FAILED` (Storage URL gap)** | Firestore Rules (`firebase/firestore.blaze.rules:18-22`), Storage Rules (`firebase/storage.rules:5-11`), and Functions (`firebase/functions/src/index.ts:71-89`) enforce server-side checks. **Defect `E1-DEF-008`:** If client ever uses `getDownloadURL()`, Firebase Storage download tokens bypass `storage.rules` & `firestore.get()` revocation permanently. Live listener cut latency on iOS Safari remains **`UNVERIFIED`**. |
| **3** | **Cloud Shell Auto-Pairing Security** | **`FAILED` (Prior Proposal) -> `DESIGN ONLY` (Corrected Spec)** | Prior proposal relied on `pairingToken` alone without cryptographic proof of tenant project ownership, lacked script signature verification, risked leaking `pairingToken` via CLI args/Cloud Shell logs, and had no Hub backend code. Hardened multi-factor ownership-proof protocol defined in `PHASE_E1_PAIRING_PROTOCOL_SPEC.md`. |
| **4** | **Cloud Shell IAM & Billing Boundaries** | **`FAILED` (Code Bugs Found)** | `ops/mk-tenant-bootstrap.sh:88-130` creates `mk-tenant-fn-sa`, **but `firebase/functions/src/index.ts:38-43` omits `serviceAccount` binding** (functions deploy under default Compute SA!). Also: script omits `MK_HUB_PROJECT_ID`/`ALLOWED_PWA_ORIGINS` env injection (`E1-DEF-004`), and Spark branch (`ops/mk-tenant-bootstrap.sh:82`) deploys `firestore.blaze.rules` via `firebase/firebase.json:3` instead of `firestore.spark.rules` (`E1-DEF-005`). |
| **5** | **Sovereign Ownership & Data Portability** | **`VERIFIED LOCALLY ONLY` / `DESIGN ONLY` (Live DR)** | Zero Hub IAM on Sovereign Blaze tenants (`ops/mk-tenant-bootstrap.sh:87-101`), 9-point restore verifier passes locally (`tests/phase_f_production_backend.test.ts` `PF-14`/`PF-15`), and deleting Hub user account cannot touch owner's GCP project. Live export/restore & 72h billing audit remain **`UNVERIFIED`**. |
| **6** | **App Check & Dynamic Tenant Configuration** | **`DESIGN ONLY` / `UNVERIFIED`** | Functions enforce `enforceAppCheck: true` (`firebase/functions/src/index.ts:40`), but PWA has zero App Check code yet (`package.json`, `src/`). **Defect `E1-DEF-009`:** `firebase/firebase.json:38` CSP omits `apis.google.com` (Google Sign-In) and `recaptcha.net`, and dynamic multi-tenant `reCAPTCHA Enterprise` site-key switching inside one SPA on iOS Safari is **`UNVERIFIED`**. |
| **7** | **Cross-Project Identity Exchange** | **`UNVERIFIED` / `FAILED` (Code Gaps)** | Sovereign Model A (`exchangePlatformToken`) signs tenant-locally via `mk-tenant-fn-sa`, avoiding cross-project `signBlob`. **Defects `E1-DEF-002`/`E1-DEF-003`/`E1-DEF-004`:** Missing `serviceAccount` binding, missing `email_verified` & explicit `iss`/`sub` checks, `verifyIdToken(token, false)` cannot detect Hub-level revocation for up to 60 min (architectural trade-off of zero Hub IAM), and live self-`signBlob` on Functions v2 is **`UNVERIFIED`**. |
| **8** | **Failure & Recovery Scenarios** | **`DESIGN ONLY` / `FAILED` (Bootstrap Gaps)** | Current `ops/mk-tenant-bootstrap.sh` does not create GCP projects, does not attach billing, has no resumable state checkpointing or pairing retry loop, and leaves orphaned partial resources if aborted mid-run. Full idempotent recovery matrix defined in `PHASE_E1_FAILURE_RECOVERY_MATRIX.md`. |

---

## 3. Audit Deep-Dive: Sovereign Ownership & Data Portability (§5)

| Requirement | Audit Status | Evidence & Independent Assessment |
| :--- | :--- | :--- |
| **Owner retains full control over Firebase Project** | `VERIFIED` (Design & Script) | Owner creates and owns project in `Account A/B/C`. `ops/mk-tenant-bootstrap.sh:48-54` executes inside owner's own Cloud Shell and grants zero IAM bindings to `Account P` or any Hub SA. |
| **Direct owner access to own financial data** | `VERIFIED` (Design) | All ledger collections (`assessments`, `unitCharges`, `payments`, `expenses`, `ledgerEntries`, `auditLogs`) reside strictly in `<tenantProjectId>` Firestore (`firebase/functions/src/core/ledgerCore.ts`), never in Hub. Owner holds `roles/owner` in Google Cloud Console. |
| **Data exportability (Firestore + Storage + CSV/Excel)** | `VERIFIED LOCALLY ONLY` (CSV/Excel) / `DESIGN ONLY` (Managed Export) | CSV/Excel exporters verified locally in `tests/phase_d_accounting.test.ts` (`RPT-003A-CSV`, `RPT-003A-EXCEL`). Managed Firestore export bucket with 30d Retention Lock scripted in `ops/mk-tenant-bootstrap.sh:104-111`, **but Cloud Scheduler daily job is still a manual step (`line 136`) and unverified live**. |
| **Disconnecting platform (Offboarding) without losing project** | `DESIGN ONLY` | Hub backend (`firebase-hub/`) does not exist yet. Conceptually, deleting/marking `buildings/{id}` offboarded in Hub only removes routing pointer; Tenant project keeps running independently. |
| **Continued project ownership after subscription cancellation** | `VERIFIED` (Architecture) | Because `Account P` holds zero IAM and zero Billing control over `<tenantProjectId>`, subscription status in Hub cannot disable, lock, or delete the owner's Firestore, Storage, or backups (`BD-16`). |
| **Clean-room restore into a fresh project** | `VERIFIED LOCALLY ONLY` | 9-point verifier implemented in `ops/cleanRoomRestoreVerifier.ts` and proven locally (`PF-14`, `PF-15` in `tests/phase_f_production_backend.test.ts`) to reject source IAM leakage, stale counters, and ledger tampering. Live clean-room restore (`L6`) is **`UNVERIFIED`**. |
| **Preventing Hub from accessing tenant financial transactions** | `VERIFIED` (Sovereign Blaze Rules & IAM) | `ops/mk-tenant-bootstrap.sh` grants `0` Hub IAM roles; `firebase/firestore.blaze.rules:18-22` denies all callers without an active `/members/$(uid)` in tenant Firestore. **Caveat:** If Hub itself is compromised AND `Account P` pushes malicious PWA JavaScript to Firebase Hosting, that malicious JS could capture data while an authorized owner uses the browser. Mitigation: SRI/immutable signed releases + CSP + audit logging (must be noted honestly as inherent to any centralized SaaS PWA frontend). |
| **Deleting Hub platform account does NOT delete owner building data** | `VERIFIED` (Architecture) / `DESIGN ONLY` (Hub Code) | Hub Auth account deletion only removes `globalUid` in `mk-platform-hub`. Tenant Firestore/Storage in `Account A`'s project remain intact and accessible via Google Cloud Console. **Operational Risk (`E1-RISK-005`):** If the sole `association_president` deletes their Hub account without transferring the role first, they lose in-app PWA access (though keeping full GCP Console access) until they bootstrap a new UID via owner CLI recovery. |

---

## 4. Audit Deep-Dive: App Check & Dynamic Tenant Configuration (§6)

| Control Area | Audit Status | Independent Verification & Findings |
| :--- | :--- | :--- |
| **Hub App Check** | `DESIGN ONLY` | `.env.example:19` defines `VITE_HUB_RECAPTCHA_SITE_KEY`, but zero files in `src/` initialize Firebase or App Check (`grep` confirmed 0 matches in `src/`). |
| **Tenant App Check Enforcement** | `VERIFIED LOCALLY ONLY` (Functions) / `DESIGN ONLY` (Client & Console) | `firebase/functions/src/index.ts:40` sets `enforceAppCheck: true` on all 10 callables. However, `ops/mk-tenant-bootstrap.sh:135` leaves App Check registration as a **manual console step**, contradicting "zero-tech-input auto-setup", and Firestore/Storage App Check enforcement is NOT configured by the script! |
| **Dynamic Initialization Per Tenant** | `DESIGN ONLY` | `src/services/tenantSessionManager.ts` manages session handles in RAM, but does not yet instantiate `initializeApp(publicConfig, buildingId)` or `initializeAppCheck(tenantApp, ...)`. |
| **reCAPTCHA Enterprise Site Key Lifecycle** | `UNVERIFIED` | **Critical Architectural Question (`E1-DEF-009`):** A user switching from Hub -> Building A -> Building B triggers multiple `ReCaptchaEnterpriseProvider(siteKey)` instances in one browser window. Google's `grecaptcha.enterprise` script attaches to a single global `window.grecaptcha.enterprise`. Whether Firebase JS SDK v11 cleanly supports initializing and disposing multiple named `FirebaseApp` instances with **distinct** `reCAPTCHA Enterprise` site keys across projects (especially after `deleteApp()` and re-entry on iOS Safari) is **`UNVERIFIED`** and MUST be tested before production sign-off. |
| **API Key Restrictions & Domain Restrictions** | `DESIGN ONLY` / `FAILED` (Bootstrap Omission) | Public Firebase `apiKey` is **not a secret** and never substitutes for Authorization. However, `ops/mk-tenant-bootstrap.sh` does **NOT** apply HTTP Referrer Restrictions or API Restrictions (`Identity Toolkit`, `Token Service`, `Firestore`, `App Check`, `Installations`) to the tenant's auto-created Web API Key (`E1-DEF-011`). |
| **CSP & iOS Safari PWA Compatibility** | `FAILED` (CSP Gap) / `UNVERIFIED` (iOS) | `firebase/firebase.json:38` CSP allows `www.google.com/recaptcha/` and `www.gstatic.com/recaptcha/`, **but omits `https://apis.google.com` (needed for Google Sign-In) and `https://www.recaptcha.net`**, and `firebase/firebase.json:34` sets `X-Frame-Options: DENY` (safe for standalone hosting; ensure Hub Auth redirect uses same-origin custom domain `/__/auth/*` so iOS Safari ITP does not break `signInWithRedirect`). |
| **Invalid / Expired / Unavailable Tenant Config Behavior** | `DESIGN ONLY` | No client fallback/circuit-breaker exists yet. Required behavior: fail closed to a clear Arabic diagnostic screen ("تعذر الاتصال بمشروع العمارة — لم يتم حفظ أي بيانات محليًا"), never fall back silently to `demo` mode, never retry infinitely against invalid `projectId`/`apiKey`, and offer owner re-pairing / health check. |

---

## 5. Additional Code-Level Contradictions Found During Audit

1. **Collection Name Mismatch (`E1-DEF-012`):** `firebase/firestore.blaze.rules:65-72` separates `/inviteLookup/{codeHash}` (`allow read, write: if false`) from `/invites/{inviteId}` (`allow read: if hasRole(['association_president', 'manager'])`). However, `firebase/functions/src/core/ledgerCore.ts:1455` reads and writes `invites/{codeHash}` directly! That means `manager` can read `invites` documents keyed by `codeHash` (exposing hash IDs unnecessarily), while `/inviteLookup` is unused dead rules code.
2. **Missing `paymentSubmissions` Field Validation (`E1-DEF-013`):** `firebase/firestore.blaze.rules:221-255` validates `unitAllocations` (size 1..3) and `totalClaimedMinor`, **but does NOT validate `targetAccountId in ['cash', 'bank']`, `transferReference` string/length bounds, `transferDate` format, or `keys().hasOnly(...)`** — allowing an authenticated resident to inject arbitrary extra fields or invalid `targetAccountId` into `paymentSubmissions`.
3. **Hardcoded Default CORS Origin (`E1-DEF-004`):** `firebase/functions/src/index.ts:31` defaults `ALLOWED_ORIGINS` to `'https://app.mkbuilding.com'` if `ALLOWED_PWA_ORIGINS` env var is unset, and `ops/mk-tenant-bootstrap.sh` never configures `.env` or Functions runtime env vars (`MK_HUB_PROJECT_ID`, `ALLOWED_PWA_ORIGINS`, `MK_FUNCTION_REGION`).
4. **Unused `GEMINI_API_KEY` in `.env.example`:** `.env.example:4` still carries a template `GEMINI_API_KEY` comment despite the app having zero AI/LLM calls (not a runtime leak because it lacks `VITE_`, but should be noted for hygiene).

---

## 6. Independent Audit Verdict

**Final Gate Decision:** **`C. BLOCKED — ARCHITECTURE CORRECTIONS REQUIRED`**

Concrete architectural and implementation defects (`E1-DEF-001` through `E1-DEF-013`) must be resolved in design and local code before any Phase F client/Hub implementation proceeds, and all `UNVERIFIED` live cloud assumptions (`E1-DEF-009`, `E1-DEF-010`, live `L1`–`L6`) remain hard release blockers prior to onboarding real buildings.
