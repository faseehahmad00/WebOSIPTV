#!/usr/bin/env bash
# Download a pinned static ARMv7 (armhf) ffmpeg+ffprobe for webOS TV packaging.
# Source: johnvansickle.com ffmpeg-release-armhf-static (ffmpeg 7.0.2).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BIN="$ROOT/service/bin"
URL="https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-armhf-static.tar.xz"
PIN="7.0.2-armhf-static"
VERSION_FILE="$BIN/VERSION"

mkdir -p "$BIN"
if [[ -x "$BIN/ffmpeg" && -x "$BIN/ffprobe" && -f "$VERSION_FILE" && "$(cat "$VERSION_FILE")" == "$PIN" ]]; then
  echo "ffmpeg already present ($PIN): $BIN/ffmpeg"
  exit 0
fi

TMP="$(mktemp -d)"
cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

ARCHIVE="$TMP/ffmpeg.tar.xz"
if [[ -f /tmp/ffmpeg-armhf.tar.xz ]]; then
  echo "Using cached /tmp/ffmpeg-armhf.tar.xz"
  cp /tmp/ffmpeg-armhf.tar.xz "$ARCHIVE"
else
  echo "Downloading $URL …"
  curl -fsSL "$URL" -o "$ARCHIVE"
fi

tar -xJf "$ARCHIVE" -C "$TMP"
FFMPEG_SRC="$(find "$TMP" -type f -name ffmpeg | head -1)"
FFPROBE_SRC="$(find "$TMP" -type f -name ffprobe | head -1)"
if [[ -z "$FFMPEG_SRC" || -z "$FFPROBE_SRC" ]]; then
  echo "ffmpeg/ffprobe not found in archive" >&2
  exit 1
fi
cp "$FFMPEG_SRC" "$BIN/ffmpeg"
cp "$FFPROBE_SRC" "$BIN/ffprobe"
chmod 755 "$BIN/ffmpeg" "$BIN/ffprobe"
echo "$PIN" > "$VERSION_FILE"
echo "Installed $PIN:"
ls -lh "$BIN/ffmpeg" "$BIN/ffprobe"
