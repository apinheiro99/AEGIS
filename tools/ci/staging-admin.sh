#!/usr/bin/env bash
# Staging only, as root: installs the E2E disk reset and creates the test administrator once.
set -euo pipefail
IN=${1:?incoming directory required}
CRED=/projects/aegis-private/credentials/staging-webui
install -m 755 "$IN/reset-staging-e2e-fixture.sh" /usr/local/sbin/aegis-reset-e2e-fixture
install -d -m 700 /projects/aegis-private/credentials
[ -e "$CRED" ] || (umask 077; printf 'AEGIS_USERNAME=admin\nAEGIS_PASSWORD=%s\n' "$(head -c 24 /dev/urandom | base64 | tr -d '/+=')" > "$CRED")
CRED=$CRED /opt/aegis/runtime/node - <<'NODE'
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
