#!/usr/bin/env bash
set -euo pipefail
site=${1%/}
digest=${2:?expected digest required}
attempts=${3:-90}
[[ "$site" == https://* && "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]
for ((i=1; i<=attempts; i++)); do
  if [[ $(curl -fsS --max-time 8 "$site/motion-release.txt?t=$(date +%s)") == "$digest" ]] &&
     curl -fsS --max-time 8 "$site/api/health" | jq -e '.status == "ok"' >/dev/null; then
    echo "$site is serving $digest with PostgreSQL and Redis healthy."
    exit 0
  fi
  if (( i < attempts )); then sleep 10; fi
done
echo "Could not verify $digest at $site." >&2
exit 1
