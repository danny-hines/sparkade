import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const installer = resolve('scripts/install-portal.sh');
const appVersion = readFileSync('apps/portal/app/build.gradle', 'utf8').match(
  /versionName '([^']+)'/,
)?.[1];
assert.ok(appVersion, 'The fixture must report the version built into the APK.');
const fakeAdb = `#!/usr/bin/env node
const fs = require('node:fs');
const cfg = JSON.parse(process.env.SPARKADE_TEST_CONFIG);
let args = process.argv.slice(2);
fs.appendFileSync(cfg.log, JSON.stringify(args) + '\\n');
fs.appendFileSync(cfg.childEnv, JSON.stringify([process.env.WIFI_PASSWORD, process.env.password_again]) + '\\n');
if (args[0] === '-s') args = args.slice(2);
const cmd = args.join(' ');
const out = value => process.stdout.write(value + '\\n');
if (cmd === 'version') out('Android Debug Bridge version 1.0.41');
else if (cmd === 'devices -l') out('List of devices attached\\nTESTPORTAL device usb:1 model:Portal_\\nUNAUTHORIZED unauthorized usb:2');
else if (cmd === 'shell getprop ro.product.model') out(cfg.model || 'Portal+');
else if (cmd === 'shell getprop ro.build.version.sdk') out('28');
else if (cmd === 'shell getprop ro.serialno') out('TESTPORTAL');
else if (cmd === 'shell settings get secure high_text_contrast_enabled') out('null');
else if (cmd === 'shell settings get global package_verifier_enable') out(fs.existsSync(cfg.verifier) ? fs.readFileSync(cfg.verifier, 'utf8') : '1');
else if (cmd.startsWith('shell settings put global package_verifier_enable ')) fs.writeFileSync(cfg.verifier, args.at(-1));
else if (cmd.includes('content write')) fs.writeFileSync(cfg.wifi, fs.readFileSync(0));
else if (cmd.includes('content call')) out('Result: Bundle[{state=' + (cfg.wifiState || 'connected') + ', requestId=' + (cfg.staleWifi ? 'old-request' : fs.readFileSync(cfg.wifi, 'utf8').split('\\n')[5]) + '}]');
else if (cmd === 'shell df -k /data') out('Filesystem 1K-blocks Used Available Use% Mounted on\\n/data 9000000 1000000 8000000 10% /data');
else if (cmd.includes('resolve-activity')) out(fs.existsSync(cfg.home) ? fs.readFileSync(cfg.home, 'utf8') : 'com.meta.launcher/.Home');
else if (cmd.includes('set-home-activity')) fs.writeFileSync(cfg.home, args.at(-1));
else if (args[0] === 'install') {
  if (cfg.installFail) { out('INSTALL_FAILED_UPDATE_INCOMPATIBLE'); process.exit(1); }
  if (cfg.forgetsHome) fs.writeFileSync(cfg.home, 'android/com.android.internal.app.ResolverActivity');
  out('Success');
} else if (cmd === 'shell dumpsys package dev.sparkade.kiosk') out('versionName=${appVersion}\\nflags=[ HAS_CODE ' + (cfg.debug ? 'DEBUGGABLE' : '') + ' ]');
else if (cmd === 'shell pm list packages -e ai.wondry.portal') { if (cfg.wondry) out('package:ai.wondry.portal'); }
else if (cmd.includes('SETUP_STATUS')) out('Broadcast completed: result=-1, data="SPARKADE_SETUP_V1;state=' + (cfg.state || 'registered') + ';code=ABCD-2345;version=${appVersion};origin=https://sparkade.dev;"');
else out('OK');
`;

function fixture(t, config = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'sparkade-installer-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'uname'), '#!/bin/sh\nprintf "Darwin\\n"\n', { mode: 0o755 });
  writeFileSync(join(bin, 'adb'), fakeAdb, { mode: 0o755 });
  const apk = join(dir, 'test.apk');
  writeFileSync(apk, 'fixture: no real device or network is used');
  const sha = createHash('sha256').update(readFileSync(apk)).digest('hex');
  const state = join(dir, 'setup');
  const cfg = {
    log: join(dir, 'adb.jsonl'),
    home: join(dir, 'home'),
    verifier: join(dir, 'verifier'),
    wifi: join(dir, 'wifi'),
    childEnv: join(dir, 'child-env'),
    ...config,
  };
  const run = (extra = [], defaults = true, answers = null) =>
    spawnSync(
      answers ? 'python3' : 'bash',
      [
        ...(answers ? ['scripts/test/portal-installer-pty.py', 'bash'] : []),
        ...(config.trace ? ['-ax'] : []),
        installer,
        ...(answers ? [] : ['--non-interactive']),
        '--serial',
        'TESTPORTAL',
        '--adb',
        join(bin, 'adb'),
        ...(defaults ? ['--apk', apk, '--sha256', sha] : []),
        ...extra,
      ],
      {
        encoding: 'utf8',
        timeout: answers ? 25000 : 10000,
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          SPARKADE_PORTAL_SETUP_DIR: state,
          SPARKADE_TEST_CONFIG: JSON.stringify(cfg),
          SPARKADE_TEST_ANSWERS: JSON.stringify(answers),
          ...(config.trace ? { WIFI_PASSWORD: 'inherited', password_again: 'inherited' } : {}),
        },
      },
    );
  const calls = () =>
    existsSync(cfg.log) ? readFileSync(cfg.log, 'utf8').trim().split('\n').map(JSON.parse) : [];
  return { run, calls, state, cfg, apk };
}

test('a signed-release install grants media, sets Home, confirms registration and preserves recovery on rerun', (t) => {
  const f = fixture(t);
  let result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const backup = join(f.state, 'devices/TESTPORTAL/previous-home.txt');
  assert.equal(readFileSync(backup, 'utf8'), 'com.meta.launcher/.Home\n');
  assert.match(result.stdout, /Production registration confirmed/);
  result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(readFileSync(backup, 'utf8'), 'com.meta.launcher/.Home\n');
  assert.ok(
    f
      .calls()
      .some((a) => a.join(' ').includes('pm grant dev.sparkade.kiosk android.permission.CAMERA')),
  );
  assert.ok(!f.calls().some((a) => /uninstall|clear|tcpip|reverse/.test(a.join(' '))));
  assert.match(
    readFileSync(join(f.state, 'devices/TESTPORTAL/result.txt'), 'utf8'),
    /registration=registered/,
  );
});
test('a Portal that starts in the arcade menu keeps doing so, though Android forgets it on install', (t) => {
  const f = fixture(t, { forgetsHome: true });
  const menu = 'dev.portalarcade/.MenuActivity';
  writeFileSync(f.cfg.home, menu);
  for (let run = 0; run < 2; run++) {
    const result = f.run();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /still starts in the arcade menu/);
    assert.equal(readFileSync(f.cfg.home, 'utf8'), menu);
  }
  const taken = f.run(['--make-home']);
  assert.equal(taken.status, 0, taken.stdout + taken.stderr);
  assert.match(readFileSync(f.cfg.home, 'utf8'), /^dev\.sparkade\.kiosk\//);
  // From then on it starts in Sparkade, and recovery still knows the menu.
  assert.equal(f.run(['--restore-home'], false).status, 0);
  assert.equal(readFileSync(f.cfg.home, 'utf8'), menu);
});
test('an arcade menu is kept when an interrupted install left no start screen', (t) => {
  const f = fixture(t);
  writeFileSync(f.cfg.home, 'dev.portalarcade/.MenuActivity');
  assert.equal(f.run().status, 0);
  writeFileSync(f.cfg.home, 'android/com.android.internal.app.ResolverActivity');
  const result = f.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(readFileSync(f.cfg.home, 'utf8'), 'dev.portalarcade/.MenuActivity');
});
test('wrong APK hash stops before any device changes', (t) => {
  const f = fixture(t);
  const result = f.run(['--sha256', '0'.repeat(64)]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /checksum mismatch/);
  assert.ok(!f.calls().some((a) => a.includes('shell') || a.includes('install')));
});
test('unavailable/unauthorized explicit serial is never replaced by another connected device', (t) => {
  const f = fixture(t);
  const result = f.run(['--serial', 'UNAUTHORIZED']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /unavailable or unauthorized/);
  assert.ok(!f.calls().some((a) => a.includes('install')));
});
test('a phone cannot be provisioned accidentally', (t) => {
  const f = fixture(t, { model: 'Pixel 9' });
  assert.equal(f.run().status, 1);
  assert.ok(!f.calls().some((a) => a.includes('install')));
});
test('signature mismatch never falls back to uninstalling or resetting the kiosk', (t) => {
  const f = fixture(t, { installFail: true });
  const result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /do NOT uninstall or clear data/);
  assert.ok(!f.calls().some((a) => /uninstall|clear|set-home-activity/.test(a.join(' '))));
});
test('a debug build cannot be reported as provisioned', (t) => {
  const f = fixture(t, { debug: true });
  assert.equal(f.run().status, 1);
  assert.ok(!f.calls().some((a) => a.join(' ').includes('set-home-activity')));
});
test('pairing is an explicit incomplete result and prints the admin code without claiming registration', (t) => {
  const f = fixture(t, { state: 'pairing' });
  const result = f.run();
  assert.equal(result.status, 2, result.stdout + result.stderr);
  assert.match(result.stdout, /ABCD-2345/);
  assert.match(result.stdout, /https:\/\/sparkade.dev\/admin\/kiosks/);
  assert.doesNotMatch(result.stdout, /Setup complete|Production registration confirmed/);
  assert.doesNotMatch(
    readFileSync(join(f.state, 'devices/TESTPORTAL/result.txt'), 'utf8'),
    /ABCD-2345/,
  );
});
test('revoked enrollment is not automatically replaced', (t) => {
  const f = fixture(t, { state: 'revoked' });
  const result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /will not silently replace/);
});
test('retired Wondry needs an explicit operator choice and keeps its data', (t) => {
  const f = fixture(t, { wondry: true });
  assert.equal(f.run().status, 1);
  assert.ok(!f.calls().some((a) => a.includes('disable-user')));
  const result = f.run(['--disable-wondry']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.ok(
    f.calls().some((a) => a.join(' ').includes('pm disable-user --user 0 ai.wondry.portal')),
  );
  assert.ok(!f.calls().some((a) => a.includes('uninstall')));
});
test('launcher recovery uses the original backup without deleting Sparkade', (t) => {
  const f = fixture(t);
  assert.equal(f.run().status, 0);
  const result = f.run(['--restore-home'], false);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(readFileSync(f.cfg.home, 'utf8'), 'com.meta.launcher/.Home');
  assert.equal(
    readFileSync(join(f.state, 'devices/TESTPORTAL/previous-high-contrast.txt'), 'utf8'),
    'null\n',
  );
  assert.ok(
    f
      .calls()
      .some((a) => a.join(' ').endsWith('shell settings delete secure high_text_contrast_enabled')),
  );
});

test('verifier changes are explicit, backed up once, and restored with the launcher', (t) => {
  const f = fixture(t);
  assert.equal(f.run().status, 0);
  assert.ok(!f.calls().some((a) => a.join(' ').includes('put global package_verifier_enable')));
  assert.equal(f.run(['--enable-device-updates']).status, 0);
  assert.equal(readFileSync(f.cfg.verifier, 'utf8'), '0');
  assert.equal(f.run(['--enable-device-updates']).status, 0);
  assert.equal(
    readFileSync(join(f.state, 'devices/TESTPORTAL/previous-verifier.txt'), 'utf8'),
    '1\n',
  );
  assert.equal(f.run(['--restore-home'], false).status, 0);
  assert.equal(readFileSync(f.cfg.verifier, 'utf8'), '1');
});

test('non-interactive setup never requests or reconfigures Wi-Fi credentials', (t) => {
  const f = fixture(t);
  assert.equal(f.run().status, 0);
  assert.ok(!f.calls().some((a) => a.join(' ').includes('wifi-setup')));
});

function wifiAnswers(ssid, password) {
  return [
    ['Install/update Sparkade', 'y'],
    ['Enable on-device Sparkade updates?', 'n'],
    ['Choose [1]:', '2'],
    ['blank to go back):', ssid],
    ['certificate [1]:', '1'],
    ['Is this a hidden network', 'n'],
    ['Wi-Fi password (hidden):', password],
    ['Repeat password (hidden):', password],
  ];
}

test('Terminal Wi-Fi credentials preserve shell characters over stdin and never appear in arguments or records', (t) => {
  const f = fixture(t);
  const ssid = 'Guest " $() ` café';
  const password = '$pa"ss\\word;$(x)';
  const result = f.run([], true, wifiAnswers(ssid, password));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const payload = readFileSync(f.cfg.wifi, 'utf8').split('\n');
  assert.equal(payload[0], 'SPARKADE_WIFI_V1');
  assert.equal(payload[1], 'wpa2');
  assert.equal(Buffer.from(payload[2], 'hex').toString(), ssid);
  assert.equal(Buffer.from(payload[3], 'hex').toString(), password);
  assert.ok(!JSON.stringify(f.calls()).includes(password));
  assert.ok(!JSON.stringify(f.calls()).includes(payload[3]));
  assert.ok(!result.stdout.includes(password), 'hidden input was echoed');
  for (const name of ['device-info.txt', 'result.txt']) {
    const record = readFileSync(join(f.state, 'devices/TESTPORTAL', name), 'utf8');
    assert.ok(!record.includes(password));
    assert.ok(!record.includes(ssid));
  }
  assert.match(result.stdout, /Wi-Fi connected/);
});

test('failed Wi-Fi connection returns to the setup menu without claiming network success', (t) => {
  const f = fixture(t, { wifiState: 'connection_failed' });
  const answers = [...wifiAnswers('Test Guest', 'fixture-only'), ['Choose [1]:', '1']];
  const result = f.run([], true, answers);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Wi-Fi connection was not confirmed/);
  assert.doesNotMatch(result.stdout, /Wi-Fi connected/);
});

test('a stale Wi-Fi success cannot confirm a different request', (t) => {
  const f = fixture(t, { staleWifi: true });
  const answers = [...wifiAnswers('Test Guest', 'fixture-only'), ['Choose [1]:', '1']];
  const result = f.run([], true, answers);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Wi-Fi connection was not confirmed/);
  assert.doesNotMatch(result.stdout, /Wi-Fi connected/);
});

test('tracing and inherited exported variables cannot expose entered Wi-Fi passwords', (t) => {
  const f = fixture(t, { trace: true });
  const password = 'private-fixture-pass';
  const result = f.run([], true, wifiAnswers('Fixture Guest', password));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.ok(!(result.stdout + result.stderr).includes(password));
  assert.ok(!readFileSync(f.cfg.childEnv, 'utf8').includes(password));
});
