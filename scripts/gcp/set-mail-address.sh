#!/usr/bin/env bash
# Sets the mailing address printed in the footer of every email the site sends (Canada's anti-spam law
# requires one). Emails stay queued, not sent, until this is set. Run in Cloud Shell, no checkout needed:
#   bash <(curl -fsSL https://raw.githubusercontent.com/DrMikeP/WaterlooRoots/main/scripts/gcp/set-mail-address.sh) "123 Example St, Waterloo, ON N2L 0A0"
set -euo pipefail
PROJECT="${GCLOUD_PROJECT:-waterlooroots}"
ADDRESS="${1:?usage: set-mail-address.sh \"street, city, province, postal code\"}"
BODY="$(python3 -c 'import json,sys; print(json.dumps({"fields":{"postalAddress":{"stringValue":sys.argv[1]}}}))' "$ADDRESS")"
curl -sS --fail-with-body -X PATCH \
  -H "Authorization: Bearer $(gcloud auth print-access-token)" \
  -H "Content-Type: application/json" \
  -d "$BODY" \
  "https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/config/mail" >/dev/null
echo "Mailing address saved. Queued emails go out within 30 minutes."
