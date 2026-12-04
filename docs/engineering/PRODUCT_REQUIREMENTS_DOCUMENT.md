# MK Building Manager — Product Requirements Document (PRD)

**Document Status:** Phase 0.1 Reconciled Specification  
**Target Delivery:** Progressive Web Application (PWA-only, Mobile-First & Desktop-Responsive)  
**Primary Locale:** Arabic (`ar`, `dir="rtl"`) | **Secondary Locale:** English (`en`, `dir="ltr"`)  
**Business Model:** Freemium  

---

## 1. Executive Summary & Product Vision

**MK Building Manager** is a multi-tenant Property Owners Association (HOA / اتحاد ملاك) and building management platform designed for residential, commercial, and mixed-use buildings. Unlike traditional SaaS platforms that centralize all tenant records and financial ledgers in a vendor-owned database, MK Building Manager enforces **strict tenant data sovereignty**: each building owns and controls its own independent Firebase project under its own Google account.

The platform provides a unified, zero-friction PWA experience where a single user (an owner, tenant, building manager, treasurer, or board member) logs in once with one global identity and seamlessly operates across one or multiple buildings—each backed by its own isolated ledger, security boundary, membership rules, and configuration.

---

## 2. Confirmed Product Decisions & Non-Negotiable Constraints

| # | Decision | Architectural & Product Implication |
|---|---|---|
| 1 | **Independent Firebase project per building** | Each building provisions and owns a dedicated Firebase project under the building owner's/association's Google account. |
| 2 | **Owner-controlled data** | Building owners retain administrative ownership of their Firebase project, Firestore database, and Cloud Storage bucket. |
| 3 | **Zero central storage of sensitive building data** | The central platform MUST NOT store building financial transactions, unit ledgers, resident personal documents, or payment receipts. |
| 4 | **Single global user identity** | Users sign in once to MK Building Manager and can switch between any buildings where they hold an active membership. |
| 5 | **Per-building isolation** | Memberships, RBAC permissions, chart of accounts, assessments, currencies, and policies are scoped strictly per building. |
| 6 | **Invitation-gated building onboarding** | Creating/registering a new building on the platform requires a valid platform-issued building registration invitation. |
| 7 | **Code / QR member onboarding** | Residents, owners, and staff join a building via time-bounded, role-scoped invitation codes or scannable QR codes. |
| 8 | **Polymorphic unit taxonomy** | Units must support apartments, shops, garages, storage units, offices, and building-defined custom unit types. |
| 9 | **Many-to-many ownership** | One owner may own multiple units; one unit may have multiple co-owners with defined shares and ownership time intervals. |
| 10 | **Dual-perspective financial statements** | Owners must be able to view both per-unit statements and consolidated owner-level statements across all owned units/shares. |
| 11 | **Independent tenant accounts** | Leaseholders/tenants have their own accounts with configurable building permissions (e.g., pay utilities, submit maintenance, view own payments, blocked from owner reserve fund data). |
| 12 | **Flexible assessment & expense allocation** | Support equal split, area-based ($m^2$), unit-type weighted, ownership-share, floor/amenity-tiered, metered, and custom allocation policies. |
| 13 | **Multi-channel payment lifecycle** | Support manual cash/bank recording, resident payment-proof submission with formal approval workflow, and future electronic payment gateway integration. |
| 14 | **Freemium monetization** | Core building management is accessible on a Free tier; advanced scale, automation, and governance features unlock via Paid tiers without holding tenant data hostage. |
| 15 | **PWA-only delivery (initial stage)** | Distributed exclusively as an installable, offline-capable Progressive Web App (no native iOS/Android binaries in initial phases). |
| 16 | **Arabic RTL primary, English secondary** | Full RTL-first layout, Arabic financial terminology, BiDi safety for codes/numbers, and full i18n readiness for English. |

---

## 3. Target Personas & Roles

### 3.1 Platform-Level Personas
- **Platform Operator / Super Admin:** Issues building registration invitations, manages platform-wide subscription plans, monitors platform-hub health and abuse signals. Has **zero read/write access** to tenant building ledgers or resident records.
- **Global End User:** Any authenticated person holding a global MK account, linked to zero, one, or multiple buildings.

### 3.2 Building-Level Personas (Configurable RBAC per Building)
- **Building Super Owner (Firebase Project Owner / Primary Association Admin):** Controls the Firebase connection, manages high-risk administrative settings, delegates building roles, approves exports/backups.
- **Association President / Manager (مدير الاتحاد / رئيس الجمعية):** Configures building structure, units, assessments, announcements, and membership invitations.
- **Treasurer / Accountant (أمين الصندوق / المحاسب):** Reviews payment proofs, records manual cash/bank receipts, posts expenses, creates reversing entries, reconciles cash/bank accounts.
- **Auditor / Read-Only Board Member (مراقب مالي):** Read-only access to all financial ledgers, audit logs, and expense vouchers; cannot mutate balances.
- **Unit Owner (مالك وحدة):** Views unit statements, consolidated owner statement, building announcements, submits payment proofs, approves/manages linked tenant access (if building policy permits).
- **Co-Owner (شريك في الملكية):** Shares ownership of a unit (e.g., 50%/50% spouses or heirs); views unit statement and personal proportional obligations/statements.
- **Tenant / Occupant (مستأجر / شاغل):** Independent account linked to an active occupancy lease on one or more units; permissions configurable per building/unit (e.g., view recurring monthly service charges assigned to tenant, submit payment proof, open maintenance tickets; restricted from owner-only capital assessments and owner private balances).
- **Building Staff / Concierge / Maintenance (حارس / فني صيانة):** Scoped access to maintenance work orders, delivery/visitor logs, or utility meter readings.

---

## 4. Core Functional Requirements

### 4.1 Global Account & Multi-Building Workspace
- **FR-01:** Users register/sign in once via global authentication (Email/Password, Google Sign-In; Phone SMS OTP only where Platform Blaze SMS budget/policy allows, or Passkey/WebAuthn in future phases).
- **FR-02:** Authenticated users view a **Building Switcher** listing all buildings where they hold an active membership, showing role badge and unread alert/balance summary fetched directly from each authorized tenant project.
- **FR-03:** Users can redeem a **Building Member Invitation** (alphanumeric code, deep link, or camera-scanned QR code) to join a building.
- **FR-04:** Users can redeem a **New Building Registration Invitation** to onboard a new building and bind an independently owned Firebase project.

### 4.2 Building Onboarding & Structure Management
- **FR-05:** Guided **Firebase Ownership Onboarding Wizard** verifies project ownership, initializes schema metadata, deploys baseline security rules, and connects the building to the platform directory without exposing service account private keys in the browser.
- **FR-06:** Buildings support hierarchical physical modeling: Building / Complex -> Blocks/Towers (optional) -> Floors -> Units.
- **FR-07:** Unit catalog supports built-in types (`apartment`, `shop`, `garage`, `storage`, `office`) and custom building-defined types (`custom`), each with configurable `areaSqm`, `allocationWeight`, `floorNumber`, `utilityMeters`, and `status` (`occupied`, `vacant`, `under_renovation`).
- **FR-08:** Custom building rules allow configuring currency, fiscal year start, assessment due-day grace periods, late-fee policy (optional/off by default), co-owner liability mode (`proportional_share` vs `joint_and_several`), ownership-transfer arrears policy (`seller_retains_arrears` vs `unit_carries_arrears`), and tenant visibility permissions (marked explicitly as building-configured policies rather than hardcoded legal mandates).

### 4.3 Ownership, Occupancy & Membership Lifecycle
- **FR-09:** Support assigning one or multiple owners to a unit with explicit ownership percentage (`basisPoints`, summing to 10,000 = 100%) and effective date ranges (`validFrom`, `validTo`).
- **FR-10:** Ownership transfer workflow closes previous ownership intervals cleanly while preserving historical liability and historical statements per the building's configured transfer policy.
- **FR-11:** Support assigning one or more tenants to a unit via an Occupancy Agreement (`validFrom`, `validTo`), defining which fee categories (e.g., monthly operational/cleaning/water vs capital reserve assessments) are visible or payable by the tenant.
- **FR-12:** Invitation lifecycle supports single-use or bounded multi-use codes, expiration timestamps, pre-assigned unit + role (`owner`, `co_owner`, `tenant`, `staff`), and instant revocation by building admins.

### 4.4 Financial Management & Accounting
- **FR-13:** Maintain an append-only, auditable **Financial Ledger** per building with separate funds/accounts (Cash Vault, Bank Accounts, Operating Fund, Reserve/Maintenance Fund, Advance Credits). Authoritative financial posting requires **Blaze Tenant Cloud Functions v2**; Spark-only projects operate strictly in **Non-Production Financial Mode** (onboarding, unit/member setup, announcements, maintenance, and ephemeral calculation previews only—posted financial transactions, payment approvals, final receipts, and ledger mutations are unavailable).
- **FR-14:** Support **Recurring Assessments** (monthly/quarterly/annual HOA fees) and **Exceptional Assessments** (elevator replacement, facade painting, emergency repairs) using configurable allocation policies.
- **FR-15:** Support **Building Expenses** with vendor details, category, supporting invoice/receipt upload (Blaze Storage) or reference metadata (Spark), fund source, and optional approval workflow before disbursement.
- **FR-16:** Support **Payment Submission & Approval Workflow**:
  - Residents submit transfer details (amount, date, destination account, reference number, single or multi-unit split allocation) plus receipt image/PDF (`storage_object` on Blaze projects; `reference_only` metadata on Spark projects).
  - Submission enters `submitted` / `under_review` state and **NEVER** affects account balances until explicitly approved by an authorized Treasurer/Admin.
  - Approval atomically posts `PaymentTransaction`(s), generates immutable receipt number(s), updates Cash/Bank balance, and allocates payment against open charges across one or multiple units or records excess as `AdvanceCredit`.
  - Rejection requires a reason code/note visible to the submitter.
- **FR-17:** Support **Manual Payment Recording** (cash collected on-site or bank transfer reconciled directly by Treasurer) with immediate receipt generation and audit logging.
- **FR-18:** Support **Partial Payments** and **Advance Payments / Credit Balances** with automatic or manual credit application to future assessments.
- **FR-19:** Support **Reversals & Adjustments** via compensating entries only—approved transactions and posted ledger entries can never be edited or deleted.
- **FR-20:** Generate **Unit Statements** (chronological charges, payments, credits, running balance for a specific unit) and **Consolidated Owner Statements** (aggregated across all units and ownership shares held by an owner within a building, plus optional cross-building client-side summary view).
- **FR-21:** Architect a clean `PaymentGatewayAdapter` boundary for future electronic payments (Fawry, Paymob, Moyasar, Stripe, Mada, InstaPay reference matching) using webhook verification + idempotent settlement.

### 4.5 Operations, Governance & Communications
- **FR-22:** **Announcements & Notices** scoped to all members, owners only, tenants only, or specific blocks/floors, with read-acknowledgment tracking.
- **FR-23:** **Maintenance & Service Requests** submitted by owners/tenants/staff with photo attachments, priority, status tracking (`open`, `in_progress`, `resolved`, `closed`), and optional linkage to a building expense.
- **FR-24:** **Document Vault** stored strictly inside the building's own Firebase Storage (bylaws, meeting minutes, maintenance contracts, insurance policies) with role-based visibility.
- **FR-25:** **Polls & General Assembly Voting** (optional/Pro) weighted either per-unit or by ownership share ($m^2$ / basis points).

### 4.6 PWA, Offline, Localization & Portability
- **FR-26:** Installable PWA (Web App Manifest, Service Worker, offline shell, clear offline/pending-sync indicators, iOS/Android Add-to-Home-Screen guidance).
- **FR-27:** Full Arabic RTL (`dir="rtl"`) UI with logical CSS properties, proper Arabic accounting terminology, BiDi isolation for unit codes/IBANs/amounts, and configurable numeral format; full English LTR (`dir="ltr"`) support.
- **FR-28:** **Data Portability & Backup**: Building owners can export complete machine-readable building bundles (JSON + attachments manifest) and human-readable reports (PDF statements, CSV/XLSX ledgers) directly from their Firebase project.

---

## 5. Freemium Packaging & Non-Hostage Principle

### 5.1 Core Principle
Monetization MUST NOT lock building owners out of their own Firebase data. A downgraded or unpaid building keeps full read access and export capability in its own Firebase project; paid tiers unlock scale, advanced workflows, and platform-assisted automations.

### 5.2 Proposed Tier Matrix & Underlying Firebase Plan Boundaries

| Capability | Free Tier (MK Platform) | Pro Building Tier | Portfolio / Management Co. Tier |
|---|---|---|---|
| **Max Active Units** | Up to 12 units | Unlimited units | Unlimited across portfolio |
| **Admin / Treasurer Seats** | 1 Admin + 1 Treasurer | Unlimited RBAC roles | Cross-building staff roles |
| **Core Ledger, Unit & Owner Statements** | Included | Included | Included |
| **Preventive Server-Side Financial Enforcement** | Requires owner Blaze (Cloud Functions); unavailable on Spark (setup/preview only) | **Required** (Tenant Cloud Functions on Blaze) | **Required** (Tenant Cloud Functions on Blaze) |
| **Receipt / Document File Uploads** | Requires owner Blaze Storage; Spark uses `reference_only` | Owner Blaze Storage | Owner Blaze Storage |
| **Payment Proof Submission & Approval** | Included | Included | Included |
| **Expense Allocation Policies** | Equal & Custom | All policies ($m^2$, weighted, tiered, metered) | All + custom templates |
| **Automated Scheduled Assessments** | Manual trigger | Automated schedule + reminders | Batch across buildings |
| **Export & Backup** | CSV, JSON & optional encrypted archive | Branded Arabic/English PDF statements + encrypted ZIP + Blaze GCS export | Scheduled cloud export |
| **Polls & Voting / Audit Pack** | Basic announcements | Weighted voting + full audit export | Multi-building governance |
| **Electronic Payment Gateway Integration** | Not included | Supported (via building's merchant account) | Supported |

---

## 6. Explicit Non-Goals for Initial Release (Phase 0–2)

1. Native iOS / Android app store binaries (PWA-only initially).
2. Central vendor-managed database holding tenant resident PII or transactions.
3. Full double-entry corporate ERP (payroll, VAT tax filing, inventory warehouse) beyond HOA/building accounting.
4. Real-time hardware IoT smart-lock / elevator telemetry integration.
5. Automated legal debt-collection or court filing workflows.
