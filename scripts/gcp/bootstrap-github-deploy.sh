#!/usr/bin/env bash
# One-time setup: lets GitHub Actions in DrMikeP/WaterlooRoots deploy to the
# waterlooroots Google Cloud / Firebase project using Workload Identity Federation
# (no service-account key files). Safe to run more than once.
#
# Run in Google Cloud Shell:  bash bootstrap-github-deploy.sh
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-waterlooroots}"
GITHUB_REPO="${GITHUB_REPO:-DrMikeP/WaterlooRoots}"
POOL_ID="github"
PROVIDER_ID="github-repo"
SA_NAME="github-deployer"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

echo "==> Using project ${PROJECT_ID}"
gcloud config set project "${PROJECT_ID}" >/dev/null
PROJECT_NUMBER="$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)')"

echo "==> Enabling APIs (this can take a minute)"
gcloud services enable \
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  cloudresourcemanager.googleapis.com serviceusage.googleapis.com \
  firebase.googleapis.com firebasehosting.googleapis.com firebaserules.googleapis.com \
  firestore.googleapis.com firebasestorage.googleapis.com \
  cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com eventarc.googleapis.com pubsub.googleapis.com \
  cloudscheduler.googleapis.com secretmanager.googleapis.com \
  cloudbilling.googleapis.com firebaseextensions.googleapis.com

echo "==> Creating deploy service account"
if ! gcloud iam service-accounts describe "${SA_EMAIL}" >/dev/null 2>&1; then
  gcloud iam service-accounts create "${SA_NAME}" --display-name="GitHub Actions deployer"
fi

echo "==> Granting deploy roles"
# Broad enough for: Hosting, Functions (2nd gen), Firestore/Storage rules and indexes,
# scheduled functions, and secrets references. Tightened later if desired.
for ROLE in \
  roles/firebase.admin \
  roles/cloudfunctions.admin \
  roles/run.admin \
  roles/iam.serviceAccountUser \
  roles/artifactregistry.admin \
  roles/cloudbuild.builds.editor \
  roles/eventarc.admin \
  roles/cloudscheduler.admin \
  roles/secretmanager.viewer \
  roles/serviceusage.serviceUsageConsumer \
  roles/datastore.indexAdmin \
  roles/firebaseextensions.viewer
do
  gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
    --member="serviceAccount:${SA_EMAIL}" --role="${ROLE}" \
    --condition=None --quiet >/dev/null
done

echo "==> Creating Workload Identity pool and GitHub provider"
if ! gcloud iam workload-identity-pools describe "${POOL_ID}" --location=global >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "${POOL_ID}" \
    --location=global --display-name="GitHub Actions"
fi
if ! gcloud iam workload-identity-pools providers describe "${PROVIDER_ID}" \
     --location=global --workload-identity-pool="${POOL_ID}" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers create-oidc "${PROVIDER_ID}" \
    --location=global --workload-identity-pool="${POOL_ID}" \
    --display-name="WaterlooRoots repo" \
    --issuer-uri="https://token.actions.githubusercontent.com" \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
    --attribute-condition="assertion.repository=='${GITHUB_REPO}'"
fi

echo "==> Allowing only ${GITHUB_REPO} to act as the deploy account"
# A just-created service account can take a minute to become visible to IAM, which shows up
# as PERMISSION_DENIED "(or it may not exist)". Retry for up to ~3 minutes.
for attempt in $(seq 1 12); do
  if gcloud iam service-accounts add-iam-policy-binding "${SA_EMAIL}" \
       --role="roles/iam.workloadIdentityUser" \
       --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/attribute.repository/${GITHUB_REPO}" \
       --quiet >/dev/null 2>/tmp/wif-binding.err; then
    break
  fi
  if [ "${attempt}" -eq 12 ]; then
    cat /tmp/wif-binding.err >&2
    echo "Still failing after 3 minutes. Re-run this script in a few minutes; it is safe to run again." >&2
    exit 1
  fi
  echo "    service account not ready yet, retrying in 15s (${attempt}/12)"
  sleep 15
done

echo
echo "Done. Send these two lines back in the project thread:"
echo "GCP_WIF_PROVIDER=projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/providers/${PROVIDER_ID}"
echo "GCP_DEPLOY_SA=${SA_EMAIL}"
