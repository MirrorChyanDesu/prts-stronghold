// 青逝痕 Tenkinoko 制作
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readBattleReport, type BattleReport } from './battleReportData';
import { markArchivedBattleReport } from './battleReports';
import { collectChaseGoldTargets, computeDeckPoolAlerts } from './deckPoolAlerts';
import { computeOperatorOdds } from './deckPoolMath';

const assetHook = `
const ASSET_EXTS = ['.css', '.webp', '.png', '.jpg', '.jpeg', '.svg', '.woff2'];
export async function load(url, context, nextLoad) {
  const cleanUrl = url.split('?')[0];
  if (cleanUrl.endsWith('.css')) {
    return { format: 'module', shortCircuit: true, source: 'export default {};' };
  }
  if (ASSET_EXTS.some(ext => cleanUrl.endsWith(ext))) {
    return { format: 'module', shortCircuit: true, source: 'export default ' + JSON.stringify(cleanUrl) + ';' };
  }
  return nextLoad(url, context);
}
`;
register(`data:text/javascript;base64,${Buffer.from(assetHook, 'utf8').toString('base64')}`, import.meta.url);

const { MobileSecondScreen } = await import('../mobile/MobileSecondScreen');

function makeRawDeckAlertReport(options: {
  phase?: string;
  shopLevel?: number;
  selfSeat?: number;
  names?: Record<number, string>;
  deployed?: Array<{ char_id: string; name: string; tier: number; is_golden?: boolean }>;
  bench?: Array<{ char_id: string; name: string; tier: number; is_golden?: boolean }>;
  operators?: Array<Record<string, unknown>>;
} = {}): Record<string, unknown> {
  return {
    capture: {
      match: 8801,
      round: 8,
      self: options.selfSeat ?? 1,
      phase: options.phase ?? 'prep',
      state: 1,
    },
    battle_config: {
      mode_id: 'mode_multi_abyss',
    },
    players: options.names ?? { 1: '本机博士', 2: '队友A', 3: '队友B' },
    rounds: {
      8: { phase: options.phase ?? 'prep' },
    },
    lineups: {
      [options.selfSeat ?? 1]: {
        round: 8,
        shop_level: options.shopLevel ?? 6,
        deployed: (options.deployed ?? []).map((u, idx) => ({
          inst_id: 100 + idx,
          chess_id: `chess_d_${idx}`,
          char_id: u.char_id,
          name: u.name,
          tier: u.tier,
          is_golden: Boolean(u.is_golden),
        })),
        bench: (options.bench ?? []).map((u, idx) => ({
          inst_id: 200 + idx,
          chess_id: `chess_b_${idx}`,
          char_id: u.char_id,
          name: u.name,
          tier: u.tier,
          is_golden: Boolean(u.is_golden),
        })),
        equips: [],
        shop_goods: [],
        squad: [],
      },
    },
    deck_pool: {
      mode_id: 'mode_multi_abyss',
      is_single: false,
      operators: options.operators ?? [
        { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, bonds: ['victoriaShip'], total_copies: 5, taken_total: 5, remaining: 0, taken_by: { 1: 2, 2: 2, 4: 1 }, in_shop_seats: [] },
        { char_id: 'char_1035_wisdel', name: '维什戴尔', tier: 6, bonds: ['precisionShip'], total_copies: 5, taken_total: 4, remaining: 1, taken_by: { 1: 2, 3: 2 }, in_shop_seats: [] },
        { char_id: 'char_4088_hodrer', name: '仇白', tier: 4, bonds: ['yanShip'], total_copies: 16, taken_total: 4, remaining: 12, taken_by: { 1: 1, 2: 3 }, in_shop_seats: [] },
        { char_id: 'char_4110_delphn', name: '风絮', tier: 4, bonds: ['yanShip'], total_copies: 16, taken_total: 14, remaining: 2, taken_by: { 1: 2, 2: 6, 3: 6 }, in_shop_seats: [] },
      ],
      equips: [],
    },
  };
}

function makeDeckAlertReport(options: Parameters<typeof makeRawDeckAlertReport>[0] = {}): BattleReport {
  return readBattleReport(makeRawDeckAlertReport(options));
}

test('computeDeckPoolAlerts enforces total silence when all targets have remaining >= 2', () => {
  const report = makeDeckAlertReport({
    deployed: [
      { char_id: 'char_4110_delphn', name: '风絮', tier: 4, is_golden: false },
    ],
    bench: [
      { char_id: 'char_4110_delphn', name: '风絮', tier: 4, is_golden: false },
    ],
  });

  // 风絮 has 2 remaining (2/3 chase-gold) & 仇白 has 12 remaining (targeted) -> strictly empty!
  const alerts = computeDeckPoolAlerts({
    report,
    live: true,
    targetKeys: ['char_4088_hodrer', '风絮'],
    isLiteBrand: false,
  });
  assert.deepEqual(alerts, []);
});

test('computeDeckPoolAlerts reports empty (0/M) with peer names & scarce (1/M) with exact computeOperatorOdds probabilities', () => {
  const report = makeDeckAlertReport({
    shopLevel: 6,
    deployed: [
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
    ],
    bench: [
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
    ],
  });

  const alerts = computeDeckPoolAlerts({
    report,
    live: true,
    targetKeys: ['维什戴尔'],
    isLiteBrand: false,
  });

  assert.equal(alerts.length, 2);

  // Sorted empty first, then scarce
  const emptyAlert = alerts[0];
  assert.equal(emptyAlert.name, '黑键');
  assert.equal(emptyAlert.severity, 'empty');
  assert.equal(emptyAlert.reason, 'chase-gold');
  assert.equal(emptyAlert.remaining, 0);
  assert.equal(emptyAlert.totalCopies, 5);
  assert.equal(emptyAlert.selfOwned, 2);
  assert.deepEqual(emptyAlert.peers, [
    { seat: 2, name: '队友A', count: 2 },
    { seat: 4, name: '4席', count: 1 },
  ]);
  assert.equal(emptyAlert.ribbonLabel, '✕ 黑键 库空(0/5)');
  assert.equal(emptyAlert.detailLabel, '黑键 公共池已空 (0/5) · 队友持有 队友A×2、4席×1 · 建议停 D');

  // Scarce item uses exact same computeOperatorOdds source of truth
  const scarceAlert = alerts[1];
  const wisPoolOp = report.deckPool!.operators.find(o => o.charId === 'char_1035_wisdel')!;
  const expectedOdds = computeOperatorOdds(report.deckPool!, wisPoolOp, 6);
  const expPct = (expectedOdds.perRollProb * 100).toFixed(1);
  const expFivePct = (expectedOdds.fiveRollProb * 100).toFixed(1);

  assert.equal(scarceAlert.name, '维什戴尔');
  assert.equal(scarceAlert.severity, 'scarce');
  assert.equal(scarceAlert.reason, 'target');
  assert.equal(scarceAlert.perRollProb, expectedOdds.perRollProb);
  assert.equal(scarceAlert.fiveRollProb, expectedOdds.fiveRollProb);
  assert.equal(scarceAlert.ribbonLabel, `⚠ 维什戴尔 告急(余1/5 · ${expPct}%)`);
  assert.equal(
    scarceAlert.detailLabel,
    `维什戴尔 牌池告急 (余1/5 · 单刷 ${expPct}% / 5刷 ${expFivePct}%) · 队友持有 队友B×2 · 注意防抢完`,
  );
});

test('computeDeckPoolAlerts triggers on special_prep and exits cleanly on combat, replay, archived, locked tier, golden target, or target removal', () => {
  const prepReport = makeDeckAlertReport({
    phase: 'special_prep',
    shopLevel: 6,
    deployed: [
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
    ],
  });
  assert.equal(
    computeDeckPoolAlerts({ report: prepReport, live: true, targetKeys: ['维什戴尔'] }).length,
    2,
  );

  // Non-prep phases exit immediately
  for (const phase of ['combat', 'self', 'assist', 'boss', 'settle', 'end']) {
    const nonPrep = makeDeckAlertReport({
      phase,
      deployed: [
        { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
        { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
      ],
    });
    assert.deepEqual(
      computeDeckPoolAlerts({ report: nonPrep, live: true, targetKeys: ['维什戴尔'] }),
      [],
      `phase=${phase} must stay silent`,
    );
  }

  // Non-live / archived replay exits immediately
  assert.deepEqual(computeDeckPoolAlerts({ report: prepReport, live: false, targetKeys: ['维什戴尔'] }), []);
  const archivedReport = makeDeckAlertReport({ phase: 'prep' });
  markArchivedBattleReport(archivedReport);
  assert.deepEqual(computeDeckPoolAlerts({ report: archivedReport, live: true, targetKeys: ['维什戴尔'] }), []);

  // Locked tier (shopLevel 4 < tier 6) stays silent
  const lowLevelReport = makeDeckAlertReport({ phase: 'prep', shopLevel: 4 });
  assert.deepEqual(computeDeckPoolAlerts({ report: lowLevelReport, live: true, targetKeys: ['char_4046_ebnhlz', '维什戴尔'] }), []);

  // Merging target into golden excludes targetKeys alert while 2/3 non-golden still triggers chase-gold
  const goldenTargetReport = makeDeckAlertReport({
    phase: 'prep',
    shopLevel: 6,
    deployed: [
      { char_id: 'char_1035_wisdel', name: '维什戴尔', tier: 6, is_golden: true },
    ],
  });
  const chase = collectChaseGoldTargets(goldenTargetReport);
  assert.equal(chase.ownedGolden.has('char_1035_wisdel'), true);
  assert.equal(chase.ownedGolden.has('维什戴尔'), true);
  assert.deepEqual(computeDeckPoolAlerts({ report: goldenTargetReport, live: true, targetKeys: ['维什戴尔'] }), []);
  // Removing targetKeys from empty board also clears alerts
  assert.deepEqual(computeDeckPoolAlerts({ report: makeDeckAlertReport({ phase: 'prep' }), live: true, targetKeys: [] }), []);

  // Holding 1 golden + 2 MORE non-golden copies still qualifies for chase-gold
  const secondGoldReport = makeDeckAlertReport({
    phase: 'prep',
    shopLevel: 6,
    deployed: [
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: true },
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
    ],
    bench: [
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
    ],
  });
  assert.equal(computeDeckPoolAlerts({ report: secondGoldReport, live: true }).length, 1);
});

test('computeDeckPoolAlerts enforces Lite isolation (ignores targetKeys, scans only 2/3 chase-gold) and deterministic sorting', () => {
  const report = makeDeckAlertReport({
    phase: 'prep',
    shopLevel: 6,
    deployed: [
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
    ],
    operators: [
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, bonds: ['victoriaShip'], total_copies: 5, taken_total: 4, remaining: 1, taken_by: { 1: 2, 2: 2 }, in_shop_seats: [] },
      { char_id: 'char_1035_wisdel', name: '维什戴尔', tier: 6, bonds: ['precisionShip'], total_copies: 5, taken_total: 5, remaining: 0, taken_by: { 2: 3, 3: 2 }, in_shop_seats: [] },
      { char_id: 'char_4009_irene', name: '艾丽妮', tier: 5, bonds: ['iberiaShip'], total_copies: 8, taken_total: 8, remaining: 0, taken_by: { 3: 8 }, in_shop_seats: [] },
    ],
  });

  // Lite ignores targetKeys ['维什戴尔', '艾丽妮'], only catches 2/3 chase-gold 黑键
  const liteAlerts = computeDeckPoolAlerts({
    report,
    live: true,
    targetKeys: ['维什戴尔', '艾丽妮'],
    isLiteBrand: true,
  });
  assert.equal(liteAlerts.length, 1);
  assert.equal(liteAlerts[0].name, '黑键');
  assert.equal(liteAlerts[0].reason, 'chase-gold');

  // Full catches all 3, sorted: empty Tier 6 (维什戴尔) -> empty Tier 5 (艾丽妮) -> scarce Tier 6 (黑键)
  const fullAlerts = computeDeckPoolAlerts({
    report,
    live: true,
    targetKeys: ['维什戴尔', '艾丽妮'],
    isLiteBrand: false,
  });
  assert.deepEqual(fullAlerts.map(a => a.name), ['维什戴尔', '艾丽妮', '黑键']);
});

test('MobileSecondScreen consumes extra.poolTargets in Full prep, isolates Lite, stays silent when healthy, and exits on combat/ended', () => {
  const prepRawReport = makeRawDeckAlertReport({
    phase: 'prep',
    shopLevel: 6,
    deployed: [
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
      { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
    ],
  });
  const baseLan = {
    active: true,
    status: 'connected' as const,
    host: '192.168.1.2',
    port: 39527,
    error: '',
    lastSyncAt: Date.now(),
    peerProduct: 'PRTS Stronghold',
    payload: {
      seq: 1,
      at: Date.now(),
      reportEnded: false,
      guide: {
        currentRound: 8,
        extra: { poolTargets: ['维什戴尔'] },
      },
      report: prepRawReport,
    },
  };

  // Full mode renders both 2/3 黑键 empty and extra.poolTargets 维什戴尔 scarce
  const fullHtml = renderToStaticMarkup(createElement(MobileSecondScreen, {
    lan: baseLan,
    onDisconnect: () => {},
    productMode: 'full',
  }));
  assert.match(fullHtml, /data-testid="ms-pool-alert-strip"/);
  assert.match(fullHtml, /黑键 公共池已空 \(0\/5\) · 队友持有 队友A×2、4席×1 · 建议停 D/);
  assert.match(fullHtml, /维什戴尔 牌池告急 \(余1\/5/);

  // Lite mode ignores extra.poolTargets 维什戴尔 and only alerts on 2/3 黑键
  const liteHtml = renderToStaticMarkup(createElement(MobileSecondScreen, {
    lan: baseLan,
    onDisconnect: () => {},
    productMode: 'telemetry',
  }));
  assert.match(liteHtml, /data-testid="ms-pool-alert-strip"/);
  assert.match(liteHtml, /黑键 公共池已空/);
  assert.doesNotMatch(liteHtml, /维什戴尔 牌池告急/);

  // Healthy target (remaining >= 2) stays completely silent
  const healthyHtml = renderToStaticMarkup(createElement(MobileSecondScreen, {
    lan: {
      ...baseLan,
      payload: {
        ...baseLan.payload,
        guide: { currentRound: 8, extra: { poolTargets: ['仇白'] } },
        report: makeRawDeckAlertReport({ phase: 'prep', shopLevel: 6 }),
      },
    },
    onDisconnect: () => {},
    productMode: 'full',
  }));
  assert.doesNotMatch(healthyHtml, /ms-pool-alert-strip/);

  // Ended or combat phase clears alert strip immediately
  const endedHtml = renderToStaticMarkup(createElement(MobileSecondScreen, {
    lan: { ...baseLan, payload: { ...baseLan.payload, reportEnded: true } },
    onDisconnect: () => {},
    productMode: 'full',
  }));
  assert.doesNotMatch(endedHtml, /ms-pool-alert-strip/);

  const combatHtml = renderToStaticMarkup(createElement(MobileSecondScreen, {
    lan: {
      ...baseLan,
      payload: {
        ...baseLan.payload,
        report: makeRawDeckAlertReport({
          phase: 'combat',
          shopLevel: 6,
          deployed: [
            { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
            { char_id: 'char_4046_ebnhlz', name: '黑键', tier: 6, is_golden: false },
          ],
        }),
      },
    },
    onDisconnect: () => {},
    productMode: 'full',
  }));
  assert.doesNotMatch(combatHtml, /ms-pool-alert-strip/);
});
