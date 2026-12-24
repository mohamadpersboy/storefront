# Media served from the VPS disk. Rendered only when a media domain is set.
server {
  listen 8080;
  server_name @MEDIA_DOMAIN@;
  location ^~ /.well-known/acme-challenge/ { root /var/www/certbot; default_type text/plain; try_files $uri =404; }
  location / { return 301 https://$host$request_uri; }
}
#TLS-BEGIN
server {
  listen 8443 ssl;
  http2 on;
  server_name @MEDIA_DOMAIN@;
  ssl_certificate /etc/letsencrypt/live/@MEDIA_DOMAIN@/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/@MEDIA_DOMAIN@/privkey.pem;
  include /etc/nginx/snippets/tls.conf;

  root @MEDIA_ROOT@;
  disable_symlinks on;

  # Written by scripts/vps/monitor.sh; missing (404) means that a check fails.
  location = /status {
    limit_except GET { deny all; }
    default_type text/plain;
    include /etc/nginx/snippets/security-headers.conf;
    add_header Cache-Control "no-store";
    alias /etc/nginx/conf.d/status/ok;
  }
  # Only <folder>/<uuid>.webp is public. tmp/ and trash/ are outside this root.
  location ~ "^/[a-z0-9-]+/[a-f0-9-]+\.webp$" {
    limit_except GET { deny all; }
    include /etc/nginx/snippets/security-headers.conf;
    add_header Cache-Control "public, max-age=31536000, immutable";
    try_files $uri =404;
  }
  location / { return 404; }
}
#TLS-END
