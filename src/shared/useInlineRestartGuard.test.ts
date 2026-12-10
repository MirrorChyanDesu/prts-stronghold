// 青逝痕 Tenkinoko 制作
import assert from 'node:assert/strict';
import test from 'node:test';
import { shouldConfirmRestart } from './useInlineRestartGuard';
import { dispatchHudNewMatch, HUD_CMD_NEW_MATCH_SENTINEL, isHudNewMatchAction } from '../desktop/hudCommandBridge';

test('shouldConfirmRestart allows 1-click restart when idle or R1 without owned progress', () => {
  assert.equal(shouldConfirmRestart({ round: 0, hasOwned: false, hasBans: false }), false);
  assert.equal(shouldConfirmRestart({ round: 1, hasOwned: false, hasBans: true, hasSelectedComp: true }), false);
  assert.equal(shouldConfirmRestart({ round: null, hasOwned: false }), false);
});

test('shouldConfirmRestart arms 2-step inline confirm at R2+ or once operators are checked off', () => {
  assert.equal(shouldConfirmRestart({ round: 2, hasOwned: false }), true);
  assert.equal(shouldConfirmRestart({ round: 8, hasOwned: false, isLiveMatch: true }), true);
  assert.equal(shouldConfirmRestart({ round: 1, hasOwned: true }), true);
});

test('hudCommandBridge recognizes native new-match and 3.1.2-compatible sentinel fallback', async () => {
  assert.equal(isHudNewMatchAction({ type: 'new-match' }), true);
  assert.equal(isHudNewMatchAction({ type: 'select-comp', compId: HUD_CMD_NEW_MATCH_SENTINEL }), true);
  assert.equal(isHudNewMatchAction({ type: 'select-comp', compId: 'comp-1' }), false);

  const calls: unknown[] = [];
  const okNative = await dispatchHudNewMatch({
    dispatchAction: async (action) => {
      calls.push(action);
      return { ok: true };
    },
  });
  assert.equal(okNative, true);
  assert.deepEqual(calls, [{ type: 'new-match' }]);

  const fallbackCalls: unknown[] = [];
  const okFallback = await dispatchHudNewMatch({
    dispatchAction: async (action) => {
      fallbackCalls.push(action);
      return { ok: action.type === 'select-comp' };
    },
  });
  assert.equal(okFallback, true);
  assert.deepEqual(fallbackCalls, [
    { type: 'new-match' },
    { type: 'select-comp', compId: HUD_CMD_NEW_MATCH_SENTINEL },
  ]);
});
