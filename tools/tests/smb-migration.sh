#!/usr/bin/env bash
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
log() { :; }
REPO_ROOT=$repo
eval "$(sed -n '/^install_smb_conf() {/,/^}/p' "$repo/tools/install-webui.sh")"

conf="$tmp/smb.conf"
cat > "$conf" <<'EOF'
[global]
old template content
# === nonraid-webui:managed-shares:begin ===
[Archive]
path = /srv/archive
# === nonraid-webui:managed-shares:end ===
EOF
install_smb_conf "$conf"
grep -Fq '# === aegis:managed-shares:begin ===' "$conf"
grep -Fq '# === aegis:managed-shares:end ===' "$conf"
grep -Fq '[Archive]' "$conf"
grep -Fq 'path = /srv/archive' "$conf"
! grep -Fq 'nonraid-webui:managed-shares' "$conf"

cat > "$conf" <<'EOF'
[global]
old template content
# === aegis:managed-shares:begin ===
[Media]
path = /srv/media
# === aegis:managed-shares:end ===
EOF
install_smb_conf "$conf"
grep -Fq '[Media]' "$conf"
grep -Fq 'path = /srv/media' "$conf"
! grep -Fq 'nonraid-webui:managed-shares' "$conf"
echo 'ok   Samba migrates both legacy and AEGIS managed-share blocks'
