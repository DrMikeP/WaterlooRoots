#!/usr/bin/env bash
# Stores an API key in Google Secret Manager, so it never passes through chat or your shell history,
# and lets the cloud functions (and the GitHub deploy) use it. Safe to run again to replace a key.
# Run in Cloud Shell, with no checkout needed:
#   bash <(curl -fsSL https://raw.githubusercontent.com/DrMikeP/WaterlooRoots/main/scripts/gcp/set-secret.sh) RESEND_API_KEY
set -euo pipefail
NAME="${1:?usage: set-secret.sh RESEND_API_KEY | ANTHROPIC_API_KEY | LINKEDIN_CLIENT_SECRET}"
case "$NAME" in
  RESEND_API_KEY | ANTHROPIC_API_KEY | LINKEDIN_CLIENT_SECRET) ;;
  *) echo "Unknown secret name: $NAME" >&2; exit 2 ;;
esac
PROJECT="${GCLOUD_PROJECT:-waterlooroots}"
gcloud config set project "$PROJECT" >/dev/null

read -rsp "Paste the value for $NAME (nothing shows as you paste), then press Enter: " VALUE
echo
VALUE="$(printf '%s' "$VALUE" | tr -d '[:space:]')"
[[ -n "$VALUE" ]] || { echo "Nothing was pasted, so nothing was stored." >&2; exit 2; }

gcloud services enable secretmanager.googleapis.com >/dev/null
if gcloud secrets describe "$NAME" >/dev/null 2>&1; then
  printf '%s' "$VALUE" | gcloud secrets versions add "$NAME" --data-file=- >/dev/null
  echo "Added a new version of $NAME."
else
  printf '%s' "$VALUE" | gcloud secrets create "$NAME" --replication-policy=automatic --data-file=- >/dev/null
  echo "Created $NAME."
fi
unset VALUE

# The functions run as the project's default compute account; the GitHub deployer wires secrets to functions.
NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
gcloud secrets add-iam-policy-binding "$NAME" --member="serviceAccount:${NUMBER}-compute@developer.gserviceaccount.com" --role=roles/secretmanager.secretAccessor >/dev/null
gcloud secrets add-iam-policy-binding "$NAME" --member="serviceAccount:github-deployer@${PROJECT}.iam.gserviceaccount.com" --role=roles/secretmanager.admin >/dev/null
echo "Done. $NAME is stored and the functions can read it."
