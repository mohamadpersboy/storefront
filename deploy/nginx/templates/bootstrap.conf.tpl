# BOOTSTRAP (HTTP only). No certificate is referenced. Serves ACME and /healthz; everything else is 503.
server {
  listen 8080 default_server;
  server_name _;
  include /etc/nginx/snippets/security-headers.conf;
  error_page 503 /50x.html;
  location ^~ /.well-known/acme-challenge/ { root /var/www/certbot; default_type text/plain; try_files $uri =404; }
  location = /healthz { access_log off; default_type text/plain; return 200 "ok\n"; }
  location = /50x.html { internal; root /usr/share/nginx/html; add_header Retry-After 300 always; include /etc/nginx/snippets/security-headers.conf; }
  location / { return 503; }
}
