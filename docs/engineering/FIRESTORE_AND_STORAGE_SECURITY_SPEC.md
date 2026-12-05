# E-05 — MK Building Manager: Firestore & Storage Security Specification

**Document ID:** `E-05`  
**Program Phase:** Phase E — Production Architecture & Security Design (**Architecture-Only / ZERO Cloud Execution**)  
**Date:** 2026-12-05  
**Extends & Reconciles:** `DATA_MODEL.md`, `SECURITY_THREAT_MODEL.md`, Phase 0.1.3 Rules Hardening + Mandatory Technical Decision #8  

---

## 1. Tenant Data Schema & Collection Ownership Matrix

Every collection inside a Tenant Firebase Project has a single explicit writer class. **Zero client direct writes are permitted on any posted financial, counter, idempotency, or audit collection.**

| Collection Path | Owner / Domain | Authorized Client Reads | Authorized Client Writes (Direct SDK) | Authoritative Writer |
|---|---|---|---|---|
| `/system/metadata` | Governance / Config | Active members | **NONE** (`false`) | Tenant Cloud Functions v2 (or Owner Bootstrap) |
| `/members/{uid}` | Identity / RBAC | Self (`uid == auth.uid`) OR `association_president`, `manager`, `treasurer`, `auditor` | **NONE** (`false`) — prevents self-promotion | Tenant Cloud Functions v2 (`redeemInvite`, `updateMemberRole`, `revokeMemberAccess`) |
| `/unitAccess/{unitId}_{uid}` | Security Index | Self OR `association_president`, `manager`, `treasurer`, `auditor` | **NONE** (`false`) | Tenant Cloud Functions v2 (atomic with `/ownerships` & `/tenancies`) |
| `/units/{unitId}`, `/blocks/{id}`, `/unitTypes/{id}` | Building Structure | Active members | **Blaze:** `false` (via Functions for uniqueness & audit); **Spark Sandbox:** `association_president`/`manager` only | Cloud Functions v2 (Blaze) |
| `/ownerships/{id}`, `/tenancies/{id}` | Legal Occupancy | `association_president`, `manager`, `treasurer`, `auditor`, or self (`ownerUid`/`tenantUid`) | **NONE** (`false`) | Cloud Functions v2 |
| `/financialAccounts/{id}` | Treasury Accounts | `association_president`, `treasurer`, `auditor`, `manager`; `owner` (summary flag); **DENIED `tenant`** | **NONE** (`false`) | Cloud Functions v2 |
| `/assessments/{id}` | Billing Runs | `association_president`, `treasurer`, `auditor`, `manager`, `owner` (read-only); **DENIED `tenant`** | **NONE** (`false`) | Cloud Functions v2 |
| `/assessmentDrafts/{id}` | Unposted Drafts | `association_president`, `treasurer`, `manager` | `association_president`, `treasurer`, `manager` (validated draft schema only; zero ledger impact) | Authorized Managers / Functions |
| `/unitCharges/{id}` | Unit Sub-Ledger | Finance/Audit OR `hasUnitAccess(unitId)` (`owner`: all; `tenant`: `liabilityClass == 'occupant_payable'` ONLY) | **NONE** (`false`) | Cloud Functions v2 |
| `/ownerObligations/{id}` | Consolidated Owner Sub-Ledger | Finance/Audit OR `ownerUid == auth.uid` (**DENIED `tenant`**) | **NONE** (`false`) | Cloud Functions v2 |
| `/paymentSubmissions/{id}` | Resident Proof Queue | Finance/Audit OR `submittedByUid == auth.uid` | `create` ONLY (`status == 'submitted'`, `<= 3` units validated in rules, `update/delete: false`); 4+ units via Function | Resident (`create`) -> Cloud Functions v2 (`approve`/`reject`) |
| `/payments/{id}`, `/paymentAllocations/{id}`, `/unitCredits/{id}` | Posted Payments & Credits | Finance/Audit OR `hasUnitAccess(unitId)` (`tenant` sees own `payerUid` receipts only) | **NONE** (`false`) | Cloud Functions v2 |
| `/expenses/{id}` | Expenses & Dual-Control | Finance/Audit/Manager/Owner (summary flag); **DENIED `tenant`** | **NONE** (`false`) — creation, approval, rejection & reversal all execute in Functions | Cloud Functions v2 |
| `/budgets/{id}`, `/fiscalPeriods/{id}` | Budgets & Period Close | Finance/Audit/Manager/Owner (summary flag); **DENIED `tenant`** | **NONE** (`false`) | Cloud Functions v2 |
| `/ledgerEntries/{id}` | Double-Entry Journal | Finance/Audit/Manager + Owner (if `canViewBuildingLedgerSummary == true`); **DENIED `tenant`** | **NONE** (`false`) | Cloud Functions v2 |
| `/counters/{id}`, `/idempotencyKeys/{id}` | Sequencing & Deduplication | **NONE** (`false`) — internal server state | **NONE** (`false`) | Cloud Functions v2 |
| `/invites/{id}`, `/inviteLookup/{hash}` | Onboarding Invites | `/invites`: Admins only; `/inviteLookup`: **NONE** in Sovereign Blaze (Function verifies server-side) | **NONE** (`false`) | Cloud Functions v2 |
| `/auditLogs/{id}` | Immutable Audit Trail | `association_president`, `auditor`, `treasurer`, `manager` | **NONE** (`false`) | Cloud Functions v2 |
| `/announcements/{id}`, `/maintenanceTickets/{id}` | Building Ops | Active members (tickets scoped to creator/unit/staff) | Validated create/update for non-financial ops | Authenticated Members / Functions |

---

## 2. Production Firestore Security Rules (`firestore.blaze.rules`)

*Note on Rule Call Ceilings `[VERIFIED BY OFFICIAL DOCUMENTATION]`*: Firestore Security Rules enforce a maximum of **10 `get()`/`exists()` calls per single-document request** (`https://firebase.google.com/docs/firestore/quotas#security_rules`, accessed `2026-12-05`). The rules below strictly stay `<= 8` calls on every path (including 3-unit `paymentSubmissions` creation).

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function isAuthed() {
      return request.auth != null;
    }

    function memberPath() {
      return /databases/$(database)/documents/members/$(request.auth.uid);
    }

    function memberDoc() {
      return get(memberPath());
    }

    // Immediate revocation gate: fails as soon as /members/{uid}.status != 'active'
    function isActiveMember() {
      return isAuthed()
        && exists(memberPath())
        && memberDoc().data.status == 'active';
    }

    function hasRole(roles) {
      return isActiveMember() && (memberDoc().data.role in roles);
    }

    function isFinanceOrAudit() {
      return hasRole(['association_president', 'treasurer', 'auditor']);
    }

    function canViewBuildingFinSummary() {
      return hasRole(['association_president', 'treasurer', 'auditor', 'manager'])
        || (hasRole(['owner']) && memberDoc().data.permissions.canViewBuildingLedgerSummary == true);
    }

    function unitAccessPath(unitId) {
      return /databases/$(database)/documents/unitAccess/$(unitId + '_' + request.auth.uid);
    }

    function hasActiveUnitAccess(unitId) {
      return isActiveMember()
        && exists(unitAccessPath(unitId))
        && get(unitAccessPath(unitId)).data.isActive == true;
    }

    function getUnitAccessType(unitId) {
      return get(unitAccessPath(unitId)).data.accessType;
    }

    // --- SYSTEM & INTERNAL SERVER-ONLY COLLECTIONS ---
    match /system/{docId} {
      allow read: if isActiveMember();
      allow write: if false;
    }

    match /counters/{docId} {
      allow read, write: if false;
    }

    match /idempotencyKeys/{docId} {
      allow read, write: if false;
    }

    match /inviteLookup/{codeHash} {
      allow read, write: if false; // Redeemed exclusively via Sovereign Cloud Function
    }

    match /invites/{inviteId} {
      allow read: if hasRole(['association_president', 'manager']);
      allow write: if false;
    }

    // --- MEMBERSHIPS & ACCESS INDEX ---
    match /members/{uid} {
      allow read: if isActiveMember() && (
        request.auth.uid == uid
        || hasRole(['association_president', 'manager', 'treasurer', 'auditor'])
      );
      allow write: if false; // Prevents client privilege escalation & role tampering
    }

    match /unitAccess/{accessId} {
      allow read: if isActiveMember() && (
        resource.data.memberUid == request.auth.uid
        || hasRole(['association_president', 'manager', 'treasurer', 'auditor'])
      );
      allow write: if false;
    }

    match /ownerships/{id} {
      allow read: if isActiveMember() && (
        resource.data.ownerUid == request.auth.uid
        || hasRole(['association_president', 'manager', 'treasurer', 'auditor'])
      );
      allow write: if false;
    }

    match /tenancies/{id} {
      allow read: if isActiveMember() && (
        resource.data.tenantUid == request.auth.uid
        || hasActiveUnitAccess(resource.data.unitId)
        || hasRole(['association_president', 'manager', 'treasurer', 'auditor'])
      );
      allow write: if false;
    }

    match /units/{unitId} {
      allow read: if isActiveMember();
      allow write: if false; // Enforced server-side for unique unitCode & audit log
    }

    // --- POSTED FINANCIAL COLLECTIONS (HARD CLIENT WRITE LOCK) ---
    match /financialAccounts/{accountId} {
      allow read: if canViewBuildingFinSummary();
      allow write: if false;
    }

    match /assessments/{assessmentId} {
      allow read: if canViewBuildingFinSummary();
      allow write: if false;
    }

    match /unitCharges/{chargeId} {
      allow read: if isFinanceOrAudit()
        || (hasActiveUnitAccess(resource.data.unitId) && (
          getUnitAccessType(resource.data.unitId) == 'owner'
          || (getUnitAccessType(resource.data.unitId) == 'tenant'
              && resource.data.liabilityClass == 'occupant_payable')
        ));
      allow write: if false;
    }

    match /ownerObligations/{obligationId} {
      allow read: if isFinanceOrAudit()
        || (hasRole(['owner']) && resource.data.ownerUid == request.auth.uid);
      allow write: if false;
    }

    match /payments/{paymentId} {
      allow read: if isFinanceOrAudit()
        || (hasActiveUnitAccess(resource.data.unitId) && (
          getUnitAccessType(resource.data.unitId) == 'owner'
          || (getUnitAccessType(resource.data.unitId) == 'tenant'
              && resource.data.payerUid == request.auth.uid)
        ));
      allow write: if false;
    }

    match /paymentAllocations/{allocId} {
      allow read: if isFinanceOrAudit()
        || (hasActiveUnitAccess(resource.data.unitId) && getUnitAccessType(resource.data.unitId) == 'owner');
      allow write: if false;
    }

    match /unitCredits/{unitId} {
      allow read: if isFinanceOrAudit()
        || (hasActiveUnitAccess(unitId) && getUnitAccessType(unitId) == 'owner');
      allow write: if false;
    }

    match /expenses/{expenseId} {
      allow read: if canViewBuildingFinSummary();
      allow write: if false;
    }

    match /budgets/{budgetId} {
      allow read: if canViewBuildingFinSummary();
      allow write: if false;
    }

    match /fiscalPeriods/{periodId} {
      allow read: if canViewBuildingFinSummary();
      allow write: if false;
    }

    match /ledgerEntries/{entryId} {
      allow read: if canViewBuildingFinSummary();
      allow write: if false;
    }

    match /auditLogs/{logId} {
      allow read: if hasRole(['association_president', 'auditor', 'treasurer', 'manager']);
      allow write: if false;
    }

    // --- RESIDENT PAYMENT SUBMISSIONS (UNCONFIRMED PROOF ONLY) ---
    function validAlloc(a) {
      return a is map
        && a.keys().hasAll(['unitId', 'claimedMinor'])
        && a.keys().hasOnly(['unitId', 'claimedMinor', 'preferredChargeIds'])
        && a.unitId is string
        && a.claimedMinor is int
        && a.claimedMinor > 0
        && a.claimedMinor <= 100000000000
        && hasActiveUnitAccess(a.unitId);
    }

    match /paymentSubmissions/{subId} {
      allow read: if isFinanceOrAudit() || (isActiveMember() && resource.data.submittedByUid == request.auth.uid);
      allow create: if isActiveMember()
        && memberDoc().data.permissions.canSubmitPaymentProof == true
        && request.resource.data.submittedByUid == request.auth.uid
        && request.resource.data.status == 'submitted'
        && request.resource.data.totalClaimedMinor is int
        && request.resource.data.totalClaimedMinor > 0
        && request.resource.data.unitAllocations is list
        && request.resource.data.unitAllocations.size() >= 1
        && request.resource.data.unitAllocations.size() <= 3
        && validAlloc(request.resource.data.unitAllocations[0])
        && (request.resource.data.unitAllocations.size() < 2 || (
          validAlloc(request.resource.data.unitAllocations[1])
          && request.resource.data.unitAllocations[1].unitId != request.resource.data.unitAllocations[0].unitId
        ))
        && (request.resource.data.unitAllocations.size() < 3 || (
          validAlloc(request.resource.data.unitAllocations[2])
          && request.resource.data.unitAllocations[2].unitId != request.resource.data.unitAllocations[0].unitId
          && request.resource.data.unitAllocations[2].unitId != request.resource.data.unitAllocations[1].unitId
        ))
        && (
          (request.resource.data.unitAllocations.size() == 1 && request.resource.data.unitAllocations[0].claimedMinor == request.resource.data.totalClaimedMinor)
          || (request.resource.data.unitAllocations.size() == 2 && request.resource.data.unitAllocations[0].claimedMinor + request.resource.data.unitAllocations[1].claimedMinor == request.resource.data.totalClaimedMinor)
          || (request.resource.data.unitAllocations.size() == 3 && request.resource.data.unitAllocations[0].claimedMinor + request.resource.data.unitAllocations[1].claimedMinor + request.resource.data.unitAllocations[2].claimedMinor == request.resource.data.totalClaimedMinor)
        );
      allow update, delete: if false;
    }

    // Default deny everything else
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

---

## 3. Cloud Storage Security Rules (`storage.rules`)

**Key Security Controls:**
1. **Strict MIME Allowlist:** Permits ONLY `image/jpeg`, `image/png`, `image/webp`, and `application/pdf`. Explicitly **blocks** `image/svg+xml`, `text/html`, `application/javascript`, executables, and zip bombs.
2. **Strict File Size Caps:** `5 MiB` max for payment proofs & maintenance photos; `10 MiB` max for expense vouchers; `15 MiB` max for building governance PDFs.
3. **Custom Metadata Validation:** Requires `uploadedByUid == request.auth.uid`, valid `entityId`, and `contentDisposition == 'attachment'` (or enforced download headers on retrieval) so browsers never execute uploaded artifacts inline in app origin.
4. **Immediate Revocation Enforcement (`[VERIFIED BY OFFICIAL DOCUMENTATION]`):** Uses cross-service `firestore.get(/databases/(default)/documents/members/$(request.auth.uid)).data.status == 'active'` (`https://firebase.google.com/docs/storage/security/rules-conditions#cross-service_security_rules`, accessed `2026-12-05`).
5. **Immutability:** Once a payment proof or expense voucher is uploaded, `allow update, delete: if false;` prevents silent evidence swapping!

```javascript
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {

    function memberDoc() {
      return firestore.get(/databases/(default)/documents/members/$(request.auth.uid));
    }

    function isActiveMember() {
      return request.auth != null && memberDoc().data.status == 'active';
    }

    function hasRole(roles) {
      return isActiveMember() && (memberDoc().data.role in roles);
    }

    function isAllowedProofMime() {
      return request.resource.contentType in ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    }

    function validUploadMetadata() {
      return request.resource.metadata != null
        && request.resource.metadata.uploadedByUid == request.auth.uid
        && request.resource.metadata.entityId is string
        && request.resource.metadata.entityId.size() >= 3
        && request.resource.metadata.entityId.size() <= 128;
    }

    // Payment proofs: submitter creates once (<= 5 MiB); immutable thereafter
    match /payment-proofs/{submissionId}/{fileName} {
      allow create: if isActiveMember()
        && memberDoc().data.permissions.canSubmitPaymentProof == true
        && request.resource.size > 0
        && request.resource.size <= 5 * 1024 * 1024
        && isAllowedProofMime()
        && validUploadMetadata()
        && request.resource.metadata.entityId == submissionId
        && fileName.matches('^[A-Za-z0-9._-]{1,120}$');
      allow read: if isActiveMember() && (
        hasRole(['association_president', 'treasurer', 'auditor'])
        || resource.metadata.uploadedByUid == request.auth.uid
      );
      allow update, delete: if false;
    }

    // Expense vouchers: finance/manager uploads (<= 10 MiB); immutable thereafter
    match /expense-vouchers/{expenseId}/{fileName} {
      allow create: if hasRole(['association_president', 'treasurer', 'manager'])
        && request.resource.size > 0
        && request.resource.size <= 10 * 1024 * 1024
        && isAllowedProofMime()
        && validUploadMetadata()
        && request.resource.metadata.entityId == expenseId;
      allow read: if hasRole(['association_president', 'treasurer', 'auditor', 'manager'])
        || (hasRole(['owner']) && memberDoc().data.permissions.canViewBuildingLedgerSummary == true);
      allow update, delete: if false;
    }

    // Building governance docs (<= 15 MiB PDFs only)
    match /building-docs/{docId}/{fileName} {
      allow create: if hasRole(['association_president', 'manager'])
        && request.resource.size > 0
        && request.resource.size <= 15 * 1024 * 1024
        && request.resource.contentType == 'application/pdf'
        && validUploadMetadata();
      allow read: if isActiveMember() && (
        !hasRole(['tenant']) || resource.metadata.tenantVisible == 'true'
      );
      allow update, delete: if false;
    }

    match /{allPaths=**} {
      allow read, write: if false;
    }
  }
}
```

---

## 4. App Check Enforcement on Real HTTPS Origins (Mandatory Decision #8)

- **Configuration (`[VERIFIED BY OFFICIAL DOCUMENTATION]`):** Enable Firebase App Check with **reCAPTCHA Enterprise** on both the Hub project and every Blaze Tenant project across **Firestore, Cloud Storage, and Cloud Functions v2** (`enforceAppCheck: true` on callable functions, `https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider`, accessed `2026-12-05`).
- **Token TTL Cost Optimization:** Set App Check Token TTL to **7 days (`604,800` seconds)** and keep **Replay Protection OFF** on standard reads (enable Replay Protection only on high-risk invite redemption if abuse occurs) to stay comfortably within the 10,000 free monthly reCAPTCHA Enterprise assessments per billing account.
- **Production Debug Token Prohibition:** Zero debug tokens may exist in any production project's Firebase App Check console.
- **Unresolved Verification Question (Decision #8):**
  - **Known:** App Check enforcement rejects unattested requests with `403` when toggled ON, and tokens refresh at ~50% TTL.
  - **Unknown `[REQUIRES LIVE VALIDATION]`:** Actual `assessment.create()` count per active user session on real HTTPS origins across Chrome & physical iOS Safari (ensuring aggressive browser privacy/ITP does not cause token cache eviction loops that burn through 10K assessments/month).
  - **Verification:** Live PoC `L4` (real HTTPS origin, 0 debug tokens, 500 attested ops + unattested `curl` block check + reCAPTCHA metrics check).
  - **Blocks implementation?** Blocks **production launch** (`L4` gate required before real buildings go live).

---

## 5. Explicit Allow / Deny Security Rule Verification Test Cases

All 18 cases below MUST be automated in Firebase Local Emulator Suite (Phase F) and spot-verified live in `L1`/`L2`/`L3`:

| Case ID | Actor / State | Target Operation | Expected Decision | Invariant Proven |
|---|---|---|---|---|
| `SEC-FS-01` | Unauthenticated (`auth == null`) | `get /units/u-1` | **DENY** | Zero public data access |
| `SEC-FS-02` | Active `owner` of Building A (using Building A ID token) | `get` on Building B Firestore | **DENY (401/Auth)** | Cross-tenant project & audience isolation |
| `SEC-FS-03` | Active `treasurer` | `create /ledgerEntries/e1` via Client SDK | **DENY** | Server-authoritative posted ledger lock |
| `SEC-FS-04` | Active `association_president` | `update /payments/p1` or `delete /auditLogs/a1` via Client SDK | **DENY** | Immutability & audit log protection |
| `SEC-FS-05` | Active `owner` (owns `u-a101` only) | `get /unitCharges/chg-a101` | **ALLOW** | Authorized unit statement read |
| `SEC-FS-06` | Active `owner` (owns `u-a101` only) | `get /unitCharges/chg-b102` | **DENY** | Cross-unit isolation within same building |
| `SEC-FS-07` | Active `tenant` (leases `u-a101`) | `get /unitCharges/chg-a101-operating` (`occupant_payable`) | **ALLOW** | Scoped tenant operating visibility |
| `SEC-FS-08` | Active `tenant` (leases `u-a101`) | `get /unitCharges/chg-a101-elevator` (`owner_only`) | **DENY** | Tenant blocked from owner capital levies |
| `SEC-FS-09` | Active `tenant` | `get /ownerObligations/o1`, `/financialAccounts/reserve`, `/ledgerEntries/e1` | **DENY** | Tenant blocked from owner/reserve/ledger data |
| `SEC-FS-10` | Active `owner` | `update /members/{self}` (`role: 'treasurer'`) | **DENY** | Privilege escalation blocked |
| `SEC-FS-11` | **Revoked** `treasurer` (`status == 'revoked'`, non-expired 1h ID token) | `get /ledgerEntries/e1` | **DENY** | Immediate revocation without waiting 1 hour |
| `SEC-FS-12` | Active `owner` (owns `u-a101`, `u-a201`) | `create /paymentSubmissions/s1` (`status:'submitted'`, 2 units sum == total) | **ALLOW** | Valid multi-unit submission allowed |
| `SEC-FS-13` | Active `owner` | `create /paymentSubmissions/s2` (`status:'approved'` OR sum != total OR duplicate unitId) | **DENY** | Submission tampering blocked |
| `SEC-FS-14` | Active `owner` | `update /paymentSubmissions/s1` (`status:'approved'`) | **DENY** | Self-approval blocked |
| `SEC-ST-01` | Active `owner` | Storage `create /payment-proofs/s1/slip.jpg` (`2 MiB`, `image/jpeg`, valid metadata) | **ALLOW** | Valid receipt image upload |
| `SEC-ST-02` | Active `owner` | Storage `create /payment-proofs/s1/xss.svg` (`image/svg+xml`) or `evil.html` | **DENY** | Stored XSS / MIME allowlist enforced |
| `SEC-ST-03` | Active `owner` | Storage `create /payment-proofs/s1/huge.pdf` (`8 MiB > 5 MiB`) | **DENY** | File size quota protection |
| `SEC-ST-04` | **Revoked** `owner` (non-expired 1h ID token) | Storage `get /payment-proofs/s1/slip.jpg` | **DENY** | Cross-service immediate Storage revocation |
