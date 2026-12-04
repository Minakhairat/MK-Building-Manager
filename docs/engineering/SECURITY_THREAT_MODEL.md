# MK Building Manager — Security Threat Model

**Document Status:** Phase 0.1 Reconciled Security Architecture  
**Methodology:** STRIDE + Multi-Tenant Trust Boundary Analysis  
**Critical Principle:** *Every client request is untrusted; Tenant Firestore & Storage Security Rules AND Tenant Server-Side Cloud Functions (Blaze Production Grade) form the preventive security boundary.*  

---

## 1. Trust Boundaries

1. **TB-1 (Browser PWA <-> Platform Control Plane):** Untrusted user device communicating over HTTPS with Platform Auth & Platform Backend. Protected by `PlatformIdToken` + Firebase App Check + Rate Limiting.
2. **TB-2 (Platform Control Plane <-> Tenant Project IAM):** High-sensitivity boundary where Platform Backend calls `iam.serviceAccounts.signBlob` on `mk-auth-signer` (Standard Mode) or runs ephemeral OAuth onboarding. Protected by resource-scoped `roles/iam.serviceAccountTokenCreator` (zero Firestore/Storage access), zero persisted owner OAuth tokens, and audit trails.
3. **TB-3 (Browser PWA <-> Tenant Firebase Project):** Direct client-to-Firestore/Storage/Cloud-Functions connection. Protected by Tenant Firebase Auth (`request.auth.uid`), Firebase App Check, and **Tenant Firestore/Storage Security Rules**.
4. **TB-4 (Tenant Owner <-> Tenant Firebase Console):** Building Super Owner physically owns their Firebase project. **Important Reality:** The platform defends *against malicious residents, external attackers, and cross-tenant leaks*—it cannot cryptographically prevent the legal Google Cloud Owner of a project from editing their own database in GCP Console (nor should it, per Confirmed Product Decision #2).

---

## 2. Threat Analysis & Mitigations

### T-01: Cross-Tenant Data Access / Token Replay
- **Threat:** User who is `super_owner` of Building A attempts to use their session or manipulate `buildingId` / `firebaseConfig` in the PWA to read Building B's Firestore.
- **Mitigation:**
  - `Building B` is a separate Firebase Project with distinct project ID, signing keys, and `/members` collection.
  - Platform Backend ONLY mints a custom token for `Building B` if `userBuildingLinks` (or valid invite intent) permits, AND `Building B` Firestore Rules independently verify `exists(/databases/$(database)/documents/members/$(request.auth.uid))` with `status == 'active'`.
  - Custom tokens minted for `Building B` carry `aud` scoped strictly to `Building B`.

### T-02: Fake Payment Confirmation / Resident Tampering with Balances
- **Threat:** A malicious resident modifies client JS or crafts a direct Firestore REST call attempting to mark their `paymentSubmissions` doc as `approved`, write directly to `/payments` or `/ledgerEntries`, or reduce their `unitCharges.remainingMinor`.
- **Mitigation (Firestore Security Rules):**
  - Residents (`owner`, `tenant`) ONLY have `create` permission on `/paymentSubmissions` with strict field validation (`status == 'submitted'`, `submittedByUid == request.auth.uid`, `totalClaimedMinor > 0`, unit access verified on every entry in `unitAllocations`, `allow update, delete: if false;`).
  - `/payments`, `/ledgerEntries`, `/unitCharges`, `/financialAccounts`, `/auditLogs`, `/counters`: **Residents and tenants have zero write access in all modes.**

### T-03: Malicious or Compromised Treasurer Modifying Ledger / Bypassing Accounting Invariants
- **Phase 0.1.1 Corrected Assessment:**
  - **Firestore Rules CANNOT enforce multi-line double-entry balancing, batch assessment allocations, or multi-charge reversal equivalence (`NOT FEASIBLE / UNSUPPORTED`).** A client-side validator is **not** a security boundary, and an after-the-fact audit view is **not** preventive enforcement.
  - **Required Production Mitigation (Blaze Tenant Cloud Functions):** All financial posting (`generateAssessmentRun`, `approvePaymentSubmission`, `recordManualPayment`, `reverseTransaction`, `postExpense`) executes inside **Tenant Cloud Functions v2** (inside the building's own Firebase project). Client SDK writes to `/assessments`, `/unitCharges`, `/ownerObligations`, `/payments`, `/paymentAllocations`, `/unitCredits`, `/ledgerEntries`, `/counters`, `/idempotencyKeys` are **hard-denied (`allow write: if false;`)**.
  - **Spark Non-Production Financial Lockout:** Because Spark projects cannot run Cloud Functions, **authoritative financial posting is completely disabled on Spark (`allow write: if false;` on all posted financial collections in `firestore.spark.rules` as well)**. Spark permits only building/unit/member setup, announcements, maintenance, and ephemeral preview calculations.

### T-04: Exposure of Owner Google OAuth Tokens or Service Account Keys During Onboarding
- **Threat:** Leakage of owner's Google Cloud `Owner` OAuth token or raw Service Account JSON key via browser storage, logs, or Platform DB breach.
- **Mitigation:**
  - Browser NEVER handles raw Service Account keys.
  - OAuth onboarding uses Authorization Code + PKCE; Platform Backend holds the short-lived access token strictly in RAM during the <60s bootstrap, revokes/discards it immediately, and never logs headers or tokens.
  - Platform Broker uses IAM `signBlob` on a tenant-local `mk-auth-signer` service account that has **ZERO Firestore/Storage/Project IAM roles**—it can ONLY be used to sign Firebase Custom Tokens!

### T-05: Invitation Code Brute-Forcing & Unauthorized Building Joining
- **Threat:** Attacker enumerates building IDs and brute-forces 6-digit invite codes to join buildings as an owner.
- **Mitigation:**
  - Member invite codes use minimum **8–10 characters Crockford Base32** (~40–50 bits of entropy) + expiration (`expiresAt`, default 7 days).
  - Invite lookup collection `/inviteLookup/{codeHash}` sets `allow list: if false;` (only exact `get` by SHA-256 hash).
  - Platform Backend `/v1/invitations/redeem-session` enforces **Firebase App Check + IP/UID exponential rate-limiting** (e.g., max 5 failed attempts per 15 minutes).
  - Building Admins can enable `requiresAdminApproval: true` so redeemed invites place users into `pending_approval` until visually confirmed.

### T-06: Tenant (Leaseholder) Viewing Owner-Only Financial Data
- **Threat:** A renter queries `/ownerObligations`, `/assessments`, or `/financialAccounts` (Reserve Fund) directly via Firestore SDK even if the PWA UI hides those tabs.
- **Mitigation:**
  - **Enforced in Firestore Security Rules, NOT just UI!**
  - `role == 'tenant'` is denied `read` on `/ownerObligations`, `/ownerships`, `/financialAccounts` (reserve/bank balances), and any `/unitCharges` where `resource.data.liabilityClass != 'occupant_payable'`.
  - Unit access checks `/unitAccess/$(unitId + '_' + request.auth.uid)` to ensure `isActive == true` and `accessType == 'tenant'` before allowing read of scoped `unitCharges`.

### T-07: Malicious File Upload / XSS via Storage Receipts & Documents
- **Threat:** User uploads an `.html` or `.svg` containing malicious `<script>` as a payment proof, or uploads a 500 MB file to exhaust the building's free quota.
- **Mitigation (Tenant Storage Security Rules):**
  - Enforce `request.resource.size < 5 * 1024 * 1024` (5 MiB max for receipts; 15 MiB for building PDFs).
  - Enforce strict MIME allowlist: `request.resource.contentType.matches('image/(jpeg|png|webp)|application/pdf')` (explicitly **block** `image/svg+xml` and `text/html`!).
  - Serve downloads with `Content-Disposition: attachment` or render images safely in `<img>` / sanitized PDF viewer—never execute uploaded content in app origin.
  - Zero raw `dangerouslySetInnerHTML` anywhere in React components (preventing stored XSS in Arabic/English descriptions or announcement bodies).

### T-08: Quota Exhaustion / Denial of Wallet on Owner's Firebase Project
- **Threat:** Unauthenticated scrapers spam reads against a building's public `apiKey`/`projectId` to burn its 50K/day Spark read quota or rack up Blaze charges.
- **Mitigation:**
  - **Zero unauthenticated Firestore reads** (`request.auth != null` + active `/members` check required on all collections).
  - Enable and enforce **Firebase App Check** (reCAPTCHA Enterprise / v3) on every tenant project.
  - Strict Firestore query pagination (`limit(25)` / `limit(50)`) and avoiding real-time `onSnapshot` listeners on large historical archive collections.

---

## 3. Baseline Firestore Security Rules Skeleton (Blaze Production Mode — Preventive Server-Side Ledger Lock)

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isAuthed() {
      return request.auth != null;
    }
    function memberDoc() {
      return get(/databases/$(database)/documents/members/$(request.auth.uid));
    }
    function isActiveMember() {
      return isAuthed()
        && exists(/databases/$(database)/documents/members/$(request.auth.uid))
        && memberDoc().data.status == 'active';
    }
    function hasRole(roles) {
      return isActiveMember() && (memberDoc().data.role in roles);
    }
    function isFinanceAdmin() {
      return hasRole(['super_owner', 'treasurer']);
    }
    function hasUnitAccess(unitId) {
      let accessPath = /databases/$(database)/documents/unitAccess/$(unitId + '_' + request.auth.uid);
      return isActiveMember() && exists(accessPath) && get(accessPath).data.isActive == true;
    }
    function unitAccessType(unitId) {
      return get(/databases/$(database)/documents/unitAccess/$(unitId + '_' + request.auth.uid)).data.accessType;
    }

    // PRODUCTION BLAZE MODE: Client writes to posted financial collections are HARD-DENIED.
    // All financial mutations occur exclusively inside Tenant Cloud Functions (Admin SDK).
    match /ledgerEntries/{entryId} {
      allow read: if hasRole(['super_owner', 'manager', 'treasurer', 'auditor'])
        || (hasRole(['owner']) && memberDoc().data.permissions.canViewBuildingLedgerSummary == true);
      allow write: if false;
    }

    match /payments/{paymentId} {
      allow read: if isFinanceAdmin() || hasRole(['auditor'])
        || (hasUnitAccess(resource.data.unitId) && (unitAccessType(resource.data.unitId) == 'owner' || resource.data.payerUid == request.auth.uid));
      allow write: if false;
    }

    match /unitCharges/{chargeId} {
      allow read: if isFinanceAdmin() || hasRole(['auditor'])
        || (hasUnitAccess(resource.data.unitId) && (
          unitAccessType(resource.data.unitId) == 'owner'
          || (unitAccessType(resource.data.unitId) == 'tenant' && resource.data.liabilityClass == 'occupant_payable')
        ));
      allow write: if false;
    }

    // Bounded helper keeping total exists()/get() calls <= 8 (below Firestore Rules' 10-call hard ceiling)
    function validSubmissionAlloc(alloc) {
      return alloc is map
        && alloc.keys().hasAll(['unitId', 'claimedMinor'])
        && alloc.keys().hasOnly(['unitId', 'claimedMinor', 'preferredChargeIds'])
        && alloc.unitId is string
        && alloc.claimedMinor is int
        && alloc.claimedMinor > 0
        && alloc.claimedMinor <= 100000000000
        && hasUnitAccess(alloc.unitId);
    }

    match /paymentSubmissions/{subId} {
      allow read: if isFinanceAdmin() || hasRole(['auditor']) || resource.data.submittedByUid == request.auth.uid;
      // Direct client create capped at <= 3 units so Rules stay within the 10-call get()/exists() limit.
      // Portfolios with 4+ units, rounding/currency checks, and canonical deduplication MUST use submitPaymentSubmission Cloud Function.
      allow create: if isActiveMember()
        && request.resource.data.submittedByUid == request.auth.uid
        && request.resource.data.status == 'submitted'
        && request.resource.data.totalClaimedMinor is int
        && request.resource.data.totalClaimedMinor > 0
        && request.resource.data.unitAllocations is list
        && request.resource.data.unitAllocations.size() >= 1
        && request.resource.data.unitAllocations.size() <= 3
        && validSubmissionAlloc(request.resource.data.unitAllocations[0])
        && (request.resource.data.unitAllocations.size() < 2 || (
          validSubmissionAlloc(request.resource.data.unitAllocations[1])
          && request.resource.data.unitAllocations[1].unitId != request.resource.data.unitAllocations[0].unitId
        ))
        && (request.resource.data.unitAllocations.size() < 3 || (
          validSubmissionAlloc(request.resource.data.unitAllocations[2])
          && request.resource.data.unitAllocations[2].unitId != request.resource.data.unitAllocations[0].unitId
          && request.resource.data.unitAllocations[2].unitId != request.resource.data.unitAllocations[1].unitId
        ))
        && (
          (request.resource.data.unitAllocations.size() == 1 && request.resource.data.unitAllocations[0].claimedMinor == request.resource.data.totalClaimedMinor)
          || (request.resource.data.unitAllocations.size() == 2 && request.resource.data.unitAllocations[0].claimedMinor + request.resource.data.unitAllocations[1].claimedMinor == request.resource.data.totalClaimedMinor)
          || (request.resource.data.unitAllocations.size() == 3 && request.resource.data.unitAllocations[0].claimedMinor + request.resource.data.unitAllocations[1].claimedMinor + request.resource.data.unitAllocations[2].claimedMinor == request.resource.data.totalClaimedMinor)
        );
      allow update, delete: if false; // Review transitions handled by Tenant Cloud Function
    }

    match /auditLogs/{logId} {
      allow read: if hasRole(['super_owner', 'auditor', 'treasurer', 'manager']);
      allow write: if false; // Written exclusively by Cloud Functions in Production Blaze Mode
    }
  }
}
```
*(Note: In Spark Non-Production Mode, `firestore.spark.rules` ALSO sets `allow write: if false;` on `/assessments`, `/unitCharges`, `/ownerObligations`, `/payments`, `/paymentAllocations`, `/unitCredits`, `/ledgerEntries`, `/counters`, and `/expenses`—posted financial operations remain unavailable until Blaze Tenant Cloud Functions are deployed.)*
