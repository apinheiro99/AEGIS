#!/usr/bin/env bash
# mirror() in the installer never loses the destination.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd); t=$(mktemp -d); trap 'rm -rf "${t:?}"' EXIT
eval "$(sed -n '/^mirror() {/,/^}/p' "$repo/tools/install-webui.sh")"
mkdir -p "$t/src/sub" "$t/dst"; touch "$t/src/.hidden" "$t/src/sub/f" "$t/dst/stale"; ln -s sub/f "$t/src/link"; chmod 700 "$t/src/sub"
mirror "$t/src" "$t/dst"
[ -e "$t/dst/.hidden" ]; [ -L "$t/dst/link" ]; [ ! -e "$t/dst/stale" ]; [ "$(stat -c %a "$t/dst/sub")" = 700 ]
echo "ok   exact copy"
if (mirror "$t/missing" "$t/dst") 2>/dev/null; then echo "missing source accepted"; exit 1; fi
[ -e "$t/dst/.hidden" ]; echo "ok   missing source keeps the destination"
if (cp() { return 1; }; mirror "$t/src" "$t/dst"); then echo "failed copy accepted"; exit 1; fi
[ -e "$t/dst/.hidden" ]; echo "ok   failed copy keeps the destination"
printf new > "$t/src/marker"
move() { case "$*" in ${FAIL_MV:-none}) return 1 ;; esac; command mv "$@"; }
if (mv() { move "$@"; }; FAIL_MV="$t/dst $t/dst.old"; mirror "$t/src" "$t/dst"); then exit 1; fi
[ -e "$t/dst/.hidden" ]; [ ! -e "$t/dst/marker" ]; echo "ok   failed first rename keeps the destination"
if (mv() { move "$@"; }; FAIL_MV="$t/dst.new $t/dst"; mirror "$t/src" "$t/dst") 2>/dev/null; then exit 1; fi
[ -e "$t/dst/.hidden" ]; [ ! -e "$t/dst/marker" ]; echo "ok   failed second rename restores the destination"
if (mv() { move "$@"; }; FAIL_MV="$t/dst.[no]* $t/dst"; mirror "$t/src" "$t/dst") 2>/dev/null; then exit 1; fi
[ -e "$t/dst.old/.hidden" ]; echo "ok   failed recovery keeps the old copy"
mirror "$t/src" "$t/dst"; [ -e "$t/dst/marker" ]; [ ! -e "$t/dst.old" ]; echo "ok   interrupted copy is recovered first"
mkdir "$t/dst.old"; touch "$t/dst.old/keep"
if (mirror "$t/src" "$t/dst") 2>/dev/null; then exit 1; fi
[ -e "$t/dst.old/keep" ]; echo "ok   unresolved old copy is never discarded"
grep -q 'INSTALL_ROOT/shared' "$repo/tools/install-webui.sh"; ! grep -q 'share-server\|public-share' "$repo/tools/install-webui.sh" || exit 1
echo "ok   staged layout matches the package and the units"
