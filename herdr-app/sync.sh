#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
APP_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
MODE="${1:-apply}"
FORCE_BUILD="${2:-}"

sync_mod_to_app() {
  local name="$1"
  mkdir -p "$APP_HOME/mods/$name"
  rsync -a --delete \
    --exclude 'gpui-kit.d.ts' \
    --exclude 'herdr.d.ts' \
    --exclude 'jsconfig.json' \
    --exclude '.cache/' \
    --exclude '/bin/' \
    "$ROOT/mods/$name/" "$APP_HOME/mods/$name/"
}

build_helper() {
  local mod="$1"
  local bin="$2"
  local src="$ROOT/helpers/$mod"
  local dst_dir="$APP_HOME/mods/$mod/bin"
  local dst="$dst_dir/$bin"
  [ -d "$src" ] || return 0
  command -v go >/dev/null 2>&1 || { echo "skip $mod helper: go not found" >&2; return 0; }
  if [ "$FORCE_BUILD" = "--build" ] || [ ! -x "$dst" ] || [ "$src/main.go" -nt "$dst" ]; then
    mkdir -p "$dst_dir"
    local tmp="$dst_dir/.$bin.new"
    (cd "$src" && go build -o "$tmp" .)
    mv -f "$tmp" "$dst"
    echo "built $mod/$bin"
  fi
}

case "$MODE" in
  apply)
    mkdir -p "$APP_HOME/layouts" "$APP_HOME/mods"
    cp "$ROOT/keys.json" "$APP_HOME/keys.json"
    cp "$ROOT/settings.json" "$APP_HOME/settings.json"
    for f in "$ROOT"/layouts/*.json; do
      [ -e "$f" ] && cp "$f" "$APP_HOME/layouts/$(basename "$f")"
    done
    for d in "$ROOT"/mods/*/; do
      [ -d "$d" ] || continue
      sync_mod_to_app "$(basename "$d")"
    done
    build_helper branch-pr herdr-pr
    build_helper branch-issue herdr-linear
    echo "applied herdr-app config to $APP_HOME"
    ;;
  save)
    mkdir -p "$ROOT/layouts" "$ROOT/mods"
    cp "$APP_HOME/keys.json" "$ROOT/keys.json"
    cp "$APP_HOME/settings.json" "$ROOT/settings.json"
    for f in "$ROOT"/layouts/*.json; do
      name="$(basename "$f")"
      [ -e "$APP_HOME/layouts/$name" ] && cp "$APP_HOME/layouts/$name" "$f"
    done
    for d in "$ROOT"/mods/*/; do
      [ -d "$d" ] || continue
      name="$(basename "$d")"
      [ -d "$APP_HOME/mods/$name" ] || continue
      rsync -a --delete \
        --exclude 'gpui-kit.d.ts' \
        --exclude 'herdr.d.ts' \
        --exclude 'jsconfig.json' \
        --exclude '.cache/' \
        --exclude '/bin/' \
        "$APP_HOME/mods/$name/" "$ROOT/mods/$name/"
    done
    echo "saved changes from $APP_HOME into $ROOT"
    ;;
  *)
    echo "usage: $0 [apply [--build]|save]" >&2
    exit 1
    ;;
esac
