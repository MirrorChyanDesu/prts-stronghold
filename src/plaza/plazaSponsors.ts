// 青逝痕 Tenkinoko 制作

export type SponsorSource = 'afdian' | 'early';

export type SponsorTierId = 'spark' | 'surge' | 'amber' | 'originium';

export interface SponsorRecord {
  /** 公开展示昵称 */
  name: string;
  /** 单笔或记录金额（人民币元） */
  amount: number;
  /** 赞助渠道：爱发电 / 早期赞助 */
  source: SponsorSource;
  /** 可选自定义展示标签（如“早期赞助”） */
  badge?: string;
}

export interface SponsorTierMeta {
  id: SponsorTierId;
  label: string;
  minAmount: number;
}

export interface ResolvedSponsorEntry {
  id: string;
  name: string;
  amount: number;
  amountText: string;
  tier: SponsorTierId;
  tierLabel: string;
  source: SponsorSource;
  isEarly: boolean;
  tooltip: string;
}

export const SPONSOR_TIER_TABLE: readonly SponsorTierMeta[] = [
  { id: 'originium', label: '核心后勤', minAmount: 30 },
  { id: 'amber', label: '琥珀补给', minAmount: 20 },
  { id: 'surge', label: '算力超频', minAmount: 10 },
  { id: 'spark', label: '源石微充', minAmount: 0 },
] as const;

/**
 * 网页广场公益赞助特别鸣谢名单（不含任何订单号、用户 ID 等私密字段）
 * - 爱发电账单核对基线：2026-11-30 ~ 2026-12-07（6 位）
 * - 早期公益赞助：2 位
 */
export const SPONSOR_RECORDS: readonly SponsorRecord[] = [
  // 爱发电赞助名单
  { name: '浅巷墨漓乀', amount: 30, source: 'afdian' },
  { name: '雪芙不吃泡芙', amount: 10, source: 'afdian' },
  { name: '爱发电用户_6f7d3', amount: 5, source: 'afdian' },
  { name: '爱发电用户_NCud', amount: 5, source: 'afdian' },
  { name: '11awa', amount: 5, source: 'afdian' },
  { name: 'Kira', amount: 5, source: 'afdian' },
  // 早期赞助名单
  { name: '鱿鱼丝', amount: 20, source: 'early' },
  { name: '不理我，行！', amount: 10, source: 'early' },
] as const;

export function resolveSponsorTier(amount: number): SponsorTierId {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (safe >= 30) return 'originium';
  if (safe >= 20) return 'amber';
  if (safe >= 10) return 'surge';
  return 'spark';
}

export function getSponsorTierLabel(tier: SponsorTierId): string {
  return SPONSOR_TIER_TABLE.find(item => item.id === tier)?.label ?? '源石微充';
}

export function formatSponsorAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100) / 100) : 0;
  if (Number.isInteger(safe)) {
    return `¥${safe}`;
  }
  return `¥${safe.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}`;
}

/**
 * 合并同名赞助记录、计算累计金额与视觉档位，并按总金额降序排列（同额保留原序）。
 */
export function buildSponsorWallEntries(
  records: readonly SponsorRecord[] = SPONSOR_RECORDS,
): ResolvedSponsorEntry[] {
  const merged = new Map<
    string,
    { name: string; amount: number; source: SponsorSource; isEarly: boolean; firstIndex: number }
  >();

  records.forEach((rec, idx) => {
    const cleanName = String(rec.name ?? '').trim();
    const numericAmount = Number(rec.amount);
    if (!cleanName || !Number.isFinite(numericAmount) || numericAmount <= 0) return;
    const key = cleanName.toLowerCase();
    const existing = merged.get(key);
    if (existing) {
      existing.amount = Math.round((existing.amount + numericAmount) * 100) / 100;
      if (rec.source === 'early') existing.isEarly = true;
    } else {
      merged.set(key, {
        name: cleanName,
        amount: Math.round(numericAmount * 100) / 100,
        source: rec.source,
        isEarly: rec.source === 'early',
        firstIndex: idx,
      });
    }
  });

  return Array.from(merged.values())
    .sort((a, b) => {
      if (b.amount !== a.amount) return b.amount - a.amount;
      return a.firstIndex - b.firstIndex;
    })
    .map((item, idx) => {
      const tier = resolveSponsorTier(item.amount);
      const tierLabel = getSponsorTierLabel(tier);
      const amountText = formatSponsorAmount(item.amount);
      const sourceText = item.isEarly ? '早期赞助' : '爱发电赞助';
      return {
        id: `sp-${idx}-${item.name}`,
        name: item.name,
        amount: item.amount,
        amountText,
        tier,
        tierLabel,
        source: item.source,
        isEarly: item.isEarly,
        tooltip: `${item.name} · ${amountText}（${tierLabel} / ${sourceText}）· 感谢支持 PRTS Stronghold 公益维护`,
      };
    });
}

export const RESOLVED_SPONSOR_ENTRIES: readonly ResolvedSponsorEntry[] = buildSponsorWallEntries(SPONSOR_RECORDS);
