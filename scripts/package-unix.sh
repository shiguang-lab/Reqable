#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="${1:-1.0.0}"
VERSION="${VERSION#v}"
GOOS_NAME="${2:-linux}"
ARCH="${3:-amd64}"
BUILD_NUMBER="${GITHUB_RUN_NUMBER:-1}"

cd "$ROOT/frontend"
if [[ ! -d node_modules ]]; then
  npm install
fi
npm run build

cd "$ROOT"
OUT="$ROOT/dist"
mkdir -p "$OUT"
BIN="$OUT/askable"
LDFLAGS="-s -w -X github.com/askable/askable/app/version.Version=${VERSION} -X github.com/askable/askable/app/version.Build=${BUILD_NUMBER}"

if [[ "$GOOS_NAME" == "windows" ]]; then
  CGO_ENABLED=0 GOOS=windows GOARCH="$ARCH" go build -ldflags="$LDFLAGS" -o "$OUT/Askable.exe" .
  ZIP="$OUT/Askable-${VERSION}-windows-${ARCH}.zip"
  rm -f "$ZIP"
  (cd "$OUT" && zip -q "$(basename "$ZIP")" Askable.exe)
  (
    cd "$OUT"
    name="$(basename "$ZIP")"
    if [[ -f checksums.txt ]]; then
      awk -v n="$name" 'substr($0, 67) != n' checksums.txt > checksums.txt.tmp || true
      mv checksums.txt.tmp checksums.txt
    fi
    sha256sum "$name" >> checksums.txt
  )
  echo "$ZIP"
  exit 0
fi

CGO_ENABLED=1 GOOS=linux GOARCH="$ARCH" go build -tags gtk3 -ldflags="$LDFLAGS" -o "$BIN" .
TAR="$OUT/Askable-${VERSION}-linux-${ARCH}.tar.gz"
rm -f "$TAR"
tar -C "$OUT" -czf "$TAR" askable
(
  cd "$OUT"
  name="$(basename "$TAR")"
  if [[ -f checksums.txt ]]; then
    awk -v n="$name" 'substr($0, 67) != n' checksums.txt > checksums.txt.tmp || true
    mv checksums.txt.tmp checksums.txt
  fi
  sha256sum "$name" >> checksums.txt
)
echo "$TAR"
