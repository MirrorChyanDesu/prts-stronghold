// 青逝痕 Tenkinoko 制作
// Automatic background settled-match anonymous telemetry hook (default ON, zero popups).

import { useEffect, useRef } from 'react';
import type { MobileCaptureState } from '../mobile/MobileCapturePanel';
import { recordStorageId, type ReportRecord, type ReportRecords } from './battleReports';
import {
  buildAnonymousMetaPayloadFromMobileCapture,
  buildAnonymousMetaPayloadFromRecord,
  hasMetaMatchSubmitted,
  isMetaTelemetryEnabled,
  isReportTerminalForMeta,
  sendAnonymousMetaPayloadOnce,
} from './metaTelemetryReporter';

const LIVE_TERMINAL_SETTLE_DELAY_MS = 2500;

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

  useEffect(() => {
    return () => {
      if (terminalTimerRef.current) {
        window.clearTimeout(terminalTimerRef.current.timer);
        terminalTimerRef.current = null;
      }
    };
  }, []);
}

export function useMobileMetaTelemetryReporter(
  capture: MobileCaptureState | null | undefined,
  disabled = false,
): void {
  const prevMatchRef = useRef<{ serial: number; startedAt: number; cap: MobileCaptureState } | null>(null);
  const inFlightKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (disabled || !capture || !isMetaTelemetryEnabled()) return;
    const prev = prevMatchRef.current;
    const serial = capture.matchSerial;

    const trySubmit = (targetCap: MobileCaptureState, startedAt: number) => {
      const key = `mobile:${targetCap.matchSerial}:${Math.trunc(startedAt / 60_000)}`;
      if (inFlightKeysRef.current.has(key) || hasMetaMatchSubmitted(key)) return;
      inFlightKeysRef.current.add(key);
      void buildAnonymousMetaPayloadFromMobileCapture(targetCap, startedAt)
        .then(payload => {
          if (!payload) return;
          return sendAnonymousMetaPayloadOnce(key, payload);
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

    const bossDefeated = Boolean(capture.boss && capture.boss.maxHp > 0 && capture.boss.hp <= 0);
    const selfDead = capture.selfHp <= 0 && capture.round >= 3;
    if ((capture.round >= 15 && bossDefeated) || selfDead) {
      trySubmit(capture, startedAt);
    }
  }, [capture, disabled]);
}
