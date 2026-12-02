# Motion team deployment

One DigitalOcean Droplet pulls prebuilt images from `ghcr.io/stuartfarmer/motion`. GitHub runs builds and publishes release channels. SSH access and database credentials stay on the host. Both workspaces start empty.

| Environment | Public URL | Host binding | Compose project | Host state |
| --- | --- | --- | --- | --- |
| Staging | `https://motion-staging.stu.farm` | `127.0.0.1:3001` | `motion-staging` | `/srv/motion/staging` |
| Production | `https://motion.stu.farm` | `127.0.0.1:3000` | `motion-production` | `/srv/motion/production` |

Each project owns its own Docker network, PostgreSQL 18 volume, Redis volume and upload volume. The app runs migrations on startup. PostgreSQL and Redis are reachable only within their project network.

## First deployment

1. Merge the fork's application changes and these workflows into `main` on `StuartFarmer/motion`. Enable GitHub Actions and allow the publishing workflow to write the repository's GHCR package. Protect `main` and restrict the GitHub `production` environment to `main`. Add a required reviewer if you want a second person to approve promotions. CI builds for Linux amd64 by default. For an arm64 server, set the repository variable `MOTION_BUILD_RUNNER` to `ubuntu-24.04-arm` before building.
2. On the team's Ubuntu 24.04 x64 Droplet, allow inbound TCP 80 and 443 to Caddy and TCP 22 from your admin network. Install the packages in your root SSH session.

   ```sh
   apt-get update && apt-get install -y docker.io docker-compose-v2 caddy git curl openssl
   systemctl enable --now docker caddy
   docker compose version
   ```

3. In Namecheap, open **Domain List → Manage** for `stu.farm`, then **Advanced DNS → Host Records**. Set an **A Record** with Host `motion` and Value equal to the Droplet's public IPv4. Set a **CNAME Record** with Host `motion-staging` and Value `motion.stu.farm`. Use **Automatic** TTL for both and save. Caddy handles HTTPS for both hostnames once they resolve to the Droplet and ports 80 and 443 are reachable. [Namecheap host records](https://www.namecheap.com/support/knowledgebase/article.aspx/434/2237/how-do-i-set-up-host-records-for-a-domain/) · [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https/)

   After the deployment changes reach `main`, clone the reviewed code in the root SSH session. On a dedicated Droplet with the stock Caddy site, install the two virtual hosts, reload Caddy and start the pull timers.

   ```sh
   git clone --depth 1 --branch main https://github.com/StuartFarmer/motion.git /opt/motion-src
   cd /opt/motion-src
   caddy validate --config deploy/team/Caddyfile --adapter caddyfile &&
     install -m 0644 deploy/team/Caddyfile /etc/caddy/Caddyfile &&
     systemctl reload caddy &&
     bash deploy/team/install.sh
   systemctl list-timers 'motion@*'
   ```

   If GHCR requires authentication, use `docker login ghcr.io` as root on the Droplet with package read access. Configure mail for team invitations in `/srv/motion/production/mail.env` before the first promotion. Set `MAIL_DRIVER=smtp`, `MAIL_FROM_ADDRESS`, and the `SMTP_*` settings for your provider. Use separate mail settings for staging. [Docmost email configuration](https://docmost.com/docs/self-hosting/configuration)

4. Open **Actions → Team staging**. A push to `main` runs the workflow, or you can run it manually on `main`. The pull timers check every minute. If the first run timed out during DNS or host setup, rerun it once the host and proxy are ready. Verify the digest and the green staging check before promoting.
5. From your laptop, open the SSH tunnel and create the staging owner at `http://localhost:13001/setup/register`. After the first production promotion, create its owner at `http://localhost:13000/setup/register`. Sign in to the respective HTTPS domain for normal use.

   ```sh
   ssh -N -L 13001:127.0.0.1:3001 -L 13000:127.0.0.1:3000 root@DROPLET_IP
   ```

For an existing Linux host with Docker Compose v2.24 or newer, run `sudo bash deploy/team/install.sh` from the reviewed checkout and import the [Caddy sites](Caddyfile) into the host proxy. Rerun the installer for changes to the host scripts or Compose file. It preserves the generated secrets. Existing installations using a different staging domain can keep that domain by matching the Caddy site and GitHub's `MOTION_STAGING_URL` to the stored `APP_URL` in `/srv/motion/staging/.env`.

## Ship a feature

1. Branch from the fork’s `dev` and open a PR back to `dev`. CI builds the fork, runs the database property and UI tests, applies migrations to disposable PostgreSQL, and recreates the app to check that database rows and uploads survive.
2. When `dev` is ready for staging, open a release PR from `dev` to `main`. Merging it runs **Team staging**, which publishes the tested image to GHCR. The host pulls it and records the digest after the readiness check passes. Test the release with staging data.
3. Run **Actions → Promote Motion to production** on `main` and paste the `sha256:…` digest from the successful staging run. GitHub checks that exact digest is live on staging. The host independently checks its staging receipt before starting production. The workflow finishes after the production URL serves that digest and reports healthy database and Redis connections.

Only the app image is promoted. Staging pages, users and uploads stay in staging. Production has a write interruption during the checkpoint and app restart. For large changes to the schema, use additive migrations first and remove old fields in a later release.

## Recovery

Each promotion writes a timestamped directory under `/srv/motion/production/backups` containing a PostgreSQL custom-format dump, an upload archive, a Redis snapshot and, for an existing release, the previous image digest. A `complete` file marks a finished checkpoint. If a checkpoint command fails before migration, the deployment restarts the previous app. A failed app rollout records the digest in `/srv/motion/production/failed` and pauses retries of that digest.

```sh
sudo journalctl -u motion@production.service -n 100
sudo docker logs --tail 100 motion-production-docmost-1
sudo cat /srv/motion/production/current
```

Prefer a forward fix tested on staging. Before retrying a failed digest, inspect the migration logs, resolve the cause, then remove the `failed` marker and start `motion@production.service`. An older app image can run against the current database only if its schema is compatible.

For data recovery, stop the production timer and quiesce writes. Restore the last complete checkpoint to **new volumes** in an isolated recovery project. Restore `docmost.dump` with `pg_restore` into an empty database owned by `docmost`, extract `uploads.tar.gz` at `/app/data/storage` with the app user's ownership, and seed a fresh Redis volume from `redis.rdb` before enabling AOF. Use the matching application digest and original `APP_SECRET`. Check login, records, uploaded files and collaborative edits before directing traffic to the recovered workspace. Restoring to a checkpoint rolls data back to its timestamp.

Keep encrypted, regularly scheduled off-host backups of the database, uploads and environment files. Pre-release checkpoints share a disk with the running services and grow with each release. Monitor free space and prune checkpoints after verifying the off-host copies. [Docmost backup and restore](https://docmost.com/docs/self-hosting/backups)
