#!/usr/bin/env bash
# Adds an email to the admin allowlist (Firestore `admins/<email>`).
# Run in Cloud Shell, signed in as the project owner:
#   scripts/gcp/add-admin.sh someone@example.com
# That person can then sign in at /admin with an emailed link and gets the `admin` claim.
set -euo pipefail
PROJECT="${GCLOUD_PROJECT:-waterlooroots}"
EMAIL="$(echo "${1:?usage: add-admin.sh <email>}" | tr '[:upper:]' '[:lower:]')"
[[ "$EMAIL" =~ ^[^@/[:space:]]+@[^@/[:space:]]+\.[a-z]+$ ]] || { echo "That does not look like an email address" >&2; exit 2; }
ENCODED="${EMAIL//@/%40}"
curl -sS --fail-with-body -X PATCH \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H "Content-Type: application/json" \
  -d "{\"fields\":{\"addedAt\":{\"timestampValue\":\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"}}}" \
  "https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/admins/${ENCODED}" >/dev/null
echo "Added ${EMAIL} as an admin of ${PROJECT}."
