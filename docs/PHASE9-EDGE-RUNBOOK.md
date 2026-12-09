# Phase 9 Runbook — Nginx, SSL, Monitoring

Status: code and tests ready on `docker-migration`. Nothing from this runbook was run on the VPS yet (NOT VERIFIED on the VPS).
Rule: run ONE step, paste the output, wait for approval. Every step has a success rule and a stop rule.

## 1. Final architecture

```
Internet --80/443--> [storefront-nginx]  --http://app:3000--> [storefront-app] --db network--> [storefront-mongo]
                      (network: default)        (default + storefront_db)        (storefront_db only, no ports)
host 127.0.0.1:3000 --> storefront-app   (kept for update.sh health check, cron and warm-up)
media.saghatchi.ir  --> ParsPack (not on this VPS, not proxied)
```

* Image: `nginxinc/nginx-unprivileged:1.28-alpine` (uid 101, listens 8080/8443, published as 80/443). `read_only`, `cap_drop: ALL`, `no-new-privileges`, tmpfs `/tmp`, volume only for the proxy cache.
* No host network, no Docker socket anywhere. Nginx is NOT on `storefront_db`, so it cannot reach MongoDB.
* Nginx reaches the app by service name (`app:3000`) with Docker DNS (`resolver 127.0.0.11`). A recreated app container (new IP) works without an nginx reload.
* Reason for not using `127.0.0.1:3000` from nginx: a container cannot reach the host loopback without host networking.
* `nginx` and `certbot` are in the Compose profile `edge`. `deploy.sh` and `update.sh` run `up -d app` only, so they never start or touch nginx.
* **Docker ports bypass UFW.** `docker compose up nginx` publishes host ports 80/443 even if UFW denies them. So "start nginx" IS "open the ports". UFW rules are still added (step 9) for clarity and for the day Docker is not the publisher.
* Certbot: one-shot container (uid 101), webroot method, no Docker socket. Renewal is a host systemd timer that runs the certbot container and then `nginx -t && nginx -s reload` only if a certificate changed.
* Cron and warm-up are NOT public: `/api/v1/cron/*` and `/api/internal/*` return 404 at the edge (they run inside the container).

## 2. Files and folders

In Git (`/opt/storefront/repo`):

| Path | Purpose |
|---|---|
| `docker-compose.prod.yml` | `app` + profile `edge`: `nginx`, `certbot` |
| `deploy/nginx/nginx.conf`, `snippets/*`, `html/50x.html` | main config, proxy/TLS/header snippets, error page |
| `deploy/nginx/templates/{bootstrap,production}.conf.tpl` | site config templates |
| `scripts/vps/nginx-render.sh` | renders a template into `conf.d/default.conf` + `hsts.inc` |
| `scripts/vps/edge.sh` | `preflight`, `setup`, `mode`, `up`, `status` |
| `scripts/vps/cert-issue.sh`, `cert-renew.sh` | first certificate, renewal |
| `scripts/vps/monitor.sh`, `install-edge-timers.sh` | monitor and timers |
| `deploy/systemd/storefront-{monitor,cert-renew}.{service,timer}` | units |
| `deploy/alert-hook.example.sh` | example alert hook (journal only by default) |

Outside Git (`/opt/storefront`):

| Path | Mode / owner | Content |
|---|---|---|
| `.env.production` | 0600 root | app secrets |
| `edge.env` | 0600 root | `DOMAIN`, `EXTRA_NAMES`, `CERTBOT_EMAIL`, `HSTS_MAX_AGE`, `EDGE_MODE`, optional image overrides (not secret) |
| `nginx/conf.d/` | root | rendered `default.conf`, `hsts.inc` |
| `letsencrypt/` | 0700 uid 101 | certificates and **private keys** (never in Git, never copy to chat) |
| `acme-webroot/`, `letsencrypt-lib/`, `letsencrypt-logs/` | uid 101 | ACME challenge files, certbot state, certbot logs |
| `secrets/alert.env` | 0600 root | SMS API key for the alert hook (optional) |
| `alert-hook.sh` | 0750 root | alert hook (copy of the example) |
| `state/monitor/` | root | monitor counters |
| `state/current` | root | app image tag written by `deploy.sh`; `edge.sh up`, `cert-issue.sh` and `cert-renew.sh` read it because the compose file requires `IMAGE_TAG` for every command (they stop with a clear error if it is missing or invalid) |

## 3. Decisions you must make before step 5

1. **Test name (decided: `staging.saghatchi.ir`).** The domain `saghatchi.ir` still points to nic.ir DNS. A certificate needs the name to resolve to this VPS (`185.165.28.58`). Default proposal: create ONE new record `staging.saghatchi.ir  A  185.165.28.58` at nic.ir and set `DOMAIN=staging.saghatchi.ir`, `EXTRA_NAMES=` (empty) in `edge.env` for the Phase 9 exercise. The apex and `www` DNS stay unchanged until Phase 14.
2. **Certbot e-mail (decided: `Persboy.dev@gmail.com`).**
3. **Alert channel (decided: journal only for now).** SMS needs sms.ir key, line and mobile numbers, and costs money. Until you approve and fill `secrets/alert.env`, alerts go to the journal only.
4. `NEXT_PUBLIC_APP_URL` is baked into the image at build time (now `http://185.165.28.58:3000`). Before real use it must become the final `https://` URL and the image must be rebuilt.

## 4. Steps on the VPS

### Step 1 — Read-only inspection
Nothing is changed: no `git pull`, no file, no service. Run the inspection block given in the chat (repo HEAD, `state/current`, docker, containers, network, listeners on 80/443, ufw, edge files, DNS of `staging.saghatchi.ir`, disk/RAM).
* Success: `storefront-app` and `storefront-mongo` healthy; nothing listens on 80/443; `/opt/storefront/state/current` exists.
* Stop: any of those is missing or unhealthy.

### Step 1b — Update the repo clone (only after you approve step 1)
`cd /opt/storefront/repo && sudo git pull --ff-only origin docker-migration`, then `sudo bash scripts/vps/edge.sh preflight` (read-only: parses `edge.env`, never executes it; DNS check for the test name; shows ufw only with sudo).

### Step 2 — Prepare directories and bootstrap config (nothing starts)
`sudo bash scripts/vps/edge.sh setup`, `edge.env` is created with the Phase 9 defaults: `DOMAIN=staging.saghatchi.ir`, `EXTRA_NAMES=` (empty), `CERTBOT_EMAIL=Persboy.dev@gmail.com`, `HSTS_MAX_AGE=0`, alerts journal-only. An existing `edge.env` is never overwritten.
* Success: files exist; `nginx/conf.d/default.conf` is the bootstrap config; no new container.
* Stop: any error. Nothing was started, so nothing to undo.

### Step 3 — Pull images through the mirror, test config (no ports)
Set mirror names in `edge.env` (`NGINX_IMAGE=docker.arvancloud.ir/nginxinc/nginx-unprivileged:1.28-alpine`, `CERTBOT_IMAGE=docker.arvancloud.ir/certbot/certbot:v3.3.0`), then
`sudo docker compose -p storefront -f docker-compose.prod.yml --env-file /opt/storefront/edge.env --profile edge pull nginx certbot`.
Write the digests that `docker image inspect --format '{{index .RepoDigests 0}}' <image>` prints into `edge.env` (pin by digest). Never type a digest by hand.
* Success: both images pulled. Stop: pull fails (Docker Hub is blocked from Iran; use the mirror).

### Step 4 — Start nginx in BOOTSTRAP mode (this opens port 80)
Only after you approve step 1–3 output: `sudo bash scripts/vps/edge.sh up`, then `sudo ufw allow 80/tcp`.
* Success: `edge.sh status` shows `healthy`; `curl -i http://127.0.0.1/healthz` → 200; `curl -i http://127.0.0.1/` → 503.
* Stop/rollback: `sudo docker compose -p storefront -f docker-compose.prod.yml --env-file /opt/storefront/edge.env --profile edge stop nginx` and `sudo ufw delete allow 80/tcp`.

### Step 5 — Certificate, STAGING first
Needs: DNS of every name → `185.165.28.58`, check `getent hosts <domain>`.
`sudo bash scripts/vps/cert-issue.sh --staging`
* Success: "Successfully received certificate". Stop: any ACME error (read the message; do not retry more than 3 times: Let's Encrypt has rate limits).
Then delete the staging lineage so the real one can replace it: `sudo rm -rf /opt/storefront/letsencrypt/{live,archive,renewal}/<domain>` (**destructive but only staging test files; confirm the domain in the path**).

### Step 6 — Real certificate
`sudo bash scripts/vps/cert-issue.sh` — Success: file `/opt/storefront/letsencrypt/live/<domain>/fullchain.pem` exists.

### Step 7 — HTTPS mode (opens port 443)
`sudo ufw allow 443/tcp` then `sudo bash scripts/vps/edge.sh mode production`
* The script tests the config inside the container and reloads; on failure it restores the previous config.
* Success: `curl -I https://<domain>/api/health` → 200 with HTTP/2; `http://<domain>/` → 301 to https.
* Rollback: `sudo bash scripts/vps/edge.sh mode bootstrap`.

### Step 8 — HSTS (only after HTTPS is proven in a browser)
Set `HSTS_MAX_AGE=300` in `edge.env`, run `edge.sh mode production`, check the header. Raise to `86400`, later `31536000`. Do not add `includeSubDomains` or `preload` without a decision (media/other subdomains).

### Step 9 — Renewal timer
`sudo bash scripts/vps/install-edge-timers.sh cert-renew`, then run once by hand: `sudo bash scripts/vps/cert-renew.sh` — Success: "no certificate was due for renewal".

### Step 10 — Monitoring
`sudo bash scripts/vps/install-edge-timers.sh monitor`; test: `sudo bash scripts/vps/monitor.sh --once`.
Optional alert hook: `sudo install -m 0750 deploy/alert-hook.example.sh /opt/storefront/alert-hook.sh`. SMS stays off until you create `secrets/alert.env` with `ALERT_SMS_ENABLE=1`.
Resource use: one run = bash + 5–8 short commands per minute. Measure on the VPS with `systemd-analyze` / `journalctl -u storefront-monitor` (NOT VERIFIED).
Outside check (the monitor cannot see a dead VPS): use an external uptime service on `https://<domain>/api/health`.

## 5. Health, logs, restart, rollback

* Health: `/healthz` (nginx), `/api/health` (liveness), `/api/ready` (DB). `docker ps`, `edge.sh status`, `monitor.sh --once`.
* Logs: `docker logs --tail 100 storefront-nginx` (access log has the path without query string, no cookies, no Authorization). Rotation: json-file 10 MB × 3. Alerts: `journalctl -t storefront-monitor -t storefront-alert`.
* Restart nginx: `docker compose -p storefront -f docker-compose.prod.yml --env-file /opt/storefront/edge.env --profile edge restart nginx`.
* Reload after a config change: `sudo bash scripts/vps/edge.sh mode production` (tests first).
* Rollback of the whole edge: `stop nginx`, `ufw delete allow 80/tcp 443/tcp`. App, Mongo and cron are not affected.

## 6. Secrets

Real secrets live only in `/opt/storefront/.env.production`, `secrets/alert.env` and the certificate private keys. Rotation: edit the file, recreate the app container (`update.sh`); certificate keys rotate with each renewal. Never paste a secret in chat; paste only the output of the commands above.

## 7. Troubleshooting

| Symptom | Check |
|---|---|
| 502 page | `docker ps` (app healthy?), `docker logs storefront-app`; nginx resolves `app` on the `default` network |
| certbot "connection refused/timeout" | port 80 open in UFW and at the provider firewall; DNS points here; nginx in bootstrap mode |
| certbot 403/404 on challenge | `acme-webroot` owner uid 101; `edge.sh status` |
| nginx restarts at boot | certificate missing while `EDGE_MODE=production`; run `edge.sh mode bootstrap` |
| 429 for normal users | CGNAT: raise `rate`/`burst` in `deploy/nginx/nginx.conf` and the template, rerun tests |
| 413 on upload | file larger than 10 MiB (app cap); nginx value 10304k equals the app cap |
| renewal failed alert | `journalctl -u storefront-cert-renew -n 50`; run `cert-renew.sh` by hand |

## 8. Known limits and open items

* Media cache: `media.saghatchi.ir` is served by ParsPack directly. Caching it on this VPS would need DNS/architecture change (proxy to ParsPack over HTTP). Not done on purpose.
* Per-IP OTP limit in the app (D3) is not implemented; nginx limits it per IP at the edge (20/min, burst 20).
* No Content-Security-Policy yet (planned for the Phase 12 header review).
* Real issuance/renewal, real alerts and nginx image behaviour on the VPS are NOT VERIFIED until you run the steps.
