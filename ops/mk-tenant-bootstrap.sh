#!/usr/bin/env bash
# ==============================================================================
# MK Building Manager — Sovereign Blaze Tenant Bootstrap Script (Owner-Run Only)
# ==============================================================================
# Runs EXCLUSIVELY inside the Building Owner's own authenticated Google Cloud Shell
# or local gcloud/firebase CLI session. Zero credentials ever leave the owner.
#
# Usage:
#   ./ops/mk-tenant-bootstrap.sh \
#     --project-id <EXACT_TENANT_PROJECT_ID> \
#     --region europe-west3 \
#     --hub-project-id <MK_HUB_PROJECT_ID> \
#     --mode sovereign-blaze
# ==============================================================================
set -euo pipefail

PROJECT_ID=""
REGION="europe-west3"
HUB_PROJECT_ID=""
MODE="sovereign-blaze"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project-id) PROJECT_ID="$2"; shift 2 ;;
    --region) REGION="$2"; shift 2 ;;
    --hub-project-id) HUB_PROJECT_ID="$2"; shift 2 ;;
    --mode) MODE="$2"; shift 2 ;;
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

echo "=== MK Building Manager — Sovereign Tenant Bootstrap ==="
echo "Target Project : ${PROJECT_ID}"
echo "Region         : ${REGION}"
echo "Mode           : ${MODE}"
echo "Hub Project    : ${HUB_PROJECT_ID:-<not set>}"
echo ""
read -r -p "Type the exact Project ID (${PROJECT_ID}) to confirm YOU are the owner: " CONFIRM_ID
if [[ "${CONFIRM_ID}" != "${PROJECT_ID}" ]]; then
  echo "ABORTED: Project ID confirmation mismatch." >&2
  exit 1
fi

gcloud config set project "${PROJECT_ID}"

echo "[1/6] Enabling minimal required Google Cloud APIs..."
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
    --project="${PROJECT_ID}"
fi

echo "[2/6] Verifying/creating regional Firestore database (${REGION})..."
gcloud firestore databases describe --database="(default)" --project="${PROJECT_ID}" >/dev/null 2>&1 || \
  gcloud firestore databases create --database="(default)" --location="${REGION}" --type=firestore-native --project="${PROJECT_ID}"

if [[ "${MODE}" == "spark-sandbox" ]]; then
  echo "[3/6] Deploying Spark Non-Financial Sandbox rules (ALL financial writes hard-locked)..."
  firebase deploy --only firestore:rules --config firebase/firebase.json --project "${PROJECT_ID}"
  echo "Spark Sandbox bootstrap complete (\$0.00 hard boundary; financial posting disabled)."
  exit 0
fi

echo "[3/6] Creating least-privilege tenant service accounts (ZERO Platform Hub IAM)..."
FN_SA="mk-tenant-fn-sa@${PROJECT_ID}.iam.gserviceaccount.com"
BKP_SA="mk-tenant-backup-sa@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud iam service-accounts describe "${FN_SA}" --project="${PROJECT_ID}" >/dev/null 2>&1 || \
  gcloud iam service-accounts create mk-tenant-fn-sa --display-name="MK Tenant Sovereign Functions SA" --project="${PROJECT_ID}"

gcloud iam service-accounts describe "${BKP_SA}" --project="${PROJECT_ID}" >/dev/null 2>&1 || \
  gcloud iam service-accounts create mk-tenant-backup-sa --display-name="MK Tenant Backup SA" --project="${PROJECT_ID}"

gcloud projects add-iam-policy-binding "${PROJECT_ID}" --member="serviceAccount:${FN_SA}" --role="roles/datastore.user" --quiet
gcloud projects add-iam-policy-binding "${PROJECT_ID}" --member="serviceAccount:${FN_SA}" --role="roles/firebaseauth.admin" --quiet
# Same-project self-signing ONLY for Sovereign exchangePlatformToken (zero Hub IAM!)
gcloud iam service-accounts add-iam-policy-binding "${FN_SA}" --member="serviceAccount:${FN_SA}" --role="roles/iam.serviceAccountTokenCreator" --project="${PROJECT_ID}" --quiet
gcloud projects add-iam-policy-binding "${PROJECT_ID}" --member="serviceAccount:${BKP_SA}" --role="roles/datastore.importExportAdmin" --quiet

echo "[4/6] Creating same-region Backup Bucket with Retention Lock (30d)..."
BACKUP_BUCKET="gs://${PROJECT_ID}-mk-backups"
gcloud storage buckets describe "${BACKUP_BUCKET}" --project="${PROJECT_ID}" >/dev/null 2>&1 || \
  gcloud storage buckets create "${BACKUP_BUCKET}" \
    --location="${REGION}" \
    --uniform-bucket-level-access \
    --retention-period=30d \
    --project="${PROJECT_ID}"
gcloud storage buckets add-iam-policy-binding "${BACKUP_BUCKET}" --member="serviceAccount:${BKP_SA}" --role="roles/storage.objectCreator" --quiet

echo "[5/6] Configuring Artifact Registry cleanup policy (keep latest 2 images, purge >7d)..."
if gcloud artifacts repositories describe gcf-artifacts --location="${REGION}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  cat > /tmp/mk-ar-cleanup-policy.json <<'JSON'
[
  {"name":"delete-old-untagged","action":{"type":"Delete"},"condition":{"tagState":"UNTAGGED","olderThan":"604800s"}},
  {"name":"keep-latest-two","action":{"type":"Keep"},"mostRecentVersions":{"keepCount":2}}
]
JSON
  gcloud artifacts repositories set-cleanup-policies gcf-artifacts \
    --location="${REGION}" \
    --policy=/tmp/mk-ar-cleanup-policy.json \
    --project="${PROJECT_ID}"
  rm -f /tmp/mk-ar-cleanup-policy.json
fi

echo "[6/6] Building and deploying Sovereign Blaze Rules, Indexes & Cloud Functions v2..."
(cd firebase/functions && npm ci && npm run build)
firebase deploy --only firestore:rules,firestore:indexes,storage,functions --config firebase/firebase.json --project "${PROJECT_ID}"

echo ""
echo "=== BOOTSTRAP COMPLETE ==="
echo "NEXT MANUAL OWNER STEPS IN FIREBASE CONSOLE (Required before live traffic):"
echo "  1. Enable Firebase App Check (reCAPTCHA Enterprise, 7-day TTL, ZERO debug tokens)."
echo "  2. Enable Firestore 7-day PITR & Cloud Scheduler daily backup to ${BACKUP_BUCKET}."
echo "  3. Configure 50%/80%/100% Cloud Billing alerts (Reminder: alerts are NOT hard spending caps)."
