#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VERSION="${1:-1.0.0}"
VERSION="${VERSION#v}"
ARCH="${2:-$(uname -m)}"
case "$ARCH" in
  arm64|aarch64) GOARCH=arm64; ARCH_LABEL=arm64 ;;
  x86_64|amd64) GOARCH=amd64; ARCH_LABEL=amd64 ;;
  *) echo "unsupported arch: $ARCH" >&2; exit 1 ;;
esac

OUT="$ROOT/dist"
APP="$OUT/Askable.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

cd "$ROOT/frontend"
if [[ ! -d node_modules ]]; then
  npm install
fi
npm run build

cd "$ROOT"
BUILD_NUMBER="${GITHUB_RUN_NUMBER:-1}"
if [[ "$GOARCH" != "$(go env GOHOSTARCH)" ]]; then
  case "$GOARCH" in
    amd64) export CC="clang -arch x86_64"; export CXX="clang++ -arch x86_64" ;;
    arm64) export CC="clang -arch arm64"; export CXX="clang++ -arch arm64" ;;
  esac
fi
CGO_ENABLED=1 GOOS=darwin GOARCH="$GOARCH" go build \
  -ldflags="-s -w -X github.com/askable/askable/app/version.Version=${VERSION} -X github.com/askable/askable/app/version.Build=${BUILD_NUMBER}" \
  -o "$APP/Contents/MacOS/Askable" .

cp "$ROOT/build/darwin/Info.plist" "$APP/Contents/Info.plist"
cp "$ROOT/build/darwin/AppIcon.icns" "$APP/Contents/Resources/AppIcon.icns"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString ${VERSION}" "$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion ${BUILD_NUMBER}" "$APP/Contents/Info.plist"

ZIP="$OUT/Askable-${VERSION}-darwin-${ARCH_LABEL}.zip"
rm -f "$ZIP"
ditto -c -k --keepParent "$APP" "$ZIP"
(
  cd "$OUT"
  name="$(basename "$ZIP")"
  if [[ -f checksums.txt ]]; then
    awk -v n="$name" 'substr($0, 67) != n' checksums.txt > checksums.txt.tmp || true
    mv checksums.txt.tmp checksums.txt
  fi
  shasum -a 256 "$name" >> checksums.txt
)
echo "$ZIP"
