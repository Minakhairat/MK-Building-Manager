# E-01 — MK Building Manager: Production System Architecture

**Document ID:** `E-01`  
**Program Phase:** Phase E — Production Architecture & Security Design (**Architecture-Only / ZERO Cloud Execution**)  
**Document Status:** Implementation-Ready Architectural Specification (Pending Owner Approval & Live PoC Validation)  
**Date:** 2026-12-05  
**Supersedes / Consolidates:** `SYSTEM_ARCHITECTURE.md` (Phase 0) + Phase 0.1.1–0.1.7 Architecture Reconciliations  
**Scope Notice:** The current running codebase in `/app/applet/` is a **DEMO / NON-PRODUCTION** prototype. This specification defines the target production architecture; **no production backend has been implemented or deployed**, and **no cloud resources have been provisioned**.

---

## 1. Architectural Evidence Classification Standard

Every technical statement in Phase E documents is explicitly classified:
- **`[VERIFIED BY OFFICIAL DOCUMENTATION]`** — Confirmed against official Firebase / Google Cloud documentation (URL + access date `2026-12-05`).
- **`[ARCHITECTURAL PROPOSAL]`** — Target system design derived from confirmed business decisions; requires implementation and verification.
- **`[REQUIRES LIVE VALIDATION]`** — External cloud/runtime behavior that cannot be proven from docs or local emulators alone; explicitly gated on owner-authorized Live PoC tests (`L1`–`L6`).
- **`[OPEN / UNVERIFIED]`** — Unresolved platform limit, pricing detail, or business rule requiring decision or measurement before production implementation.

---

## 2. Preserved Business Decisions (Non-Negotiable Constraints)

This architecture strictly enforces all 20 confirmed product decisions (`BD-01` through `BD-20`):
1. **`BD-01` / `BD-02` Tenant Sovereignty:** Every building / owners association owns an independent Firebase project under the building owner's own Google account, billing, IAM, and teardown control.
2. **`BD-03`–`BD-07` Strict Owner Separation & Zero Credential Sharing:** Platform Hub Owner (`Account P`) and Tenant Owners (`Account A`, `Account B`, `Account C`) are completely independent. Neither the platform operator nor any owner can approve billing, IAM, or teardown for another owner. No shared passwords, 2FA codes, OAuth tokens, private keys, or service-account JSON keys.
3. **`BD-08` PWA-Only Client:** Progressive Web Application only; no native iOS/Android binaries in scope.
4. **`BD-09` Federated Global Identity + Tenant Memberships:** Single user login on the Hub (`globalUid`) with explicit per-tenant authentication handshake (never assuming Hub Firebase Auth automatically authenticates into Tenant projects).
5. **`BD-10` / `BD-11` / `BD-16` Zero Central Financial Custody & Non-Hostage Portability:** The Hub never stores customer financial transactions, resident PII ledgers, or documents. Owners retain full export, backup, and recovery rights regardless of Free/Paid subscription status.
6. **`BD-12`–`BD-15` Access Governance:** Immediate revocation stopping active reads/listeners; bounded QR/code invitations; distinct owner vs tenant permissions; multi-unit individual + consolidated owner statements.
7. **`BD-17`–`BD-20` Server-Authoritative Production Finance:** All financial postings execute server-side in **Blaze** Tenant Cloud Functions v2; **Spark** is a strictly non-financial sandbox; **Sovereign Blaze Mode** is the preferred production security model where feasible.

---

## 3. System Context Diagram

```mermaid
C4Context
  title MK Building Manager — Production System Context (Multi-Project Sovereign Topology)

  Person(resident, "Building Member", "Association President, Treasurer, Manager, Auditor, Unit Owner, or Tenant")
  Person(owner, "Building Project Owner (Accounts A/B/C)", "Legally owns Building's Google Account, Firebase Project, Billing & IAM")
  Person(operator, "Platform Owner / Operator (Account P)", "Operates MK-teck Hub PWA, Registry & Commercial Control Plane")

  System(pwa, "MK Building Manager PWA", "Static Web App (React/TS + Workbox App-Shell-Only) connecting directly to Hub & Authorized Tenant Projects")
  System(hub, "MK Platform Hub Firebase Project (Account P)", "Global Auth, Building Directory, Registration Invites, Subscriptions & Optional Token Broker (ZERO Tenant Financial Data)")

  System_Boundary(tenants, "Independent Customer-Owned Tenant Firebase Projects") {
    System(tenantA, "Building A Project (Account A)", "Sovereign Blaze Mode: Tenant Auth, Firestore, Cloud Functions v2 Ledger, Cloud Storage, Backups")
    System(tenantB, "Building B Project (Account B)", "Sovereign Blaze Mode: Independent Tenant Auth, Firestore, Cloud Functions v2 Ledger, Cloud Storage")
    System(tenantS, "Building S Project (Account S)", "Spark Sandbox Mode ONLY: Non-financial onboarding, structure, announcements & preview math")
  }

  System_Ext(recaptcha, "Google reCAPTCHA Enterprise", "App Check Web Attestation")
  System_Ext(gcpIam, "Google Cloud IAM / Resource Manager", "Owner-controlled IAM, Billing & Backup Buckets")

  Rel(resident, pwa, "Uses over HTTPS (Mobile/Desktop Browser)")
  Rel(owner, gcpIam, "Independently approves projects, billing, IAM & teardown")
  Rel(operator, hub, "Operates Hub infrastructure (Account P only)")
  Rel(pwa, hub, "1. Global Sign-In, Building Discovery, Entitlements (HTTPS + App Check)")
  Rel(pwa, tenantA, "2. Direct Tenant Auth Exchange, Read Statements, Call Financial Functions (HTTPS + App Check)")
  Rel(pwa, tenantB, "2. Direct Multi-Building Switching (Isolated FirebaseApp Instance)")
  Rel(pwa, tenantS, "2. Non-Financial Setup Only (Spark Mode)")
  Rel(pwa, recaptcha, "Obtains Web Attestation Tokens")
```

---

## 4. Container & Component Architecture

```mermaid
flowchart TB
  subgraph Browser["Client Browser — MK Building Manager PWA (Untrusted Execution Zone)"]
    UI["React 19 + TypeScript UI Shell (RTL Arabic / EN)"]
    SW["Workbox Service Worker\n(Static Shell Cache ONLY — NetworkOnly for Auth/Firestore/Storage/Functions)"]
    HubSDK["FirebaseApp #0: hubApp\n(Platform Auth + Hub Firestore)"]
    TenantPool["Isolated Tenant FirebaseApp Registry\n(1 FirebaseApp per active buildingId,\nFirestore initialized with memoryLocalCache() ONLY)"]
    RevWatcher["Active Membership & Revocation Listener\n(watches /members/{uid} -> terminates listeners & clears RAM on revoke)"]
    UI --> HubSDK
    UI --> TenantPool
    TenantPool --> RevWatcher
  end

  subgraph HubProject["Platform Hub Project — Account P (Control Plane ONLY)"]
    HubHosting["Firebase Hosting (CDN + Strict CSP/HSTS Headers)"]
    HubAuth["Firebase Auth (Global Identity: globalUid)"]
    HubDB["Hub Firestore\n(/users, /buildingLinks, /buildings, /registrationInvites, /subscriptions)"]
    HubBFF["Hub Cloud Run BFF (Account P)\n• Entitlement JWT Issuer\n• Optional Standard-Mode signBlob Broker\n• Ephemeral Onboarding Orchestrator (RAM-only OAuth)"]
    HubHosting -. serves .-> UI
    HubBFF --> HubAuth
    HubBFF --> HubDB
  end

  subgraph TenantProject["Independent Tenant Firebase Project — Account A/B/C (Sovereign Blaze Data Plane)"]
    TAuth["Tenant Firebase Auth\n(TenantAuth.uid === globalUid)"]
    TAppCheck["Firebase App Check\n(reCAPTCHA Enterprise Enforcement)"]
    TFunctions["Tenant Cloud Functions v2 (Blaze)\n• exchangePlatformToken (Sovereign Auth)\n• Financial Ledger Engine (Atomic TX)\n• Invite Redeemer & Member Revoker\n• Backup/Integrity Verifier"]
    TFirestore["Tenant Cloud Firestore\n(Units, Members, UnitAccess, Double-Entry Ledger,\nCharges, Payments, Expenses, Budgets, AuditLogs)"]
    TStorage["Tenant Cloud Storage (Regional Bucket)\n(Payment Proofs, Expense Vouchers, Building Docs)"]
    TBackup["Tenant Backup Bucket (Same Region)\n(Managed Firestore Exports + Rules Snapshot)"]

    TAppCheck --> TFunctions
    TAppCheck --> TFirestore
    TAppCheck --> TStorage
    TFunctions --> TAuth
    TFunctions --> TFirestore
    TFunctions --> TStorage
    TFirestore -. scheduled export .-> TBackup
  end

  HubSDK --> HubAuth
  HubSDK --> HubDB
  HubSDK --> HubBFF
  TenantPool --> TAppCheck
  TenantPool --> TAuth
  TenantPool --> TFirestore
  TenantPool --> TStorage
  TenantPool --> TFunctions
  HubBFF -. "Standard Mode ONLY (Optional)\nScoped signBlob on mk-auth-signer" .-> TAuth
```

---

## 5. Component Responsibilities & Strict Boundaries

### 5.1 MK Platform Hub (`Account P` — Control Plane)
| Allowed Responsibilities | Strictly Prohibited Responsibilities |
|---|---|
| Global user registration & login (`globalUid` via Email/Password, Google Sign-In, optional MFA). | **NEVER** store unit rosters, resident PII lists, ownership intervals, or tenant leases. |
| Directory of user-to-building routing pointers (`users/{uid}/buildingLinks/{buildingId}`) and public `firebaseWebConfig`. | **NEVER** store charges, assessments, receipts, expenses, budgets, bank/cash balances, or ledger entries. |
| Platform-level building registration invitations (`/registrationInvites`) and SaaS subscription billing (`/subscriptions`). | **NEVER** proxy, inspect, or cache tenant Firestore queries or Cloud Storage documents. |
| Issue short-lived signed `entitlementJwt` tokens for SaaS value-add features. | **NEVER** hold project-wide `roles/owner`, `roles/editor`, `roles/datastore.user`, or `roles/storage.admin` on any customer project. |
| Optional Standard-Mode token broker (resource-scoped `signBlob` on `mk-auth-signer` only; **zero** access in Sovereign Blaze Mode). | **NEVER** lock, encrypt, or block an owner's export/access to their own Tenant Firebase project if a subscription lapses. |

### 5.2 Independent Tenant Firebase Project (`Account A/B/C` — Data & Financial Plane)
| Component | Responsibility |
|---|---|
| **Tenant Firebase Auth** | Issues project-scoped ID tokens (`aud = tenantProjectId`, `sub = globalUid`) accepted by Tenant Firestore, Storage, and Functions. |
| **Tenant Cloud Functions v2 (Blaze)** | Sole authorized writer to all posted financial collections (`/assessments`, `/unitCharges`, `/ownerObligations`, `/payments`, `/paymentAllocations`, `/unitCredits`, `/ledgerEntries`, `/expenses` [posted], `/budgets`, `/counters`, `/idempotencyKeys`, `/auditLogs`), plus Sovereign token exchange (`exchangePlatformToken`) and member revocation (`revokeMemberAccess`). |
| **Tenant Cloud Firestore** | Authoritative system of record for building structure, memberships, `unitAccess` index, double-entry financial ledger, governance, and immutable audit logs. |
| **Tenant Cloud Storage (Blaze)** | Stores validated binary artifacts (payment proofs, expense vouchers, maintenance photos, building documents) under strict MIME and size rules. |
| **Tenant App Check** | Enforces reCAPTCHA Enterprise attestation on Firestore, Storage, and Cloud Functions to mitigate scraping and denial-of-wallet attacks. |

### 5.3 Progressive Web Application (PWA — Untrusted Client)
- **Stateless Financial Presentation:** Renders Arabic RTL / English UI, runs non-authoritative client preview calculations (for immediate UX feedback only), submits structured intents (`PaymentSubmission`, `ExpenseRequest`, `AssessmentDraft`, `ApprovalCommand`) to Tenant Cloud Functions v2, and downloads client-formatted CSV/Excel exports directly from authorized tenant reads.
- **Zero Persistent Tenant Cache (`ADR-009`):** Initializes every Tenant Firestore client strictly with `memoryLocalCache()` (RAM-only). Workbox caches static JS/CSS/font shell assets only (`NetworkOnly` for all `*.googleapis.com`, `*.firebaseapp.com`, `*.cloudfunctions.net`, `*.run.app`, and Storage URLs) to prevent cross-user data leakage on shared devices and multi-tab IndexedDB lock errors (`[VERIFIED BY OFFICIAL DOCUMENTATION]`, `https://firebase.google.com/docs/firestore/manage-data/enable-offline`, accessed `2026-12-05`).
- **Zero Embedded Secrets:** Contains only public `hubApp` Firebase web config; fetches tenant public `firebaseWebConfig` dynamically after Hub authentication. Never handles raw service-account JSON keys or owner OAuth refresh tokens.

---

## 6. Data Ownership, Data Flow & Hub Non-SPOF Guarantee

### 6.1 Primary Data Flows
1. **Sign-In & Building Discovery:** `PWA -> Hub Auth (globalUid)` -> `PWA -> Hub Firestore (users/{uid}/buildingLinks + buildings/{id}.firebaseWebConfig)`.
2. **Sovereign Blaze Tenant Session Handshake (Preferred):** `PWA (PlatformIdToken) -> Tenant Cloud Function exchangePlatformToken` -> Function verifies Google JWKS signature + `aud == mk-platform-hub` + active Tenant `/members/{globalUid}` -> mints Tenant Custom Token locally via `admin.auth().createCustomToken(globalUid)` -> `PWA calls signInWithCustomToken(tenantAuth, customToken)`.
3. **Authoritative Financial Posting (e.g., Approve Payment Submission):** `PWA (TenantIdToken + AppCheckToken + idempotencyKey) -> Tenant Cloud Function approvePaymentSubmission` -> verifies active `treasurer`/`super_owner` role -> runs atomic Firestore Transaction (idempotency check -> receipt counter increment -> immutable `PaymentTransaction` -> FIFO `PaymentAllocation` -> `AdvanceCredit 2100` -> balanced double-entry `LedgerEntry` -> `AuditLog`) -> returns reconciled receipt.
4. **Building Switching (Multi-Building User):** `PWA` retains `hubApp`, unsubscribes active listeners on Tenant A (or keeps bounded isolated `FirebaseApp` instance in RAM), authenticates into Tenant B's `FirebaseApp` (`memoryLocalCache()`), and binds UI state strictly to Tenant B's `buildingId` (preventing cross-building state leakage).

### 6.2 Hub Non-Single-Point-of-Failure (Non-SPOF) Analysis
- **During Transient Hub Outage:**
  - Active authenticated Tenant sessions continue operating for the lifetime of their Tenant Firebase Auth refresh tokens (direct `PWA <-> Tenant Project` calls bypass the Hub completely).
  - Building owners always retain direct access to their Tenant Firebase Console, Firestore data, Cloud Storage buckets, and backup exports without any Hub dependency.
- **Emergency Direct-Tenant Continuity (Sovereign Break-Glass):**
  - Because Tenant projects are owned by Accounts A/B/C and use standard Firebase Auth + Firestore, even if the Hub ceased to exist permanently, owners can export 100% of their Firestore/Storage data via `gcloud` or enable direct Email/Google Sign-In inside their Tenant project without Platform involvement (`[ARCHITECTURAL PROPOSAL]`).

---

## 7. Trust Boundaries & Failure Domains

### 7.1 Trust Boundaries
| Boundary ID | Crossing | Untrusted Side | Authoritative Enforcer | Controls |
|---|---|---|---|---|
| **TB-1** | Browser PWA ↔ Platform Hub | Browser / Device | Hub Firebase Auth + Hub Firestore Rules + Hub BFF | `PlatformIdToken`, App Check, rate limiting, strict CSP |
| **TB-2** | Browser PWA ↔ Tenant Firebase Project | Browser / Device | Tenant Firebase Auth + App Check + Tenant Firestore/Storage Rules + Tenant Cloud Functions v2 | `TenantIdToken` (`uid === globalUid`), `/members/{uid}.status == 'active'`, `unitAccess`, `allow write: if false` on posted ledger |
| **TB-3** | Platform Hub ↔ Tenant Project (Standard Mode Only) | Hub BFF | Google Cloud IAM on `mk-auth-signer` SA | Resource-scoped `roles/iam.serviceAccountTokenCreator` only; **eliminated completely in Sovereign Blaze Mode** |
| **TB-4** | Tenant Project Owner ↔ Own GCP Console | Legal Project Owner | Google Cloud IAM & Audit Logs | Owner legally controls their own project (`BD-02`); platform protects against residents/outsiders/other tenants, never against the legal owner |

### 7.2 Failure Domains & Blast Radius Isolation
| Failure Event | Blast Radius | Contained? | Recovery Mechanism |
|---|---|---|---|
| Compromise of a resident or treasurer account in Building A | **Building A only** (limited by role & server-side dual control / append-only ledger) | **YES** — zero access to Hub or Buildings B/C | Revoke `/members/{uid}` + `revokeRefreshTokens` + append compensating reversal entries |
| Building A owner deletes or misconfigures their Firebase project | **Building A only** | **YES** — Hub & Buildings B/C unaffected | Clean-room restore from Building A's regional backup bucket (`E-06`) |
| Building A hits Spark daily quota or Blaze budget alert | **Building A only** | **YES** — independent billing & quotas | Owner adjusts quota/plan; zero noisy-neighbor impact on Buildings B/C |
| Hub BFF outage or compromise (Sovereign Blaze Mode) | Hub discovery & new cross-project token exchanges | **YES** — Hub has zero IAM on Sovereign Blaze tenants and stores zero tenant financial data | Restore Hub from IaC; existing tenant data remains 100% untouched |
| Hub BFF compromise (Standard `signBlob` Mode) | **CRITICAL:** Attacker could mint custom tokens for any `globalUid` on Standard-Mode tenants | **PARTIAL** — still bounded by Tenant `/members/{uid}` role, cannot bypass server-side rules, but can impersonate existing active members | **Primary reason Sovereign Blaze Mode (`BD-20`) is mandatory for production financial grade** (`E-02`, `E-07`) |

---

## 8. External Dependencies & Official Documentation References

| Dependency | Role | Risk / Constraint | Official Reference (Accessed `2026-12-05`) |
|---|---|---|---|
| **Firebase Authentication** | Global Hub Auth + Per-Tenant Project Auth | Strictly project-scoped tokens; 1-hour ID token TTL; `revokeRefreshTokens` does not immediately invalidate already-minted ID tokens without server/rule checks | `https://firebase.google.com/docs/auth/admin/create-custom-tokens`, `https://firebase.google.com/docs/auth/admin/manage-sessions` |
| **Cloud Firestore** | Hub Registry + Per-Tenant Authoritative DB | 1 MiB/doc, 500 ops/transaction, 60s tx idle limit, ~1 write/sec single-doc contention guideline, 10 `get()/exists()` rule calls/request | `https://firebase.google.com/docs/firestore/quotas`, `https://firebase.google.com/docs/firestore/manage-data/transactions` |
| **Cloud Functions v2 (Cloud Run)** | Authoritative Tenant Financial Engine + Sovereign Auth Exchange | **Requires Blaze plan**; builds deploy via Cloud Build into Artifact Registry (`gcf-artifacts`) | `https://firebase.google.com/pricing`, `https://cloud.google.com/functions/pricing` |
| **Cloud Storage for Firebase** | Tenant Payment Proofs, Vouchers, Docs & Backups | **Requires Blaze plan** (enforced Feb 3, 2026); regional buckets (`europe-west3`/`me-central1`) excluded from Always Free 5 GB | `https://firebase.google.com/pricing`, `https://cloud.google.com/storage/pricing` |
| **Firebase App Check + reCAPTCHA Enterprise** | Anti-abuse / anti-scraping attestation | 10,000 free assessments/month per billing account/org; Replay Protection multiplies assessment cost | `https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider`, `https://cloud.google.com/security/products/recaptcha#pricing` |
| **Google Cloud IAM & Billing** | Independent Owner Governance & Metering | Budget alerts are notifications only (NOT hard spend caps); native spend caps cover select services only and are non-instantaneous | `https://cloud.google.com/billing/docs/how-to/budgets`, `https://cloud.google.com/billing/docs/how-to/spend-cap-budgets` |
