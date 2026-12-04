#!/usr/bin/env bash
set -euo pipefail

echo "[MotionForge AI] Installing Chrome Headless & FFmpeg system dependencies..."

if ! command -v apt-get >/dev/null 2>&1; then
  echo "apt-get not found; please install glibc/glib2/nss/gbm/atk/asound2/ffmpeg packages for your distro." >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq

PACKAGES=(
  libglib2.0-0
  libglib2.0-0t64
  libnss3
  libnssutil3
  libsmime3
  libnspr4
  libatk1.0-0
  libatk1.0-0t64
  libatk-bridge2.0-0
  libatk-bridge2.0-0t64
  libcups2
  libcups2t64
  libdrm2
  libdbus-1-3
  libxkbcommon0
  libxcomposite1
  libxdamage1
  libxfixes3
  libxrandr2
  libgbm1
  libpango-1.0-0
  libcairo2
  libasound2
  libasound2t64
  libatspi2.0-0
  libatspi2.0-0t64
  libx11-6
  libxcb1
  libxcb-dri3-0
  libxshmfence1
  libxext6
  libxi6
  libxrender1
  libexpat1
  libwayland-server0
  libxau6
  libxdmcp6
  libpcre2-8-0
  libffi8
  zlib1g
  libgl1
  libglvnd0
  libegl1
  fonts-liberation
  ca-certificates
  ffmpeg
)

INSTALL_LIST=()
for pkg in "${PACKAGES[@]}"; do
  if apt-cache show "$pkg" >/dev/null 2>&1; then
    INSTALL_LIST+=("$pkg")
  fi
done

if [ "${#INSTALL_LIST[@]}" -gt 0 ]; then
  apt-get install -y --no-install-recommends "${INSTALL_LIST[@]}"
fi

rm -rf /var/lib/apt/lists/*

if command -v npx >/dev/null 2>&1 && [ -f package.json ]; then
  echo "[MotionForge AI] Ensuring Remotion Chrome Headless Shell binary..."
  npx remotion browser ensure --chrome-mode=headless-shell || true
fi

echo "[MotionForge AI] Chrome Headless dependencies installed successfully."
