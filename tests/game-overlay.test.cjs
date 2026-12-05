const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  DEFAULT_GAME_OVERLAY_SHORTCUT,
  DEFAULT_CALIBRATION_MS,
  DEFAULT_GAME_OVERLAY_PREFS,
  PS_VIEWPORT_WATCHER_SCRIPT,
  normalizeOverlayShortcut,
  normalizeSlotOrderMode,
  clampUiScale,
  normalizeGameOverlayPrefs,
  readPersistedGameOverlayPrefs,
  writePersistedGameOverlayPrefs,
  convertPhysicalRectToDip,
  hasVisibleOverlayPayload,
  computeGameOverlayShouldShow,
  isTrustedOverlayUrl,
  createWin32ViewportWatcher,
  installGameOverlay,
} = require('../electron/game-overlay.cjs');
const { installCovenantOcr, CORE_COVENANTS, SUB_COVENANTS } = require('../electron/covenant-ocr.cjs');

function createFakeWindowClass({ autoReady = true, mediaSourceId = 'window:88:0', simulateMixedDpiDrift = false } = {}) {
  const instances = [];
  class FakeOverlayWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.resizable = Boolean(options.resizable);
      this.bounds = {
        x: options.x,
        y: options.y,
        width: options.width,
        height: options.height,
      };
      this.visible = Boolean(options.show);
      this.destroyed = false;
      this.loadedUrl = '';
      this.calls = [];
      this.sent = [];
      const wc = new EventEmitter();
      wc.mainFrame = { url: 'prts://app/?game-overlay=1' };
      wc.send = (channel, payload) => {
        this.sent.push({ channel, payload });
      };
      wc.setWindowOpenHandler = (fn) => {
        this.windowOpenHandler = fn;
      };
      this.webContents = wc;
      instances.push(this);
    }

    isDestroyed() { return this.destroyed; }
    isVisible() { return !this.destroyed && this.visible; }
    getBounds() { return { ...this.bounds }; }
    setResizable(flag) {
      this.calls.push({ method: 'setResizable', args: [flag] });
      this.resizable = Boolean(flag);
    }
    setBounds(rect, animate) {
      this.calls.push({ method: 'setBounds', args: [{ ...rect }, animate] });
      if (simulateMixedDpiDrift && !this.resizable) {
        // Simulate Windows Chromium setBounds drift on non-resizable windows across mixed-DPI monitors
        this.bounds = {
          x: rect.x,
          y: rect.y,
          width: rect.width - 120,
          height: rect.height - 68,
        };
        return;
      }
      this.bounds = { ...rect };
    }
    setMenu(menu) { this.calls.push({ method: 'setMenu', args: [menu] }); }
    setIgnoreMouseEvents(...args) { this.calls.push({ method: 'setIgnoreMouseEvents', args }); }
    setAlwaysOnTop(...args) { this.calls.push({ method: 'setAlwaysOnTop', args }); }
    setVisibleOnAllWorkspaces(...args) { this.calls.push({ method: 'setVisibleOnAllWorkspaces', args }); }
    show() {
      this.calls.push({ method: 'show', args: [] });
      this.visible = true;
    }
    showInactive() {
      this.calls.push({ method: 'showInactive', args: [] });
      this.visible = true;
    }
    focus() { this.calls.push({ method: 'focus', args: [] }); }
    moveTop() { this.calls.push({ method: 'moveTop', args: [] }); }
    hide() {
      this.calls.push({ method: 'hide', args: [] });
      this.visible = false;
    }
    loadURL(url) {
      this.loadedUrl = url;
      this.calls.push({ method: 'loadURL', args: [url] });
      if (autoReady) {
        this.emit('ready-to-show');
        this.webContents.emit('did-finish-load');
      }
    }
    getMediaSourceId() { return mediaSourceId; }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      this.visible = false;
      this.calls.push({ method: 'destroy', args: [] });
      this.emit('closed');
    }
  }
  return { FakeOverlayWindow, instances };
}

function createFixture({
  safeGpu = false,
  autoReady = true,
  simulateMixedDpiDrift = false,
  shortcutAvailable = true,
  shortcutThrows = false,
  screenApi = null,
  withHudWindow = true,
  readyShowFallbackMs = 50,
} = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prts-game-overlay-'));
  const appEmitter = new EventEmitter();
  const app = {
    getPath: () => tmpDir,
    commandLine: { hasSwitch: (flag) => safeGpu && flag === 'disable-gpu' },
    on: (evt, fn) => appEmitter.on(evt, fn),
    removeListener: (evt, fn) => appEmitter.removeListener(evt, fn),
    emit: (evt, ...args) => appEmitter.emit(evt, ...args),
  };

  const mainSent = [];
  const mainFrame = { url: 'prts://app/' };
  const mainWindow = {
    isDestroyed: () => false,
    getMediaSourceId: () => 'window:1:0',
    webContents: {
      mainFrame,
      send: (channel, payload) => mainSent.push({ channel, payload }),
    },
  };

  const hudSent = [];
  const hudFrame = { url: 'prts://app/?hud=1' };
  const hudWindow = withHudWindow
    ? {
        isDestroyed: () => false,
        webContents: {
          mainFrame: hudFrame,
          send: (channel, payload) => hudSent.push({ channel, payload }),
        },
      }
    : null;

  const handlers = new Map();
  const ipcMain = {
    handle: (ch, fn) => handlers.set(ch, fn),
    removeHandler: (ch) => handlers.delete(ch),
  };

  const registeredShortcuts = new Map();
  const unregisteredShortcuts = [];
  const globalShortcut = {
    register: (accel, cb) => {
      if (shortcutThrows) throw new Error('register failed');
      if (!shortcutAvailable) return false;
      registeredShortcuts.set(accel, cb);
      return true;
    },
    unregister: (accel) => {
      unregisteredShortcuts.push(accel);
      registeredShortcuts.delete(accel);
    },
  };

  let watcherStarts = 0;
  let watcherStops = 0;
  let watcherOptions = null;
  let emitViewport = null;
  const createViewportWatcher = (opts) => {
    watcherStarts += 1;
    watcherOptions = opts;
    emitViewport = opts.onUpdate;
    return {
      stop() { watcherStops += 1; },
    };
  };

  const { FakeOverlayWindow, instances } = createFakeWindowClass({ autoReady, simulateMixedDpiDrift });
  const overlay = installGameOverlay({
    app,
    mainWindow,
    ipcMain,
    globalShortcut,
    screen: screenApi || {
      screenToDipRect: (_win, rect) => ({ ...rect }),
    },
    product: { shortName: 'PRTS', mode: 'full' },
    getHudWindow: () => hudWindow,
    createViewportWatcher,
    Window: FakeOverlayWindow,
    readyShowFallbackMs,
  });

  const invoke = (channel, arg, senderObj = mainWindow.webContents) => {
    const fn = handlers.get(channel);
    assert.ok(fn, `handler ${channel} should exist`);
    return fn({ sender: senderObj, senderFrame: senderObj.mainFrame }, arg);
  };

  const cleanup = () => {
    overlay.dispose();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  };

  return {
    tmpDir,
    app,
    mainWindow,
    mainSent,
    hudWindow,
    hudSent,
    handlers,
    registeredShortcuts,
    unregisteredShortcuts,
    instances,
    overlay,
    invoke,
    emitViewport: (ev) => emitViewport?.(ev),
    getWatcherStats: () => ({ starts: watcherStarts, stops: watcherStops, options: watcherOptions }),
    cleanup,
  };
}

test('prefs normalization clamps uiScale to 90..100, validates flags/shortcut/slotOrderMode, and persists to disk', () => {
  assert.equal(DEFAULT_GAME_OVERLAY_SHORTCUT, 'Alt+S');
  assert.deepEqual(DEFAULT_GAME_OVERLAY_PREFS, {
    enabled: true,
    shortcut: 'Alt+S',
    uiScale: 100,
    autoTriple: true,
    stopOnGold: true,
    showSubtag: true,
    suggestUpgrade: true,
    slotOrderMode: 'auto',
  });

  assert.equal(clampUiScale(50), 90);
  assert.equal(clampUiScale(89.4), 90);
  assert.equal(clampUiScale(94.6), 95);
  assert.equal(clampUiScale(135), 100);
  assert.equal(clampUiScale('92'), 92);
  assert.equal(clampUiScale(NaN, 96), 96);
  assert.equal(clampUiScale('', 97), 97);
  assert.equal(clampUiScale(null, 98), 98);
  assert.equal(clampUiScale(true, 99), 99);

  assert.equal(normalizeOverlayShortcut('Alt+Shift+S'), 'Alt+Shift+S');
  assert.equal(normalizeOverlayShortcut('  '), null);
  assert.equal(normalizeOverlayShortcut('Alt+Space bar'), null);
  assert.equal(normalizeSlotOrderMode('RTL'), 'rtl');
  assert.equal(normalizeSlotOrderMode('left-to-right'), 'left-to-right');
  assert.equal(normalizeSlotOrderMode('bogus-mode'), null);

  const normalized = normalizeGameOverlayPrefs({
    enabled: false,
    uiScale: 72,
    autoTriple: false,
    stopOnGold: false,
    showSubtag: false,
    suggestUpgrade: false,
    slotOrderMode: 'rtl',
    shortcut: 'F9',
    unknownField: 'ignored',
  });
  assert.deepEqual(normalized, {
    enabled: false,
    shortcut: 'F9',
    uiScale: 90,
    autoTriple: false,
    stopOnGold: false,
    showSubtag: false,
    suggestUpgrade: false,
    slotOrderMode: 'rtl',
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prts-overlay-prefs-'));
  const prefsPath = path.join(tmpDir, 'game-overlay-prefs.json');
  try {
    assert.deepEqual(readPersistedGameOverlayPrefs(prefsPath), DEFAULT_GAME_OVERLAY_PREFS);
    assert.equal(writePersistedGameOverlayPrefs(prefsPath, { uiScale: 120, autoTriple: false, shortcut: 'Alt+G' }), true);
    const loaded = readPersistedGameOverlayPrefs(prefsPath);
    assert.equal(loaded.uiScale, 100);
    assert.equal(loaded.autoTriple, false);
    assert.equal(loaded.shortcut, 'Alt+G');
    assert.equal(loaded.enabled, true);

    fs.writeFileSync(prefsPath, '{not valid json', 'utf8');
    assert.deepEqual(readPersistedGameOverlayPrefs(prefsPath), DEFAULT_GAME_OVERLAY_PREFS);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('installGameOverlay persists updated prefs and reloads them on next startup', () => {
  const f1 = createFixture();
  const prefsPath = path.join(f1.tmpDir, 'game-overlay-prefs.json');
  try {
    const updated = f1.invoke('game-overlay-prefs', {
      enabled: true,
      uiScale: 84,
      autoTriple: false,
      stopOnGold: false,
      showSubtag: false,
      suggestUpgrade: false,
      slotOrderMode: 'reverse',
      shortcut: 'Alt+O',
    });
    assert.equal(updated.uiScale, 90);
    assert.equal(updated.autoTriple, false);
    assert.equal(updated.stopOnGold, false);
    assert.equal(updated.showSubtag, false);
    assert.equal(updated.suggestUpgrade, false);
    assert.equal(updated.slotOrderMode, 'reverse');
    assert.equal(updated.shortcut, 'Alt+O');
    assert.equal(updated.shortcutAvailable, true);
    assert.ok(f1.unregisteredShortcuts.includes('Alt+S'));
    assert.ok(f1.registeredShortcuts.has('Alt+O'));

    const savedOnDisk = JSON.parse(fs.readFileSync(prefsPath, 'utf8'));
    assert.equal(savedOnDisk.uiScale, 90);
    assert.equal(savedOnDisk.slotOrderMode, 'reverse');
    assert.equal(savedOnDisk.shortcut, 'Alt+O');
  } finally {
    f1.overlay.dispose();
  }

  // Reload from same userData dir
  const handlers = new Map();
  const reloaded = installGameOverlay({
    app: { getPath: () => f1.tmpDir, commandLine: { hasSwitch: () => false } },
    mainWindow: f1.mainWindow,
    ipcMain: { handle: (c, fn) => handlers.set(c, fn), removeHandler: (c) => handlers.delete(c) },
    globalShortcut: null,
    createViewportWatcher: () => ({ stop() {} }),
  });
  try {
    const state = reloaded.getState();
    assert.equal(state.uiScale, 90);
    assert.equal(state.autoTriple, false);
    assert.equal(state.slotOrderMode, 'reverse');
    assert.equal(state.shortcut, 'Alt+O');
  } finally {
    reloaded.dispose();
    fs.rmSync(f1.tmpDir, { recursive: true, force: true });
  }
});

test('safeGpuMode hard-disables overlay window creation, shortcut registration, and viewport watcher', () => {
  const f = createFixture({ safeGpu: true });
  try {
    const state = f.overlay.getState();
    assert.equal(state.available, false);
    assert.equal(state.reason, 'safe-gpu');
    assert.equal(state.safeGpu, true);
    assert.equal(state.visible, false);
    assert.equal(f.getWatcherStats().starts, 0);
    assert.equal(f.registeredShortcuts.size, 0);

    // Even with viewport + active payload + calibration, window is NEVER created
    f.overlay.handleViewportUpdate({
      client: 'pc',
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      foreground: true,
      occluded: false,
      dragging: false,
    });
    f.invoke('game-overlay-payload', { shop: { slots: [{ slotIndex: 0 }] } });
    const calState = f.invoke('game-overlay-calibrate', 5000);
    assert.equal(calState.available, false);
    assert.equal(calState.reason, 'safe-gpu');
    assert.equal(calState.calibrationPreview, false);
    assert.equal(calState.visible, false);
    assert.equal(f.instances.length, 0);
    assert.equal(f.overlay.getWindow(), null);
  } finally {
    f.cleanup();
  }
});

test('convertPhysicalRectToDip converts via screen.screenToDipRect and safely falls back when unavailable', () => {
  const scaledScreen = {
    screenToDipRect: (win, rect) => {
      assert.equal(win, null);
      return {
        x: rect.x / 1.5,
        y: rect.y / 1.5,
        width: rect.width / 1.5,
        height: rect.height / 1.5,
      };
    },
  };
  assert.deepEqual(
    convertPhysicalRectToDip({ x: 150, y: 75, width: 2880, height: 1620 }, scaledScreen),
    { x: 100, y: 50, width: 1920, height: 1080 },
  );
  // Negative secondary monitor coordinates
  assert.deepEqual(
    convertPhysicalRectToDip({ x: -2880, y: 0, width: 2880, height: 1620 }, scaledScreen),
    { x: -1920, y: 0, width: 1920, height: 1080 },
  );
  // Fallback when screenToDipRect unavailable or throws
  assert.deepEqual(
    convertPhysicalRectToDip({ x: 10.4, y: 20.6, width: 1280, height: 720 }, null),
    { x: 10, y: 21, width: 1280, height: 720 },
  );
  assert.deepEqual(
    convertPhysicalRectToDip({ x: 10, y: 20, width: 1280, height: 720 }, {
      screenToDipRect: () => { throw new Error('no display'); },
    }),
    { x: 10, y: 20, width: 1280, height: 720 },
  );
  assert.equal(convertPhysicalRectToDip({ x: 0, y: 0, width: 0, height: 720 }, scaledScreen), null);
  assert.equal(convertPhysicalRectToDip(null, scaledScreen), null);
});

test('visibility truth table, lazy BrowserWindow creation, click-through flags, bounds sync, and calibration auto-off', async () => {
  const f = createFixture({
    screenApi: {
      screenToDipRect: (_win, rect) => ({
        x: Math.round(rect.x / 1.25),
        y: Math.round(rect.y / 1.25),
        width: Math.round(rect.width / 1.25),
        height: Math.round(rect.height / 1.25),
      }),
    },
  });
  try {
    // Pure truth-table checks
    const validVp = { client: 'pc', dipRect: { x: 0, y: 0, width: 1920, height: 1080 }, foreground: true, prtsFocused: false, occluded: false, prtsOccluded: false };
    assert.equal(computeGameOverlayShouldShow({ enabled: true, viewport: validVp, hasVisibleContent: false, calibrationPreview: false }), false);
    assert.equal(computeGameOverlayShouldShow({ enabled: true, viewport: validVp, hasVisibleContent: true, calibrationPreview: false }), true);
    assert.equal(computeGameOverlayShouldShow({ enabled: true, viewport: { ...validVp, occluded: true }, hasVisibleContent: true }), false);
    assert.equal(computeGameOverlayShouldShow({ enabled: true, viewport: { ...validVp, occluded: true }, hasVisibleContent: true, calibrationPreview: true }), false);
    assert.equal(computeGameOverlayShouldShow({ enabled: true, viewport: { ...validVp, prtsOccluded: true }, hasVisibleContent: true, calibrationPreview: false }), false);
    assert.equal(computeGameOverlayShouldShow({ enabled: true, viewport: { ...validVp, prtsOccluded: true, foreground: false, prtsFocused: true }, hasVisibleContent: false, calibrationPreview: true }), true);
    assert.equal(computeGameOverlayShouldShow({ enabled: true, viewport: { ...validVp, foreground: false }, hasVisibleContent: true }), false);
    assert.equal(computeGameOverlayShouldShow({ enabled: true, viewport: { ...validVp, foreground: false, prtsFocused: true }, calibrationPreview: true }), true);
    assert.equal(computeGameOverlayShouldShow({ enabled: false, viewport: validVp, hasVisibleContent: true, calibrationPreview: false }), false);
    assert.equal(computeGameOverlayShouldShow({ enabled: false, viewport: validVp, hasVisibleContent: false, calibrationPreview: true }), true);
    assert.equal(computeGameOverlayShouldShow({ enabled: true, viewport: null, hasVisibleContent: true, calibrationPreview: true }), false);

    // Payload visibility detection
    assert.equal(hasVisibleOverlayPayload(null), false);
    assert.equal(hasVisibleOverlayPayload({}), false);
    assert.equal(hasVisibleOverlayPayload({ shop: { slots: [] }, board: { markers: [] } }), false);
    assert.equal(hasVisibleOverlayPayload({ shop: { visible: false, slots: [{ id: 1 }] } }), false);
    assert.equal(hasVisibleOverlayPayload({ shop: { slots: [{ slotIndex: 0 }] } }), true);
    assert.equal(hasVisibleOverlayPayload({ board: { markers: [{ row: 1, col: 2 }] } }), true);

    // 1. Valid viewport arrives with NO active payload -> lazy window NOT created yet!
    f.emitViewport({
      client: 'mumu',
      x: 250,
      y: 125,
      width: 2000,
      height: 1125,
      foreground: true,
      prtsFocused: false,
      occluded: false,
      dragging: false,
    });
    assert.equal(f.instances.length, 0);
    assert.equal(f.overlay.getState().clientSource, 'mumu');
    assert.equal(f.overlay.getState().viewportWidth, 1600);
    assert.equal(f.overlay.getState().viewportHeight, 900);
    assert.equal(f.overlay.getState().visible, false);

    // 2. Active shop payload arrives -> lazy-creates window and shows via showInactive() (never show()/focus())!
    f.invoke('game-overlay-payload', { shop: { slots: [{ slotIndex: 0, tier: 'core' }] } });
    assert.equal(f.instances.length, 1);
    const win = f.instances[0];
    assert.equal(win.loadedUrl, 'prts://app/?game-overlay=1');
    assert.equal(win.options.frame, false);
    assert.equal(win.options.transparent, true);
    assert.equal(win.options.focusable, false);
    assert.equal(win.options.resizable, false);
    assert.equal(win.options.movable, false);
    assert.equal(win.options.minimizable, false);
    assert.equal(win.options.maximizable, false);
    assert.equal(win.options.fullscreenable, false);
    assert.equal(win.options.closable, false);
    assert.equal(win.options.skipTaskbar, true);
    assert.equal(win.options.hasShadow, false);
    assert.equal(win.options.show, false);
    assert.equal(win.options.backgroundColor, '#00000000');
    assert.equal(win.options.webPreferences.contextIsolation, true);
    assert.equal(win.options.webPreferences.nodeIntegration, false);
    assert.equal(win.options.webPreferences.sandbox, true);
    assert.equal(win.options.webPreferences.backgroundThrottling, false);
    assert.deepEqual(win.bounds, { x: 200, y: 100, width: 1600, height: 900 });
    assert.equal(win.isVisible(), true);
    assert.equal(f.overlay.getState().visible, true);

    // Strictly setIgnoreMouseEvents(true) with NO forward:true!
    const ignoreCalls = win.calls.filter(c => c.method === 'setIgnoreMouseEvents');
    assert.ok(ignoreCalls.length >= 1);
    for (const call of ignoreCalls) {
      assert.deepEqual(call.args, [true]);
    }
    assert.equal(win.calls.some(c => c.method === 'show' || c.method === 'focus'), false);
    assert.ok(win.calls.some(c => c.method === 'showInactive'));
    assert.ok(win.calls.some(c => c.method === 'setAlwaysOnTop' && c.args[0] === true && c.args[1] === 'screen-saver'));

    // Payload push envelope carries viewport, prefs, dragging, calibrationPreview
    const lastPush = win.sent.filter(m => m.channel === 'game-overlay-payload-push').at(-1);
    assert.ok(lastPush);
    assert.equal(lastPush.payload.clientSource, 'mumu');
    assert.equal(lastPush.payload.viewportWidth, 1600);
    assert.equal(lastPush.payload.viewportHeight, 900);
    assert.equal(lastPush.payload.dragging, false);
    assert.equal(lastPush.payload.calibrationPreview, false);
    assert.equal(lastPush.payload.payload.shop.slots.length, 1);

    // 3. Occluded -> immediately hides!
    f.emitViewport({
      client: 'mumu',
      x: 250,
      y: 125,
      width: 2000,
      height: 1125,
      foreground: true,
      prtsFocused: false,
      occluded: true,
      dragging: false,
    });
    assert.equal(win.isVisible(), false);
    assert.equal(f.overlay.getState().visible, false);

    // 4. Unoccluded + moved + dragging -> repositions via setBounds(..., false), shows via showInactive, pushes dragging: true
    f.emitViewport({
      client: 'mumu',
      x: 375,
      y: 250,
      width: 2000,
      height: 1125,
      foreground: true,
      prtsFocused: false,
      occluded: false,
      dragging: true,
    });
    assert.equal(win.isVisible(), true);
    assert.deepEqual(win.bounds, { x: 300, y: 200, width: 1600, height: 900 });
    assert.ok(win.calls.some(c => c.method === 'setBounds' && c.args[0].x === 300 && c.args[1] === false));
    const dragPush = win.sent.filter(m => m.channel === 'game-overlay-payload-push').at(-1);
    assert.equal(dragPush.payload.dragging, true);

    // 5. Game loses focus to foreign window -> immediately hides
    f.emitViewport({
      client: 'mumu',
      x: 375,
      y: 250,
      width: 2000,
      height: 1125,
      foreground: false,
      prtsFocused: false,
      occluded: false,
      dragging: false,
    });
    assert.equal(win.isVisible(), false);

    // 6. Focus moves to PRTS -> visible; then back to Game -> re-asserts setAlwaysOnTop(true, 'screen-saver')
    f.emitViewport({
      client: 'mumu',
      x: 375,
      y: 250,
      width: 2000,
      height: 1125,
      foreground: true,
      prtsFocused: true,
      occluded: false,
      dragging: false,
    });
    assert.equal(win.isVisible(), true);
    const onTopBefore = win.calls.filter(c => c.method === 'setAlwaysOnTop').length;
    f.emitViewport({
      client: 'mumu',
      x: 375,
      y: 250,
      width: 2000,
      height: 1125,
      foreground: true,
      prtsFocused: false,
      occluded: false,
      dragging: false,
    });
    assert.ok(win.calls.filter(c => c.method === 'setAlwaysOnTop').length > onTopBefore);

    // 7. Empty payload without calibration -> hides; calibrationPreview turns on & auto-expires
    f.invoke('game-overlay-payload', { shop: { slots: [] }, board: null });
    assert.equal(win.isVisible(), false);
    f.emitViewport({
      client: 'mumu',
      x: 375,
      y: 250,
      width: 2000,
      height: 1125,
      foreground: false,
      prtsFocused: true,
      occluded: false,
      dragging: false,
    });
    const calOn = f.invoke('game-overlay-calibrate', 60);
    assert.equal(calOn.calibrationPreview, true);
    assert.equal(win.isVisible(), true);

    await new Promise(resolve => setTimeout(resolve, 110));
    assert.equal(f.overlay.getState().calibrationPreview, false);
    assert.equal(win.isVisible(), false);

    // Explicit cancel with 0
    f.invoke('game-overlay-calibrate', 5000);
    assert.equal(win.isVisible(), true);
    f.invoke('game-overlay-calibrate', 0);
    assert.equal(f.overlay.getState().calibrationPreview, false);
    assert.equal(win.isVisible(), false);

    // 8. Board payload shows overlay, then client:'none' hides it
    f.emitViewport({
      client: 'ldplayer',
      x: 0,
      y: 0,
      width: 1600,
      height: 900,
      foreground: true,
      prtsFocused: false,
      occluded: false,
      dragging: false,
    });
    f.invoke('game-overlay-payload', { board: { markers: [{ row: 2, col: 3 }] } });
    assert.equal(win.isVisible(), true);
    f.emitViewport({ client: 'none', x: 0, y: 0, width: 0, height: 0, foreground: false, occluded: false, dragging: false });
    assert.equal(win.isVisible(), false);
    assert.equal(f.overlay.getState().clientSource, 'none');
  } finally {
    f.cleanup();
  }
});

test('global shortcut toggles enabled across mainWindow/hudWindow/overlayWindow, handles conflict non-blockingly, and validates senders', () => {
  const f = createFixture();
  try {
    assert.ok(f.registeredShortcuts.has('Alt+S'));
    assert.equal(f.overlay.getState().shortcutAvailable, true);

    // Bring up overlay window so all 3 windows exist
    f.emitViewport({ client: 'pc', x: 0, y: 0, width: 1920, height: 1080, foreground: true, occluded: false, dragging: false });
    f.invoke('game-overlay-payload', { shop: { slots: [{ slotIndex: 0 }] } });
    const win = f.instances[0];
    assert.equal(win.isVisible(), true);

    f.mainSent.length = 0;
    f.hudSent.length = 0;
    win.sent.length = 0;

    // Trigger Alt+S -> toggles enabled to false and broadcasts to all 3 windows
    f.registeredShortcuts.get('Alt+S')();
    assert.equal(f.overlay.getState().enabled, false);
    assert.equal(win.isVisible(), false);
    assert.equal(f.mainSent.filter(m => m.channel === 'game-overlay-state').at(-1).payload.enabled, false);
    assert.equal(f.hudSent.filter(m => m.channel === 'game-overlay-state').at(-1).payload.enabled, false);
    assert.equal(win.sent.filter(m => m.channel === 'game-overlay-state').at(-1).payload.enabled, false);

    // Trigger Alt+S again -> toggles enabled back to true and shows overlay
    f.registeredShortcuts.get('Alt+S')();
    assert.equal(f.overlay.getState().enabled, true);
    assert.equal(win.isVisible(), true);

    // Trusted sender checks: prts://app/ and dev localhost allowed, untrusted URL rejected
    assert.equal(isTrustedOverlayUrl('prts://app/?game-overlay=1'), true);
    assert.equal(isTrustedOverlayUrl('http://localhost:5173/?game-overlay=1'), true);
    assert.equal(isTrustedOverlayUrl('http://127.0.0.1:4173/'), true);
    assert.equal(isTrustedOverlayUrl('https://evil.example/'), false);

    assert.throws(
      () => f.handlers.get('game-overlay-get')({
        sender: { mainFrame: { url: 'https://evil.example/' } },
        senderFrame: { url: 'https://evil.example/' },
      }),
      /Forbidden/,
    );
    // Overlay window itself is trusted and gets latest payload pushed on getState
    win.sent.length = 0;
    const fromOverlay = f.invoke('game-overlay-get', undefined, win.webContents);
    assert.equal(fromOverlay.enabled, true);
    assert.ok(win.sent.some(m => m.channel === 'game-overlay-payload-push'));

    // will-quit stops watcher and unregisters shortcut cleanly
    f.app.emit('will-quit');
    assert.equal(f.getWatcherStats().stops, 1);
    assert.equal(f.registeredShortcuts.size, 0);
  } finally {
    f.cleanup();
  }

  // Shortcut already taken (returns false or throws) must not block
  for (const opts of [{ shortcutAvailable: false }, { shortcutThrows: true }]) {
    const taken = createFixture(opts);
    try {
      assert.equal(taken.overlay.getState().shortcut, 'Alt+S');
      assert.equal(taken.overlay.getState().shortcutAvailable, false);
      assert.equal(taken.overlay.getState().available, true);
    } finally {
      taken.cleanup();
    }
  }
});

function createDarkBgra(width, height) {
  const bgra = Buffer.alloc(width * height * 4, 0);
  for (let i = 0; i < width * height; i++) {
    bgra[i * 4] = 24;
    bgra[i * 4 + 1] = 22;
    bgra[i * 4 + 2] = 18;
    bgra[i * 4 + 3] = 255;
  }
  return bgra;
}

function paintBadge(bgra, width, height, cx, cy, r, isBanned) {
  const paintCircle = (rad, b, g, red) => {
    for (let y = Math.max(0, Math.floor(cy - rad)); y <= Math.min(height - 1, Math.ceil(cy + rad)); y++) {
      for (let x = Math.max(0, Math.floor(cx - rad)); x <= Math.min(width - 1, Math.ceil(cx + rad)); x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= rad * rad) {
          const off = (y * width + x) * 4;
          bgra[off] = b;
          bgra[off + 1] = g;
          bgra[off + 2] = red;
        }
      }
    }
  };
  if (isBanned) {
    paintCircle(r, 78, 80, 76);
    paintCircle(Math.max(3, r * 0.32), 165, 165, 165);
  } else {
    paintCircle(r, 175, 225, 20);
  }
}

function buildStandardCovenantScreen(bannedSet) {
  const width = 1800;
  const height = 960;
  const bgra = createDarkBgra(width, height);
  const th = 22;
  const x0 = 220;
  const dx = 130;
  const lines = [[{ t: '1/3 确认本局信息', x: 100, y: 40, w: 220, h: 24 }]];
  const addItems = (names, y) => {
    const words = [];
    names.forEach((name, idx) => {
      const cx = x0 + idx * dx;
      paintBadge(bgra, width, height, cx, y - 2.8 * th, 1.65 * th, bannedSet.has(name));
      const w = name.length * 20;
      words.push({ t: name, x: cx - w / 2, y, w, h: th });
    });
    lines.push(words);
  };
  addItems(CORE_COVENANTS, 260);
  addItems(SUB_COVENANTS.slice(0, 10), 520);
  addItems(SUB_COVENANTS.slice(10), 670);
  return { bgra, width, height, lines };
}

test('covenant-ocr manualScan temporarily hides and restores visible gameOverlay (even on capture failure) without flickering during auto-poll', async () => {
  const std = buildStandardCovenantScreen(new Set(['炎', '精准']));
  const f = createFixture();
  const timeline = [];
  let shouldThrow = false;
  const ocrHandlers = new Map();

  // Make gameOverlay visible first
  f.emitViewport({ client: 'pc', x: 0, y: 0, width: 1920, height: 1080, foreground: true, occluded: false, dragging: false });
  f.invoke('game-overlay-payload', { shop: { slots: [{ slotIndex: 0 }] } });
  const overlayWin = f.instances[0];
  assert.equal(f.overlay.isVisible(), true);
  assert.equal(f.overlay.getMediaSourceId(), 'window:88:0');

  const ocr = installCovenantOcr({
    mainWindow: f.mainWindow,
    ipcMain: { handle: (ch, fn) => ocrHandlers.set(ch, fn), removeHandler: (ch) => ocrHandlers.delete(ch) },
    getExcludedWindowHandles: () => [f.overlay.getMediaSourceId().split(':')[1]].filter(Boolean),
    // Critically: game monitor is NOT in getExcludedDisplayIds (only PRTS display '10' excluded)
    getExcludedDisplayIds: () => ['10'],
    isSingleDisplay: () => false,
    setGameOverlayTemporarilyHidden: (hidden) => {
      const changed = f.overlay.setTemporarilyHidden(hidden);
      timeline.push(`${hidden ? 'hide' : 'restore'}:${changed}:${overlayWin.isVisible()}`);
      return changed;
    },
    desktopCapturer: {
      getSources: async ({ types }) => {
        timeline.push(`capture:${types[0]}:overlayVisible=${overlayWin.isVisible()}`);
        if (shouldThrow) throw new Error('capture failure');
        if (types.includes('window')) {
          return [
            {
              // Overlay window handle '88' must be excluded even if its title were misleading
              id: 'window:88:0',
              name: '明日方舟',
              thumbnail: {
                isEmpty: () => false,
                getSize: () => ({ width: std.width, height: std.height }),
                toBitmap: () => createDarkBgra(std.width, std.height),
                toPNG: () => Buffer.from('overlay-ignored'),
              },
            },
            {
              id: 'window:2:0',
              name: '明日方舟',
              thumbnail: {
                isEmpty: () => false,
                getSize: () => ({ width: std.width, height: std.height }),
                toBitmap: () => std.bgra,
                toPNG: () => Buffer.from('game-window'),
              },
            },
          ];
        }
        return [
          {
            id: 'screen:1:0',
            display_id: '20',
            thumbnail: {
              isEmpty: () => false,
              getSize: () => ({ width: std.width, height: std.height }),
              toBitmap: () => std.bgra,
              toPNG: () => Buffer.from('game-screen'),
            },
          },
        ];
      },
    },
    clipboard: { readImage: () => ({ isEmpty: () => true }) },
    globalShortcut: null,
    ocrRunner: { recognizePng: async () => ({ lines: std.lines }), stop: () => {} },
    captureSettleMs: 0,
    autoPollMs: 60_000,
    fastRetryMs: 0,
  });

  const senderEvent = { sender: f.mainWindow.webContents, senderFrame: f.mainWindow.webContents.mainFrame };
  try {
    // 1. Manual scan hides visible gameOverlay before capture and restores it after
    const res = await ocrHandlers.get('covenant-ocr-window')(senderEvent);
    assert.equal(res.status, 'ready');
    assert.deepEqual(res.bannedCovenants, ['炎', '精准']);
    assert.deepEqual(timeline, [
      'hide:true:false',
      'capture:window:overlayVisible=false',
      'restore:true:true',
    ]);
    assert.equal(overlayWin.isVisible(), true);

    // 2. Capture error still restores gameOverlay cleanly
    timeline.length = 0;
    shouldThrow = true;
    const errRes = await ocrHandlers.get('covenant-ocr-window')(senderEvent);
    assert.equal(errRes.status, 'error');
    assert.deepEqual(timeline, [
      'hide:true:false',
      'capture:window:overlayVisible=false',
      'restore:true:true',
    ]);
    assert.equal(overlayWin.isVisible(), true);

    // 3. Background auto-poll uses dual-display whole-screen fast path and never hides/flickers gameOverlay
    timeline.length = 0;
    shouldThrow = false;
    await ocr.pollOnce();
    assert.ok(!timeline.some(e => e.startsWith('hide:') || e.startsWith('restore:')));
    assert.ok(timeline.some(e => e.startsWith('capture:screen:')));
  } finally {
    ocr.dispose();
    f.cleanup();
  }
});

test('PS_VIEWPORT_WATCHER_SCRIPT and createWin32ViewportWatcher cover DPI awareness, client priority, occlusion, drag, and clean stdout parsing', () => {
  // Script contract checks
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /SetProcessDpiAwarenessContext\(new IntPtr\(-4\)\)/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /SetProcessDPIAware/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /GetClientRect/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /ClientToScreen/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /arknights\.exe/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /mumunxdevice\.exe/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /mumuplayer\.exe/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /nemuplayer\.exe/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /dnplayer\.exe/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /nemudisplay/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /nemuwin/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /RenderWindow/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /TheRender/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /subWin/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /GW_HWNDPREV = 3/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /DWMWA_CLOAKED = 14/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /WS_EX_TRANSPARENT/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /ACTIVE_POLL_MS = 65/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /IDLE_POLL_MS = 450/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /DRAG_HOLD_MS = 140/);
  // P0-1 & Self-Occlusion refinement: narrow PRTS surfaces (<=540w or <=360h) never occlude; wide PRTS reports prtsOccluded >=45% (exempted during calibrationPreview) while third-party windows still set occluded >=15%
  assert.equal(DEFAULT_CALIBRATION_MS, 8000);
  const occludedSection = PS_VIEWPORT_WATCHER_SCRIPT.slice(
    PS_VIEWPORT_WATCHER_SCRIPT.indexOf('static bool IsOccluded'),
    PS_VIEWPORT_WATCHER_SCRIPT.indexOf('public static void Run'),
  );
  assert.match(occludedSection, /bool ownProcess = \(pid == gamePid\) \|\| \(renderPid != 0 && pid == renderPid\);/);
  assert.match(occludedSection, /out bool prtsOccluded/);
  assert.match(occludedSection, /ww <= 540 \|\| wh <= 360/);
  assert.match(occludedSection, /clientArea \* 45L/);
  assert.match(PS_VIEWPORT_WATCHER_SCRIPT, /\\"prtsOccluded\\":/);

  // P1-4: index.html suppresses #app-startup synchronously before first paint for ?game-overlay=1 and ?hud=1
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(indexHtml, /game-overlay\|hud/);
  assert.match(indexHtml, /html\.prts-hud-transparent #app-startup\s*\{\s*display:\s*none !important;/);

  if (process.platform === 'win32') {
    const received = [];
    let killed = 0;
    const fakeProc = new EventEmitter();
    fakeProc.stdout = new EventEmitter();
    fakeProc.stdout.setEncoding = () => {};
    fakeProc.kill = () => { killed += 1; };

    const watcherDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prts-watcher-atomic-'));
    try {
      const watcher = createWin32ViewportWatcher({
        prtsPid: 1234,
        onUpdate: (ev) => received.push(ev),
        spawnFn: () => fakeProc,
        scriptDir: watcherDir,
      });
      assert.ok(watcher);
      assert.equal(fs.existsSync(path.join(watcherDir, 'game-viewport-watcher-v1.ps1')), true);
      fakeProc.stdout.emit('data', 'not-json\n{"client":"pc","x":10,"y":20,');
      fakeProc.stdout.emit('data', '"width":1920,"height":1080,"foreground":true,"occluded":false,"dragging":false}\n');
      assert.equal(received.length, 1);
      assert.equal(received[0].client, 'pc');
      assert.equal(received[0].width, 1920);
      watcher.stop();
      assert.equal(killed, 1);
    } finally {
      fs.rmSync(watcherDir, { recursive: true, force: true });
    }
  }
});

test('P1-4, P1-5, and P2-7 regressions: did-finish-load readiness, mixed-DPI bounds recovery, display-metrics-changed, isolated scriptDir, and single-exit guard', async () => {
  // 1. P1-4: Overlay stays hidden on ready-to-show and only reveals on did-finish-load
  const fReady = createFixture({ autoReady: false, readyShowFallbackMs: 5000 });
  try {
    // P2-7: installGameOverlay passes product-isolated <userData>/overlay-watcher as scriptDir
    assert.equal(fReady.getWatcherStats().options.scriptDir, path.join(fReady.tmpDir, 'overlay-watcher'));

    fReady.emitViewport({
      client: 'pc', x: 0, y: 0, width: 1920, height: 1080,
      foreground: true, prtsFocused: false, occluded: false, dragging: false,
    });
    fReady.invoke('game-overlay-payload', { shop: { slots: [{ slotIndex: 0 }] } });
    assert.equal(fReady.instances.length, 1);
    const win = fReady.instances[0];
    assert.equal(win.isVisible(), false);

    // ready-to-show alone MUST NOT reveal the window before renderer scripts finish loading
    win.emit('ready-to-show');
    assert.equal(win.isVisible(), false);
    assert.equal(fReady.overlay.getState().visible, false);

    // did-finish-load reveals via showInactive() and pushes payload
    win.webContents.emit('did-finish-load');
    assert.equal(win.isVisible(), true);
    assert.equal(fReady.overlay.getState().visible, true);
    assert.ok(win.sent.some(m => m.channel === 'game-overlay-payload-push'));
  } finally {
    fReady.cleanup();
  }

  // 2. P1-5: Mixed-DPI setBounds drift triggers temporary setResizable(true)->setBounds->setResizable(false),
  //    and display-metrics-changed re-converts physicalRect -> dipRect and cleans up listener on dispose()
  const screenEmitter = new EventEmitter();
  let scaleFactor = 1.25;
  screenEmitter.screenToDipRect = (_win, rect) => ({
    x: Math.round(rect.x / scaleFactor),
    y: Math.round(rect.y / scaleFactor),
    width: Math.round(rect.width / scaleFactor),
    height: Math.round(rect.height / scaleFactor),
  });
  const fDpi = createFixture({ screenApi: screenEmitter, simulateMixedDpiDrift: true });
  try {
    assert.equal(screenEmitter.listenerCount('display-metrics-changed'), 1);

    fDpi.emitViewport({
      client: 'pc', x: 0, y: 0, width: 2400, height: 1350,
      foreground: true, prtsFocused: false, occluded: false, dragging: false,
    });
    fDpi.invoke('game-overlay-payload', { shop: { slots: [{ slotIndex: 0 }] } });
    const win = fDpi.instances[0];
    assert.deepEqual(win.bounds, { x: 0, y: 0, width: 1920, height: 1080 });

    // Move across monitors -> initial non-resizable setBounds drifts, recovery unlocks setResizable(true) -> setBounds -> setResizable(false)
    fDpi.emitViewport({
      client: 'pc', x: 2500, y: 0, width: 2400, height: 1350,
      foreground: true, prtsFocused: false, occluded: false, dragging: false,
    });
    assert.deepEqual(win.bounds, { x: 2000, y: 0, width: 1920, height: 1080 });
    assert.equal(win.resizable, false);
    const resizeCalls = win.calls.filter(c => c.method === 'setResizable').map(c => c.args[0]);
    assert.deepEqual(resizeCalls.slice(-2), [true, false]);

    // Live DPI scale change from 125% -> 150% via display-metrics-changed
    fDpi.mainSent.length = 0;
    win.sent.length = 0;
    scaleFactor = 1.5;
    screenEmitter.emit('display-metrics-changed');
    assert.deepEqual(win.bounds, { x: 1667, y: 0, width: 1600, height: 900 });
    assert.equal(fDpi.overlay.getState().viewportWidth, 1600);
    assert.equal(fDpi.overlay.getState().viewportHeight, 900);
    assert.ok(win.sent.some(m => m.channel === 'game-overlay-payload-push' && m.payload.viewportWidth === 1600));
    assert.ok(fDpi.mainSent.some(m => m.channel === 'game-overlay-state' && m.payload.viewportWidth === 1600));
  } finally {
    fDpi.cleanup();
  }
  assert.equal(screenEmitter.listenerCount('display-metrics-changed'), 0);

  // 3. P2-7: Single-exit guard prevents duplicate restart timers when both 'error' and 'close' fire on one proc
  if (process.platform === 'win32') {
    const procs = [];
    const watcherDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prts-watcher-guard-'));
    try {
      const watcher = createWin32ViewportWatcher({
        prtsPid: 1234,
        onUpdate: () => {},
        scriptDir: watcherDir,
        maxRestarts: 2,
        restartDelayMs: 25,
        spawnFn: () => {
          const proc = new EventEmitter();
          proc.stdout = new EventEmitter();
          proc.stdout.setEncoding = () => {};
          proc.kill = () => {};
          procs.push(proc);
          return proc;
        },
      });
      assert.equal(procs.length, 1);
      // Emit BOTH 'error' and 'close' on proc 0: must count as only 1 exit & schedule only 1 restart!
      procs[0].emit('error', new Error('spawn failed'));
      procs[0].emit('close', 1);
      await new Promise(resolve => setTimeout(resolve, 60));
      assert.equal(procs.length, 2);

      // Second proc can still restart once more (restartCount was 1, not 2!)
      procs[1].emit('error', new Error('spawn failed 2'));
      procs[1].emit('close', 1);
      await new Promise(resolve => setTimeout(resolve, 60));
      assert.equal(procs.length, 3);

      // Third proc hits maxRestarts=2 and does NOT restart again
      procs[2].emit('close', 1);
      await new Promise(resolve => setTimeout(resolve, 60));
      assert.equal(procs.length, 3);
      watcher.stop();
    } finally {
      fs.rmSync(watcherDir, { recursive: true, force: true });
    }
  }
});
