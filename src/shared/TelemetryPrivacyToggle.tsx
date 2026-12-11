// 青逝痕 Tenkinoko 制作
// Transparent privacy toggle shared across all 4 clients (Desktop Full/Lite + Android Full/Lite).
// Reuses existing .d-sysmenu-font-seg / .m-sysmenu-font-seg segmented classes so all 4 terminal themes
// and 3 font scales stay 100% visually native with zero hardcoded dark hexes.

import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { TELEMETRY_PRIVACY_DESCRIPTION } from '../desktop/aiTraceReporter';
import { isMetaTelemetryEnabled, setMetaTelemetryEnabled } from '../desktop/metaTelemetryReporter';

const TELEMETRY_PREF_EVENT = 'prts:telemetry-pref-changed';

export interface TelemetryPrivacyToggleProps {
  variant: 'desktop' | 'mobile';
}

export function TelemetryPrivacyToggle({ variant }: TelemetryPrivacyToggleProps) {
  const [enabled, setEnabled] = useState<boolean>(() => isMetaTelemetryEnabled());

  useEffect(() => {
    const sync = () => setEnabled(isMetaTelemetryEnabled());
    window.addEventListener(TELEMETRY_PREF_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(TELEMETRY_PREF_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const applyChoice = (next: boolean) => {
    if (next === enabled) return;
    setMetaTelemetryEnabled(next);
    setEnabled(next);
    try {
      window.dispatchEvent(new Event(TELEMETRY_PREF_EVENT));
    } catch {
      // ignore
    }
  };

  if (variant === 'desktop') {
    return (
      <div className="d-sysmenu-section">
        <div className="d-sysmenu-label-row">
          <span className="d-sysmenu-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <ShieldCheck size={12} />
            <span>匿名对局统计与备战摘要</span>
          </span>
        </div>
        <div
          className="d-sysmenu-font-seg"
          role="radiogroup"
          aria-label="匿名对局统计与备战摘要上传开关"
          style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
        >
          <button
            type="button"
            role="radio"
            aria-checked={enabled}
            className={enabled ? 'is-active' : undefined}
            onClick={() => applyChoice(true)}
          >
            <strong>已开启</strong>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={!enabled}
            className={!enabled ? 'is-active' : undefined}
            onClick={() => applyChoice(false)}
          >
            <strong>已关闭</strong>
          </button>
        </div>
        <p
          style={{
            margin: '6px 0 0',
            fontSize: 11,
            lineHeight: 1.48,
            color: 'var(--tt-text-muted, var(--tt-muted, #94a3b8))',
          }}
        >
          {TELEMETRY_PRIVACY_DESCRIPTION}
        </p>
      </div>
    );
  }

  return (
    <div className="m-sysmenu-theme-row m-sysmenu-font-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span className="m-sysmenu-row-label">
          <ShieldCheck size={13} />
          <span>匿名对局统计与备战摘要</span>
        </span>
      </div>
      <div
        className="m-sysmenu-font-seg"
        role="radiogroup"
        aria-label="匿名对局统计与备战摘要上传开关"
        style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}
      >
        <button
          type="button"
          role="radio"
          aria-checked={enabled}
          className={enabled ? 'is-active' : undefined}
          onClick={() => applyChoice(true)}
        >
          <strong>已开启</strong>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={!enabled}
          className={!enabled ? 'is-active' : undefined}
          onClick={() => applyChoice(false)}
        >
          <strong>已关闭</strong>
        </button>
      </div>
      <p
        style={{
          margin: 0,
          fontSize: 11,
          lineHeight: 1.5,
          color: 'var(--mtt-muted, var(--tt-text-muted, #94a3b8))',
        }}
      >
        {TELEMETRY_PRIVACY_DESCRIPTION}
      </p>
    </div>
  );
}
