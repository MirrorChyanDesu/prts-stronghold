// 青逝痕 Tenkinoko 制作
import { Compass, Megaphone, Sparkles, Users, Wrench, X } from 'lucide-react';
import { DesktopDialog } from '../desktop/DesktopDialog';
import closureChibiUrl from './assets/closure-chibi.webp';

export const PLAZA_ANNOUNCEMENT_ID = 'seq1-launch-v1';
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
            <span>工程部通告</span>
          </span>
          <button type="button" className="wp-notice-text" onClick={onOpenDetail}>
            「序列 I」新版本刚上线，当前实战阵库仍在开荒补全中——全靠各位博士分享独家神阵撑场子啦，万分感谢每一份支援！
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
      title="PRTS 工程部公告 // 序列 I 开荒支援令"
      onClose={onClose}
      contentClassName="wp-notice-dialog-content"
    >
      <div className="wp-notice-dialog">
        <div className="wp-notice-hero">
          <div className="wp-notice-hero-text">
            <div className="wp-notice-hero-eyebrow">
              <Sparkles size={13} aria-hidden="true" />
              <span>RHODES ISLAND · 工程部紧急广播</span>
            </div>
            <h3>博士——新版本刚上线，阵库急需支援！</h3>
            <p className="wp-notice-hero-sub">《卫戍协议 · 序列 I》开放阵容广场 · 感谢每一份来援</p>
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
            欢迎来到 PRTS Stronghold「序列 I」全新版本！新赛季干员、装备与盟约体系刚完成接入，站长和可露希尔工程部还在连夜核对调优。目前「序列 I」广场里的实战阵容还比较少、体系也远不算齐全，暂时还没法做到“开局一搜啥都有”，还请各位博士多多包涵 m(_ _)m
          </p>
          <p>
            一个人的理智终究有限，但罗德岛有千千万万位足智多谋的博士！无论你手里是稳吃烂分的轮椅公式、刚开发出的整活黑科技，还是能一锤定音的高难破局神阵，都非常欢迎在电脑端打开「在线配阵」把思路发布到广场，或者生成 13 字短分享码丢进群里互通有无。
          </p>
          <p>
            每一份被上传、被点赞、被复刻的阵容，都是在帮后来开荒的博士少走一次弯路。新版本开荒全靠各位博士鼎力相助——工程部全体（以及正在喝第 N 杯源石浓缩咖啡的站长）向大家致以十二万分的感谢！
          </p>
        </div>

        <div className="wp-notice-tip" role="note">
          ✦ 历史归档提示：旧赛季「序列 0」的经典攻略依然完整保留，可在首页速查或阵容广场随时切换回看。
        </div>

        <div className="wp-notice-dialog-actions">
          {isDesktopViewport && (
            <button type="button" className="d-button d-primary" onClick={onOpenWorkshop}>
              <Wrench size={14} aria-hidden="true" />
              <span>立即前往「在线配阵」投稿</span>
            </button>
          )}
          <button type="button" className="d-button" onClick={onOpenPlaza}>
            <Compass size={14} aria-hidden="true" />
            <span>去阵容广场逛逛</span>
          </button>
          <button type="button" className="d-button" onClick={onOpenDownload}>
            <Users size={14} aria-hidden="true" />
            <span>加入交流 QQ 群</span>
          </button>
          <button type="button" className="d-text-button" onClick={onClose}>
            收到，先去开荒
          </button>
        </div>
      </div>
    </DesktopDialog>
  );
}
