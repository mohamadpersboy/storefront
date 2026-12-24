# shellcheck shell=bash
# Test helper. The site runs nginx 1.28 (`http2 on;`). Ubuntu's nginx on CI runners is older than 1.25.1 and only
# knows `listen ... http2`; rewrite rendered TEST files for it. The real image is tested by edge-compose-test.sh.
nginx_http2_compat() { # nginx-binary file...
  local bin="$1" v; shift
  v="$("$bin" -v 2>&1 | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)"
  [ "$(printf '1.25.1\n%s\n' "$v" | sort -V | head -1)" = 1.25.1 ] && return 0
  sed -i -E -e '/^ *http2 on;$/d' -e 's/^( *listen [0-9]+ ssl)/\1 http2/' "$@"
}
