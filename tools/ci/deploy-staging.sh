#!/usr/bin/env bash
set -euo pipefail
SHA=${1:?commit SHA required}; DIR=${2:?artifact directory required}; HOST=${AEGIS_STAGING_HOST:?}; USER=${AEGIS_STAGING_USER:?}; KEY=${AEGIS_DEPLOY_KEY_FILE:?}
NAME="aegis-$SHA"; TAR="$DIR/$NAME.tar.gz"; SUM="$DIR/$NAME.tar.gz.sha256"; MAN="$DIR/$NAME.manifest.json"
for f in "$TAR" "$SUM" "$MAN"; do test -f "$f" || { echo "missing artifact: $f" >&2; exit 1; }; done
ssh_opts=(-i "$KEY" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes)
ssh "${ssh_opts[@]}" "$USER@$HOST" "mkdir -p ~/aegis-staging/incoming ~/aegis-staging/releases"
scp "${ssh_opts[@]}" "$TAR" "$SUM" "$MAN" "$USER@$HOST:~/aegis-staging/incoming/"
ssh "${ssh_opts[@]}" "$USER@$HOST" bash -s -- "$SHA" <<\REMOTE
set -euo pipefail
SHA=$1; BASE="$HOME/aegis-staging"; NAME="aegis-$SHA"; IN="$BASE/incoming"; RELEASE="$BASE/releases/$SHA"
cd "$IN"; sha256sum -c "$NAME.tar.gz.sha256"
grep -Fq "\"commit_sha\": \"$SHA\"" "$NAME.manifest.json"
rm -rf "$RELEASE.tmp"; mkdir -p "$RELEASE.tmp"; tar -xzf "$NAME.tar.gz" -C "$RELEASE.tmp"
rm -rf "$RELEASE"; mv "$RELEASE.tmp" "$RELEASE"
previous=$(readlink -f "$BASE/current" 2>/dev/null || true)
ln -sfn "$RELEASE" "$BASE/current.new"; mv -Tf "$BASE/current.new" "$BASE/current"
if ! sudo -n /usr/bin/systemctl restart aegis-staging.service; then
  if test -n "$previous"; then
    ln -sfn "$previous" "$BASE/current.new"; mv -Tf "$BASE/current.new" "$BASE/current"
    sudo -n /usr/bin/systemctl restart aegis-staging.service || true
  fi
  echo "failed to restart aegis-staging.service" >&2; exit 1
fi
healthy=0
for _ in $(seq 1 30); do
  if "$RELEASE/runtime/node" -e "fetch(\"http://127.0.0.1:8080/api/health\").then(r=>r.json()).then(x=>process.exit(x.ok===true?0:1)).catch(()=>process.exit(1))"; then healthy=1; break; fi
  sleep 1
done
if test "$healthy" -ne 1; then
  sudo -n /usr/bin/systemctl is-active aegis-staging.service >&2 || true
  if test -n "$previous"; then
    ln -sfn "$previous" "$BASE/current.new"; mv -Tf "$BASE/current.new" "$BASE/current"
    sudo -n /usr/bin/systemctl restart aegis-staging.service || true
  fi
  exit 1
fi
# Initialize the native admin account only on first deployment.
"$RELEASE/runtime/node" - <<'NODE'
const fs = require('node:fs');
const lines = fs.readFileSync(require('node:path').join(require('node:os').homedir(), '.config/aegis/staging-webui'), 'utf8').split(/\r?\n/);
const values = Object.fromEntries(lines.filter(x => x && !x.startsWith('#')).map(line => {
 const i = line.indexOf('=');
 if(i < 1) throw Error('invalid credential format');
 return [line.slice(0,i), line.slice(i+1)];
}));
if(!values.AEGIS_USERNAME || !values.AEGIS_PASSWORD) throw Error('missing staging credentials');
(async () => {
 const r = await fetch('http://127.0.0.1:8080/api/auth/status');
 if(!r.ok) throw Error('auth status failed');
 if((await r.json()).configured) return;
 const setup = await fetch('http://127.0.0.1:8080/api/auth/setup', {
  method:'POST', headers:{'content-type':'application/json'},
  body:JSON.stringify({username:values.AEGIS_USERNAME,password:values.AEGIS_PASSWORD})
 });
 if(setup.status !== 201) throw Error('auth setup failed: '+setup.status);
})().catch(e => {console.error(e.message);process.exitCode=1});
NODE
printf "%s\n" "$SHA" > "$BASE/current.sha"
echo "staging healthy sha=$SHA"
REMOTE
