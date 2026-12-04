# MK Building Manager — Phase 0.1.7 Safety Reconciliation Report

**Document Status:** Phase 0.1.7 Engineering & Financial-Safety Review (**Documentation & Local Sandbox Audit Only**)  
**Final Phase 0.1.7 Gate Status:** **`READY FOR OWNER APPROVAL`**  
**Live Cloud PoC (`L1`–`L6`) Execution Status:** **NOT AUTHORIZED** *(Zero cloud projects, APIs, billing links, or live requests executed)*  
**Phase 1 Application Build Gate:** **BLOCKED**  

---

## 1. Scope & Non-Execution Audit Statement

- Zero cloud projects were created or modified, zero APIs enabled, zero billing accounts linked, zero deployments executed, and zero `live-harness/` scripts run.
- Zero credentials, passwords, 2FA codes, OAuth refresh tokens, private keys, service-account `.json` files, or raw billing account IDs were requested or accessed.
- All Phase 0.1.4 and Phase 0.1.5 local emulator evidence inside `/tmp/mk-poc-sandbox/` (`18/18` tests, `emulator-run.log`, `emulator-hardening-run.log`, `emulator-hardening-final.log`, lockfiles, `.jdk/`) remains intact.
- All prior phase engineering reports remain preserved (`PHASE_0_1_6_LIVE_POC_EXECUTION_PLAN.md` and `PHASE_0_1_6_COST_AND_BILLING_RISK_ASSESSMENT.md` preserved untouched; `PHASE_0_1_6_OWNER_APPROVAL_FORM.md` revised strictly per Phase 0.1.7 Section 3 as recorded in Section 3 below).

---

## 2. Summary of Reconciliations Performed (`2.A`–`2.F`)

| Area | Safety / Engineering Finding Reconciled | Governing Control Established | Deliverable Where Enforced |
|---|---|---|---|
| **2.A Cloud Billing Safety** | Phase 0.1.6 stated `< $5` conservative estimate without explicitly distinguishing alerts-only budgets from GCP's native **spend-cap budgets** (which cover only select serverless APIs like Cloud Run/Cloud Run functions, NOT Storage/Firestore/Artifact Registry/egress/reCAPTCHA, and suffer multi-minute reporting latency). | Explicitly separated alerts-only budgets, native spend-cap budgets (exact scope/latency/monthly reset limits), billing latency overages, account-wide free tiers, regional byte-1 Storage, and Functions v2/Build/AR/reCAPTCHA risks; removed any implication that `< $5` is guaranteed or a cap. | `PHASE_0_1_7_REVISED_COST_AND_BILLING_CONTROLS.md` |
| **2.B `L1` Revocation & Session Termination** | Phase 0.1.2/0.1.3 `L1` wording assumed an open arbitrary Firestore `onSnapshot` fires `PERMISSION_DENIED` automatically when `/members/{uid}` changes; Phase 0.1.4 `E3` (`e3-isolation-revocation.test.ts`) proved an idle `units` listener does **not** fire `PERMISSION_DENIED` until the `units` doc mutates or re-evaluates, whereas `/members/{uid}` `onSnapshot` pushes `status === 'revoked'` immediately. | Mandated explicit client subscription to `/members/{uid}`, immediate detection of `status = revoked`, unsubscribing all listeners, `terminate(db)` + `deleteApp(app)` RAM cleanup, verifying new Firestore & Storage requests return `PERMISSION_DENIED`/`403`, and proving `U2` and second tenant remain unaffected. | `PHASE_0_1_7_FINAL_PRE_LIVE_ACCEPTANCE_MATRIX.md` (`L1`) |
| **2.C `L4` App Check Reconciliation** | Clarified App Check SDK ~50% TTL refresh behavior, removed any ambiguity implying `0` assessments *alone* proves a debug token, mandated console verification that zero debug tokens exist, required measuring actual reCAPTCHA Enterprise assessments (not assuming), and flagged the 10,000/mo billing-account quota dependency. | Requires recording token issuance, refresh, expiry, attested ops (`500`), unattested `curl` failure, empty console debug-token list, and measured reCAPTCHA count (`1 <= count <= 5`). | `PHASE_0_1_7_FINAL_PRE_LIVE_ACCEPTANCE_MATRIX.md` (`L4`) |
| **2.D `L5` Physical iOS Safari Gate** | Desktop/iOS simulator WebKit cannot substitute for physical iOS Safari IndexedDB/Storage/Home-Screen PWA behavior. | Preserved mandatory **physical iOS Safari** (tab + standalone PWA); unavailability marks `L5` iOS acceptance **`BLOCKED`** and **prohibits progression to `L6`**. | `PHASE_0_1_7_FINAL_PRE_LIVE_ACCEPTANCE_MATRIX.md` (`L5`) |
| **2.E `L6` Restore Integrity** | Formalized all 9 mandatory restore checks into a hard gate blocking Hub `buildings/{bId}.tenantProjectId` cutover until 100% pass. | Requires 100% doc/SHA-256 manifest match, Storage receipt integrity, `Sum(debits)===Sum(credits)`, `Sum(unitCharges.remainingMinor)===FinancialAccount(1200)`, `nextSeq>max(receiptSeq)`, zero IAM/SA leakage, `U1` pass, `U_revoked` denial. | `PHASE_0_1_7_FINAL_PRE_LIVE_ACCEPTANCE_MATRIX.md` (`L6`) |
| **2.F Teardown & Owner Auth Separation** | Reconciled 24–48h `L2` billing SKU window with `L3`–`L5` execution and immediate post-`L6` teardown; separated the 6 distinct authorization classes in `PHASE_0_1_6_OWNER_APPROVAL_FORM.md` so no single sign-off cascades across actions. | Scoped teardown strictly to exact PoC project IDs, prohibited wildcard commands or deleting `/tmp/mk-poc-sandbox/` before archival/approval, and created 6 independent authorization gates. | `PHASE_0_1_6_OWNER_APPROVAL_FORM.md`, `PHASE_0_1_7_OWNER_AUTHORIZATION_MATRIX.md`, `PHASE_0_1_7_REVISED_COST_AND_BILLING_CONTROLS.md` |

---

## 3. Exact Change Log (`docs/engineering/`)

| File | Sections Changed / Created | Reason for Change |
|---|---|---|
| `docs/engineering/PHASE_0_1_6_OWNER_APPROVAL_FORM.md` | **Replaced Sections 1–3** *(preserved notice & local prerequisite context)* | Phase 0.1.7 Section 3 mandated separating the prior bundled approval checklist into **6 independent authorization gates** (`AUTH-LOCAL-1`, `AUTH-PROJ-*`, `AUTH-BILL-*`, `AUTH-TEST-L1..L6`, `AUTH-TEAR-*`), each naming responsible owner, exact project ID, scope, max spend, and independent `NOT AUTHORIZED` status. |
| `docs/engineering/PHASE_0_1_7_REVISED_COST_AND_BILLING_CONTROLS.md` | **New (Sections 1–5)** | Closes Phase 0.1.6 billing gaps: distinguishes alerts-only vs native spend-cap budgets (verified via official Google Cloud Billing docs), adds 9-column cost-risk matrix, removes implied `< $5` guarantee, reconciles 24–48h billing wait & safe teardown. |
| `docs/engineering/PHASE_0_1_7_OWNER_AUTHORIZATION_MATRIX.md` | **New (Sections 1–3)** | Provides structured machine/human-auditable table across all 6 authorization classes, explicit dependency rules, and non-cascading approval gates. |
| `docs/engineering/PHASE_0_1_7_FINAL_PRE_LIVE_ACCEPTANCE_MATRIX.md` | **New (Sections 1–3)** | Consolidates reconciled `L1`–`L6` acceptance gates incorporating `E3`/`E4`/`E4b` findings, `/members/{uid}` subscription requirement, `L4` telemetry/debug-token rules, `L5` physical iOS block rule, and `L6` 9-point cutover blocker. |
| `docs/engineering/PHASE_0_1_7_SAFETY_RECONCILIATION_REPORT.md` | **New (Sections 1–6)** | Master audit, change log, fact-vs-assumption separation, exact SHA-256 verification scope, and final gate determination. |

---

## 4. Verified Facts vs. Assumptions vs. Unresolved Questions

### 4.1 Verified Facts (With Direct Evidence)
- **Main Applet Source/Config Untouched (`sha256sum`):** Verified on **all 11 non-`docs/`, non-`node_modules/` files** inside `/app/applet/` on `2026-12-04`:
  - `.env.example`: `b6d12c728de0aac8b0bc6239e53aa8088c1431bcb4f9a3d61e5e8a2df1c7c400`
  - `.gitignore`: `db691f14fcf678985362a42c6aedb581e42cd6bb99962ce1b44aea460fb2a4df` *(included explicitly here — was omitted from prior Phase 0.1.5 10-file table)*
  - `bun.lock`: `2bcb6475a26bc50cfcbf8129e98fc1b0f0208f5c06f40a46a125a95edbc1d86b`
  - `index.html`: `ce81120a744e4a591a80cabcac0f31373e34598ebc6e264798ba238f7503b11a`
  - `metadata.json`: `eef286e56b9aeff4edc0221fd2ee252874fd1d8e5ea79e83c3c04026ba55b5b2`
  - `package.json`: `1dde28eccd794865b44b8aa7918594f5eff1371e33238c9a3f94c713a1e4fe6e`
  - `src/App.tsx`: `26753d3d5863cc8285d5ae26507f492ff9476602b293abbc71aa8f3c61006137`
  - `src/index.css`: `42070e0b45bb201b2b838a52aaaa6e965f964e0b542d97f1fe517fe59c4b75a8`
  - `src/main.tsx`: `30d02ee59cb6576973dea4368093b2dcae692a40668f288fdbc66a114873fcd3`
  - `tsconfig.json`: `cbc914147cc208c35cb5f6d405f0f0bc3c1c76ae76bf45bbc4f588b924492d2a`
  - `vite.config.ts`: `5c317b39e41ca016ab32286f970e72d6a20a8df2f7db81ac61e661a7d3e4760d`
  - **Explicit Scope Boundary:** `node_modules/` (third-party installed packages) and `docs/` (engineering markdown directory) were **NOT** included in the SHA-256 list above.
- **Local Sandbox Evidence Intact:** `/tmp/mk-poc-sandbox/` retains `emulator-run.log` (`11/11`), `emulator-hardening-run.log`, `emulator-hardening-final.log` (`18/18` across `E1`–`E4` + `E4b`), `package-lock.json`, `functions/package-lock.json`, `.jdk/`, and non-executed `live-harness/` stubs.
- **GCP Cloud Billing Cap Behavior (Verified via Official Google Cloud Billing Docs):** Alerts-only budgets never stop spend; native spend-cap budgets support only select serverless/AI services (not Storage/Firestore/Artifact Registry/egress/reCAPTCHA), rely on delayed usage telemetry, and reset monthly.
- **App Check Refresh & Debug Behavior (Verified via Official Firebase App Check Docs):** SDKs refresh App Check tokens proactively around ~50% of TTL (`30m`–`7d`); reCAPTCHA Enterprise calls `assessment.create()` per token issuance/refresh; debug tokens bypass reCAPTCHA checks via console registration.
- **Idle Firestore Listener Behavior (`E3` Local Proof):** Flipping `/members/{uid}` alone does not fire `PERMISSION_DENIED` on an idle `units/*` listener; subscribing to `/members/{uid}` pushes `status === 'revoked'` immediately.

### 4.2 Assumptions (Not Proven Until Live Execution)
- That `mk-tenant-spark-poc` accepts cross-project `iam.serviceAccounts.signBlob` custom tokens without billing (`R-14` — unverified until `L1`).
- That all required GCP/Firebase services (`Cloud Run`, `Cloud Functions v2`, `Artifact Registry`, `Firestore`, `Cloud Storage`, `reCAPTCHA Enterprise`) support the owner's selected region (`europe-west3` or `me-central1`) seamlessly in PoC accounts.
- That `P`, `B`, and `C` billing accounts still have unused `0.5 GiB` Artifact Registry and `10,000/mo` reCAPTCHA free-tier headroom.

### 4.3 Unresolved Questions Requiring Owner Input on Approval Form
1. Exact 4 separate Google accounts (`P`, `A`, `B`, `C`) and masked billing account identifiers for `P`, `B`, `C`.
2. Selected region (`europe-west3` vs `me-central1`).
3. Explicit maximum authorized spend caps per Blaze project (`P`, `B`, `C`) and baseline Artifact Registry / reCAPTCHA usage on those billing accounts.
4. Physical iOS Safari device availability (`L5`) and pre-authorized `L1` Spark failure branch choice.
5. Explicit sign-off on Gate `AUTH-LOCAL-1` to complete `/tmp/mk-poc-sandbox/live-harness/` before live execution.

---

## 5. Final Pre-Live Safety Gate

**Gate Status:** **`READY FOR OWNER APPROVAL`**

- **Live Cloud `L1`–`L6`:** **NOT AUTHORIZED** (awaiting independent owner sign-offs in `PHASE_0_1_6_OWNER_APPROVAL_FORM.md` / `PHASE_0_1_7_OWNER_AUTHORIZATION_MATRIX.md`).
- **Phase 1 Application Implementation:** **BLOCKED** pending Live Cloud `L1`–`L6` completion and evidence sign-off.
- **No Live Cloud Operations Executed in Phase 0.1.7.**
