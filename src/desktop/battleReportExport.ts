// 青逝痕 Tenkinoko 制作
import { groupEnemyOutcomes, hasBossDamage, REPORT_SEATS, reportLeader, roundMetrics,
  type BattleReport, type BattleRound, type EnemyOutcome } from './battleReportData';
import { isSkippedAssistInferred, laneKinds, roundOutcome, sumMetrics, type LaneMetric } from './battleRoundOutcome';
import { formatTelemetryRate, formatTelemetryTotal, isSoloMode, isSoloStageMode } from './combatTelemetry';
import { mergeProtocolBossOperatorRows } from './hudTelemetryViewModel';
import { REPORT_BRAND, type ReportBrand } from '../brand/productBrand';
import type { ReportRecord } from './battleReports';

const digits = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 20 });
const ratio = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
const outcomeLabels = { clean: '全队无漏', assisting: '协防中', covered: '已兜住', partial: '部分兜住', breached: '全队均漏' };
const hasCounts = (table: Record<number, number>) => Object.keys(table).length > 0;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const exact = (value: number | undefined): LaneMetric => value === undefined ? undefined : { value };

export function isCombatRound(row: BattleRound) {
  return ['self', 'assist', 'boss', 'settle', 'end'].includes(row.phase) || row.selfLeaks !== null
    || row.allPlayersLeaked || row.bossEnded || hasBossDamage(row) || row.waveConfirmed.length > 0
    || row.assistPairs.length > 0 || row.unattributedAssists > 0 || row.uncoveredStatus === 'reported'
    || ['reported', 'skipped'].includes(row.assistsStatus)
    || [row.leaks, row.leakMinimums, row.assists, row.uncoveredLeaks, row.hpCosts].some(hasCounts)
    || row.rows.some(wave => (wave.leaked ?? 0) > 0 || wave.enemies.some(e => (e.leaked ?? 0) > 0)
      || (!row.bossGroups && wave.seat !== null && (wave.leaked === 0 || wave.enemies.some(e => e.leaked === 0))));
}

export function exportCount(metric: LaneMetric) {
  if (!metric) return '—';
  const n = digits.format(metric.value);
  return metric.quality === 'minimum' ? `≥${n}` : metric.quality === 'estimated' ? `≈${n}` : n;
}

function enemyList(kinds: EnemyOutcome[], total: number | undefined) {
  const grouped = groupEnemyOutcomes(kinds);
  const count = sum(grouped.map(enemy => enemy.count));
  if (total === undefined) return grouped;
  const known = count <= total ? count : 0;
  const result = count <= total ? grouped : [];
  if (total > known) result.push({ id: '', name: '未记录怪种', count: total - known, unitPower: null });
  return result;
}

function waveEscapes(waves: BattleRound['rows']) {
  const kinds = groupEnemyOutcomes(waves.flatMap(wave => wave.enemies.flatMap(e => e.id && e.leaked
    ? [{ id: e.id, name: e.name, count: e.leaked, unitPower: e.power }] : [])));
  const count = sum(waves.map(wave => wave.leaked ?? sum(wave.enemies.map(e => e.leaked ?? 0))));
  return { kinds, count };
}

function describeRound(row: BattleRound, report: BattleReport, live: boolean) {
  // 文档是全队口径，不随页面上临时切换的观察席位变化。
  const outcome = roundOutcome(row, report, null, live);
  const unassigned = waveEscapes(row.rows.filter(w => row.bossGroups || w.seat === null));
  const lanes = REPORT_SEATS.map(seat => {
    const [leaks, helps] = roundMetrics(row, seat, report.self);
    const wave = waveEscapes(row.bossGroups ? [] : row.rows.filter(w => w.seat === seat));
    const confirmed = !row.bossGroups && row.waveConfirmed.includes(seat);
    const minimum = Math.max(wave.count, row.leakMinimums[seat] ?? 0);
    const observedLeaks: LaneMetric = confirmed && wave.count >= minimum ? exact(wave.count)
      : minimum > 0 ? { value: minimum, quality: 'minimum' } : undefined;
    const metric = leaks ?? observedLeaks;
    const own = seat === report.self && row.selfLeakEnemies?.length ? groupEnemyOutcomes(row.selfLeakEnemies) : null;
    const conflict = seat === report.self && row.selfLeaks !== null && row.leaks[seat] !== undefined && row.selfLeaks !== row.leaks[seat];
    // 两份明细可能指向同一批逃脱；只用同席、同总数且包含本路证据的完整波次替代，不相加。
    const completeWave = own && confirmed && !conflict && !metric?.quality && wave.count === metric?.value
      && sum(wave.kinds.map(e => e.count)) === wave.count
      && own.every(e => wave.kinds.some(w => w.id === e.id && w.count >= e.count));
    const assisted = groupEnemyOutcomes(row.assistEnemies.filter(e => e.owner === seat));
    const baseKinds = own && !completeWave ? own : conflict ? [] : wave.kinds;
    const kinds = baseKinds.length ? baseKinds : (!conflict && assisted.length ? assisted : []);
    const pairs = sum(row.assistPairs.filter(p => p.killer === seat && p.owner !== seat).map(p => p.count));
    const elimRound = report.eliminated[seat];
    const eliminatedBeforeRound = elimRound !== undefined && elimRound < row.number;
    return { seat, leaks: metric, kinds: enemyList(kinds, metric?.quality === 'estimated' ? undefined : metric?.value), waveCount: wave.count,
      helps: helps ?? (pairs ? { value: pairs, quality: 'minimum' as const }
        : !eliminatedBeforeRound && ((outcome.tone === 'clean' && !unassigned.count) || row.assistsStatus === 'skipped') ? exact(0) : undefined) };
  });
  const solo = isSoloMode(report.mode);
  const aliveSeats = solo
    ? 1
    : REPORT_SEATS.filter(seat => {
        const elimRound = report.eliminated[seat];
        return elimRound === undefined || elimRound >= row.number;
      }).length;
  const activeLeakLanes = lanes.filter(lane => {
    const elimRound = report.eliminated[lane.seat];
    return elimRound === undefined || elimRound >= row.number || Boolean(lane.leaks);
  });
  const activeHelpLanes = lanes.filter(lane => {
    const elimRound = report.eliminated[lane.seat];
    return elimRound === undefined || elimRound >= row.number || Boolean(lane.helps);
  });
  let gross = sumMetrics(activeLeakLanes.map(lane => lane.leaks));
  if (unassigned.count) {
    const waveMinimum = unassigned.count + sum(lanes.map(lane => lane.waveCount));
    if (!gross || waveMinimum > gross.value) gross = { value: waveMinimum, quality: 'minimum' };
  }
  if (report.self === null && row.selfLeaks !== null && (!gross || row.selfLeaks > gross.value))
    gross = { value: row.selfLeaks, quality: 'minimum' };
  const skippedInferred = isSkippedAssistInferred(row, report);
  if (outcome.tone === 'breached' && !skippedInferred && (!gross || gross.quality)) {
    const minimum = sum(activeLeakLanes.map(lane => {
      const elimRound = report.eliminated[lane.seat];
      const aliveInRound = elimRound === undefined || elimRound >= row.number;
      const observed = Math.max(
        row.leakMinimums[lane.seat] ?? 0,
        lane.leaks && lane.leaks.quality !== 'estimated' ? lane.leaks.value : 0,
      );
      return aliveInRound ? Math.max(1, observed) : observed;
    }));
    gross = { value: Math.max(minimum, gross?.quality === 'minimum' ? gross.value : 0), quality: 'minimum' };
  }
  const disputedClean = outcome.tone === 'clean' && (gross?.value ?? 0) > 0;
  const tone = disputedClean ? 'unknown' : outcome.tone;
  const remaining = sum(Object.values(row.uncoveredLeaks));
  const hasUncoveredBreakdown = Object.keys(row.uncoveredLeaks).length > 0;
  const skippedAllLeakedNoBreakdown = (row.allPlayersLeaked || (row.assistsStatus === 'skipped' && tone === 'breached'))
    && !hasUncoveredBreakdown;
  const net: LaneMetric = skippedAllLeakedNoBreakdown
    ? (gross?.quality === 'partial' ? { ...gross, quality: 'minimum' } : gross)
    : row.uncoveredStatus === 'reported' ? exact(remaining) : tone === 'clean' ? exact(0)
    : skippedInferred ? { value: row.selfLeaks!, quality: 'minimum' }
    : row.assistsStatus === 'skipped' || tone === 'breached' ? gross?.quality === 'partial' ? { ...gross, quality: 'minimum' } : gross
    : remaining > 0 ? { value: remaining, quality: 'minimum' } : undefined;
  const links = row.assistPairs.map(pair => {
    const kinds = enemyList(row.assistEnemies.filter(e => e.killer === pair.killer && e.owner === pair.owner), pair.count);
    return `${pair.killer}号 → ${pair.owner}号 ${pair.killer === pair.owner ? '自补' : '兜底'} ${pair.count} 只（${kinds.map(e => `${e.name}×${e.count}`).join('、')}）`;
  });
  let unknownOwner = row.unattributedAssists;
  for (const { seat, helps } of lanes) {
    const known = sum(row.assistPairs.filter(p => p.killer === seat && p.owner !== seat).map(p => p.count));
    const difference = (helps?.value ?? 0) - known;
    if (difference > 0) {
      links.push(`${seat}号 → 未确认席位 兜底 ${difference} 只（未记录怪种×${difference}）`);
      unknownOwner -= difference;
    }
  }
  if (unknownOwner > 0) links.push(`未确认漏怪席位的协防击杀：${unknownOwner} 只`);
  const enemies = [{ label: '漏怪', kinds: groupEnemyOutcomes(lanes.flatMap(lane => lane.kinds)) },
    { label: '协防', kinds: groupEnemyOutcomes(row.assistPairs.flatMap(pair =>
      enemyList(row.assistEnemies.filter(e => e.killer === pair.killer && e.owner === pair.owner), pair.count))) }];
  if (unassigned.count) enemies.push({ label: '波次漏怪（席位未确认）', kinds: enemyList(unassigned.kinds, unassigned.count) });
  if (report.self === null && row.selfLeaks)
    enemies.push({ label: '本机漏怪（席位未确认）', kinds: enemyList(laneKinds(row, report, null), row.selfLeaks) });
  return { number: row.number, tone, aliveSeats,
    label: disputedClean ? '队伍战况待确认' : skippedInferred ? '未进协防 · 本路净漏'
      : outcome.tone === 'unknown' ? outcome.label : outcomeLabels[outcome.tone],
    lanes, gross, net, helps: sumMetrics(activeHelpLanes.map(lane => lane.helps)), links, enemies: enemies.filter(group => group.kinds.length) };
}

function describeBoss(row: BattleRound, report: BattleReport) {
  const number = row.number;
  const leader = reportLeader(report, number);
  const roundTele = report.telemetry?.rounds[number]
    ?? (report.telemetry
        && ((report.telemetry.retainedRound ?? report.current) === number)
        && (report.telemetry.scope === 'coop_boss' || Boolean(report.telemetry.enemyPool?.boss))
      ? report.telemetry
      : undefined);
  const hasProtocolBossHits = row.bossOfficial.length > 0 || row.bossUplinkRows.length > 0;
  const teleFallbackRows: BattleRound['bossUplinkRows'] = !hasProtocolBossHits && roundTele
    ? roundTele.operators
        .filter(op => op.totalDamage > 0)
        .map((op, idx) => ({
          seat: op.seat ?? report.self ?? 1,
          identifier: idx + 1,
          charId: op.charId || undefined,
          operatorName: op.name,
          source: null,
          damage: op.totalDamage,
        }))
    : [];
  const opList = mergeProtocolBossOperatorRows({
    officialHits: row.bossOfficial,
    uplinkHits: row.bossUplinkRows.length > 0 ? row.bossUplinkRows : teleFallbackRows,
    bossHp: row.bossHp ?? roundTele?.enemyPool?.boss?.maxHp ?? null,
    normalizeName: raw => raw,
    resolveOwner: () => undefined,
    selfSeat: report.self,
  });
  const mergedOpSumBySeat: Record<number, number> = {};
  for (const op of opList) {
    if (op.damage > 0) mergedOpSumBySeat[op.seat] = (mergedOpSumBySeat[op.seat] ?? 0) + op.damage;
  }
  const teleRoundBossHp = report.telemetry?.rounds[number]?.enemyPool?.boss?.maxHp;
  const teleRootBossHp = report.telemetry?.enemyPool?.boss?.maxHp;
  let estBossHp = (row.bossHp && row.bossHp > 0 ? row.bossHp : null)
    ?? (teleRoundBossHp && teleRoundBossHp > 0 ? teleRoundBossHp : null)
    ?? (teleRootBossHp && teleRootBossHp > 0 ? teleRootBossHp : null);
  if (!estBossHp) {
    for (const seat of REPORT_SEATS) {
      const d = row.bossDamage[seat];
      const p = row.bossPercent[seat];
      if (d !== undefined && d > 0 && p !== undefined && p > 0) {
        estBossHp = Math.round((d * 100) / p);
        break;
      }
    }
  }
  if (!estBossHp) {
    for (const seat of REPORT_SEATS) {
      const d = row.bossUplink[seat];
      const p = row.bossPercent[seat];
      if (d !== undefined && d > 0 && p !== undefined && p > 0) {
        estBossHp = Math.round((d * 100) / p);
        break;
      }
    }
  }
  const seats = REPORT_SEATS.map(seat => {
    const elimRound = report.eliminated[seat];
    const eliminatedBeforeBoss = elimRound !== undefined && number > elimRound;
    const eliminatedRound = eliminatedBeforeBoss ? elimRound : undefined;
    const server = row.bossDamage[seat];
    // 榜单、上报和服务器数据可能是同一笔伤害，不跨来源相加。
    const official = row.bossOfficial.filter(hit => hit.seat === seat && hit.damage > 0);
    const uplinkHits = row.bossUplinkRows.filter(hit => hit.seat === seat && hit.damage > 0);
    const uplinkRowsSum = uplinkHits.length ? sum(uplinkHits.map(hit => hit.damage)) : 0;
    const hasPositiveUplink = uplinkHits.some(hit => hit.identifier >= 0 && hit.charId !== '__env__');
    const envUplinkSum = uplinkHits
      .filter(hit => hit.identifier < 0 || hit.charId === '__env__')
      .reduce((acc, hit) => acc + hit.damage, 0);
    const hasLocal = row.bossUplink[seat] !== undefined || uplinkRowsSum > 0;
    const local = hasLocal ? Math.max(row.bossUplink[seat] ?? 0, uplinkRowsSum) : undefined;
    const officialSum = official.length ? sum(official.map(hit => hit.damage)) : undefined;
    const seatMergedOpSum = (mergedOpSumBySeat[seat] ?? 0) + (hasPositiveUplink ? envUplinkSum : 0);
    const teleSelfFallback = !hasProtocolBossHits
      && row.bossDamage[seat] === undefined
      && row.bossUplink[seat] === undefined
      && roundTele
      && roundTele.teamTotalDamage > 0
      && seat === (report.self ?? 1)
      ? roundTele.teamTotalDamage
      : 0;
    const observedBest = Math.max(officialSum ?? 0, local ?? 0, seatMergedOpSum, teleSelfFallback);
    const pct = row.bossPercent[seat];
    const milestoneFloor = pct !== undefined && pct > 0 && estBossHp && estBossHp > 0
      ? Math.round((estBossHp * pct) / 100)
      : 0;
    const fallbackBest = Math.max(observedBest, milestoneFloor);
    if (eliminatedBeforeBoss && !(server !== undefined && server > 0) && fallbackBest <= 0) {
      return {
        seat,
        damage: undefined,
        lowerBound: false,
        source: '未参战',
        eliminatedRound,
      };
    }
    if (server !== undefined && (server > 0 || fallbackBest <= 0)) {
      return {
        seat,
        damage: exact(server),
        lowerBound: false,
        source: row.bossStatus === 'settlement' ? '服务器结算' : '服务器记录',
        eliminatedRound,
      };
    }
    if (milestoneFloor > observedBest && milestoneFloor > 0) {
      return {
        seat,
        damage: { value: milestoneFloor, quality: 'partial' as const },
        lowerBound: true,
        source: '血量占比下限',
        eliminatedRound,
      };
    }
    if (observedBest > 0 || local !== undefined) {
      const fromOfficial = officialSum !== undefined && (local === undefined || officialSum > local);
      return {
        seat,
        damage: { value: observedBest, quality: 'partial' as const },
        lowerBound: fromOfficial || (local === undefined && observedBest > 0),
        source: fromOfficial ? '榜单明细' : '本端上报',
        eliminatedRound,
      };
    }
    return {
      seat,
      damage: undefined,
      lowerBound: false,
      source: pct !== undefined ? '仅血量比例' : '未记录',
      eliminatedRound,
    };
  });
  const activeSeatDamages = seats
    .filter(s => !(s.eliminatedRound !== undefined && !s.damage))
    .map(s => s.damage);
  const total = sumMetrics(activeSeatDamages);
  const knownTotalDamage = total?.value ?? 0;
  const officialSum = opList.reduce((acc, op) => acc + op.damage, 0);
  const opShareDenom = knownTotalDamage > 0 ? Math.max(knownTotalDamage, officialSum) : officialSum;
  const operators = opList.slice(0, 8).map(op => {
    const share = opShareDenom > 0 ? (op.damage / opShareDenom) * 100 : 0;
    return {
      name: op.name,
      seat: op.seat,
      damage: op.damage,
      damageText: formatTelemetryTotal(op.damage),
      share,
      shareText: `${ratio.format(share)}%`,
    };
  });
  const hasKnownTotal = Boolean(total && total.value > 0);
  return { number, name: leader?.name ?? '未识别首领', inferred: row.bossRoundInferred, total,
    bossHp: estBossHp ?? null,
    defeated: report.defeatedBossRounds.includes(number),
    totalOperators: opList.length,
    operators,
    seats: seats.map(s => {
      // 采集字段 bossPercent 的分母是 Boss 血量，不是四人总伤。
      // 只要全队已知总伤 > 0，就正常渲染各席位占比条与百分比，不再因单席缺失而退化为全灭横线。
      const eliminatedNonParticipant = s.eliminatedRound !== undefined && !s.damage;
      const share = s.damage
        ? (hasKnownTotal ? (s.damage.value / total!.value) * 100 : (total && !total.quality ? 0 : null))
        : null;
      const percent = eliminatedNonParticipant ? undefined : row.bossPercent[s.seat];
      return { ...s, share, shareText: share === null ? '—' : `${ratio.format(share)}%`,
        hpShare: percent === undefined ? null : `${digits.format(percent)}%` };
    }) };
}

const pad = (n: number) => String(n).padStart(2, '0');
const parts = (d: Date) => [String(d.getFullYear()), pad(d.getMonth() + 1), pad(d.getDate()), pad(d.getHours()), pad(d.getMinutes())];
const localTime = (d: Date) => { const [y, m, day, h, min] = parts(d); return `${y}-${m}-${day} ${h}:${min}`; };

export function summarizeBattleReport(
  entry: Pick<ReportRecord, 'label' | 'seenAt'>,
  report: BattleReport,
  live: boolean,
  at: Date,
  brand: ReportBrand = REPORT_BRAND,
) {
  const combat = report.rounds.filter(isCombatRound).sort((a, b) => a.number - b.number);
  const rounds = combat.map(row => describeRound(row, report, live));
  const bosses = combat.filter(row => row.phase === 'boss' || row.bossEnded || hasBossDamage(row) || report.bossRounds.includes(row.number))
    .map(row => describeBoss(row, report));
  const players = REPORT_SEATS.map((seat, i) => {
    const elimRound = report.eliminated[seat];
    const activeLanes = rounds
      .filter(row => elimRound === undefined || row.number <= elimRound)
      .map(row => row.lanes[i]);
    const confirmed = activeLanes.filter(lane => lane.leaks && !lane.leaks.quality);
    const clean = confirmed.filter(lane => lane.leaks!.value === 0).length;
    const lineup = report.lineups[seat];
    const allDeployed = [...(lineup?.deployed ?? [])]
      .sort((a, b) => Number(b.isGolden) - Number(a.isGolden) || b.tier - a.tier);
    const deployedTotal = Math.max(allDeployed.length, lineup?.deployedCount ?? 0);
    const deployed = allDeployed
      .slice(0, 8)
      .map(u => ({ name: u.name, isGolden: u.isGolden }));
    const activeBossSeats = bosses.filter(
      boss => boss.seats[i].eliminatedRound === undefined || boss.seats[i].damage !== undefined,
    );
    return { seat, name: report.names[seat] || '未记录昵称', self: seat === report.self,
      eliminatedRound: elimRound,
      hp: report.hp[seat] ?? null,
      shopLevel: lineup?.shopLevel ?? null,
      strategist: lineup?.strategist || '',
      deployed,
      deployedTotal,
      leaks: sumMetrics(activeLanes.map(lane => lane.leaks)),
      helps: sumMetrics(activeLanes.map(lane => lane.helps)),
      boss: sumMetrics(activeBossSeats.map(boss => boss.seats[i].damage)),
      bossLowerBound: activeBossSeats.some(boss => boss.seats[i].lowerBound),
      cleanPct: confirmed.length ? (clean / confirmed.length) * 100 : null,
      cleanRatio: confirmed.length ? `${ratio.format(clean / confirmed.length * 100)}%（${clean}/${confirmed.length}）` : '—' };
  });
  const most = Math.max(...players.map(p => p.helps?.value ?? 0));
  const allHelpsKnown = players.every(p => p.helps && !p.helps.quality);
  const safeName = entry.label.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '_').trim().slice(0, 80).replace(/[. ]+$/, '') || '本地对局';
  const [year, month, day, hour, minute] = parts(at);
  const gross = sumMetrics(rounds.map(r => r.gross));
  const helps = sumMetrics(rounds.map(r => r.helps));
  const net = sumMetrics(rounds.map(r => r.net));
  const hasPartial = [gross, helps, net, ...players.flatMap(p => [p.leaks, p.helps, p.boss]),
    ...bosses.flatMap(b => [b.total, ...b.seats.map(s => s.damage)])].some(m => Boolean(m?.quality));
  const midstream = report.telemetry?.coverage === 'midstream';
  const allTeleOps = [...(report.telemetry?.operators ?? [])]
    .sort((a, b) => b.totalDamage - a.totalDamage || b.healing - a.healing);
  // 与实时「伤害统计」面板严格统一口径：干员输出占比统一以全量干员总伤害之和为分母，不含场地/策略装置伤害。
  const allOperatorDamageSum = allTeleOps.reduce((acc, item) => acc + Math.max(0, item.totalDamage), 0);
  const telemetryStageDeviceDamage = (report.telemetry?.stageDevices ?? [])
    .reduce((acc, dev) => acc + Math.max(0, dev.totalDamage), 0);
  const telemetryStageDeviceText = telemetryStageDeviceDamage > 0
    ? formatTelemetryTotal(telemetryStageDeviceDamage, midstream)
    : '';
  const telemetryOperators = allTeleOps.slice(0, 16).map(op => {
    const effectiveShare = allOperatorDamageSum > 0
      ? op.totalDamage / allOperatorDamageSum
      : 0;
    return {
      name: op.name,
      seat: op.seat,
      totalDamage: op.totalDamage,
      totalText: formatTelemetryTotal(op.totalDamage, midstream),
      shareText: `${ratio.format(effectiveShare * 100)}%`,
      sharePercent: Math.min(100, effectiveShare * 100),
      activeDpsText: formatTelemetryRate(op.activeDps),
      channelsText: [
        op.physical > 0 ? `物 ${formatTelemetryTotal(op.physical)}` : '',
        op.arts > 0 ? `法 ${formatTelemetryTotal(op.arts)}` : '',
        op.elemental > 0 ? `元 ${formatTelemetryTotal(op.elemental)}` : '',
        op.trueDamage > 0 ? `真 ${formatTelemetryTotal(op.trueDamage)}` : '',
        op.healing > 0 ? `疗 ${formatTelemetryTotal(op.healing)}` : '',
      ].filter(Boolean).join(' · ') || '—',
    };
  });
  const soloStage = isSoloStageMode(report.mode);
  const solo = isSoloMode(report.mode);
  const title = soloStage
    ? `${report.difficulty || '单人作战关卡'} · 伤害统计战报`
    : '卫戍协议 · 局内详情战报';
  return { title, name: entry.label, difficulty: report.difficulty || '', start: localTime(new Date(entry.seenAt)), exported: localTime(at),
    filename: `${brand.exportPrefix}_${safeName}_${year}${month}${day}-${hour}${minute}`, rounds, bosses, hasPartial,
    solo, soloStage, telemetryOperators, telemetryStageDeviceDamage, telemetryStageDeviceText,
    players: players.map(p => ({ ...p, top: most > 0 && p.helps?.value === most ? (allHelpsKnown ? '协防最多' : '已记录协防最多') : '' })),
    clean: rounds.filter(row => row.tone === 'clean').length, gross, helps, net };
}

export type ReportSummary = ReturnType<typeof summarizeBattleReport>;
