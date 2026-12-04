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

        // 切换阵容（headline 变化）即使 round < current 也不整包丢弃，但保持回合号不倒退
        check(OverlayService.resolveStripRound(1, 7, false, true, false, "新阵容B", "旧阵容A") == 7,
            "comp switch preserves higher pendingRound without dropping headline");
        check(OverlayService.resolveStripRound(1, 7, false, false, true, "新阵容B", "旧阵容A") == 7,
            "comp switch immediately after expand preserves round");
        check(OverlayService.resolveStripRound(8, 7, false, true, false, "新阵容B", "旧阵容A") == 8,
            "comp switch with higher round advances round");
        // 同阵容（headline 未变或为空）过期包仍拦截返回 -1
        check(OverlayService.resolveStripRound(1, 7, false, true, false, "旧阵容A", "旧阵容A") == -1,
            "same comp stale packet still dropped");
        check(OverlayService.resolveStripRound(4, 7, false, true, false, "", "旧阵容A") == -1,
            "empty headline stale packet still dropped");

        // cleanDerivedPrefix 全局剔除各种【推导】前缀变体
        check("推荐 3 本 · 稳血过渡".equals(
            OverlayService.cleanDerivedPrefix("推荐 3 本 · 【推导】稳血过渡（推导）(推导) [推导]")),
            "global cleanDerivedPrefix removes inline derived tags");
        check("保血锁前四".equals(OverlayService.cleanDerivedPrefix("推导：保血锁前四")),
            "cleanDerivedPrefix keeps leading 推导： stripping");

        // 切阵首包携带过期 R1 时仅刷新标题，不覆盖当前 R7 的 tier/grabHint/detail
        OverlayService.resetPendingStripForTests();
        check(OverlayService.applyPendingStripUpdate(
            7, 4, 3, "旧阵容A", "干员A", "核心 2/4", "", "装备A", "R7 升四本",
            false, true, false), "seed comp A at R7");
        check(OverlayService.getCurrentRound() == 7, "round at 7");
        check(OverlayService.getPendingTierForTests() == 4, "tier at 4");

        check(OverlayService.applyPendingStripUpdate(
            1, 1, 1, "新阵容B", "干员B1", "核心 0/4", "警告", "装备B", "R1 一本找低星",
            false, true, false), "stale comp switch refreshes headline");
        check(OverlayService.getCurrentRound() == 7, "stale comp switch keeps R7");
        check("新阵容B".equals(OverlayService.getPendingHeadlineForTests()), "headline updated to 新阵容B");
        check(OverlayService.getPendingTierForTests() == 4, "stale R1 tier does not overwrite R7 tier");
        check(OverlayService.getPendingPrevTierForTests() == 3, "stale R1 prevTier does not overwrite R7 prevTier");
        check("干员A".equals(OverlayService.getPendingGrabHintForTests()), "stale R1 grabHint does not overwrite R7 grabHint");
        check("核心 2/4".equals(OverlayService.getPendingProgressForTests()), "stale R1 progress does not overwrite R7 progress");
        check("".equals(OverlayService.getPendingBanWarningForTests()), "stale R1 banWarning does not overwrite R7");
        check("装备A".equals(OverlayService.getPendingLoadoutHintForTests()), "stale R1 loadout does not overwrite R7");
        check("R7 升四本".equals(OverlayService.getPendingDetailForTests()), "stale R1 detail does not overwrite R7 detail");

        // 同阵容过期 R1 包仍整包丢弃
        check(!OverlayService.applyPendingStripUpdate(
            1, 1, 1, "新阵容B", "干员B1", "核心 0/4", "", "", "R1 过期",
            false, true, false), "same comp stale R1 packet dropped");

        // 紧随其后的 R7 同步包完整更新新阵容 B 的 R7 指令
        check(OverlayService.applyPendingStripUpdate(
            7, 5, 4, "新阵容B", "干员B7", "核心 3/4", "", "装备B7", "R7 新阵升五本",
            false, true, false), "follow-up R7 packet applies full comp B state");
        check(OverlayService.getCurrentRound() == 7, "round stays 7");
        check(OverlayService.getPendingTierForTests() == 5, "tier updated to 5");
        check(OverlayService.getPendingPrevTierForTests() == 4, "prevTier updated to 4");
        check("干员B7".equals(OverlayService.getPendingGrabHintForTests()), "grabHint updated to R7");
        check("R7 新阵升五本".equals(OverlayService.getPendingDetailForTests()), "detail updated to R7");

        System.out.println("OverlayRoundContinuity: 28 checks passed");
    }
}
