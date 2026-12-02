// 青逝痕 Tenkinoko 制作
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PACT_BOSSES,
  PACT_COVENANTS,
  PACT_COVENANT_SECTIONS,
  PACT_ENEMIES,
  PACT_OPERATORS,
  PACT_STRATEGIES,
  PACT_WEAPONS,
  filterPactBosses,
  filterPactEnemies,
  filterPactOperators,
  filterPactStrategies,
  filterPactWeapons,
  getOperatorsByCovenant,
  parseCovenantSections,
  parseStrategyMeta,
  tokenizeRichEffect,
} from '../data/pactEncyclopedia';
import { TRANSFER_ITEM_RECIPES } from '../data/strongholdData';
import { resolveOperatorAvatars } from '../data/prtsAvatars';

test('pactEncyclopedia dataset contains complete official V3_1_1 operators, covenants, weapons, strategies, bosses, and enemies', () => {
  assert.equal(PACT_OPERATORS.length, 144);
  assert.equal(PACT_COVENANTS.length, 26);
  assert.equal(PACT_COVENANTS.filter((c) => c.kind === 'core').length, 10);
  assert.equal(PACT_COVENANTS.filter((c) => c.kind === 'sub').length, 16);
  assert.equal(PACT_WEAPONS.length, 70);
  assert.equal(PACT_STRATEGIES.length, 61);
  assert.equal(PACT_BOSSES.length, 17);
  assert.equal(PACT_ENEMIES.length, 456);
  for (const [name, tier, bonds] of [
    ['诗怀雅', 3, ['炎']], ['截云', 2, ['炎', '精准']], ['镜匠', 1, ['协防干员']],
  ] as const) {
    const op = PACT_OPERATORS.find(o => o.name === name);
    assert.equal(op?.tier, tier);
    assert.deepEqual(op.bonds, bonds);
  }
  assert.ok(!PACT_OPERATORS.some(o => ['矩', '乌有', '莫菲丝'].includes(o.name)));
  assert.match(PACT_COVENANTS.find(c => c.name === '炎')!.formula, /20%的随机元素损伤.*80\+1\.5×层数/);
  assert.match(PACT_COVENANTS.find(c => c.name === '谢拉格')!.formula, /每25秒.*20\+0\.1×层数/);
  assert.equal(PACT_STRATEGIES.find(s => s.name === '复奏')?.hp, 18);
  assert.match(PACT_STRATEGIES.find(s => s.name === '耶拉')!.effect, /不眠雪山/);
  assert.equal(PACT_BOSSES.find(b => b.bossId === 'boss_1')?.hpByMode.abyss, 6501000);

  // Every single one of the 144 operators has normal & elite descriptions, tier 1..6, and a local avatar
  for (const op of PACT_OPERATORS) {
    assert.ok(op.tier >= 1 && op.tier <= 6, `${op.name} tier out of range`);
    assert.ok(op.normalDesc.length > 0, `${op.name} missing normalDesc`);
    assert.ok(op.eliteDesc.length > 0, `${op.name} missing eliteDesc`);
    assert.ok(resolveOperatorAvatars(op.name)[0]?.avatarUrl, `${op.name} missing local avatar`);
  }

  // Every single one of the 61 strategies has an image and effect
  for (const s of PACT_STRATEGIES) {
    assert.ok(s.title.length > 0 && s.effect.length > 0 && s.image.length > 0, `${s.id} incomplete strategy`);
  }
});

test('filterPactOperators supports AND/OR bond matching, live ban exclusion, trigger filtering, and search', () => {
  const andOps = filterPactOperators(PACT_OPERATORS, {
    selectedBonds: ['萨尔贡', '独行'],
    matchMode: 'and',
    query: '',
    triggerKind: '全部',
    tier: 'all',
    excludeBanned: false,
    bannedCovenants: [],
    sortBy: 'tier',
  });
  assert.ok(andOps.some((o) => o.name === '艾丝黛尔'));
  assert.ok(andOps.every((o) => o.bonds.includes('萨尔贡') && o.bonds.includes('独行')));

  const orOps = filterPactOperators(PACT_OPERATORS, {
    selectedBonds: ['炎', '阿戈尔'],
    matchMode: 'or',
    query: '',
    triggerKind: '全部',
    tier: 'all',
    excludeBanned: false,
    bannedCovenants: [],
    sortBy: 'tier',
  });
  assert.ok(orOps.length > andOps.length);
  assert.ok(orOps.every((o) => o.bonds.includes('炎') || o.bonds.includes('阿戈尔')));

  // Excluding banned covenants removes operators whose bonds are all banned
  const bannedBison = filterPactOperators(PACT_OPERATORS, {
    selectedBonds: [],
    matchMode: 'and',
    query: '拜松',
    triggerKind: '全部',
    tier: 'all',
    excludeBanned: true,
    bannedCovenants: ['炎', '坚守'],
    sortBy: 'tier',
  });
  assert.equal(bannedBison.length, 0);
});

test('filterPactWeapons, filterPactStrategies, and filterPactEnemies filter accurately', () => {
  const recipeNames = new Set(TRANSFER_ITEM_RECIPES.map((r) => r.baseEquipmentName));
  const recipes = filterPactWeapons(PACT_WEAPONS, {
    query: '',
    scope: 'recipe',
    tier: 'all',
    bond: '全部',
    recipeNames,
    excludeBanned: false,
    bannedCovenants: [],
  });
  assert.equal(recipes.length, TRANSFER_ITEM_RECIPES.length);

  const generalStrats = filterPactStrategies(PACT_STRATEGIES, {
    query: '阿米娅',
    scope: 'all',
    bond: '全部',
  });
  assert.ok(generalStrats.some((s) => s.title === '众志合一'));

  const topBosses = filterPactEnemies(PACT_ENEMIES, {
    query: '',
    scope: 'boss',
    sortBy: 'hp',
  });
  assert.ok(topBosses.length >= 16);
  assert.ok(topBosses[0].hp >= topBosses[topBosses.length - 1].hp);

  // Boss hidden vs normal filter
  const normalBosses = filterPactBosses(PACT_BOSSES, { query: '', visibility: 'normal' });
  const hiddenBosses = filterPactBosses(PACT_BOSSES, { query: '', visibility: 'hidden' });
  assert.equal(normalBosses.length + hiddenBosses.length, PACT_BOSSES.length);
  assert.ok(normalBosses.every((b) => !b.isHidden));
  assert.ok(hiddenBosses.every((b) => b.isHidden));

  // Rich effect tokenizer highlights timing, bond, and elite diff numbers
  const diffTokens = tokenizeRichEffect('<进入休整期时>转化4层【乌萨斯】临时层数', '<进入休整期时>转化2层【乌萨斯】临时层数');
  assert.ok(diffTokens.some((t) => t.kind === 'timing' && t.value === '进入休整期时'));
  assert.ok(diffTokens.some((t) => t.kind === 'bond' && t.value === '【乌萨斯】'));
  assert.ok(diffTokens.some((t) => t.kind === 'number-diff' && t.value === '4层'));

  // Covenant section parser separates base effect and 6-op milestone
  const yan = PACT_COVENANTS.find((c) => c.name === '炎')!;
  const secs = parseCovenantSections(yan.formula);
  assert.equal(secs.length, 2);
  assert.equal(secs[0].kind, 'base');
  assert.equal(secs[1].kind, 'full');

  // Strategy meta parser extracts passive/active badge cleanly
  const passiveMeta = parseStrategyMeta('被动效果：初始目标生命值为40点');
  assert.equal(passiveMeta.actionKind, 'passive');
  assert.equal(passiveMeta.body, '初始目标生命值为40点');
  const activeMeta = parseStrategyMeta('拖拽使用（消耗0）：选择一名我方干员');
  assert.equal(activeMeta.actionKind, 'active');
  assert.equal(activeMeta.actionBadge, '拖拽·消耗0');

  // Covenant operator lookup matches operatorCount and is sorted by tier ascending
  for (const cov of PACT_COVENANTS) {
    const ops = getOperatorsByCovenant(cov.name);
    assert.equal(ops.length, cov.operatorCount, `${cov.name} operatorCount mismatch`);
    for (let i = 1; i < ops.length; i++) {
      assert.ok(ops[i].tier >= ops[i - 1].tier, `${cov.name} operators not sorted by tier`);
    }
    assert.ok((PACT_COVENANT_SECTIONS.get(cov.id)?.length ?? 0) > 0, `${cov.name} missing precomputed sections`);
  }
});
