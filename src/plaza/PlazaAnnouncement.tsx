// 青逝痕 Tenkinoko 制作
import { ChevronRight, Compass, Download, Megaphone, Sparkles, Wrench, X } from 'lucide-react';
import { DesktopDialog } from '../desktop/DesktopDialog';
import closureChibiUrl from './assets/closure-chibi.webp';

export const PLAZA_ANNOUNCEMENT_ID = 'v301-hotupdate-cutoff-v2';
export const PLAZA_ANNOUNCEMENT_STORAGE_KEY = 'prts-plaza-notice-dismissed';

export function readAnnouncementDismissed(): boolean {
  try {
    return typeof localStorage !== 'undefined'
      && localStorage.getItem(PLAZA_ANNOUNCEMENT_STORAGE_KEY) === PLAZA_ANNOUNCEMENT_ID;
  } catch {
    return false;
  }
}

export function writeAnnouncementDismissed(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PLAZA_ANNOUNCEMENT_STORAGE_KEY, PLAZA_ANNOUNCEMENT_ID);
    }
  } catch {
    // ignore storage errors
  }
}

export function PlazaAnnouncementBar({
  isDesktopViewport,
  onOpenDetail,
  onOpenWorkshop,
  onDismiss,
}: {
  isDesktopViewport: boolean;
  onOpenDetail(): void;
  onOpenWorkshop(): void;
  onDismiss(): void;
}) {
  return (
    <section className="wp-notice-bar" role="region" aria-label="站点公告">
      <div className="wp-notice-bar-inner">
        <button
          type="button"
          className="wp-notice-lead"
          onClick={onOpenDetail}
          aria-label="查看完整版本公告"
        >
          <span className="wp-notice-dot" aria-hidden="true" />
          <span className="wp-notice-badge">
            <Megaphone size={12} aria-hidden="true" />
            <span>版本通告</span>
          </span>
          <span className="wp-notice-text">
            v3.0.1 正式发布｜当前 v3.0.0 补丁为最后一版热更新，后续热更仅向 v3.0.1 推送 · 含 HUD 缩高零遮挡穿透、26/26 盟约 OCR 与安卓 VPN/平板副屏重构
          </span>
        </button>

        <div className="wp-notice-actions">
          <button
            type="button"
            className="wp-notice-btn is-detail"
            onClick={onOpenDetail}
            aria-label="查看完整公告"
          >
            <span className="wp-notice-detail-full">查看完整公告</span>
            <span className="wp-notice-detail-short">详情</span>
            <ChevronRight size={12} className="wp-notice-detail-chev" aria-hidden="true" />
          </button>
          {isDesktopViewport && (
            <button type="button" className="wp-notice-btn is-primary" onClick={onOpenWorkshop}>
              <Wrench size={12} aria-hidden="true" />
              <span>去投稿阵容</span>
            </button>
          )}
          <button
            type="button"
            className="wp-notice-close"
            aria-label="收起站点公告"
            title="收起公告（可在页脚重新查看）"
            onClick={onDismiss}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}

export function PlazaAnnouncementDialog({
  open,
  isDesktopViewport,
  onClose,
  onOpenWorkshop,
  onOpenPlaza,
  onOpenDownload,
}: {
  open: boolean;
  isDesktopViewport: boolean;
  onClose(): void;
  onOpenWorkshop(): void;
  onOpenPlaza(): void;
  onOpenDownload(): void;
}) {
  if (!open) return null;

  return (
    <DesktopDialog
      title="PRTS 工程部公告 // v3.0.1 底层重构发布与 v3.0.0 停止后续热更通知"
      onClose={onClose}
      dialogClassName="wp-flex-dialog wp-notice-dialog-shell"
      contentClassName="wp-notice-dialog-content"
    >
      <div className="wp-notice-dialog">
        <div className="wp-notice-dialog-scroll">
          <div className="wp-notice-hero">
            <div className="wp-notice-hero-text">
              <div className="wp-notice-hero-eyebrow">
                <Sparkles size={13} aria-hidden="true" />
                <span>RHODES ISLAND · v3.0.1 正式发布与热更迁移通知</span>
              </div>
              <h3>v3.0.0 已达末版热更，后续热更新仅推送 v3.0.1</h3>
              <p className="wp-notice-hero-sub">请尽快覆盖升级至 v3.0.1 · 原生抓包/副屏/透明穿透与 26/26 OCR 全面重构</p>
            </div>
            <img
              src={closureChibiUrl}
              alt="全能的可露希尔 Q版立绘"
              className="wp-notice-mascot"
              decoding="async"
            />
          </div>

          <div className="wp-notice-letter">
            <p>
              <strong>【⚠️ 重要：v3.0.0 停止后续热更，未来热更仅推 v3.0.1】</strong> 当前已向 <code>v3.0.0</code> 下发的在线补丁（PC 完整版 <code>3.0.0-p9</code> / 安卓完整版 <code>3.0.0-p7</code> / PC Lite <code>3.0.0-p7</code> / 安卓 Lite <code>3.0.0-p6</code>）为 <strong><code>v3.0.0</code> 底壳的最后一版热更新</strong>。后续所有新功能、赛季适配与在线热更将<strong>仅面向 <code>v3.0.1</code> 及以上版本推送</strong>，请仍在使用 <code>v3.0.0</code> 的博士尽快覆盖升级。
            </p>
            <p>
              <strong>【相比 v3.0.0 的底层原生重构（仅安装 v3.0.1 生效）】</strong>
              <br />
              1. <strong>Windows PC 端（v3.0.1 EXE）</strong>：重构桌面 HUD 物理自适应缩高与透明区零遮挡鼠标穿透（彻底根治底部吞点击）、贴底锚点恢复与顶栏「主窗」一键唤回；重构原生禁选 OCR 网格缺口像素补全 <code>26/26</code> 与双屏自动补扫；新增 <strong>PC ↔ 安卓 USB 数据线一键自动端口转发隧道</strong>，同步加固内置抓包核心与弱网连接池；
              <br />
              2. <strong>Android 端（v3.0.1 APK）</strong>：重构本地 VPN 抓包核心，根治高负载空转卡死与纯 <code>RST</code> 防断连大退，支持重连自识别（API 26–35）与外部加速器冲突精准拦截；新增 <strong>平板充当局域网无线副屏主机</strong>（免电脑直连手机副屏）；修复横屏悬浮窗首点不弹软键盘、迷你条失跟与窄字距 OCR 漏识。
            </p>
            <p>
              <strong>【全端交互重构与网页广场升级（v3.0.1 原生内置）】</strong> 重构「01 战术跟打」双栏阶段预告、可视化转职合成卡与卡片减负（消灭双滚轮与 HUD 常态滚轮），DPS 扩至前 6 单卡且统一同席位双同名干员独立统计；全端新增四套终端主题、三档护眼大字（<code>Ctrl ± / 0</code>）、67 名自选外援与黑话/拼音精准检索，首屏体积大瘦身；网页端 <strong>05 共创留言板</strong>已正式开放，欢迎博士投稿共创！
            </p>
          </div>

          <div className="wp-notice-tip" role="note">
            ✦ 覆盖升级不丢数据：Windows 端解压覆盖新包、Android 端直接覆盖安装同名 <code>v3.0.1</code> APK，原有本地收藏阵容、历史战报与偏好设置均自动保留。
          </div>
        </div>

        <div className="wp-notice-dialog-actions">
          <button type="button" className="d-button d-primary" onClick={onOpenDownload}>
            <Download size={14} aria-hidden="true" />
            <span>获取 v3.0.1 客户端安装包</span>
          </button>
          {isDesktopViewport && (
            <button type="button" className="d-button" onClick={onOpenWorkshop}>
              <Wrench size={14} aria-hidden="true" />
              <span>前往「在线配阵」投稿</span>
            </button>
          )}
          <button type="button" className="d-button" onClick={onOpenPlaza}>
            <Compass size={14} aria-hidden="true" />
            <span>去阵容广场逛逛</span>
          </button>
          <button type="button" className="d-text-button" onClick={onClose}>
            收到，关闭公告
          </button>
        </div>
      </div>
    </DesktopDialog>
  );
}
