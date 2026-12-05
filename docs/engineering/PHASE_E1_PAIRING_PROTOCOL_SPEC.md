# PHASE E.1 — Hardened Cloud Shell Auto-Pairing Protocol Specification
## MK Building Manager (`MK-teck`)
**Document Status:** `DESIGN ONLY` (Replaces prior insufficient pairing draft which failed independent audit)  
**Audit Finding Addressed:** `E1-DEF-006` (Prior proposal accepted `pairingToken` alone without cryptographic tenant project ownership proof)

---

## 1. Why the Prior Pairing Design FAILED Security Audit

In the previous architecture proposal, `mk-tenant-bootstrap.sh` received a `pairingToken` and sent `publicWebConfig` back to Hub's `completeTenantPairing`. An independent adversarial review identified **6 severe flaws**:

| Flaw | Threat / Attack Scenario | Status of Prior Design |
| :--- | :--- | :--- |
| **1. No Cryptographic Ownership Proof** | `pairingToken` only proves knowledge of a Hub-issued string; it does **NOT** prove that `Account A` owns `<tenantProjectId>`, nor that `<tenantProjectId>` actually deployed authentic MK Functions/Rules. An attacker or confused user could bind an attacker-controlled project to Building A! | **`FAILED`** |
| **2. CLI Argument / Log Leakage** | Passing `--pairing-token=...` in a Cloud Shell URL or shell command exposes the token in browser history, Cloud Shell `~/.bash_history`, `ps aux`, and terminal logs. | **`FAILED`** |
| **3. Unsigned Bootstrap Script** | Running `curl ... \| bash` or an unverified script branch exposes owners to supply-chain tampering or man-in-the-middle modification. | **`FAILED`** |
| **4. Missing Public Config Validation & SSRF Risk** | If Hub blindly accepts arbitrary URLs or `publicConfig` JSON from the pairing caller, an attacker can register phishing domains, cross-project `apiKey`/`projectId` mismatches, or SSRF targets. | **`FAILED`** |
| **5. Missing Mutual Binding** | Nothing verified that `<tenantProjectId>`'s `/members/{ownerGlobalUid}` matches the Hub session initiator AND that Hub's `MK_HUB_PROJECT_ID` is pinned inside the Tenant's Functions. | **`FAILED`** |
| **6. No Hub Implementation** | Neither `createBuildingPairingSession` nor `completeTenantPairing` exists in the codebase yet. | **`DESIGN ONLY`** |

---

## 2. Hardened Auto-Pairing Security Requirements

| Control | Mandatory Specification | Status |
| :--- | :--- | :--- |
| **`pairingToken` Generation** | Generated server-side on Hub (`firebase-hub/functions`) using `crypto.randomBytes(32)` (**256 bits** CSPRNG entropy), encoded as Base64URL (43 chars). Never generated in the browser. | `DESIGN ONLY` |
| **Token Hashing & Storage** | Hub stores **ONLY** `pairingTokenHash = SHA-256(pairingToken + HUB_PAIRING_PEPPER)` in `pairingSessions/{sessionId}`. Plaintext `pairingToken` is returned once in the authenticated HTTPS response and never logged or stored in Firestore. | `DESIGN ONLY` |
| **TTL & Single-Use** | Strict `expiresAt = createdAt + 15 minutes`. Atomic Firestore transaction transitions `pending -> verifying -> completed` (or `failed`/`expired`). Any second submission returns `409 PAIRING_ALREADY_CONSUMED`. Max `3` invalid attempts before hard-locking the session. | `DESIGN ONLY` |
| **Owner UID & Building ID Binding** | `pairingSession` immutably binds `{ sessionId, buildingId, ownerGlobalUid, ownerHubEmail, ownershipChallenge (256-bit random), nonce, region, expectedMinRulesVersion }`. Only `ownerGlobalUid` can create, view status of, or cancel the session. | `DESIGN ONLY` |
| **Zero CLI-Arg Exposure** | **NEVER** place `pairingToken` in Cloud Shell URLs, query parameters, or CLI flags. Script prompts silently via `read -r -s -p "Paste one-time pairing code: " PAIRING_TOKEN` (with `HISTCONTROL=ignorespace`, `set +x`, and immediate `unset PAIRING_TOKEN` after use) and never echoes it to stdout/stderr/files. | `DESIGN ONLY` |
| **Script Integrity & Signature Verification** | Bootstrap release bundle is published as an immutable tagged archive (`mk-tenant-bundle-vX.Y.Z.tar.gz`) accompanied by `SHA256SUMS` and a **Sigstore Cosign / GPG detached signature** (`SHA256SUMS.sig`). Owner instructions verify signature + `sha256sum -c` **before** executing any line of `mk-tenant-bootstrap.sh`. | `DESIGN ONLY` |
| **Replay Prevention** | `ownershipChallenge` is single-use and bound to `sessionId + buildingId + ownerGlobalUid`. Hub also records `pairedTenantProjects/{tenantProjectId}` with a unique index so one Firebase project **cannot** be bound to two different buildings simultaneously. | `DESIGN ONLY` |

---

## 3. Cryptographic Tenant Project Ownership Proof Protocol (Zero Hub IAM)

**Rule:** `pairingToken` alone is **NEVER** accepted as proof of project ownership. Hub requires **ALL FOUR** independent cryptographic proofs before activating a building:

```mermaid
sequenceDiagram
  actor Owner as المالك (حساب A)
  participant PWA as MK PWA (مسجل بـ Hub Auth)
  participant Hub as Hub Backend (حساب P)
  participant Shell as Google Cloud Shell (حساب A)
  participant Tenant as مشروع العمارة (<tenantProjectId>)
  participant JWKS as Google Public JWKS

  Owner->>PWA: إنشاء مسودة عمارة (الاسم والعنوان)
  PWA->>Hub: createBuildingPairingSession(buildingId) [Hub ID Token + App Check]
  Hub-->>PWA: { sessionId, pairingToken (256-bit), ownershipChallenge (256-bit), expiresAt }

  Owner->>Shell: 1. تحميل الحزمة الموقّعة + التحقق من التوقيع و SHA-256
  Owner->>Shell: 2. تشغيل mk-tenant-bootstrap.sh وإدخال pairingToken سريًا عبر stdin (read -s)
  Shell->>Shell: 3. موافقة المالك الصريحة #1 (إنشاء/تأكيد <tenantProjectId>)
  Shell->>Shell: 4. موافقة المالك الصريحة #2 (تأكيد الفوترة وتنبيهات Blaze)
  Shell->>Tenant: 5. تفعيل APIs، إنشاء mk-tenant-fn-sa، Firestore، Storage، Web App، App Check
  Shell->>Tenant: 6. نشر Rules + Functions (مع MK_HUB_PROJECT_ID و serviceAccount=mk-tenant-fn-sa)
  Shell->>Tenant: 7. كتابة /members/{ownerGlobalUid} (association_president) و /system/pairingAttestation
  Shell->>Shell: 8. استخراج Google OIDC ID Token من جلسة المالك (gcloud auth print-identity-token --audiences=HUB_PAIRING_AUD)
  Shell->>Shell: 9. قراءة IAM policy محليًا للتأكد أن البريد النشط يحمل roles/owner على <tenantProjectId>
  Shell->>Tenant: 10. استدعاء دالة getPairingAttestation (موقّعة بـ mk-tenant-fn-sa@<tenantProjectId>)
  Tenant-->>Shell: attestationJwt (RS256 signed by mk-tenant-fn-sa)

  Shell->>Hub: POST /completeTenantPairing { sessionId, pairingToken, ownerGoogleOidcToken, tenantProjectId, region, publicWebConfig, attestationJwt }
  Note over Shell: unset PAIRING_TOKEN فورًا - صفر تخزين محلي

  Hub->>Hub: A. تحقق ذري من SHA-256(pairingToken) + TTL + single-use
  Hub->>JWKS: B. التحقق من توقيع ownerGoogleOidcToken (iss=accounts.google.com, aud=HUB_PAIRING_AUD, email_verified=true)
  Hub->>JWKS: C. التحقق من توقيع attestationJwt عبر مفتاح Google العام لـ mk-tenant-fn-sa@<tenantProjectId>.iam.gserviceaccount.com
  Hub->>Tenant: D. استدعاء مباشر من Hub إلى URL مُقيّد بـ Allowlist (https://<region>-<tenantProjectId>.cloudfunctions.net/getPairingAttestation) لمطابقة ownershipChallenge
  Hub->>Hub: E. فحص publicWebConfig بصرامة (مطابقة projectId، رفض أي مفاتيح سرية، فحص عدم ربط المشروع مسبقًا)
  Hub-->>PWA: الحالة = awaiting_owner_live_confirmation

  Owner->>PWA: F. تأكيد حي من المتصفح: استدعاء exchangePlatformToken(HubIdToken) على <tenantProjectId>
  PWA->>Tenant: signInWithCustomToken -> قراءة /members/{ownerGlobalUid} (role == association_president)
  PWA->>Hub: confirmOwnerLiveAccess(sessionId, liveProof)
  Hub-->>PWA: العمارة = active (مربوطة وموثقة بالكامل)
```

### Why This 4-Factor Proof Defeats Every Known Attack

1. **Proof 1 — Session Initiation (`pairingToken` hash + TTL + single-use):** Proves the call corresponds to a fresh session created by `ownerGlobalUid` inside Hub within the last 15 minutes.
2. **Proof 2 — Sovereign Tenant Service Account Attestation (`attestationJwt` verified via Google JWKS + Server-to-Server Callback):**
   - Hub fetches the public JWK directly from `https://www.googleapis.com/service_accounts/v1/jwk/mk-tenant-fn-sa@${tenantProjectId}.iam.gserviceaccount.com` (strictly validating `tenantProjectId` matches `^[a-z][a-z0-9-]{4,28}[a-z0-9]$`).
   - Only code actually deployed **inside `<tenantProjectId>` running as `mk-tenant-fn-sa`** can produce a valid RS256 JWT verified by Google's official JWKS containing `{ ownershipChallenge, buildingId, ownerGlobalUid, rulesVersion, functionsVersion, hubProjectId, appCheckEnforced: true }`!
   - Hub additionally performs an SSRF-safe server-to-server GET/POST to the canonical Cloud Functions URL of `<tenantProjectId>` (strict regex allowlist — never trusting an arbitrary URL from the payload!) to verify liveness and exact `ownershipChallenge` match.
3. **Proof 3 — Active Cloud Owner Identity (`ownerGoogleOidcToken`):**
   - Verified via Google's OIDC JWKS (`iss: https://accounts.google.com`, `aud: HUB_PAIRING_AUD`, `email_verified: true`).
   - If `oidc.email === ownerHubEmail`: automatic cryptographic identity match!
   - If the building owner intentionally uses a **separate** Google Cloud account for billing (e.g., association treasurer's GCP account vs personal Hub email): Hub does **NOT** silently accept it — it pauses in `awaiting_owner_account_mismatch_confirmation`, displays the exact Google Cloud email (`oidc.email`) and exact `<tenantProjectId>` inside the owner's authenticated PWA session, and requires explicit owner confirmation + Proof 4.
4. **Proof 4 — In-Browser Live Handshake (`exchangePlatformToken`):**
   - Before flipping `buildings/{buildingId}.status` to `'active'`, the owner's own PWA session calls `exchangePlatformToken` on `<tenantProjectId>`, signs in via `inMemoryPersistence`, and verifies `/members/{ownerGlobalUid}.role === 'association_president'` and `/system/metadata.buildingId === buildingId`.
   - This proves end-to-end that the owner's Hub UID actually controls the paired Tenant project and that an attacker did not substitute a rogue project where the owner lacks admin rights.

---

## 4. Public Configuration Validation Rules (Hub Server-Side)

Hub's `completeTenantPairing` MUST reject the payload (`400 INVALID_PUBLIC_CONFIG`) unless ALL checks pass:

| Field | Strict Validation Rule |
| :--- | :--- |
| `allowedKeys` | Strictly `['projectId', 'apiKey', 'authDomain', 'appId', 'storageBucket', 'functionsRegion', 'recaptchaSiteKey']` — **reject any unknown keys**. |
| `projectId` | Matches `^[a-z][a-z0-9-]{4,28}[a-z0-9]$` AND equals `attestedProjectId` from `attestationJwt` AND is NOT already in `pairedTenantProjects/*`. |
| `apiKey` | Matches `^AIza[0-9A-Za-z_-]{35}$` (public Firebase Web API Key format only; reject anything containing `PRIVATE KEY`, `service_account`, `ya29.`, etc.). |
| `authDomain` | Strictly equals `${projectId}.firebaseapp.com` (or pre-verified custom domain). |
| `appId` | Matches `^1:[0-9]{6,15}:web:[0-9a-f]{16,32}$`. |
| `storageBucket` | Strictly equals `${projectId}.firebasestorage.app` or `${projectId}.appspot.com`. |
| `functionsRegion` | Strictly in allowlist `['europe-west3', 'me-central1', 'europe-west1']`. |
| `recaptchaSiteKey` | Non-empty public reCAPTCHA Enterprise key ID (`^[0-9A-Za-z_-]{20,64}$`), verified distinct from any secret material. |

---

## 5. Cloud Shell Log Hygiene & Malicious Script Controls

1. **Zero Secret Echo:** `mk-tenant-bootstrap.sh` enforces `set +x` around token input, disables history expansion (`set +H`), never writes `PAIRING_TOKEN` or `ownerGoogleOidcToken` to `/tmp` or disk, passes JSON payloads over stdin (`curl --data-binary @-`) instead of CLI `-d` (which appears in `ps aux`), and unsets sensitive variables in a `trap cleanup EXIT`.
2. **Malicious / Modified Script Defense:**
   - Even if an attacker creates a modified bootstrap script that skips deploying `firestore.blaze.rules` or uses an attacker project, Proof 2 (`attestationJwt` + server-to-server challenge check), Proof 3 (`ownerGoogleOidcToken`), Proof 4 (live `exchangePlatformToken` check as `association_president`), and owner-side signature verification (`Cosign`/`SHA256SUMS`) prevent silent hijacking.
   - **Residual Risk (Honest Disclosure):** If a victim owner disables signature verification AND runs an attacker's arbitrary bash script inside their own Cloud Shell, that script executes with the owner's GCP session permissions. Therefore, **owner signature/checksum verification + open-source pinned GitHub Release tags + Cloud Shell Open URL pinned to a specific immutable commit SHA (never `main` branch!)** are mandatory release controls.
