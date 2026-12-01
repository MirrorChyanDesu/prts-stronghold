// 青逝痕 Tenkinoko 制作
import { useState } from 'react';
import { Check, Copy, ExternalLink, Info, Monitor, Radio, ShieldCheck, Smartphone } from 'lucide-react';
import { DesktopDialog } from '../desktop/DesktopDialog';

export const QUARK_DOWNLOAD_URL = 'https://pan.quark.cn/s/ef6c74639c03';

export function ClientDownloadDialog({
  open,
  onClose,
  onCopied,
}: {
  open: boolean;
  onClose(): void;
  onCopied?(msg: string): void;
}) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(QUARK_DOWNLOAD_URL);
      setCopied(true);
      onCopied?.('已复制夸克网盘下载地址');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      onCopied?.('复制失败，请手动选中下方网盘链接复制');
    }
  };

  return (
    <DesktopDialog title="下载 PRTS Stronghold 客户端" onClose={onClose}>
      <div className="wp-dl-modal">
        <div className="wp-dl-notice" role="note">
          <div className="wp-dl-notice-head">
            <Info size={16} />
            <strong>网盘分流与服务器负载说明</strong>
          </div>
          <p>
            本站为作者个人维护的免费公益战术社区。为避免大体积客户端安装包直链占满服务器带宽与并发负载、确保全站阵容同步、图鉴查询与评论区稳定秒开，
            <strong>Windows 桌面端与 Android 安装包统一使用夸克网盘进行高速分流</strong>。
          </p>
          <p className="wp-dl-notice-sub">
            只需下载安装一次基础版本，后续阵库扩展与功能补丁均支持在客户端内直接在线热更新，无需反复重下。
          </p>
        </div>

        <div className="wp-dl-platforms">
          <article className="wp-dl-platform">
            <div className="wp-dl-platform-head">
              <span className="wp-dl-icon is-gold"><Monitor size={18} /></span>
              <div>
                <strong>Windows 桌面全能端</strong>
                <small>推荐 PC 玩家 · 免安装绿色包 / 安装包</small>
              </div>
            </div>
            <ul>
              <li><ShieldCheck size={13} />开局本地自动识别本局 Ban 选（零注入、不上传抓包）</li>
              <li><Radio size={13} />实时四席战报统计、牌库超几何概率与 MuMu 右侧贴边抽屉</li>
              <li><Check size={13} />Ctrl+Shift+F10 置顶穿透微缩浮窗，单屏打游戏零切屏</li>
            </ul>
          </article>

          <article className="wp-dl-platform">
            <div className="wp-dl-platform-head">
              <span className="wp-dl-icon is-cyan"><Smartphone size={18} /></span>
              <div>
                <strong>Android 无线战术副屏端</strong>
                <small>免 Root · 同局域网直连 PC</small>
              </div>
            </div>
            <ul>
              <li><Check size={13} />手机横屏化身专属副屏跟打终端，大屏游戏不遮挡</li>
              <li><Check size={13} />同步当前回合指令、阵容站位与装备提示</li>
              <li><Check size={13} />与网页端 / PC 端共用 PRTS1 分享码与社区账号</li>
            </ul>
          </article>
        </div>

        <div className="wp-dl-link-box">
          <span className="wp-dl-link-label">夸克网盘分享地址</span>
          <div className="wp-dl-link-row">
            <code>{QUARK_DOWNLOAD_URL}</code>
            <button type="button" className="d-button d-small" onClick={() => void handleCopy()}>
              {copied ? <Check size={13} /> : <Copy size={13} />}
              <span>{copied ? '已复制' : '复制链接'}</span>
            </button>
          </div>
        </div>

        <div className="wp-dl-actions">
          <button type="button" className="d-button" onClick={onClose}>暂不下载</button>
          <a
            className="wp-cta-primary wp-dl-go"
            href={QUARK_DOWNLOAD_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span>前往夸克网盘下载</span>
            <ExternalLink size={14} />
          </a>
        </div>
      </div>
    </DesktopDialog>
  );
}
