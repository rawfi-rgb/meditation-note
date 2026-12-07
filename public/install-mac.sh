#!/bin/zsh
# 묵상노트 Mac 앱 설치 — 터미널에 한 줄 붙여넣기:
#   curl -fsSL https://rawfi-rgb.github.io/meditation-note/install-mac.sh | zsh
set -euo pipefail

APP="묵상노트"
DEST_DIR="$HOME/Applications"
FOLDER="$DEST_DIR/Rawfi Apps"
ZIP_URL="https://rawfi-rgb.github.io/meditation-note/mac/meditation-note-mac.zip"
TMP="$(mktemp -d)"
trap 'rm -rf "${TMP:?}"' EXIT

echo "▸ 내려받는 중…"
curl -fsSL "$ZIP_URL" -o "$TMP/app.zip"
ditto -x -k "$TMP/app.zip" "$TMP"

echo "▸ 설치 → $DEST_DIR/$APP.app"
mkdir -p "$DEST_DIR"
pkill -x MeditationNote 2>/dev/null || true
rm -rf "${DEST_DIR:?}/${APP:?}.app"
SRC=("$TMP"/*.app)  # 한글 이름 정규화 차이에 상관없이 찾는다
ditto "${SRC[1]}" "$DEST_DIR/$APP.app"
xattr -dr com.apple.quarantine "$DEST_DIR/$APP.app" 2>/dev/null || true
touch "$DEST_DIR/$APP.app"

if [[ -d "$FOLDER" ]]; then
  # Dock의 Rawfi Apps 폴더에 별칭
  rm -f "${FOLDER:?}/${APP:?}.app"
  osascript -e "tell application \"Finder\" to make alias file to (POSIX file \"$DEST_DIR/$APP.app\") at (POSIX file \"$FOLDER\") with properties {name:\"$APP.app\"}" >/dev/null
  echo "▸ Dock의 Rawfi Apps 폴더에 추가"
elif ! defaults read com.apple.dock persistent-apps 2>/dev/null | grep -q "meditation-note\|%EB%AC%B5%EC%83%81"; then
  # 폴더가 없으면 Dock에 바로 둔다
  URL="file://$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))' "$DEST_DIR/$APP.app")/"
  defaults write com.apple.dock persistent-apps -array-add \
    "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>$URL</string><key>_CFURLStringType</key><integer>15</integer></dict></dict></dict>"
  killall Dock
  echo "▸ Dock에 추가"
fi

open "$DEST_DIR/$APP.app"
echo "✓ 완료. 앱에서 '로그인 · 동기화'로 한 번만 로그인하세요."
