// 青逝痕 Tenkinoko 制作
import { ChevronRight, Compass, Download, Megaphone, Sparkles, Wrench, X } from 'lucide-react';
import { DesktopDialog } from '../desktop/DesktopDialog';
import closureChibiUrl from './assets/closure-chibi.webp';

export const PLAZA_ANNOUNCEMENT_ID = 'v301-final-hotupdate-v325-v1';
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
            v3.0.1 末版热更新已推送｜这是 v3.0.1 最后一次热更新，下个全新 v3.2.5 版本即将推出，敬请期待！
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
      title="PRTS 工程部公告 // v3.0.1 末版热更新与 v3.2.5 新版本预告"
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
                <span>RHODES ISLAND · v3.0.1 末版热更与 v3.2.5 即将推出</span>
              </div>
              <h3>v3.0.1 迎来最后一次热更新，下个 v3.2.5 版本即将推出敬请期待</h3>
              <p className="wp-notice-hero-sub">本次热更已面向 v3.0.1 全四端推送 · 全服环境周报 /meta 同步开启真实对局汇聚</p>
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
              <strong>【⚠️ 重要通告：本次为 v3.0.1 最后一次热更新，下个 v3.2.5 版本即将推出敬请期待】</strong> 当前已向 <code>v3.0.1</code> 推送的在线补丁（完整版 <code>3.0.1-p8</code> / 纯净版 <code>3.0.1-p7</code>）为 <strong><code>v3.0.1</code> 的最后一版在线热更新</strong>。下个全新大版本 <strong><code>v3.2.5</code></strong> 即将正式推出，敬请期待！
            </p>
            <p>
              <strong>【本次 v3.0.1 末版热更新内容】</strong>
              <br />
              1. <strong>全四端匿名环境战报统计上报</strong>：Windows 与 Android 双端实局结算后默认静默回传脱敏体系、出装与策略样本（不含任何玩家昵称、账号或聊天记录，自动剔除入门协议与示例局），持续汇聚并点亮网页广场全新「06 环境周报」榜单；
              <br />
              2. <strong>2v2 首领伤害归因闭合与全端视觉收敛</strong>：实装带门槛约束的 2v2 首领比例归因拆分、席位色块分配伤害补齐与 <code>#11+</code> 四端导出闭合；全端战报走势/柱图/环图升级 1:1 动态视口与五级 MiSans 字阶清零微字，同步打磨低屏工坊预览弹窗、桌面悬浮窗、MuMu 贴边抽屉与移动端/无线副屏全向安全区。
            </p>
            <p>
              <strong>【网页广场同步升级】</strong> 网页广场现已上线 <strong>06 环境周报（/meta）</strong> 与全新零闪烁四向网格激光扫屏开屏体验，支持按赛季序列、同盟/独立模拟与官方难度查阅全服体系胜率、干员热门出装与策略分队统计，欢迎博士前往查看与投稿共创！
            </p>
          </div>

          <div className="wp-notice-tip" role="note">
            ✦ 覆盖升级提示：待全新 <code>v3.2.5</code> 正式安装包发布后直接覆盖安装即可，原有本地收藏阵容、历史战报与偏好设置均将自动保留。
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
