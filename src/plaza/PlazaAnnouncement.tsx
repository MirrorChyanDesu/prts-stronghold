// 青逝痕 Tenkinoko 制作
import { Compass, Download, Megaphone, Sparkles, Wrench, X } from 'lucide-react';
import { DesktopDialog } from '../desktop/DesktopDialog';
import closureChibiUrl from './assets/closure-chibi.webp';

export const PLAZA_ANNOUNCEMENT_ID = 'v301-hotupdate-notice-v1';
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
        <div className="wp-notice-lead">
          <span className="wp-notice-dot" aria-hidden="true" />
          <span className="wp-notice-badge">
            <Megaphone size={12} aria-hidden="true" />
            <span>版本通告</span>
          </span>
          <button type="button" className="wp-notice-text" onClick={onOpenDetail}>
            v3.0.0 全端热更已下发（双栏跟打 / 三档护眼大字 / 四套主题直享）· 安卓 VPN 防断连、平板副屏主机、PC 悬浮窗唤回主窗与 USB 隧道等底层功能须安装 v3.0.1 方可加载
          </button>
        </div>

        <div className="wp-notice-actions">
          <button type="button" className="wp-notice-btn is-detail" onClick={onOpenDetail}>
            <span>查看完整公告</span>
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
      title="PRTS 工程部公告 // v3.0.0 热更下发与 v3.0.1 专属底层功能说明"
      onClose={onClose}
      contentClassName="wp-notice-dialog-content"
    >
      <div className="wp-notice-dialog">
        <div className="wp-notice-hero">
          <div className="wp-notice-hero-text">
            <div className="wp-notice-hero-eyebrow">
              <Sparkles size={13} aria-hidden="true" />
              <span>RHODES ISLAND · 版本更新与热更边界说明</span>
            </div>
            <h3>v3.0.0 热更已直推，底层原生功能须装 v3.0.1</h3>
            <p className="wp-notice-hero-sub">界面新功能免重装自动生效 · 原生抓包/副屏/窗口修复仅限 v3.0.1 底壳加载</p>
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
            <strong>【v3.0.0 在线热更直享 · 免重装自动加载】</strong> 已安装 <code>v3.0.0</code> 的博士打开客户端即可通过双源热更直接获得：<strong>跟打双栏阶段目标预告与可视化转职合成卡</strong>、<strong>全端三档护眼大字调节</strong>（支持 <code>Ctrl ± / 0</code>）、<strong>新增「卫戍协议终端」「乌萨斯齐心团」四套终端主题</strong>、<strong>桌面 HUD 情报 3 近波 + 4/9/14/15 动态终局定锚与前 6 单卡同名独立 DPS 统计</strong>，以及 <strong>67 名自选外援与全端黑话/拼音精准检索</strong>。
          </p>
          <p>
            <strong>【⚠️ 只有安装 v3.0.1 新版客户端才能加载的底层功能】</strong> 受操作系统原生权限与主进程安全边界限制，以下底层能力<strong>无法通过 UI 热更加载</strong>，需要体验或遇到对应问题的博士请下载安装 <code>v3.0.1</code>：
            <br />
            1. <strong>Android 端（v3.0.1 APK）</strong>：本地 VPN 抓包防空转卡死与纯 <code>RST</code> 防断连大退、重连与外部加速器冲突智能区分、悬浮窗输入框首点直弹软键盘、<strong>平板充当局域网无线副屏主机</strong>（免电脑直连手机副屏）、手机端回合与盟约 OCR 漏识修复；
            <br />
            2. <strong>Windows PC 端（v3.0.1 EXE）</strong>：桌面 HUD 贴底锚点记忆恢复、HUD 顶栏「主窗」一键唤回与关窗防失联、<strong>PC ↔ 安卓 USB 数据线一键自动端口转发隧道</strong>、Windows 原生禁选 OCR 漏识修复、Python 抓包核心 <code>wire</code> 与弱网连接池加固。
          </p>
          <p>
            同时网页端 <strong>05 共创留言板</strong>已正式开放，「序列 I」实战阵库仍在火热开荒中——非常欢迎各位博士在「在线配阵」分享独家轮椅公式或高难神阵，每一份投稿都在帮后来的博士少走弯路！
          </p>
        </div>

        <div className="wp-notice-tip" role="note">
          ✦ 覆盖升级不丢数据：Windows 端解压新包、Android 端直接覆盖安装同名 <code>v3.0.1</code> APK，原有本地收藏阵容与偏好设置均自动保留。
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
