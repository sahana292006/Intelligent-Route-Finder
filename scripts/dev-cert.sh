#!/usr/bin/env bash
# Makes a self-signed HTTPS certificate for local phone testing.
# Run it once from the project folder:
#   ./scripts/dev-cert.sh              (localhost only)
#   ./scripts/dev-cert.sh 10.52.83.48  (add your PC's Wi-Fi IPv4 address)
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p .cert

LAN_IP="${1:-}"
NAME="localhost"
if [ -n "$LAN_IP" ]; then
  NAME="$NAME and $LAN_IP"
  ALT="IP:$LAN_IP"
else
  ALT="DNS:localhost"
fi

# MSYS2_ARG_CONV_EXCL stops Git Bash on Windows from turning /CN=... into a path.
MSYS2_ARG_CONV_EXCL='*' openssl req -x509 -nodes -newkey rsa:2048 -days 825 \
  -keyout .cert/dev-key.pem \
  -out .cert/dev-cert.pem \
  -subj "/CN=$NAME" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,$ALT"

echo "Wrote .cert/dev-cert.pem and .cert/dev-key.pem for $NAME"
