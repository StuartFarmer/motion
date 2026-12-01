# Motion team deployment

The Linux host `user@concepcion` pulls images from `ghcr.io/stuartfarmer/motion`. GitHub runs builds and publishes release channels. SSH access and database credentials stay on the host. Both workspaces start empty.

| Environment | Public URL | Host binding | Compose project | Host state |
| --- | --- | --- | --- | --- |
| Staging | `https://staging.motion.stu.farm` | `127.0.0.1:3001` | `motion-staging` | `/srv/motion/staging` |
| Production | `https://motion.stu.farm` | `127.0.0.1:3000` | `motion-production` | `/srv/motion/production` |

Each project owns its own Docker network, PostgreSQL 18 volume, Redis volume and upload volume. The app runs migrations on startup. PostgreSQL and Redis are reachable only within their project network.

## First deployment

1. Merge the fork's application changes and these workflows into `main` on `StuartFarmer/motion`. Enable GitHub Actions and allow the publishing workflow to write the repository's GHCR package. Protect `main` and restrict the GitHub `production` environment to `main`. Add a required reviewer if you want a second person to approve promotions. CI builds for Linux amd64 by default. For an arm64 server, set the repository variable `MOTION_BUILD_RUNNER` to `ubuntu-24.04-arm` before building.
2. On `concepcion`, install Docker Engine with Compose v2.24 or newer, Bash, OpenSSL, curl, flock, and systemd. Check that the two loopback ports are available. Point both DNS names at the team's HTTPS proxy. The supplied [Caddy configuration](Caddyfile) is for Caddy running on the host. Import the site definitions alongside existing sites, validate the resulting Caddy configuration, and reload. An existing proxy can forward the same two names and WebSocket upgrades to the binding in the table. Block public access to `/api/auth/setup` so you can claim the first owner through the SSH tunnel. The workflows read `/api/health` and `/motion-release.txt` over HTTPS.
3. Install the two timers from a reviewed checkout on the host. The installer generates different random signing secrets and database passwords, writes the environment files with mode 0600, and preserves them on subsequent runs. Run it again when deploying changes to the host scripts or Compose file.

   ```sh
   git clone https://github.com/StuartFarmer/motion.git
   cd motion
   sudo bash deploy/team/install.sh
   ```

   The production timer starts the app only after a production channel exists. If GHCR requires authentication, run `sudo docker login ghcr.io` on the host using an account with package read access. Configure mail for team invitations in `/srv/motion/production/mail.env` before the first promotion. Set `MAIL_DRIVER=smtp`, `MAIL_FROM_ADDRESS`, and the `SMTP_*` settings for your provider. Use separate mail settings for staging. [Docmost email configuration](https://docmost.com/docs/self-hosting/configuration)

4. Open **Actions → Team staging**. A push to `main` runs the workflow, or you can run it manually on `main`. The pull timers check every minute. If the first run timed out during DNS or host setup, rerun it once the host and proxy are ready. Verify the digest and the green staging check before promoting.
5. From your laptop, open the SSH tunnel and create the staging owner at `http://localhost:13001/setup/register`. After the first production promotion, create its owner at `http://localhost:13000/setup/register`. Sign in to the respective HTTPS domain for normal use.

   ```sh
   ssh -N -L 13001:127.0.0.1:3001 -L 13000:127.0.0.1:3000 user@concepcion
   ```

If staging uses a different domain, set `STAGING_DOMAIN` when first invoking the installer, update the proxy, and set `MOTION_STAGING_URL` in GitHub repository variables. For an initialized environment, edit its existing `.env` and preserve both generated secrets.

## Ship a feature

1. Open a PR into `main`. CI builds the fork, runs the database property and UI tests, applies migrations to disposable PostgreSQL, and recreates the app to check that database rows and uploads survive.
2. Merge it. **Team staging** publishes the tested image to GHCR. The host pulls it and records the digest after the readiness check passes. Test the feature with staging data.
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
