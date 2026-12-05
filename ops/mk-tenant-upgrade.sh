#!/usr/bin/env bash
# ==============================================================================
# MK Building Manager — Sovereign Blaze Fleet Upgrade Script (Owner-Run Only)
# ==============================================================================
set -euo pipefail

PROJECT_ID=""
MANIFEST_FILE=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project-id) PROJECT_ID="$2"; shift 2 ;;
    --manifest) MANIFEST_FILE="$2"; shift 2 ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

if [[ -z "${PROJECT_ID}" ]] || [[ ! "${PROJECT_ID}" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]]; then
  echo "ERROR: Exact --project-id is required." >&2
  exit 1
fi

if [[ -n "${MANIFEST_FILE}" ]]; then
  echo "[1/3] Verifying SHA-256 integrity manifest (${MANIFEST_FILE})..."
  sha256sum -c "${MANIFEST_FILE}"
else
  echo "[1/3] Computing local SHA-256 manifest for owner review..."
  sha256sum firebase/firestore.blaze.rules firebase/storage.rules firebase/firestore.indexes.json firebase/functions/src/core/ledgerCore.ts firebase/functions/src/index.ts
fi

read -r -p "Type exact Project ID (${PROJECT_ID}) to deploy rules & functions upgrade: " CONFIRM_ID
if [[ "${CONFIRM_ID}" != "${PROJECT_ID}" ]]; then
  echo "ABORTED: Confirmation mismatch." >&2
  exit 1
fi

echo "[2/3] Building Sovereign Cloud Functions v2..."
(cd firebase/functions && npm ci && npm run build)

echo "[3/3] Deploying pinned Rules, Indexes & Functions to ${PROJECT_ID}..."
firebase deploy --only firestore:rules,firestore:indexes,storage,functions --config firebase/firebase.json --project "${PROJECT_ID}"

echo "Upgrade deployed cleanly. Verify /system/metadata and run read-only Trial Balance check."
