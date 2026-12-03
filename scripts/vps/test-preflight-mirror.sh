#!/usr/bin/env bash
# Offline fixture test of the registry part of preflight.sh: a tiny fake registry (token auth, OCI index, amd64 manifest,
# Range blob download). Proves the parsing logic without any network. Real-registry proof: CI runs preflight against Docker Hub.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/../.." && pwd)"; PORT="${PORT:-18765}"; T="$(mktemp -d)"
cleanup() { [ -n "${SRV:-}" ] && kill "$SRV" 2>/dev/null || true; rm -rf "$T"; }; trap cleanup EXIT
python3 - "$PORT" <<'PY' &
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
PORT = int(sys.argv[1]); BLOB = b"x" * 3_000_000
IDX = {"manifests": [{"digest": "sha256:attest", "platform": {"os": "unknown", "architecture": "unknown"}},
                     {"digest": "sha256:arm", "platform": {"os": "linux", "architecture": "arm64"}},
                     {"digest": "sha256:amd64", "platform": {"os": "linux", "architecture": "amd64"}}]}
MAN = {"layers": [{"digest": "sha256:small", "size": 1000}, {"digest": "sha256:big", "size": len(BLOB)}]}
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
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
OUT="$(PREFLIGHT_OUT="$T/r.txt" bash "$HERE/scripts/vps/preflight.sh" --mirror "127.0.0.1:$PORT" --http 2>&1)"
sec="$(printf '%s\n' "$OUT" | sed -n '/8. IMAGE MIRROR/,/9. SUMMARY/p')"
fail=0
chk() { if printf '%s' "$sec" | grep -qE "$2"; then echo "PASS  $1"; else echo "FAIL  $1"; fail=1; fi; }
chk "401 + WWW-Authenticate discovered"            "HTTP/1.0 401|HTTP/1.1 401"
chk "anonymous token obtained"                      "token: obtained"
chk "manifest digest read from HEAD"                "sha256:index123"
chk "linux/amd64 chosen (not arm64/attestation)"    "linux/amd64 image: 2 layers"
chk "largest layer found (2 MiB)"                   "largest layer 2 MiB"
chk "range download works (HTTP 206, 20 MiB capped)" "http=206 downloaded=3000000B"
exit $fail
