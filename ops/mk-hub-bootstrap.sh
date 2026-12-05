#!/usr/bin/env bash
# ==============================================================================
# MK Building Manager — Central Platform Hub Bootstrap Script (Platform Owner Only)
# ==============================================================================
# Deploys the Central Hub project ONLY (Global Auth Directory + Auto-Pairing + PWA Hosting).
# NEVER touches or holds IAM over any customer building's independent Firebase project.
#
# Usage:
#   ./ops/mk-hub-bootstrap.sh \
#     --hub-project-id <EXACT_HUB_PROJECT_ID> \
#     --region europe-west3 \
#     --allowed-origins https://app.mkbuilding.com
# ==============================================================================
set -euo pipefail

HUB_PROJECT_ID=""
REGION="europe-west3"
ALLOWED_ORIGINS="https://app.mkbuilding.com"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --hub-project-id) HUB_PROJECT_ID="$2"; shift 2 ;;
    --region) REGION="$2"; shift 2 ;;
    --allowed-origins) ALLOWED_ORIGINS="$2"; shift 2 ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

if [[ -z "${HUB_PROJECT_ID}" ]] || [[ ! "${HUB_PROJECT_ID}" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]]; then
  echo "ERROR: Valid exact --hub-project-id is required." >&2
  exit 1
fi

echo "================================================================"
echo "  MK Building Manager — Central Platform Hub Bootstrap"
echo "================================================================"
echo "Hub Project ID      : ${HUB_PROJECT_ID}"
echo "Region              : ${REGION}"
echo "Allowed PWA Origins : ${ALLOWED_ORIGINS}"
echo ""

read -r -p "[CONFIRM] Type the exact Hub Project ID (${HUB_PROJECT_ID}) to deploy Platform Hub: " CONFIRM_HUB
if [[ "${CONFIRM_HUB}" != "${HUB_PROJECT_ID}" ]]; then
  echo "ABORTED: Hub Project ID mismatch." >&2
  exit 1
fi

gcloud config set project "${HUB_PROJECT_ID}" >/dev/null

echo "[1/5] Enabling required Hub APIs..."
gcloud services enable \
  firestore.googleapis.com \
  identitytoolkit.googleapis.com \
  firebase.googleapis.com \
  firebaserules.googleapis.com \
  cloudfunctions.googleapis.com \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  firebaseappcheck.googleapis.com \
  recaptchaenterprise.googleapis.com \
  --project="${HUB_PROJECT_ID}"

echo "[2/5] Verifying/creating regional Hub Firestore database (${REGION})..."
gcloud firestore databases describe --database="(default)" --project="${HUB_PROJECT_ID}" >/dev/null 2>&1 || \
  gcloud firestore databases create --database="(default)" --location="${REGION}" --type=firestore-native --project="${HUB_PROJECT_ID}"

echo "[3/5] Building PWA frontend (production bundle)..."
VITE_MK_RUNTIME_MODE="sovereign_blaze" npm run build

echo "[4/5] Building Central Hub Cloud Functions v2..."
(cd firebase-hub/functions && npm ci && npm run build)

echo "[5/5] Deploying Hub Rules, Cloud Functions v2, and PWA Hosting..."
# Generates ephemeral pepper if none set in environment (store safely in Cloud Secret Manager for upgrades)
PEPPER_VALUE="${MK_HUB_PAIRING_PEPPER:-$(openssl rand -hex 32)}"
MK_HUB_PAIRING_PEPPER="${PEPPER_VALUE}" \
ALLOWED_PWA_ORIGINS="${ALLOWED_ORIGINS}" \
MK_HUB_REGION="${REGION}" \
  firebase deploy --only firestore:rules,functions,hosting --config firebase-hub/firebase.json --project "${HUB_PROJECT_ID}"
unset PEPPER_VALUE

echo ""
echo "=== CENTRAL HUB DEPLOYMENT COMPLETE ==="
echo "Your PWA automatically loads /__/firebase/init.json from Firebase Hosting — zero manual keys required."
echo "Remember to enable Email/Password + Google Sign-In and App Check in your Hub Firebase Console."
