# MK Building Manager — Firebase Ownership & Isolation Architecture

**Document Status:** Phase 0.1 Reconciled Deep-Dive  
**Focus:** Tenant Data Sovereignty, Safe Project Onboarding, Ownership Verification, Backup/Restore, and Freemium Boundaries  

---

## 1. Feasibility Assessment: Independent Firebase Project per Building

### Verdict: **Technically Feasible with Explicit Blaze Requirements for Full Production Integrity**

Hosting one independent Firebase project per building under the building owner's Google account satisfies strict legal/financial data sovereignty (`ARCHITECTURAL PROPOSAL`). However, Phase 0.1 verification against official Firebase and Google Cloud documentation establishes four hard operational constraints:

1. **Firebase Project Quota per Google Account (`VERIFIED BY OFFICIAL DOCUMENTATION`):** Standard Google accounts have soft GCP project creation quotas (typically ~5–30 projects before requesting a quota increase). Individual building owners (1–3 buildings) are unaffected; portfolio companies managing 20+ buildings must request quota increases or connect projects across multiple accounts.
2. **Spark (Free) vs. Blaze (Pay-As-You-Go) Hard Boundaries (`VERIFIED BY OFFICIAL DOCUMENTATION`):**
   - **Spark Plan Includes:** Firebase Auth (Email/Google up to 50K MAU), Cloud Firestore (1 GiB storage, 50K reads/day, 20K writes/day, 20K deletes/day, 10 GiB/month egress — eligible in `europe-west3` & `me-central1`), Firebase Hosting, and App Check (up to 10K reCAPTCHA Enterprise assessments/month).
   - **Cloud Storage Requires Blaze (`VERIFIED BY OFFICIAL DOCUMENTATION`):** New default buckets (`*.firebasestorage.app`) and Cloud Storage access across projects (fully enforced February 3, 2026) strictly **require the Blaze plan**; Spark requests return `402`/`403`. Furthermore, Cloud Storage's 5 GB Always Free tier applies **only** to `us-central1`, `us-east1`, and `us-west1`—buckets in `europe-west3` or `me-central1` incur regional pay-as-you-go charges from byte 1.
   - **Cloud Functions v2 & Managed Firestore Exports Require Blaze (`VERIFIED BY OFFICIAL DOCUMENTATION`):** Server-side authoritative financial posting (Cloud Functions) and `gcloud firestore export` strictly require Blaze.
   - **Product Implication (`Phase 0.1.1`):** Spark is strictly a **Non-Production Financial Mode** (onboarding, structure, unit/member setup, announcements, maintenance, and ephemeral preview calculations only). All authoritative financial operations (posted assessments, payment approvals, final receipts, ledger mutations, reversals) and binary Cloud Storage uploads are **unavailable without Blaze Tenant Cloud Functions v2**.
3. **Rule & Schema Drift:** Deploying security rule updates across 500 independent projects requires version tracking (`/system/metadata.rulesVersion`) and owner-triggered fleet upgrade workflows.
4. **No Cross-Project Queries:** Cross-building summaries aggregate client-side across authorized connections.

---

## 2. Isolation Model: What Lives Where

| Data Category | Platform Central Project | Tenant Building Firebase Project | Justification |
|---|---|---|---|
| Global User Auth (`uid`, email/phone, MFA) | **YES** | Mirror `uid` in `/members` only | Single login across all buildings. |
| User-to-Building Routing List (`buildingId`, role hint) | **YES** | Authoritative role in `/members/{uid}` | Needed to render Building Switcher after login. |
| Public `firebaseWebConfig` (`apiKey`, `projectId`, `appId`, etc.) | **YES** | Originated here | These are public client identifiers, not secrets. |
| Building Registration Invites & Subscription Billing | **YES** | Signed read-only entitlement mirror (optional) | Commercial control plane. |
| Building Units, Blocks, Areas, Custom Types | **NO** | **YES** | Tenant operational data. |
| Owner / Co-Owner / Tenant Profiles & Lease Scopes | **NO** | **YES** | Resident PII stays inside building project. |
| Assessments, Invoices, Ledger Entries, Cash/Bank Balances | **NO** | **YES** | Strict financial sovereignty. |
| Payment Proof Images, Expense Invoices, Contracts | **NO** | **YES** (Tenant Storage) | Private documents stay under owner control. |
| Audit Logs & Member Invitations | **NO** | **YES** | Governance isolation. |

---

## 3. Safe Firebase Project Onboarding & Ownership Verification

### 3.1 Security Requirement
**NEVER** ask a building owner to download a raw JSON Service Account Private Key and paste it into a browser form, and **NEVER** store unencrypted owner OAuth refresh tokens or admin keys in the client or in plaintext databases.

### 3.2 Onboarding Pattern A: OAuth-Assisted Automated Provisioning (Primary Target UX)
1. **Eligibility Gate:** Building owner redeems a valid **Building Registration Invitation** in the PWA.
2. **Ownership Verification & Provisioning Consent:**
   - Owner clicks **"Connect Google / Firebase Project"** in the onboarding wizard.
   - PWA initiates a dedicated, **ephemeral** Google OAuth authorization flow requesting short-lived access to the owner's Google Cloud / Firebase Management APIs (`firebase`, `cloudplatformprojects.readonly` / `serviceusage`, `firebaserules`).
   - OAuth authorization code is exchanged server-side by the **Platform Onboarding Service** (PKCE + `state` CSRF binding); the access token lives strictly in memory for the duration of the setup job (< 60 seconds) and is **never persisted**.
3. **Server-Side Verification Steps:**
   - Verify the caller holds `roles/owner` (or `resourcemanager.projects.setIamPolicy` permission) on the selected `projectId` via Resource Manager `testIamPermissions`.
   - Verify billing status (Spark vs Blaze) and warn clearly if Storage/Functions require Blaze activation.
4. **Automated Bootstrap inside Owner's Project:**
   - Ensure Firestore API (`firestore.googleapis.com`) and Firebase Auth (`identitytoolkit.googleapis.com`) are enabled.
   - Create default Firestore database (if not yet created) in the owner's chosen region (e.g., `eur3` or `me-central1` / `europe-west3`).
   - Register a Web App in the Firebase project and retrieve its public `firebaseConfig`.
   - Deploy versioned baseline `firestore.rules`, `firestore.indexes.json`, and `storage.rules` (if Storage bucket exists) via the Firebase Rules API.
   - Configure **Token Broker Trust (`REQUIRES LIVE VALIDATION` in Test Suite T1):**
     - Creates a dedicated, minimally-scoped GCP Service Account inside the tenant project (`mk-auth-signer@<tenant-project>.iam.gserviceaccount.com` with zero Firestore/Storage IAM roles) and grants Platform Broker `roles/iam.serviceAccountTokenCreator` (`iam.serviceAccounts.signBlob`) **strictly on that signer service account resource**.
     - In Sovereign Blaze Mode, deploys `exchangePlatformToken` Cloud Function v2 inside the tenant project instead (zero Platform IAM on tenant).
   - Writes the initial `/system/metadata` and `/members/{ownerGlobalUid}` (`role: 'super_owner'`, `schemaVersion: 1`) document inside the tenant Firestore.
5. **Challenge Confirmation & Cleanup:**
   - Platform registers the building in `buildings/{buildingId}` with `ownershipVerified: true` and immediately revokes/discards the ephemeral OAuth token.

### 3.3 Onboarding Pattern B: Guided Owner-Run CLI / Cloud Shell Setup (Zero-Trust Fallback)
Required when:
- Google OAuth app verification for sensitive `cloud-platform` scopes is still pending, OR
- An enterprise/HOA IT admin refuses to grant temporary OAuth write access to the Platform.

**Flow:**
1. Owner creates a Firebase project manually in Firebase Console.
2. Platform Onboarding Wizard generates a one-time `challengeToken` and a verifiable open-source setup script (executed by the owner inside **Google Cloud Shell** or local `firebase-tools` / `gcloud` CLI).
3. The script runs locally under the owner's own shell credentials to:
   - Deploy MK's open-source `firestore.rules` and `storage.rules`.
   - Create the scoped token-signer service account and grant `Token Creator` to MK's broker identity.
   - Write the `challengeToken` to `/system/verification` in Firestore and output the public `firebaseConfig`.
4. Owner enters `projectId` / public `firebaseConfig` in the PWA; Platform verifies the `challengeToken` and activates the building.

### 3.4 Ongoing Ownership Verification & Disconnect Rights
- Building owners can **revoke** MK Platform's token-minting IAM binding inside Google Cloud IAM at any moment—instantly cutting off platform access while keeping 100% of their data intact.
- When transferring building leadership (e.g., new HOA Board President), the platform supports an **Ownership Handover Verification** flow requiring re-verification of Google Cloud IAM `roles/owner` by the incoming Super Owner.

---

## 4. Security Rules & Schema Versioning Across Independent Projects

### 4.1 Rule Versioning Strategy
- Every tenant project stores `/system/metadata`:
  ```json
  {
    "schemaVersion": 1,
    "rulesVersion": "1.0.0",
    "brokerMode": "iam_delegated_signblob",
    "buildingId": "bldg_01J...",
    "createdAt": "..."
  }
  ```
- When the PWA connects to a tenant project, it checks `rulesVersion` and `schemaVersion` against `MIN_SUPPORTED_RULES_VERSION`.
- If a critical security rule patch is released:
  - **Non-breaking updates:** Building Super Owner sees a one-click **"Update Security Rules"** banner in Building Settings (uses ephemeral owner OAuth or downloadable `firebase deploy --only firestore:rules` package).
  - **Critical vulnerability patches:** Platform flags `rulesVersion < MIN_SAFE_VERSION` and restricts sensitive UI flows until the owner applies the rule update.

### 4.2 Firebase App Check Strategy (`VERIFIED BY OFFICIAL DOCUMENTATION`)
- Both **Platform Central Project** and **each Tenant Project** enable **Firebase App Check** using **reCAPTCHA Enterprise** (10,000 free assessments/month; Spark allows 4 risk score thresholds, Blaze unlocks all 11).
- **Cost Control via Token TTL:** App Check refreshes tokens at ~50% of TTL. Setting Token TTL to **7 days** (maximum) and disabling Replay Protection on routine reads minimizes `assessment.create()` volume to stay comfortably inside the 10K free monthly tier.

---

## 5. Independent Tenant Backup, Restore, Export & Migration

*A ZIP archive alone is not proof of recoverability. Backups must cover data, attachments, rules/indexes, auth identity mapping, optional encryption, and deterministic post-restore verification.*

### 5.1 Backup Modes by Firebase Plan
- **Blaze Plan Buildings (`VERIFIED BY OFFICIAL DOCUMENTATION`):** Use native `gcloud firestore export gs://<building-backup-bucket>` (in the same region as Firestore to avoid cross-region egress) + Cloud Storage object sync + versioned `firestore.rules`, `storage.rules`, `firestore.indexes.json`, and `/system/metadata` IaC snapshot. Supports consistent point-in-time exports.
- **Spark Plan Buildings (Client-Orchestrated Portability Export):** Because managed GCS exports require Blaze, the PWA runs a `super_owner`-only paginated export packaging `mk-building-backup-v1.zip` (or AES-256-GCM passphrase-encrypted `.mkbak` archive via Web Crypto API):
  - `manifest.json` (`buildingId`, `schemaVersion`, `rulesVersion`, `exportStartedAt`, `exportCompletedAt`, per-collection doc counts, SHA-256 checksums, trial balance hash).
  - `collections/*.ndjson`, `config/firestore.rules`, `config/storage.rules`, `config/firestore.indexes.json`, and `reports/*.csv`.
  - **Spark Consistency Warning:** Client-side paginated exports are not atomic database snapshots; UI warns the Super Owner to pause financial postings during export and records start/end timestamps in `manifest.json`.
- **Subscription Independence:** Owner-initiated export is **100% unlocked regardless of Free/Pro/Canceled status**.

### 5.2 Authentication Migration Limitations, Permission Non-Leakage & Secure Building Recovery
- **Auth Limitation:** Firebase Auth user records/password hashes/OAuth links are **not** included in Firestore exports.
- **Permission Non-Leakage Rule:** Backup and restore **must never** transfer IAM bindings, old `mk-auth-signer` service accounts, old Cloud Run URLs, or stale OAuth grants from the source project into the target project.
- **Secure Building Recovery Procedure (Clean-Room Restore):**
  1. Provision a fresh Firebase project under the verified Building Owner's Google account (zero inherited IAM from the old/compromised project).
  2. Deploy clean `firestore.rules`, `storage.rules`, `firestore.indexes.json`, and Tenant Cloud Functions v2, plus a brand-new `mk-auth-signer` service account.
  3. Import data/Storage objects idempotently via Restore Importer; audit `/members` to revoke any compromised UIDs (`status = 'revoked'`) and call `revokeRefreshTokens` if recovering from compromise.
  4. Execute mandatory Post-Restore Integrity Verification: document counts & SHA-256 checksums vs `manifest.json`, Trial Balance (`Sum(debits) === Sum(credits)`), sub-ledger reconciliation (`Sum(unitCharges.remainingMinor) === FinancialAccount(1200)` and `Sum(unitCredits) === FinancialAccount(2100)`), and receipt counter monotonicity (`counters/receipts_{year}.nextSeq > max(payments.receiptSeq)`).
  5. Only after verification passes, update Platform `buildings/{buildingId}.tenantProjectId` to the clean project. Because `TenantAuth.uid === PlatformAuth.uid`, active non-revoked members automatically authenticate into the recovered project on next session. (If migrating **off** MK Platform entirely, `/members` exports `email`, `phone`, `fullName`, and `role` for external re-linking.)

---

## 6. Subscription Management Without Compromising Data Ownership

### 6.1 Threat to Avoid: Vendor Lock-In / Data Hostage
If a building stops paying for Pro, MK Building Manager MUST NEVER delete, encrypt with platform-only keys, or block the owner from exporting their Firebase data.

### 6.2 Enforcement Architecture
1. **Billing Lives in Control Plane:** `subscriptions/{buildingId}` tracks `tier` (`free`, `pro`, `portfolio`), `status` (`active`, `past_due`, `grace_period`, `canceled`), and `limits` (`maxUnits: 12`, `maxAdmins: 2`).
2. **Signed Entitlement Token:** When Platform Backend mints a tenant session, it also returns a signed `entitlementJwt` (valid 1–4 hours, signed by Platform's Ed25519/RS256 key) specifying allowed features and unit limits.
3. **Where Limits Are Enforced:**
   - **Platform-Hosted Value-Add Features** (Automated WhatsApp/Email reminders, Payment Gateway webhook settlement, Cloud-rendered batch PDF jobs, Multi-building portfolio analytics): Enforced **100% strictly server-side** by Platform Backend verifying `subscriptions/{buildingId}`.
   - **Client-Executed Pro Features** (e.g., advanced weighted voting UI, extra admin seat UI): Enforced in the PWA via `entitlementJwt` verification.
   - **Unit Count Cap (`maxUnits` on Free Tier):** Enforced softly in the PWA and optionally via a synced signed `/system/entitlement` doc checked in Tenant Firestore Rules—acknowledging that because the Building Owner controls their own Firebase project, a technical owner *could* manually edit their own Firestore Rules via Firebase Console to bypass client/rule unit caps. **Trade-off Acceptance:** This is an inherent consequence of true customer data ownership; the business model relies on genuine SaaS convenience, platform integrations, automated workflows, and ethical commercial agreements rather than DRM-style data lock-in.

---

## 7. Open Technical Questions (Phase 0.1 Status)

1. **Orphaned Project Detection (`ARCHITECTURAL PROPOSAL`):** Define automated detection and graceful archival state in `userBuildingLinks` if a building owner deletes their Firebase project directly in GCP Console without notifying MK Platform.
2. **Rules Fleet Upgrade UX (`ARCHITECTURAL PROPOSAL`):** Validate whether owners prefer ephemeral OAuth one-click rule updates or copy-paste Cloud Shell upgrade commands.
3. **Regional Cost Telemetry UX (`ARCHITECTURAL PROPOSAL`):** Design clear Arabic/English pre-onboarding cost estimator explaining `europe-west3`/`me-central1` Storage fees vs `us-central1` Always Free tier.
*(See `PHASE_0_1_ARCHITECTURE_REVIEW.md` Section H and `PHASE_0_1_1_GAP_CLOSURE_REPORT.md` Gap 3 for full per-service operational cost responsibilities, hidden Artifact Registry container storage costs, and confirmation that GCP budget alerts do NOT cap spending.)*
