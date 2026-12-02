const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { test } = require('node:test');
const {
  buildCanonicalSignPayload, compareVersions, createHotUpdateManager, extractSafeZip, isAllowedUpdateUrl,
  resolveActiveUiRoot, verifyEd25519Payload,
} = require('../electron/hot-update.cjs');
const { createZipBuffer } = require('../scripts/build-hot-patch.cjs');

const keys = crypto.generateKeyPairSync('ed25519');
const publicKeyPem = keys.publicKey.export({ type: 'spki', format: 'pem' });
const productId = 'telemetry';
const nativeVersion = '2.1.0';
const origin = 'https://api.arknightsprts.ggff.net';

function workspace(t) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prts-hot-update-'));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));
  const root = path.join(userDataDir, 'hot-update');
  const slots = path.join(root, 'slots');
  const stateFile = path.join(root, 'state.json');
  const builtinDistDir = path.join(userDataDir, 'dist');
  fs.mkdirSync(slots, { recursive: true });
  function makeSlot(version, id = productId, slotNativeVersion = nativeVersion) {
    const slotDir = path.join(slots, `ui-${version}`);
    fs.mkdirSync(slotDir, { recursive: true });
    fs.writeFileSync(path.join(slotDir, 'index.html'), '<h1>UI patch</h1>');
    fs.writeFileSync(path.join(slotDir, 'product.json'), JSON.stringify({ id }));
    return { slotDir, version, nativeVersion: slotNativeVersion, failures: 0 };
  }
  return {
    userDataDir, builtinDistDir, makeSlot, slots, root, stateFile,
    getSaved: () => JSON.parse(fs.readFileSync(stateFile, 'utf8')),
    writeSaved: (state) => fs.writeFileSync(stateFile, JSON.stringify(state)),
  };
}

function signEntry(kind, version, bytes) {
  const entry = {
    kind, version, product: productId, minNativeVersion: nativeVersion,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'), size: bytes.length,
    url: `${origin}/${kind}/${version}`,
  };
  const payload = buildCanonicalSignPayload(entry);
  return { ...entry, signature: crypto.sign(null, Buffer.from(payload), keys.privateKey).toString('base64') };
}

function patchWorkspace(t) {
  const { userDataDir: tmp, builtinDistDir: dist } = workspace(t);
  // Build against a disposable key pair without accessing a release signing key.
  for (const file of ['scripts/build-hot-patch.cjs', 'electron/hot-update.cjs']) {
    const copy = path.join(tmp, file);
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    fs.copyFileSync(path.resolve(__dirname, '..', file), copy);
  }
  fs.writeFileSync(path.join(tmp, 'electron', 'hot-update-pubkey.cjs'),
    'module.exports = ' + JSON.stringify({ publicKeyPem, keyId: 'test-only' }));
  const script = path.join(tmp, 'scripts', 'build-hot-patch.cjs');
  const { buildHotPatch } = require(script);
  const key = path.join(tmp, 'test.pem');
  fs.writeFileSync(key, keys.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, 'index.html'), 'ui');
  fs.writeFileSync(path.join(dist, 'product.json'), '{"id":"stronghold"}');
  return { script, buildHotPatch, key, dist, tmp };
}

test('full UI patch skips BGM by default and includes it when static directories are requested', (t) => {
  const { buildHotPatch, key, dist, tmp } = patchWorkspace(t);
  fs.mkdirSync(path.join(dist, 'assets', 'bgm'), { recursive: true });
  const audio = Buffer.alloc(3 * 1024 * 1024, 42);
  fs.writeFileSync(path.join(dist, 'assets', 'bgm', 'clip1.mp3'), audio);
  for (const folder of ['fonts', 'avatars']) {
    fs.mkdirSync(path.join(dist, 'assets', folder));
    fs.writeFileSync(path.join(dist, 'assets', folder, 'sample'), 'static');
  }
  const android = buildHotPatch({
    platform: 'android', dist, out: tmp, key, product: 'stronghold', version: '2.1.0-p1', minNativeVersion: '2.1.0',
  });
  assert.equal(path.basename(android.zipPath), 'PRTS-HotUI-stronghold-android-2.1.0-p1.zip');
  assert.equal(path.basename(android.manifestPath), 'PRTS-HotUI-stronghold-android-2.1.0-p1.manifest.json');
  assert.equal(JSON.parse(fs.readFileSync(android.manifestPath)).platform, 'android');
  const androidDest = path.join(tmp, 'android');
  extractSafeZip(fs.readFileSync(android.zipPath), androidDest);
  assert.deepEqual(fs.readdirSync(androidDest).sort(), ['index.html', 'product.json']);
  assert.throws(() => buildHotPatch({ product: 'stronghold', platform: 'ios' }), /--platform/);
  for (const include of [false, true]) {
    const { zipPath } = buildHotPatch({
      dist, out: tmp, key, product: 'stronghold', version: '2.1.0-p1', minNativeVersion: '2.1.0',
      ...(include ? { includeStaticDirs: true } : {}),
    });
    const dest = path.join(tmp, include ? 'with-static' : 'default');
    extractSafeZip(fs.readFileSync(zipPath), dest);
    assert.equal(fs.readFileSync(path.join(dest, 'index.html'), 'utf8'), 'ui');
    const mp3 = path.join(dest, 'assets', 'bgm', 'clip1.mp3');
    assert.equal(fs.existsSync(mp3), include);
    if (include) assert.deepEqual(fs.readFileSync(mp3), audio);
  }
});

test('allowlisted static files reach the extracted ZIP through the CLI', t => {
  const { script, key, dist, tmp } = patchWorkspace(t);
  const dir = path.join(dist, 'assets', 'avatars');
  fs.mkdirSync(dir, {recursive:true});
  for (const name of ['new.png', 'second.png', 'old.png']) fs.writeFileSync(path.join(dir,name),name);
  execFileSync(process.execPath, [script, '--product', 'stronghold', '--dist', dist, '--out', tmp, '--key', key,
    '--native-versions', '2.0.1', '--patch', '1', '--include-assets', 'assets\\avatars\\new.png,assets/avatars/second.png,index.html']);
  const dest = path.join(tmp, 'extracted');
  extractSafeZip(fs.readFileSync(path.join(tmp,'PRTS-HotUI-stronghold-p1.zip')),dest);
  assert.deepEqual(fs.readdirSync(path.join(dest,'assets','avatars')).sort(), ['new.png','second.png']);
  assert.equal(fs.readFileSync(path.join(dest,'assets','avatars','new.png'),'utf8'),'new.png');
});

test('asset whitelist rejects missing, unsafe, repeated and non-regular entries and shares both extraction limits', t => {
  const { buildHotPatch, key, dist, tmp } = patchWorkspace(t);
  const build = includeAssets => buildHotPatch({product:'stronghold', key, dist, out:tmp, nativeVersions:'2.0.1', patch:1, includeAssets});
  const dir = path.join(dist,'assets','avatars');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'a.png'),'a');
  assert.throws(()=>build('assets/avatars/missing.png'),/Missing.*missing.png/);
  assert.throws(()=>build('assets/avatars'),/Unsupported/);
  assert.throws(()=>build(['assets/avatars/a.png','assets\\avatars\\A.png']),/Duplicate/);
  for (const name of ['../out','/etc/test','C:\\file','assets/../test','\\\\server\\test','assets/avatars/nul']) {
    assert.throws(()=>build(name),/Unsafe/);
  }
  fs.symlinkSync(tmp,path.join(dir,'linked'),process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(()=>build('assets/avatars/linked/test.pem'),/Unsupported/);
  fs.writeFileSync(path.join(dir,'big'),'');
  fs.truncateSync(path.join(dir,'big'),30*1024*1024);
  assert.throws(()=>build('assets/avatars/big'),/limits/);
  for (let i=0;i<498;i++) fs.writeFileSync(path.join(dist,'chunk'+i),'');
  assert.throws(()=>build('assets/avatars/a.png'),/limits/);
});

test('multi-native build signs one ZIP independently for each native version', (t) => {
  const { buildHotPatch, key, dist, tmp, script } = patchWorkspace(t);
  const nativeVersions = ['2.2.0', '2.2.3', '2.4.0'];
  const out = path.join(tmp, 'out');
  const options = { product: 'stronghold', key, dist, out, nativeVersions, patch: '1', notes: 'shared UI' };
  const { zipPath, manifestPath } = buildHotPatch(options);
  const basename = 'PRTS-HotUI-stronghold-p1';
  assert.deepEqual(fs.readdirSync(out).sort(), [basename + '.manifest.json', basename + '.zip']);
  const zip = fs.readFileSync(zipPath);
  const sha256 = crypto.createHash('sha256').update(zip).digest('hex');
  const manifest = JSON.parse(fs.readFileSync(manifestPath));
  assert.equal(manifest.ui, null);
  assert.deepEqual(Object.keys(manifest.uiByNative), nativeVersions);
  for (const nv of nativeVersions) {
    const entry = manifest.uiByNative[nv];
    assert.deepEqual(entry, {
      kind: 'ui', product: options.product, version: `${nv}-p1`, minNativeVersion: nv, maxNativeVersion: nv,
      notes: options.notes, url: `https://api.arknightsprts.ggff.net/releases/hot-p1/${basename}.zip`,
      sha256, size: zip.length, signature: entry.signature, keyId: 'test-only',
    });
    assert.ok(verifyEd25519Payload(buildCanonicalSignPayload(entry), entry.signature, publicKeyPem));
  }

  execFileSync(process.execPath, [script, '--product', 'stronghold', '--platform', 'android', '--dist', dist,
    '--out', out, '--key', key, '--native-versions', '2.2.0,2.4.0,2.2.0', '--patch', '0',
    '--default-native', '2.2.0', '--url-base', origin + '/custom']);
  const android = JSON.parse(fs.readFileSync(path.join(out, 'PRTS-HotUI-stronghold-android-p0.manifest.json')));
  assert.deepEqual(Object.keys(android.uiByNative), ['2.2.0', '2.4.0']);
  assert.deepEqual(android.ui, android.uiByNative['2.2.0']);
  assert.equal(android.ui.url, origin + '/custom/PRTS-HotUI-stronghold-android-p0.zip');
  for (const patch of ['-1', '01', '1.5', undefined]) {
    assert.throws(() => buildHotPatch({ ...options, patch }), /--patch/);
  }
  for (const nativeVersions of [[], '2.2.0,', ['2.2.0-p1'], ['2.02.0']]) {
    assert.throws(() => buildHotPatch({ ...options, nativeVersions }), /--native-versions/);
  }
  assert.throws(() => buildHotPatch({ ...options, defaultNative: '2.3.0' }), /--default-native/);
});

test('Android pins the desktop Ed25519 key and key ID', () => {
  const java = fs.readFileSync(path.resolve(__dirname, '../android/src/com/prts/stronghold/mobile/HotUpdateManager.java'), 'utf8');
  const desktop = require('../electron/hot-update-pubkey.cjs');
  assert.ok(java.includes(`KEY_ID = ${JSON.stringify(desktop.keyId)}`));
  assert.ok(java.includes(`PUBLIC_KEY_PEM = ${JSON.stringify(desktop.publicKeyPem)}`));
});

test('native and patch versions sort numerically', () => {
  assert.equal(compareVersions('2.1.0-p1', '2.1.0'), 1);
  assert.equal(compareVersions('2.1.0-p10', '2.1.0-p2'), 1);
  assert.equal(compareVersions('2.1.0-p1', '2.1.0-p2'), -1);
  assert.equal(compareVersions('2.1.1', '2.1.0-p99'), 1);
  assert.equal(compareVersions('2.1.0', '2.1.0'), 0);
});

test('canonical Ed25519 signature binds all signed metadata', () => {
  const entry = signEntry('ui', '2.1.0-p1', Buffer.from('zip bytes'));
  const payload = buildCanonicalSignPayload(entry);
  assert.equal(payload, ['prts-hot-update-v1', 'ui', productId, '2.1.0-p1', nativeVersion, entry.sha256, '9'].join('\n'));
  assert.equal(buildCanonicalSignPayload({ ...entry, sha256: entry.sha256.toUpperCase() }), payload);
  assert.equal(verifyEd25519Payload(payload, entry.signature, publicKeyPem), true);
  for (const [key, value] of Object.entries({
    kind: 'data', version: '2.1.0-p2', product: 'stronghold', minNativeVersion: '2.1.1', sha256: '0'.repeat(64), size: 10,
  })) {
    assert.equal(verifyEd25519Payload(buildCanonicalSignPayload({ ...entry, [key]: value }), entry.signature, publicKeyPem), false, key);
  }
  assert.equal(verifyEd25519Payload(payload, ` ${entry.signature}`, publicKeyPem), false);
  assert.equal(verifyEd25519Payload(payload, entry.signature, 'bad key'), false);
});

test('download URLs require a trusted HTTPS host or opt-in localhost', () => {
  assert.equal(isAllowedUpdateUrl(`${origin}/ui`), true);
  assert.equal(isAllowedUpdateUrl('https://api.prts325.top/releases/ui.zip'), true);
  const local = 'http://127.0.0.1:8080/ui';
  assert.equal(isAllowedUpdateUrl(local), false);
  assert.equal(isAllowedUpdateUrl(local, { allowLocalhost: true }), true);
  assert.equal(isAllowedUpdateUrl('https://github.com.example/ui'), false);
  assert.equal(isAllowedUpdateUrl('https://example@github.com/ui'), false);
});

test('ZIP round trips stored and deflated files with nested Unicode names', (t) => {
  const { root } = workspace(t);
  const files = [
    { name: 'index.html', data: '<p>ok</p>', compress: false },
    { name: 'assets/子目录/战报.txt', data: '战报'.repeat(200) },
  ];
  const zip = createZipBuffer(files);
  assert.equal(zip.readUInt16LE(8), 0);
  const secondHeader = 30 + Buffer.byteLength(files[0].name) + Buffer.byteLength(files[0].data);
  assert.equal(zip.readUInt16LE(secondHeader + 8), 8);
  extractSafeZip(zip, root);
  for (const file of files) assert.equal(fs.readFileSync(path.join(root, file.name), 'utf8'), file.data);
});

test('ZIP rejects invalid names, too many files, oversized output and corrupt CRC', (t) => {
  const { root } = workspace(t);
  for (const name of ['../escape.txt', '/escape.txt', '\\escape.txt', 'C:/escape.txt', 'x/..\\escape.txt', 'bad\0.txt']) {
    assert.throws(() => extractSafeZip(createZipBuffer([{ name, data: 'x' }]), root), /Unsafe ZIP path/);
  }
  const bomb = createZipBuffer([{ name: 'bomb.txt', data: Buffer.alloc(30 * 1024 * 1024 + 1) }]);
  assert.throws(() => extractSafeZip(bomb, root), /size limit/);
  const zip = createZipBuffer([{ name: 'bad.txt', data: 'x' }]);
  assert.throws(() => extractSafeZip(zip, root, { maxFiles: 0 }), /file limit/);
  zip[30 + 'bad.txt'.length] ^= 1;
  assert.throws(() => extractSafeZip(zip, root), /CRC32/);
  assert.equal(fs.existsSync(path.join(root, 'bad.txt')), false);
});

test('startup rolls back the third attempt to stable, or to builtin when it has no stable UI', (t) => {
  const fixture = workspace(t);
  const select = () => resolveActiveUiRoot({ ...fixture, productId, nativeVersion });
  const pendingUi = fixture.makeSlot('2.1.0-p2');
  const activeUi = fixture.makeSlot('2.1.0-p1');
  fixture.writeSaved({ pendingUi, activeUi });
  assert.equal(select().activeKind, 'pending');
  assert.equal(fixture.getSaved().pendingUi.failures, 1);
  assert.equal(select().activeKind, 'pending');
  assert.equal(fixture.getSaved().pendingUi.failures, 2);
  assert.equal(select().uiRoot, activeUi.slotDir);
  assert.equal(fixture.getSaved().pendingUi, undefined);
  assert.equal(fixture.getSaved().lastRollbackReason, 'startup-failure-limit');
  fixture.writeSaved({ pendingUi: { ...pendingUi, failures: 2 } });
  assert.deepEqual(select(), { uiRoot: fixture.builtinDistDir, activeKind: 'builtin', uiVersion: nativeVersion, rolledBack: true });
});

test('startup discards old-native, outside-slot and cross-product references and reads corrupt state safely', (t) => {
  const fixture = workspace(t);
  const select = () => resolveActiveUiRoot({ ...fixture, productId, nativeVersion });
  const old = fixture.makeSlot('2.0.0-p1', productId, '2.0.0');
  const mismatched = fixture.makeSlot('2.1.0-p2', 'stronghold');
  fixture.writeSaved({ activeUi: old, pendingUi: mismatched });
  assert.equal(select().uiRoot, fixture.builtinDistDir);
  assert.deepEqual(fixture.getSaved(), {});
  fixture.writeSaved({ pendingUi: { ...old, nativeVersion, slotDir: path.dirname(fixture.slots) } });
  assert.equal(select().activeKind, 'builtin');
  assert.deepEqual(fixture.getSaved(), {});
  fs.writeFileSync(fixture.stateFile, '{invalid');
  assert.equal(select().activeKind, 'builtin');
});

test('manager applies data live, stages UI on demand, promotes healthy UI and rolls back a crashed patch', async (t) => {
  const fixture = workspace(t);
  const data = Buffer.from(JSON.stringify({ announcement: '维护公告', bossRoutes: ['R1'] }));
  const zip = createZipBuffer([
    { name: 'index.html', data: '<p>patch</p>' },
    { name: 'product.json', data: JSON.stringify({ id: productId }) },
    { name: 'assets/ui.js', data: 'true;' },
  ]);
  const makeUi = (patch) => signEntry('ui', `2.1.0-p${patch}`, zip);
  const native = { version: '2.1.1', downloadUrl: 'https://github.com/owner/repo/releases/download/v2.1.1/app.exe' };
  const manifest = { schemaVersion: 1, product: productId, data: signEntry('data', '1.0.0', data), ui: makeUi(2), native };
  let dataFetches = 0;
  let restarts = 0;
  const reloads = [];
  const events = [];
  const opened = [];
  const prior = fixture.makeSlot('2.1.0-p1');
  const obsolete = fixture.makeSlot('2.1.0-p0');
  fixture.writeSaved({ activeUi: prior, previousUi: obsolete });
  const options = {
    ...fixture, product: { id: productId }, nativeVersion, publicKeyPem,
    openExternal: (url) => opened.push(url), relaunchApp: () => restarts++,
    getMainWindow: () => ({
      loadURL: (url) => reloads.push(url),
      webContents: { send: (channel, state) => events.push([channel, state]) },
    }),
    fetchImpl: async (request) => {
      const url = new URL(request);
      if (url.pathname === '/v1/manifest.json') {
        assert.equal(url.searchParams.get('product'), productId);
        assert.equal(url.searchParams.get('platform'), process.platform === 'win32' ? 'win' : process.platform);
        assert.equal(url.searchParams.get('native'), nativeVersion);
        return Response.json(manifest);
      }
      if (url.pathname.startsWith('/data/')) {
        dataFetches++;
        return new Response(data);
      }
      assert.equal(url.hostname, 'api.prts325.top');
      assert.equal(url.pathname, new URL(manifest.ui.url).pathname);
      return new Response(new ReadableStream({ start(controller) {
        controller.enqueue(zip.subarray(0, 32));
        controller.enqueue(zip.subarray(32));
        controller.close();
      } }));
    },
  };
  const start = () => {
    const manager = createHotUpdateManager(options);
    t.after(() => manager.dispose());
    return manager;
  };
  let manager = start();
  const handlers = new Map();
  manager.installHotUpdateIpc({ handle: (name, handle) => handlers.set(name, handle) }, (event) => event.trusted);
  assert.equal(handlers.size, 7);
  for (const handler of handlers.values()) assert.equal(handler({ trusted: false }), undefined);
  assert.equal(handlers.get('hot-update-get')({ trusted: true }).activeKind, 'stable');
  manager.applyAndRestart();
  assert.equal(restarts, 0);
  const checked = await manager.checkForUpdates();
  assert.equal(checked.status, 'available');
  assert.equal(checked.announcement, '维护公告');
  assert.equal(checked.activeData.version, '1.0.0');
  assert.equal(checked.availableUi.version, '2.1.0-p2');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(fixture.root, 'data', '1.0.0.json'))), JSON.parse(data));
  manager.openNativeDownload();
  assert.deepEqual(opened, [native.downloadUrl]);
  assert.equal((await manager.downloadAndStageUi()).status, 'ready-to-restart');
  assert.equal(restarts, 0);
  assert.equal(manager.getUiRoot(), prior.slotDir);
  assert.deepEqual(fixture.getSaved().pendingUi.failures, 0);
  assert.ok(events.some(([channel, { downloadProgress }]) => channel === 'hot-update-state' && downloadProgress > 0 && downloadProgress < 100));
  manager.applyAndRestart();
  assert.equal(restarts, 1);
  manager.dispose();

  manager = start();
  assert.equal(manager.getPublicState().activeKind, 'pending');
  assert.equal(fixture.getSaved().pendingUi.failures, 1);
  assert.equal(fs.readFileSync(path.join(manager.getUiRoot(), 'assets', 'ui.js'), 'utf8'), 'true;');
  const stableRoot = manager.getUiRoot();
  assert.equal(manager.confirmHealthy().activeKind, 'stable');
  assert.equal(fixture.getSaved().previousUi.slotDir, prior.slotDir);
  assert.equal(fixture.getSaved().activeUi.failures, 0);
  assert.equal(fs.existsSync(obsolete.slotDir), false);
  assert.equal(manager.handleRendererGone(), false);
  manifest.ui = makeUi(3);
  await manager.checkForUpdates();
  assert.equal(dataFetches, 1);
  await manager.downloadAndStageUi();
  manager.dispose();

  manager = start();
  assert.equal(manager.getPublicState().activeKind, 'pending');
  assert.equal(manager.handleRendererGone(), true);
  assert.equal(manager.getUiRoot(), stableRoot);
  assert.equal(manager.getPublicState().lastRollbackReason, 'renderer-gone');
  assert.equal(fixture.getSaved().pendingUi, undefined);
  assert.deepEqual(reloads, ['prts://app/']);
  manager.rollbackToBuiltin();
  assert.equal(manager.getUiRoot(), fixture.builtinDistDir);
  assert.equal(restarts, 2);
});

test('unconfirmed pending UI times out and reloads the builtin UI', async (t) => {
  const fixture = workspace(t);
  fixture.writeSaved({ pendingUi: fixture.makeSlot('2.1.0-p1') });
  const reloads = [];
  const manager = createHotUpdateManager({
    ...fixture, product: { id: productId }, nativeVersion, publicKeyPem, watchdogMs: 5,
    getMainWindow: () => ({ loadURL: (url) => reloads.push(url) }),
  });
  t.after(() => manager.dispose());
  assert.equal(manager.getPublicState().activeKind, 'pending');
  await delay(25);
  assert.equal(manager.getUiRoot(), fixture.builtinDistDir);
  assert.equal(manager.getPublicState().lastRollbackReason, 'watchdog-timeout');
  assert.deepEqual(reloads, ['prts://app/']);
});

test('an incompatible UI offers the native update and modified download bytes cannot be staged', async (t) => {
  const fixture = workspace(t);
  const bytes = Buffer.from('original');
  const entry = signEntry('ui', '2.1.1-p1', bytes);
  const manifest = {
    schemaVersion: 1, product: productId, ui: { ...entry, minNativeVersion: '2.1.1' },
    native: { version: nativeVersion, downloadUrl: 'https://github.com/owner/repo/releases/download/v2.1.0/app.exe' },
  };
  let downloads = 0;
  const manager = createHotUpdateManager({
    ...fixture, product: { id: productId }, nativeVersion, publicKeyPem,
    fetchImpl: async (url) => {
      if (new URL(url).pathname === '/v1/manifest.json') return Response.json(manifest);
      downloads++;
      return new Response('modified');
    },
  });
  t.after(() => manager.dispose());
  let state = await manager.checkForUpdates();
  assert.equal(state.availableUi, null);
  assert.deepEqual(state.nativeUpdate, manifest.native);
  assert.equal(downloads, 0);
  manifest.ui = entry;
  state = await manager.checkForUpdates();
  assert.equal(state.availableUi.version, entry.version);
  state = await manager.downloadAndStageUi();
  assert.equal(state.status, 'error');
  assert.match(state.error, /SHA-256 mismatch/);
  assert.equal(state.stagedUiVersion, null);
  assert.deepEqual(fs.readdirSync(fixture.slots), []);
});

test('rollbackToPrevious restores previousUi first and falls back to builtin when no previous slot exists', (t) => {
  const fixture = workspace(t);
  const prev = fixture.makeSlot('2.1.0-p1');
  const active = fixture.makeSlot('2.1.0-p2');
  const pending = fixture.makeSlot('2.1.0-p3');
  fixture.writeSaved({ activeUi: active, previousUi: prev, pendingUi: pending });

  let restarts = 0;
  const start = () => {
    const manager = createHotUpdateManager({
      ...fixture,
      product: { id: productId },
      nativeVersion,
      publicKeyPem,
      relaunchApp: () => restarts++,
    });
    t.after(() => manager.dispose());
    return manager;
  };

  let manager = start();
  const handlers = new Map();
  manager.installHotUpdateIpc({ handle: (name, handle) => handlers.set(name, handle) }, (event) => event.trusted);
  assert.equal(manager.getPublicState().previousUiVersion, '2.1.0-p1');

  // IPC hot-update-rollback invokes rollbackToPrevious: promotes p1 instead of jumping to builtin.
  handlers.get('hot-update-rollback')({ trusted: true });
  assert.equal(restarts, 1);
  assert.equal(manager.getUiRoot(), prev.slotDir);
  assert.equal(manager.getPublicState().activeKind, 'stable');
  assert.equal(manager.getPublicState().uiVersion, '2.1.0-p1');
  assert.equal(manager.getPublicState().previousUiVersion, null);
  assert.equal(manager.getPublicState().lastRollbackReason, 'manual-rollback-previous');
  assert.equal(fixture.getSaved().activeUi.version, '2.1.0-p1');
  assert.equal(fixture.getSaved().previousUi, undefined);
  assert.equal(fixture.getSaved().pendingUi, undefined);

  // Rolling back again with no previousUi falls back to builtin.
  manager = start();
  assert.equal(manager.getPublicState().uiVersion, '2.1.0-p1');
  assert.equal(manager.getPublicState().previousUiVersion, null);
  manager.rollbackToPrevious();
  assert.equal(restarts, 2);
  assert.equal(manager.getUiRoot(), fixture.builtinDistDir);
  assert.equal(manager.getPublicState().activeKind, 'builtin');
  assert.equal(manager.getPublicState().uiVersion, nativeVersion);
  assert.equal(manager.getPublicState().lastRollbackReason, 'manual-rollback');
});

test('hot update falls back to directFetchImpl on ERR_CONNECTION_REFUSED and from cdn host to api host', async (t) => {
  const fixture = workspace(t);
  const zip = createZipBuffer([
    { name: 'index.html', data: '<p>direct-ok</p>' },
    { name: 'product.json', data: JSON.stringify({ id: productId }) },
  ]);
  const entry = signEntry('ui', '2.1.0-p4', zip);
  entry.url = 'https://cdn.arknightsprts.ggff.net/releases/hot-test/ui.zip';
  const manifest = { schemaVersion: 1, product: productId, ui: entry };

  // 1. Primary fetch throws ERR_CONNECTION_REFUSED on cdn -> directFetchImpl succeeds cleanly without proxy.
  const calls1 = [];
  const manager1 = createHotUpdateManager({
    ...fixture,
    product: { id: productId },
    nativeVersion,
    publicKeyPem,
    retryDelayMs: 0,
    fetchImpl: async (url) => {
      calls1.push(['primary', url]);
      if (new URL(url).pathname === '/v1/manifest.json') return Response.json(manifest);
      throw new Error('net::ERR_CONNECTION_REFUSED');
    },
    directFetchImpl: async (url) => {
      calls1.push(['direct', url]);
      return new Response(zip);
    },
  });
  t.after(() => manager1.dispose());
  await manager1.checkForUpdates();
  const staged1 = await manager1.downloadAndStageUi();
  assert.equal(staged1.status, 'ready-to-restart');
  assert.equal(staged1.stagedUiVersion, '2.1.0-p4');
  assert.deepEqual(calls1, [
    ['primary', 'https://api.prts325.top/v1/manifest.json?product=telemetry&platform=' + (process.platform === 'win32' ? 'win' : process.platform) + '&native=' + nativeVersion],
    ['primary', 'https://api.prts325.top/releases/hot-test/ui.zip'],
    ['direct', 'https://api.prts325.top/releases/hot-test/ui.zip'],
  ]);

  // 2. Both primary & direct fail on preferred api.prts325.top -> falls back to api.arknightsprts.ggff.net via directFetchImpl.
  const fixture2 = workspace(t);
  const calls2 = [];
  const manager2 = createHotUpdateManager({
    ...fixture2,
    product: { id: productId },
    nativeVersion,
    publicKeyPem,
    retryDelayMs: 0,
    fetchImpl: async (url) => {
      calls2.push(['primary', url]);
      if (new URL(url).pathname === '/v1/manifest.json') return Response.json(manifest);
      throw new Error('net::ERR_CONNECTION_REFUSED');
    },
    directFetchImpl: async (url) => {
      calls2.push(['direct', url]);
      if (new URL(url).hostname === 'api.prts325.top') {
        throw new Error('net::ERR_TIMED_OUT');
      }
      return new Response(zip);
    },
  });
  t.after(() => manager2.dispose());
  await manager2.checkForUpdates();
  const staged2 = await manager2.downloadAndStageUi();
  assert.equal(staged2.status, 'ready-to-restart');
  assert.equal(staged2.stagedUiVersion, '2.1.0-p4');
  assert.deepEqual(calls2.slice(1), [
    ['primary', 'https://api.prts325.top/releases/hot-test/ui.zip'],
    ['direct', 'https://api.prts325.top/releases/hot-test/ui.zip'],
    ['direct', 'https://api.arknightsprts.ggff.net/releases/hot-test/ui.zip'],
  ]);

  // 3. TimeoutError DOMException ("The operation was aborted due to timeout") retries and falls back across prts325.top <-> ggff.net.
  const fixture3 = workspace(t);
  const calls3 = [];
  const ggffEntry = signEntry('ui', '2.1.0-p4', zip);
  ggffEntry.url = 'https://api.arknightsprts.ggff.net/releases/hot-test/ui.zip';
  const manifest3 = { schemaVersion: 1, product: productId, ui: ggffEntry };
  const manager3 = createHotUpdateManager({
    ...fixture3,
    product: { id: productId },
    nativeVersion,
    publicKeyPem,
    retryDelayMs: 0,
    fetchImpl: async (url) => {
      calls3.push(['primary', url]);
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    },
    directFetchImpl: async (url) => {
      calls3.push(['direct', url]);
      const parsed = new URL(url);
      if (parsed.pathname === '/v1/manifest.json' && parsed.hostname === 'api.prts325.top') {
        throw new Error('net::ERR_CONNECTION_RESET');
      }
      if (parsed.pathname === '/v1/manifest.json') {
        return Response.json(manifest3);
      }
      if (parsed.hostname === 'api.prts325.top') {
        throw new Error('net::ERR_CONNECTION_RESET');
      }
      return new Response(zip);
    },
  });
  t.after(() => manager3.dispose());
  const checked3 = await manager3.checkForUpdates();
  assert.equal(checked3.status, 'available');
  const staged3 = await manager3.downloadAndStageUi();
  assert.equal(staged3.status, 'ready-to-restart');
  assert.deepEqual(calls3, [
    ['primary', 'https://api.prts325.top/v1/manifest.json?product=telemetry&platform=' + (process.platform === 'win32' ? 'win' : process.platform) + '&native=' + nativeVersion],
    ['direct', 'https://api.prts325.top/v1/manifest.json?product=telemetry&platform=' + (process.platform === 'win32' ? 'win' : process.platform) + '&native=' + nativeVersion],
    ['primary', 'https://api.arknightsprts.ggff.net/v1/manifest.json?product=telemetry&platform=' + (process.platform === 'win32' ? 'win' : process.platform) + '&native=' + nativeVersion],
    ['direct', 'https://api.arknightsprts.ggff.net/v1/manifest.json?product=telemetry&platform=' + (process.platform === 'win32' ? 'win' : process.platform) + '&native=' + nativeVersion],
    ['primary', 'https://api.prts325.top/releases/hot-test/ui.zip'],
    ['direct', 'https://api.prts325.top/releases/hot-test/ui.zip'],
    ['primary', 'https://api.arknightsprts.ggff.net/releases/hot-test/ui.zip'],
    ['direct', 'https://api.arknightsprts.ggff.net/releases/hot-test/ui.zip'],
  ]);
});
