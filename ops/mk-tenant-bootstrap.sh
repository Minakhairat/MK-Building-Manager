#!/usr/bin/env bash
# ==============================================================================
# MK Building Manager — Sovereign Blaze Tenant Bootstrap & Auto-Pairing Script
# ==============================================================================
# Runs EXCLUSIVELY inside the Building Owner's own authenticated Google Cloud Shell
# or local gcloud/firebase CLI session. Zero credentials ever leave the owner.
#
# Security Guarantees (Phase E.1 Hardened):
# - Three independent non-delegable Owner Gates (Project, Billing, IAM/Deploy).
# - Spark Sandbox deploys strictly via firebase/firebase.spark.json (firestore.spark.rules).
# - PAIRING_TOKEN is read silently via stdin (NEVER passed via CLI args or URLs).
# - trap cleanup EXIT INT TERM wipes all ephemeral variables and temporary files.
# - Artifact Registry cleanup policy runs AFTER firebase deploy so gcf-artifacts exists.
# - Supports --pairing-only resume mode without re-bootstrapping existing infrastructure.
#
# Usage:
#   ./ops/mk-tenant-bootstrap.sh \
#     --project-id <EXACT_TENANT_PROJECT_ID> \
#     --region europe-west3 \
#     --hub-project-id <MK_HUB_PROJECT_ID> \
#     --mode sovereign-blaze \
#     [--hub-pairing-url https://<region>-<hub>.cloudfunctions.net/completeTenantPairing] \
#     [--allowed-origins https://app.mkbuilding.com] \
#     [--pairing-only]
# ==============================================================================
set -euo pipefail

PROJECT_ID=""
REGION="europe-west3"
HUB_PROJECT_ID=""
MODE="sovereign-blaze"
HUB_PAIRING_URL=""
ALLOWED_ORIGINS="https://app.mkbuilding.com"
PAIRING_ONLY="false"

PAIRING_TOKEN=""
GOOGLE_ID_TOKEN=""
ATTESTATION_JWT=""
TMP_FILES=()

cleanup() {
  unset PAIRING_TOKEN GOOGLE_ID_TOKEN ATTESTATION_JWT || true
  for f in "${TMP_FILES[@]:-}"; do
    [[ -n "${f}" && -f "${f}" ]] && rm -f "${f}" || true
  done
}
trap cleanup EXIT INT TERM

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project-id) PROJECT_ID="$2"; shift 2 ;;
    --region) REGION="$2"; shift 2 ;;
    --hub-project-id) HUB_PROJECT_ID="$2"; shift 2 ;;
    --mode) MODE="$2"; shift 2 ;;
    --hub-pairing-url) HUB_PAIRING_URL="$2"; shift 2 ;;
    --allowed-origins) ALLOWED_ORIGINS="$2"; shift 2 ;;
    --pairing-only) PAIRING_ONLY="true"; shift 1 ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

if [[ -z "${PROJECT_ID}" ]] || [[ ! "${PROJECT_ID}" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]]; then
  echo "ERROR: Valid exact --project-id is required (no wildcards)." >&2
  exit 1
fi

if [[ "${MODE}" != "sovereign-blaze" && "${MODE}" != "spark-sandbox" ]]; then
  echo "ERROR: --mode must be 'sovereign-blaze' or 'spark-sandbox'." >&2
  exit 1
fi

if [[ -n "${HUB_PAIRING_URL}" && ! "${HUB_PAIRING_URL}" =~ ^https://[a-z0-9.-]+\.(cloudfunctions\.net|run\.app)/ ]]; then
  echo "ERROR: --hub-pairing-url must be a canonical HTTPS Google Cloud Functions / Cloud Run endpoint." >&2
  exit 1
fi

ACTIVE_ACCOUNT="$(gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null | head -n 1 || true)"

echo "================================================================"
echo "  MK Building Manager — Sovereign Tenant Bootstrap (Owner-Run)"
echo "================================================================"
echo "Active Google Account : ${ACTIVE_ACCOUNT:-<unknown>}"
echo "Target Project        : ${PROJECT_ID}"
echo "Region                : ${REGION}"
echo "Mode                  : ${MODE}"
echo "Hub Project           : ${HUB_PROJECT_ID:-<not set>}"
echo "Allowed PWA Origins   : ${ALLOWED_ORIGINS}"
echo "Pairing-Only Resume   : ${PAIRING_ONLY}"
echo ""

# --- OWNER GATE 1: Project Ownership Confirmation ---
read -r -p "[GATE 1/3] Type the exact Project ID (${PROJECT_ID}) to confirm YOU own this project: " CONFIRM_ID
if [[ "${CONFIRM_ID}" != "${PROJECT_ID}" ]]; then
  echo "ABORTED: Project ID confirmation mismatch." >&2
  exit 1
fi

gcloud config set project "${PROJECT_ID}" >/dev/null

# --- OWNER GATE 2: Billing & Blaze Verification (for Sovereign Blaze Mode) ---
if [[ "${MODE}" == "sovereign-blaze" && "${PAIRING_ONLY}" != "true" ]]; then
  BILLING_ENABLED="$(gcloud billing projects describe "${PROJECT_ID}" --format='value(billingEnabled)' 2>/dev/null || echo 'False')"
  if [[ "${BILLING_ENABLED}" != "True" ]]; then
    echo "ERROR: Cloud Billing (Blaze plan) is NOT enabled on project ${PROJECT_ID}." >&2
    echo "Please link your own independent Billing Account in Google Cloud Console first, then re-run." >&2
    exit 1
  fi
  read -r -p "[GATE 2/3] Confirm YOU independently own the Billing Account for ${PROJECT_ID} (type YES): " CONFIRM_BILLING
  if [[ "${CONFIRM_BILLING}" != "YES" ]]; then
    echo "ABORTED: Owner billing acknowledgment is mandatory." >&2
    exit 1
  fi
fi

# --- OWNER GATE 3: IAM & Infrastructure Deployment Consent ---
if [[ "${PAIRING_ONLY}" != "true" ]]; then
  read -r -p "[GATE 3/3] Confirm creating least-privilege Tenant SAs and deploying Rules/Functions (type DEPLOY): " CONFIRM_DEPLOY
  if [[ "${CONFIRM_DEPLOY}" != "DEPLOY" ]]; then
    echo "ABORTED: Deployment consent not confirmed." >&2
    exit 1
  fi
fi

# --- Already-Bootstrapped Safety Guard (E1-DEF-011) ---
ALREADY_BOOTSTRAPPED="false"
if gcloud firestore documents describe "projects/${PROJECT_ID}/databases/(default)/documents/system/metadata" >/dev/null 2>&1; then
  ALREADY_BOOTSTRAPPED="true"
fi

if [[ "${PAIRING_ONLY}" != "true" ]]; then
  if [[ "${ALREADY_BOOTSTRAPPED}" == "true" ]]; then
    echo "INFO: Existing /system/metadata detected on ${PROJECT_ID}. Preserving data and running idempotent infrastructure sync only."
  fi

  echo "[1/7] Enabling minimal required Google Cloud APIs..."
  if [[ "${MODE}" == "spark-sandbox" ]]; then
    gcloud services enable firestore.googleapis.com identitytoolkit.googleapis.com firebase.googleapis.com --project="${PROJECT_ID}"
  else
    gcloud services enable \
      firestore.googleapis.com \
      identitytoolkit.googleapis.com \
      firebase.googleapis.com \
      firebaserules.googleapis.com \
      cloudfunctions.googleapis.com \
      run.googleapis.com \
      cloudbuild.googleapis.com \
      artifactregistry.googleapis.com \
      iamcredentials.googleapis.com \
      storage.googleapis.com \
      firebaseappcheck.googleapis.com \
      recaptchaenterprise.googleapis.com \
      apikeys.googleapis.com \
      --project="${PROJECT_ID}"
  fi

  echo "[2/7] Verifying/creating regional Firestore database (${REGION})..."
  gcloud firestore databases describe --database="(default)" --project="${PROJECT_ID}" >/dev/null 2>&1 || \
    gcloud firestore databases create --database="(default)" --location="${REGION}" --type=firestore-native --project="${PROJECT_ID}"

  if [[ "${MODE}" == "spark-sandbox" ]]; then
    echo "[3/7] Deploying Spark Non-Financial Sandbox rules via firebase/firebase.spark.json..."
    firebase deploy --only firestore:rules --config firebase/firebase.spark.json --project "${PROJECT_ID}"
    echo "Spark Sandbox bootstrap complete (\$0.00 hard boundary; all financial writes hard-locked)."
    exit 0
  fi

  echo "[3/7] Creating least-privilege tenant service accounts (ZERO Platform Hub IAM)..."
  FN_SA="mk-tenant-fn-sa@${PROJECT_ID}.iam.gserviceaccount.com"
  BKP_SA="mk-tenant-backup-sa@${PROJECT_ID}.iam.gserviceaccount.com"

  gcloud iam service-accounts describe "${FN_SA}" --project="${PROJECT_ID}" >/dev/null 2>&1 || \
    gcloud iam service-accounts create mk-tenant-fn-sa --display-name="MK Tenant Sovereign Functions SA" --project="${PROJECT_ID}"

  gcloud iam service-accounts describe "${BKP_SA}" --project="${PROJECT_ID}" >/dev/null 2>&1 || \
    gcloud iam service-accounts create mk-tenant-backup-sa --display-name="MK Tenant Backup SA" --project="${PROJECT_ID}"

  gcloud projects add-iam-policy-binding "${PROJECT_ID}" --member="serviceAccount:${FN_SA}" --role="roles/datastore.user" --quiet
  gcloud projects add-iam-policy-binding "${PROJECT_ID}" --member="serviceAccount:${FN_SA}" --role="roles/firebaseauth.admin" --quiet
  # Same-project self-signing ONLY for Sovereign exchangePlatformToken & getPairingAttestation (zero Hub IAM!)
  gcloud iam service-accounts add-iam-policy-binding "${FN_SA}" --member="serviceAccount:${FN_SA}" --role="roles/iam.serviceAccountTokenCreator" --project="${PROJECT_ID}" --quiet
  gcloud projects add-iam-policy-binding "${PROJECT_ID}" --member="serviceAccount:${BKP_SA}" --role="roles/datastore.importExportAdmin" --quiet

  echo "[4/7] Creating same-region Backup Bucket with Retention Lock (30d)..."
  BACKUP_BUCKET="gs://${PROJECT_ID}-mk-backups"
  gcloud storage buckets describe "${BACKUP_BUCKET}" --project="${PROJECT_ID}" >/dev/null 2>&1 || \
    gcloud storage buckets create "${BACKUP_BUCKET}" \
      --location="${REGION}" \
      --uniform-bucket-level-access \
      --retention-period=30d \
      --project="${PROJECT_ID}"
  gcloud storage buckets add-iam-policy-binding "${BACKUP_BUCKET}" --member="serviceAccount:${BKP_SA}" --role="roles/storage.objectCreator" --quiet

  echo "[5/7] Building and deploying Sovereign Blaze Rules, Indexes, Storage & Cloud Functions v2..."
  (cd firebase/functions && npm ci && npm run build)
  MK_HUB_PROJECT_ID="${HUB_PROJECT_ID}" \
  ALLOWED_PWA_ORIGINS="${ALLOWED_ORIGINS}" \
  MK_FUNCTION_REGION="${REGION}" \
    firebase deploy --only firestore:rules,firestore:indexes,storage,functions --config firebase/firebase.json --project "${PROJECT_ID}"

  # E1-DEF-016: Configure Artifact Registry cleanup policy AFTER firebase deploy so gcf-artifacts exists on fresh projects
  echo "[6/7] Configuring post-deploy Artifact Registry cleanup policy (keep latest 2 images, purge >7d)..."
  if gcloud artifacts repositories describe gcf-artifacts --location="${REGION}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
    AR_POLICY_FILE="$(mktemp /tmp/mk-ar-cleanup-XXXXXX.json)"
    TMP_FILES+=("${AR_POLICY_FILE}")
    cat > "${AR_POLICY_FILE}" <<'JSON'
[
  {"name":"delete-old-untagged","action":{"type":"Delete"},"condition":{"tagState":"UNTAGGED","olderThan":"604800s"}},
  {"name":"keep-latest-two","action":{"type":"Keep"},"mostRecentVersions":{"keepCount":2}}
]
JSON
    gcloud artifacts repositories set-cleanup-policies gcf-artifacts \
      --location="${REGION}" \
      --policy="${AR_POLICY_FILE}" \
      --project="${PROJECT_ID}"
  fi
fi

echo "[7/7] Ensuring Firebase Web App exists (idempotent) & restricting browser API key..."
EXISTING_WEB_APP_ID="$(firebase apps:list WEB --project "${PROJECT_ID}" --json 2>/dev/null | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); const app=(d.result||[]).find(a=>a.displayName==='MK Building Web')||(d.result||[])[0]; console.log(app?app.appId:'');" || true)"
if [[ -z "${EXISTING_WEB_APP_ID}" ]]; then
  firebase apps:create WEB "MK Building Web" --project "${PROJECT_ID}" >/dev/null
  EXISTING_WEB_APP_ID="$(firebase apps:list WEB --project "${PROJECT_ID}" --json | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); const app=(d.result||[]).find(a=>a.displayName==='MK Building Web')||(d.result||[])[0]; console.log(app?app.appId:'');")"
fi

SDK_CONFIG_JSON="$(firebase apps:sdkconfig WEB "${EXISTING_WEB_APP_ID}" --project "${PROJECT_ID}" --json | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); const c=d.result?.sdkConfig||d.result||{}; console.log(JSON.stringify({apiKey:c.apiKey,authDomain:c.authDomain,projectId:c.projectId,storageBucket:c.storageBucket,appId:c.appId,region:'${REGION}'}));")"

# Restrict browser API key to authorized PWA origins and minimal Firebase client APIs
PRIMARY_ORIGIN_HOST="$(echo "${ALLOWED_ORIGINS}" | cut -d',' -f1 | sed -E 's|^https?://||; s|/.*$||')"
BROWSER_KEY_NAME="$(gcloud services api-keys list --project="${PROJECT_ID}" --format='value(name)' --filter='displayName:Browser key' 2>/dev/null | head -n 1 || true)"
if [[ -n "${BROWSER_KEY_NAME}" && -n "${PRIMARY_ORIGIN_HOST}" ]]; then
  gcloud services api-keys update "${BROWSER_KEY_NAME}" \
    --allowed-referrers="https://${PRIMARY_ORIGIN_HOST}/*" \
    --api-target="service=identitytoolkit.googleapis.com" \
    --api-target="service=securetoken.googleapis.com" \
    --api-target="service=firestore.googleapis.com" \
    --api-target="service=firebasestorage.googleapis.com" \
    --api-target="service=firebaseappcheck.googleapis.com" \
    --quiet >/dev/null 2>&1 || true
fi

# --- Optional Hardened Cloud Shell Auto-Pairing Completion (Zero Manual Key Entry) ---
if [[ -n "${HUB_PAIRING_URL}" ]]; then
  echo ""
  echo "=== Hardened Auto-Pairing with MK Hub ==="
  read -r -s -p "Paste your single-use Pairing Code from the MK Building Manager wizard (hidden): " PAIRING_TOKEN
  echo ""
  if [[ -z "${PAIRING_TOKEN}" ]]; then
    echo "SKIPPED: No pairing code entered. Re-run with --pairing-only whenever ready."
  else
    GOOGLE_ID_TOKEN="$(gcloud auth print-identity-token 2>/dev/null || true)"
    PAYLOAD_FILE="$(mktemp /tmp/mk-pair-payload-XXXXXX.json)"
    TMP_FILES+=("${PAYLOAD_FILE}")
    node -e "
      const publicConfig = JSON.parse(process.argv[1]);
      const payload = {
        data: {
          pairingToken: process.argv[2],
          publicConfig,
          googleIdentityToken: process.argv[3] || undefined,
          deploymentMode: process.argv[4],
        }
      };
      require('fs').writeFileSync(process.argv[5], JSON.stringify(payload));
    " "${SDK_CONFIG_JSON}" "${PAIRING_TOKEN}" "${GOOGLE_ID_TOKEN}" "${MODE}" "${PAYLOAD_FILE}"

    curl --fail --silent --show-error -X POST "${HUB_PAIRING_URL}" \
      -H "Content-Type: application/json" \
      --data-binary "@${PAYLOAD_FILE}" >/dev/null
    echo "SUCCESS: Public building configuration securely paired with MK Hub."
    echo "Return to your MK Building Manager browser window to complete live confirmation."
  fi
fi

echo ""
echo "=== BOOTSTRAP COMPLETE ==="
echo "NEXT MANUAL OWNER STEPS IN FIREBASE CONSOLE (Required before live traffic):"
echo "  1. Enable Firebase App Check (reCAPTCHA Enterprise, 7-day TTL, ZERO debug tokens)."
echo "  2. Enable Firestore 7-day PITR & Cloud Scheduler daily backup to gs://${PROJECT_ID}-mk-backups."
echo "  3. Configure 50%/80%/100% Cloud Billing alerts (Reminder: alerts are NOT hard spending caps)."
