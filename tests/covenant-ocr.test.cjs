const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  CORE_COVENANTS,
  SUB_COVENANTS,
  COVENANT_NAMES,
  PS_WINRT_OCR_SCRIPT,
  classifyBadgeBgra,
  looksLikeCovenantScreen,
  evaluateOcrLines,
  extractCovenantBoxesFromLine,
  probeBottomSixSubBadges,
  inferMissingGridCovenants,
  mergeCovenantScanResult,
  encodeImageForOcr,
  createWinRtOcrRunner,
  installCovenantOcr,
} = require('../electron/covenant-ocr.cjs');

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

function paintCircle(bgra, width, height, cx, cy, r, b, g, red) {
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(height - 1, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(width - 1, Math.ceil(cx + r)); x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
        const off = (y * width + x) * 4;
        bgra[off] = b;
        bgra[off + 1] = g;
        bgra[off + 2] = red;
      }
    }
  }
}

function paintBadge(bgra, width, height, cx, cy, r, isBanned) {
  if (isBanned) {
    paintCircle(bgra, width, height, cx, cy, r, 78, 80, 76);
    paintCircle(bgra, width, height, cx, cy, Math.max(3, r * 0.32), 165, 165, 165);
  } else {
    paintCircle(bgra, width, height, cx, cy, r, 175, 225, 20);
  }
}

test('classifyBadgeBgra supports textHeight >= 6 and multi-offset sampling across 16:9 and 20:9 aspect ratios', () => {
  const width = 1600;
  const height = 720;
  for (const ratio of [2.25, 2.8, 3.15, 3.85, 4.35]) {
    for (const th of [6, 20]) {
      const bgra = createDarkBgra(width, height);
      const top = 360;
      const radius = th * 2.3;
      const cy = top - th * ratio;
      paintBadge(bgra, width, height, 300, cy, radius, false);
      paintBadge(bgra, width, height, 600, cy, radius, true);
      assert.equal(classifyBadgeBgra(bgra, width, height, { left: 280, top, right: 320, bottom: top + th }), 1);
      assert.equal(classifyBadgeBgra(bgra, width, height, { left: 580, top, right: 620, bottom: top + th }), -1);
      assert.equal(classifyBadgeBgra(bgra, width, height, { left: 900, top, right: 940, bottom: top + th }), 0);
    }
  }
  const small = createDarkBgra(400, 300);
  paintBadge(small, 400, 300, 100, 80, 12, false);
  assert.equal(classifyBadgeBgra(small, 400, 300, { left: 90, top: 94, right: 110, bottom: 99 }), 0);
});

test('probeBottomSixSubBadges infers uniform bottom 6 sub-badges and refuses mixed or blank rows', () => {
  const width = 1800;
  const height = 900;
  const x0 = 260;
  const dx = 120;
  const top1 = 520;
  const th = 22;
  const row1 = SUB_COVENANTS.slice(0, 10).map((name, i) => ({
    name,
    cx: x0 + i * dx,
    top: top1,
    th,
  }));
  const missing6 = SUB_COVENANTS.slice(10);
  const cy2 = top1 + th * 6.8;
  const r2 = th * 2.4;

  const greyBgra = createDarkBgra(width, height);
  for (let k = 0; k < 6; k++) paintBadge(greyBgra, width, height, x0 + k * dx, cy2, r2, true);
  const greyRes = probeBottomSixSubBadges(greyBgra, width, height, row1, missing6, x0);
  assert.equal(Object.keys(greyRes).length, 6);
  assert.equal(greyRes['奥术'], -1);
  assert.equal(greyRes['奇迹'], -1);

  const greenBgra = createDarkBgra(width, height);
  for (let k = 0; k < 6; k++) paintBadge(greenBgra, width, height, x0 + k * dx, cy2, r2, false);
  const greenRes = probeBottomSixSubBadges(greenBgra, width, height, row1, missing6, x0);
  assert.equal(Object.keys(greenRes).length, 6);
  assert.equal(greenRes['迅捷'], 1);

  const mixedBgra = Buffer.from(greyBgra);
  paintBadge(mixedBgra, width, height, x0 + 2 * dx, cy2, r2, false);
  assert.deepEqual(probeBottomSixSubBadges(mixedBgra, width, height, row1, missing6, x0), {});
  assert.deepEqual(probeBottomSixSubBadges(createDarkBgra(width, height), width, height, row1, missing6, x0), {});
});

function buildStandardScreen(bannedSet, { header = '1/3 确认本局信息', includeBottomSix = true, subset = null } = {}) {
  const width = 1800;
  const height = 960;
  const bgra = createDarkBgra(width, height);
  const th = 22;
  const x0 = 220;
  const dx = 130;
  const coreY = 260;
  const subRow1Y = 520;
  const subRow2Y = 670;
  const lines = [[{ t: header, x: 100, y: 40, w: 220, h: 24 }]];

  const isIncluded = (name) => !subset || subset.includes(name);
  const addItems = (names, y) => {
    const words = [];
    names.forEach((name, idx) => {
      if (!isIncluded(name)) return;
      const cx = x0 + idx * dx;
      const banned = bannedSet.has(name);
      paintBadge(bgra, width, height, cx, y - 2.8 * th, 1.65 * th, banned);
      const w = name.length * 20;
      words.push({ t: name, x: cx - w / 2, y, w, h: th });
    });
    if (words.length) lines.push(words);
  };

  addItems(CORE_COVENANTS, coreY);
  addItems(SUB_COVENANTS.slice(0, 10), subRow1Y);
  if (includeBottomSix) {
    addItems(SUB_COVENANTS.slice(10), subRow2Y);
  }
  return { bgra, width, height, lines };
}

test('evaluateOcrLines handles standard 26-covenant scan, quick-mode 18/18 auto-completion, and solo bottom-6 probe', () => {
  // 1. Standard 26-covenant scan
  const stdBans = new Set(['萨尔贡', '维多利亚', '奥术', '奇迹']);
  const std = buildStandardScreen(stdBans);
  const stdRes = evaluateOcrLines(std.lines, std.bgra, std.width, std.height);
  assert.equal(stdRes.complete, true);
  assert.equal(stdRes.seenCovenants.length, 26);
  assert.deepEqual(stdRes.missingCovenants, []);
  assert.deepEqual(stdRes.bannedCovenants, ['萨尔贡', '维多利亚', '奥术', '奇迹']);

  // 2. Quick mode (极速模拟): 8 core + 10 sub = 18 visible -> complete: true and missing 8 marked banned
  const quickPool = [...CORE_COVENANTS.slice(0, 8), ...SUB_COVENANTS.slice(0, 10)];
  const quickBansOnScreen = new Set(['乌萨斯', '精准']);
  const quick = buildStandardScreen(quickBansOnScreen, { header: '极速模拟 1/3 确认本局信息', subset: quickPool });
  const quickRes = evaluateOcrLines(quick.lines, quick.bgra, quick.width, quick.height);
  assert.equal(quickRes.isQuickMode, true);
  assert.equal(quickRes.complete, true);
  assert.equal(quickRes.seenCovenants.length, 26);
  assert.deepEqual(quickRes.missingCovenants, []);
  for (const name of ['乌萨斯', '精准', '伊比利亚', '莱塔尼亚', '奥术', '迅捷', '灵巧', '坚守', '助力', '奇迹']) {
    assert.ok(quickRes.bannedCovenants.includes(name), `${name} should be banned in quick mode`);
  }
  assert.ok(!quickRes.bannedCovenants.includes('炎'));

  // 3. Solo mode (单人模拟 / 规程等级): top 20 recognized + bottom 6 uniform badges without text labels -> auto-completed to 26!
  const soloBans = new Set(['炎', '奥术', '迅捷', '灵巧', '坚守', '助力', '奇迹']);
  const soloWithCircles = buildStandardScreen(soloBans, { header: '单人模拟 规程等级15', includeBottomSix: false });
  const bottomY = 520 + 22 * 6.8;
  for (let k = 0; k < 6; k++) {
    paintBadge(soloWithCircles.bgra, soloWithCircles.width, soloWithCircles.height, 220 + k * 130, bottomY, 22 * 2.4, true);
  }
  const soloProbedRes = evaluateOcrLines(soloWithCircles.lines, soloWithCircles.bgra, soloWithCircles.width, soloWithCircles.height);
  assert.equal(soloProbedRes.isSoloMode, true);
  assert.equal(soloProbedRes.complete, true);
  assert.equal(soloProbedRes.seenCovenants.length, 26);
  assert.deepEqual(soloProbedRes.bannedCovenants, ['炎', '奥术', '迅捷', '灵巧', '坚守', '助力', '奇迹']);
});

test('grey-text OCR substitutions resolve to the canonical covenant', () => {
  for (const [canonical, variants] of Object.entries({ 绝技: ['绝枝','绝妓','绝伎'], 奇迹: ['奇连','奇绩'], 突袭: ['突装','突袋'], 远见: ['远现'], 独行: ['独街'] })) {
    for (const t of variants) assert.equal(extractCovenantBoxesFromLine([{ t, x: 10, y: 160, w: 40, h: 20 }])[0]?.name, canonical);
  }
});

test('OCR strips punctuation without moving boxes, restores partial words and slides past noise', () => {
  const word = (t, x) => ({ t, x, w: t.length * 16, y: 200, h: 18 });
  const box = { left: 100, top: 200, right: 132, bottom: 218 };
  const extract = words => extractCovenantBoxesFromLine(words);
  assert.deepEqual(extract([word('，', 84), word('坚', 100), word('守', 116)]), [{ name: '坚守', box }]);
  for (const [text, name] of [['坚宇', '坚守'], ['紧守', '坚守'], ['多利亚', '维多利亚'], ['西米尔', '卡西米尔'], ['助カ', '助力']]) {
    assert.equal(extract([word(text, 100)])[0]?.name, name);
  }
  assert.deepEqual(extract([word('噪坚宇讯捷', 84)]).map(hit => hit.name), ['坚守', '迅捷']);
  for (const [t, x] of [['坚', 100], ['守', 116]]) {
    assert.deepEqual(extract([word(t, x)]), [{ name: '坚守', singleChar: true, box }]);
  }
  for (const ch of '核心盟约附加部分所含干员阵容不完整激活的亚利拉萨尔') assert.deepEqual(extract([word(ch, 100)]), []);
  assert.equal(extract([word('炎', 100)])[0].singleChar, undefined);
});

test('single-character recovery requires an in-grid badge and yields to the full name in either pass', () => {
  const width = 600, height = 600;
  const bgra = createDarkBgra(width, height);
  const char = (x, y) => [{ t: '坚', x, y, w: 16, h: 20 }];
  const scan = lines => evaluateOcrLines(lines, bgra, width, height).stateByName;
  for (const [x, y] of [[100, 200], [100, 100], [460, 350]]) {
    paintBadge(bgra, width, height, x + 16, y - 56, 33, true);
  }
  assert.deepEqual(scan([char(100, 200)]), { 坚守: -1 });
  assert.deepEqual(scan([char(100, 100), char(460, 350), char(300, 200)]), {});
  const full = [{ t: '坚守', x: 240, y: 350, w: 32, h: 20 }];
  paintBadge(bgra, width, height, 256, 294, 33, false);
  assert.deepEqual(scan([char(100, 200), full]), { 坚守: 1 });
  assert.deepEqual(scan([full, char(100, 200)]), { 坚守: 1 });
});

test('grid interpolation reads the missing second-row 坚守 badge and independently fills a missing core', () => {
  for (const banned of [false, true]) {
    const screen = buildStandardScreen(new Set(['炎']));
    const { lines, bgra, width, height } = screen;
    // 对局排序可变：把坚守放在附加第二排第二列，OCR 完全漏掉其文字。
    const bottom = lines[3];
    [bottom[1].t, bottom[3].t] = [bottom[3].t, bottom[1].t];
    const [missingWord] = bottom.splice(1, 1);
    assert.equal(missingWord.t, '坚守');
    if (banned) {
      const cx = missingWord.x + missingWord.w / 2;
      const cy = missingWord.y - 2.8 * missingWord.h;
      paintCircle(bgra, width, height, cx, cy, 1.65 * missingWord.h, 51, 50, 50);
      paintCircle(bgra, width, height, cx, cy, 7, 98, 98, 98);
    }
    for (const omitCore of [false, true]) {
      if (omitCore) lines[1].shift();
      const result = evaluateOcrLines(lines, bgra, width, height);
      assert.equal(result.complete, true);
      assert.equal(result.seenCovenants.length, 26);
      assert.deepEqual(result.bannedCovenants, banned ? ['炎', '坚守'] : ['炎']);
    }
  }
});

test('multiple empty grid slots need visible matching states and distinct aligned anchors', () => {
  const missing = ['坚守', '奇迹'];
  for (const bans of [[], missing, ['坚守']]) {
    const { lines, bgra, width, height } = buildStandardScreen(new Set(bans));
    const hits = words => words.map(w => ({ name: w.t, cx: w.x + w.w / 2, top: w.y, th: w.h }));
    const core = hits(lines[1]);
    const sub = hits([...lines[2], ...lines[3]].filter(w => !missing.includes(w.t)));
    const infer = () => inferMissingGridCovenants(bgra, width, height, core, sub, [], missing);
    assert.deepEqual(infer(), bans.length === 1 ? {} : { 坚守: bans.length ? -1 : 1, 奇迹: bans.length ? -1 : 1 });
    const original = sub[0].cx;
    sub[0].cx = sub[1].cx;
    assert.deepEqual(infer(), {});
    sub[0].cx = original + 130 * 0.46;
    assert.deepEqual(infer(), {});
  }
});

test('evaluateOcrLines prefers a conflicting covenant badge state from the grid over the header', () => {
  const width = 500, height = 900;
  const bgra = createDarkBgra(width, height);
  paintBadge(bgra, width, height, 110, 44, 33, false);
  paintBadge(bgra, width, height, 110, 444, 33, true);
  const result = evaluateOcrLines([
    [{ t: '炎', x: 100, y: 100, w: 20, h: 20 }],
    [{ t: '炎', x: 100, y: 500, w: 20, h: 20 }],
  ], bgra, width, height);
  assert.equal(result.stateByName['炎'], -1);
});

test('installCovenantOcr accumulates solo two-screen scans, prompts to scroll, and resets cleanly on reset/new-match/rescan', async () => {
  const screen1 = buildStandardScreen(new Set(['炎', '精准']), { header: '单人模拟 规程等级15', includeBottomSix: false });
  const screen2 = buildStandardScreen(new Set(['炎', '精准', '奥术', '奇迹']), {
    header: '附加盟约',
    subset: SUB_COVENANTS.slice(10),
  });
  const match2Full = buildStandardScreen(new Set(['萨尔贡', '卡西米尔']), { header: '1/3 确认本局信息' });

  let currentScreen = screen1;
  const makeFakeImg = (scr) => ({
    isEmpty: () => false,
    getSize: () => ({ width: scr.width, height: scr.height }),
    toBitmap: () => scr.bgra,
    toPNG: () => Buffer.from(JSON.stringify({ id: scr === screen1 ? 1 : scr === screen2 ? 2 : 3 })),
  });

  const sent = [];
  const handlers = new Map();
  const fakeMain = new EventEmitter();
  fakeMain.isDestroyed = () => false;
  fakeMain.getMediaSourceId = () => 'window:99:0';
  fakeMain.webContents = {
    mainFrame: { url: 'prts://app/' },
    send: (ch, payload) => { if (ch === 'covenant-ocr-state') sent.push(payload); },
  };
  const senderEvent = { sender: fakeMain.webContents, senderFrame: fakeMain.webContents.mainFrame };

  const ocr = installCovenantOcr({
    mainWindow: fakeMain,
    ipcMain: {
      handle: (name, fn) => handlers.set(name, fn),
      removeHandler: (name) => handlers.delete(name),
    },
    desktopCapturer: {
      getSources: async ({ types }) => {
        if (types.includes('window')) {
          return [{ id: 'window:2:0', name: '明日方舟', thumbnail: makeFakeImg(currentScreen) }];
        }
        return [];
      },
    },
    clipboard: { readImage: () => makeFakeImg(currentScreen) },
    globalShortcut: null,
    ocrRunner: {
      recognizePng: async (pngBuf) => {
        const key = JSON.parse(pngBuf.toString('utf8')).id;
        return { lines: key === 1 ? screen1.lines : key === 2 ? screen2.lines : match2Full.lines };
      },
      stop: () => {},
    },
    autoPollMs: 60_000,
  });

  try {
    // 1. Scan screen 1 (20/26) -> incomplete with scroll guidance
    const res1 = await handlers.get('covenant-ocr-window')(senderEvent);
    assert.equal(res1.status, 'incomplete');
    assert.equal(res1.complete, false);
    assert.equal(res1.seenCovenants.length, 20);
    assert.ok(res1.progress > 0 && res1.progress < 100);
    assert.equal(res1.stageLabel, '已识别 20/26');
    assert.deepEqual(res1.missingCovenants, SUB_COVENANTS.slice(10));
    assert.match(res1.message, /已识别 20\/26.*向下滚动/);

    // 2. Scroll down and scan screen 2 (6/26) -> merges to 26/26 ready!
    currentScreen = screen2;
    const res2 = await handlers.get('covenant-ocr-window')(senderEvent);
    assert.equal(res2.status, 'ready');
    assert.equal(res2.complete, true);
    assert.equal(res2.progress, 100);
    assert.equal(res2.stageLabel, '已读全 26/26');
    assert.equal(res2.seenCovenants.length, 26);
    assert.deepEqual(res2.bannedCovenants, ['炎', '精准', '奥术', '奇迹']);

    // 3. Re-scan after complete with screen 1 -> resets previous complete state cleanly!
    currentScreen = screen1;
    const res3 = await handlers.get('covenant-ocr-window')(senderEvent);
    assert.equal(res3.status, 'incomplete');
    assert.equal(res3.complete, false);
    assert.equal(res3.seenCovenants.length, 20);
    assert.deepEqual(res3.bannedCovenants, ['炎', '精准']);

    // 4. New match conflicts (>= 2 flips or complete+conflict) -> resets accumulated state cleanly!
    currentScreen = match2Full;
    const res4 = await handlers.get('covenant-ocr-window')(senderEvent);
    assert.equal(res4.status, 'ready');
    assert.deepEqual(res4.bannedCovenants, ['萨尔贡', '卡西米尔']);

    // 5. Explicit reset clears state
    const cleared = handlers.get('covenant-ocr-reset')(senderEvent);
    assert.equal(cleared.status, 'idle');
    assert.deepEqual(cleared.seenCovenants, []);

    // Direct merge helper conflict-reset check when incomplete -> new match screen 1
    const acc = new Map(Object.entries(evaluateOcrLines(screen1.lines, screen1.bgra, screen1.width, screen1.height).stateByName));
    const altMatchPart = buildStandardScreen(new Set(['萨尔贡', '卡西米尔']), { header: '单人模拟', includeBottomSix: false });
    const altEval = evaluateOcrLines(altMatchPart.lines, altMatchPart.bgra, altMatchPart.width, altMatchPart.height);
    const mergedAlt = mergeCovenantScanResult(acc, altEval);
    assert.equal(mergedAlt.seenCovenants.length, 20);
    assert.deepEqual(mergedAlt.bannedCovenants, ['萨尔贡', '卡西米尔']);
  } finally {
    ocr.dispose();
  }
});

test('installCovenantOcr temporarily hides HUD during capture, restores even on failure, and emits stepped progress', async () => {
  const std = buildStandardScreen(new Set(['炎', '精准']));
  const handlers = new Map();
  const publishedStates = [];
  const hudTimeline = [];
  const mainFrame = { url: 'prts://app/' };
  const fakeMain = {
    isDestroyed: () => false,
    getMediaSourceId: () => 'window:1:0',
    webContents: {
      mainFrame,
      send: (_channel, payload) => publishedStates.push({ ...payload }),
    },
  };
  const senderEvent = { sender: fakeMain.webContents, senderFrame: mainFrame };
  let shouldThrowCapture = false;

  const ocr = installCovenantOcr({
    mainWindow: fakeMain,
    ipcMain: { handle: (ch, fn) => handlers.set(ch, fn), removeHandler: (ch) => handlers.delete(ch) },
    desktopCapturer: {
      getSources: async () => {
        hudTimeline.push('capture');
        if (shouldThrowCapture) throw new Error('capture boom');
        return [{
          id: 'window:2:0',
          name: '明日方舟',
          thumbnail: {
            isEmpty: () => false,
            getSize: () => ({ width: std.width, height: std.height }),
            toBitmap: () => std.bgra,
            toPNG: () => Buffer.from('stub'),
          },
        }];
      },
    },
    clipboard: { readImage: () => ({ isEmpty: () => true }) },
    globalShortcut: null,
    ocrRunner: { recognizePng: async () => ({ lines: std.lines }), stop: () => {} },
    setHudTemporarilyHidden: (hidden) => {
      hudTimeline.push(hidden ? 'hide' : 'restore');
      return true;
    },
    captureSettleMs: 0,
    autoPollMs: 60_000,
  });

  try {
    const res = await handlers.get('covenant-ocr-window')(senderEvent);
    assert.equal(res.status, 'ready');
    assert.equal(res.progress, 100);
    assert.deepEqual(hudTimeline, ['hide', 'capture', 'restore']);
    const scanningProgresses = publishedStates.filter(s => s.status === 'scanning').map(s => s.progress);
    assert.ok(scanningProgresses.length >= 2 && scanningProgresses[0] < scanningProgresses[scanningProgresses.length - 1]);

    // Even when capture throws, HUD must still be restored cleanly!
    hudTimeline.length = 0;
    shouldThrowCapture = true;
    const errRes = await handlers.get('covenant-ocr-window')(senderEvent);
    assert.equal(errRes.status, 'error');
    assert.deepEqual(hudTimeline, ['hide', 'capture', 'restore']);

    // Background auto-poll (window capture only) must NEVER hide/flicker the HUD!
    hudTimeline.length = 0;
    shouldThrowCapture = false;
    await ocr.pollOnce();
    assert.ok(!hudTimeline.includes('hide') && !hudTimeline.includes('restore'), 'pollOnce must not hide/flicker HUD');
  } finally {
    ocr.dispose();
  }
});

function downsampleBgra(srcBgra, srcW, srcH, dstW, dstH) {
  const out = Buffer.alloc(dstW * dstH * 4, 0);
  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y + 0.5) * srcH / dstH));
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x + 0.5) * srcW / dstW));
      const sOff = (sy * srcW + sx) * 4;
      const dOff = (y * dstW + x) * 4;
      out[dOff] = srcBgra[sOff];
      out[dOff + 1] = srcBgra[sOff + 1];
      out[dOff + 2] = srcBgra[sOff + 2];
      out[dOff + 3] = srcBgra[sOff + 3];
    }
  }
  return out;
}

test('looksLikeCovenantScreen supports 320x180 thumbnail gating and two-stage capture skips 1080p on non-covenant frames', async () => {
  const std = buildStandardScreen(new Set(['萨尔贡', '维多利亚']));
  const thumb320 = downsampleBgra(std.bgra, std.width, std.height, 320, 180);
  const thumb240 = downsampleBgra(std.bgra, std.width, std.height, 240, 135);
  const thumb480 = downsampleBgra(std.bgra, std.width, std.height, 480, 270);
  const dark320 = createDarkBgra(320, 180);

  assert.equal(looksLikeCovenantScreen(thumb320, 320, 180).match, true);
  assert.equal(looksLikeCovenantScreen(thumb240, 240, 135).match, true);
  assert.equal(looksLikeCovenantScreen(thumb480, 480, 270).match, true);
  assert.equal(looksLikeCovenantScreen(std.bgra, std.width, std.height).match, true);
  assert.equal(looksLikeCovenantScreen(dark320, 320, 180).match, false);
  assert.equal(looksLikeCovenantScreen(thumb240, 239, 135).match, false);
  assert.equal(looksLikeCovenantScreen(createDarkBgra(200, 120), 200, 120).match, false);

  const captureRequests = [];
  let recognizeCalls = 0;
  let activeIsCovenant = false;

  const fakeMain = new EventEmitter();
  fakeMain.isDestroyed = () => false;
  fakeMain.getMediaSourceId = () => 'window:99:0';
  fakeMain.webContents = {
    mainFrame: { url: 'prts://app/' },
    send: () => {},
  };
  const handlers = new Map();

  const ocr = installCovenantOcr({
    mainWindow: fakeMain,
    ipcMain: {
      handle: (name, fn) => handlers.set(name, fn),
      removeHandler: (name) => handlers.delete(name),
    },
    desktopCapturer: {
      getSources: async ({ thumbnailSize }) => {
        captureRequests.push(thumbnailSize);
        const w = thumbnailSize.width;
        const h = thumbnailSize.height;
        const bgra = activeIsCovenant
          ? (w === std.width && h === std.height ? std.bgra : downsampleBgra(std.bgra, std.width, std.height, w, h))
          : createDarkBgra(w, h);
        return [{
          id: 'window:2:0',
          name: '明日方舟',
          thumbnail: {
            isEmpty: () => false,
            getSize: () => ({ width: w, height: h }),
            toBitmap: () => bgra,
            toPNG: () => Buffer.from('hd'),
          },
        }];
      },
    },
    clipboard: { readImage: () => ({ isEmpty: () => true }) },
    globalShortcut: null,
    ocrRunner: {
      recognizePng: async () => {
        recognizeCalls++;
        return { lines: std.lines };
      },
      stop: () => {},
    },
    autoPollMs: 60_000,
  });

  try {
    // 1. Non-covenant frame: only 320x180 requested, 1920x1080 & WinRT OCR skipped
    await ocr.pollOnce();
    assert.deepEqual(captureRequests, [{ width: 320, height: 180 }]);
    assert.equal(recognizeCalls, 0);

    // 2. Covenant frame appears: 320x180 gate hits -> upgrades to 1920x1080 -> 1 OCR call
    activeIsCovenant = true;
    await ocr.pollOnce();
    assert.deepEqual(captureRequests, [
      { width: 320, height: 180 },
      { width: 320, height: 180 },
      { width: 1920, height: 1080 },
    ]);
    assert.equal(recognizeCalls, 1);

    // 3. Unchanged screen on next poll: only 320x180 requested, skips 1920x1080 & OCR
    await ocr.pollOnce();
    assert.deepEqual(captureRequests.slice(3), [{ width: 320, height: 180 }]);
    assert.equal(recognizeCalls, 1);

    // 4. Manual window scan goes directly to 1920x1080
    const senderEvent = { sender: fakeMain.webContents, senderFrame: fakeMain.webContents.mainFrame };
    await handlers.get('covenant-ocr-window')(senderEvent);
    assert.deepEqual(captureRequests.slice(4), [{ width: 1920, height: 1080 }]);
    assert.equal(recognizeCalls, 2);
  } finally {
    ocr.dispose();
  }
});

test('automatic fallback selects the second display and retries an unchanged partial result exactly once', async () => {
  const full = buildStandardScreen(new Set());
  const partial = full.lines.map(words => words.filter(w => !['坚守', '灵巧'].includes(w.t)));
  const missing = full.lines[3].find(w => w.t === '坚守');
  paintBadge(full.bgra, full.width, full.height, missing.x + missing.w / 2, missing.y - 2.8 * missing.h, 1.65 * missing.h, true);
  const thumb = downsampleBgra(full.bgra, full.width, full.height, 320, 180);
  let calls = 0, useFullText = false;
  const handlers = new Map();
  const mainFrame = { url: 'prts://app/' };
  const webContents = { mainFrame, send: () => {} };
  const event = { sender: webContents, senderFrame: mainFrame };
  const overlayChanges = [];
  const ocr = installCovenantOcr({
    mainWindow: { webContents, isDestroyed: () => false, getMediaSourceId: () => 'window:1:0' },
    ipcMain: { handle: (ch, fn) => handlers.set(ch, fn), removeHandler: ch => handlers.delete(ch) },
    desktopCapturer: {
      getSources: async ({ types, thumbnailSize }) => {
        if (types.includes('window')) return [];
        const small = thumbnailSize.width === 320;
        const size = small ? thumbnailSize : { width: full.width, height: full.height };
        return ['desktop', 'game'].map(label => ({ thumbnail: {
          isEmpty: () => false, getSize: () => size,
          toBitmap: () => label === 'game' ? (small ? thumb : full.bgra) : createDarkBgra(size.width, size.height),
          toPNG: () => Buffer.from(label),
        } }));
      },
    },
    ocrRunner: {
      recognizePng: async image => {
        assert.equal(image.toString(), 'game');
        calls++;
        return { lines: useFullText ? full.lines : partial };
      },
      stop: () => {},
    },
    setHudTemporarilyHidden: flag => { overlayChanges.push(flag); return true; },
    captureSettleMs: 0, autoPollMs: 60_000,
  });
  try {
    const get = () => handlers.get('covenant-ocr-get')(event);
    await ocr.pollOnce();
    assert.equal(calls, 1);
    assert.equal(get().status, 'incomplete');
    assert.match(get().message, /已识别 24\/26.*未看清.*重扫/);
    assert.doesNotMatch(get().message, /向下滚动/);
    await ocr.pollOnce();
    assert.equal(calls, 2);
    await ocr.pollOnce();
    assert.equal(calls, 2);
    assert.deepEqual(overlayChanges, []);

    const manual = await handlers.get('covenant-ocr-window')(event);
    assert.equal(manual.status, 'incomplete');
    assert.equal(manual.message, get().message);
    assert.match(manual.message, /未看清/);
    await ocr.pollOnce();
    assert.equal(calls, 4);
    useFullText = true;
    await ocr.pollOnce();
    assert.equal(calls, 5);
    assert.equal(get().status, 'ready');
    assert.deepEqual(get().bannedCovenants, ['坚守']);
    await ocr.pollOnce();
    assert.equal(calls, 5);
  } finally {
    ocr.dispose();
  }
});

test('createWinRtOcrRunner serializes concurrent recognizePng requests and rejects all on stop()', async () => {
  const written = [];
  let killed = 0;
  let fakeProc = null;

  const runner = createWinRtOcrRunner({
    timeoutMs: 5_000,
    spawnFn: () => {
      fakeProc = new EventEmitter();
      fakeProc.stdout = new EventEmitter();
      fakeProc.stdout.setEncoding = () => {};
      fakeProc.stdin = new EventEmitter();
      fakeProc.stdin.write = (line) => {
        written.push(JSON.parse(line.trim()));
        return true;
      };
      fakeProc.kill = () => {
        killed++;
      };
      return fakeProc;
    },
  });

  // 1. Concurrent calls queue serially instead of clobbering pending
  const p1 = runner.recognizePng(Buffer.from('img1'));
  const p2 = runner.recognizePng(Buffer.from('img2'));
  const p3 = runner.recognizePng(Buffer.from('img3'));

  assert.equal(written.length, 1);
  assert.equal(Buffer.from(written[0].image, 'base64').toString('utf8'), 'img1');

  // Mismatched reqId line must be ignored
  fakeProc.stdout.emit('data', JSON.stringify({ id: 'wrong-id', lines: [] }) + '\n');
  assert.equal(written.length, 1);

  // Resolve req1 -> dispatches req2
  fakeProc.stdout.emit('data', JSON.stringify({ id: written[0].id, lines: [[{ t: '炎', x: 1, y: 1, w: 10, h: 10 }]] }) + '\n');
  const r1 = await p1;
  assert.equal(r1.lines[0][0].t, '炎');
  assert.equal(written.length, 2);
  assert.equal(Buffer.from(written[1].image, 'base64').toString('utf8'), 'img2');

  // Calling stop() rejects both active (p2) and queued (p3) promises cleanly
  runner.stop();
  assert.equal(killed, 1);
  await assert.rejects(p2, /OCR 进程已停止/);
  await assert.rejects(p3, /OCR 进程已停止/);
});

test('PS_WINRT_OCR_SCRIPT rescans the full grid with contrast and disposes its native resources', () => {
  assert.match(PS_WINRT_OCR_SCRIPT, /\$soft\s*=\s*\$null[\s\S]*try[\s\S]*finally[\s\S]*if \(\$soft\) \{ \$soft\.Dispose\(\) \}/);
  assert.match(PS_WINRT_OCR_SCRIPT, /\$decoder\s*-is\s*\[System\.IDisposable\]/);
  assert.match(PS_WINRT_OCR_SCRIPT, /ImageFormat\]::Bmp/);
  assert.doesNotMatch(PS_WINRT_OCR_SCRIPT, /ImageFormat\]::Png/);
  assert.match(PS_WINRT_OCR_SCRIPT, /\$src\.Width\s*\*\s*0\.80/);
  assert.match(PS_WINRT_OCR_SCRIPT, /\$skipLeftRescue = \$firstText.Length -lt 6 -or \$recognizedCount -ge \$targetCount/);
  const rescue = PS_WINRT_OCR_SCRIPT.split('if (-not $skipLeftRescue) {')[1];
  for (const part of [
    '$cropW = [Math]::Min($src.Width, [Math]::Max(80, [int]($src.Width * 0.80)))',
    '$cropY = [int]($src.Height * 0.16)', '$cropH = [Math]::Max(1, $src.Height - $cropY)',
    '$subScale = if ($src.Width -lt 1400) { 3.0 } else { 2.0 }',
    '[int]($cropH * $subScale + $pad)',
    '$matrix.Matrix00 = $matrix.Matrix11 = $matrix.Matrix22 = 1.65',
    '$matrix.Matrix40 = $matrix.Matrix41 = $matrix.Matrix42 = -0.06',
    '$imgAttr.SetColorMatrix($matrix)', '[System.Drawing.GraphicsUnit]::Pixel, $imgAttr)',
    'Run-OcrOnBitmap $leftBmp (1.0 / $subScale) 0 $cropY $pad', '$imgAttr.Dispose()',
  ]) assert.ok(rescue.includes(part), part);
  assert.match(PS_WINRT_OCR_SCRIPT, /if \(\$req\.warmup\)/);
});

test('manualScan preempts an in-flight background pollOnce instead of silently dropping the user click', async () => {
  const std = buildStandardScreen(new Set(['炎', '维多利亚']));
  const handlers = new Map();
  const published = [];
  const mainFrame = { url: 'prts://app/' };
  const fakeMain = {
    isDestroyed: () => false,
    getMediaSourceId: () => 'window:1:0',
    webContents: {
      mainFrame,
      send: (_ch, payload) => published.push({ ...payload }),
    },
  };
  const senderEvent = { sender: fakeMain.webContents, senderFrame: mainFrame };

  let releasePollCapture;
  const pollCaptureGate = new Promise(resolve => { releasePollCapture = resolve; });
  let captureCallIndex = 0;

  const ocr = installCovenantOcr({
    mainWindow: fakeMain,
    ipcMain: { handle: (ch, fn) => handlers.set(ch, fn), removeHandler: (ch) => handlers.delete(ch) },
    desktopCapturer: {
      getSources: async ({ thumbnailSize }) => {
        captureCallIndex++;
        if (captureCallIndex === 1) {
          // Hang background pollOnce stage-1 capture until manualScan clicks!
          await pollCaptureGate;
        }
        const isThumb = thumbnailSize.width <= 480;
        const w = isThumb ? thumbnailSize.width : std.width;
        const h = isThumb ? thumbnailSize.height : std.height;
        const bgra = isThumb ? downsampleBgra(std.bgra, std.width, std.height, w, h) : std.bgra;
        return [{
          id: 'window:2:0',
          name: '明日方舟',
          thumbnail: {
            isEmpty: () => false,
            getSize: () => ({ width: w, height: h }),
            toBitmap: () => bgra,
            toJPEG: () => Buffer.from('jpg-frame'),
            toPNG: () => Buffer.from('png-frame'),
          },
        }];
      },
    },
    clipboard: { readImage: () => ({ isEmpty: () => true }) },
    globalShortcut: null,
    ocrRunner: { recognizePng: async () => ({ lines: std.lines }), stop: () => {} },
    captureSettleMs: 0,
    autoPollMs: 60_000,
  });

  try {
    // 1. Start background pollOnce (now suspended inside stage-1 capture)
    const pollTask = ocr.pollOnce();
    // 2. User clicks manual OCR while pollOnce is in flight -> must immediately publish scanning (NOT return idle!)
    const manualTask = handlers.get('covenant-ocr-window')(senderEvent);
    assert.ok(published.some(s => s.status === 'scanning' && s.source === 'manual'), 'manual click must immediately emit scanning progress bar');

    // 3. Release background pollOnce -> it must abort cleanly and hand off to manualScan
    releasePollCapture();
    await pollTask;
    const res = await manualTask;
    assert.equal(res.status, 'ready');
    assert.equal(res.source, 'manual');
    assert.equal(res.progress, 100);
    assert.deepEqual(res.bannedCovenants, ['炎', '维多利亚']);
  } finally {
    ocr.dispose();
  }
});

test('single-screen manualScan hides mainWindow, uses fast screen capture first, and falls back to window when occluded', async () => {
  const std = buildStandardScreen(new Set(['萨尔贡', '精准']));
  const dark1080 = createDarkBgra(1920, 1080);
  const handlers = new Map();
  const timeline = [];
  const requestedTypes = [];
  let screenHasCovenant = true;

  const mainFrame = { url: 'prts://app/' };
  const fakeMain = {
    isDestroyed: () => false,
    getMediaSourceId: () => 'window:1:0',
    webContents: { mainFrame, send: () => {} },
  };
  const senderEvent = { sender: fakeMain.webContents, senderFrame: mainFrame };

  const ocr = installCovenantOcr({
    mainWindow: fakeMain,
    ipcMain: { handle: (ch, fn) => handlers.set(ch, fn), removeHandler: (ch) => handlers.delete(ch) },
    desktopCapturer: {
      getSources: async ({ types }) => {
        requestedTypes.push(types[0]);
        timeline.push(`capture:${types[0]}`);
        if (types.includes('screen')) {
          return [{
            id: 'screen:0:0',
            name: 'Screen 1',
            thumbnail: {
              isEmpty: () => false,
              getSize: () => (screenHasCovenant ? { width: std.width, height: std.height } : { width: 1920, height: 1080 }),
              toBitmap: () => (screenHasCovenant ? std.bgra : dark1080),
              toJPEG: () => Buffer.from('screen-jpg'),
              toPNG: () => Buffer.from('screen-png'),
            },
          }];
        }
        return [{
          id: 'window:2:0',
          name: '明日方舟',
          thumbnail: {
            isEmpty: () => false,
            getSize: () => ({ width: std.width, height: std.height }),
            toBitmap: () => std.bgra,
            toJPEG: () => Buffer.from('win-jpg'),
            toPNG: () => Buffer.from('win-png'),
          },
        }];
      },
    },
    clipboard: { readImage: () => ({ isEmpty: () => true }) },
    globalShortcut: null,
    ocrRunner: { recognizePng: async () => ({ lines: std.lines }), stop: () => {} },
    isSingleDisplay: () => true,
    setHudTemporarilyHidden: (h) => { timeline.push(h ? 'hud:hide' : 'hud:restore'); return true; },
    setMainWindowTemporarilyHidden: (h) => { timeline.push(h ? 'main:hide' : 'main:restore'); return true; },
    captureSettleMs: 0,
    autoPollMs: 60_000,
  });

  try {
    // Case 1: Game directly behind PRTS on single screen -> captures screen ONLY (zero window enumeration!)
    const res1 = await handlers.get('covenant-ocr-window')(senderEvent);
    assert.equal(res1.status, 'ready');
    assert.deepEqual(requestedTypes, ['screen']);
    assert.deepEqual(timeline, ['hud:hide', 'main:hide', 'capture:screen', 'main:restore', 'hud:restore']);

    // Case 2: Browser sitting between PRTS and Arknights -> screen gate misses, falls back cleanly to window capture
    requestedTypes.length = 0;
    timeline.length = 0;
    screenHasCovenant = false;
    const res2 = await handlers.get('covenant-ocr-window')(senderEvent);
    assert.equal(res2.status, 'ready');
    assert.deepEqual(requestedTypes, ['screen', 'window']);
    assert.equal(timeline[timeline.length - 1], 'capture:window');
    assert.ok(timeline.includes('main:restore') && timeline.includes('hud:restore'));
  } finally {
    ocr.dispose();
  }
});

test('encodeImageForOcr prefers JPEG(92) over PNG and runner.warmup sends warmup handshake', async () => {
  const jpgBuf = encodeImageForOcr({
    toJPEG: (q) => Buffer.from(`jpg:${q}`),
    toPNG: () => Buffer.from('png'),
  });
  assert.equal(jpgBuf.toString('utf8'), 'jpg:92');
  const pngFallback = encodeImageForOcr({ toPNG: () => Buffer.from('png') });
  assert.equal(pngFallback.toString('utf8'), 'png');

  const written = [];
  let fakeProc = null;
  const runner = createWinRtOcrRunner({
    timeoutMs: 5_000,
    spawnFn: () => {
      fakeProc = new EventEmitter();
      fakeProc.stdout = new EventEmitter();
      fakeProc.stdout.setEncoding = () => {};
      fakeProc.stdin = new EventEmitter();
      fakeProc.stdin.write = (line) => {
        written.push(JSON.parse(line.trim()));
        return true;
      };
      fakeProc.kill = () => {};
      return fakeProc;
    },
  });
  const wp = runner.warmup();
  assert.equal(written.length, 1);
  assert.equal(written[0].warmup, true);
  fakeProc.stdout.emit('data', JSON.stringify({ id: written[0].id, ready: true }) + '\n');
  const res = await wp;
  assert.equal(res.ready, true);
  runner.stop();
});

test('warmup timeout relaunches queued recognition and process stderr is included on unexpected exit', async () => {
  const scriptDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prts-ocr-test-'));
  const children = [];
  const runner = createWinRtOcrRunner({
    timeoutMs: 15,
    scriptDir,
    spawnFn: () => {
      const proc = new EventEmitter();
      proc.stdout = new EventEmitter(); proc.stdout.setEncoding = () => {};
      proc.stderr = new EventEmitter(); proc.stdin = new EventEmitter();
      proc.stdin.write = line => {
        const request = JSON.parse(line.trim());
        if (!request.warmup) queueMicrotask(() => proc.stdout.emit('data', JSON.stringify({ id: request.id, lines: [] }) + '\n'));
        return true;
      };
      proc.kill = () => {};
      children.push(proc);
      return proc;
    },
  });
  try {
    const warmup = runner.warmup();
    const recognition = runner.recognizePng(Buffer.from('image'));
    assert.deepEqual(await warmup, { ready: false });
    assert.deepEqual((await recognition).lines, []);
    assert.equal(children.length, 2);
  } finally {
    runner.stop();
    fs.rmSync(scriptDir, { recursive: true, force: true });
  }

  const proc = new EventEmitter();
  proc.stdout = new EventEmitter(); proc.stdout.setEncoding = () => {};
  proc.stderr = new EventEmitter(); proc.stdin = new EventEmitter(); proc.stdin.write = () => true; proc.kill = () => {};
  const stderrRunner = createWinRtOcrRunner({ spawnFn: () => proc });
  const pending = stderrRunner.recognizePng(Buffer.from('image'));
  proc.stderr.emit('data', 'WinRT OCR initialization failed');
  proc.emit('close');
  await assert.rejects(pending, /OCR 进程已停止（WinRT OCR initialization failed）/);
});
