#!/bin/bash
# Builds mac/build/Morrow.app from the web app. Needs Xcode or the Command Line Tools.
#   mac/build.sh            build
#   mac/build.sh --install  build and copy to /Applications (or ~/Applications)
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=mac/build
APP=$OUT/Morrow.app
VERSION=$(node -p "require('./package.json').version")

npm run build --silent
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp -R dist "$APP/Contents/Resources/web"

swiftc -O -target "$(uname -m)-apple-macos13.0" mac/main.swift -o "$APP/Contents/MacOS/Morrow"

# icon
ICONSET=$OUT/Morrow.iconset
rm -rf "$ICONSET" && mkdir -p "$ICONSET"
swift mac/icon.swift "$OUT/icon-1024.png"
for s in 16 32 128 256 512; do
  sips -z $s $s "$OUT/icon-1024.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) "$OUT/icon-1024.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/Morrow.icns"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Morrow</string>
  <key>CFBundleDisplayName</key><string>Morrow</string>
  <key>CFBundleIdentifier</key><string>local.morrow.app</string>
  <key>CFBundleExecutable</key><string>Morrow</string>
  <key>CFBundleIconFile</key><string>Morrow</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSHumanReadableCopyright</key><string>Morrow</string>
</dict></plist>
PLIST

codesign --force --sign - "$APP" >/dev/null 2>&1 || echo "note: ad-hoc signing failed; the app still runs locally"
echo "Built $APP"

if [[ "${1:-}" == "--install" ]]; then
  DEST=/Applications
  [[ -w $DEST ]] || { DEST=~/Applications; mkdir -p "$DEST"; }
  osascript -e 'quit app id "local.morrow.app"' 2>/dev/null || true
  rm -rf "$DEST/Morrow.app"
  cp -R "$APP" "$DEST/"
  echo "Installed to $DEST/Morrow.app"
fi
