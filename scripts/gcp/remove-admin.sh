#!/usr/bin/env bash
# Removes an admin: deletes them from the allowlist (Firestore `admins/<email>`), clears their
# `admin` claim and revokes their sessions, so access ends right away.
# Run in Cloud Shell, signed in as the project owner (no checkout needed):
#   curl -fsSL https://raw.githubusercontent.com/DrMikeP/WaterlooRoots/main/scripts/gcp/remove-admin.sh | bash -s -- someone@example.com
set -euo pipefail
PROJECT="${GCLOUD_PROJECT:-waterlooroots}"
EMAIL="$(echo "${1:?usage: remove-admin.sh <email>}" | tr '[:upper:]' '[:lower:]')"
[[ "$EMAIL" =~ ^[^@/[:space:]]+@[^@/[:space:]]+\.[a-z]+$ ]] || { echo "That does not look like an email address" >&2; exit 2; }
TOKEN="$(gcloud auth print-access-token)"
ENCODED="${EMAIL//@/%40}"

# 1. Allowlist: every admin call re-checks this, so it ends access at once.
curl -sS --fail-with-body -X DELETE -H "Authorization: Bearer ${TOKEN}" \
  "https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/admins/${ENCODED}" >/dev/null
echo "Removed ${EMAIL} from the admin list of ${PROJECT}."

# 2. Clear the admin claim and revoke sessions (only if they ever signed in).
API="https://identitytoolkit.googleapis.com/v1/projects/${PROJECT}"
HDR=(-H "Authorization: Bearer ${TOKEN}" -H "x-goog-user-project: ${PROJECT}" -H "Content-Type: application/json")
LOCAL_ID="$(curl -sS "${HDR[@]}" -X POST "${API}/accounts:lookup" -d "{\"email\":[\"${EMAIL}\"]}" | sed -n 's/.*"localId": *"\([^"]*\)".*/\1/p' | head -n1)"
if [[ -n "$LOCAL_ID" ]]; then
  curl -sS --fail-with-body "${HDR[@]}" -X POST "${API}/accounts:update" \
    -d "{\"localId\":\"${LOCAL_ID}\",\"customAttributes\":\"{}\",\"validSince\":\"$(date +%s)\"}" >/dev/null
  echo "Cleared the admin claim and signed ${EMAIL} out everywhere."
else
  echo "${EMAIL} has never signed in, so there is nothing else to clear."
fi
