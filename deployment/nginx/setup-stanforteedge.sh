#!/usr/bin/env bash
# Wrapper delegating to deployment/setup-server.sh (auto port detection + Docker .env + Nginx/TLS setup).
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec bash "${SCRIPT_DIR}/../setup-server.sh" "$@"
