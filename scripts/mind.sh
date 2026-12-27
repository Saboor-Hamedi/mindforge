#!/usr/bin/env bash
# MINDFORGE IDE — Cross-platform POSIX CLI launcher (`mind .`)
# Usage:
#   mind           -> opens the current working directory
#   mind .         -> opens the current working directory
#   mind /path/dir -> opens the specified project directory
set -euo pipefail

TARGET="${1:-.}"

if [ -d "$TARGET" ]; then
  RESOLVED="$(cd "$TARGET" && pwd)"
elif [ -e "$TARGET" ]; then
  RESOLVED="$(cd "$(dirname "$TARGET")" && pwd)/$(basename "$TARGET")"
else
  RESOLVED="$TARGET"
fi

# Prefer installed macOS app bundle if present
if [ "$(uname -s)" = "Darwin" ] && [ -d "/Applications/MINDFORGE.app" ]; then
  open -a "/Applications/MINDFORGE.app" "$RESOLVED"
  exit 0
fi

# Prefer native `mindforge` binary if installed globally
if command -v mindforge >/dev/null 2>&1; then
  nohup mindforge "$RESOLVED" >/dev/null 2>&1 &
  exit 0
fi

echo "MindForge launcher target: $RESOLVED"
echo "Install the desktop binary with scripts/install-macos.sh, or run 'mind .' inside MindForge's built-in Bash terminal."
exit 1
