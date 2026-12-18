#!/data/data/com.termux/files/usr/bin/bash
# NetScope — Simplified Android Termux setup & launch script
# Runs the real local engine directly on your Android phone (no PC or Raspberry Pi required).

set -e

echo "==> NetScope Android (Termux) Setup"

if ! command -v node >/dev/null 2>&1; then
  echo "==> Installing Node.js LTS..."
  pkg update -y
  pkg install -y nodejs-lts git
fi

if ! command -v nmap >/dev/null 2>&1; then
  echo "==> Installing optional nmap (safe if skipped)..."
  pkg install -y nmap || true
fi

if [ ! -f package.json ]; then
  echo "ERROR: Run this script from inside the NetScope project folder."
  echo "Example: cd NetScope && bash scripts/termux-setup.sh"
  exit 1
fi

echo "==> Installing npm dependencies..."
npm install --no-audit --no-fund

echo "==> Building production web UI..."
npm run build

echo ""
echo "=========================================================="
echo " NetScope is ready to run on your Android phone!"
echo " 1) Optional: keep engine active when screen turns off:"
echo "      termux-wake-lock"
echo " 2) Start the local engine (auto-generates keys in ./data):"
echo "      NODE_ENV=production npm run start"
echo " 3) Open Chrome on your phone and go to:"
echo "      http://localhost:3000"
echo " 4) Go to 'الراوتر' (Routers) -> Auto-Detect -> D-Link login."
echo "=========================================================="
