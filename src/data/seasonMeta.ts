// 青逝痕 Tenkinoko 制作
import type { SeasonCatalog, SeasonEquipEntry } from './seasonCatalog';

export type { SeasonCatalog, SeasonEquipEntry };

export type CompSequenceId = 'seq1' | 'seq0';
export const CURRENT_SEASON_ID = 'act3autochess-v3_1_1';
export const CURRENT_SEQUENCE_ID: CompSequenceId = 'seq1';

export const SEQUENCE_OPTIONS: readonly {
  id: CompSequenceId;
  label: string;
  badge: string;
  seasonLabel: string;
}[] = [
  { id: 'seq1', label: '序列 I', badge: '最新', seasonLabel: '卫戍协议 V3_1_1' },
  { id: 'seq0', label: '序列 0', badge: '历史', seasonLabel: '卫戍协议 V3_1' },
];

export function resolveCompSequence(seasonId?: string | null): CompSequenceId {
  return /v3[_.]1[_.]\d+|v3[_.]2|seq[1-9]/i.test(seasonId ?? '') ? 'seq1' : 'seq0';
}

export const PACT_BOSS_COUNT = 17;

export function isShareCodeInputLite(input: string): boolean {
  return /PRTS#([A-Za-z0-9]{6,16})/i.test(input) || /PRTS1-[A-Za-z0-9_-]{8,}/.test(input);
}

export interface HomeCatalogPreviewMap {
  id: string;
  code: string;
  shortName: string;
  name: string;
  region: string;
  imageUrl: string;
}

export interface HomeCatalogPreviewEquip {
  id: string;
  trapId: string;
  name: string;
  normalDesc: string;
}

export interface HomeCatalogPreviewStrategist {
  id: string;
  name: string;
  image: string;
}

export interface HomeCatalogSummary {
  seasonId: string;
  seasonLabel: string;
  activeOperatorsCount: number;
  regularOperatorsCount: number;
  assistOperatorsCount: number;
  coreCovenantsCount: number;
  subCovenantsCount: number;
  equipsCount: number;
  strategistsCount: number;
  mapsCount: number;
  bossCount: number;
  heroBgUrl: string;
  previewMaps: readonly HomeCatalogPreviewMap[];
  previewEquips: readonly HomeCatalogPreviewEquip[];
  previewStrategists: readonly HomeCatalogPreviewStrategist[];
}

export const HOME_CATALOG_SUMMARY: HomeCatalogSummary = {
  seasonId: CURRENT_SEASON_ID,
  seasonLabel: SEQUENCE_OPTIONS[0].seasonLabel,
  activeOperatorsCount: 211,
  regularOperatorsCount: 144,
  assistOperatorsCount: 67,
  coreCovenantsCount: 10,
  subCovenantsCount: 16,
  equipsCount: 70,
  strategistsCount: 61,
  mapsCount: 10,
  bossCount: PACT_BOSS_COUNT,
  heroBgUrl: '/assets/battlefields/bf-01-boss.webp',
  previewMaps: [
    {
      id: 'bf-01',
      code: '#01',
      shortName: '战场 #01 · 阻隔工事',
      name: '战场 #01 · 标准训练场（阻隔工事）',
      region: '荒漠峡谷',
      imageUrl: '/assets/battlefields/bf-01-boss.webp',
    },
    {
      id: 'bf-02',
      code: '#02',
      shortName: '战场 #02 · 中央高台',
      name: '战场 #02 · 中央四格高台',
      region: '荒漠峡谷',
      imageUrl: '/assets/battlefields/bf-02-boss.webp',
    },
    {
      id: 'bf-03',
      code: '#03',
      shortName: '战场 #03 · 工事射击台',
      name: '战场 #03 · 阻隔工事与射击台',
      region: '荒漠峡谷',
      imageUrl: '/assets/battlefields/bf-03-boss.webp',
    },
    {
      id: 'bf-04',
      code: '#04',
      shortName: '战场 #04 · 源石地板',
      name: '战场 #04 · 活性源石地板',
      region: '荒漠峡谷',
      imageUrl: '/assets/battlefields/bf-04-boss.webp',
    },
  ],
  previewEquips: [
    { id: 'chess_item_1_01_e_a', trapId: 'trap_1041_acarm041', name: '维式重锤', normalDesc: '攻击力+15%' },
    { id: 'chess_item_1_02_e_a', trapId: 'trap_1047_acarm047', name: '坚守盾牌', normalDesc: '防御力+20%' },
    { id: 'chess_item_1_03_e_a', trapId: 'trap_1066_acarm066', name: '盟约之币', normalDesc: '装备时销毁，并获得1资金' },
    {
      id: 'chess_item_1_04_e_a',
      trapId: 'trap_1124_acarm124',
      name: '随身身份牌',
      normalDesc: '装备时销毁，并使携带者所属盟约层数+3（无需激活盟约）',
    },
  ],
  previewStrategists: [
    { id: 'band_amiya', name: '阿米娅', image: '/assets/strategies/00.png' },
    { id: 'band_sarkazb', name: '歌利亚', image: '/assets/strategies/01.png' },
    { id: 'band_emperor', name: '大帝', image: '/assets/strategies/02.png' },
    { id: 'band_qalaisa', name: '卡莱莎', image: '/assets/strategies/03.png' },
  ],
};
