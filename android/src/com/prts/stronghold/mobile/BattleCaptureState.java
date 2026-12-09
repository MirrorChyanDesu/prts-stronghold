package com.prts.stronghold.mobile;
// 青逝痕 Tenkinoko 制作

import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 手机免 Root 实时抓包对局聚合状态（v3.1）：
 * - 开局 300 帧自动同步 26 项 Ban 选、4 名玩家名与 Boss ID；
 * - 记录每回合下波出怪清单（保留 enemyId 供迷你条直接显示实机图标）；
 * - 按回合完整追踪 4 名玩家的漏怪、协防兜底、被兜与逃跑数量，同时支持「累计」与「单回合」视图；
 * - Boss 战实时追踪 4 名玩家的总伤害、DPS（/s）、占比（%）、排名（#1–#4）及 Boss 剩余血量百分比。
 */
final class BattleCaptureState {
    static final class EnemyCount {
        final String enemyId;
        final String name;
        final int count;
        EnemyCount(String enemyId, String name, int count) {
            this.enemyId = enemyId;
            this.name = name;
            this.count = count;
        }
    }

    static final class RoundWave {
        final int round;
        final List<EnemyCount> enemies;
        RoundWave(int round, List<EnemyCount> enemies) {
            this.round = round;
            this.enemies = enemies;
        }
    }

    static final class BondStatus {
        final String name;
        final int count;
        final int threshold;
        final boolean active;
        BondStatus(String name, int count, int threshold) {
            this(name, count, threshold, "独行".equals(name) ? (count == 1) : (count >= threshold));
        }
        BondStatus(String name, int count, int threshold, boolean active) {
            this.name = name;
            this.count = Math.min(999, Math.max(0, count));
            this.threshold = threshold;
            this.active = active;
        }
    }

    static final class SeatLeakRow {
        final int seat;
        final String name;
        final boolean isSelf;
        final int hp;
        final int shopLevel; // 1..6, 0 if unknown
        final int leaked;    // 本人漏出总数
        final int assisted;  // 帮队友兜底击杀数
        final int covered;   // 本人漏怪中被队友兜住数
        final int escaped;   // 本人漏怪中最终未兜住逃跑数
        final List<BondStatus> bonds;
        SeatLeakRow(int seat, String name, boolean isSelf, int hp, int shopLevel, int leaked, int assisted, int covered, int escaped, List<BondStatus> bonds) {
            this.seat = seat;
            this.name = name;
            this.isSelf = isSelf;
            this.hp = hp;
            this.shopLevel = shopLevel;
            this.leaked = leaked;
            this.assisted = assisted;
            this.covered = covered;
            this.escaped = escaped;
            this.bonds = bonds != null ? bonds : Collections.<BondStatus>emptyList();
        }
    }

    static final class LeakSnapshot {
        final int round; // 0 = cumulative
        final int totalLeaks;
        final int totalAssisted;
        final int totalEscaped;
        final List<SeatLeakRow> seats;
        final List<EnemyCount> enemies;
        LeakSnapshot(int round, int totalLeaks, int totalAssisted, int totalEscaped, List<SeatLeakRow> seats, List<EnemyCount> enemies) {
            this.round = round;
            this.totalLeaks = totalLeaks;
            this.totalAssisted = totalAssisted;
            this.totalEscaped = totalEscaped;
            this.seats = seats;
            this.enemies = enemies;
        }
    }

    static final class BossPlayerRow {
        final int rank;
        final int seat;
        final String name;
        final boolean isSelf;
        final int damage;
        final int dps;
        final int sharePct;
        final int bossHpPct;
        final boolean isLowerBound;
        BossPlayerRow(int rank, int seat, String name, boolean isSelf, int damage, int dps, int bossHpPct, int sharePct) {
            this(rank, seat, name, isSelf, damage, dps, bossHpPct, sharePct, false);
        }
        BossPlayerRow(int rank, int seat, String name, boolean isSelf, int damage, int dps, int bossHpPct, int sharePct, boolean isLowerBound) {
            this.isLowerBound = isLowerBound;
            this.rank = rank;
            this.seat = seat;
            this.name = name;
            this.isSelf = isSelf;
            this.damage = damage;
            this.dps = dps;
            this.sharePct = sharePct;
            this.bossHpPct = bossHpPct;
        }
    }

    static final class BossSnapshot {
        final String bossEnemyId;
        final String bossName;
        final int bossHp;
        final int bossMaxHp;
        final int hpPct;
        final int teamDamage;
        final int teamDps;
        final int elapsedSec;
        final List<BossPlayerRow> players;
        BossSnapshot(String bossEnemyId, String bossName, int bossHp, int bossMaxHp, int hpPct, int teamDamage, int teamDps, int elapsedSec, List<BossPlayerRow> players) {
            this.bossEnemyId = bossEnemyId;
            this.bossName = bossName;
            this.bossHp = bossHp;
            this.bossMaxHp = bossMaxHp;
            this.hpPct = hpPct;
            this.teamDamage = teamDamage;
            this.teamDps = teamDps;
            this.elapsedSec = elapsedSec;
            this.players = players;
        }
    }

    static final class EventLogEntry {
        final long seq;
        final long tsMs;
        final int round;
        final String kind; // match | assist | escape | leak | tier | boss
        final int actorSeat;
        final String actorName;
        final int targetSeat;
        final String targetName;
        final String enemyId;
        final String enemyName;
        final int count;
        final String detail;
        EventLogEntry(
            long seq, long tsMs, int round, String kind,
            int actorSeat, String actorName, int targetSeat, String targetName,
            String enemyId, String enemyName, int count, String detail
        ) {
            this.seq = seq;
            this.tsMs = tsMs;
            this.round = round;
            this.kind = kind;
            this.actorSeat = actorSeat;
            this.actorName = actorName;
            this.targetSeat = targetSeat;
            this.targetName = targetName;
            this.enemyId = enemyId;
            this.enemyName = enemyName;
            this.count = count;
            this.detail = detail;
        }
    }

    static final class TelemetrySnapshot {
        final boolean vpnRunning;
        final int currentRound;
        final String phase;
        final int selfSeat;
        final int selfHp;
        final int banCount;
        final int forecastRound;
        final List<EnemyCount> forecastEnemies;
        final List<RoundWave> nextTwoWaves;
        final List<RoundWave> allWaves;
        final boolean activeRoundHasLeaks;
        final LeakSnapshot cumulativeLeak;
        final LeakSnapshot currentRoundLeak;
        final BossSnapshot boss;
        final List<EventLogEntry> recentLogs;
        TelemetrySnapshot(
            boolean vpnRunning, int currentRound, String phase, int selfSeat, int selfHp, int banCount,
            int forecastRound, List<EnemyCount> forecastEnemies, List<RoundWave> nextTwoWaves, List<RoundWave> allWaves, boolean activeRoundHasLeaks,
            LeakSnapshot cumulativeLeak, LeakSnapshot currentRoundLeak, BossSnapshot boss,
            List<EventLogEntry> recentLogs
        ) {
            this.vpnRunning = vpnRunning;
            this.currentRound = currentRound;
            this.phase = phase;
            this.selfSeat = selfSeat;
            this.selfHp = selfHp;
            this.banCount = banCount;
            this.forecastRound = forecastRound;
            this.forecastEnemies = forecastEnemies;
            this.nextTwoWaves = nextTwoWaves != null ? nextTwoWaves : Collections.<RoundWave>emptyList();
            this.allWaves = allWaves;
            this.activeRoundHasLeaks = activeRoundHasLeaks;
            this.cumulativeLeak = cumulativeLeak;
            this.currentRoundLeak = currentRoundLeak;
            this.boss = boss;
            this.recentLogs = recentLogs != null ? recentLogs : Collections.<EventLogEntry>emptyList();
        }
    }

    private static final class RoundLeakRecord {
        final int[] leakedBySeat = new int[5];
        final int[] assistedBySeat = new int[5];
        final int[] coveredForSeat = new int[5];
        final int[] escapedBySeat = new int[5];
        boolean helpSettled = false;
        int selfLeaksRaw = -1;
        final Set<String> selfEscapes = new HashSet<>(), helpEscapes = new HashSet<>();
        final Map<String, Integer> escapeOwners = new HashMap<>();
        final Map<Integer, Integer> killOperators = new HashMap<>();
        final Map<Integer, int[]> charStatus = new HashMap<>(), charInfo = new HashMap<>();
        final LinkedHashMap<String, Integer> leakedEnemyIds = new LinkedHashMap<>();
        final Set<String> seenHelpKillKeys = new HashSet<>();
    }

    private static final class BossFrames {
        Integer liveHp, countdown, cleared;
        long countdownOrder = Long.MIN_VALUE, rankOrder = Long.MIN_VALUE;
        int maxStepSeq;
        long liveHpOrder = Long.MIN_VALUE;
        final Set<Integer> observedStepSeqs = new HashSet<>();
        final Set<Integer> uplinkSeqs = new HashSet<>();
        final Set<String> hitFrames = new HashSet<>();
        final Map<Integer, Set<Integer>> acks = new HashMap<>();
        final Map<Integer, Integer> uplink = new HashMap<>();
        List<Integer> official = Collections.emptyList();
    }

    private static BossFrames bossFrames = new BossFrames();
    private static final Map<Integer, JSONObject> previousBossReports = new HashMap<>();
    private static final Map<Boolean, Map<Integer, List<Integer>>> bossGroups = new HashMap<>();
    private static final Map<Integer, Integer> streakBySeat = new HashMap<>();
    private static final Map<Integer, Map<Integer, Integer>> positions = new HashMap<>(), pieceIds = new HashMap<>();
    private static volatile boolean running = false;
    private static String status = "idle";
    private static String message = "未开启本机抓包（开启后可自动 Ban 选并实时显示出怪图标、4人漏兜与 Boss DPS）";
    private static int packetCount = 0;
    private static int messageCount = 0;
    private static long lastUpdateAt = 0;
    private static int matchSerial = 0;
    private static int lastMatchSerial = 0;

    private static int currentRound = 0;
    private static String phase = "idle";
    private static int selfSeat = 0;
    private static int stageSeed = 0;
    private static String bossIdRaw = "";
    private static int bossHp = -1;
    private static int bossMaxHp = 0;
    private static boolean bossDefeated;
    private static final Set<Integer> defeatedBossRounds = new java.util.TreeSet<>();
    private static int bossRoundNumber;
    private static final Map<Integer, Integer> bossMilestonePctBySeat = new HashMap<>();
    private static long bossStartMs = 0;
    private static long bossLastMs = 0;

    private static final Map<Integer, String> playerNames = new HashMap<>();
    private static final Map<Integer, Integer> hpBySeat = new HashMap<>();
    private static final Map<Integer, Integer> shopLevelBySeat = new HashMap<>();
    private static final Map<Integer, Integer> bossDamageBySeat = new HashMap<>();
    private static final Map<Integer, Map<String, List<String>>> squadBondsBySeat = new HashMap<>();
    private static final Map<Integer, List<BondStatus>> activeBondsBySeat = new HashMap<>();
    private static final List<String> bannedCovenants = new ArrayList<>();
    private static boolean bansConfirmed = false;
    private static final int MAX_LOG_ENTRIES = 240;
    private static final Map<Integer, LinkedHashMap<String, Integer>> spawnPlanByRound = new LinkedHashMap<>();
    private static final Map<Integer, RoundLeakRecord> leaksByRound = new LinkedHashMap<>();
    private static final List<EventLogEntry> eventLogs = new ArrayList<>();
    private static final Set<String> seenEventLogKeys = new HashSet<>();
    private static long logSeq = 0;

    private BattleCaptureState() {}

    static synchronized boolean isRunning() { return running; }
    static synchronized boolean isBansConfirmed() { return bansConfirmed; }
    static synchronized boolean hasSeatData(int seat) {
        return selfSeat == seat || playerNames.containsKey(seat) || hpBySeat.containsKey(seat)
            || shopLevelBySeat.containsKey(seat) || activeBondsBySeat.containsKey(seat);
    }
    static synchronized String playerName(int seat) { return playerNames.getOrDefault(seat, ""); }
    static synchronized int getCurrentRound() { return currentRound; }
    static synchronized long getLogSeq() { return logSeq; }
    static synchronized List<EventLogEntry> getRecentLogs(int limit) {
        int n = Math.min(Math.max(0, limit), eventLogs.size());
        if (n == 0) return Collections.emptyList();
        List<EventLogEntry> out = new ArrayList<>(n);
        for (int i = eventLogs.size() - 1; i >= eventLogs.size() - n; i--) {
            out.add(eventLogs.get(i));
        }
        return out;
    }

    private static void appendLog(
        String dedupKey, long tsMs, int round, String kind,
        int actorSeat, int targetSeat, String enemyId, int count, String detail
    ) {
        if (dedupKey != null && !dedupKey.isEmpty() && !seenEventLogKeys.add(dedupKey)) {
            return;
        }
        String aName = actorSeat >= 1 && actorSeat <= 4 ? seatLabel(actorSeat) : "";
        String tName = targetSeat >= 1 && targetSeat <= 4 ? seatLabel(targetSeat) : "";
        String eId = enemyId != null ? enemyId : "";
        String eName = !eId.isEmpty() ? StrongholdEnemyCatalog.enemyName(eId) : "";
        eventLogs.add(new EventLogEntry(
            ++logSeq, tsMs, Math.max(0, round), kind,
            actorSeat, aName, targetSeat, tName,
            eId, eName, Math.max(0, count), detail != null ? detail : ""
        ));
        if (eventLogs.size() > MAX_LOG_ENTRIES) {
            eventLogs.remove(0);
        }
    }
    static synchronized List<String> getBannedCovenantsSnapshot() {
        return Collections.unmodifiableList(new ArrayList<>(bannedCovenants));
    }

    static synchronized void setStatus(boolean active, String nextStatus, String detail) {
        running = active;
        status = nextStatus;
        message = detail != null ? detail : "";
        lastUpdateAt = System.currentTimeMillis();
        pushToOverlay();
    }

    private static void clearProtocolState() {
        bossFrames = new BossFrames();
        previousBossReports.clear();
        bossGroups.clear();
        defeatedBossRounds.clear();
        streakBySeat.clear();
        positions.clear();
        pieceIds.clear();
    }

    static synchronized void resetMatch() {
        clearProtocolState();
        matchSerial = 0;
        currentRound = 0;
        phase = "idle";
        selfSeat = 0;
        stageSeed = 0;
        bossIdRaw = "";
        bossHp = -1;
        bossMaxHp = 0;
        bossStartMs = 0;
        bossLastMs = 0;
        playerNames.clear();
        hpBySeat.clear();
        shopLevelBySeat.clear();
        bossDamageBySeat.clear();
        bossDefeated = false;
        bossRoundNumber = 0;
        bossMilestonePctBySeat.clear();
        squadBondsBySeat.clear();
        activeBondsBySeat.clear();
        bannedCovenants.clear();
        bansConfirmed = false;
        spawnPlanByRound.clear();
        leaksByRound.clear();
        eventLogs.clear();
        seenEventLogKeys.clear();
        lastUpdateAt = System.currentTimeMillis();
        pushToOverlay();
    }

    static synchronized void notePacket() { packetCount++; LanHostServer.onCaptureUpdated(); }

    private static RoundLeakRecord leakRecord(int round) {
        int r = Math.max(1, Math.min(15, round));
        RoundLeakRecord rec = leaksByRound.get(r);
        if (rec == null) {
            rec = new RoundLeakRecord();
            leaksByRound.put(r, rec);
        }
        return rec;
    }

    static synchronized void accept(StrongholdWireDecoder.Event ev) {
        if (ev == null) return;
        messageCount++;
        long now = System.currentTimeMillis();
        lastUpdateAt = now;
        int prevRound = currentRound;
        boolean shouldPushOverlay = true;

        if ("phase".equals(ev.kind)) {
            boolean newSeed = ev.messageId == 300 && ev.stageSeed != 0 && ev.stageSeed != stageSeed;
            boolean openingReset = ev.round == 1 && currentRound > 1 && ("prep".equals(ev.phase) || "special_prep".equals(ev.phase));
            if (newSeed || openingReset) {
                clearProtocolState();
                matchSerial = ++lastMatchSerial;
                currentRound = 0;
                phase = "loading";
                selfSeat = 0;
                bossIdRaw = "";
                bossHp = -1;
                bossMaxHp = 0;
                bossStartMs = 0;
                bossLastMs = 0;
                playerNames.clear();
                hpBySeat.clear();
                shopLevelBySeat.clear();
                bossDamageBySeat.clear();
                bossDefeated = false;
                bossRoundNumber = 0;
                bossMilestonePctBySeat.clear();
                squadBondsBySeat.clear();
                activeBondsBySeat.clear();
                bannedCovenants.clear();
                bansConfirmed = false;
                spawnPlanByRound.clear();
                leaksByRound.clear();
                eventLogs.clear();
                seenEventLogKeys.clear();
                if (ev.stageSeed != 0) stageSeed = ev.stageSeed;
                appendLog("match:" + matchSerial, now, 1, "match", 0, 0, "", 0, "新对局开始 · 抓包同步已就绪");
            } else if (ev.stageSeed != 0 && stageSeed == 0) {
                stageSeed = ev.stageSeed;
                if (matchSerial == 0) matchSerial = ++lastMatchSerial;
                appendLog("match:" + matchSerial, now, Math.max(1, ev.round), "match", 0, 0, "", 0, "对局已连接 · 实时抓包同步中");
            }

            if (ev.selfUid >= 1 && ev.selfUid <= 4 && selfSeat == 0) selfSeat = ev.selfUid;
            if (ev.bossId != null && !ev.bossId.isEmpty()) bossIdRaw = ev.bossId;
            for (Map.Entry<Integer, String> p : ev.players.entrySet()) {
                if (p.getKey() >= 1 && p.getKey() <= 4 && p.getValue() != null && !p.getValue().trim().isEmpty()) {
                    playerNames.put(p.getKey(), p.getValue().trim());
                }
            }
            for (Map.Entry<Integer, Map<String, List<String>>> sb : ev.squadBondsBySeat.entrySet()) {
                if (sb.getKey() >= 1 && sb.getKey() <= 4 && sb.getValue() != null && !sb.getValue().isEmpty()) {
                    squadBondsBySeat.put(sb.getKey(), sb.getValue());
                }
            }

            if (ev.messageId == 300 || !ev.bannedBonds.isEmpty() || !ev.bannedUnitBonds.isEmpty()) {
                List<String> srcBonds = !ev.bannedBonds.isEmpty() ? ev.bannedBonds : ev.bannedUnitBonds;
                bannedCovenants.clear();
                for (String bond : srcBonds) {
                    String cn = StrongholdEnemyCatalog.covenantName(bond);
                    if (cn != null && !bannedCovenants.contains(cn)) bannedCovenants.add(cn);
                }
                bansConfirmed = true;
                if (matchSerial == 0) matchSerial = ++lastMatchSerial;
            }

            bossGroups.putAll(ev.bossGroups);
            if (ev.round >= 1 && ev.round <= 15) {
                boolean bossScene = "boss".equals(ev.phase) || (ev.bossHp > 0 && ("settle".equals(ev.phase) || "end".equals(ev.phase)));
                if (bossScene && ev.round != bossRoundNumber) {
                    if (bossRoundNumber > 0) previousBossReports.put(bossRoundNumber, bossReport());
                    bossFrames = new BossFrames();
                    bossRoundNumber = ev.round;
                    bossDefeated = false;
                    bossMilestonePctBySeat.clear();
                    bossHp = -1;
                    bossStartMs = now;
                    bossLastMs = now;
                    bossMaxHp = 0;
                    bossDamageBySeat.clear();
                }
                currentRound = ev.round;
            }
            if (ev.phase != null && !ev.phase.isEmpty()) {
                if ("boss".equals(ev.phase) && bossStartMs == 0) {
                    bossStartMs = now;
                    bossLastMs = now;
                }
                phase = ev.phase;
            }

            updateRuntimeMaps(ev, now);
            mergeSpawns(ev.spawnPreviews);

            if (ev.hasEscapedSection) {
                int r = ev.round > 0 ? ev.round : Math.max(1, currentRound);
                RoundLeakRecord rec = leakRecord(r);
                // 按席位汇总本回合漏出数
                int[] counts = new int[5];
                rec.leakedEnemyIds.clear();
                for (StrongholdWireDecoder.EscapedEnemy ee : ev.escapedEnemies) {
                    if (ee.owner >= 1 && ee.owner <= 4) {
                        counts[ee.owner]++;
                        rec.escapeOwners.put(ee.instanceId + ":" + ee.isToken, ee.owner);
                    }
                    String eid = resolveEnemyId(ee.enemyId, ee.instanceId, ee.isToken);
                    if (!eid.isEmpty()) {
                        Integer prev = rec.leakedEnemyIds.get(eid);
                        rec.leakedEnemyIds.put(eid, prev == null ? 1 : prev + 1);
                    }
                    if (ee.owner >= 1 && ee.owner <= 4) {
                        appendLog(
                            "leak:" + r + ":" + ee.instanceId + ":" + ee.isToken,
                            now, r, "leak", ee.owner, 0, eid, 1, "本路漏出"
                        );
                    }
                }
                for (int s = 1; s <= 4; s++) {
                    if (counts[s] > rec.leakedBySeat[s]) rec.leakedBySeat[s] = counts[s];
                }
            }
            if (ev.bossHp >= 0) {
                bossHp = ev.bossHp;
                if (bossHp > bossMaxHp) bossMaxHp = bossHp;
                if (bossHp > 0 && bossStartMs == 0) bossStartMs = now;
                bossLastMs = now;
                int br = ev.round > 0 ? ev.round : Math.max(14, currentRound);
                String bEid = EnemyPortraitAtlas.resolveBossEnemyId(bossIdRaw);
                appendLog("boss:" + br, now, br, "boss", 0, 0, bEid, 1, "首领战开始");
            }
            if (ev.anyBossDefeated && ((bossRoundNumber > 0 && (bossRoundNumber < 14
                || ev.defeatedBossRounds.contains(bossRoundNumber))) || ev.defeatedBossRounds.contains(ev.round))) bossDefeated = true;
            if (bossDefeated) {
                bossHp = 0;
                if (bossRoundNumber > 0) defeatedBossRounds.add(bossRoundNumber);
            }
        } else if ("step".equals(ev.kind) || "uplink".equals(ev.kind)) {
            boolean uplink = "uplink".equals(ev.kind);
            boolean combat = currentRound == bossRoundNumber && "boss".equals(phase);
            boolean terminal = currentRound == bossRoundNumber && ("settle".equals(phase) || "end".equals(phase));
            shouldPushOverlay = (combat || (!uplink && terminal)) && applyBossSteps(ev, uplink);
            if (shouldPushOverlay) bossLastMs = now;
        } else if ("board_position".equals(ev.kind)) {
            positions.putAll(ev.positions);
            updateSeatBonds(ev);
        } else if ("boss_ratio".equals(ev.kind)) {
            for (Map.Entry<Integer, Integer> e : ev.bossMilestonePctBySeat.entrySet())
                bossMilestonePctBySeat.merge(e.getKey(), e.getValue(), Math::max);
        } else if ("preparation".equals(ev.kind)) {
            if (ev.round >= 1 && ev.round <= 15 && ev.round >= currentRound) {
                currentRound = ev.round;
                if (!"boss".equals(phase)) phase = "prep";
            }
            if (ev.seat >= 1 && ev.seat <= 4) {
                if (selfSeat == 0) selfSeat = ev.seat;
                if (ev.hp >= 0) hpBySeat.put(ev.seat, ev.hp);
            }
            updateShopLevels(ev);
        } else if ("runtime".equals(ev.kind)) {
            shouldPushOverlay = updateRuntimeMaps(ev, now);
        } else if ("spawn_plan".equals(ev.kind)) {
            if (currentRound > 1) {
                boolean hasR1 = false;
                for (StrongholdWireDecoder.SpawnPreview sp : ev.spawnPreviews) {
                    if (sp.roundNumber == 1) { hasR1 = true; break; }
                }
                if (hasR1) {
                    spawnPlanByRound.clear();
                    leaksByRound.clear();
                }
            }
            mergeSpawns(ev.spawnPreviews);
        } else if (currentRound > 0 && ("self_escape".equals(ev.kind) || "help_escape".equals(ev.kind))) {
            RoundLeakRecord rec = leakRecord(currentRound);
            StrongholdWireDecoder.EscapedEnemy enemy = ev.escapedEnemies.get(0);
            String key = enemy.instanceId + ":" + enemy.isToken;
            if ("self_escape".equals(ev.kind) && "self".equals(phase) && selfSeat > 0 && seatHp(selfSeat) != 0
                    && rec.selfLeaksRaw < 0 && rec.selfEscapes.add(key)) {
                rec.leakedBySeat[selfSeat] = rec.selfEscapes.size();
                rec.escapeOwners.put(key, selfSeat);
            } else if ("help_escape".equals(ev.kind) && "assist".equals(phase) && !rec.helpSettled && rec.helpEscapes.add(key)) {
                Integer owner = rec.escapeOwners.get(key);
                if (owner != null) rec.escapedBySeat[owner]++;
            }
        } else if ("self_kill".equals(ev.kind) && "self".equals(phase) && currentRound > 0 && seatHp(selfSeat) != 0) {
            RoundLeakRecord rec = leakRecord(currentRound);
            if (rec.selfLeaksRaw < 0) recordKillOperators(rec, ev);
        } else if ("self_battle_info".equals(ev.kind) && ev.round == currentRound && seatHp(selfSeat) != 0) {
            RoundLeakRecord rec = leakRecord(currentRound);
            rec.charInfo.putAll(ev.charInfo);
            rec.charStatus.putAll(ev.charStatus);
        } else if ("self_finish".equals(ev.kind)) {
            if (ev.round >= 1 && ev.round <= 15 && !ev.fromRejoin) {
                boolean selfEliminated = selfSeat >= 1 && selfSeat <= 4 && seatHp(selfSeat) == 0;
                if (!selfEliminated) {
                    if (ev.round > currentRound) currentRound = ev.round;
                    RoundLeakRecord rec = leakRecord(ev.round);
                    rec.selfLeaksRaw = Math.max(0, ev.selfEscapedCount);
                    int seat = selfSeat >= 1 && selfSeat <= 4 ? selfSeat : 1;
                    rec.leakedBySeat[seat] = rec.selfLeaksRaw;
                    recordKillOperators(rec, ev);
                    rec.charStatus.putAll(ev.charStatus);
                } else {
                    shouldPushOverlay = false;
                }
            }
        } else if ("help_kill".equals(ev.kind)) {
            int r = Math.max(1, currentRound);
            RoundLeakRecord rec = leakRecord(r);
            for (StrongholdWireDecoder.HelpKill hk : ev.helpKills) {
                String key = hk.instanceId + ":" + hk.isToken;
                if (rec.seenHelpKillKeys.add(key)) {
                    if (hk.killerUid >= 1 && hk.killerUid <= 4) rec.assistedBySeat[hk.killerUid]++;
                    if (hk.ownerUid >= 1 && hk.ownerUid <= 4) rec.coveredForSeat[hk.ownerUid]++;
                }
                if (hk.killerUid >= 1 && hk.killerUid <= 4) {
                    appendLog(
                        "assist:" + r + ":" + hk.instanceId + ":" + hk.isToken,
                        now, r, "assist", hk.killerUid, hk.ownerUid, hk.enemyId, 1, "协防兜底击杀"
                    );
                }
            }
        } else if ("help_finish".equals(ev.kind)) {
            if (ev.round >= 1 && ev.round <= 15) {
                if (ev.round > currentRound) currentRound = ev.round;
                RoundLeakRecord rec = leakRecord(ev.round);
                rec.helpSettled = true;
                int[] assistSeat = new int[5];
                int[] covSeat = new int[5];
                int[] escSeat = new int[5];
                for (StrongholdWireDecoder.HelpKill hk : ev.helpKills) {
                    rec.seenHelpKillKeys.add(hk.instanceId + ":" + hk.isToken);
                    if (hk.killerUid >= 1 && hk.killerUid <= 4) assistSeat[hk.killerUid]++;
                    if (hk.ownerUid >= 1 && hk.ownerUid <= 4) covSeat[hk.ownerUid]++;
                    if (hk.enemyId != null && !hk.enemyId.isEmpty() && rec.leakedEnemyIds.isEmpty()) {
                        Integer prev = rec.leakedEnemyIds.get(hk.enemyId);
                        rec.leakedEnemyIds.put(hk.enemyId, prev == null ? 1 : prev + 1);
                    }
                    if (hk.killerUid >= 1 && hk.killerUid <= 4) {
                        appendLog(
                            "assist:" + ev.round + ":" + hk.instanceId + ":" + hk.isToken,
                            now, ev.round, "assist", hk.killerUid, hk.ownerUid, hk.enemyId, 1, "协防兜底击杀"
                        );
                    }
                }
                for (StrongholdWireDecoder.EscapedEnemy ee : ev.escapedEnemies) {
                    if (ee.owner >= 1 && ee.owner <= 4) escSeat[ee.owner]++;
                    String eid = resolveEnemyId(ee.enemyId, ee.instanceId, ee.isToken);
                    if (!eid.isEmpty()) {
                        Integer prev = rec.leakedEnemyIds.get(eid);
                        if (prev == null) rec.leakedEnemyIds.put(eid, 1);
                    }
                    if (ee.owner >= 1 && ee.owner <= 4) {
                        appendLog(
                            "esc:" + ev.round + ":" + ee.instanceId + ":" + ee.isToken,
                            now, ev.round, "escape", ee.owner, 0, eid, 1, "未兜住逃逸"
                        );
                    }
                }
                for (int s = 1; s <= 4; s++) {
                    rec.assistedBySeat[s] = Math.max(rec.assistedBySeat[s], assistSeat[s]);
                    rec.coveredForSeat[s] = Math.max(rec.coveredForSeat[s], covSeat[s]);
                    rec.escapedBySeat[s] = escSeat[s];
                    int minLeaked = rec.coveredForSeat[s] + rec.escapedBySeat[s];
                    if (minLeaked > rec.leakedBySeat[s]) rec.leakedBySeat[s] = minLeaked;
                }
            }
        }

        if (currentRound > 0 && currentRound != prevRound) {
            try { OverlayService.notifyObservedRound(currentRound); } catch (Throwable ignored) {}
        }
        if (shouldPushOverlay) {
            pushToOverlay();
        } else LanHostServer.onCaptureUpdated();
    }

    private static void recordKillOperators(RoundLeakRecord round, StrongholdWireDecoder.Event ev) {
        Map<Integer, Integer> ids = pieceIds.get(selfSeat);
        if (ids == null) return;
        for (Map.Entry<Integer, Integer> kill : ev.selfKillAttackers.entrySet()) {
            Integer operator = ids.get(kill.getValue());
            if (operator != null) round.killOperators.put(kill.getKey(), operator);
        }
    }

    private static JSONArray killsByOperator(RoundLeakRecord round) throws org.json.JSONException {
        Map<String, Integer> counts = new HashMap<>();
        Map<String, String> names = new HashMap<>();
        for (int id : round.killOperators.values()) {
            String cid = StrongholdEnemyCatalog.charIdForIdent(id);
            if (cid == null || cid.isEmpty()) continue;
            counts.merge(cid, 1, Integer::sum);
            names.put(cid, StrongholdEnemyCatalog.nameForIdent(id));
        }
        List<String> order = new ArrayList<>(counts.keySet());
        Collections.sort(order, (a, b) -> {
            int cmp = Integer.compare(counts.get(b), counts.get(a));
            return cmp != 0 ? cmp : a.compareTo(b);
        });
        JSONArray rows = new JSONArray();
        for (String cid : order) rows.put(new JSONObject().put("char_id", cid)
            .put("operator_name", names.get(cid)).put("kills", counts.get(cid)));
        return rows;
    }

    private static boolean applyBossSteps(StrongholdWireDecoder.Event ev, boolean uplink) {
        boolean changed = false;
        for (StrongholdWireDecoder.Step step : ev.steps) {
            if (uplink) bossFrames.uplinkSeqs.add(step.seq);
            else if (step.seq > 0 && step.seq <= 36000) {
                changed |= bossFrames.observedStepSeqs.add(step.seq);
                bossFrames.maxStepSeq = Math.max(bossFrames.maxStepSeq, step.seq);
            }
            for (int i = 0; i < step.ops.size(); i++) {
                int op = step.ops.get(i);
                List<Integer> p = step.params.get(i);
                long order = ((long)step.seq << 32) + i;
                if (uplink) {
                    if (op != 3 || p.size() != 4) continue;
                    int damage = p.get(0), seat = p.get(3);
                    if (seat >= 1 && seat <= 4 && damage > 0 && damage < 20000000
                            && bossFrames.hitFrames.add(step.seq + ":" + ev.seat + ":" + i + ":" + p)) {
                        bossFrames.uplink.merge(seat, damage, Integer::sum);
                        changed = true;
                    }
                } else if (op == 8 && p.size() >= 2) {
                    int hp = p.get(0), group = p.get(1);
                    if (order >= bossFrames.liveHpOrder && hp >= 0 && (bossMaxHp <= 0 || hp <= bossMaxHp)) {
                        bossFrames.liveHpOrder = order;
                        if (hp == 0) {
                            bossDefeated = true;
                            defeatedBossRounds.add(bossRoundNumber);
                        }
                        bossFrames.liveHp = defeatedBossRounds.contains(bossRoundNumber) ? 0 : hp;
                        changed = true;
                    }
                    if (group == 1 || group == 2) {
                        Set<Integer> acked = bossFrames.acks.computeIfAbsent(group, k -> new HashSet<>());
                        for (int j = 2; j < p.size(); j++) if (p.get(j) >= 0) acked.add(p.get(j));
                    }
                } else if (op == 9 && p.size() >= 2 && order > bossFrames.countdownOrder) {
                    bossFrames.countdown = Math.max(0, p.get(0));
                    bossFrames.cleared = Math.max(0, p.get(1));
                    bossFrames.countdownOrder = order;
                    changed = true;
                } else if (op == 20 && !p.isEmpty() && p.size() % 3 == 0 && order > bossFrames.rankOrder) {
                    bossFrames.official = p;
                    bossFrames.rankOrder = order;
                    changed = true;
                }
            }
        }
        return changed;
    }

    private static boolean updateShopLevels(StrongholdWireDecoder.Event ev) {
        positions.putAll(ev.positions);
        pieceIds.putAll(ev.pieceIds);
        for (Map.Entry<Integer, Integer> level : ev.runtimeShopLevels.entrySet())
            if (level.getValue() > 0) ev.shopLevelBySeat.put(level.getKey(), level.getValue());
        long now = System.currentTimeMillis();
        int r = ev.round > 0 ? ev.round : Math.max(1, currentRound);
        boolean changed = false;
        for (Map.Entry<Integer, Integer> e : ev.shopLevelBySeat.entrySet()) {
            int s = e.getKey();
            int lv = e.getValue() != null ? e.getValue() : 0;
            if (s >= 1 && s <= 4 && lv >= 1 && lv <= 6) {
                Integer prev = shopLevelBySeat.put(s, lv);
                if (!Integer.valueOf(lv).equals(prev)) {
                    changed = true;
                }
                if ((prev != null && lv > prev) || (prev == null && lv >= 2)) {
                    String fromTxt = prev != null ? (prev + "本 → " + lv + "本") : ("升至 " + lv + "本");
                    appendLog("tier:" + s + ":" + lv, now, r, "tier", s, 0, "", lv, fromTxt);
                }
            }
        }
        if (updateSeatBonds(ev)) changed = true;
        return changed;
    }

    private static List<String> lookupUnitBonds(Map<String, List<String>> ownMap, String chessId, String charId) {
        if (ownMap != null) {
            List<String> hit = !chessId.isEmpty() ? ownMap.get(chessId) : null;
            if (hit == null && !charId.isEmpty()) hit = ownMap.get(charId);
            if (hit != null) return hit;
        }
        for (Map<String, List<String>> otherMap : squadBondsBySeat.values()) {
            if (otherMap == null || otherMap == ownMap) continue;
            List<String> hit = !chessId.isEmpty() ? otherMap.get(chessId) : null;
            if (hit == null && !charId.isEmpty()) hit = otherMap.get(charId);
            if (hit != null) return hit;
        }
        return null;
    }

    private static List<String> resolveUnitNativeCovenants(int ident, Map<String, List<String>> squadMap, String chessId, String charId) {
        List<String> out = new ArrayList<>();
        List<String> unitBonds = !squadBondsBySeat.isEmpty() ? lookupUnitBonds(squadMap, chessId, charId) : null;
        if (unitBonds != null && !unitBonds.isEmpty()) {
            for (String bId : unitBonds) {
                String cn = StrongholdEnemyCatalog.covenantName(bId);
                if (cn != null && !out.contains(cn)) out.add(cn);
            }
        }
        if (!out.isEmpty()) return out;
        List<String> refCovs = StrongholdEnemyCatalog.covenantsForIdent(ident);
        if (refCovs != null && !refCovs.isEmpty()) {
            for (String cn : refCovs) {
                if (cn != null && !cn.isEmpty() && !out.contains(cn)) out.add(cn);
            }
        }
        return out;
    }

    private static String resolveUnitDedupKey(int ident, String charId, String chessId) {
        if (charId != null && !charId.isEmpty()) return charId;
        if (chessId != null && !chessId.isEmpty()) return chessId;
        String opNorm = StrongholdEnemyCatalog.normalizeOperatorName(StrongholdEnemyCatalog.nameForIdent(ident));
        return !opNorm.isEmpty() ? opNorm : ("#" + ident);
    }

    private static boolean bondListsEqual(List<BondStatus> a, List<BondStatus> b) {
        if (a == b) return true;
        if (a == null || b == null || a.size() != b.size()) return false;
        for (int i = 0; i < a.size(); i++) {
            BondStatus x = a.get(i);
            BondStatus y = b.get(i);
            if (x.count != y.count || x.active != y.active || !x.name.equals(y.name)) return false;
        }
        return true;
    }

    private static boolean updateSeatBonds(StrongholdWireDecoder.Event ev) {
        if (ev.wireBondsBySeat.isEmpty()
            && ev.deployedPiecesBySeat.isEmpty()
            && ev.benchPiecesBySeat.isEmpty()
            && ev.deployedChessBySeat.isEmpty()
            && ev.equipIdentsBySeat.isEmpty()) {
            return false;
        }
        boolean changed = false;
        for (int s = 1; s <= 4; s++) {
            List<StrongholdWireDecoder.WireBond> wireBonds = ev.wireBondsBySeat.get(s);
            if (wireBonds != null) {
                Map<String, BondStatus> merged = new LinkedHashMap<>();
                for (StrongholdWireDecoder.WireBond wb : wireBonds) {
                    if (wb == null) continue;
                    String cn = StrongholdEnemyCatalog.covenantName(wb.bondId);
                    if (cn == null || cn.isEmpty()) continue;
                    int displayCount = wb.stacks > 0 ? wb.stacks : wb.opCount;
                    if (displayCount <= 0 && !wb.active) continue;
                    int th = StrongholdEnemyCatalog.covenantThreshold(cn);
                    BondStatus prev = merged.get(cn);
                    if (prev == null) {
                        merged.put(cn, new BondStatus(cn, displayCount, th, wb.active));
                    } else {
                        merged.put(cn, new BondStatus(cn, Math.max(prev.count, displayCount), th, prev.active || wb.active));
                    }
                }
                List<BondStatus> list = new ArrayList<>(merged.values());
                Collections.sort(list, (a, b) -> {
                    if (a.active != b.active) return a.active ? -1 : 1;
                    int cmp = Integer.compare(b.count, a.count);
                    return cmp != 0 ? cmp : a.name.compareTo(b.name);
                });
                List<BondStatus> prevList = activeBondsBySeat.put(s, list);
                if (!bondListsEqual(prevList, list)) changed = true;
                continue;
            }
            boolean hasStructured = ev.deployedPiecesBySeat.containsKey(s) || ev.benchPiecesBySeat.containsKey(s);
            List<StrongholdWireDecoder.SeatPiece> deployedPieces = ev.deployedPiecesBySeat.get(s);
            List<StrongholdWireDecoder.SeatPiece> benchPieces = ev.benchPiecesBySeat.get(s);
            List<Integer> legacyDeployed = ev.deployedChessBySeat.get(s);
            List<Integer> legacyEquips = ev.equipIdentsBySeat.get(s);
            if (!hasStructured && legacyDeployed == null && legacyEquips == null) continue;

            Map<String, List<String>> squadMap = squadBondsBySeat.get(s);
            Map<String, Set<String>> unitCovenantsByKey = new LinkedHashMap<>();

            if (hasStructured) {
                if (deployedPieces != null) {
                    for (StrongholdWireDecoder.SeatPiece piece : deployedPieces) {
                        if (piece == null) continue;
                        String charId = StrongholdEnemyCatalog.charIdForIdent(piece.chessIdent);
                        String chessId = StrongholdEnemyCatalog.chessIdForIdent(piece.chessIdent);
                        String dedupKey = resolveUnitDedupKey(piece.chessIdent, charId, chessId);
                        Set<String> set = unitCovenantsByKey.get(dedupKey);
                        if (set == null) {
                            set = new HashSet<>();
                            unitCovenantsByKey.put(dedupKey, set);
                        }
                        set.addAll(resolveUnitNativeCovenants(piece.chessIdent, squadMap, chessId, charId));
                        if (piece.attachedEquipIdents != null) {
                            for (Integer eqIdent : piece.attachedEquipIdents) {
                                if (eqIdent == null) continue;
                                String giveBond = StrongholdEnemyCatalog.equipGiveBond(eqIdent);
                                if (!giveBond.isEmpty()) {
                                    String cn = StrongholdEnemyCatalog.covenantName(giveBond);
                                    if (cn != null) set.add(cn);
                                }
                            }
                        }
                    }
                }
                if (benchPieces != null) {
                    for (StrongholdWireDecoder.SeatPiece piece : benchPieces) {
                        if (piece == null) continue;
                        String charId = StrongholdEnemyCatalog.charIdForIdent(piece.chessIdent);
                        String chessId = StrongholdEnemyCatalog.chessIdForIdent(piece.chessIdent);
                        List<String> benchCovs = new ArrayList<>();
                        for (String cn : resolveUnitNativeCovenants(piece.chessIdent, squadMap, chessId, charId)) {
                            if (StrongholdEnemyCatalog.isBenchActivatableCovenant(cn)) benchCovs.add(cn);
                        }
                        if (piece.attachedEquipIdents != null) {
                            for (Integer eqIdent : piece.attachedEquipIdents) {
                                if (eqIdent == null) continue;
                                String giveBond = StrongholdEnemyCatalog.equipGiveBond(eqIdent);
                                if (!giveBond.isEmpty()) {
                                    String cn = StrongholdEnemyCatalog.covenantName(giveBond);
                                    if (StrongholdEnemyCatalog.isBenchActivatableCovenant(cn)) benchCovs.add(cn);
                                }
                            }
                        }
                        if (!benchCovs.isEmpty()) {
                            String dedupKey = resolveUnitDedupKey(piece.chessIdent, charId, chessId);
                            Set<String> set = unitCovenantsByKey.get(dedupKey);
                            if (set == null) {
                                set = new HashSet<>();
                                unitCovenantsByKey.put(dedupKey, set);
                            }
                            set.addAll(benchCovs);
                        }
                    }
                }
            } else if (legacyDeployed != null) {
                for (Integer ident : legacyDeployed) {
                    if (ident == null) continue;
                    String charId = StrongholdEnemyCatalog.charIdForIdent(ident);
                    String chessId = StrongholdEnemyCatalog.chessIdForIdent(ident);
                    String dedupKey = resolveUnitDedupKey(ident, charId, chessId);
                    Set<String> set = unitCovenantsByKey.get(dedupKey);
                    if (set == null) {
                        set = new HashSet<>();
                        unitCovenantsByKey.put(dedupKey, set);
                    }
                    set.addAll(resolveUnitNativeCovenants(ident, squadMap, chessId, charId));
                }
            }

            Map<String, Integer> counts = new LinkedHashMap<>();
            for (Set<String> covSet : unitCovenantsByKey.values()) {
                for (String cn : covSet) {
                    Integer prev = counts.get(cn);
                    counts.put(cn, prev == null ? 1 : prev + 1);
                }
            }
            if (!hasStructured && legacyEquips != null) {
                for (Integer eqIdent : legacyEquips) {
                    if (eqIdent == null) continue;
                    String giveBond = StrongholdEnemyCatalog.equipGiveBond(eqIdent);
                    if (!giveBond.isEmpty()) {
                        String cn = StrongholdEnemyCatalog.covenantName(giveBond);
                        if (cn != null) {
                            Integer prev = counts.get(cn);
                            counts.put(cn, prev == null ? 1 : prev + 1);
                        }
                    }
                }
            }

            // 【调和】激活时使在场已有 >=1 人的 10 项核心盟约人数 +1
            Integer maniCount = counts.get("调和");
            if (maniCount != null && maniCount >= 1) {
                for (String core : StrongholdEnemyCatalog.CORE_COVENANTS) {
                    Integer cur = counts.get(core);
                    if (cur != null && cur >= 1) {
                        counts.put(core, cur + 1);
                    }
                }
            }

            List<BondStatus> list = new ArrayList<>();
            for (Map.Entry<String, Integer> entry : counts.entrySet()) {
                int c = entry.getValue();
                if (c <= 0) continue;
                int th = StrongholdEnemyCatalog.covenantThreshold(entry.getKey());
                list.add(new BondStatus(entry.getKey(), c, th));
            }
            Collections.sort(list, (a, b) -> {
                if (a.active != b.active) return a.active ? -1 : 1;
                int cmp = Integer.compare(b.count, a.count);
                return cmp != 0 ? cmp : a.name.compareTo(b.name);
            });
            List<BondStatus> prevList = activeBondsBySeat.put(s, list);
            if (!bondListsEqual(prevList, list)) changed = true;
        }
        return changed;
    }

    private static boolean updateRuntimeMaps(StrongholdWireDecoder.Event ev, long now) {
        boolean changed = updateShopLevels(ev);
        for (Map.Entry<Integer, Integer> entry : ev.streakBySeat.entrySet()) {
            if (!entry.getValue().equals(streakBySeat.put(entry.getKey(), entry.getValue()))) changed = true;
        }
        for (Map.Entry<Integer, Integer> e : ev.hpBySeat.entrySet()) {
            if (e.getKey() >= 1 && e.getKey() <= 4 && e.getValue() != null) {
                Integer prevHp = hpBySeat.put(e.getKey(), e.getValue());
                if (!e.getValue().equals(prevHp)) changed = true;
            }
        }
        boolean anyDmg = false;
        for (Map.Entry<Integer, Integer> e : ev.bossDamageBySeat.entrySet()) {
            int s = e.getKey();
            int dmg = e.getValue() != null ? e.getValue() : 0;
            if (s >= 1 && s <= 4 && dmg > 0) {
                Integer prev = bossDamageBySeat.get(s);
                if (prev == null || dmg > prev) {
                    bossDamageBySeat.put(s, dmg);
                    changed = true;
                }
                anyDmg = true;
            }
        }
        if (anyDmg) {
            long prevSec = bossStartMs > 0 ? (bossLastMs - bossStartMs) / 1000L : -1L;
            if (bossStartMs == 0) {
                bossStartMs = now;
                changed = true;
            }
            bossLastMs = now;
            long curSec = (bossLastMs - bossStartMs) / 1000L;
            if (curSec != prevSec) changed = true;
        }
        return changed;
    }

    private static void mergeSpawns(List<StrongholdWireDecoder.SpawnPreview> previews) {
        if (previews == null || previews.isEmpty()) return;
        Map<Integer, Map<String, Integer>> batchByRound = new LinkedHashMap<>();
        for (StrongholdWireDecoder.SpawnPreview sp : previews) {
            if (sp.roundNumber < 1 || sp.roundNumber > 15 || sp.count <= 0) continue;
            Map<String, Integer> map = batchByRound.get(sp.roundNumber);
            if (map == null) {
                map = new LinkedHashMap<>();
                batchByRound.put(sp.roundNumber, map);
            }
            map.put(sp.actionIndex + "|" + sp.enemyId, sp.count);
        }
        for (Map.Entry<Integer, Map<String, Integer>> entry : batchByRound.entrySet()) {
            LinkedHashMap<String, Integer> agg = new LinkedHashMap<>();
            for (Map.Entry<String, Integer> item : entry.getValue().entrySet()) {
                int bar = item.getKey().indexOf('|');
                String eid = bar >= 0 ? item.getKey().substring(bar + 1) : item.getKey();
                Integer prev = agg.get(eid);
                agg.put(eid, (prev == null ? 0 : prev) + item.getValue());
            }
            spawnPlanByRound.put(entry.getKey(), agg);
        }
    }

    private static String resolveEnemyId(String explicitId, int instanceId, boolean isToken) {
        if (explicitId != null && !explicitId.isEmpty()) return explicitId;
        if (isToken) {
            String tok = StrongholdEnemyCatalog.resolveTokenEnemyId(instanceId);
            if (!tok.isEmpty()) return tok;
        }
        return "";
    }

    static synchronized int pickForecastRound() {
        int next = currentRound > 0 ? Math.min(15, currentRound + 1) : 1;
        if ("prep".equals(phase) || "special_prep".equals(phase)) {
            if (spawnPlanByRound.containsKey(currentRound)) return currentRound;
            if (spawnPlanByRound.containsKey(next)) return next;
        } else {
            if (spawnPlanByRound.containsKey(next)) return next;
            if (spawnPlanByRound.containsKey(currentRound)) return currentRound;
        }
        int best = 0;
        for (Integer r : spawnPlanByRound.keySet()) {
            if (r >= currentRound && (best == 0 || r < best)) best = r;
        }
        return best;
    }

    static synchronized List<EnemyCount> getSpawnList(int roundNo) {
        LinkedHashMap<String, Integer> map = spawnPlanByRound.get(roundNo);
        if (map == null || map.isEmpty()) return Collections.emptyList();
        List<EnemyCount> list = new ArrayList<>();
        for (Map.Entry<String, Integer> e : map.entrySet()) {
            list.add(new EnemyCount(e.getKey(), StrongholdEnemyCatalog.enemyName(e.getKey()), e.getValue()));
        }
        Collections.sort(list, (a, b) -> Integer.compare(b.count, a.count));
        return list;
    }

    static synchronized String formatSpawnSummary(int roundNo, int maxKinds) {
        List<EnemyCount> list = getSpawnList(roundNo);
        if (list.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < Math.min(maxKinds, list.size()); i++) {
            if (i > 0) sb.append(" · ");
            sb.append(list.get(i).name).append("×").append(list.get(i).count);
        }
        if (list.size() > maxKinds) sb.append(" 等").append(list.size()).append("种");
        return sb.toString();
    }

    static synchronized List<RoundWave> buildNextTwoWaves() {
        List<RoundWave> all = buildAllWaves();
        if (all.isEmpty()) return Collections.emptyList();
        int anchor = pickForecastRound();
        if (anchor <= 0) anchor = Math.max(1, currentRound);
        List<RoundWave> nextTwo = new ArrayList<>(2);
        for (RoundWave w : all) {
            if (w.round >= anchor) {
                nextTwo.add(w);
                if (nextTwo.size() >= 2) break;
            }
        }
        if (nextTwo.isEmpty() && !all.isEmpty()) {
            int start = Math.max(0, all.size() - 2);
            for (int i = start; i < all.size(); i++) nextTwo.add(all.get(i));
        }
        return nextTwo;
    }

    static synchronized List<BondStatus> getSeatBonds(int seat) {
        List<BondStatus> list = activeBondsBySeat.get(seat);
        return list != null ? new ArrayList<>(list) : Collections.<BondStatus>emptyList();
    }

    static synchronized List<RoundWave> buildAllWaves() {
        if (spawnPlanByRound.isEmpty()) return Collections.emptyList();
        List<Integer> rounds = new ArrayList<>(spawnPlanByRound.keySet());
        Collections.sort(rounds);
        List<RoundWave> waves = new ArrayList<>();
        for (Integer r : rounds) {
            List<EnemyCount> list = getSpawnList(r);
            if (!list.isEmpty()) waves.add(new RoundWave(r, list));
        }
        return waves;
    }

    private static String seatLabel(int seat) {
        String n = playerNames.get(seat);
        if (n != null && !n.isEmpty()) {
            return n.length() > 6 ? n.substring(0, 6) : n;
        }
        return seat + "P";
    }

    private static int seatHp(int seat) {
        Integer h = hpBySeat.get(seat);
        return h != null ? h : -1;
    }

    private static int seatShopLevel(int seat) {
        Integer lv = shopLevelBySeat.get(seat);
        return lv != null ? lv : 0;
    }

    /** 构造指定单回合（round > 0）或整局累计（round == 0）的 4 玩家漏/兜图表快照。 */
    static synchronized LeakSnapshot buildLeakSnapshot(int targetRound) {
        int[] leaked = new int[5];
        int[] assisted = new int[5];
        int[] covered = new int[5];
        int[] escaped = new int[5];
        LinkedHashMap<String, Integer> enemyCounts = new LinkedHashMap<>();

        if (targetRound > 0) {
            RoundLeakRecord rec = leaksByRound.get(targetRound);
            if (rec != null) {
                for (int s = 1; s <= 4; s++) {
                    leaked[s] = rec.leakedBySeat[s];
                    assisted[s] = rec.assistedBySeat[s];
                    covered[s] = rec.coveredForSeat[s];
                    escaped[s] = rec.helpSettled || !rec.helpEscapes.isEmpty() ? rec.escapedBySeat[s] : Math.max(0, rec.leakedBySeat[s] - rec.coveredForSeat[s]);
                }
                enemyCounts.putAll(rec.leakedEnemyIds);
            }
        } else {
            for (RoundLeakRecord rec : leaksByRound.values()) {
                for (int s = 1; s <= 4; s++) {
                    leaked[s] += rec.leakedBySeat[s];
                    assisted[s] += rec.assistedBySeat[s];
                    covered[s] += rec.coveredForSeat[s];
                    escaped[s] += rec.helpSettled || !rec.helpEscapes.isEmpty() ? rec.escapedBySeat[s] : Math.max(0, rec.leakedBySeat[s] - rec.coveredForSeat[s]);
                }
                for (Map.Entry<String, Integer> e : rec.leakedEnemyIds.entrySet()) {
                    Integer prev = enemyCounts.get(e.getKey());
                    enemyCounts.put(e.getKey(), (prev == null ? 0 : prev) + e.getValue());
                }
            }
        }

        int sumLeak = 0, sumAssist = 0, sumEsc = 0;
        List<SeatLeakRow> rows = new ArrayList<>();
        int effectiveSelf = selfSeat >= 1 && selfSeat <= 4 ? selfSeat : 1;
        for (int s = 1; s <= 4; s++) {
            sumLeak += leaked[s];
            sumAssist += assisted[s];
            sumEsc += escaped[s];
            rows.add(new SeatLeakRow(s, seatLabel(s), s == effectiveSelf, seatHp(s), seatShopLevel(s), leaked[s], assisted[s], covered[s], escaped[s], getSeatBonds(s)));
        }
        List<EnemyCount> enemies = new ArrayList<>();
        for (Map.Entry<String, Integer> e : enemyCounts.entrySet()) {
            enemies.add(new EnemyCount(e.getKey(), StrongholdEnemyCatalog.enemyName(e.getKey()), e.getValue()));
        }
        Collections.sort(enemies, (a, b) -> Integer.compare(b.count, a.count));
        return new LeakSnapshot(targetRound, sumLeak, sumAssist, sumEsc, rows, enemies);
    }

    static synchronized BossSnapshot buildBossSnapshot() {
        String resolvedId = EnemyPortraitAtlas.resolveBossEnemyId(bossIdRaw);
        String bName = !resolvedId.isEmpty() ? StrongholdEnemyCatalog.enemyName(resolvedId) : "终局首领";
        int teamDmg = 0;
        List<int[]> rawSeats = new ArrayList<>();
        Map<Integer, Integer> official = new HashMap<>();
        for (int i = 0; i < bossFrames.official.size(); i += 3)
            official.merge(bossFrames.official.get(i), bossFrames.official.get(i + 2), Integer::sum);
        for (int s = 1; s <= 4; s++) {
            int floor = (int)((long)bossMaxHp * bossMilestonePctBySeat.getOrDefault(s, 0) / 100);
            int observed = Math.max(official.getOrDefault(s, 0), bossFrames.uplink.getOrDefault(s, 0));
            int damage = Math.max(bossDamageBySeat.getOrDefault(s, observed), floor);
            teamDmg = (int)Math.min(Integer.MAX_VALUE, (long)teamDmg + damage);
            rawSeats.add(new int[] {s, damage});
        }
        long elapsedMs = (bossStartMs > 0 && bossLastMs >= bossStartMs) ? (bossLastMs - bossStartMs) : 0;
        int elapsedSec = bossFrames.maxStepSeq > 0 ? Math.max(1, (int) Math.round(bossFrames.maxStepSeq * 0.1))
            : Math.max(1, (int) Math.round(elapsedMs / 1000.0));
        int attributed = teamDmg;
        if (bossFrames.liveHp != null && bossMaxHp > 0) teamDmg = bossMaxHp - bossFrames.liveHp;
        if (bossDefeated && bossMaxHp > 0) teamDmg = Math.max(teamDmg, bossMaxHp);
        int teamDps = teamDmg > 0 ? Math.round((float) teamDmg / elapsedSec) : 0;

        int effMaxHp = bossMaxHp;
        int effectiveBossHp = bossDefeated ? 0 : bossFrames.liveHp != null ? bossFrames.liveHp : bossHp;
        if (!bossDefeated && bossFrames.liveHp == null && effMaxHp > 0 && teamDmg > 0 && bossHp >= effMaxHp)
            effectiveBossHp = Math.max(0, effMaxHp - teamDmg);
        int hpPct = bossDefeated ? 0 : (effMaxHp > 0 && effectiveBossHp >= 0)
            ? Math.max(0, Math.min(100, Math.round(effectiveBossHp * 100f / effMaxHp))) : -1;

        int effectiveSelf = selfSeat >= 1 && selfSeat <= 4 ? selfSeat : 1;
        Collections.sort(rawSeats, (a, b) -> {
            int c = Integer.compare(b[1], a[1]);
            return c != 0 ? c : Integer.compare(a[0], b[0]);
        });
        List<BossPlayerRow> players = new ArrayList<>();
        for (int i = 0; i < rawSeats.size(); i++) {
            int s = rawSeats.get(i)[0];
            int d = rawSeats.get(i)[1];
            int dps = d > 0 ? Math.round((float) d / elapsedSec) : 0;
            int bossHpPct = effMaxHp > 0 ? (int)Math.min(100, Math.max(0, Math.floor(((float)d / (float)effMaxHp) * 100.0f))) : 0;
            bossHpPct = Math.max(bossHpPct, bossMilestonePctBySeat.getOrDefault(s, 0));
            int share = effMaxHp > 0 ? bossHpPct : attributed > 0 ? (int)((long)d * 100 / attributed) : 0;
            boolean lowerBound = !bossDamageBySeat.containsKey(s) && !bossFrames.uplink.containsKey(s)
                && (official.containsKey(s) || bossMilestonePctBySeat.containsKey(s));
            players.add(new BossPlayerRow(i + 1, s, seatLabel(s), s == effectiveSelf, d, dps, bossHpPct, share, lowerBound));
        }
        return new BossSnapshot(resolvedId, bName, effectiveBossHp, effMaxHp, hpPct, teamDmg, teamDps, elapsedSec, players);
    }

    static synchronized String formatLeakSummary() {
        int r = currentRound > 0 ? currentRound : 1;
        LeakSnapshot snap = buildLeakSnapshot(r);
        if (snap.totalLeaks == 0 && snap.totalAssisted == 0 && snap.totalEscaped == 0) return "";
        StringBuilder sb = new StringBuilder();
        sb.append("总漏 ").append(snap.totalLeaks).append(" · 兜 ").append(snap.totalAssisted);
        if (snap.totalEscaped > 0) sb.append(" · 逃 ").append(snap.totalEscaped);
        return sb.toString();
    }

    static synchronized TelemetrySnapshot buildTelemetrySnapshot() {
        int fcRound = pickForecastRound();
        List<EnemyCount> fcList = fcRound > 0 ? getSpawnList(fcRound) : Collections.<EnemyCount>emptyList();
        List<RoundWave> nextTwo = buildNextTwoWaves();
        List<RoundWave> allWaves = buildAllWaves();
        int curR = currentRound > 0 ? currentRound : 1;
        LeakSnapshot curLeak = buildLeakSnapshot(curR);
        LeakSnapshot cumLeak = buildLeakSnapshot(0);
        boolean activeHasLeaks = curLeak.totalLeaks > 0 || curLeak.totalEscaped > 0 || "assist".equals(phase);
        int myHp = selfSeat >= 1 && selfSeat <= 4 ? seatHp(selfSeat) : seatHp(1);
        return new TelemetrySnapshot(
            running, currentRound, phase, selfSeat, myHp, bansConfirmed ? bannedCovenants.size() : -1,
            fcRound, fcList, nextTwo, allWaves, activeHasLeaks, cumLeak, curLeak, buildBossSnapshot(),
            getRecentLogs(12)
        );
    }

    private static void pushToOverlay() {
        TelemetrySnapshot snap = buildTelemetrySnapshot();
        LanHostServer.onCaptureUpdated();
        try {
            OverlayService.updateTelemetrySnapshot(snap);
        } catch (Throwable ignored) {}
    }

    private static JSONObject seatValues(Map<Integer, Integer> values) throws org.json.JSONException {
        JSONObject obj = new JSONObject();
        for (Map.Entry<Integer, Integer> e : values.entrySet()) obj.put(String.valueOf(e.getKey()), e.getValue());
        return obj;
    }

    private static JSONObject bossReport() {
        try {
            JSONObject row = new JSONObject(), coverage = new JSONObject();
            boolean hidden = bossRoundNumber == 15;
            Map<Integer, List<Integer>> groups = bossGroups.get(hidden);
            Set<Integer> uplinkSeats = bossFrames.uplink.keySet();
            List<Integer> steps = new ArrayList<>(bossFrames.observedStepSeqs);
            Collections.sort(steps);
            double continuity = 0;
            if (!steps.isEmpty() && bossFrames.maxStepSeq > 0) {
                int last = Math.max(bossFrames.maxStepSeq, steps.get(steps.size() - 1));
                int prefix = steps.get(0) > 30 ? steps.get(0) - 1 : 0;
                int gaps = 0;
                for (int i = 1; i < steps.size(); i++) {
                    int delta = steps.get(i) - steps.get(i - 1);
                    if (delta > 30) gaps += delta - 1;
                }
                continuity = Math.max(0.0, (last - Math.max(prefix, gaps)) / (double)last);
            }
            JSONArray official = new JSONArray();
            for (int i = 0; i < bossFrames.official.size(); i += 3) {
                official.put(new JSONObject().put("player", bossFrames.official.get(i))
                    .put("identifier", bossFrames.official.get(i + 1)).put("damage", bossFrames.official.get(i + 2)));
            }
            for (Map.Entry<Integer, Set<Integer>> e : bossFrames.acks.entrySet()) {
                if (e.getValue().isEmpty()) continue;
                int matched = 0;
                for (int seq : e.getValue()) if (bossFrames.uplinkSeqs.contains(seq)) matched++;
                List<Integer> seats = groups == null ? null : groups.get(e.getKey());
                boolean local;
                if (seats == null || seats.isEmpty()) local = bossFrames.acks.size() == 1 && !uplinkSeats.isEmpty();
                else if (selfSeat >= 1 && selfSeat <= 4) local = seats.contains(selfSeat);
                else local = !uplinkSeats.isEmpty() && seats.containsAll(uplinkSeats);
                coverage.put(String.valueOf(e.getKey()), local ? Math.round(matched * continuity * 10000 / e.getValue().size()) / 10000.0 : 0.0);
            }
            if (groups != null) {
                JSONArray sizes = new JSONArray();
                for (Map.Entry<Integer, List<Integer>> e : groups.entrySet())
                    sizes.put(new JSONObject().put("group", e.getKey()).put("players", e.getValue().size()).put("seats", new JSONArray(e.getValue())));
                row.put("boss_plan", new JSONObject().put("hidden", hidden).put("group_sizes", sizes));
            }
            Integer live = bossDefeated ? Integer.valueOf(0) : bossFrames.liveHp;
            return row.put("boss_hp", bossMaxHp > 0 ? bossMaxHp : JSONObject.NULL)
                .put("boss_live_hp", live == null ? JSONObject.NULL : live)
                .put("boss_dealt_hp", live != null && bossMaxHp > 0 ? Math.max(0, bossMaxHp - live) : JSONObject.NULL)
                .put("boss_countdown_sec", bossFrames.countdown == null ? JSONObject.NULL : bossFrames.countdown)
                .put("boss_cleared_enemies", bossFrames.cleared == null ? JSONObject.NULL : bossFrames.cleared)
                .put("boss_duration", bossFrames.maxStepSeq > 0 ? Math.max(1.0, Math.round(bossFrames.maxStepSeq * 10.0) / 100.0) : buildBossSnapshot().elapsedSec)
                .put("boss_damage", seatValues(bossDamageBySeat)).put("boss_percent", seatValues(bossMilestonePctBySeat))
                .put("boss_official", official).put("boss_uplink", seatValues(bossFrames.uplink))
                .put("boss_group_coverage", coverage).put("boss_ended", bossDefeated || currentRound > bossRoundNumber || "settle".equals(phase) || "end".equals(phase));
        } catch (org.json.JSONException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static JSONObject boardLineups() throws org.json.JSONException {
        JSONObject out = new JSONObject();
        for (Map.Entry<Integer, Map<Integer, Integer>> seat : pieceIds.entrySet()) {
            JSONArray field = new JSONArray(), bench = new JSONArray();
            Map<Integer, Integer> board = positions.getOrDefault(seat.getKey(), Collections.emptyMap());
            RoundLeakRecord stats = seat.getKey() == selfSeat ? leaksByRound.get(currentRound) : null;
            for (Map.Entry<Integer, Integer> piece : seat.getValue().entrySet()) {
                int inst = piece.getKey(), id = piece.getValue(), pos = board.getOrDefault(inst, -1);
                JSONObject unit = new JSONObject().put("inst_id", inst).put("identifier", id).put("position", pos)
                    .put("char_id", StrongholdEnemyCatalog.charIdForIdent(id)).put("name", StrongholdEnemyCatalog.nameForIdent(id));
                if (stats != null && pos >= 0) {
                    int[] status = stats.charStatus.get(inst), info = stats.charInfo.get(inst);
                    if (status != null) unit.put("hp_pct", status[0]).put("sp_pct", status[1]).put("respawn_pct", status[2]);
                    if (info != null) unit.put("final_atk", info[0]).put("final_atk_speed", info[1]);
                }
                (pos >= 0 ? field : bench).put(unit);
            }
            out.put(String.valueOf(seat.getKey()), new JSONObject().put("deployed", field).put("field", field)
                .put("bench", bench).put("piece_count", field.length() + bench.length()).put("deployed_count", field.length()));
        }
        return out;
    }

    static synchronized String json() {
        try {
            TelemetrySnapshot snap = buildTelemetrySnapshot();
            JSONObject obj = new JSONObject();
            obj.put("running", running);
            obj.put("status", status);
            obj.put("message", message);
            obj.put("packets", packetCount);
            obj.put("messages", messageCount);
            obj.put("matchSerial", matchSerial);
            obj.put("round", currentRound);
            obj.put("phase", phase);
            obj.put("selfSeat", selfSeat);
            obj.put("selfHp", snap.selfHp);
            obj.put("bossHp", snap.boss.bossHp);
            obj.put("bossTotalDamage", snap.boss.teamDamage);
            obj.put("bansConfirmed", bansConfirmed);
            obj.put("bannedCovenants", new JSONArray(bannedCovenants));
            obj.put("forecastRound", snap.forecastRound);
            JSONArray fcArr = new JSONArray();
            for (EnemyCount ec : snap.forecastEnemies) {
                fcArr.put(new JSONObject().put("id", ec.enemyId).put("name", ec.name).put("count", ec.count));
            }
            obj.put("forecastEnemies", fcArr);
            obj.put("forecastText", snap.forecastRound > 0 ? formatSpawnSummary(snap.forecastRound, 5) : "");
            JSONArray nextTwoArr = new JSONArray();
            for (RoundWave w : snap.nextTwoWaves) {
                JSONArray we = new JSONArray();
                for (EnemyCount ec : w.enemies) {
                    we.put(new JSONObject().put("id", ec.enemyId).put("name", ec.name).put("count", ec.count));
                }
                nextTwoArr.put(new JSONObject().put("round", w.round).put("enemies", we));
            }
            obj.put("nextTwoWaves", nextTwoArr);
            JSONArray wavesArr = new JSONArray();
            for (RoundWave w : snap.allWaves) {
                JSONArray we = new JSONArray();
                for (EnemyCount ec : w.enemies) {
                    we.put(new JSONObject().put("id", ec.enemyId).put("name", ec.name).put("count", ec.count));
                }
                wavesArr.put(new JSONObject().put("round", w.round).put("enemies", we));
            }
            obj.put("allWaves", wavesArr);
            JSONObject tiers = new JSONObject();
            for (Map.Entry<Integer, Integer> e : shopLevelBySeat.entrySet()) {
                tiers.put(String.valueOf(e.getKey()), e.getValue());
            }
            obj.put("shopLevels", tiers);
            obj.put("streaks", seatValues(streakBySeat));
            obj.put("lineups", boardLineups());
            JSONObject bossReports = new JSONObject();
            for (Map.Entry<Integer, JSONObject> e : previousBossReports.entrySet()) bossReports.put(String.valueOf(e.getKey()), e.getValue());
            if (bossRoundNumber > 0) bossReports.put(String.valueOf(bossRoundNumber), bossReport());
            obj.put("bossRounds", bossReports);
            obj.put("defeatedBossRounds", new JSONArray(defeatedBossRounds));

            // 4 席累计双轨态势 + 实时已激活盟约（供安卓 Lite 战报仪直读）
            JSONArray seatsArr = new JSONArray();
            for (SeatLeakRow sr : snap.cumulativeLeak.seats) {
                JSONArray bArr = new JSONArray();
                for (BondStatus bs : sr.bonds) {
                    bArr.put(new JSONObject()
                        .put("name", bs.name)
                        .put("count", bs.count)
                        .put("threshold", bs.threshold)
                        .put("active", bs.active));
                }
                seatsArr.put(new JSONObject()
                    .put("seat", sr.seat)
                    .put("name", sr.name)
                    .put("isSelf", sr.isSelf)
                    .put("hp", sr.hp)
                    .put("shopLevel", sr.shopLevel)
                    .put("leaked", sr.leaked)
                    .put("assisted", sr.assisted)
                    .put("covered", sr.covered)
                    .put("escaped", sr.escaped)
                    .put("bonds", bArr));
            }
            obj.put("seats", seatsArr);

            // 按回合 4 人漏兜矩阵（供 Lite 回合矩阵页直读）
            JSONArray roundsArr = new JSONArray();
            List<Integer> roundKeys = new ArrayList<>(leaksByRound.keySet());
            Collections.sort(roundKeys);
            for (int r : roundKeys) {
                LeakSnapshot rs = buildLeakSnapshot(r);
                JSONArray rSeats = new JSONArray();
                for (SeatLeakRow sr : rs.seats) {
                    rSeats.put(new JSONObject()
                        .put("seat", sr.seat)
                        .put("leaked", sr.leaked)
                        .put("assisted", sr.assisted)
                        .put("covered", sr.covered)
                        .put("escaped", sr.escaped));
                }
                JSONArray rEnemies = new JSONArray();
                for (EnemyCount ec : rs.enemies) {
                    rEnemies.put(new JSONObject().put("id", ec.enemyId).put("name", ec.name).put("count", ec.count));
                }
                roundsArr.put(new JSONObject()
                    .put("self_kills_by_operator", killsByOperator(leaksByRound.get(r)))
                    .put("round", r)
                    .put("totalLeaks", rs.totalLeaks)
                    .put("totalAssisted", rs.totalAssisted)
                    .put("totalEscaped", rs.totalEscaped)
                    .put("seats", rSeats)
                    .put("enemies", rEnemies));
            }
            obj.put("rounds", roundsArr);

            // Boss MMO 排行榜快照
            JSONObject bossObj = new JSONObject();
            bossObj.put("enemyId", snap.boss.bossEnemyId);
            bossObj.put("name", snap.boss.bossName);
            bossObj.put("hp", snap.boss.bossHp);
            bossObj.put("maxHp", snap.boss.bossMaxHp);
            bossObj.put("hpPct", snap.boss.hpPct);
            bossObj.put("teamDamage", snap.boss.teamDamage);
            bossObj.put("teamDps", snap.boss.teamDps);
            bossObj.put("elapsedSec", snap.boss.elapsedSec);
            JSONArray bpArr = new JSONArray();
            for (BossPlayerRow bp : snap.boss.players) {
                bpArr.put(new JSONObject()
                    .put("rank", bp.rank)
                    .put("seat", bp.seat)
                    .put("name", bp.name)
                    .put("isSelf", bp.isSelf)
                    .put("damage", bp.damage)
                    .put("dps", bp.dps)
                    .put("bossHpPct", bp.bossHpPct)
                    .put("sharePct", bp.sharePct));
            }
            bossObj.put("players", bpArr);
            obj.put("boss", bossObj);

            // 去重实时事件流水 Logs（最新 80 条，倒序）
            obj.put("logSeq", logSeq);
            JSONArray logsArr = new JSONArray();
            for (EventLogEntry le : getRecentLogs(80)) {
                logsArr.put(new JSONObject()
                    .put("seq", le.seq)
                    .put("ts", le.tsMs)
                    .put("round", le.round)
                    .put("kind", le.kind)
                    .put("actorSeat", le.actorSeat)
                    .put("actorName", le.actorName)
                    .put("targetSeat", le.targetSeat)
                    .put("targetName", le.targetName)
                    .put("enemyId", le.enemyId)
                    .put("enemyName", le.enemyName)
                    .put("count", le.count)
                    .put("detail", le.detail));
            }
            obj.put("logs", logsArr);

            JSONObject leak = new JSONObject();
            leak.put("round", snap.currentRoundLeak.round);
            leak.put("totalLeaks", snap.currentRoundLeak.totalLeaks);
            leak.put("assistKills", snap.currentRoundLeak.totalAssisted);
            leak.put("uncoveredLeaks", snap.currentRoundLeak.totalEscaped);
            leak.put("cumLeaks", snap.cumulativeLeak.totalLeaks);
            leak.put("cumAssisted", snap.cumulativeLeak.totalAssisted);
            leak.put("cumEscaped", snap.cumulativeLeak.totalEscaped);
            leak.put("summary", formatLeakSummary());
            JSONArray leakList = new JSONArray();
            for (EnemyCount ec : snap.currentRoundLeak.enemies) {
                leakList.put(new JSONObject().put("id", ec.enemyId).put("name", ec.name).put("count", ec.count));
            }
            leak.put("enemies", leakList);
            obj.put("leak", leak);
            obj.put("updatedAt", lastUpdateAt);
            return obj.toString();
        } catch (Exception ignored) {
            return "{\"running\":false,\"status\":\"error\"}";
        }
    }
}
