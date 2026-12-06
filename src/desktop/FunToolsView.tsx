// 青逝痕 Tenkinoko 制作
import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Disc3,
  HardDrive,
  Music2,
  Play,
  Power,
  Radio,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DesktopDialog } from './DesktopDialog';
import { StorageManagerPanel } from './StorageManagerPanel';
import {
  RADIO_PRESETS,
  RADIO_SLOTS,
  getPresetMeta,
  getSlotMeta,
  isSlotCustomized,
  phaseDisplayLabel,
  type RadioSlotId,
  type TacticalRadioController,
} from './tacticalRadio';

type FunToolTab = 'radio' | 'storage';

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const total = Math.floor(sec);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function fmtBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function RadioNowPlaying({
  visible,
  isPlaying,
  enabled,
  activeTrackLabel,
  getPlaybackClock,
}: {
  visible: boolean;
  isPlaying: boolean;
  enabled: boolean;
  activeTrackLabel: string;
  getPlaybackClock: () => { currentTime: number; duration: number };
}) {
  const [clock, setClock] = useState({ currentTime: 0, duration: 0 });

  useEffect(() => {
    if (!visible || !isPlaying) {
      setClock({ currentTime: 0, duration: 0 });
      return;
    }
    const sync = () => setClock(getPlaybackClock());
    sync();
    const id = window.setInterval(sync, 1000);
    return () => window.clearInterval(id);
  }, [getPlaybackClock, isPlaying, visible]);

  const pct = isPlaying && clock.duration > 0
    ? Math.min(100, Math.round((clock.currentTime / clock.duration) * 100))
    : 0;

  return (
    <>
      <div className="d-radio-now">
        <Disc3 size={13} className={isPlaying && visible ? 'd-radio-spin' : ''} />
        <span className="d-radio-now-title">
          {isPlaying && activeTrackLabel
            ? activeTrackLabel
            : enabled
              ? '监听中 · 进入对应阶段自动切歌'
              : '电台待机 · 开启后自动按对局阶段切歌'}
        </span>
        {isPlaying && (
          <span className="d-radio-time">
            {fmtTime(clock.currentTime)} / {fmtTime(clock.duration)}
          </span>
        )}
      </div>

      <div className="d-radio-bar" aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </div>
    </>
  );
}

interface Props {
  visible: boolean;
  radio: TacticalRadioController;
}

function shallowPropsEqual<T extends object>(prev: T, next: T): boolean {
  const prevKeys = Object.keys(prev) as Array<keyof T>;
  const nextKeys = Object.keys(next) as Array<keyof T>;
  if (prevKeys.length !== nextKeys.length) return false;
  for (const key of prevKeys) {
    if (!Object.is(prev[key], next[key])) return false;
  }
  return true;
}

export const FunToolsView = React.memo(function FunToolsView({ visible, radio }: Props) {
  const [hasOpened, setHasOpened] = useState(visible);
  useEffect(() => {
    if (visible && !hasOpened) setHasOpened(true);
  }, [hasOpened, visible]);
  const [activeTab, setActiveTab] = useState<FunToolTab>('radio');
  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<FunToolTab>>(() => new Set<FunToolTab>(['radio']));
  const [pickerSlot, setPickerSlot] = useState<RadioSlotId | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<RadioSlotId | null>(null);
  const [busyUpload, setBusyUpload] = useState(false);
  const [confirmRestoreAll, setConfirmRestoreAll] = useState(false);
  const pickerUploadInputRef = useRef<HTMLInputElement | null>(null);

  const { config } = radio;
  const anyCustomized = RADIO_SLOTS.some(s => isSlotCustomized(s.id, config.slots[s.id])) || config.customTracks.length > 0;

  useEffect(() => {
    if (!confirmRestoreAll) return;
    const timer = window.setTimeout(() => setConfirmRestoreAll(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmRestoreAll]);

  useEffect(() => {
    if (!anyCustomized || !visible || activeTab !== 'radio') {
      setConfirmRestoreAll(false);
    }
  }, [activeTab, anyCustomized, visible]);

  const switchTab = (next: FunToolTab) => {
    setVisitedTabs(prev => (prev.has(next) ? prev : new Set([...prev, next])));
    setActiveTab(next);
  };

  if (!hasOpened && !visible) return null;

  const handleFilePick = async (slotId: RadioSlotId, file: File | undefined | null) => {
    if (!file) return;
    setBusyUpload(true);
    try {
      await radio.uploadCustomTrack(slotId, file);
    } finally {
      setBusyUpload(false);
    }
  };

  const pickerMeta = pickerSlot ? getSlotMeta(pickerSlot) : null;
  const pickerCfg = pickerSlot ? config.slots[pickerSlot] : null;

  return (
    <div className="d-ref-shell d-fun-shell" hidden={!visible}>
      <div className="d-ref-subnav">
        <div className="d-fun-tabs" role="tablist" aria-label="趣味工具列表">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'radio'}
            onClick={() => switchTab('radio')}
          >
            <Radio size={14} />
            <span>战术电台 · 动态 BGM</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'storage'}
            onClick={() => switchTab('storage')}
          >
            <HardDrive size={14} />
            <span>存储迁移 · C 盘清理</span>
          </button>
        </div>
      </div>

      {visitedTabs.has('radio') && (
        <div className="d-ref-body d-fun-scroll" hidden={activeTab !== 'radio'}>
          <p className="d-radio-tip" role="note">
            <VolumeX size={14} className="d-radio-tip-ico" aria-hidden="true" />
            <span>
              <strong>提示：</strong>使用前请先在明日方舟设置中将游戏内置 BGM 音量调至 0%，避免双音轨叠音。
            </span>
          </p>

          {/* Compact Master Bar */}
          <section className={`d-panel d-radio-console${config.enabled ? ' is-armed' : ''}`} aria-label="战术电台总控">
            <div className="d-radio-console-left">
              <button
                type="button"
                className={`d-radio-power${config.enabled ? ' is-on' : ''}`}
                aria-pressed={config.enabled}
                onClick={() => radio.setEnabled(!config.enabled)}
              >
                <Power size={15} />
                <span>{config.enabled ? '电台已开启' : '开启战术电台'}</span>
              </button>

              <div className="d-radio-status">
                <div className="d-radio-status-row">
                  <span className="d-radio-phase-chip" data-phase={radio.livePhase}>
                    <span className="d-dot" aria-hidden="true" />
                    {phaseDisplayLabel(radio.livePhase)}
                  </span>
                  {radio.previewTarget && (
                    <button
                      type="button"
                      className="d-radio-preview-tag"
                      onClick={radio.stopPreview}
                      title="点击停止试听，交回自动阶段监听"
                    >
                      <Square size={10} />
                      停止试听
                    </button>
                  )}
                </div>

                <RadioNowPlaying
                  visible={visible && activeTab === 'radio'}
                  isPlaying={radio.isPlaying}
                  enabled={config.enabled}
                  activeTrackLabel={radio.activeTrackLabel}
                  getPlaybackClock={radio.getPlaybackClock}
                />
              </div>
            </div>

            <div className="d-radio-console-right">
              <label className="d-radio-vol" aria-label="电台总音量">
                <button
                  type="button"
                  className="d-icon"
                  title={config.volume > 0 ? '静音' : '恢复音量'}
                  onClick={() => radio.setVolume(config.volume > 0 ? 0 : 0.65)}
                >
                  {config.volume > 0 ? <Volume2 size={14} /> : <VolumeX size={14} />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(config.volume * 100)}
                  onChange={e => radio.setVolume(Number(e.target.value) / 100)}
                />
                <span>{Math.round(config.volume * 100)}%</span>
              </label>

              <button
                type="button"
                className="d-button d-small"
                onClick={() => radio.setCrossfadeMs(config.crossfadeMs > 0 ? 0 : 800)}
                title="切歌时平滑淡入淡出过渡"
              >
                {config.crossfadeMs > 0 ? `淡入 ${(config.crossfadeMs / 1000).toFixed(1)}s` : '直切'}
              </button>

              {anyCustomized && (
                confirmRestoreAll ? (
                  <span className="d-radio-confirm-group" role="group" aria-label="确认全部还原">
                    <button
                      type="button"
                      className="d-button d-small d-radio-confirm-danger"
                      onClick={() => {
                        setConfirmRestoreAll(false);
                        void radio.restoreAllDefaults();
                      }}
                      title="再次点击将清空全部本地上传歌曲并恢复四个槽位默认配置"
                    >
                      <RotateCcw size={12} />
                      <span>确认清空全部？</span>
                    </button>
                    <button
                      type="button"
                      className="d-button d-small"
                      onClick={() => setConfirmRestoreAll(false)}
                    >
                      取消
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="d-button d-small"
                    onClick={() => setConfirmRestoreAll(true)}
                    title="清空全部本地曲库并还原四个槽位默认配置"
                  >
                    <RotateCcw size={12} />
                    <span>全部还原</span>
                  </button>
                )
              )}
            </div>
          </section>

          {radio.error && (
            <p className="d-radio-error" role="alert">
              {radio.error}
            </p>
          )}

          {/* 4 Focused BGM Slots */}
          <section className="d-radio-grid" aria-label="阶段 BGM 槽位配置">
            {RADIO_SLOTS.map(meta => {
              const slot = config.slots[meta.id];
              const customized = isSlotCustomized(meta.id, slot);
              const isPreviewing = radio.previewSlot === meta.id;
              const isLiveActive = radio.activeSlot === meta.id && radio.isPlaying;
              const isDrag = dragOverSlot === meta.id;
              const presetMeta = getPresetMeta(slot.presetId);
              const trackTitle = slot.source === 'custom' && slot.customName
                ? slot.customName
                : `${presetMeta.shortLabel} · ${presetMeta.title}`;
              const trackSub = slot.source === 'custom'
                ? `本地上传${slot.customSize ? ` · ${fmtBytes(slot.customSize)}` : ''}`
                : presetMeta.tag;

              return (
                <article
                  key={meta.id}
                  className={`d-panel d-radio-card is-accent-${meta.accent}${slot.enabled ? '' : ' is-off'}${isLiveActive ? ' is-playing' : ''}${isDrag ? ' is-dragover' : ''}`}
                  onDragOver={e => {
                    e.preventDefault();
                    if (dragOverSlot !== meta.id) setDragOverSlot(meta.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverSlot === meta.id) setDragOverSlot(null);
                  }}
                  onDrop={e => {
                    e.preventDefault();
                    setDragOverSlot(null);
                    const file = e.dataTransfer.files?.[0];
                    void handleFilePick(meta.id, file);
                  }}
                >
                  <header className="d-radio-card-head">
                    <div className="d-radio-card-title">
                      <span className="d-radio-slot-code">{meta.code}</span>
                      <h3>{meta.title}</h3>
                      {isLiveActive && <span className="d-radio-live-badge">{isPreviewing ? '试听中' : '播放中'}</span>}
                    </div>
                    <label className="d-radio-switch">
                      <input
                        type="checkbox"
                        checked={slot.enabled}
                        onChange={e => radio.setSlotEnabled(meta.id, e.target.checked)}
                      />
                      <span>{slot.enabled ? '启用' : '关闭'}</span>
                    </label>
                  </header>

                  <p className="d-radio-card-desc">{meta.triggerDesc}</p>

                  {/* Single Focused BGM Selector Row */}
                  <div className="d-radio-picker-row">
                    <button
                      type="button"
                      className={`d-radio-track-btn${slot.source === 'custom' ? ' is-custom' : ''}`}
                      onClick={() => setPickerSlot(meta.id)}
                      title="点击展开 BGM 列表选择内置曲目或上传本地歌曲（也支持直接拖入音频文件）"
                    >
                      <Music2 size={15} className="d-radio-track-ico" />
                      <span className="d-radio-track-meta">
                        <strong>{trackTitle}</strong>
                        <small>{trackSub}</small>
                      </span>
                      <span className="d-radio-track-choose">
                        选择 BGM
                        <ChevronDown size={13} />
                      </span>
                    </button>

                    <button
                      type="button"
                      className={`d-button d-radio-play-btn${isPreviewing ? ' d-primary' : ''}`}
                      onClick={() => radio.togglePreview(meta.id)}
                      title={isPreviewing ? '停止试听' : '试听当前槽位 BGM'}
                      aria-label={isPreviewing ? `停止试听 ${meta.title}` : `试听 ${meta.title}`}
                    >
                      {isPreviewing ? <Square size={13} /> : <Play size={13} />}
                    </button>

                    {customized && (
                      <button
                        type="button"
                        className="d-button d-radio-play-btn"
                        onClick={() => void radio.restoreSlotDefault(meta.id)}
                        title={`还原默认（${getPresetMeta(meta.defaultPreset).title}）`}
                        aria-label={`还原 ${meta.title} 默认配置`}
                      >
                        <RotateCcw size={13} />
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </section>

          <p className="d-radio-foot-note">
            外置对局阶段联动播放器，不修改任何游戏文件 · 支持直接将 MP3 / WAV / OGG / FLAC 拖入任意槽位
          </p>

          {/* Clean BGM Track Picker Modal */}
          {pickerSlot && pickerMeta && pickerCfg && (
            <DesktopDialog
              title={`选择 BGM · ${pickerMeta.code} ${pickerMeta.title}`}
              onClose={() => {
                if (radio.previewTarget && radio.previewTarget.kind !== 'slot') {
                  radio.stopPreview();
                }
                setPickerSlot(null);
              }}
            >
              <div className="d-bgm-picker">
                <div className="d-bgm-picker-bar">
                  <input
                    ref={pickerUploadInputRef}
                    type="file"
                    accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a"
                    hidden
                    onChange={e => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (pickerSlot) void handleFilePick(pickerSlot, file);
                    }}
                  />
                  <button
                    type="button"
                    className="d-button d-primary d-small"
                    disabled={busyUpload}
                    onClick={() => pickerUploadInputRef.current?.click()}
                  >
                    <Upload size={13} />
                    <span>{busyUpload ? '正在保存…' : '上传本地歌曲（MP3 / WAV / OGG / FLAC）'}</span>
                  </button>
                  {isSlotCustomized(pickerSlot, pickerCfg) && (
                    <button
                      type="button"
                      className="d-button d-small"
                      onClick={() => {
                        void radio.restoreSlotDefault(pickerSlot);
                        setPickerSlot(null);
                      }}
                    >
                      <RotateCcw size={12} />
                      <span>还原该槽位默认</span>
                    </button>
                  )}
                </div>

                <div className="d-bgm-picker-group">
                  <div className="d-bgm-picker-label">内置默认曲目（{RADIO_PRESETS.length} 首）</div>
                  <div className="d-bgm-picker-list">
                    {RADIO_PRESETS.map(preset => {
                      const selected = pickerCfg.source === 'preset' && pickerCfg.presetId === preset.id;
                      const previewing = radio.previewTarget?.kind === 'preset' && radio.previewTarget.id === preset.id;
                      return (
                        <div key={preset.id} className={`d-bgm-item${selected ? ' is-selected' : ''}`}>
                          <button
                            type="button"
                            className="d-bgm-item-main"
                            onClick={() => {
                              radio.selectPreset(pickerSlot, preset.id);
                              if (radio.previewTarget && radio.previewTarget.kind !== 'slot') radio.stopPreview();
                              setPickerSlot(null);
                            }}
                          >
                            <span className="d-bgm-check">{selected && <Check size={13} />}</span>
                            <span className="d-bgm-item-text">
                              <strong>{preset.shortLabel} · {preset.title}</strong>
                              <small>{preset.tag}</small>
                            </span>
                            {preset.id === pickerMeta.defaultPreset && (
                              <span className="d-bgm-def-tag">推荐默认</span>
                            )}
                          </button>
                          <button
                            type="button"
                            className={`d-button d-small d-bgm-audition${previewing ? ' d-primary' : ''}`}
                            onClick={() => radio.togglePreviewTrack('preset', preset.id)}
                            title={previewing ? '停止试听' : '试听此曲'}
                          >
                            {previewing ? <Square size={11} /> : <Play size={11} />}
                            <span>{previewing ? '停止' : '试听'}</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="d-bgm-picker-group">
                  <div className="d-bgm-picker-label">
                    本地上传曲库（{config.customTracks.length} 首 · 四槽位共用）
                  </div>
                  {config.customTracks.length === 0 ? (
                    <div className="d-bgm-empty">
                      暂无上传歌曲，点击上方「上传本地歌曲」添加后可分配给任意槽位，自动本机保存。
                    </div>
                  ) : (
                    <div className="d-bgm-picker-list">
                      {config.customTracks.map(track => {
                        const selected = pickerCfg.source === 'custom' && pickerCfg.customTrackId === track.id;
                        const previewing = radio.previewTarget?.kind === 'custom' && radio.previewTarget.id === track.id;
                        return (
                          <div key={track.id} className={`d-bgm-item${selected ? ' is-selected' : ''}`}>
                            <button
                              type="button"
                              className="d-bgm-item-main"
                              onClick={() => {
                                radio.selectCustomTrack(pickerSlot, track.id);
                                if (radio.previewTarget && radio.previewTarget.kind !== 'slot') radio.stopPreview();
                                setPickerSlot(null);
                              }}
                            >
                              <span className="d-bgm-check">{selected && <Check size={13} />}</span>
                              <span className="d-bgm-item-text">
                                <strong title={track.name}>{track.name}</strong>
                                <small>本地曲库 · {fmtBytes(track.size)}</small>
                              </span>
                            </button>
                            <button
                              type="button"
                              className={`d-button d-small d-bgm-audition${previewing ? ' d-primary' : ''}`}
                              onClick={() => radio.togglePreviewTrack('custom', track.id)}
                              title={previewing ? '停止试听' : '试听此曲'}
                            >
                              {previewing ? <Square size={11} /> : <Play size={11} />}
                              <span>{previewing ? '停止' : '试听'}</span>
                            </button>
                            <button
                              type="button"
                              className="d-button d-small d-bgm-del"
                              onClick={() => void radio.deleteCustomTrack(track.id)}
                              title="从本地曲库删除此歌曲"
                              aria-label={`删除 ${track.name}`}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </DesktopDialog>
          )}
        </div>
      )}

      {visitedTabs.has('storage') && (
        <div className="d-ref-body d-fun-scroll" hidden={activeTab !== 'storage'}>
          <StorageManagerPanel active={visible && activeTab === 'storage'} />
        </div>
      )}
    </div>
  );
}, (prev, next) => {
  if (!prev.visible && !next.visible) return true;
  if (prev.visible !== next.visible) return false;
  return shallowPropsEqual(prev, next);
});
