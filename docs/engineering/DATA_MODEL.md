# MK Building Manager — Data Model & Firestore Schema Specification

**Document Status:** Phase 0 Data Architecture  
**Databases:**  
1. **Platform Control Firestore** (Central Platform Project — routing, auth registry, invites, subscriptions ONLY)  
2. **Tenant Building Firestore** (One Independent Project per Building — all operational, resident, and financial data)  

---

## 1. Schema Conventions & Engineering Standards

- **Schema Versioning:** Every root configuration document and critical entity carries `schemaVersion: number` (starting at `1`).
- **Monetary Fields:** Always integer minor units suffixed with `Minor` (e.g., `amountMinor: 150000`, `balanceMinor: -50000`) paired with ISO 4217 `currencyCode: 'EGP' | 'SAR' | ...`.
- **Timestamps:** Firestore `Timestamp` generated via `serverTimestamp()` for authoritative audit fields (`createdAt`, `postedAt`, `updatedAt`); ISO date strings (`'2026-07-01'`) for accounting period/effective business dates (`dueDate`, `validFrom`, `validTo`).
- **Soft/Audit Preservation:** Financial and governance entities NEVER physically delete; they transition status or append compensating records.
- **No Unbounded Arrays in Documents:** Never embed unlimited payment history or member lists inside a single document (1 MiB Firestore limit + rule/contention bottlenecks). Use subcollections or root collections indexed by `unitId`, `ownerUid`, and `buildingPeriod`.

---

## 2. Platform Control Plane Schema (Central Project)

*Strictly prohibited from storing unit ledgers, resident names/phones (beyond user's own auth profile), payment receipts, or building expenses.*

### 2.1 `users/{globalUid}`
```ts
interface PlatformUserDoc {
  schemaVersion: 1;
  globalUid: string;
  email?: string;
  phoneNumber?: string;
  displayName: string;
  preferredLocale: 'ar' | 'en';
  numeralSystem: 'latn' | 'arab'; // '0-9' vs '٠-٩'
  accountStatus: 'active' | 'suspended';
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

### 2.2 `users/{globalUid}/buildingLinks/{buildingId}`
```ts
interface UserBuildingLinkDoc {
  buildingId: string;
  buildingDisplayName: string;
  tenantProjectId: string;
  roleHint: 'super_owner' | 'manager' | 'treasurer' | 'auditor' | 'owner' | 'tenant' | 'staff';
  linkStatus: 'active' | 'left' | 'revoked_hint';
  joinedAt: Timestamp;
  lastAccessedAt: Timestamp;
}
```

### 2.3 `buildings/{buildingId}`
```ts
interface PlatformBuildingRegistryDoc {
  schemaVersion: 1;
  buildingId: string; // e.g., ULID "bldg_01J..."
  displayName: string;
  countryCode: string;
  tenantProjectId: string;
  firebaseWebConfig: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    storageBucket?: string;
    messagingSenderId: string;
    appId: string;
  };
  authBrokerMode: 'iam_delegated_signblob' | 'tenant_cloud_function';
  signerServiceAccountEmail?: string;
  tenantAuthExchangeUrl?: string;
  ownershipVerification: {
    status: 'verified' | 'pending' | 'revoked';
    verifiedOwnerGlobalUid: string;
    verifiedAt: Timestamp;
  };
  rulesVersion: string;
  planTier: 'free' | 'pro' | 'portfolio';
  operationalStatus: 'active' | 'suspended';
  createdAt: Timestamp;
}
```

### 2.4 `registrationInvites/{inviteId}` & `subscriptions/{buildingId}`
- `registrationInvites`: `codeHash`, `maxUses`, `usedCount`, `expiresAt`, `issuedByUid`, `status`.
- `subscriptions`: `buildingId`, `tier`, `billingStatus`, `currentPeriodEnd`, `gatewayCustomerId`, `entitlementLimits`.

---

## 3. Tenant Building Data Plane Schema (Per-Building Firebase Project)

### 3.1 System & Configuration
- **`/system/metadata`**
  - `schemaVersion`, `rulesVersion`, `buildingId`, `buildingNameAr`, `buildingNameEn`, `address`, `currencyCode`, `currencyDecimals`, `fiscalYearStartMonth`, `coOwnerLiabilityMode: 'proportional_share' | 'joint_and_several'`, `arrearsTransferMode: 'seller_retains_arrears' | 'unit_carries_arrears'`, `multiUnitAllocationPolicy: 'explicit_selection' | 'oldest_due_global' | 'proportional_across_units'`, `autoApplyAdvanceCredit: boolean`, `requireDualExpenseApprovalAboveMinor: number | null`, `financialExecutionMode: 'tenant_cloud_functions_blaze' | 'spark_non_financial_setup'`, `createdAt`.
- **`/counters/{counterId}`** (e.g., `receipts_2026`, `vouchers_2026`)
  - `prefix`: `'RCP-2026-'`, `nextSeq`: `number`, `updatedAt`.

### 3.2 Physical Structure & Units
- **`/unitTypes/{typeId}`** (Seeded defaults + building custom types)
  - `code`: `'apartment' | 'shop' | 'garage' | 'storage' | 'office' | string`
  - `nameAr`, `nameEn`, `defaultMultiplier`: `number` (e.g. `100` = `1.00x` stored in basis points `10000`!), `isSystemDefault`: `boolean`.
- **`/blocks/{blockId}`** (Optional towers/wings)
  - `nameAr`, `nameEn`, `sortOrder`.
- **`/units/{unitId}`**
  ```ts
  interface UnitDoc {
    schemaVersion: 1;
    unitId: string;
    unitCode: string;           // e.g., "A-302", "SH-01"
    blockId?: string;
    floorNumber: number;        // 0 = Ground, -1 = Basement/Garage
    unitTypeId: string;
    areaMilliSqm: number;       // e.g., 145500 = 145.500 m2 (integer)
    allocationWeightBps: number;// custom weight in basis points
    occupancyStatus: 'occupied_by_owner' | 'leased' | 'vacant' | 'under_renovation';
    isActive: boolean;
    // Cached projection fields (authoritative source is ledger; updated transactionally):
    currentBalanceMinor: number; // negative = owes money, positive = net credit, or separate receivable/credit fields:
    unpaidChargesMinor: number;
    advanceCreditMinor: number;
    createdAt: Timestamp;
    updatedAt: Timestamp;
  }
  ```

### 3.3 Members, Ownership Intervals & Tenancy Scopes
- **`/members/{globalUid}`**
  ```ts
  interface BuildingMemberDoc {
    schemaVersion: 1;
    globalUid: string;
    fullName: string;
    phone?: string;
    email?: string;
    role: 'super_owner' | 'manager' | 'treasurer' | 'auditor' | 'owner' | 'tenant' | 'staff';
    status: 'active' | 'pending_approval' | 'suspended' | 'revoked';
    permissions: {
      canViewBuildingLedgerSummary: boolean;
      canViewReserveFund: boolean;
      canSubmitPaymentProof: boolean;
      canApprovePayments: boolean;
      canManageUnitsAndMembers: boolean;
      canManageExpenses: boolean;
      canManageMaintenance: boolean;
    };
    joinedAt: Timestamp;
    updatedAt: Timestamp;
  }
  ```
- **`/ownerships/{ownershipId}`** (Supports multi-unit owners, co-owners, and historical transfers)
  ```ts
  interface OwnershipIntervalDoc {
    unitId: string;
    ownerUid: string;          // globalUid of owner (or placeholder pre-invite profile ID until claimed)
    shareBps: number;          // 1..10000 (e.g. 5000 = 50.00%)
    validFrom: string;         // "2024-01-01"
    validTo: string | null;    // null = current active owner
    status: 'active' | 'historical';
    isPrimaryContact: boolean;
    createdAt: Timestamp;
  }
  ```
- **`/tenancies/{tenancyId}`** (Independent tenant occupancy)
  ```ts
  interface TenancyDoc {
    unitId: string;
    tenantUid: string;
    validFrom: string;
    validTo: string | null;
    status: 'active' | 'ended';
    tenantPermissions: {
      visibleLiabilityClasses: ('occupant_payable')[];
      canSubmitPaymentProof: boolean;
      canCreateMaintenance: boolean;
      canViewOwnReceipts: boolean;
    };
    createdAt: Timestamp;
  }
  ```
- **`/unitAccess/{unitId}_{globalUid}`** (Constant-time $O(1)$ Firestore Security Rules lookup index)
  - Maintained transactionally whenever `/ownerships` or `/tenancies` change.
  - Contains `unitId`, `memberUid`, `accessType: 'owner' | 'tenant'`, `shareBps`, `isActive`, `visibleLiabilityClasses`.

### 3.4 Financial Accounts & Ledger
- **`/financialAccounts/{accountId}`** (Cash drawers, bank accounts, funds)
  - `code` (`1010`, `1020`, `3010`, `3020`), `nameAr`, `nameEn`, `category` (`'cash' | 'bank' | 'fund'`), `bankDetails` (masked IBAN/account reference), `balanceMinor`, `isActive`.
- **`/assessments/{assessmentId}`** (Header for recurring or exceptional assessment batch)
  - `titleAr`, `titleEn`, `kind: 'recurring' | 'exceptional'`, `liabilityClass: 'owner_only' | 'occupant_payable'`, `allocationPolicy`, `targetFundAccountId`, `totalTargetMinor`, `billingPeriod` (`'2026-07'`), `dueDate`, `status: 'draft' | 'posted' | 'partially_reversed'`, `idempotencyKey`, `postedAt`, `postedByUid`.
- **`/unitCharges/{chargeId}`** (Generated charges per unit)
  - `assessmentId`, `unitId`, `unitCodeSnapshot`, `billingPeriod`, `dueDate`, `liabilityClass`, `amountMinor`, `paidMinor`, `adjustedMinor`, `remainingMinor`, `status: 'unpaid' | 'partially_paid' | 'paid' | 'waived' | 'reversed'`, `createdAt`.
- **`/ownerObligations/{obligationId}`** (Supports Consolidated Owner Statements & Co-Owner Splits)
  - `chargeId`, `assessmentId`, `unitId`, `ownerUid` (or `payerType: 'owner' | 'tenant'`, `payerUid`), `shareBps`, `liabilityMode: 'proportional_share' | 'joint_and_several'`, `amountMinor`, `paidMinor`, `remainingMinor`, `status`.
- **`/paymentSubmissions/{submissionId}`** (Unconfirmed Resident Proof — NO ledger impact!)
  - `submittedByUid`, `unitAllocations: Array<{ unitId: string; claimedMinor: number; preferredChargeIds?: string[] }>` (supports both single-unit and multi-unit owner lump-sum transfers), `totalClaimedMinor`, `targetAccountId` (bank/cash), `paymentMethod: 'bank_transfer' | 'instapay' | 'cash_handover' | 'cheque'`, `transferReference`, `transferDate`, `proofMode: 'storage_object' | 'reference_only'`, `proofStoragePath?: string`, `notes`, `status: 'submitted' | 'under_review' | 'approved' | 'rejected'`, `reviewedByUid?`, `reviewedAt?`, `rejectionReason?`, `resultingPaymentIds?: string[]`, `createdAt`.
- **`/payments/{paymentId}`** (Immutable Approved / Manual Payment Transaction — one per unit or linked via `paymentBatchId` for multi-unit transfers)
  - `paymentBatchId?`, `receiptNumber` (`'RCP-2026-000142'`), `unitId`, `payerUid`, `payerRole`, `source: 'manual_cash' | 'manual_bank' | 'approved_submission' | 'gateway'`, `submissionId?`, `destinationAccountId`, `amountMinor`, `allocatedMinor`, `advanceCreditMinor`, `paymentDate`, `postedAt`, `postedByUid`, `idempotencyKey`, `reversalStatus: 'none' | 'reversed'`, `reversedByTransactionId?`.
- **`/paymentAllocations/{allocationId}`** (Links payments or advance credits to specific `unitCharges` / `ownerObligations`)
  - `paymentId`, `creditApplicationId?`, `unitId`, `chargeId`, `ownerObligationId?`, `amountMinor`, `createdAt`.
- **`/unitCredits/{unitId}`** & **`/ownerCredits/{ownerUid}`** (Advance credit balances)
  - Tracks `availableCreditMinor` and links to `creditLedgerEntries`.
- **`/ledgerEntries/{entryId}`** (Immutable Append-Only Double-Entry Journal)
  - `transactionId`, `transactionType: 'assessment' | 'payment' | 'credit_apply' | 'expense' | 'reversal' | 'adjustment'`, `postingDate`, `postedAt`, `actorUid`, `descriptionAr`, `descriptionEn`, `lines: Array<{ accountId: string; unitId?: string; ownerUid?: string; debitMinor: number; creditMinor: number }>`, `reversesEntryId?: string`, `idempotencyKey`.
- **`/expenses/{expenseId}`**
  - `voucherNumber`, `titleAr`, `vendorName`, `category`, `amountMinor`, `fundAccountId`, `paymentAccountId`, `incurredDate`, `voucherStoragePath?`, `maintenanceTicketId?`, `status: 'pending_approval' | 'posted' | 'reversed'`, `createdByUid`, `approvedByUid?`, `postedAt?`.

### 3.5 Governance, Operations & Audit
- **`/invites/{inviteId}`** & **`/inviteLookup/{codeHash}`**
- **`/announcements/{announcementId}`**
- **`/maintenanceTickets/{ticketId}`**
- **`/documents/{docId}`** (Metadata pointing to Tenant Cloud Storage `/buildings/{buildingId}/docs/...`)
- **`/auditLogs/{logId}`** (Immutable: `allow update, delete: if false;`)

---

## 4. Required Composite Firestore Indexes (Baseline)

1. `unitCharges`: `(unitId ASC, status ASC, dueDate ASC)` — Unit Statement & FIFO payment allocation.
2. `unitCharges`: `(billingPeriod DESC, status ASC)` — Building monthly arrears dashboard.
3. `ownerObligations`: `(ownerUid ASC, status ASC, dueDate ASC)` — Consolidated Owner Statement.
4. `paymentSubmissions`: `(status ASC, createdAt DESC)` — Treasurer pending-approval queue.
5. `paymentSubmissions`: `(submittedByUid ASC, createdAt DESC)` — Resident submission history.
6. `ledgerEntries`: `(postedAt DESC)` & `(transactionType ASC, postedAt DESC)` — Audit journal & financial reports.
7. `auditLogs`: `(createdAt DESC)` & `(entityType ASC, entityId ASC, createdAt DESC)`.

---

## 5. Tenant Cloud Storage Path Layout

```
gs://<tenant-project-bucket>/
  ├── payment-proofs/{submissionId}/{filename}   # Uploaded by submitter; immutable; readable by submitter & treasurers/auditors
  ├── expense-vouchers/{expenseId}/{filename}    # Uploaded by treasurer/manager; readable by active building members (or owners/auditors per policy)
  ├── maintenance/{ticketId}/{filename}          # Uploaded by ticket creator/staff
  └── building-docs/{docId}/{filename}           # Bylaws, contracts, minutes (scoped by visibility metadata)
```

*Verified Storage Constraint (`Phase 0.1`):* Cloud Storage for Firebase requires the **Blaze** plan (`VERIFIED BY OFFICIAL DOCUMENTATION`), and Always Free 5 GB excludes `europe-west3` and `me-central1`. Spark projects use `proofMode: 'reference_only'` (structured transfer reference metadata without binary upload) and never store binary images inside Firestore.
