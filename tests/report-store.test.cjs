const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const {
  createReportStore,
  installReportStore,
  filenameFromStorageId,
  storageIdFromRecord,
} = require('../electron/report-store.cjs');

function makeTempEnv(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prts-report-store-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const userDataDir = path.join(root, 'userData');
  const defaultDir = path.join(root, 'Documents', 'PRTS Stronghold', 'BattleReports');
  const customDir = path.join(root, 'D-Drive', 'MyReports');
  return { root, userDataDir, defaultDir, customDir };
}

function sampleRecord(match, seenAt, roundsCount = 4) {
  return {
    key: `1:${match}`,
    label: `本地对局 ${match}`,
    seenAt,
    manualNames: { 2: '二号队友' },
    report: {
      match,
      current: roundsCount,
      self: 1,
      names: { 1: '我方', 2: '', 3: '三号', 4: '四号' },
      hp: { 1: 24, 2: 20, 3: 18, 4: 15 },
      eliminated: {},
      rounds: Array.from({ length: roundsCount }, (_, idx) => ({ number: idx + 1, phase: 'settle' })),
    },
  };
}

test('career ledger survives full report rotation and restart', (t) => {
  const env = makeTempEnv(t);
  const store = createReportStore(env);
  const entries = [];
  for (let i = 1; i <= 105; i++) {
    store.saveRecord(sampleRecord(i, i));
    entries.push({ matchKey: String(i), endedAt: i });
  }
  store.upsertCareerEntries(entries);
  store.saveRecord(sampleRecord(106, 106));
  const fresh = createReportStore(env);
  assert.equal(fresh.loadRecords().records.length, 100);
  assert.deepEqual(fresh.loadCareerLedger().entries, entries.reverse());
});

test('career upserts replace duplicate keys, sanitize entries and tolerate corrupted JSON', async (t) => {
  const env = makeTempEnv(t);
  const store = createReportStore(env);
  await Promise.all([
    store.upsertCareerEntriesAsync([{ matchKey: 'a', endedAt: 1 }, { matchKey: 'b', endedAt: 2 }]),
    store.upsertCareerEntriesAsync([JSON.parse('{"matchKey":"a","endedAt":4,"rows":[{"__proto__":{},"prototype":1,"constructor":2,"score":3}]}'),
      { matchKey: ' ' }, { matchKey: 'x', data: '界'.repeat(6000) }]),
  ]);
  assert.deepEqual((await store.loadCareerLedgerAsync()).entries, [
    { matchKey: 'a', endedAt: 4, rows: [{ score: 3 }] }, { matchKey: 'b', endedAt: 2 },
  ]);
  fs.writeFileSync(path.join(env.defaultDir, 'career-ledger.json'), '{');
  assert.deepEqual(store.loadCareerLedger().entries, []);
});

test('async directory migration merges career ledgers and keeps both files on reset', async (t) => {
  const env = makeTempEnv(t);
  const store = createReportStore(env);
  store.setCustomDirectory(env.customDir, { migrate: false });
  store.upsertCareerEntries([{ matchKey: 'destination', endedAt: 1 }, { matchKey: 'both', endedAt: 2 }]);
  store.resetDirectory();
  store.upsertCareerEntries([{ matchKey: 'source', endedAt: 3 }, { matchKey: 'both', endedAt: 4 }]);
  await store.setCustomDirectoryAsync(env.customDir);
  const entries = store.loadCareerLedger().entries;
  assert.deepEqual(entries.map(e => e.endedAt), [4, 3, 1]);
  await store.resetDirectoryAsync();
  assert.equal(store.loadCareerLedger().entries.length, 2);
  await store.setCustomDirectoryAsync(env.customDir, { migrate: false });
  assert.deepEqual(store.loadCareerLedger().entries, entries);
});

test('report-store IPC gates operations before accessing reports, shell or dialogs', async (t) => {
  const { userDataDir, defaultDir, customDir } = makeTempEnv(t);
  const handlers = new Map();
  const opened = [];
  let choices = 0;
  const trusted = {};
  const installed = installReportStore({
    app: { getPath: () => userDataDir }, defaultDirOverride: defaultDir,
    ipcMain: { handle: (name, fn) => handlers.set(name, fn), removeHandler: name => handlers.delete(name) },
    isTrustedSender: event => event === trusted,
    shell: { openPath: async dir => { opened.push(dir); return ''; } },
    dialog: { showOpenDialog: async () => { choices++; return { filePaths: [customDir] }; } },
  });
  const call = (name, event, ...args) => handlers.get('report-store-' + name)(event, ...args);
  const record = sampleRecord(1, 1732780100000);
  const denied = { ok: false, error: 'untrusted' };
  const entries = [{ matchKey: 'one', endedAt: 1 }];
  assert.deepEqual(call('career-upsert', {}, entries), denied);
  assert.deepEqual(call('career-upsert', trusted, entries), { ok: true, count: 1, dir: defaultDir });
  assert.equal(call('career-load', {}), null);
  assert.deepEqual(call('career-clear', {}), denied);
  assert.deepEqual(call('career-load', trusted), { dir: defaultDir, entries });
  assert.deepEqual(call('career-clear', trusted), { ok: true, dir: defaultDir });
  assert.deepEqual(call('career-load', trusted).entries, []);
  t.after(() => {
    installed.dispose();
    assert.equal(handlers.size, 0);
  });
  assert.deepEqual(call('save', {}, record), denied);
  assert.equal(call('load', trusted).records.length, 0);
  const { storageId } = call('save', trusted, record);
  assert.equal(call('load', {}), null);
  assert.deepEqual(call('delete', {}, storageId), denied);
  assert.equal(call('load', trusted).records.length, 1);
  assert.equal(await call('open-dir', {}), false);
  assert.deepEqual(await call('choose-dir', {}), { canceled: true, migratedCount: 0 });
  assert.equal(choices, 0);
  assert.deepEqual(opened, []);
  assert.equal((await call('choose-dir', trusted)).migratedCount, 1);
  assert.equal(call('reset-dir', {}), null);
  assert.equal(await call('open-dir', trusted), true);
  assert.deepEqual(opened, [customDir]);
  assert.equal(call('reset-dir', trusted).config.dir, defaultDir);
  assert.equal(call('delete', trusted, storageId).ok, true);
  assert.equal(call('load', trusted).records.length, 0);
});

test('storageIdFromRecord and filenameFromStorageId sanitize IDs and reject path traversal', () => {
  const id = storageIdFromRecord(sampleRecord(7, 1732780000123));
  assert.equal(id, 'report-1732780000123-7');
  assert.equal(filenameFromStorageId(id), 'report-1732780000123-7.json');
  assert.equal(filenameFromStorageId(`saved:${id}`), 'report-1732780000123-7.json');
  assert.equal(filenameFromStorageId('../escape'), null);
  assert.equal(filenameFromStorageId('report-a/b'), null);
});

test('report-store persists matches atomically across restarts, skips corrupt/demo files, and trims oldest', (t) => {
  const { userDataDir, defaultDir } = makeTempEnv(t);
  const store = createReportStore({ userDataDir, defaultDir, maxReports: 3 });

  // Demo and empty records are skipped cleanly
  assert.equal(store.saveRecord({ ...sampleRecord(1, 1000), key: 'demo:mumu' }).ok, false);
  assert.equal(store.saveRecord(sampleRecord(1, 1000, 0)).ok, false);

  // Save 4 matches -> oldest trimmed down to maxReports=3
  for (let i = 1; i <= 4; i++) {
    const res = store.saveRecord(sampleRecord(i, 1732780000000 + i * 10000, i + 2));
    assert.equal(res.ok, true);
  }
  // Drop a corrupt JSON file into the directory and verify loadRecords ignores it
  fs.writeFileSync(path.join(defaultDir, 'report-9999999999999-bad.json'), '{broken json', 'utf8');

  // Re-instantiate store (simulating fresh app launch / reinstall pointing at Documents)
  const freshStore = createReportStore({ userDataDir, defaultDir, maxReports: 3 });
  const loaded = freshStore.loadRecords();
  assert.equal(loaded.config.isCustom, false);
  assert.equal(loaded.records.length, 3);
  assert.deepEqual(loaded.records.map(r => r.report.match), [4, 3, 2]);
  assert.ok(loaded.records[0].key.startsWith('saved:report-'));
  assert.deepEqual(loaded.records[0].manualNames, { 2: '二号队友' });

  // Delete one saved match
  const delRes = freshStore.deleteRecord(loaded.records[0].key);
  assert.equal(delRes.ok, true);
  assert.equal(freshStore.loadRecords().records.length, 2);
});

test('report-store switches to custom directory with automatic migration and resets cleanly', (t) => {
  const { userDataDir, defaultDir, customDir } = makeTempEnv(t);
  const store = createReportStore({ userDataDir, defaultDir });

  assert.equal(store.saveRecord(sampleRecord(1, 1732780100000)).ok, true);
  assert.equal(store.saveRecord(sampleRecord(2, 1732780200000)).ok, true);

  const switched = store.setCustomDirectory(customDir, { migrate: true });
  assert.equal(switched.migratedCount, 2);
  assert.equal(switched.config.isCustom, true);
  assert.equal(switched.config.dir, path.resolve(customDir));
  assert.equal(switched.records.length, 2);

  // Simulate app restart -> customDir persists via report-storage.json
  const restarted = createReportStore({ userDataDir, defaultDir });
  assert.equal(restarted.getConfig().dir, path.resolve(customDir));
  assert.equal(restarted.getConfig().isCustom, true);
  assert.equal(restarted.loadRecords().records.length, 2);

  // Save a 3rd match exclusively in customDir
  assert.equal(restarted.saveRecord(sampleRecord(3, 1732780300000)).ok, true);
  assert.equal(restarted.loadRecords().records.length, 3);

  // Reset back to defaultDir
  const reset = restarted.resetDirectory();
  assert.equal(reset.config.isCustom, false);
  assert.equal(reset.config.dir, path.resolve(defaultDir));
  assert.equal(reset.records.length, 2);
});

test('report-store async setCustomDirectoryAsync and resetDirectoryAsync migrate and reset cleanly without blocking', async (t) => {
  const { userDataDir, defaultDir, customDir } = makeTempEnv(t);
  const store = createReportStore({ userDataDir, defaultDir, asyncIo: true });

  for (let i = 1; i <= 5; i++) {
    assert.equal(store.saveRecord(sampleRecord(i, 1732780100000 + i * 1000)).ok, true);
  }
  const switched = await store.setCustomDirectoryAsync(customDir, { migrate: true });
  assert.equal(switched.migratedCount, 5);
  assert.equal(switched.config.isCustom, true);
  assert.equal(switched.config.dir, path.resolve(customDir));
  assert.equal(switched.records.length, 5);

  const reset = await store.resetDirectoryAsync();
  assert.equal(reset.config.isCustom, false);
  assert.equal(reset.config.dir, path.resolve(defaultDir));
  assert.equal(reset.records.length, 5);
});

test('report-store setCustomDirectoryAsync preserves concurrent saveRecord/deleteRecord mutations during migration', async (t) => {
  const { userDataDir, defaultDir, customDir } = makeTempEnv(t);
  const store = createReportStore({ userDataDir, defaultDir, asyncIo: true });

  // Seed 24 initial records + 1 record to delete mid-migration
  const initialIds = [];
  for (let i = 1; i <= 25; i++) {
    const res = store.saveRecord(sampleRecord(i, 1732780100000 + i * 1000));
    assert.equal(res.ok, true);
    initialIds.push(res.storageId);
  }
  await store.flush();

  // Start async migration and fire concurrent saves & a delete while copying is in progress
  const migratePromise = store.setCustomDirectoryAsync(customDir, { migrate: true });
  const concurrentIds = [];
  for (let j = 26; j <= 30; j++) {
    const res = store.saveRecord(sampleRecord(j, 1732780100000 + j * 1000));
    assert.equal(res.ok, true);
    concurrentIds.push(res.storageId);
  }
  const deletedId = initialIds[0];
  assert.equal(store.deleteRecord(deletedId).ok, true);

  const switched = await migratePromise;
  await store.flush();
  const reloaded = await store.loadRecordsAsync();
  const idSet = new Set(reloaded.records.map(r => r.storageId));

  // All 5 mid-migration writes must be present in customDir and active records
  for (const cid of concurrentIds) {
    assert.equal(idSet.has(cid), true, `missing mid-migration write ${cid}`);
    assert.equal(fs.existsSync(path.join(customDir, `${cid}.json`)), true);
  }
  // Mid-migration delete must not resurrect in customDir
  assert.equal(idSet.has(deletedId), false, 'deleted record must not resurrect after migration');
  assert.equal(fs.existsSync(path.join(customDir, `${deletedId}.json`)), false);
  assert.equal(switched.config.dir, path.resolve(customDir));
  assert.equal(reloaded.records.length, 29);

  // Verify async getConfigAsync returns exact count without sync I/O
  const cfgAsync = await store.getConfigAsync();
  assert.equal(cfgAsync.count, 29);
  assert.equal(cfgAsync.dir, path.resolve(customDir));
});
