#!/usr/bin/env bash
# Reconcile one environment on concepcion from its GHCR channel.
set -euo pipefail
umask 077
target=${1:?expected staging or production}
case "$target" in
  production) export HTTP_PORT=3000 ;;
  staging) export HTTP_PORT=3001 ;;
  *) exit 2 ;;
esac
export ENV_DIR="/srv/motion/$target"
cd "$ENV_DIR"
test -s .env
exec 9>.deploy.lock
flock -w 30 9

repo=ghcr.io/stuartfarmer/motion
digest=$(docker pull "$repo:$target" | awk '$1 == "Digest:" {print $2}')
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
export DOCMOST_IMAGE="$repo@$digest"
mkdir -p releases
export DIGEST_FILE="$ENV_DIR/releases/${digest#sha256:}.txt"
if [[ ! -f "$DIGEST_FILE" ]]; then
  printf '%s\n' "$digest" > "$DIGEST_FILE"
  chmod 644 "$DIGEST_FILE"
fi
compose=(docker compose --env-file "$ENV_DIR/.env" -p "motion-$target" -f /opt/motion/deploy/team/compose.yaml)
if [[ ! -e failed && -f current && $(cat current) == "$digest" ]]; then
  # Docker's restart policy recovers an already deployed release after reboot.
  exit 0
fi
if [[ -f failed && $(cat failed) == "$digest" ]]; then
  echo "Deployment paused after failure; inspect logs and remove $ENV_DIR/failed to retry." >&2
  exit 1
fi
if [[ "$target" == production ]]; then
  test -f "/srv/motion/staging/healthy/${digest#sha256:}" || {
    echo "Production requires a healthy staging deployment of $digest on this host." >&2
    exit 1
  }
fi
"${compose[@]}" up -d --no-recreate --wait --wait-timeout 120 db redis

if [[ "$target" == production ]]; then
  mkdir -p backups
  snapshot=$(mktemp -d "$ENV_DIR/backups/$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
  old=$("${compose[@]}" ps -q docmost)
  if [[ -n "$old" ]]; then "${compose[@]}" stop docmost; fi
  # A checkpoint failure is still before migrations, so the previous app can resume.
  trap 'if [[ -n "$old" ]]; then docker start "$old" >/dev/null; fi' EXIT
  "${compose[@]}" exec -T db pg_dump -U docmost -d docmost -Fc > "$snapshot/docmost.dump"
  "${compose[@]}" exec -T db pg_restore --list < "$snapshot/docmost.dump" > /dev/null
  "${compose[@]}" run --rm --no-deps -T --entrypoint tar docmost -czf - -C /app/data/storage . > "$snapshot/uploads.tar.gz"
  tar -tzf "$snapshot/uploads.tar.gz" > /dev/null
  "${compose[@]}" exec -T redis redis-cli SAVE | grep -Fxq OK
  "${compose[@]}" exec -T redis cat /data/dump.rdb > "$snapshot/redis.rdb"
  if [[ -f current ]]; then cp current "$snapshot/previous-digest"; fi
  touch "$snapshot/complete"
  trap - EXIT
  echo "Pre-release checkpoint: $snapshot"
fi

# Fail closed across retries, including a process interruption during a migration.
printf '%s\n' "$digest" > failed
"${compose[@]}" up -d --no-deps --wait --wait-timeout 240 docmost
test "$(curl --max-time 10 -fsS "http://127.0.0.1:$HTTP_PORT/motion-release.txt")" = "$digest"
mkdir -p healthy
touch "healthy/${digest#sha256:}"
cp failed current.tmp
mv current.tmp current
rm failed
echo "Healthy $target release $digest"
