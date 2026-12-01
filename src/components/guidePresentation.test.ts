// 青逝痕 Tenkinoko 制作
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { META_COMPS } from '../data/strongholdData';
import { operatorAbilities } from './referenceData';
import { loadoutSummary, recommendedSkill, summarizeBlockedReasons } from './guidePresentation';
import { TacticalOperatorCard } from './TacticalOperatorCard';

const cssHook = `
export async function load(url, context, nextLoad) {
  if (url.split('?')[0].endsWith('.css')) {
    return { format: 'module', shortCircuit: true, source: 'export default {};' };
  }
  return nextLoad(url, context);
}
`;
register(`data:text/javascript;base64,${Buffer.from(cssHook, 'utf8').toString('base64')}`, import.meta.url);
const { DesktopCompGuide } = await import('../desktop/DesktopCompGuide');
const { OperatorDetails } = await import('./OperatorDetails');

test('Skill recommendations follow the selected route and operator without guessing conditional variants', () => {
  assert.equal(recommendedSkill('fuzou-tier1-leithanien', '霍尔海雅'), 1);
  assert.equal(recommendedSkill('faith-mixer-fast-four', '霍尔海雅'), 2);
  assert.equal(recommendedSkill('fuzou-tier1-leithanien', '渡桥'), undefined);
  assert.equal(recommendedSkill('victoria-bastion-jessica', '涤火杰西卡'), undefined);
  assert.equal(recommendedSkill('faith-mixer-fast-four', '迷迭香'), undefined);
  assert.equal(recommendedSkill('yan-bison-shop-four', '仇白'), 1);
  assert.equal(recommendedSkill('yan-double-chen-low-tier', '霜叶'), 1);
  assert.equal(recommendedSkill('kjerag-gnosis-warfarin-swift', '华法琳'), undefined);
  assert.equal(recommendedSkill(undefined, '霍尔海雅'), undefined);
  for (const comp of META_COMPS) for (const [name, ability] of Object.entries(operatorAbilities)) {
    const skill = recommendedSkill(comp.id, name);
    if (skill !== undefined) assert(skill >= 1 && skill <= ability.skills.length, `${comp.id}: ${name}`);
  }
});

test('Ban summaries group support restrictions without disguising unavailable core requirements', () => {
  assert.equal(summarizeBlockedReasons(['辅助词条【聚合】受限，检查替代组件', '辅助词条【协防干员】受限，检查替代组件'], ''), '受限需替换：【聚合】【协防干员】');
  const result = summarizeBlockedReasons(['主阵营【炎】被禁', '绝对核心【风絮】被禁', '关键附加盟约【灵巧】受限，核对存活干员与转职', '辅助词条【投资人】受限，检查替代组件', '需要特殊卡池'], '');
  assert.equal(result, '阵营被禁：【炎】；核心被禁：【风絮】；关键受限：【灵巧】；受限需替换：【投资人】；需要特殊卡池');
  assert.equal(summarizeBlockedReasons(['主阵营【炎】被禁', '绝对核心【风絮】被禁', '额外构筑条件需要逐项核对，不把未满足的特殊卡池当作可以保证核心的来源'], ''), '阵营被禁：【炎】；核心被禁：【风絮】；另 1 项限制，点击查看');
  assert.equal(summarizeBlockedReasons([], '原有节奏'), '原有节奏');
});

test('Loadout summaries use the selected route and keep conditional equipment qualifiers', () => {
  const comp = (id: string) => META_COMPS.find(item => item.id === id)!;
  assert.match(loadoutSummary(comp('minor-pact-dynasty-logos')), /天马之翼.*佩尔森式.*双金狙击镜/);
  assert.match(loadoutSummary(comp('ursus-gravel-machine')), /砾.*红色注射器.*不屈弹射器/);
  assert.doesNotMatch(loadoutSummary(comp('ursus-gravel-machine')), /天马之翼/);
  assert.match(loadoutSummary(comp('sargon-pozy-pepe-swift')), /转职到手再给/);
  for (const item of META_COMPS) assert(loadoutSummary(item).length <= 60, `${item.id}: summary too long`);
});

test('TacticalOperatorCard preserves accessibility/focus attrs and renders Plan A portrait, covenants, and fallbacks', () => {
  const singleHtml = renderToStaticMarkup(createElement(TacticalOperatorCard, {
    compId: 'fuzou-tier1-leithanien',
    operator: { name: '纯烬艾雅法拉', tier: 'V', role: '核心辅助', note: '1技能，带红色注射器' },
    className: 'd-deploy-card',
    focused: true,
    onClick: () => {},
  }));
  assert.match(singleHtml, /aria-label="查看纯烬艾雅法拉详情"/);
  assert.match(singleHtml, /data-tier="V"/);
  assert.match(singleHtml, /data-has-portrait="true"/);
  assert.match(singleHtml, /class="ak-operator-card d-deploy-card is-focused"/);
  assert.match(singleHtml, /class="ak-operator-plan-a-img"/);
  assert.match(singleHtml, /src="\/assets\/avatars\//);
  assert.match(singleHtml, /class="ak-operator-tier-inline">V<\/span>/);
  assert.match(singleHtml, /class="ak-cov-pill is-core">莱塔尼亚<\/span>/);
  assert.match(singleHtml, /class="ak-cov-pill is-sub">聚合<\/span>/);
  assert.match(singleHtml, /class="ak-cov-pill is-sub">远见<\/span>/);
  assert.match(singleHtml, /<small>核心辅助<\/small>/);
  assert.match(singleHtml, /<em>.*带红色注射器<\/em>/);

  // Skill recommendation from comp route
  const hoerHtml = renderToStaticMarkup(createElement(TacticalOperatorCard, {
    compId: 'fuzou-tier1-leithanien',
    operator: { name: '霍尔海雅', tier: 'IV', role: '核心输出', note: '转职同构体' },
    onClick: () => {},
  }));
  assert.match(hoerHtml, /class="ak-cov-pill is-sub">奥术<\/span>/);
  assert.match(hoerHtml, /class="ak-cov-pill is-sub">精准<\/span>/);
  assert.match(hoerHtml, /<em>1技能 · 转职同构体<\/em>/);

  // Quoted catalog name normalization (e.g. 暴躁铁皮 -> “暴躁铁皮”)
  const quotedHtml = renderToStaticMarkup(createElement(TacticalOperatorCard, {
    compId: 'ursus-gravel-machine',
    operator: { name: '暴躁铁皮', tier: 'V', role: '主力输出', note: '2技能' },
    onClick: () => {},
  }));
  assert.match(quotedHtml, /data-has-portrait="true"/);
  assert.match(quotedHtml, /class="ak-cov-pill is-sub">协防干员<\/span>/);

  // Operator absent from season catalog omits empty covenant pill container
  const nonCatalogHtml = renderToStaticMarkup(createElement(TacticalOperatorCard, {
    compId: 'ursus-gravel-machine',
    operator: { name: '八幡海铃', tier: 'V', role: '替补输出' },
    onClick: () => {},
  }));
  assert.match(nonCatalogHtml, /data-has-portrait="true"/);
  assert.doesNotMatch(nonCatalogHtml, /ak-operator-covenants/);

  // Composite & missing-image fallback never render Plan A single portrait or empty covenant container
  for (const name of ['折桠/野鬃', '未知测试占位']) {
    const fallbackHtml = renderToStaticMarkup(createElement(TacticalOperatorCard, {
      compId: 'fuzou-tier1-leithanien',
      operator: { name, tier: 'I', role: '过渡占位' },
      onClick: () => {},
    }));
    assert.doesNotMatch(fallbackHtml, /data-has-portrait="true"/);
    assert.doesNotMatch(fallbackHtml, /ak-operator-plan-a-img/);
    assert.doesNotMatch(fallbackHtml, /ak-operator-covenants/);
  }

  // DesktopCompGuide renders upgraded TacticalOperatorCard inside .d-field-ops
  const guideHtml = renderToStaticMarkup(createElement(DesktopCompGuide, {
    comp: META_COMPS[0],
    evaluations: [],
    bans: { bannedCovenants: [], bannedOperators: [] },
    round: 1,
    onRound: () => {},
    onSelectComp: () => {},
    onBack: () => {},
    onOpenImage: () => {},
    onCovenants: () => {},
  }));
  assert.match(guideHtml, /class="d-field-ops"/);
  assert.match(guideHtml, /ak-operator-plan-a-img/);
});

test('TacticalOperatorCard marks assist operators with data-assist and badge while omitting them on normal operators', () => {
  const assistHtml = renderToStaticMarkup(createElement(TacticalOperatorCard, {
    compId: 'yan-bison-victoria-research',
    operator: { name: '赤刃明霄陈', tier: 'VI', role: '核心输出', note: '3技能' },
    onClick: () => {},
  }));
  assert.match(assistHtml, /data-assist="true"/);
  assert.match(assistHtml, /<strong>赤刃明霄陈<\/strong><span class="ak-assist-badge">外援<\/span>/);

  const normalHtml = renderToStaticMarkup(createElement(TacticalOperatorCard, {
    compId: 'yan-bison-victoria-research',
    operator: { name: '折桠', tier: 'I', role: '前期过渡' },
    onClick: () => {},
  }));
  assert.doesNotMatch(normalHtml, /data-assist=/);
  assert.doesNotMatch(normalHtml, /ak-assist-badge/);
});

test('OperatorDetails renders real abilities for assists and accurate fallback for unrecorded vs placeholder operators', () => {
  for (const [name, expectedSkills, expectedTalent] of [
    ['陈', ['鞘击', '赤霄·拔刀', '赤霄·绝影'], '持刀格斗术'],
    ['凯尔希', ['指令：结构加固', '指令：战术协同', '指令：熔毁'], 'Mon3tr'],
  ] as const) {
    const html = renderToStaticMarkup(createElement(OperatorDetails, {
      operator: { name, tier: 'VI', role: '核心' },
      equipmentTips: [],
    }));
    assert.doesNotMatch(html, /这是可替换槽位/);
    assert.match(html, /技能 · 4 级参考/);
    assert.match(html, /精锐 · 7 级参考/);
    assert.match(html, new RegExp(expectedTalent));
    for (const skillName of expectedSkills) {
      assert.match(html, new RegExp(skillName));
      const skill = operatorAbilities[name].skills.find(s => s.name === skillName)!;
      assert.ok(skill.levels.some(([lv, desc]) => lv === '4' && desc.trim()));
      assert.ok(skill.levels.some(([lv, desc]) => lv === '7' && desc.trim()));
    }
  }

  const unrecordedNamedHtml = renderToStaticMarkup(createElement(OperatorDetails, {
    operator: { name: '八幡海铃', tier: 'V', role: '替补输出' },
    equipmentTips: [],
  }));
  assert.match(unrecordedNamedHtml, /alt="八幡海铃"/);
  assert.match(unrecordedNamedHtml, /暂未收录该干员的离线技能详情，养成、盟约与技能请以游戏内为准。/);
  assert.doesNotMatch(unrecordedNamedHtml, /这是可替换槽位/);

  const placeholderHtml = renderToStaticMarkup(createElement(OperatorDetails, {
    operator: { name: '任意一阶对子', tier: 'I', role: '过渡占位' },
    equipmentTips: [],
  }));
  assert.match(placeholderHtml, /这是可替换槽位，请选定具体干员后查看能力。/);
  assert.doesNotMatch(placeholderHtml, /暂未收录该干员的离线技能详情/);
});

test('DesktopCompGuide streamlines redundant buttons, conditionally renders 站位预览, and swaps 本局适配 for 阵容评论', () => {
  const baseProps = {
    comp: META_COMPS[0],
    evaluations: [],
    bans: { bannedCovenants: [], bannedOperators: [] },
    round: 1,
    onRound: () => {},
    onSelectComp: () => {},
    onBack: () => {},
    onOpenImage: () => {},
    onTransfers: () => {},
  };

  const withoutMapsHtml = renderToStaticMarkup(createElement(DesktopCompGuide, baseProps));
  assert.doesNotMatch(withoutMapsHtml, /站位预览/);
  assert.doesNotMatch(withoutMapsHtml, /阵容总览/);
  assert.doesNotMatch(withoutMapsHtml, /看原图/);
  assert.doesNotMatch(withoutMapsHtml, /相关盟约/);
  assert.doesNotMatch(withoutMapsHtml, /本局适配/);
  assert.doesNotMatch(withoutMapsHtml, /d-fit-inline/);
  assert.match(withoutMapsHtml, /转职配方/);
  assert.match(withoutMapsHtml, /阵容评论/);
  assert.match(withoutMapsHtml, /生成标准一图流/);

  const blockedHtml = renderToStaticMarkup(createElement(DesktopCompGuide, {
    ...baseProps,
    bans: { bannedCovenants: ['炎'], bannedOperators: [] },
  }));
  if (META_COMPS[0].covenants.some(c => c.includes('炎'))) {
    assert.match(blockedHtml, /d-fit-inline/);
  } else {
    const yanComp = META_COMPS.find(c => c.covenants.some(cov => cov.includes('炎')))!;
    const yanBlockedHtml = renderToStaticMarkup(createElement(DesktopCompGuide, {
      ...baseProps,
      comp: yanComp,
      bans: { bannedCovenants: ['炎'], bannedOperators: [] },
    }));
    assert.match(yanBlockedHtml, /d-fit-inline/);
  }

  const commentsHtml = renderToStaticMarkup(createElement(DesktopCompGuide, {
    ...baseProps,
    defaultTab: '阵容评论',
  }));
  assert.match(commentsHtml, /按点赞数由高到低排序/);
  assert.match(commentsHtml, /每 30 分钟一次/);
  assert.match(commentsHtml, /自行删除/);
  assert.match(commentsHtml, /发言\/回复间隔 30 分钟，支持自行删除/);

  const withMapsHtml = renderToStaticMarkup(createElement(DesktopCompGuide, {
    ...baseProps,
    customMapPositions: {
      'bf-01': [{
        formationId: 'formation-1',
        name: '阵型 1',
        condition: '',
        placements: [{ opId: '砾', x: 2, y: 1, dir: 'right', order: 1 }],
      }],
    },
  }));
  assert.match(withMapsHtml, />.*站位预览<\/button>/);
  assert.match(withMapsHtml, /w-board-25d-scene is-realmap is-compact is-readonly/);
  assert.match(withMapsHtml, /w-realmap-img/);
  assert.match(withMapsHtml, /w-realmap-svg/);
  const withImageAndMapsHtml = renderToStaticMarkup(createElement(DesktopCompGuide, {
    ...baseProps,
    comp: { ...META_COMPS[0], imageUrl: 'data:image/png;base64,iVBORw0KGgo=' },
    customMapPositions: {
      'bf-01': [{
        formationId: 'formation-1',
        name: '阵型 1',
        condition: '',
        placements: [{ opId: '砾', x: 2, y: 1, dir: 'right', order: 1 }],
      }],
    },
  }));
  assert.match(withImageAndMapsHtml, /d-ref-tabs/);
  assert.match(withImageAndMapsHtml, /自建站位图/);
  assert.match(withImageAndMapsHtml, /一图流攻略图/);

  const withoutImageWithMapsHtml = renderToStaticMarkup(createElement(DesktopCompGuide, {
    ...baseProps,
    comp: { ...META_COMPS[0], imageUrl: '' },
    customMapPositions: {
      'bf-01': [{
        formationId: 'formation-1',
        name: '阵型 1',
        condition: '',
        placements: [{ opId: '砾', x: 2, y: 1, dir: 'right', order: 1 }],
      }],
    },
  }));
  assert.doesNotMatch(withoutImageWithMapsHtml, /d-ref-tabs/);

  const withoutAnyRefHtml = renderToStaticMarkup(createElement(DesktopCompGuide, {
    ...baseProps,
    comp: { ...META_COMPS[0], imageUrl: '' },
  }));
  assert.match(withoutAnyRefHtml, /生成标准一图流/);
});
