#!/usr/bin/env bash
# Sets up (or updates) the Asena Music relay on a fresh Ubuntu VPS. Run as root:
#   scp vps/relay.js vps/social.js vps/ai.js vps/setup.sh root@SERVER:/root/ && ssh root@SERVER bash /root/setup.sh
set -euo pipefail
DOMAIN="${DOMAIN:-music.asenatools.com}"
# RELAY_HOST: the backup name with no DNS record needed (keep in step with src/config.js)
RELAY_HOST="${RELAY_HOST:-187-127-210-187.sslip.io}"

# firewall: SSH + web only
ufw allow 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw allow 443/udp >/dev/null
ufw --force enable >/dev/null

# SSH: keys only (the hPanel browser terminal still works if a key is ever lost)
cat > /etc/ssh/sshd_config.d/10-asena.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
EOF
sshd -t

# the relay, as its own unprivileged user
id asena >/dev/null 2>&1 || useradd --system --home /opt/asena-relay --shell /usr/sbin/nologin asena
mkdir -p /opt/asena-relay /var/lib/asena-relay
install -m 644 /root/relay.js /opt/asena-relay/relay.js
for f in social.js ai.js; do [ -f /root/$f ] && install -m 644 /root/$f /opt/asena-relay/$f; done
# the app's own files, so friends load them from here: node build/relay-app.js && scp -r dist/relay-app/. root@SERVER:/root/app/
[ -d /root/app ] && mkdir -p /opt/asena-relay/app && cp -r /root/app/. /opt/asena-relay/app/ || true
cd /opt/asena-relay
[ -f package.json ] || echo '{"name":"asena-relay","private":true}' > package.json
[ -d node_modules/ws ] && [ -d node_modules/@anthropic-ai/sdk ] || npm install --silent --no-audit --no-fund ws@8 @anthropic-ai/sdk@1 >/dev/null
chown -R asena:asena /opt/asena-relay /var/lib/asena-relay

cat > /etc/systemd/system/asena-relay.service <<'EOF'
[Unit]
Description=Asena Music relay
After=network-online.target
Wants=network-online.target

[Service]
User=asena
Environment=PORT=8080 DATA=/var/lib/asena-relay NODE_ENV=production
EnvironmentFile=-/etc/asena-relay.env
ExecStart=/usr/bin/node /opt/asena-relay/relay.js
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/asena-relay
PrivateTmp=true
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
EOF

# HTTPS (free certificates, renewed automatically) in front of the relay
cat > /etc/caddy/Caddyfile <<EOF
${DOMAIN}, ${RELAY_HOST} {
	encode zstd gzip
	reverse_proxy 127.0.0.1:8080
}
EOF
caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null

systemctl daemon-reload
systemctl enable --now asena-relay >/dev/null 2>&1
systemctl restart asena-relay
systemctl enable caddy >/dev/null 2>&1
systemctl reload caddy 2>/dev/null || systemctl restart caddy
systemctl reload ssh 2>/dev/null || systemctl reload sshd
sleep 2
systemctl is-active asena-relay caddy
curl -s http://127.0.0.1:8080/_status; echo
ufw status | head -1
