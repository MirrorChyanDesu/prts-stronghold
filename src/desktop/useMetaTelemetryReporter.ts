// 青逝痕 Tenkinoko 制作
// Automatic background settled-match & local-history anonymous telemetry hook (default ON, zero popups).

import { useEffect, useRef } from 'react';
import type { MobileCaptureState } from '../mobile/MobileCapturePanel';
import { recordStorageId, type ReportRecord, type ReportRecords } from './battleReports';
import {
  buildAnonymousMetaPayloadFromMobileCapture,
  buildAnonymousMetaPayloadFromRecord,
  enqueuePendingMobileMeta,
  flushPendingMobileMetaQueue,
  getRemainingBackfillDailyQuota,
  hasMetaMatchSubmitted,
  isMetaTelemetryEnabled,
  isMobileCaptureTerminalForMeta,
  isReportTerminalForMeta,
  META_BACKFILL_INITIAL_DELAY_JITTER_MS,
  META_BACKFILL_INITIAL_DELAY_MIN_MS,
  META_BACKFILL_MAX_PER_SESSION,
  removePendingMobileMeta,
  runLocalHistoryMetaBackfill,
  selectLocalRecordsForMetaBackfill,
  sendAnonymousMetaPayloadDetailed,
  sendAnonymousMetaPayloadOnce,
} from './metaTelemetryReporter';

const LIVE_TERMINAL_SETTLE_DELAY_MS = 2500;
const SUBSEQUENT_BACKFILL_DELAY_MS = 1500;

function computeStartupBackfillDelayMs(): number {
  return META_BACKFILL_INITIAL_DELAY_MIN_MS + Math.floor(Math.random() * META_BACKFILL_INITIAL_DELAY_JITTER_MS);
}

export function useMetaTelemetryReporter({
  records,
  disabled = false,
}: {
  records: ReportRecords;
  disabled?: boolean;
}): void {
  const liveSeenThisSessionRef = useRef<Set<string>>(new Set());
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const terminalTimerRef = useRef<{ key: string; timer: number } | null>(null);
  const latestLiveRef = useRef<ReportRecord | undefined>(records.live);
  latestLiveRef.current = records.live;
  const latestHistoryRef = useRef<ReportRecord[]>(records.history);
  latestHistoryRef.current = records.history;

  const backfillRunningRef = useRef(false);
  const backfillStartedOnceRef = useRef(false);
  const backfillStoppedSessionRef = useRef(false);
  const backfillRemainingSessionRef = useRef(META_BACKFILL_MAX_PER_SESSION);
  const backfillAttemptedKeysRef = useRef<Set<string>>(new Set());
  const backfillStartTimerRef = useRef<number | null>(null);
  const backfillAbortRef = useRef<AbortController | null>(null);

  const dispatchRecord = (entry: ReportRecord) => {
    if (disabled || !isMetaTelemetryEnabled()) return;
    if (entry.key.startsWith('demo:')) return;
    const key = recordStorageId(entry);
    if (!key || inFlightKeysRef.current.has(key) || hasMetaMatchSubmitted(key)) return;
    inFlightKeysRef.current.add(key);
    void buildAnonymousMetaPayloadFromRecord(entry)
      .then(payload => {
        if (!payload) return;
        return sendAnonymousMetaPayloadOnce(key, payload);
      })
      .catch(() => {})
      .finally(() => {
        inFlightKeysRef.current.delete(key);
      });
  };

  // 1. Track live matches seen in this session and trigger debounced upload once terminal
  useEffect(() => {
    if (disabled || !records.live || records.live.key.startsWith('demo:')) return;
    const liveKey = recordStorageId(records.live);
    if (!liveKey) return;
    liveSeenThisSessionRef.current.add(liveKey);

    if (hasMetaMatchSubmitted(liveKey) || inFlightKeysRef.current.has(liveKey)) return;
    if (!isReportTerminalForMeta(records.live.report)) return;

    if (terminalTimerRef.current?.key === liveKey) return;
    if (terminalTimerRef.current) {
      window.clearTimeout(terminalTimerRef.current.timer);
      terminalTimerRef.current = null;
    }

    const timer = window.setTimeout(() => {
      terminalTimerRef.current = null;
      const cur = latestLiveRef.current;
      if (!cur || recordStorageId(cur) !== liveKey) return;
      dispatchRecord(cur);
    }, LIVE_TERMINAL_SETTLE_DELAY_MS);
    terminalTimerRef.current = { key: liveKey, timer };
  }, [disabled, records.live]);

  // 2. When any session live match archives into history (e.g. R14 finish -> exit to lobby), submit immediately
  useEffect(() => {
    if (disabled || !isMetaTelemetryEnabled()) return;
    for (const item of records.history) {
      if (item.key.startsWith('demo:')) continue;
      const key = recordStorageId(item);
      if (!key || !liveSeenThisSessionRef.current.has(key)) continue;
      if (hasMetaMatchSubmitted(key) || inFlightKeysRef.current.has(key)) continue;
      if (terminalTimerRef.current?.key === key) {
        window.clearTimeout(terminalTimerRef.current.timer);
        terminalTimerRef.current = null;
      }
      dispatchRecord(item);
    }
  }, [disabled, records.history]);

  // 3. Startup / directory-reload local history backfill (recent 7d, active sequence, paced & capped)
  useEffect(() => {
    if (disabled) {
      if (backfillStartTimerRef.current !== null) {
        window.clearTimeout(backfillStartTimerRef.current);
        backfillStartTimerRef.current = null;
      }
      backfillAbortRef.current?.abort();
      backfillAbortRef.current = null;
      return;
    }
    if (!isMetaTelemetryEnabled()) return;
    if (backfillStoppedSessionRef.current || backfillRunningRef.current || backfillStartTimerRef.current !== null) {
      return;
    }
    if (backfillRemainingSessionRef.current <= 0 || records.history.length === 0) return;
    if (getRemainingBackfillDailyQuota() <= 0) {
      backfillStoppedSessionRef.current = true;
      return;
    }

    const buildExcludeKeys = (): Set<string> => {
      const s = new Set<string>();
      for (const k of inFlightKeysRef.current) s.add(k);
      for (const k of liveSeenThisSessionRef.current) s.add(k);
      const live = latestLiveRef.current;
      if (live && !live.key.startsWith('demo:')) {
        const lk = recordStorageId(live);
        if (lk) s.add(lk);
      }
      return s;
    };

    const probeExclude = buildExcludeKeys();
    for (const k of backfillAttemptedKeysRef.current) probeExclude.add(k);
    const hasPending = selectLocalRecordsForMetaBackfill(records.history, {
      excludeKeys: probeExclude,
      maxCount: 1,
    }).length > 0;
    if (!hasPending) return;

    const delayMs = backfillStartedOnceRef.current
      ? SUBSEQUENT_BACKFILL_DELAY_MS
      : computeStartupBackfillDelayMs();

    backfillStartTimerRef.current = window.setTimeout(() => {
      backfillStartTimerRef.current = null;
      if (backfillStoppedSessionRef.current || backfillRunningRef.current || !isMetaTelemetryEnabled()) {
        return;
      }
      backfillStartedOnceRef.current = true;
      backfillRunningRef.current = true;
      const controller = new AbortController();
      backfillAbortRef.current = controller;

      void runLocalHistoryMetaBackfill({
        getHistory: () => latestHistoryRef.current,
        getExcludeKeys: buildExcludeKeys,
        onKeyStart: key => { inFlightKeysRef.current.add(key); },
        onKeyDone: key => { inFlightKeysRef.current.delete(key); },
        maxPerSession: backfillRemainingSessionRef.current,
        attemptedKeys: backfillAttemptedKeysRef.current,
        signal: controller.signal,
      })
        .then(summary => {
          const consumed = summary.submitted + summary.duplicate + summary.ignored + summary.invalid;
          backfillRemainingSessionRef.current = Math.max(0, backfillRemainingSessionRef.current - consumed);
          if (summary.stoppedReason !== 'completed' && summary.stoppedReason !== 'aborted') {
            backfillStoppedSessionRef.current = true;
          }
        })
        .catch(() => {})
        .finally(() => {
          backfillRunningRef.current = false;
          if (backfillAbortRef.current === controller) {
            backfillAbortRef.current = null;
          }
        });
    }, delayMs);
  }, [disabled, records.history]);

  useEffect(() => {
    return () => {
      if (terminalTimerRef.current) {
        window.clearTimeout(terminalTimerRef.current.timer);
        terminalTimerRef.current = null;
      }
      if (backfillStartTimerRef.current !== null) {
        window.clearTimeout(backfillStartTimerRef.current);
        backfillStartTimerRef.current = null;
      }
      backfillAbortRef.current?.abort();
      backfillAbortRef.current = null;
    };
  }, []);
}

export function useMobileMetaTelemetryReporter(
  capture: MobileCaptureState | null | undefined,
  disabled = false,
): void {
  const prevMatchRef = useRef<{ serial: number; startedAt: number; cap: MobileCaptureState } | null>(null);
  const inFlightKeysRef = useRef<Set<string>>(new Set());

  // 1. On startup, flush any locally persisted anonymous pending matches from previous offline/throttled sessions
  useEffect(() => {
    if (disabled || !isMetaTelemetryEnabled()) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void flushPendingMobileMetaQueue({ signal: controller.signal }).catch(() => {});
    }, computeStartupBackfillDelayMs());
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [disabled]);

  // 2. Live mobile capture settlement reporting (with offline local pending queue fallback)
  useEffect(() => {
    if (disabled || !capture || !isMetaTelemetryEnabled()) return;
    const prev = prevMatchRef.current;
    const serial = capture.matchSerial;

    const trySubmit = (targetCap: MobileCaptureState, startedAt: number) => {
      const key = `mobile:${targetCap.matchSerial}:${Math.trunc(startedAt / 60_000)}`;
      if (inFlightKeysRef.current.has(key) || hasMetaMatchSubmitted(key)) return;
      inFlightKeysRef.current.add(key);
      void buildAnonymousMetaPayloadFromMobileCapture(targetCap, startedAt)
        .then(async payload => {
          if (!payload) return;
          const outcome = await sendAnonymousMetaPayloadDetailed(key, payload);
          if (outcome === 'network_error' || outcome === 'rate_limited' || outcome === 'throttled') {
            enqueuePendingMobileMeta(key, payload);
          } else {
            removePendingMobileMeta(key);
          }
        })
        .catch(() => {})
        .finally(() => {
          inFlightKeysRef.current.delete(key);
        });
    };

    if (prev && prev.serial !== serial && prev.cap.round >= 3) {
      trySubmit(prev.cap, prev.startedAt);
    }

    const startedAt = prev && prev.serial === serial
      ? prev.startedAt
      : (capture.updatedAt > 0 ? capture.updatedAt : Date.now());
    prevMatchRef.current = { serial, startedAt, cap: capture };

    if (isMobileCaptureTerminalForMeta(capture)) {
      trySubmit(capture, startedAt);
    }
  }, [capture, disabled]);
}
