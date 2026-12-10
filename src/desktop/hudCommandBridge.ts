// 青逝痕 Tenkinoko 制作
import type { HudOverlayAction, HudOverlayBridge } from './battleReports';

export const HUD_CMD_NEW_MATCH_SENTINEL = '__prts_cmd__:new-match';
export const HUD_CMD_STORAGE_KEY = 'prts:hud-command-bridge:v1';

export function isHudNewMatchAction(action: HudOverlayAction | null | undefined): boolean {
  if (!action || typeof action !== 'object') return false;
  if (action.type === 'new-match') return true;
  if (action.type === 'select-comp' && typeof action.compId === 'string' && action.compId.trim() === HUD_CMD_NEW_MATCH_SENTINEL) {
    return true;
  }
  return false;
}

/**
 * 从 HUD 悬浮窗向主窗口发送「重新开局」指令（零抢焦点）：
 * 1. 优先走原生 `new-match` 动作白名单；
 * 2. 若当前运行在已发行的 3.1.2 旧底壳上返回 `{ ok: false }`，自动平滑回退到已放行的
 *    `select-comp` 哨兵载荷 + localStorage 同步事件，确保 3.1.2 纯前端热更即刻可用。
 */
export async function dispatchHudNewMatch(hudApi?: Pick<HudOverlayBridge, 'dispatchAction'> | null): Promise<boolean> {
  let delivered = false;
  if (hudApi?.dispatchAction) {
    try {
      const res = await hudApi.dispatchAction({ type: 'new-match' });
      if (res && res.ok) delivered = true;
    } catch {
      // ignore and fall back below
    }
    if (!delivered) {
      try {
        const res = await hudApi.dispatchAction({ type: 'select-comp', compId: HUD_CMD_NEW_MATCH_SENTINEL });
        if (res && res.ok) delivered = true;
      } catch {
        // ignore and fall back to storage bridge
      }
    }
  }
  if (!delivered) {
    try {
      localStorage.setItem(HUD_CMD_STORAGE_KEY, JSON.stringify({ type: 'new-match', ts: Date.now() }));
      delivered = true;
    } catch {
      // ignore storage errors
    }
  }
  return delivered;
}
