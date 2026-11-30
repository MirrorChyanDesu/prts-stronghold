// 青逝痕 Tenkinoko 制作
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PACT_BOSSES,
  PACT_COVENANTS,
  PACT_ENEMIES,
  PACT_OPERATORS,
  PACT_STRATEGIES,
  PACT_WEAPONS,
  filterPactEnemies,
  filterPactOperators,
  filterPactStrategies,
  filterPactWeapons,
} from '../data/pactEncyclopedia';
import { TRANSFER_ITEM_RECIPES } from '../data/strongholdData';
import { resolveOperatorAvatars } from '../data/prtsAvatars';

test('pactEncyclopedia dataset contains complete official V3_1 operators, covenants, weapons, strategies, bosses, and enemies', () => {
  assert.equal(PACT_OPERATORS.length, 143);
  assert.equal(PACT_COVENANTS.length, 26);
  assert.equal(PACT_COVENANTS.filter((c) => c.kind === 'core').length, 10);
  assert.equal(PACT_COVENANTS.filter((c) => c.kind === 'sub').length, 16);
  assert.equal(PACT_WEAPONS.length, 70);
  assert.equal(PACT_STRATEGIES.length, 61);
  assert.ok(PACT_BOSSES.length >= 16);
  assert.ok(PACT_ENEMIES.length >= 450);

  // Every single one of the 143 operators has normal & elite descriptions, tier 1..6, and a local avatar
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
  const noYan = filterPactOperators(PACT_OPERATORS, {
    selectedBonds: [],
    matchMode: 'and',
    query: '拜松',
    triggerKind: '全部',
    tier: 'all',
    excludeBanned: true,
    bannedCovenants: ['炎'],
    sortBy: 'tier',
  });
  assert.equal(noYan.length, 0);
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
});
