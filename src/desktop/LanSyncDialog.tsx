// 青逝痕 Tenkinoko 制作
import { useState } from 'react';
import { Check, Copy, RefreshCw, Smartphone, Usb, Wifi } from 'lucide-react';
import { PRODUCT_BRAND } from '../brand/productBrand';
import { DesktopDialog } from './DesktopDialog';
import type { LanSyncBridge, LanSyncState } from './battleReports';

export function LanSyncDialog({
  open,
  state,
  api,
  onClose,
}: {
  open: boolean;
  state: LanSyncState;
  api: LanSyncBridge;
  onClose(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [usbBusy, setUsbBusy] = useState(false);
  const [copied, setCopied] = useState('');

  if (!open) return null;

  const primaryHost = state.addresses[0] ? `${state.addresses[0]}:${state.port}` : `127.0.0.1:${state.port}`;
  const usb = state.usbReverse;
  const loopbackTarget = usb?.loopbackTarget || `127.0.0.1:${state.port}`;
  const adbReverseCmd = `adb reverse tcp:${state.port} tcp:${state.port}`;

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api.setEnabled(!state.enabled);
    } finally {
      setBusy(false);
    }
  };

  const refreshPin = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api.refreshPin();
    } finally {
      setBusy(false);
    }
  };

  const runUsbReverse = async () => {
    if (busy || usbBusy || !api.setupUsbReverse) return;
    setUsbBusy(true);
    try {
      if (!state.enabled) {
        await api.setEnabled(true);
      }
      await api.setupUsbReverse();
    } finally {
      setUsbBusy(false);
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(''), 1800);
    } catch {
      setCopied('');
    }
  };

  const usbTone = usb?.status === 'ready'
    ? '#34d399'
    : usb?.status === 'unauthorized'
      ? '#fbbf24'
      : usb?.status === 'error'
        ? '#f87171'
        : '#64748b';
  const usbStatusText = !usb
    ? '当前客户端版本未内置自动 USB 隧道检测，可使用下方免调试或手动 ADB 命令直连'
    : usb.status === 'ready'
      ? `已自动转发 ${usb.devices.length} 台 USB 真机 → 手机端点击「填入 USB 直连 ${loopbackTarget}」输入配对码即连`
      : usb.status === 'unauthorized'
        ? `检测到未授权 USB 设备（${usb.unauthorized.length || 1} 台）：请在手机弹窗点击「允许 USB 调试」后重新检测`
        : usb.status === 'no-adb'
          ? '未检测到 ADB：可插线开手机「USB 网络共享」免调试直连，或安装 ADB 后执行下方命令'
          : usb.status === 'error'
            ? (usb.message || 'USB 转发失败，请重新插拔数据线后再试')
            : usb.status === 'no-device'
              ? '未发现已开启 USB 调试的手机；请确认数据线支持传输且已打开「USB 调试」'
              : (usb.message || '开启广播后将自动探测并打通 USB 调试手机隧道');

  return (
    <DesktopDialog open={open} title="无线战术副屏 · PC ↔ 安卓局域网 / USB 直连" onClose={onClose}>
      <div style={{ display: 'grid', gap: '12px', fontSize: '13px', maxWidth: '520px' }}>
        <p className="d-muted" style={{ margin: 0, lineHeight: 1.6 }}>
          免 Root 将手机或平板变为 {PRODUCT_BRAND.shortName} 实体战术副屏：电脑全屏打游戏无需切窗，手机实时镜像开局 Ban、自动跟打回合、同步干员算力榜，并支持战报一键存入手机相册。数据仅在家庭/内网或 USB 隧道传输，绝不出公网。
        </p>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            padding: '10px 12px',
            border: '1px solid #272e38',
            borderLeft: `3px solid ${state.enabled ? '#34d399' : '#64748b'}`,
            background: '#11151c',
            borderRadius: '2px',
          }}
        >
          <div>
            <strong style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#f1f5f9' }}>
              <Wifi size={15} />
              {state.enabled ? `局域网广播运行中（已连 ${state.peerCount} 台设备）` : '局域网广播未开启'}
            </strong>
            <small className="d-muted">
              {state.enabled ? '手机与电脑连接同一 Wi-Fi 后输入下方地址与 4 位配对码' : '点击右侧开启本机内网配对通道'}
            </small>
          </div>
          <button
            type="button"
            className={`d-button${state.enabled ? '' : ' d-primary'}`}
            disabled={busy}
            onClick={() => void toggle()}
          >
            {state.enabled ? '停止广播' : '开启无线副屏'}
          </button>
        </div>

        {state.error && <p className="d-warning" style={{ margin: 0 }}>{state.error}</p>}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr auto',
            gap: '10px',
            padding: '12px',
            border: '1px solid #272e38',
            background: '#0d1117',
            borderRadius: '2px',
          }}
        >
          <div style={{ display: 'grid', gap: '6px' }}>
            <span className="d-muted" style={{ fontSize: '11.5px' }}>本机内网地址（任选其一填入手机端）</span>
            {state.addresses.length > 0 ? (
              state.addresses.map(ip => {
                const target = `${ip}:${state.port}`;
                return (
                  <div key={ip} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <code style={{ fontSize: '14px', fontWeight: 700, color: '#00e5ff' }}>{target}</code>
                    <button
                      type="button"
                      className="d-button d-small"
                      onClick={() => void copyText(target, target)}
                    >
                      {copied === target ? <Check size={12} /> : <Copy size={12} />}
                      {copied === target ? '已复制' : '复制'}
                    </button>
                  </div>
                );
              })
            ) : (
              <span className="d-muted">未检测到局域网 IPv4，可使用下方 USB 数据线直连</span>
            )}
          </div>

          <div
            style={{
              display: 'grid',
              justifyItems: 'center',
              alignContent: 'center',
              gap: '4px',
              padding: '8px 14px',
              border: '1px solid rgba(255,230,0,0.4)',
              background: 'rgba(255,230,0,0.08)',
              borderRadius: '2px',
            }}
          >
            <span style={{ fontSize: '11px', color: '#cbd5e1' }}>4 位安全配对码</span>
            <strong
              style={{
                fontSize: '22px',
                letterSpacing: '0.18em',
                fontFamily: 'var(--font-mono)',
                color: '#ffe600',
              }}
            >
              {state.pin}
            </strong>
            <button type="button" className="d-button d-small" disabled={busy} onClick={() => void refreshPin()}>
              <RefreshCw size={11} />换码
            </button>
          </div>
        </div>

        <section
          aria-label="电脑无 Wi-Fi USB 数据线直连手机副屏"
          style={{
            display: 'grid',
            gap: '8px',
            padding: '10px 12px',
            border: '1px solid #272e38',
            borderLeft: `3px solid ${usbTone}`,
            background: '#0d1117',
            borderRadius: '2px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: '#f1f5f9' }}>
              <Usb size={14} color="#00e5ff" />
              电脑无 Wi-Fi · USB 数据线直连手机副屏
            </strong>
            {api.setupUsbReverse && (
              <button
                type="button"
                className="d-button d-small"
                disabled={busy || usbBusy}
                onClick={() => void runUsbReverse()}
              >
                <RefreshCw size={11} />
                {usbBusy ? '检测中…' : '重新检测 / 打通 USB 隧道'}
              </button>
            )}
          </div>

          <p
            style={{
              margin: 0,
              fontSize: '12px',
              lineHeight: 1.5,
              color: usb?.status === 'ready' ? '#6ee7b7' : usb?.status === 'unauthorized' ? '#fcd34d' : usb?.status === 'error' ? '#fca5a5' : '#94a3b8',
            }}
          >
            {usbStatusText}
          </p>

          <div style={{ display: 'grid', gap: '5px', paddingTop: '6px', borderTop: '1px dashed #232b36', fontSize: '11.5px', color: '#cbd5e1', lineHeight: 1.55 }}>
            <div>
              <strong style={{ color: '#ffe600' }}>① 免调试：</strong>
              插线后开启手机「USB 网络共享」，直接用上方列表新出现的内网 IP。
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <span>
                <strong style={{ color: '#00e5ff' }}>② USB 调试：</strong>
                开启手机 USB 调试，手机副屏填 <code>{loopbackTarget}</code>
              </span>
              <button
                type="button"
                className="d-button d-small"
                onClick={() => void copyText(adbReverseCmd, 'adb')}
                title={`复制手动端口转发命令：${adbReverseCmd}`}
              >
                {copied === 'adb' ? <Check size={11} /> : <Copy size={11} />}
                {copied === 'adb' ? '已复制命令' : `复制 ${adbReverseCmd}`}
              </button>
            </div>
          </div>
        </section>

        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', fontSize: '12px', lineHeight: 1.55 }}>
          <Smartphone size={14} style={{ flexShrink: 0, marginTop: '2px', color: '#94a3b8' }} />
          <span className="d-muted">
            在手机端打开「无线副屏同步」填入 <code>{primaryHost}</code>（或 USB <code>{loopbackTarget}</code>）与配对码 <code>{state.pin}</code>
          </span>
        </div>
      </div>
    </DesktopDialog>
  );
}
