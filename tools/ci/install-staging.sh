#!/usr/bin/env bash
# Runs as root on the staging host: installs one release and everything the host needs to run it.
# Persistent data lives only in /projects/aegis-private; the application lives in /opt/aegis-staging.
set -euo pipefail
SHA=${1:?commit SHA required}; IN=${2:?incoming directory required}
[[ $SHA =~ ^[0-9a-f]{40}$ ]] || { echo "invalid sha" >&2; exit 1; }
PRIV=/projects/aegis-private
APP=/opt/aegis-staging
CRED=$PRIV/credentials/staging-webui
NAME=aegis-$SHA
RELEASE=$APP/releases/$SHA

(cd "$IN" && sha256sum -c "$NAME.tar.gz.sha256")
grep -Fq "\"commit_sha\": \"$SHA\"" "$IN/$NAME.manifest.json"

command -v curl >/dev/null || { apt-get update -q && apt-get install -y -q curl; }
install -d -m 755 /projects "$APP" "$APP/releases"
install -d -m 700 "$PRIV" "$PRIV/credentials" "$PRIV/state"
if [ ! -e "$PRIV/state/auth.json" ] && [ -e /var/lib/aegis-staging/auth.json ]; then
  cp -a /var/lib/aegis-staging/auth.json "$PRIV/state/auth.json"
fi
if [ ! -e "$CRED" ]; then
  old=$(find /home -maxdepth 4 -path '*/.config/aegis/staging-webui' -print -quit)
  if [ -n "$old" ]; then
    install -m 600 "$old" "$CRED"
  else
    (umask 077; printf 'AEGIS_USERNAME=admin\nAEGIS_PASSWORD=%s\n' "$(head -c 24 /dev/urandom | base64 | tr -d '/+=')" > "$CRED")
  fi
fi

rm -rf "$RELEASE.tmp"; mkdir -p "$RELEASE.tmp"
tar -xzf "$IN/$NAME.tar.gz" --no-same-owner -C "$RELEASE.tmp"
rm -rf "$RELEASE"; mv "$RELEASE.tmp" "$RELEASE"
previous=$(readlink -f "$APP/current" 2>/dev/null || true)
switch() { ln -sfn "$1" "$APP/current.new"; mv -Tf "$APP/current.new" "$APP/current"; }
switch "$RELEASE"

cat > /etc/systemd/system/aegis-staging.service <<UNIT
[Unit]
Description=AEGIS staging backend
After=network-online.target nonraid.service
Wants=network-online.target nonraid.service
[Service]
Type=simple
User=root
WorkingDirectory=$PRIV/state
Environment=HTTP_PORT=8080
Environment=SERVE_FRONTEND=true
Environment=FRONTEND_DIST_PATH=$APP/current/frontend-dist
Environment=AUTH_CONFIG_PATH=$PRIV/state/auth.json
ExecStart=$APP/current/runtime/node $APP/current/backend/dist/index.js
Restart=on-failure
[Install]
WantedBy=multi-user.target
UNIT
install -m 755 "$IN/reset-staging-e2e-fixture.sh" /usr/local/sbin/aegis-reset-e2e-fixture
systemctl daemon-reload
systemctl enable --quiet aegis-staging.service

healthy() {
  systemctl restart aegis-staging.service || return 1
  for _ in $(seq 1 30); do
    curl -fsS -m 3 http://127.0.0.1:8080/api/health 2>/dev/null | grep -q '"ok":true' && return 0
    sleep 1
  done
  return 1
}
if ! healthy; then
  echo "staging did not become healthy" >&2
  if [ -n "$previous" ]; then switch "$previous"; healthy || echo "ROLLBACK ALSO UNHEALTHY" >&2; fi
  exit 1
fi

# Initialize the native admin account only on first deployment.
CRED=$CRED "$RELEASE/runtime/node" - <<'NODE'
const fs = require('node:fs');
const values = Object.fromEntries(fs.readFileSync(process.env.CRED, 'utf8').split(/\r?\n/)
  .filter(x => x && !x.startsWith('#')).map(line => {
    const i = line.indexOf('=');
    if (i < 1) throw Error('invalid credential format');
    return [line.slice(0, i), line.slice(i + 1)];
  }));
if (!values.AEGIS_USERNAME || !values.AEGIS_PASSWORD) throw Error('missing staging credentials');
(async () => {
  const r = await fetch('http://127.0.0.1:8080/api/auth/status');
  if (!r.ok) throw Error('auth status failed');
  if ((await r.json()).configured) return;
  const setup = await fetch('http://127.0.0.1:8080/api/auth/setup', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: values.AEGIS_USERNAME, password: values.AEGIS_PASSWORD })
  });
  if (setup.status !== 201) throw Error('auth setup failed: ' + setup.status);
})().catch(e => { console.error(e.message); process.exitCode = 1; });
NODE

printf '%s\n' "$SHA" > "$APP/current.sha"
# Keep the three newest releases.
ls -1dt "$APP"/releases/* | tail -n +4 | xargs -r rm -rf
echo "staging healthy sha=$SHA"
