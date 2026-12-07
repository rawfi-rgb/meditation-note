#!/bin/zsh
# 묵상노트.app 을 빌드해 ~/Applications 에 설치하고, Dock의 "Rawfi Apps" 폴더에 별칭을 둔다.
#   ./build-app.sh            빌드 + 이 Mac에 설치
#   ./build-app.sh --package  다른 Mac용 설치 파일(public/mac/meditation-note-mac.zip)만 만든다
set -euo pipefail
PACKAGE=false; [[ "${1:-}" == "--package" ]] && PACKAGE=true

HERE="${0:A:h}"
ROOT="${HERE:h}"
APP_NAME="묵상노트"
DEST="$HOME/Applications/$APP_NAME.app"
FOLDER="$HOME/Applications/Rawfi Apps"
WORK="$(mktemp -d)"
trap 'rm -rf "${WORK:?}"' EXIT

echo "▸ 아이콘"
swift "$HERE/make-icon.swift" "$ROOT/public/icon.svg" "$WORK/icon-1024.png"
ICONSET="$WORK/AppIcon.iconset"; mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s "$WORK/icon-1024.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$WORK/icon-1024.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$WORK/AppIcon.icns"

echo "▸ 컴파일"
# 인텔·애플 실리콘 Mac 모두에서 돌도록 두 가지로 컴파일해 합친다
for arch in arm64 x86_64; do
  swiftc -O -target $arch-apple-macos13.0 -o "$WORK/MeditationNote-$arch" "$HERE/MeditationNote.swift" -framework AppKit -framework WebKit
done
lipo -create "$WORK/MeditationNote-arm64" "$WORK/MeditationNote-x86_64" -output "$WORK/MeditationNote"

echo "▸ 번들 → $DEST"
B="$WORK/$APP_NAME.app/Contents"
mkdir -p "$B/MacOS" "$B/Resources"
cp "$WORK/MeditationNote" "$B/MacOS/MeditationNote"
cp "$WORK/AppIcon.icns" "$B/Resources/AppIcon.icns"
cat > "$B/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$APP_NAME</string>
  <key>CFBundleDisplayName</key><string>$APP_NAME</string>
  <key>CFBundleIdentifier</key><string>team.rawfi.meditation-note</string>
  <key>CFBundleExecutable</key><string>MeditationNote</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSMicrophoneUsageDescription</key><string>설교를 녹음하려면 마이크가 필요합니다.</string>
</dict></plist>
PLIST
codesign --force --deep -s - "$WORK/$APP_NAME.app" >/dev/null 2>&1

if $PACKAGE; then
  mkdir -p "$ROOT/public/mac"
  ditto -c -k --sequesterRsrc --keepParent "$WORK/$APP_NAME.app" "$ROOT/public/mac/meditation-note-mac.zip"
  echo "✓ 설치 파일: public/mac/meditation-note-mac.zip"
  exit 0
fi

pkill -x MeditationNote 2>/dev/null || true
rm -rf "${HOME:?}/Applications/${APP_NAME:?}.app"
ditto "$WORK/$APP_NAME.app" "$DEST"
touch "$DEST"

# 다른 앱들처럼 폴더에는 별칭을 둔다
if [[ -d "$FOLDER" ]]; then
  rm -f "${FOLDER:?}/${APP_NAME:?}.app"
  osascript -e "tell application \"Finder\" to make alias file to (POSIX file \"$DEST\") at (POSIX file \"$FOLDER\") with properties {name:\"$APP_NAME.app\"}" >/dev/null
  echo "▸ Rawfi Apps 폴더에 추가"
fi
echo "✓ 완료: $DEST"
