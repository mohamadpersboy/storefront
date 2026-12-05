#!/usr/bin/env bash
# Offline fixture test of the registry part of preflight.sh: a tiny fake registry (token auth, OCI index, amd64 manifest,
# Range blob download). Proves the parsing logic without any network. Real-registry proof: CI runs preflight against Docker Hub.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/../.." && pwd)"; PORT="${PORT:-18765}"; T="$(mktemp -d)"
cleanup() { [ -n "${SRV:-}" ] && kill "$SRV" 2>/dev/null || true; rm -rf "$T"; }; trap cleanup EXIT
REQ_LOG="$T/req.log" python3 - "$PORT" <<'PY' &
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
PORT = int(sys.argv[1]); BLOB = b"x" * 3_000_000
IDX = {"manifests": [{"digest": "sha256:attest", "platform": {"os": "unknown", "architecture": "unknown"}},
                     {"digest": "sha256:arm", "platform": {"os": "linux", "architecture": "arm64"}},
                     {"digest": "sha256:amd64", "platform": {"os": "linux", "architecture": "amd64"}}]}
MAN = {"layers": [{"digest": "sha256:small", "size": 1000}, {"digest": "sha256:big", "size": len(BLOB)}]}
import os
REQ_LOG = os.environ.get("REQ_LOG", "")
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def handle_one_request(self):
        super().handle_one_request()
        if REQ_LOG and getattr(self, "path", None): open(REQ_LOG, "a").write(self.command + " " + self.path + (" RANGE" if self.headers.get("Range") else "") + "\n")
    def send(self, code, body=b"", ctype="application/json", extra=()):
        self.send_response(code); self.send_header("Content-Type", ctype); self.send_header("Content-Length", str(len(body)))
        for k, v in extra: self.send_header(k, v)
        self.end_headers(); self.wfile.write(body if self.command != "HEAD" else b"")
    def do_HEAD(self): self.do_GET()
    def do_GET(self):
        p = self.path; auth = self.headers.get("Authorization", "")
        if p == "/v2/": return self.send(401, b"{}", extra=[("WWW-Authenticate", f'Bearer realm="http://127.0.0.1:{PORT}/token",service="fake-registry"')])
        if p.startswith("/token"): return self.send(200, json.dumps({"token": "T0KEN"}).encode())
        if auth != "Bearer T0KEN": return self.send(401, b"{}")
        if p.endswith("/manifests/8.0.4"): return self.send(200, json.dumps(IDX).encode(), "application/vnd.oci.image.index.v1+json", [("Docker-Content-Digest", "sha256:index123")])
        if p.endswith("/manifests/sha256:amd64"): return self.send(200, json.dumps(MAN).encode(), "application/vnd.oci.image.manifest.v1+json")
        if p.endswith("/blobs/sha256:big"):
            r = self.headers.get("Range"); a, b = (0, len(BLOB) - 1)
            if r: a, b = [int(x) for x in r.split("=")[1].split("-")]; b = min(b, len(BLOB) - 1)
            return self.send(206 if r else 200, BLOB[a:b + 1], "application/octet-stream")
        self.send(404, b"{}")
HTTPServer(("127.0.0.1", PORT), H).serve_forever()
PY
SRV=$!; sleep 1
export PREFLIGHT_DIR="$T/priv"; mkdir -m 700 "$T/priv"
run() { PREFLIGHT_DIR="$T/priv" bash "$HERE/scripts/vps/preflight.sh" --mirror "127.0.0.1:$PORT" --http --no-probe "$@" 2>&1; }
sect() { printf '%s\n' "$1" | sed -n '/8. IMAGE MIRROR/,/9. SUMMARY/p'; }
fail=0
chk() { if printf '%s' "$2" | grep -qE "$3"; then echo "PASS  $1"; else echo "FAIL  $1"; fail=1; fi; }

: > "$T/req.log"; OUT1="$(run)"; sec1="$(sect "$OUT1")"
echo "== default run: metadata only =="
chk "401 + WWW-Authenticate discovered"            "$sec1" "HTTP/1.0 401|HTTP/1.1 401"
chk "anonymous pull authorization obtained"       "$sec1" "anonymous pull authorization: obtained"
chk "manifest digest read from HEAD"               "$sec1" "sha256:index123"
chk "linux/amd64 chosen (not arm64/attestation)"   "$sec1" "linux/amd64 image: 2 layers"
chk "largest layer found (2 MiB)"                  "$sec1" "largest layer 2 MiB"
chk "8. layer download is skipped by default"      "$sec1" "layer download speed test: skipped \\(default\\)"
if grep -q '/blobs/' "$T/req.log"; then echo "FAIL  8b. the default run sent a /blobs/ request"; fail=1; else echo "PASS  8b. the default run sent NO /blobs/ request (registry saw: $(wc -l < "$T/req.log") metadata requests)"; fi
if printf '%s' "$OUT1" | grep -q 'SYNTH\|T0KEN'; then echo "FAIL  the auth value was printed"; fail=1; else echo "PASS  the anonymous auth value is never printed"; fi

: > "$T/req.log"; OUT2="$(run --blob-test)"; sec2="$(sect "$OUT2")"
echo "== --blob-test: one ranged layer download, discarded =="
chk "10. range download works (HTTP 206)"          "$sec2" "http=206 downloaded=3000000B"
n="$(grep -c '/blobs/.* RANGE' "$T/req.log")"; [ "$n" = 1 ] && echo "PASS  exactly one ranged blob request was made" || { echo "FAIL  blob requests with Range: $n"; fail=1; }
: > "$T/req.log"; OUT3="$(run --no-mirror)"
chk "--no-mirror skips every registry request"     "$(sect "$OUT3")" "skipped \\(--no-mirror"
[ ! -s "$T/req.log" ] && echo "PASS  --no-mirror: the registry saw zero requests" || { echo "FAIL  --no-mirror still contacted the registry"; fail=1; }
exit $fail
