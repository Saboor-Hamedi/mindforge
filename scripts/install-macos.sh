#!/usr/bin/env bash
# MINDFORGE IDE — Universal macOS Global Installer
# Supports Apple Silicon (arm64) & Intel (x86_64) across macOS 12 Monterey, 13 Ventura, 14 Sonoma, 15 Sequoia+
set -euo pipefail

REPO="${MINDFORGE_REPO:-mindforge-ide/mindforge}"
INSTALL_DIR="/Applications"
ARCH="$(uname -m)"
OS_VER="$(sw_vers -productVersion 2>/dev/null || echo 'unknown')"

echo "Installing MINDFORGE IDE on macOS ${OS_VER} (${ARCH})..."

# Resolve latest release tag from GitHub Releases API
TAG="${MINDFORGE_VERSION:-}"
if [ -z "$TAG" ]; then
  TAG="$(curl -fsSL "https://api.github.com/repos/${REPO}/releases/latest" | sed -n 's/.*"tag_name": *"\([^"]*\)".*/\1/p' | head -n 1)"
fi
VERSION="${TAG#v}"

if [ -z "$VERSION" ]; then
  echo "Error: Could not resolve latest MINDFORGE release tag." >&2
  exit 1
fi

ARCHIVE="MINDFORGE-${VERSION}-macos-universal.tar.gz"
BASE_URL="https://github.com/${REPO}/releases/download/${TAG}"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "→ Downloading ${ARCHIVE}..."
curl -fL --progress-bar "${BASE_URL}/${ARCHIVE}" -o "${TMP_DIR}/${ARCHIVE}"
curl -fsSL "${BASE_URL}/SHA256SUMS.txt" -o "${TMP_DIR}/SHA256SUMS.txt"

echo "→ Verifying SHA-256 checksum..."
(
  cd "$TMP_DIR"
  EXPECTED="$(grep "${ARCHIVE}" SHA256SUMS.txt | awk '{print $1}')"
  ACTUAL="$(shasum -a 256 "${ARCHIVE}" | awk '{print $1}')"
  if [ -n "$EXPECTED" ] && [ "$EXPECTED" != "$ACTUAL" ]; then
    echo "Checksum mismatch! Expected ${EXPECTED}, got ${ACTUAL}" >&2
    exit 1
  fi
)

echo "→ Installing MINDFORGE.app into ${INSTALL_DIR}..."
rm -rf "${INSTALL_DIR}/MINDFORGE.app"
tar -xzf "${TMP_DIR}/${ARCHIVE}" -C "${INSTALL_DIR}"

# Link global CLI command into Homebrew prefix (Apple Silicon) or /usr/local/bin (Intel)
if [ -d "/opt/homebrew/bin" ]; then
  BIN_DIR="/opt/homebrew/bin"
else
  BIN_DIR="/usr/local/bin"
fi
mkdir -p "$BIN_DIR"
ln -sf "${INSTALL_DIR}/MINDFORGE.app/Contents/MacOS/mindforge" "${BIN_DIR}/mindforge"
ln -sf "${INSTALL_DIR}/MINDFORGE.app/Contents/MacOS/mindforge" "${BIN_DIR}/mind"

echo ""
echo "✓ MINDFORGE IDE v${VERSION} installed successfully!"
echo "  Run 'mind .' (or 'mindforge .') from any project directory to launch."
