// 青逝痕 Tenkinoko 制作
import { useState } from 'react';
import { ChevronDown, Skull, Swords, X } from 'lucide-react';
import { BOSS_ENCOUNTERS } from '../data/bossEncounterData';
import { resolveOperatorAvatars } from '../data/prtsAvatars';
import enemyPortraitsJson from '../desktop/enemyPortraits.json';

interface OperatorPreset {
  name: string;
  shortName: string;
  damageType: 'physical' | 'arts' | 'true';
  baseAtk: number;
  skillMultiplier: number;
  hitsPerAttack: number;
  interval: number;
}

const OPERATOR_PRESETS: readonly OperatorPreset[] = [
  { name: '维什戴尔（S3 爆裂黎明）', shortName: '维什戴尔', damageType: 'physical', baseAtk: 845, skillMultiplier: 2.2, hitsPerAttack: 3, interval: 2.8 },
  { name: '逻各斯（S3 延展死线）', shortName: '逻各斯', damageType: 'arts', baseAtk: 810, skillMultiplier: 2.85, hitsPerAttack: 1, interval: 1.6 },
  { name: '锏（S3 归于宁静·爆发折算）', shortName: '锏', damageType: 'physical', baseAtk: 742, skillMultiplier: 2.6, hitsPerAttack: 2, interval: 1.25 },
  { name: '涤火杰西卡（S3 机动盾炮）', shortName: '涤火杰西卡', damageType: 'physical', baseAtk: 760, skillMultiplier: 2.1, hitsPerAttack: 1, interval: 1.5 },
  { name: '史尔特尔（S3 黄昏）', shortName: '史尔特尔', damageType: 'arts', baseAtk: 895, skillMultiplier: 4.3, hitsPerAttack: 1, interval: 1.25 },
  { name: '玛恩纳（S3 未照耀的荣光）', shortName: '玛恩纳', damageType: 'physical', baseAtk: 455, skillMultiplier: 4.6, hitsPerAttack: 1, interval: 1.2 },
  { name: '仇白（S3 问雪·附法混伤折算）', shortName: '仇白', damageType: 'arts', baseAtk: 765, skillMultiplier: 1.95, hitsPerAttack: 2, interval: 1.3 },
  { name: '耀骑士临光（S2/S3 真伤基准）', shortName: '耀骑士临光', damageType: 'true', baseAtk: 860, skillMultiplier: 2.4, hitsPerAttack: 1, interval: 1.5 },
];

const DAMAGE_TYPE_LABEL: Record<OperatorPreset['damageType'], string> = {
  physical: '物理',
  arts: '法伤',
  true: '真伤',
};

const enemySlotMap = new Map<string, number>(
  (enemyPortraitsJson.ids as string[]).map((id, idx) => [id, idx]),
);
const enemyPortraitRows = Math.ceil(enemyPortraitsJson.ids.length / enemyPortraitsJson.columns);

function DpsOpThumb({ name, size = 22 }: { name: string; size?: number }) {
  const item = resolveOperatorAvatars(name)[0];
  const src = item?.avatarUrl || item?.remoteAvatarUrl;
  if (!src) {
    return (
      <span className="m-dps-thumb-fallback" style={{ width: size, height: size }}>
        {name.slice(0, 1)}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className="m-dps-thumb"
      style={{ width: size, height: size }}
    />
  );
}

function DpsBossThumb({ id, size = 24 }: { id: string; size?: number }) {
  const slot = enemySlotMap.get(id) ?? enemySlotMap.get(id.replace(/_[23]$/, ''));
  if (slot === undefined) {
    return (
      <span className="m-dps-thumb-fallback" style={{ width: size, height: size }}>
        <Skull size={Math.max(11, Math.round(size * 0.55))} />
      </span>
    );
  }
  const col = slot % enemyPortraitsJson.columns;
  const row = Math.floor(slot / enemyPortraitsJson.columns);
  return (
    <span
      className="m-enemy-icon m-dps-boss-icon"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundSize: `${enemyPortraitsJson.columns * 100}% ${enemyPortraitRows * 100}%`,
        backgroundPosition: `${(col * 100) / (enemyPortraitsJson.columns - 1)}% ${(row * 100) / (enemyPortraitRows - 1)}%`,
      }}
    />
  );
}

export function computeEffectiveDps(params: {
  damageType: 'physical' | 'arts' | 'true';
  baseAtk: number;
  covenantAtkPct: number;
  skillMultiplier: number;
  hitsPerAttack: number;
  interval: number;
  enemyDef: number;
  enemyRes: number;
  defShredPct: number;
  resShredFlat: number;
}) {
  const interval = Math.max(0.2, params.interval);
  const hits = Math.max(1, params.hitsPerAttack);
  const rawHit = Math.max(1, params.baseAtk * (1 + params.covenantAtkPct / 100) * params.skillMultiplier);
  const effDef = Math.max(0, params.enemyDef * (1 - Math.min(100, Math.max(0, params.defShredPct)) / 100));
  const effRes = Math.min(95, Math.max(0, params.enemyRes - Math.max(0, params.resShredFlat)));

  const minFloor = rawHit * 0.05;
  let postHit = rawHit;
  let polishing = false;
  if (params.damageType === 'physical') {
    const diff = rawHit - effDef;
    if (diff <= minFloor) {
      postHit = minFloor;
      polishing = true;
    } else {
      postHit = diff;
    }
  } else if (params.damageType === 'arts') {
    postHit = Math.max(minFloor, rawHit * (1 - effRes / 100));
    polishing = effRes >= 75;
  }

  const rawDps = (rawHit * hits) / interval;
  const effectiveDps = (postHit * hits) / interval;
  const mitigationLossPct = rawDps > 0 ? Math.max(0, (1 - effectiveDps / rawDps) * 100) : 0;

  return {
    rawHit: Math.round(rawHit),
    postHit: Math.round(postHit),
    rawDps: Math.round(rawDps),
    effectiveDps: Math.round(effectiveDps),
    mitigationLossPct: Math.round(mitigationLossPct * 10) / 10,
    polishing,
    breakthroughAtkNeeded: params.damageType === 'physical' ? Math.ceil(effDef / Math.max(0.1, params.skillMultiplier)) : 0,
  };
}

export function MobileDpsEstimator() {
  const [presetIdx, setPresetIdx] = useState(0);
  const [bossIdx, setBossIdx] = useState(0);
  const [bossRound, setBossRound] = useState<14 | 15>(14);
  const [covenantAtkPct, setCovenantAtkPct] = useState(120);
  const [defShredPct, setDefShredPct] = useState(0);
  const [resShredFlat, setResShredFlat] = useState(0);
  const [numDrafts, setNumDrafts] = useState<Partial<Record<'atk' | 'def' | 'res', string>>>({});
  const [pickerModal, setPickerModal] = useState<null | 'preset' | 'boss'>(null);

  const preset = OPERATOR_PRESETS[presetIdx] ?? OPERATOR_PRESETS[0];
  const boss = BOSS_ENCOUNTERS[bossIdx] ?? BOSS_ENCOUNTERS[0];
  const effectiveRound: 14 | 15 = bossRound === 15 && boss.rounds[15] ? 15 : 14;
  const wave = boss.rounds[effectiveRound] ?? boss.rounds[14];
  const [bossHp, , bossDef, bossRes] = wave.stats;

  const result = computeEffectiveDps({
    damageType: preset.damageType,
    baseAtk: preset.baseAtk,
    covenantAtkPct,
    skillMultiplier: preset.skillMultiplier,
    hitsPerAttack: preset.hitsPerAttack,
    interval: preset.interval,
    enemyDef: bossDef,
    enemyRes: bossRes,
    defShredPct,
    resShredFlat,
  });

  const killSeconds = result.effectiveDps > 0 ? Math.round((bossHp / result.effectiveDps) * 10) / 10 : null;

  return (
    <section className="m-card m-dps-card" aria-label="移动端实效秒伤与折损推演">
      <div className="m-dps-head">
        <div>
          <h2>实效秒伤与护甲折损推演</h2>
          <p className="m-footnote" style={{ marginTop: 2 }}>
            免 Root 离线推演核心C位对首领折后秒伤与物理抛光阈值。
          </p>
        </div>
        <span className={`m-dps-dmg-badge is-${preset.damageType}`}>
          <Swords size={11} /> {DAMAGE_TYPE_LABEL[preset.damageType]}
        </span>
      </div>

      {/* 主力干员模板：触控快选胶囊 + 居中全量详情选框 */}
      <div className="m-dps-block">
        <div className="m-dps-block-head">
          <span>主力干员模板</span>
          <button
            type="button"
            className="m-dps-picker-btn"
            onClick={() => setPickerModal('preset')}
          >
            <DpsOpThumb name={preset.shortName} size={18} />
            <span className="m-dps-picker-val">{preset.name}</span>
            <ChevronDown size={13} />
          </button>
        </div>
        <div className="m-dps-strip" role="group" aria-label="快速切换主力干员模板">
          {OPERATOR_PRESETS.map((op, i) => (
            <button
              key={op.name}
              type="button"
              className="m-dps-pill"
              aria-pressed={presetIdx === i}
              onClick={() => setPresetIdx(i)}
            >
              <DpsOpThumb name={op.shortName} size={18} />
              <span>{op.shortName}</span>
              <em className={`is-${op.damageType}`}>{DAMAGE_TYPE_LABEL[op.damageType]}</em>
            </button>
          ))}
        </div>
      </div>

      {/* 目标首领：触控选择按钮弹窗 + R14/R15 双胶囊 */}
      <div className="m-dps-block">
        <div className="m-dps-block-head">
          <span>受击领袖</span>
          <button
            type="button"
            className="m-dps-picker-btn"
            onClick={() => setPickerModal('boss')}
            aria-label="选择受击首领"
          >
            <DpsBossThumb id={boss.id} size={20} />
            <span className="m-dps-picker-val">{boss.name}</span>
            <span className="m-dps-picker-sub">防 {bossDef} · 抗 {bossRes}</span>
            <ChevronDown size={13} />
          </button>
        </div>

        <div className="m-chips" style={{ padding: '4px 0 0' }} role="group" aria-label="首领回合切换">
          <button type="button" aria-pressed={effectiveRound === 14} onClick={() => setBossRound(14)}>
            R14（防 {boss.rounds[14].stats[2]} / 法抗 {boss.rounds[14].stats[3]}）
          </button>
          <button
            type="button"
            disabled={!boss.rounds[15]}
            aria-pressed={effectiveRound === 15}
            onClick={() => boss.rounds[15] && setBossRound(15)}
          >
            {boss.rounds[15]
              ? `R15 隐秘（防 ${boss.rounds[15].stats[2]} / 法抗 ${boss.rounds[15].stats[3]}）`
              : 'R15（无隐秘变体）'}
          </button>
        </div>
      </div>

      <div className="m-number-grid">
        {([
          ['atk', '盟约与藏品加攻(%)', covenantAtkPct, setCovenantAtkPct, 1500],
          ['def', '减防/脆弱折算(%)', defShredPct, setDefShredPct, 100],
          ['res', '削减法抗(点)', resShredFlat, setResShredFlat, 100],
        ] as const).map(([key, label, val, setter, max]) => (
          <label className="m-field" key={key}>
            {label}
            <input
              type="number"
              min={0}
              max={max}
              value={numDrafts[key] ?? String(val)}
              onChange={e => {
                const raw = e.target.value;
                setNumDrafts(prev => ({ ...prev, [key]: raw }));
                if (raw === '') {
                  setter(0);
                  return;
                }
                const parsed = Number(raw);
                if (Number.isFinite(parsed)) {
                  setter(Math.max(0, Math.min(max, parsed)));
                }
              }}
              onBlur={() => {
                const draft = numDrafts[key];
                if (draft !== undefined) {
                  if (draft.trim() === '' || !Number.isFinite(Number(draft))) {
                    setter(0);
                  }
                  setNumDrafts(prev => {
                    if (!(key in prev)) return prev;
                    const next = { ...prev };
                    delete next[key];
                    return next;
                  });
                }
              }}
            />
          </label>
        ))}
      </div>

      <div className="m-result">
        <span>折后激战秒伤 <strong>{result.effectiveDps.toLocaleString('zh-CN')} /s</strong></span>
        <span>护甲/法抗折损 <strong>{result.mitigationLossPct}%</strong></span>
      </div>
      <p className="m-dps-summary-line">
        单发折前 {result.rawHit.toLocaleString('zh-CN')} → 折后实伤 <strong>{result.postHit.toLocaleString('zh-CN')}</strong>
        {killSeconds !== null && ` · 单核打满首领血量约需 ${killSeconds}s`}
      </p>
      {result.polishing && (
        <p className="m-warning">
          当前处于高折损/抛光区间！{preset.damageType === 'physical' ? `建议继续叠盟约层数使面板越过 ${result.breakthroughAtkNeeded} 破甲线，或补法伤/元素/减防拐。` : '目标法抗极高，建议补削法抗（逻各斯/铃兰/初雪）或真伤/元素干员。'}
        </p>
      )}

      {/* 居中一屏选择弹窗：替代原生 <select> */}
      {pickerModal && (
        <div
          className="m-ref-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={pickerModal === 'preset' ? '选择主力干员模板' : '选择受击领袖'}
          onClick={() => setPickerModal(null)}
        >
          <div className="m-ref-modal" onClick={e => e.stopPropagation()}>
            <div className="m-ref-modal-head">
              <strong>{pickerModal === 'preset' ? '选择主力干员模板' : '选择受击领袖（终极模拟）'}</strong>
              <button
                type="button"
                className="m-ref-modal-close"
                aria-label="关闭选择弹窗"
                onClick={() => setPickerModal(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="m-ref-modal-body">
              {pickerModal === 'preset' ? (
                <div className="m-dps-modal-list">
                  {OPERATOR_PRESETS.map((op, i) => (
                    <button
                      key={op.name}
                      type="button"
                      className="m-dps-modal-item"
                      aria-pressed={presetIdx === i}
                      onClick={() => { setPresetIdx(i); setPickerModal(null); }}
                    >
                      <DpsOpThumb name={op.shortName} size={32} />
                      <div className="m-dps-modal-meta">
                        <strong>{op.name}</strong>
                        <small>
                          白值 {op.baseAtk} · 倍率 {op.skillMultiplier}×{op.hitsPerAttack}段 · 间隔 {op.interval}s
                        </small>
                      </div>
                      <span className={`m-dps-dmg-badge is-${op.damageType}`}>
                        {DAMAGE_TYPE_LABEL[op.damageType]}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="m-dps-modal-list">
                  {BOSS_ENCOUNTERS.map((b, i) => {
                    const r14 = b.rounds[14].stats;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        className="m-dps-modal-item"
                        aria-pressed={bossIdx === i}
                        onClick={() => {
                          setBossIdx(i);
                          if (bossRound === 15 && !b.rounds[15]) setBossRound(14);
                          setPickerModal(null);
                        }}
                      >
                        <DpsBossThumb id={b.id} size={32} />
                        <div className="m-dps-modal-meta">
                          <strong>{b.name}</strong>
                          <small>
                            R14 防 {r14[2]} / 抗 {r14[3]}
                            {b.rounds[15] ? ` · R15 防 ${b.rounds[15].stats[2]} / 抗 ${b.rounds[15].stats[3]}` : ''}
                          </small>
                        </div>
                        {b.rounds[15] && <span className="boss-r15-chip">含R15</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
