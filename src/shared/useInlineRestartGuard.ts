// 青逝痕 Tenkinoko 制作
import { useCallback, useEffect, useRef, useState } from 'react';

export interface RestartGuardContext {
  round?: number | null;
  hasSelectedComp?: boolean;
  hasBans?: boolean;
  hasOwned?: boolean;
  isLiveMatch?: boolean;
}

/**
 * 判断「重新开局」是否需要轻量化原地二次确认：
 * - 空闲或第 1 回合且尚未进行干员打卡时，允许一键直达重开；
 * - 对局已推进至 R2+ 或已有核心干员打卡记录时，启用 2.4 秒原地确认防误触（不弹抢焦系统弹窗）。
 */
export function shouldConfirmRestart(ctx: RestartGuardContext): boolean {
  const round = typeof ctx.round === 'number' && Number.isFinite(ctx.round) ? ctx.round : 0;
  if (round >= 2) return true;
  if (ctx.hasOwned) return true;
  if (ctx.isLiveMatch && round >= 2) return true;
  return false;
}

export interface UseInlineRestartGuardOptions {
  needsConfirm: boolean;
  confirmWindowMs?: number;
  onRestart: () => void;
}

export interface InlineRestartGuardState {
  armed: boolean;
  trigger: () => void;
  cancel: () => void;
}

export function useInlineRestartGuard({
  needsConfirm,
  confirmWindowMs = 2400,
  onRestart,
}: UseInlineRestartGuardOptions): InlineRestartGuardState {
  const [armed, setArmed] = useState(false);
  const timerRef = useRef<number | null>(null);
  const onRestartRef = useRef(onRestart);
  onRestartRef.current = onRestart;

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setArmed(false);
  }, []);

  useEffect(() => {
    if (!needsConfirm && armed) {
      cancel();
    }
  }, [armed, cancel, needsConfirm]);

  useEffect(() => () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const trigger = useCallback(() => {
    if (!needsConfirm) {
      cancel();
      onRestartRef.current();
      return;
    }
    if (armed) {
      cancel();
      onRestartRef.current();
      return;
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    setArmed(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setArmed(false);
    }, Math.max(800, confirmWindowMs));
  }, [armed, cancel, confirmWindowMs, needsConfirm]);

  return { armed, trigger, cancel };
}
