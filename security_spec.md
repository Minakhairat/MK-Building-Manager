# Central Hub Firestore Security Specification (MK Building Manager)

## 1. Core Architectural & Security Invariants

1. **Zero Customer Financial Data in Central Hub**: The Central Hub stores ONLY Global Identity profiles (`/users/{uid}`), personal building routing links (`/users/{uid}/buildingLinks/{buildingId}`), and non-enumerable building routing metadata (`/buildings/{buildingId}`). Every building's financial ledger lives exclusively inside that building owner's independent Sovereign Firebase project.
2. **Strict Self-Only PII Isolation**: A user can only `get` or write their own `/users/{uid}` document, never list `/users`, and never read another user's email or building links.
3. **Verified Identity Mandatory**: Every authenticated read/write requires `request.auth != null && request.auth.token.email_verified == true`.
4. **Zero Platform Building Enumeration**: `/buildings` strictly enforces `allow list: if false`. Single-document `get` requires an active `buildingLinks/{buildingId}` entry under the caller's own `/users/{uid}`.
5. **Server-Authoritative Pairing & Locks**: `/pairingSessions`, `/pairedTenantProjects`, `/hubAuditLogs`, and `/buildings` writes are strictly server-only (`allow write: if false`).
6. **Immutable Fields & Strict Server Timestamps**: `uid` and `createdAt` cannot be modified after creation; `createdAt` (on create) and `updatedAt` (on create/update) must equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return `PERMISSION_DENIED`)

1. **Unverified Email Spoof**: Signed-in user with `email_verified: false` attempts `get` or `create` on `/users/{uid}`.
2. **Cross-User PII Read**: User A attempts `get` on `/users/{uidB}` or `/users/{uidB}/buildingLinks/{b1}`.
3. **User Enumeration Attack**: Any user attempts `list` on `/users`.
4. **Building Enumeration Attack**: Any user attempts `list` on `/buildings`.
5. **Unlinked Building Routing Read**: User A attempts `get` on `/buildings/{bOther}` without holding `/users/{uidA}/buildingLinks/{bOther}`.
6. **Shadow Field Injection (Privilege Escalation)**: User A creates/updates `/users/{uidA}` with ghost key `isAdmin: true` or `role: "superadmin"`.
7. **UID Spoofing on Create**: User A creates `/users/{uidA}` with `uid: "other-uid"`.
8. **Immutable Field Tampering**: User A updates `/users/{uidA}` attempting to change `createdAt` or `uid`.
9. **Client Timestamp Forgery**: User A creates `/users/{uidA}` with forged `createdAt: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()`.
10. **Denial-of-Wallet Oversized String**: User A writes `fullName` of 5,000 characters or invalid `preferredLocale: "xx"`.
11. **ID Poisoning Attack**: User A attempts to access `/users/../../evil$id` failing `^[a-zA-Z0-9_-]+$`.
12. **Server Collection Tampering**: User A attempts to write directly to `/buildings/{b1}`, `/pairingSessions/{s1}`, `/pairedTenantProjects/{p1}`, `/hubAuditLogs/{l1}`, or `/users/{uidA}/buildingLinks/{b1}`.
