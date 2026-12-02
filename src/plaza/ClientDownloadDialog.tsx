// 青逝痕 Tenkinoko 制作
import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CloudDownload,
  Copy,
  ExternalLink,
  Info,
  Monitor,
  Radio,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { DesktopDialog } from '../desktop/DesktopDialog';

export const QUARK_DOWNLOAD_URL = 'https://pan.quark.cn/s/ef6c74639c03';
export const OFFICIAL_QQ_GROUP = '1042680905';

export function ClientDownloadDialog({
  open,
  onClose,
  onCopied,
}: {
  open: boolean;
  onClose(): void;
  onCopied?(msg: string): void;
}) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedQq, setCopiedQq] = useState(false);
  const urlTimerRef = useRef<number | null>(null);
  const qqTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (urlTimerRef.current !== null) window.clearTimeout(urlTimerRef.current);
    if (qqTimerRef.current !== null) window.clearTimeout(qqTimerRef.current);
  }, []);

  if (!open) return null;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(QUARK_DOWNLOAD_URL);
      setCopiedUrl(true);
      onCopied?.('已复制夸克网盘下载地址');
      if (urlTimerRef.current !== null) window.clearTimeout(urlTimerRef.current);
      urlTimerRef.current = window.setTimeout(() => {
        urlTimerRef.current = null;
        setCopiedUrl(false);
      }, 1600);
    } catch {
      onCopied?.('复制失败，请手动选中夸克网盘链接复制');
    }
  };

  const handleCopyQq = async () => {
    try {
      await navigator.clipboard.writeText(OFFICIAL_QQ_GROUP);
      setCopiedQq(true);
      onCopied?.(`已复制官方 QQ 群号：${OFFICIAL_QQ_GROUP}`);
      if (qqTimerRef.current !== null) window.clearTimeout(qqTimerRef.current);
      qqTimerRef.current = window.setTimeout(() => {
        qqTimerRef.current = null;
        setCopiedQq(false);
      }, 1600);
    } catch {
      onCopied?.(`复制失败，请手动输入群号：${OFFICIAL_QQ_GROUP}`);
    }
  };

  return (
    <DesktopDialog title="获取 PRTS Stronghold 客户端" onClose={onClose}>
      <div className="wp-dl-modal">
        <div className="wp-dl-notice" role="note">
          <div className="wp-dl-notice-head">
            <Info size={16} />
            <strong>SERVER OFFLOAD // 公益服务器分流与热更新说明</strong>
          </div>
          <p>
            本站为作者个人维护的免费公益战术社区。为避免大体积桌面端 / Android 安装包占满源站带宽、保证阵容广场与评论区稳定秒开，安装包由
            <strong>夸克网盘</strong>与<strong>官方 QQ 群文件</strong>双通道分流提供；首次安装基础版后，后续补丁均支持客户端内在线静默热更新。
          </p>
        </div>

        <div className="wp-dl-channels">
          <article className="wp-dl-channel-card is-quark">
            <div className="wp-dl-channel-head">
              <span className="wp-dl-channel-tag">CHANNEL 01 · 免登录直下</span>
              <strong>夸克网盘高速分流</strong>
            </div>
            <p className="wp-dl-channel-desc">
              内含 Windows 完整版 / Lite 卫戍战报仪 / Android APK 全平台安装包。
            </p>
            <div className="wp-dl-code-box">
              <code>{QUARK_DOWNLOAD_URL}</code>
            </div>
            <div className="wp-dl-channel-actions">
              <a
                className="wp-endfield-btn wp-dl-go"
                href={QUARK_DOWNLOAD_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                <CloudDownload size={14} />
                <span>前往夸克网盘</span>
                <ExternalLink size={13} />
              </a>
              <button type="button" className="d-button d-small" onClick={() => void handleCopyUrl()}>
                {copiedUrl ? <Check size={13} /> : <Copy size={13} />}
                <span>{copiedUrl ? '已复制' : '复制链接'}</span>
              </button>
            </div>
          </article>

          <article className="wp-dl-channel-card is-qq">
            <div className="wp-dl-channel-head">
              <span className="wp-dl-channel-tag">CHANNEL 02 · 群文件实时同步</span>
              <strong>官方 QQ 群文件下载</strong>
            </div>
            <div className="wp-dl-qq-plate" aria-label={`官方 QQ 群号 ${OFFICIAL_QQ_GROUP}`}>
              <small>OFFICIAL QQ GROUP</small>
              <strong>{OFFICIAL_QQ_GROUP}</strong>
            </div>
            <p className="wp-dl-channel-desc">
              群文件实时同步最新安装包、版本更新说明与序列 I 实战阵容交流。
            </p>
            <div className="wp-dl-channel-actions">
              <button
                type="button"
                className="wp-cyan-btn"
                onClick={() => void handleCopyQq()}
              >
                {copiedQq ? <Check size={14} /> : <Users size={14} />}
                <span>{copiedQq ? '已复制群号' : `复制 QQ 群号 ${OFFICIAL_QQ_GROUP}`}</span>
              </button>
            </div>
          </article>
        </div>

        <div className="wp-dl-matrix">
          <article className="wp-dl-platform">
            <div className="wp-dl-platform-head">
              <span className="wp-dl-icon is-gold"><Monitor size={17} /></span>
              <div>
                <strong>Windows 完整版 (PRTS Stronghold)</strong>
                <small>全功能桌面战术终端</small>
              </div>
            </div>
            <ul>
              <li><ShieldCheck size={13} />5 域终端、开局本机 WinRT 原生 OCR 自动读 Ban</li>
              <li><Radio size={13} />实时四席战报与超几何牌库概率、<code>Ctrl+Shift+F10</code> 置顶穿透微缩 HUD</li>
              <li><Check size={13} />MuMu 右侧贴边战术抽屉（<code>mumu-drawer</code>）单屏无遮挡跟打</li>
            </ul>
          </article>

          <article className="wp-dl-platform">
            <div className="wp-dl-platform-head">
              <span className="wp-dl-icon is-cyan"><Radio size={17} /></span>
              <div>
                <strong>Windows 纯净版 (Stronghold Lite · 卫戍战报仪)</strong>
                <small>极简战报计数与概率监测</small>
              </div>
            </div>
            <ul>
              <li><Check size={13} />极简纯战报 + 牌库超几何抽卡概率</li>
              <li><Check size={13} />置顶穿透微缩 HUD 与 MuMu 窄轨贴边（<code>rail</code>）</li>
              <li><Check size={13} />独立签名发布，彻底剥离攻略与副屏，专注轻量化实时战报</li>
            </ul>
          </article>

          <article className="wp-dl-platform">
            <div className="wp-dl-platform-head">
              <span className="wp-dl-icon is-emerald"><Smartphone size={17} /></span>
              <div>
                <strong>Android 免 Root 随行/副屏端</strong>
                <small>同局域网无线配对连接</small>
              </div>
            </div>
            <ul>
              <li><Check size={13} />配对连接 PC 完整版化身横屏无线战术副屏与战报相册同步</li>
              <li><Check size={13} />实时同步回合跟打指令、站位参考与战报记录</li>
              <li><Check size={13} />全端互通 <code>PRTS#</code> 13 字云端短码与 <code>PRTS1-</code> 离线分享码</li>
            </ul>
          </article>
        </div>

        <div className="wp-dl-actions">
          <button type="button" className="d-button" onClick={onClose}>关闭窗口</button>
        </div>
      </div>
    </DesktopDialog>
  );
}
