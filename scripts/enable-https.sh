#!/usr/bin/env bash
# Bật HTTPS cho kiot-gvg.thceramics.admirable.site (chạy lại khi đổi tên miền; tên phải trỏ về máy chủ):
#   bash scripts/enable-https.sh
# Xin chứng chỉ Let's Encrypt bằng acme.sh (webroot /var/www/acme, tự gia hạn), rồi thay cấu hình nginx tạm (HTTP 503)
# bằng cấu hình HTTPS proxy về cổng 3011. SSH giống scripts/deploy.sh.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DOMAIN=kiot-gvg.thceramics.admirable.site
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
eval "$(grep -E '^SSH_(IP|PORT|USER|PASSWORD)=' "$ROOT/.env" | sed 's/\r$//; s/^/export /')"
RESOLVED=$(nslookup "$DOMAIN" 8.8.8.8 2>/dev/null | awk '/^Address/ {a=$2} END {print a}')
[ "$RESOLVED" = "$SSH_IP" ] || { echo "DNS $DOMAIN đang trỏ về $RESOLVED, chưa phải máy chủ — thêm bản ghi A rồi chạy lại"; exit 1; }
printf '@powershell -NoProfile -Command "[Console]::Out.WriteLine($env:SSH_PASSWORD)"\r\n' > "$W/askpass.cmd"
export SSH_ASKPASS="$(cygpath -w "$W/askpass.cmd")" SSH_ASKPASS_REQUIRE=force DISPLAY=:0
/c/Windows/System32/OpenSSH/ssh.exe -p "$SSH_PORT" -o PreferredAuthentications=password -o PubkeyAuthentication=no -o ConnectTimeout=20 \
  "$SSH_USER@$SSH_IP" "DOMAIN=$DOMAIN bash -s" <<'REMOTE'
set -eu
ACME=/root/.acme.sh/acme.sh; CONF=/etc/nginx/conf.d/$DOMAIN.conf
"$ACME" --issue -d "$DOMAIN" -w /var/www/acme --server letsencrypt || [ $? -eq 2 ]   # 2 = đã có chứng chỉ còn hạn
"$ACME" --install-cert -d "$DOMAIN" --key-file /etc/nginx/ssl/$DOMAIN.key --fullchain-file /etc/nginx/ssl/$DOMAIN.crt --reloadcmd "systemctl reload nginx"
cat > "$CONF" <<NGX
# So ban hang Gom Vu Gia: HTTP only serves ACME challenges and redirects to HTTPS
server {
	listen 80;
	server_name $DOMAIN;
	location /.well-known/acme-challenge/ {
		root /var/www/acme;
	}
	location / {
		return 301 https://$DOMAIN\$request_uri;
	}
}

# So ban hang Gom Vu Gia: HTTPS reverse proxy to the Node app (systemd unit so-ban-hang-vu-gia, 127.0.0.1:3011)
server {
	listen 443 ssl;
	server_name $DOMAIN;

	access_log /var/log/nginx/$DOMAIN.access.log;
	error_log /var/log/nginx/$DOMAIN.error.log;

	# Let's Encrypt certificate, renewed by acme.sh cron (/root/.acme.sh)
	ssl_certificate /etc/nginx/ssl/$DOMAIN.crt;
	ssl_certificate_key /etc/nginx/ssl/$DOMAIN.key;
	ssl_protocols TLSv1.2;
	ssl_prefer_server_ciphers on;
	add_header Strict-Transport-Security "max-age=31536000" always;

	# App accepts request bodies up to 20 MB
	client_max_body_size 25m;

	location / {
		proxy_pass http://127.0.0.1:3011;
		proxy_http_version 1.1;
		proxy_set_header Host \$host;
		proxy_set_header X-Real-IP \$remote_addr;
		proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
		proxy_set_header X-Forwarded-Proto \$scheme;
		proxy_read_timeout 300s;
	}
}
NGX
nginx -t 2>&1 | tail -1 && systemctl reload nginx && echo "Đã bật HTTPS cho $DOMAIN"
REMOTE
curl -fsS "https://$DOMAIN/api/health" && echo " ← https://$DOMAIN"
