#!/usr/bin/env bash
# F3 (Phase 9) — static checks of the persistent Next.js image-cache volume. No Docker needed (python3 + PyYAML).
set -uo pipefail
cd "$(dirname "$0")/../.."
PASS=0; FAIL=0
t() { local n="$1"; shift; if "$@" >/dev/null 2>&1; then PASS=$((PASS+1)); echo "PASS  $n"; else FAIL=$((FAIL+1)); echo "FAIL  $n"; fi; }
py() { python3 - "$@"; }
F=docker-compose.prod.yml
t "01 app mounts exactly the image cache and the media directory" py <<'PY'
import yaml;d=yaml.safe_load(open("docker-compose.prod.yml"));v=d["services"]["app"]["volumes"]
assert v==["next_image_cache:/app/.next/cache/images","${STOREFRONT_DIR:-/opt/storefront}/media:/srv/media"],v
PY
t "02 nothing mounts /app/.next, /app/.next/cache, route-cache or server/app" py <<'PY'
import yaml;d=yaml.safe_load(open("docker-compose.prod.yml"))
for n,s in d["services"].items():
    for m in s.get("volumes",[]) or []:
        dst=m.split(":")[1] if isinstance(m,str) else m["target"]
        assert not dst.startswith("/app/.next/server") and dst.rstrip("/") not in ("/app/.next","/app/.next/cache","/app"),(n,dst)
PY
t "03 volume is a named volume with a fixed name (not external, no driver opts)" py <<'PY'
import yaml;d=yaml.safe_load(open("docker-compose.prod.yml"));v=d["volumes"]["next_image_cache"]
assert v=={"name":"storefront_next_image_cache"},v
PY
t "04 init service: root + only CAP_CHOWN, no network, read-only, chown 1001:1001 /cache" py <<'PY'
import yaml;d=yaml.safe_load(open("docker-compose.prod.yml"));s=d["services"]["app-cache-init"]
assert s["user"]=="0:0" and s["cap_drop"]==["ALL"] and s["cap_add"]==["CHOWN"] and s["network_mode"]=="none" and s["read_only"] is True
assert s["entrypoint"]==["chown","1001:1001","/cache"] and s["restart"]=="no" and s["volumes"]==["next_image_cache:/cache"]
assert s["image"]==d["services"]["app"]["image"]
PY
t "05 app waits for the init service to finish successfully" py <<'PY'
import yaml;d=yaml.safe_load(open("docker-compose.prod.yml"))
done={"condition":"service_completed_successfully"}
assert d["services"]["app"]["depends_on"]=={"app-cache-init":done,"app-media-init":done}
PY
t "05b app resolves names through an Iranian DNS server first, with a foreign fallback" py <<'PY'
import yaml;d=yaml.safe_load(open("docker-compose.prod.yml"))
assert d["services"]["app"]["dns"]==["178.22.122.100","1.1.1.1","185.51.200.2"]
PY
t "06 init service has no published ports and no env_file/secrets" py <<'PY'
import yaml;d=yaml.safe_load(open("docker-compose.prod.yml"));s=d["services"]["app-cache-init"]
assert not s.get("ports") and not s.get("env_file") and not s.get("environment")
PY
t "07 deploy/update scripts never remove volumes (down -v, volume rm/prune, system prune)" bash -c "! grep -nE 'down.*(-v|--volumes)|volume (rm|prune)|system prune|compose.* down' scripts/deploy.sh scripts/vps/update.sh"
t "08 deploy.sh still starts only the app service (dependencies come from depends_on)" grep -q 'up -d app' scripts/deploy.sh
t "09 Dockerfile unchanged by F3 (no images dir in the image)" bash -c "! grep -n 'cache/images' Dockerfile"
t "10 app is read-only, has resource limits, and tmpfs only at /tmp and route-cache" py <<'PY'
import yaml;a=yaml.safe_load(open("docker-compose.prod.yml"))["services"]["app"]
assert a["read_only"] is True and [m.split(":")[0] for m in a["tmpfs"]]==["/tmp","/app/.next/server/route-cache"]
assert all("uid=1001,gid=1001" in m and "noexec" in m and "size=" in m for m in a["tmpfs"])
assert (a["mem_limit"],a["memswap_limit"],a["cpus"],a["pids_limit"])==("1536m","1536m","3.0",512)
PY
echo "PASS=$PASS FAIL=$FAIL"; [ "$FAIL" = 0 ]
