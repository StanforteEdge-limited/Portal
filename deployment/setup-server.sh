#!/usr/bin/env bash
#
# One-time (and idempotent) server bootstrap for StanforteEdge Portal.
#
# What it does:
#   1. Checks whether default Docker loopback ports (web: 3200, api: 8200) are free.
#      - Ignores ports already owned by Portal's own Docker containers.
#      - Avoids ports bound by live sockets (ss/netstat), other Docker containers,
#        or upstream proxy_pass targets in other host Nginx configs.
#      - Automatically picks the next available ports if occupied.
#   2. Auto-detects Virtualmin per-IP `listen <IP>:80` / `:443` mode if present.
#   3. Saves the chosen ports into `<deploy_home>/portal/.ports.env` and `.env`
#      so `docker-compose.production.yml` and future GitHub Actions deploys keep them.
#   4. Renders `/etc/nginx/conf.d/stanforteedge.conf` with those exact ports
#      (issuing a Let's Encrypt HTTP-01 certificate unless --skip-ssl is passed),
#      validates `nginx -t`, and reloads Nginx safely.
#
# Usage:
#   sudo bash deployment/setup-server.sh
#   sudo bash deployment/setup-server.sh --skip-ssl          # configure ports + HTTP/existing certs without running certbot
#   sudo DEPLOY_USER=ubuntu bash deployment/setup-server.sh  # explicit SSH deploy user
#
set -euo pipefail

SKIP_SSL="false"
for arg in "$@"; do
  case "$arg" in
    --skip-ssl) SKIP_SSL="true" ;;
    -h|--help)
      sed -n '2,23p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NGINX_TEMPLATE="${SCRIPT_DIR}/nginx/stanforteedge.conf"

DEPLOY_USER="${DEPLOY_USER:-${SUDO_USER:-$(id -un)}}"
DEPLOY_HOME="$(getent passwd "$DEPLOY_USER" 2>/dev/null | cut -d: -f6 || true)"
if [ -z "$DEPLOY_HOME" ]; then
  DEPLOY_HOME="$HOME"
fi
DEPLOYMENT_DIR="${DEPLOYMENT_DIR:-${DEPLOY_HOME}/portal}"
PORTS_FILE="${DEPLOYMENT_DIR}/.ports.env"
ENV_FILE="${DEPLOYMENT_DIR}/.env"

PREFERRED_WEB_PORT="${FRONTEND_HOST_PORT:-3200}"
PREFERRED_API_PORT="${BACKEND_HOST_PORT:-8200}"
WEBROOT="/var/www/stanforteedge-webroot"
NGINX_CONF="/etc/nginx/conf.d/stanforteedge.conf"

# Read deployment settings without sourcing arbitrary shell code from .env.
read_env_value() {
  local key="$1"
  [ -f "$ENV_FILE" ] || return 0
  awk -v key="$key" '
    {
      line = $0
      sub(/^[ \t]*/, "", line)
      sub(/^export[ \t]+/, "", line)
      separator = index(line, "=")
      if (!separator || substr(line, 1, separator - 1) != key) next
      value = substr(line, separator + 1)
      sub(/[ \t]+#.*/, "", value)
      sub(/^[ \t]+/, "", value)
      sub(/[ \t]+$/, "", value)
      if (substr(value, 1, 1) == "\"" && substr(value, length(value), 1) == "\"") {
        value = substr(value, 2, length(value) - 2)
      } else if (substr(value, 1, 1) == "\047" && substr(value, length(value), 1) == "\047") {
        value = substr(value, 2, length(value) - 2)
      }
      result = value
    }
    END { print result }
  ' "$ENV_FILE"
}

DOMAIN_NAME="${DOMAIN_NAME:-$(read_env_value DOMAIN_NAME)}"
DOMAIN_NAME="${DOMAIN_NAME:-stanforteedge.com}"
API_DOMAIN_NAME="${API_DOMAIN_NAME:-$(read_env_value API_DOMAIN_NAME)}"
API_DOMAIN_NAME="${API_DOMAIN_NAME:-api.${DOMAIN_NAME}}"
EMAIL="${LETSENCRYPT_EMAIL:-$(read_env_value LETSENCRYPT_EMAIL)}"
EMAIL="${EMAIL:-support@${DOMAIN_NAME}}"

# Load previously locked ports if re-running
if [ -f "$PORTS_FILE" ]; then
  # shellcheck disable=SC1090
  . "$PORTS_FILE"
  PREFERRED_WEB_PORT="${FRONTEND_HOST_PORT:-$PREFERRED_WEB_PORT}"
  PREFERRED_API_PORT="${BACKEND_HOST_PORT:-$PREFERRED_API_PORT}"
fi

# Check if a host port is already owned by Portal's own compose service (`web` or `api`)
is_owned_by_portal_service() {
  local service_name="$1"
  local port="$2"
  if ! command -v docker >/dev/null 2>&1; then
    return 1
  fi
  local ports_out
  ports_out="$(docker ps \
    --filter "label=com.docker.compose.project=portal" \
    --filter "label=com.docker.compose.service=${service_name}" \
    --format '{{.Ports}}' 2>/dev/null || true)"
  if printf '%s\n' "$ports_out" | grep -Eq "(127\.0\.0\.1|0\.0\.0\.0|::):${port}->"; then
    return 0
  fi
  return 1
}

# Check if a TCP port is in use by any socket, container, or other nginx vhost
is_port_in_use() {
  local port="$1"
  local service_name="${2:-}"

  # Allow Portal's own running container to keep its assigned port
  if [ -n "$service_name" ] && is_owned_by_portal_service "$service_name" "$port"; then
    return 1
  fi

  # 1. Active listening TCP sockets
  if command -v ss >/dev/null 2>&1; then
    if ss -ltnH 2>/dev/null | awk '{print $4}' | grep -Eq "(^|:)${port}$"; then
      return 0
    fi
  elif command -v netstat >/dev/null 2>&1; then
    if netstat -ltn 2>/dev/null | awk '{print $4}' | grep -Eq "(^|:)${port}$"; then
      return 0
    fi
  elif command -v lsof >/dev/null 2>&1; then
    if lsof -nP -iTCP:"${port}" -sTCP:LISTEN >/dev/null 2>&1; then
      return 0
    fi
  fi

  # 2. Other running/stopped Docker containers publishing that host port
  if command -v docker >/dev/null 2>&1; then
    if docker ps -a --format '{{.Names}} {{.Ports}}' 2>/dev/null \
      | grep -v '^portal-' \
      | grep -Eq "(127\.0\.0\.1|0\.0\.0\.0|::):${port}->"; then
      return 0
    fi
  fi

  # 3. Other host nginx vhosts referencing 127.0.0.1:<port> or localhost:<port>
  for dir in /etc/nginx/conf.d /etc/nginx/sites-enabled; do
    if [ -d "$dir" ]; then
      if grep -RqsE "(127\.0\.0\.1|localhost):${port}([^0-9]|$)" "$dir" \
        --exclude="stanforteedge.conf" 2>/dev/null; then
        return 0
      fi
    fi
  done

  return 1
}

find_available_port() {
  local start_port="$1"
  local service_name="$2"
  local exclude_port="${3:-0}"
  local candidate="$start_port"
  local max_port=$((start_port + 200))

  while [ "$candidate" -le "$max_port" ]; do
    if [ "$candidate" -ne "$exclude_port" ] && ! is_port_in_use "$candidate" "$service_name"; then
      printf '%s' "$candidate"
      return 0
    fi
    candidate=$((candidate + 1))
  done

  echo "error: could not find a free port in range ${start_port}-${max_port} for ${service_name}" >&2
  exit 1
}

upsert_env_var() {
  local file="$1"
  local key="$2"
  local val="$3"
  touch "$file"
  if grep -q "^${key}=" "$file"; then
    sed -i "s|^${key}=.*|${key}=${val}|" "$file"
  else
    printf '%s=%s\n' "$key" "$val" >> "$file"
  fi
}

echo "==> 1/4 Checking available loopback ports for Docker services"
CHOSEN_WEB_PORT="$(find_available_port "$PREFERRED_WEB_PORT" "web" 0)"
CHOSEN_API_PORT="$(find_available_port "$PREFERRED_API_PORT" "api" "$CHOSEN_WEB_PORT")"

if [ "$CHOSEN_WEB_PORT" != "$PREFERRED_WEB_PORT" ]; then
  echo "    Port ${PREFERRED_WEB_PORT} is busy -> selected free web port: ${CHOSEN_WEB_PORT}"
else
  echo "    Web port ${CHOSEN_WEB_PORT} is available"
fi

if [ "$CHOSEN_API_PORT" != "$PREFERRED_API_PORT" ]; then
  echo "    Port ${PREFERRED_API_PORT} is busy -> selected free API port: ${CHOSEN_API_PORT}"
else
  echo "    API port ${CHOSEN_API_PORT} is available"
fi

# Auto-detect Virtualmin per-IP nginx listen address if SERVER_LISTEN_IP is not already set
DETECTED_LISTEN_IP="${SERVER_LISTEN_IP:-}"
if [ -z "$DETECTED_LISTEN_IP" ] && [ -d /etc/nginx/conf.d ]; then
  DETECTED_LISTEN_IP="$(grep -RhoE 'listen [0-9]+\.[0-9]+\.[0-9]+\.[0-9]+:80' /etc/nginx/conf.d /etc/nginx/sites-enabled 2>/dev/null \
    | head -n1 | awk '{print $2}' | cut -d: -f1 || true)"
  if [ -n "$DETECTED_LISTEN_IP" ]; then
    echo "    Auto-detected per-IP Nginx listen address: ${DETECTED_LISTEN_IP}"
  fi
fi

echo "==> 2/4 Saving port configuration to ${DEPLOYMENT_DIR}"
mkdir -p "$DEPLOYMENT_DIR"
cat > "$PORTS_FILE" <<EOF
FRONTEND_HOST_PORT=${CHOSEN_WEB_PORT}
BACKEND_HOST_PORT=${CHOSEN_API_PORT}
SERVER_LISTEN_IP=${DETECTED_LISTEN_IP}
EOF
chmod 600 "$PORTS_FILE"

upsert_env_var "$ENV_FILE" "FRONTEND_HOST_PORT" "$CHOSEN_WEB_PORT"
upsert_env_var "$ENV_FILE" "BACKEND_HOST_PORT" "$CHOSEN_API_PORT"
if [ -n "$DETECTED_LISTEN_IP" ]; then
  upsert_env_var "$ENV_FILE" "SERVER_LISTEN_IP" "$DETECTED_LISTEN_IP"
fi
chmod 600 "$ENV_FILE"

if id "$DEPLOY_USER" >/dev/null 2>&1; then
  chown -R "${DEPLOY_USER}:${DEPLOY_USER}" "$DEPLOYMENT_DIR"
fi

# Configure Nginx if running as root (or passwordless sudo) and nginx is installed
if ! command -v nginx >/dev/null 2>&1; then
  echo "==> 3/4 Nginx not installed on this machine; skipping host Nginx setup."
  echo "DONE. Saved FRONTEND_HOST_PORT=${CHOSEN_WEB_PORT}, BACKEND_HOST_PORT=${CHOSEN_API_PORT} in ${PORTS_FILE}."
  exit 0
fi

if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
elif sudo -n true 2>/dev/null; then
  SUDO="sudo"
else
  echo "error: configuring /etc/nginx requires root (re-run with: sudo bash $0)" >&2
  exit 1
fi

if [ ! -f "$NGINX_TEMPLATE" ]; then
  echo "error: Nginx template not found at ${NGINX_TEMPLATE}" >&2
  exit 1
fi

LISTEN_PREFIX="${DETECTED_LISTEN_IP:+${DETECTED_LISTEN_IP}:}"
CERT_CHAIN="/etc/letsencrypt/live/${DOMAIN_NAME}/fullchain.pem"

certificate_covers_required_hosts() {
  [ -f "$CERT_CHAIN" ] \
    && command -v openssl >/dev/null 2>&1 \
    && openssl x509 -in "$CERT_CHAIN" -noout -checkhost "$DOMAIN_NAME" >/dev/null 2>&1 \
    && openssl x509 -in "$CERT_CHAIN" -noout -checkhost "www.${DOMAIN_NAME}" >/dev/null 2>&1 \
    && openssl x509 -in "$CERT_CHAIN" -noout -checkhost "$API_DOMAIN_NAME" >/dev/null 2>&1
}

install_http_vhost() {
  local rendered_http backup
  rendered_http="$(mktemp)"
  backup="$(mktemp)"
  cat > "$rendered_http" <<EOF
map \$http_upgrade \$portal_connection_upgrade {
    default upgrade;
    ''      close;
}
server {
    listen ${LISTEN_PREFIX}80;
    server_name ${API_DOMAIN_NAME};
    location /.well-known/acme-challenge/ { root ${WEBROOT}; }
    location / {
        proxy_pass http://127.0.0.1:${CHOSEN_API_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$portal_connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
server {
    listen ${LISTEN_PREFIX}80;
    server_name ${DOMAIN_NAME} www.${DOMAIN_NAME};
    location /.well-known/acme-challenge/ { root ${WEBROOT}; }
    location /v1/ {
        proxy_pass http://127.0.0.1:${CHOSEN_API_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$portal_connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
    location /socket.io/ {
        proxy_pass http://127.0.0.1:${CHOSEN_API_PORT};
        proxy_buffering off;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$portal_connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
    location / {
        proxy_pass http://127.0.0.1:${CHOSEN_WEB_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$portal_connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF
  if [ -f "$NGINX_CONF" ]; then $SUDO cp -p "$NGINX_CONF" "$backup"; fi
  $SUDO install -m 0644 "$rendered_http" "$NGINX_CONF"
  if $SUDO nginx -t; then
    $SUDO systemctl reload nginx 2>/dev/null || $SUDO nginx -s reload
  else
    if [ -s "$backup" ]; then $SUDO cp -p "$backup" "$NGINX_CONF"; else $SUDO rm -f "$NGINX_CONF"; fi
    rm -f "$backup" "$rendered_http"
    echo "error: nginx -t failed; rolled back ${NGINX_CONF}" >&2
    return 1
  fi
  rm -f "$backup" "$rendered_http"
}

echo "==> 3/4 Preparing ACME webroot & TLS certificates"
$SUDO mkdir -p "${WEBROOT}/.well-known/acme-challenge"
$SUDO chown -R www-data:www-data "${WEBROOT}" 2>/dev/null || true

if [ "$SKIP_SSL" = "false" ] && ! certificate_covers_required_hosts; then
  install_http_vhost
  if command -v certbot >/dev/null 2>&1; then
    echo "    Issuing/renewing TLS certificate for ${DOMAIN_NAME}, www.${DOMAIN_NAME}, and ${API_DOMAIN_NAME} via HTTP-01..."
    $SUDO certbot certonly --webroot -w "$WEBROOT" \
      --cert-name "${DOMAIN_NAME}" --expand \
      -d "${DOMAIN_NAME}" -d "www.${DOMAIN_NAME}" -d "${API_DOMAIN_NAME}" \
      --non-interactive --agree-tos -m "${EMAIL}" --keep-until-expiring
  else
    echo "error: certbot is required to issue the TLS certificate." >&2
    exit 1
  fi
fi

if [ "$SKIP_SSL" = "false" ] && ! certificate_covers_required_hosts; then
  echo "error: the certificate at ${CERT_CHAIN} does not cover ${DOMAIN_NAME}, www.${DOMAIN_NAME}, and ${API_DOMAIN_NAME}; refusing to install an invalid TLS vhost." >&2
  exit 1
fi

echo "==> 4/4 Rendering ${NGINX_CONF} (web -> 127.0.0.1:${CHOSEN_WEB_PORT}, api -> 127.0.0.1:${CHOSEN_API_PORT})"
rendered="$(mktemp)"
sed \
  -e "s|127.0.0.1:3200|127.0.0.1:${CHOSEN_WEB_PORT}|g" \
  -e "s|127.0.0.1:8200|127.0.0.1:${CHOSEN_API_PORT}|g" \
  -e "s|api.stanforteedge.com|${API_DOMAIN_NAME}|g" \
  -e "s|stanforteedge.com|${DOMAIN_NAME}|g" \
  "$NGINX_TEMPLATE" > "$rendered"

if [ -n "$DETECTED_LISTEN_IP" ]; then
  sed -i \
    -e "s/listen 80;/listen ${DETECTED_LISTEN_IP}:80;/g" \
    -e "s/listen 443 ssl http2;/listen ${DETECTED_LISTEN_IP}:443 ssl http2;/g" \
    "$rendered"
fi

if [ -f "$CERT_CHAIN" ] && certificate_covers_required_hosts; then
  backup="$(mktemp)"
  if [ -f "$NGINX_CONF" ]; then $SUDO cp -p "$NGINX_CONF" "$backup"; fi
  $SUDO install -m 0644 "$rendered" "$NGINX_CONF"
  if $SUDO nginx -t; then
    $SUDO systemctl reload nginx 2>/dev/null || $SUDO nginx -s reload
    echo "    Nginx validated and reloaded."
  else
    if [ -s "$backup" ]; then $SUDO cp -p "$backup" "$NGINX_CONF"; else $SUDO rm -f "$NGINX_CONF"; fi
    rm -f "$backup" "$rendered"
    echo "error: nginx -t failed; rolled back ${NGINX_CONF}" >&2
    exit 1
  fi
  rm -f "$backup"
else
  # TLS certs not yet present: install HTTP reverse-proxy vhost wired to the chosen ports so traffic & ACME work immediately
  cat > "$rendered" <<EOF
map \$http_upgrade \$portal_connection_upgrade {
    default upgrade;
    ''      close;
}
server {
    listen ${LISTEN_PREFIX}80;
    server_name ${API_DOMAIN_NAME};
    location /.well-known/acme-challenge/ { root ${WEBROOT}; }
    location / {
        proxy_pass http://127.0.0.1:${CHOSEN_API_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$portal_connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
server {
    listen ${LISTEN_PREFIX}80;
    server_name ${DOMAIN_NAME} www.${DOMAIN_NAME};
    location /.well-known/acme-challenge/ { root ${WEBROOT}; }
    location /v1/ {
        proxy_pass http://127.0.0.1:${CHOSEN_API_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$portal_connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
    location /socket.io/ {
        proxy_pass http://127.0.0.1:${CHOSEN_API_PORT};
        proxy_http_version 1.1;
        proxy_buffering off;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$portal_connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
    location / {
        proxy_pass http://127.0.0.1:${CHOSEN_WEB_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$portal_connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
EOF
  $SUDO install -m 0644 "$rendered" "$NGINX_CONF"
  $SUDO nginx -t
  $SUDO systemctl reload nginx 2>/dev/null || $SUDO nginx -s reload
  echo "    Installed HTTP Nginx config wired to chosen ports (re-run without --skip-ssl once DNS is live to enable HTTPS)."
fi
rm -f "$rendered"

$SUDO mkdir -p /etc/letsencrypt/renewal-hooks/deploy
$SUDO tee /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh >/dev/null <<'HOOK'
#!/bin/sh
command -v systemctl >/dev/null 2>&1 && systemctl reload nginx || nginx -s reload
HOOK
$SUDO chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

echo
echo "DONE."
echo "  Web container port : 127.0.0.1:${CHOSEN_WEB_PORT} -> :5173"
echo "  API container port : 127.0.0.1:${CHOSEN_API_PORT} -> :3000"
echo "  Saved port lockfile: ${PORTS_FILE}"
