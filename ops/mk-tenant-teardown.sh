#!/usr/bin/env bash
# ==============================================================================
# MK Building Manager — Sovereign Tenant Safe Offboarding & Teardown (Owner-Run)
# ==============================================================================
# Enforces exact Project ID confirmation, zero wildcards, and export-first check.
# ==============================================================================
set -euo pipefail

PROJECT_ID=""
REGION="europe-west3"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project-id) PROJECT_ID="$2"; shift 2 ;;
    --region) REGION="$2"; shift 2 ;;
    *) echo "Unknown argument: $1" >&2; exit 1 ;;
  esac
done

if [[ -z "${PROJECT_ID}" ]] || [[ ! "${PROJECT_ID}" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]]; then
  echo "ERROR: Exact --project-id is required (wildcards strictly forbidden)." >&2
  exit 1
fi

echo "!!! DESTRUCTIVE OWNER TEARDOWN FOR EXACT PROJECT: ${PROJECT_ID} !!!"
echo "PRE-CHECK: Have you exported & SHA-256 verified all Firestore/Storage/CSV/Excel data?"
read -r -p "Type 'EXPORTED-AND-DELETE-${PROJECT_ID}' to proceed: " CONFIRM
if [[ "${CONFIRM}" != "EXPORTED-AND-DELETE-${PROJECT_ID}" ]]; then
  echo "ABORTED: Teardown not confirmed." >&2
  exit 1
fi

echo "[1/4] Deleting Sovereign Cloud Functions in ${PROJECT_ID} (${REGION})..."
for fn in exchangePlatformToken applyAssessmentRun approvePaymentSubmission reversePayment postExpense approvePendingExpense upsertBudgetLine closeFiscalPeriod redeemMemberInvite revokeMemberAccess; do
  gcloud functions delete "${fn}" --gen2 --region="${REGION}" --project="${PROJECT_ID}" --quiet || true
done

echo "[2/4] Deleting MK service accounts inside ${PROJECT_ID}..."
gcloud iam service-accounts delete "mk-tenant-fn-sa@${PROJECT_ID}.iam.gserviceaccount.com" --project="${PROJECT_ID}" --quiet || true
gcloud iam service-accounts delete "mk-tenant-backup-sa@${PROJECT_ID}.iam.gserviceaccount.com" --project="${PROJECT_ID}" --quiet || true

echo "[3/4] Removing gcf-artifacts repository in ${PROJECT_ID} (${REGION})..."
gcloud artifacts repositories delete gcf-artifacts --location="${REGION}" --project="${PROJECT_ID}" --quiet || true

echo "[4/4] Manual final owner actions (safety-gated):"
echo "  1. Verify/delete project buckets explicitly: gcloud storage buckets delete gs://${PROJECT_ID}-mk-backups"
echo "  2. Unlink Cloud Billing from ${PROJECT_ID} in Google Cloud Console."
echo "  3. Delete project: gcloud projects delete ${PROJECT_ID}"
echo "  4. Perform 72-hour post-teardown Cloud Billing audit confirming \$0.00 daily spend."
