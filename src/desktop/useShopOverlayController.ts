// 青逝痕 Tenkinoko 制作
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PRODUCT_BRAND } from '../brand/productBrand';
import type { MetaCompGuide } from '../data/strongholdData';
import type { WorkshopLineup } from '../shared/lineupSchema';
import type { BattleReport } from './battleReportData';
import { buildDeckMatchKey, readPersistedWishlist } from './BattleReportDeckPool';
import type { GuideFeaturedLoadoutItem } from './compGuideTacticalBrief';
import {
  buildGameOverlayPayload,
  DEFAULT_SHOP_OVERLAY_PREFS,
  deriveCompShopTargets,
  getGameOverlayBridge,
  mergeShopTargets,
  normalizeShopOverlayPrefs,
  readLocalShopOverlayPrefs,
  readShopTargetUserState,
  seedWishlistFromShopTargets,
  subscribeShopTargets,
  writeLocalShopOverlayPrefs,
  type GameOverlayBridgeState,
  type GameOverlayRenderPayload,
  type ResolvedShopTargetEntry,
  type ShopOverlayPrefs,
  type ShopTargetUserState,
} from './shopTargetStore';

export interface ShopOverlayBarState {
  enabled: boolean;
  onToggleEnabled: (next: boolean) => void;
  onOpenModal: (view?: 'pick' | 'calibrate') => void;
  targets: readonly ResolvedShopTargetEntry[];
  covenants: readonly string[];
  shortcut: string;
  safeGpu: boolean;
}

export interface UseShopOverlayControllerOptions {
  liveReport?: BattleReport | null;
  isLive: boolean;
  hasExplicitComp: boolean;
  comp?: MetaCompGuide | null;
  round?: number;
  workshopLineup?: WorkshopLineup | null;
  featuredLoadouts?: readonly GuideFeaturedLoadoutItem[];
  bannedCovenants?: readonly string[];
  bannedOperators?: readonly string[];
  productMode?: 'full' | 'telemetry';
}

export interface ShopOverlayController {
  available: boolean;
  hasBridge: boolean;
  bridgeState: GameOverlayBridgeState | null;
  prefs: ShopOverlayPrefs;
  safeGpu: boolean;
  compTargetIds: readonly string[];
  resolvedTargets: readonly ResolvedShopTargetEntry[];
  covenants: readonly string[];
  payload: GameOverlayRenderPayload;
  modalOpen: boolean;
  modalInitialView: 'pick' | 'calibrate';
  openModal: (view?: 'pick' | 'calibrate') => void;
  closeModal: () => void;
  updatePrefs: (patch: Partial<ShopOverlayPrefs>) => Promise<GameOverlayBridgeState | null>;
  triggerCalibration: (durationMs?: number) => Promise<GameOverlayBridgeState | null>;
  barState: ShopOverlayBarState;
}

export function useShopOverlayController(options: UseShopOverlayControllerOptions): ShopOverlayController {
  const {
    liveReport = null,
    isLive,
    hasExplicitComp,
    comp = null,
    round,
    workshopLineup = null,
    featuredLoadouts,
    bannedCovenants,
    bannedOperators,
    productMode,
  } = options;

  const bridge = getGameOverlayBridge();
  const effectiveMode = productMode ?? PRODUCT_BRAND.mode;

  const [bridgeState, setBridgeState] = useState<GameOverlayBridgeState | null>(null);
  const [prefs, setPrefs] = useState<ShopOverlayPrefs>(() => readLocalShopOverlayPrefs());
  const [userState, setUserState] = useState<ShopTargetUserState>(() => readShopTargetUserState());
  const [wishTick, setWishTick] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalInitialView, setModalInitialView] = useState<'pick' | 'calibrate'>('pick');

  // Subscribe to Electron gameOverlay IPC state when available
  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    const applyState = (state: GameOverlayBridgeState | null | undefined) => {
      if (!alive || !state) return;
      setBridgeState(state);
      const nextPrefs = normalizeShopOverlayPrefs(state.prefs ?? state, DEFAULT_SHOP_OVERLAY_PREFS);
      setPrefs(prev => (JSON.stringify(prev) === JSON.stringify(nextPrefs) ? prev : nextPrefs));
    };
    const off = bridge.onState(applyState);
    void bridge.getState().then(applyState).catch(() => {});
    return () => {
      alive = false;
      off();
    };
  }, [bridge]);

  // Subscribe to same-window custom events & cross-window storage updates
  useEffect(() => {
    return subscribeShopTargets(() => {
      setUserState(readShopTargetUserState());
      if (!bridge) {
        const nextLocal = readLocalShopOverlayPrefs();
        setPrefs(prev => (JSON.stringify(prev) === JSON.stringify(nextLocal) ? prev : nextLocal));
      }
      setWishTick(t => t + 1);
    });
  }, [bridge]);

  const effectiveBannedCovenants = useMemo(() => {
    const merged = new Set<string>(
      [...(liveReport?.bannedCovenants ?? []), ...(bannedCovenants ?? [])].filter(Boolean),
    );
    return [...merged];
  }, [liveReport?.bannedCovenants, bannedCovenants]);

  const effectiveBannedOperators = useMemo(
    () => (bannedOperators ?? []).filter(Boolean),
    [bannedOperators],
  );

  const matchKey = useMemo(() => buildDeckMatchKey(liveReport), [liveReport]);
  const effectiveRound = round ?? liveReport?.current ?? 1;
  const showCompSync = effectiveMode === 'full' && hasExplicitComp && Boolean(comp);

  const compTargets = useMemo(
    () =>
      deriveCompShopTargets({
        comp,
        hasExplicitComp: showCompSync,
        round: effectiveRound,
        bannedCovenants: effectiveBannedCovenants,
        bannedOperators: effectiveBannedOperators,
        workshopLineup,
        featuredLoadouts,
        productMode: effectiveMode,
      }),
    [
      comp,
      showCompSync,
      effectiveRound,
      effectiveBannedCovenants,
      effectiveBannedOperators,
      workshopLineup,
      featuredLoadouts,
      effectiveMode,
    ],
  );

  const compTargetIds = useMemo(() => compTargets.map(t => t.id), [compTargets]);

  // Auto-seed per-match DeckPool wishlist once from standby customEntries when match begins
  useEffect(() => {
    if (!matchKey || matchKey === 'none') return;
    if (seedWishlistFromShopTargets(matchKey, userState)) {
      setWishTick(t => t + 1);
    }
  }, [matchKey, userState]);

  const wishlist = useMemo(
    () => (matchKey && matchKey !== 'none' ? readPersistedWishlist(matchKey, true) : null),
    [matchKey, wishTick],
  );

  const resolvedTargets = useMemo(
    () => mergeShopTargets(compTargets, userState, wishlist, liveReport),
    [compTargets, userState, wishlist, liveReport],
  );

  const payload = useMemo<GameOverlayRenderPayload>(
    () =>
      buildGameOverlayPayload({
        report: liveReport,
        live: isLive,
        prefs,
        targets: resolvedTargets,
        covenants: userState.covenants,
        hasExplicitComp: showCompSync,
        comp,
        round: effectiveRound,
        workshopLineup,
        bannedCovenants: effectiveBannedCovenants,
        bannedOperators: effectiveBannedOperators,
        productMode: effectiveMode,
      }),
    [
      liveReport,
      isLive,
      prefs,
      resolvedTargets,
      userState.covenants,
      showCompSync,
      comp,
      effectiveRound,
      workshopLineup,
      effectiveBannedCovenants,
      effectiveBannedOperators,
      effectiveMode,
    ],
  );

  // Sync render payload to Electron main process only when structurally changed
  const lastSyncedJsonRef = useRef<string>('');
  useEffect(() => {
    if (!bridge) {
      lastSyncedJsonRef.current = '';
      return;
    }
    const json = JSON.stringify(payload);
    if (json === lastSyncedJsonRef.current) return;
    lastSyncedJsonRef.current = json;
    void bridge.syncPayload(payload).catch(() => {});
  }, [bridge, payload]);

  const openModal = useCallback((view: 'pick' | 'calibrate' = 'pick') => {
    setModalInitialView(view);
    setModalOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    setModalOpen(false);
  }, []);

  const updatePrefs = useCallback(
    async (patch: Partial<ShopOverlayPrefs>): Promise<GameOverlayBridgeState | null> => {
      const localNext = writeLocalShopOverlayPrefs(patch);
      setPrefs(prev => normalizeShopOverlayPrefs({ ...prev, ...patch }, localNext));
      if (!bridge) return null;
      try {
        const nextState = await bridge.updatePrefs(patch);
        if (nextState) {
          setBridgeState(nextState);
          setPrefs(normalizeShopOverlayPrefs(nextState.prefs ?? nextState, DEFAULT_SHOP_OVERLAY_PREFS));
        }
        return nextState ?? null;
      } catch {
        return null;
      }
    },
    [bridge],
  );

  const triggerCalibration = useCallback(
    async (durationMs = 8000): Promise<GameOverlayBridgeState | null> => {
      if (!bridge) return null;
      try {
        const nextState = await bridge.triggerCalibration(durationMs);
        if (nextState) {
          setBridgeState(nextState);
        }
        return nextState ?? null;
      } catch {
        return null;
      }
    },
    [bridge],
  );

  const toggleEnabled = useCallback(
    (next: boolean) => {
      void updatePrefs({ enabled: next });
    },
    [updatePrefs],
  );

  const safeGpu = Boolean(bridgeState?.safeGpu);
  const available = Boolean(bridgeState ? bridgeState.available : bridge);

  const barState = useMemo<ShopOverlayBarState>(
    () => ({
      enabled: prefs.enabled,
      onToggleEnabled: toggleEnabled,
      onOpenModal: openModal,
      targets: resolvedTargets,
      covenants: userState.covenants,
      shortcut: prefs.shortcut || DEFAULT_SHOP_OVERLAY_PREFS.shortcut,
      safeGpu,
    }),
    [prefs.enabled, prefs.shortcut, toggleEnabled, openModal, resolvedTargets, userState.covenants, safeGpu],
  );

  return {
    available,
    hasBridge: Boolean(bridge),
    bridgeState,
    prefs,
    safeGpu,
    compTargetIds,
    resolvedTargets,
    covenants: userState.covenants,
    payload,
    modalOpen,
    modalInitialView,
    openModal,
    closeModal,
    updatePrefs,
    triggerCalibration,
    barState,
  };
}
