#!/usr/bin/env bash
# Install the host-side deployment timer from a reviewed checkout.
set -euo pipefail
umask 077
[[ $(id -u) == 0 ]] || { echo "Run this installer with sudo." >&2; exit 1; }
docker info >/dev/null
docker compose version
src=$(cd "$(dirname "$0")" && pwd)
dest=/opt/motion/deploy/team
install -d -m 755 "$dest"
if [[ "$src" != "$dest" ]]; then install -m 644 "$src"/{apply.sh,compose.yaml} "$dest/"; fi
for target in staging production; do
  dir="/srv/motion/$target"
  install -d -m 700 "$dir"
  if [[ ! -e "$dir/.env" ]]; then
    volumes=$(docker volume ls -q --filter "name=^motion-${target}_")
    if [[ -n "$volumes" ]]; then
      echo "Restore $dir/.env for the existing $target volumes before installing." >&2
      exit 1
    fi
    domain=motion.stu.farm
    if [[ "$target" == staging ]]; then domain=${STAGING_DOMAIN:-motion-staging.stu.farm}; fi
    password=$(openssl rand -hex 32)
    secret=$(openssl rand -hex 32)
    temp=$(mktemp "$dir/.env.XXXXXX")
    printf 'APP_URL=https://%s\nAPP_SECRET=%s\nPOSTGRES_PASSWORD=%s\n' "$domain" "$secret" "$password" > "$temp"
    ln "$temp" "$dir/.env"
    rm "$temp"
  fi
done
install -m 644 "$src"/motion@.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now motion@staging.timer motion@production.timer
