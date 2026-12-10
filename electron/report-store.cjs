// 青逝痕 Tenkinoko 制作
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_STORED_REPORTS = 100;
const CAREER_LEDGER_FILENAME = 'career-ledger.json';
const MAX_CAREER_LEDGER_BYTES = 16 * 1024 * 1024;
const MAX_CAREER_ENTRIES = 10000;
const MAX_CAREER_ENTRY_BYTES = 16 * 1024;
const MAX_RECORD_BYTES = 8 * 1024 * 1024;
const SAFE_FILE_RE = /^report-[A-Za-z0-9._-]{1,88}\.json$/;

function sanitizePart(raw, fallback = 'local') {
  const cleaned = String(raw ?? '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return cleaned || fallback;
}

function storageIdFromRecord(record) {
  if (!record || typeof record !== 'object') return null;
  const seenAt = Number(record.seenAt);
  if (!Number.isFinite(seenAt) || seenAt <= 0) return null;
  const matchRaw = record.report?.match;
  const matchPart = matchRaw === null || matchRaw === undefined ? 'local' : sanitizePart(matchRaw, 'local');
  return `report-${Math.trunc(seenAt)}-${matchPart}`;
}

function filenameFromStorageId(storageId) {
  const base = String(storageId ?? '').replace(/^saved:/, '');
  const candidate = base.endsWith('.json') ? base : `${base}.json`;
  if (!SAFE_FILE_RE.test(candidate) || candidate.includes('..')) return null;
  return candidate;
}

function resolveDefaultReportDir(app, product) {
  const folderName = (product?.desktop?.productName || 'PRTS Stronghold').replace(/[<>:"/\\|?*]/g, '').trim() || 'PRTS Stronghold';
  try {
    const docs = app.getPath('documents');
    if (docs) return path.join(docs, folderName, 'BattleReports');
  } catch {}
  return path.join(app.getPath('userData'), 'battle-reports');
}

function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, typeof data === 'string' ? data : JSON.stringify(data), 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try { fs.rmSync(tmpPath, { force: true }); } catch {}
    throw err;
  }
}

async function atomicWriteJsonAsync(filePath, data) {
  const dir = path.dirname(filePath);
  const content = typeof data === 'string' ? data : JSON.stringify(data);
  await fs.promises.mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.promises.writeFile(tmpPath, content, 'utf8');
  try {
    await fs.promises.rename(tmpPath, filePath);
  } catch (err) {
    try { await fs.promises.rm(tmpPath, { force: true }); } catch {}
    throw err;
  }
}

function verifyWritableDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
  const probe = path.join(dirPath, `.prts-probe-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`);
  fs.writeFileSync(probe, 'ok', 'utf8');
  fs.rmSync(probe, { force: true });
}

async function verifyWritableDirAsync(dirPath) {
  await fs.promises.mkdir(dirPath, { recursive: true });
  const probe = path.join(dirPath, `.prts-probe-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`);
  await fs.promises.writeFile(probe, 'ok', 'utf8');
  await fs.promises.rm(probe, { force: true });
}

function sanitizeCareerEntry(value) {
  if (!value || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) return null;
  if (typeof value.matchKey !== 'string' || !value.matchKey.trim() || value.matchKey.length > 160) return null;
  if (value.endedAt !== undefined && !Number.isFinite(value.endedAt)) return null;
  try {
    const serialized = JSON.stringify({ ...value, endedAt: value.endedAt ?? Date.now() }, (key, item) =>
      ['__proto__', 'constructor', 'prototype'].includes(key) ? undefined : item);
    if (Buffer.byteLength(serialized) > MAX_CAREER_ENTRY_BYTES) return null;
    return JSON.parse(serialized);
  } catch {
    return null;
  }
}

function parseCareerLedger(raw) {
  try {
    const data = JSON.parse(raw);
    if (data?.schemaVersion === 1 && Array.isArray(data.entries)) {
      return data.entries.slice(0, MAX_CAREER_ENTRIES).map(sanitizeCareerEntry).filter(Boolean);
    }
  } catch {}
  return [];
}

function readCareerLedger(dir) {
  const file = path.join(dir, CAREER_LEDGER_FILENAME);
  try {
    if (fs.statSync(file).size > MAX_CAREER_LEDGER_BYTES) return [];
    return parseCareerLedger(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

async function readCareerLedgerAsync(dir) {
  const file = path.join(dir, CAREER_LEDGER_FILENAME);
  try {
    if ((await fs.promises.stat(file)).size > MAX_CAREER_LEDGER_BYTES) return [];
    return parseCareerLedger(await fs.promises.readFile(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}

function buildCareerLedger(existing, incoming) {
  const byKey = new Map(existing.map(entry => [entry.matchKey, entry]));
  for (const value of incoming) {
    const entry = sanitizeCareerEntry(value);
    if (entry) byKey.set(entry.matchKey, entry);
  }
  const ledger = { schemaVersion: 1, updatedAt: Date.now(), entries: [] };
  let bytes = Buffer.byteLength(JSON.stringify(ledger));
  for (const entry of [...byKey.values()].sort((a, b) => b.endedAt - a.endedAt)) {
    bytes += Buffer.byteLength(JSON.stringify(entry)) + (ledger.entries.length ? 1 : 0);
    if (bytes > MAX_CAREER_LEDGER_BYTES || ledger.entries.length >= MAX_CAREER_ENTRIES) break;
    ledger.entries.push(entry);
  }
  return ledger;
}

function parseStoredRecordPayload(file, rawText) {
  const parsed = JSON.parse(rawText);
  const rec = parsed && typeof parsed === 'object' && parsed.record ? parsed.record : parsed;
  if (!rec || typeof rec !== 'object' || !rec.report || typeof rec.report !== 'object') return null;
  const seenAt = Number(rec.seenAt);
  if (!Number.isFinite(seenAt) || seenAt <= 0) return null;
  const storageId = file.replace(/\.json$/, '');
  return {
    key: `saved:${storageId}`,
    storageId,
    label: typeof rec.label === 'string' && rec.label.trim() ? rec.label : '本地战报',
    seenAt: Math.trunc(seenAt),
    report: rec.report,
    ...(rec.manualNames && typeof rec.manualNames === 'object' ? { manualNames: rec.manualNames } : {}),
    ...(typeof rec.manualSelfSeat === 'number' ? { manualSelfSeat: rec.manualSelfSeat } : {}),
  };
}

function createReportStore({ userDataDir, defaultDir, maxReports = MAX_STORED_REPORTS, asyncIo = false }) {
  const configFile = path.join(userDataDir, 'report-storage.json');
  const resolvedDefaultDir = path.resolve(defaultDir);

  let customDirLoaded = false;
  let cachedCustomDir = null;
  let cachedRecords = null;
  let cachedRecordsDir = '';
  let warmCachePromise = null;
  let cacheEpoch = 0;

  // Per-file serialized async write/unlink queue + pending map for safe sync flush on quit/migration
  const fileOpQueues = new Map();
  const pendingFileOps = new Map();
  let fileOpSeq = 0;
  let activeMigrationTracker = null;
  let migrationChain = Promise.resolve();

  function runSerializedMigration(task) {
    const next = migrationChain.catch(() => {}).then(task);
    migrationChain = next;
    return next;
  }

  function fileKey(filePath) {
    return path.resolve(filePath).toLowerCase();
  }

  function enqueueFileOp(filePath, opSpec) {
    const key = fileKey(filePath);
    const seq = ++fileOpSeq;
    const entry = { ...opSpec, filePath, seq };
    pendingFileOps.set(key, entry);
    const prev = fileOpQueues.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(async () => {
      // Skip stale superseded write or already synchronously flushed op
      const latest = pendingFileOps.get(key);
      if (!latest || latest.seq !== seq) return;
      try {
        if (entry.kind === 'write') {
          await atomicWriteJsonAsync(filePath, entry.serialized);
        } else if (entry.kind === 'delete') {
          await fs.promises.rm(filePath, { force: true });
        }
      } catch {
        // Ignore individual background I/O errors to avoid crashing main process
      } finally {
        const current = pendingFileOps.get(key);
        if (current && current.seq === seq) {
          pendingFileOps.delete(key);
        }
      }
    });
    const tracked = next.finally(() => {
      if (fileOpQueues.get(key) === tracked) {
        fileOpQueues.delete(key);
      }
    });
    fileOpQueues.set(key, tracked);
    return tracked;
  }

  async function flush() {
    while (fileOpQueues.size > 0) {
      await Promise.all([...fileOpQueues.values()]);
    }
  }

  function flushSync() {
    if (pendingFileOps.size === 0) return;
    const entries = [...pendingFileOps.entries()];
    pendingFileOps.clear();
    for (const [, entry] of entries) {
      try {
        if (entry.kind === 'write') {
          atomicWriteJson(entry.filePath, entry.serialized);
        } else if (entry.kind === 'delete') {
          if (fs.existsSync(entry.filePath)) {
            fs.rmSync(entry.filePath, { force: true });
          }
        }
      } catch {
        // Ignore individual flush errors on quit
      }
    }
  }

  function readCustomDir() {
    if (customDirLoaded) return cachedCustomDir;
    customDirLoaded = true;
    try {
      if (!fs.existsSync(configFile)) {
        cachedCustomDir = null;
        return null;
      }
      const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      if (parsed && typeof parsed.customDir === 'string' && parsed.customDir.trim()) {
        cachedCustomDir = path.resolve(parsed.customDir.trim());
        return cachedCustomDir;
      }
    } catch {}
    cachedCustomDir = null;
    return null;
  }

  function writeCustomDir(customDir) {
    const resolved = customDir ? path.resolve(customDir) : null;
    atomicWriteJson(configFile, {
      schemaVersion: 1,
      customDir: resolved,
      updatedAt: new Date().toISOString(),
    });
    customDirLoaded = true;
    cachedCustomDir = resolved;
  }

  function activeDir() {
    const custom = readCustomDir();
    return custom || resolvedDefaultDir;
  }

  async function readCustomDirAsync() {
    if (customDirLoaded) return cachedCustomDir;
    try {
      const raw = await fs.promises.readFile(configFile, 'utf8');
      const parsed = JSON.parse(raw);
      customDirLoaded = true;
      if (parsed && typeof parsed.customDir === 'string' && parsed.customDir.trim()) {
        cachedCustomDir = path.resolve(parsed.customDir.trim());
        return cachedCustomDir;
      }
      cachedCustomDir = null;
      return null;
    } catch {
      customDirLoaded = true;
      cachedCustomDir = null;
      return null;
    }
  }

  async function activeDirAsync() {
    const custom = await readCustomDirAsync();
    return custom || resolvedDefaultDir;
  }

  async function writeCustomDirAsync(customDir) {
    const resolved = customDir ? path.resolve(customDir) : null;
    await atomicWriteJsonAsync(configFile, JSON.stringify({
      schemaVersion: 1,
      customDir: resolved,
      updatedAt: new Date().toISOString(),
    }, null, 2));
    customDirLoaded = true;
    cachedCustomDir = resolved;
  }

  function listReportFiles(dir) {
    if (!fs.existsSync(dir)) return [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && SAFE_FILE_RE.test(entry.name))
      .map((entry) => entry.name);
  }

  async function listReportFilesAsync(dir) {
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return [];
    }
    return entries
      .filter((entry) => entry.isFile() && SAFE_FILE_RE.test(entry.name))
      .map((entry) => entry.name);
  }

  function buildConfig(dir, count) {
    const custom = readCustomDir();
    return {
      dir,
      defaultDir: resolvedDefaultDir,
      isCustom: Boolean(custom && path.resolve(custom).toLowerCase() !== resolvedDefaultDir.toLowerCase()),
      count,
      maxCount: maxReports,
    };
  }

  function getConfig() {
    const dir = activeDir();
    if (cachedRecords !== null && cachedRecordsDir === dir) {
      return buildConfig(dir, cachedRecords.length);
    }
    let count = 0;
    try {
      count = listReportFiles(dir).length;
    } catch {}
    return buildConfig(dir, count);
  }

  async function getConfigAsync() {
    const dir = await activeDirAsync();
    if (cachedRecords !== null && cachedRecordsDir === dir) {
      return buildConfig(dir, cachedRecords.length);
    }
    let count = 0;
    try {
      count = (await listReportFilesAsync(dir)).length;
    } catch {}
    return buildConfig(dir, count);
  }

  function invalidateCache() {
    cacheEpoch += 1;
    cachedRecords = null;
    cachedRecordsDir = '';
    warmCachePromise = null;
  }

  function loadRecordsFromDiskSync(dir) {
    try { fs.mkdirSync(dir, { recursive: true }); } catch {}
    const files = listReportFiles(dir);
    const records = [];
    for (const file of files) {
      const fullPath = path.join(dir, file);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.size <= 0 || stat.size > MAX_RECORD_BYTES) continue;
        const parsed = parseStoredRecordPayload(file, fs.readFileSync(fullPath, 'utf8'));
        if (parsed) records.push(parsed);
      } catch {
        // Ignore corrupt individual record files so one bad file never breaks history loading.
      }
    }
    records.sort((a, b) => b.seenAt - a.seenAt);
    return records;
  }

  async function warmCacheAsync() {
    const dir = activeDir();
    if (cachedRecords !== null && cachedRecordsDir === dir) {
      return cachedRecords;
    }
    if (warmCachePromise) return warmCachePromise;
    const startEpoch = cacheEpoch;
    const task = (async () => {
      try {
        await fs.promises.mkdir(dir, { recursive: true });
      } catch {}
      let entries = [];
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        entries = [];
      }
      const files = entries
        .filter((entry) => entry.isFile() && SAFE_FILE_RE.test(entry.name))
        .map((entry) => entry.name);
      const loaded = [];
      for (const file of files) {
        const fullPath = path.join(dir, file);
        try {
          const stat = await fs.promises.stat(fullPath);
          if (stat.size <= 0 || stat.size > MAX_RECORD_BYTES) continue;
          const raw = await fs.promises.readFile(fullPath, 'utf8');
          const parsed = parseStoredRecordPayload(file, raw);
          if (parsed) loaded.push(parsed);
        } catch {
          // Ignore corrupt individual record files
        }
      }
      if (startEpoch !== cacheEpoch || activeDir() !== dir) {
        return cachedRecords || loaded;
      }
      // Merge with any records saved/deleted while async warmup was running
      const byId = new Map();
      for (const rec of loaded) {
        const key = fileKey(path.join(dir, `${rec.storageId}.json`));
        const pending = pendingFileOps.get(key);
        if (pending && pending.kind === 'delete') continue;
        byId.set(rec.storageId, rec);
      }
      const dirNorm = path.resolve(dir).toLowerCase();
      for (const [, pending] of pendingFileOps.entries()) {
        if (pending.kind !== 'write' || typeof pending.serialized !== 'string') continue;
        if (path.resolve(path.dirname(pending.filePath)).toLowerCase() !== dirNorm) continue;
        const fname = path.basename(pending.filePath);
        const parsed = parseStoredRecordPayload(fname, pending.serialized);
        if (parsed) byId.set(parsed.storageId, parsed);
      }
      if (cachedRecords !== null && cachedRecordsDir === dir) {
        for (const rec of cachedRecords) {
          byId.set(rec.storageId, rec);
        }
      }
      const merged = [...byId.values()].sort((a, b) => b.seenAt - a.seenAt);
      cachedRecords = merged;
      cachedRecordsDir = dir;
      return cachedRecords;
    })().finally(() => {
      if (warmCachePromise === task) warmCachePromise = null;
    });
    warmCachePromise = task;
    return task;
  }

  function ensureCacheSync(dir) {
    if (cachedRecords !== null && cachedRecordsDir === dir) {
      return cachedRecords;
    }
    cachedRecords = loadRecordsFromDiskSync(dir);
    cachedRecordsDir = dir;
    return cachedRecords;
  }

  function loadRecords() {
    const dir = activeDir();
    const records = ensureCacheSync(dir);
    return {
      config: buildConfig(dir, records.length),
      records: records.slice(0, maxReports),
    };
  }

  async function loadRecordsAsync() {
    const dir = activeDir();
    const records = await warmCacheAsync();
    const list = Array.isArray(records) ? records : [];
    return {
      config: buildConfig(dir, list.length),
      records: list.slice(0, maxReports),
    };
  }

  function trimOldRecordsSync(dir) {
    const files = listReportFiles(dir);
    if (files.length <= maxReports) return;
    const weighted = files.map((file) => {
      const fullPath = path.join(dir, file);
      let ts = 0;
      const m = /^report-(\d+)-/.exec(file);
      if (m) ts = Number(m[1]) || 0;
      if (!ts) {
        try { ts = fs.statSync(fullPath).mtimeMs; } catch {}
      }
      return { file, fullPath, ts };
    });
    weighted.sort((a, b) => b.ts - a.ts);
    for (const victim of weighted.slice(maxReports)) {
      try { fs.rmSync(victim.fullPath, { force: true }); } catch {}
    }
  }

  function upsertInMemoryRecord(dir, storedRecord) {
    if (cachedRecords === null || cachedRecordsDir !== dir) {
      if (asyncIo) {
        cachedRecords = [storedRecord];
        cachedRecordsDir = dir;
        void warmCacheAsync().catch(() => {});
        return [];
      }
      return [];
    }
    const next = cachedRecords.filter((item) => item.storageId !== storedRecord.storageId);
    next.push(storedRecord);
    next.sort((a, b) => b.seenAt - a.seenAt);
    const evicted = next.length > maxReports ? next.slice(maxReports) : [];
    cachedRecords = next.slice(0, maxReports);
    return evicted;
  }

  function saveRecord(record) {
    if (!record || typeof record !== 'object' || !record.report || typeof record.report !== 'object') {
      return { ok: false, error: 'invalid_record' };
    }
    if (typeof record.key === 'string' && record.key.startsWith('demo:')) {
      return { ok: false, error: 'demo_skipped' };
    }
    const rounds = Array.isArray(record.report.rounds) ? record.report.rounds : [];
    const ops = record.report.telemetry?.operators;
    if (rounds.length === 0 && (!Array.isArray(ops) || ops.length === 0)) {
      return { ok: false, error: 'empty_record' };
    }
    const storageId = (typeof record.storageId === 'string' && filenameFromStorageId(record.storageId))
      ? record.storageId.replace(/^saved:/, '').replace(/\.json$/, '')
      : storageIdFromRecord(record);
    const filename = filenameFromStorageId(storageId);
    if (!filename) return { ok: false, error: 'invalid_storage_id' };

    const dir = activeDir();
    const storedRecord = {
      key: `saved:${storageId}`,
      storageId,
      label: typeof record.label === 'string' && record.label.trim() ? record.label : '本地战报',
      seenAt: Math.trunc(Number(record.seenAt)),
      report: record.report,
      ...(record.manualNames && typeof record.manualNames === 'object' ? { manualNames: record.manualNames } : {}),
      ...(typeof record.manualSelfSeat === 'number' ? { manualSelfSeat: record.manualSelfSeat } : {}),
    };
    const payload = {
      schemaVersion: 1,
      savedAt: Date.now(),
      record: storedRecord,
    };
    const serialized = JSON.stringify(payload);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_RECORD_BYTES) {
      return { ok: false, error: 'record_too_large' };
    }
    const targetPath = path.join(dir, filename);
    const evicted = upsertInMemoryRecord(dir, storedRecord);
    if (activeMigrationTracker) {
      activeMigrationTracker.writes.set(filename, serialized);
      activeMigrationTracker.deletes.delete(filename);
      for (const victim of evicted) {
        const victimFile = filenameFromStorageId(victim.storageId);
        if (victimFile) {
          activeMigrationTracker.deletes.add(victimFile);
          activeMigrationTracker.writes.delete(victimFile);
        }
      }
    }

    if (asyncIo) {
      enqueueFileOp(targetPath, { kind: 'write', serialized });
      for (const victim of evicted) {
        const victimFile = filenameFromStorageId(victim.storageId);
        if (victimFile) {
          enqueueFileOp(path.join(dir, victimFile), { kind: 'delete' });
        }
      }
      return { ok: true, storageId, config: getConfig() };
    }

    atomicWriteJson(targetPath, serialized);
    trimOldRecordsSync(dir);
    return { ok: true, storageId, config: getConfig() };
  }

  function deleteRecord(keyOrId) {
    const filename = filenameFromStorageId(keyOrId);
    if (!filename) return { ok: false, config: getConfig() };
    const dir = activeDir();
    const storageId = filename.replace(/\.json$/, '');
    if (cachedRecords !== null && cachedRecordsDir === dir) {
      cachedRecords = cachedRecords.filter((item) => item.storageId !== storageId);
    }
    if (activeMigrationTracker) {
      activeMigrationTracker.deletes.add(filename);
      activeMigrationTracker.writes.delete(filename);
    }
    const fullPath = path.join(dir, filename);
    if (asyncIo) {
      enqueueFileOp(fullPath, { kind: 'delete' });
      return { ok: true, config: getConfig() };
    }
    try {
      if (fs.existsSync(fullPath)) fs.rmSync(fullPath, { force: true });
      return { ok: true, config: getConfig() };
    } catch {
      return { ok: false, config: getConfig() };
    }
  }

  function loadCareerLedger() {
    const dir = activeDir();
    return { dir, entries: readCareerLedger(dir) };
  }

  function loadCareerLedgerAsync() {
    return runSerializedMigration(async () => {
      const dir = await activeDirAsync();
      return { dir, entries: await readCareerLedgerAsync(dir) };
    });
  }

  function upsertCareerEntries(entries, dir = activeDir()) {
    if (!Array.isArray(entries)) return { ok: false, count: 0, dir };
    const ledger = buildCareerLedger(readCareerLedger(dir), entries);
    atomicWriteJson(path.join(dir, CAREER_LEDGER_FILENAME), ledger);
    return { ok: true, count: ledger.entries.length, dir };
  }

  async function writeCareerEntriesAsync(dir, entries) {
    if (!Array.isArray(entries)) return { ok: false, count: 0, dir };
    const ledger = buildCareerLedger(await readCareerLedgerAsync(dir), entries);
    await atomicWriteJsonAsync(path.join(dir, CAREER_LEDGER_FILENAME), ledger);
    return { ok: true, count: ledger.entries.length, dir };
  }

  function upsertCareerEntriesAsync(entries) {
    return runSerializedMigration(async () => writeCareerEntriesAsync(await activeDirAsync(), entries));
  }

  function clearCareerLedger() {
    const dir = activeDir();
    fs.rmSync(path.join(dir, CAREER_LEDGER_FILENAME), { force: true });
    return { ok: true, dir };
  }

  function clearCareerLedgerAsync() {
    return runSerializedMigration(async () => {
      const dir = await activeDirAsync();
      await fs.promises.rm(path.join(dir, CAREER_LEDGER_FILENAME), { force: true });
      return { ok: true, dir };
    });
  }

  function setCustomDirectory(nextDir, { migrate = true } = {}) {
    if (typeof nextDir !== 'string' || !nextDir.trim()) {
      throw new Error('请选择有效的保存目录');
    }
    flushSync();
    const prevDir = activeDir();
    const resolvedNext = path.resolve(nextDir.trim());
    verifyWritableDir(resolvedNext);

    let migratedCount = 0;
    if (migrate && prevDir.toLowerCase() !== resolvedNext.toLowerCase() && fs.existsSync(prevDir)) {
      if (fs.existsSync(path.join(prevDir, CAREER_LEDGER_FILENAME))) {
        upsertCareerEntries(readCareerLedger(prevDir), resolvedNext);
      }
      for (const file of listReportFiles(prevDir)) {
        const src = path.join(prevDir, file);
        const dst = path.join(resolvedNext, file);
        if (!fs.existsSync(dst)) {
          try {
            fs.copyFileSync(src, dst);
            migratedCount += 1;
          } catch {}
        }
      }
    }
    const isDefault = resolvedNext.toLowerCase() === resolvedDefaultDir.toLowerCase();
    writeCustomDir(isDefault ? null : resolvedNext);
    invalidateCache();
    const loaded = loadRecords();
    return { ...loaded, migratedCount };
  }

  function resetDirectory() {
    flushSync();
    writeCustomDir(null);
    invalidateCache();
    return loadRecords();
  }

  async function setCustomDirectoryAsync(nextDir, { migrate = true } = {}) {
    if (typeof nextDir !== 'string' || !nextDir.trim()) {
      throw new Error('请选择有效的保存目录');
    }
    return runSerializedMigration(async () => {
      const prevDir = await activeDirAsync();
      const resolvedNext = path.resolve(nextDir.trim());
      await verifyWritableDirAsync(resolvedNext);

      const tracker = { writes: new Map(), deletes: new Set() };
      activeMigrationTracker = tracker;
      try {
        await flush();

        let migratedCount = 0;
        const copiedFiles = new Set();
        if (migrate && prevDir.toLowerCase() !== resolvedNext.toLowerCase()) {
          const sourceLedger = await readCareerLedgerAsync(prevDir);
          if (sourceLedger.length || fs.existsSync(path.join(prevDir, CAREER_LEDGER_FILENAME))) {
            await writeCareerEntriesAsync(resolvedNext, sourceLedger);
          }
          const files = await listReportFilesAsync(prevDir);
          const CONCURRENCY = 8;
          for (let i = 0; i < files.length; i += CONCURRENCY) {
            const batch = files.slice(i, i + CONCURRENCY);
            const copied = await Promise.all(batch.map(async (file) => {
              const src = path.join(prevDir, file);
              const dst = path.join(resolvedNext, file);
              try {
                const st = await fs.promises.stat(src);
                if (!st.isFile() || st.size <= 0 || st.size > MAX_RECORD_BYTES) return null;
                await fs.promises.copyFile(src, dst, fs.constants.COPYFILE_EXCL);
                return file;
              } catch {
                return null;
              }
            }));
            for (const f of copied) {
              if (f) {
                copiedFiles.add(f);
                migratedCount += 1;
              }
            }
          }
        }

        const isDefault = resolvedNext.toLowerCase() === resolvedDefaultDir.toLowerCase();
        await writeCustomDirAsync(isDefault ? null : resolvedNext);

        // Detach tracker and replay all mid-migration mutations synchronously in the same turn
        // so zero writes/deletes can strand in prevDir between config switch and handoff.
        activeMigrationTracker = null;
        if (prevDir.toLowerCase() !== resolvedNext.toLowerCase()) {
          for (const [file, serialized] of tracker.writes.entries()) {
            const dst = path.join(resolvedNext, file);
            if (asyncIo) {
              enqueueFileOp(dst, { kind: 'write', serialized });
            } else {
              atomicWriteJson(dst, serialized);
            }
            if (!copiedFiles.has(file)) {
              copiedFiles.add(file);
              migratedCount += 1;
            }
          }
          for (const file of tracker.deletes.values()) {
            const dst = path.join(resolvedNext, file);
            if (asyncIo) {
              enqueueFileOp(dst, { kind: 'delete' });
            } else {
              try { fs.rmSync(dst, { force: true }); } catch {}
            }
          }
        }

        await flush();
        invalidateCache();
        const loaded = await loadRecordsAsync();
        return { ...loaded, migratedCount };
      } finally {
        if (activeMigrationTracker === tracker) {
          activeMigrationTracker = null;
        }
      }
    });
  }

  async function resetDirectoryAsync() {
    return runSerializedMigration(async () => {
      await flush();
      await writeCustomDirAsync(null);
      invalidateCache();
      return loadRecordsAsync();
    });
  }

  return {
    loadCareerLedger,
    loadCareerLedgerAsync,
    upsertCareerEntries,
    upsertCareerEntriesAsync,
    clearCareerLedger,
    clearCareerLedgerAsync,
    getConfig,
    getConfigAsync,
    loadRecords,
    loadRecordsAsync,
    warmCacheAsync,
    saveRecord,
    deleteRecord,
    removeRecord: deleteRecord,
    setCustomDirectory,
    setCustomDirectoryAsync,
    resetDirectory,
    resetDirectoryAsync,
    activeDir,
    flush,
    flushSync,
  };
}

function installReportStore({ app, ipcMain, dialog, shell, mainWindow, product, defaultDirOverride = null, isTrustedSender = null, asyncIo }) {
  const checkSender = typeof isTrustedSender === 'function' ? isTrustedSender : () => true;
  const useAsyncIo = typeof asyncIo === 'boolean'
    ? asyncIo
    : Boolean(app && typeof app.on === 'function');
  const store = createReportStore({
    userDataDir: app.getPath('userData'),
    defaultDir: defaultDirOverride || resolveDefaultReportDir(app, product),
    asyncIo: useAsyncIo,
  });

  const onBeforeQuit = () => store.flushSync();
  if (useAsyncIo) {
    void store.warmCacheAsync().catch(() => {});
    app?.on?.('before-quit', onBeforeQuit);
  }

  const reportStoreChannels = [
    'report-store-career-load',
    'report-store-career-upsert',
    'report-store-career-clear',
    'report-store-load',
    'report-store-save',
    'report-store-delete',
    'report-store-reset-dir',
    'report-store-open-dir',
    'report-store-choose-dir',
  ];

  ipcMain.handle('report-store-career-load', (event) => {
    if (!checkSender(event)) return null;
    return useAsyncIo ? store.loadCareerLedgerAsync() : store.loadCareerLedger();
  });
  ipcMain.handle('report-store-career-upsert', (event, entries) => {
    if (!checkSender(event)) return { ok: false, error: 'untrusted' };
    return useAsyncIo ? store.upsertCareerEntriesAsync(entries) : store.upsertCareerEntries(entries);
  });
  ipcMain.handle('report-store-career-clear', (event) => {
    if (!checkSender(event)) return { ok: false, error: 'untrusted' };
    return useAsyncIo ? store.clearCareerLedgerAsync() : store.clearCareerLedger();
  });
  ipcMain.handle('report-store-load', (event) => {
    if (!checkSender(event)) return null;
    return useAsyncIo ? store.loadRecordsAsync() : store.loadRecords();
  });
  ipcMain.handle('report-store-save', (event, record) => {
    if (!checkSender(event)) return { ok: false, error: 'untrusted' };
    return store.saveRecord(record);
  });
  ipcMain.handle('report-store-delete', (event, keyOrId) => {
    if (!checkSender(event)) return { ok: false, error: 'untrusted' };
    return store.deleteRecord(keyOrId);
  });
  ipcMain.handle('report-store-reset-dir', (event) => {
    if (!checkSender(event)) return null;
    return useAsyncIo ? store.resetDirectoryAsync() : store.resetDirectory();
  });
  ipcMain.handle('report-store-open-dir', async (event) => {
    if (!checkSender(event)) return false;
    const dir = store.activeDir();
    try { await fs.promises.mkdir(dir, { recursive: true }); } catch {}
    const errMsg = await shell.openPath(dir);
    return !errMsg;
  });
  ipcMain.handle('report-store-choose-dir', async (event, options = {}) => {
    if (!checkSender(event)) return { canceled: true, migratedCount: 0 };
    const current = store.activeDir();
    try { await fs.promises.mkdir(current, { recursive: true }); } catch {}
    const res = await dialog.showOpenDialog(mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined, {
      title: '选择本地战报保存目录',
      defaultPath: current,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) {
      const loaded = useAsyncIo ? await store.loadRecordsAsync() : store.loadRecords();
      return { canceled: true, ...loaded, migratedCount: 0 };
    }
    try {
      const next = useAsyncIo
        ? await store.setCustomDirectoryAsync(res.filePaths[0], { migrate: options?.migrate !== false })
        : store.setCustomDirectory(res.filePaths[0], { migrate: options?.migrate !== false });
      return { canceled: false, ...next };
    } catch (err) {
      const loaded = useAsyncIo ? await store.loadRecordsAsync() : store.loadRecords();
      return {
        canceled: false,
        error: err instanceof Error ? err.message : '所选目录不可写入，请更换其他文件夹',
        ...loaded,
        migratedCount: 0,
      };
    }
  });

  return {
    ...store,
    dispose() {
      try { store.flushSync(); } catch {}
      try { app?.removeListener?.('before-quit', onBeforeQuit); } catch {}
      for (const ch of reportStoreChannels) {
        try { ipcMain?.removeHandler?.(ch); } catch {}
      }
    },
  };
}

module.exports = {
  CAREER_LEDGER_FILENAME,
  MAX_CAREER_LEDGER_BYTES,
  MAX_CAREER_ENTRIES,
  MAX_STORED_REPORTS,
  storageIdFromRecord,
  filenameFromStorageId,
  resolveDefaultReportDir,
  createReportStore,
  installReportStore,
};
