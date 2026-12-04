package com.prts.stronghold.mobile;

public final class OverlayRoundContinuityTest {
    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    public static void main(String[] args) {
        check(OverlayService.staleStripRound(4, 9, false, true, false), "remount during live follow");
        check(!OverlayService.staleStripRound(4, 9, true, true, false), "manual rewind during VPN capture");
        check(!OverlayService.staleStripRound(1, 9, true, true, true), "manual rewind immediately after expand");
        check(!OverlayService.staleStripRound(10, 9, false, true, false), "advance");
        check(!OverlayService.staleStripRound(4, 9, false, false, false), "offline rewind");
        check(OverlayService.staleStripRound(1, 9, false, false, true), "initial round after expand");
        System.out.println("OverlayRoundContinuity: 6 checks passed");
    }
}
