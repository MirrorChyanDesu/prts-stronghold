// 青逝痕 Tenkinoko 制作
import React, { useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  Music2,
  Play,
  Power,
  RotateCcw,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  EVENT_SFX_COOLDOWN_OPTIONS,
  EVENT_SFX_RULES,
  getEventSfxRuleDisplay,
  type EventSfxRuleId,
} from './tacticalEventSfx';
import type { EventSfxController } from './tacticalRadio';

export interface TacticalEventSfxPanelProps {
  controller: EventSfxController;
  hasBgm?: boolean;
  isLiteBrand?: boolean;
}

export const TacticalEventSfxPanel = React.memo(function TacticalEventSfxPanel({
  controller,
  hasBgm = false,
  isLiteBrand = false,
}: TacticalEventSfxPanelProps) {
  const { config } = controller;
  const [busyRuleId, setBusyRuleId] = useState<EventSfxRuleId | null>(null);
  const [dragRuleId, setDragRuleId] = useState<EventSfxRuleId | null>(null);
  const fileInputsRef = useRef<Partial<Record<EventSfxRuleId, HTMLInputElement | null>>>({});

  const handleFileSelected = async (ruleId: EventSfxRuleId, file: File | undefined | null) => {
    if (!file) return;
    setBusyRuleId(ruleId);
    try {
      await controller.uploadRuleAudio(ruleId, file);
    } finally {
      setBusyRuleId(curr => (curr === ruleId ? null : curr));
    }
  };

  const isDuckPulse = Boolean(hasBgm && config.duckBgm && controller.isDuckingBgm);

  return (
    <section
      className={`d-panel d-radio-sfx${config.enabled ? ' is-armed' : ''}${isLiteBrand ? ' is-lite' : ''}`}
      aria-label="关键事件提示音"
    >
      <header className="d-radio-sfx-head">
        <div className="d-radio-sfx-title-wrap">
          {config.enabled ? (
            <Bell size={15} className="d-radio-sfx-ico" aria-hidden="true" />
          ) : (
            <BellOff size={15} className="d-radio-sfx-ico is-off" aria-hidden="true" />
          )}
          <div className="d-radio-sfx-title-text">
            <div className="d-radio-sfx-title-row">
              <h3>关键事件提示音</h3>
              {controller.activeRuleId ? (
                <span className="d-radio-sfx-status-chip is-live">
                  {isDuckPulse ? '提示播报中 · 自动压低背景音' : '提示音播报中'}
                </span>
              ) : controller.lastTriggered ? (
                <span className="d-radio-sfx-status-chip" title={controller.lastTriggered.detail}>
                  {controller.lastTriggered.detail}
                </span>
              ) : (
                <span className="d-radio-sfx-sub-hint">
                  {hasBgm ? '实时对局独立通道提醒 · 与背景音并行混响' : '仅在实时对局事件发生时轻声提示'}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="d-radio-sfx-controls">
          <button
            type="button"
            className={`d-radio-sfx-power${config.enabled ? ' is-on' : ''}`}
            aria-pressed={config.enabled}
            onClick={() => controller.setEnabled(!config.enabled)}
          >
            <Power size={13} aria-hidden="true" />
            <span>{config.enabled ? '提示音已开启' : '提示音已关闭'}</span>
          </button>

          <label className="d-radio-sfx-vol" aria-label="提示音音量">
            <button
              type="button"
              className="d-icon"
              title={config.volume > 0 ? '静音提示音' : '恢复提示音音量'}
              onClick={() => controller.setVolume(config.volume > 0 ? 0 : 0.8)}
            >
              {config.volume > 0 ? <Volume2 size={13} /> : <VolumeX size={13} />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(config.volume * 100)}
              onChange={e => controller.setVolume(Number(e.target.value) / 100)}
            />
            <span>{Math.round(config.volume * 100)}%</span>
          </label>

          <div className="d-radio-sfx-cd-group" role="group" aria-label="同规则触发冷却时间">
            <span className="d-radio-sfx-cd-label">冷却</span>
            <div className="d-radio-sfx-cd-seg">
              {EVENT_SFX_COOLDOWN_OPTIONS.map(sec => (
                <button
                  key={sec}
                  type="button"
                  aria-pressed={config.cooldownSec === sec}
                  onClick={() => controller.setCooldownSec(sec)}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

          {hasBgm && (
            <label className="d-radio-sfx-duck">
              <input
                type="checkbox"
                checked={config.duckBgm}
                onChange={e => controller.setDuckBgm(e.target.checked)}
              />
              <span>触发时自动压低背景音</span>
            </label>
          )}
        </div>
      </header>

      {controller.error && (
        <p className="d-radio-error" role="alert">
          {controller.error}
        </p>
      )}

      <div className="d-radio-sfx-grid">
        {EVENT_SFX_RULES.map(rule => {
          const ruleCfg = config.rules[rule.id];
          const display = getEventSfxRuleDisplay(rule, isLiteBrand);
          const hasCustom = Boolean(ruleCfg.customTrackName);
          const isPlaying = controller.activeRuleId === rule.id;
          const isDragOver = dragRuleId === rule.id;
          const isBusy = busyRuleId === rule.id;
          const sourceLabel = hasCustom ? ruleCfg.customTrackName! : '内置轻提示音';

          return (
            <article
              key={rule.id}
              className={`d-radio-sfx-card is-accent-${rule.accent}${ruleCfg.enabled && config.enabled ? '' : ' is-off'}${isPlaying ? ' is-playing' : ''}${isDragOver ? ' is-dragover' : ''}`}
              onDragOver={e => {
                e.preventDefault();
                if (dragRuleId !== rule.id) setDragRuleId(rule.id);
              }}
              onDragLeave={() => {
                if (dragRuleId === rule.id) setDragRuleId(null);
              }}
              onDrop={e => {
                e.preventDefault();
                setDragRuleId(null);
                const file = e.dataTransfer.files?.[0];
                void handleFileSelected(rule.id, file);
              }}
            >
              <header className="d-radio-sfx-card-head">
                <div className="d-radio-sfx-card-title">
                  <span className="d-radio-sfx-code">{rule.code}</span>
                  <h4>{display.title}</h4>
                  {isPlaying && (
                    <span className="d-radio-live-badge">
                      {isDuckPulse ? '压音播报' : '播放中'}
                    </span>
                  )}
                </div>

                <label className="d-radio-switch is-compact">
                  <input
                    type="checkbox"
                    checked={ruleCfg.enabled}
                    onChange={e => controller.setRuleEnabled(rule.id, e.target.checked)}
                  />
                  <span>{ruleCfg.enabled ? '启用' : '关闭'}</span>
                </label>
              </header>

              <p className="d-radio-sfx-desc">{display.desc}</p>

              <div className="d-radio-sfx-row">
                <span className={`d-radio-sfx-source${hasCustom ? ' is-custom' : ''}`} title={sourceLabel}>
                  <Music2 size={12} aria-hidden="true" />
                  <span>{sourceLabel}</span>
                </span>

                <input
                  ref={el => {
                    fileInputsRef.current[rule.id] = el;
                  }}
                  type="file"
                  accept=".mp3,.wav,.ogg,audio/*"
                  hidden
                  onChange={e => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleFileSelected(rule.id, file);
                  }}
                />

                <div className="d-radio-sfx-actions">
                  <button
                    type="button"
                    className="d-button d-small d-radio-sfx-btn"
                    disabled={isBusy}
                    onClick={() => fileInputsRef.current[rule.id]?.click()}
                    title="导入本地音频文件替换当前规则提示音（也支持直接拖入卡片）"
                  >
                    <Upload size={11} aria-hidden="true" />
                    <span>{isBusy ? '保存中…' : hasCustom ? '更换音频' : '导入音频'}</span>
                  </button>

                  {hasCustom && (
                    <button
                      type="button"
                      className="d-button d-small d-radio-sfx-btn"
                      onClick={() => void controller.resetRuleAudio(rule.id)}
                      title="清除自定义音频并恢复内置轻提示音"
                    >
                      <RotateCcw size={11} aria-hidden="true" />
                      <span>恢复默认</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className={`d-button d-small d-radio-sfx-preview${isPlaying ? ' d-primary is-playing' : ''}`}
                    onClick={() => controller.previewRule(rule.id)}
                    title={hasBgm ? '试听当前提示音并测试背景音平滑闪避' : '试听当前提示音'}
                    aria-label={`试听触发 ${display.title}`}
                  >
                    <Play size={11} aria-hidden="true" />
                    <span>试听触发</span>
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
});
