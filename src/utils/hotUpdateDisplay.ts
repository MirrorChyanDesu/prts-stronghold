import type { HotUpdateState } from '../desktop/battleReports';

export function parseHotPatchSuffix(version?: string | null): string | null {
  const match = version?.match(/^\d+\.\d+\.\d+-p(\d+)$/);
  return match ? `P${match[1]}` : null;
}

export function formatHotPatchLabel(version?: string | null): string {
  const suffix = parseHotPatchSuffix(version);
  if (suffix) return `补丁 ${suffix}`;
  return version ? `v${version}` : '';
}

export function formatUiVersionLabel(uiVersion: string, nativeVersion: string, activeKind: HotUpdateState['activeKind']): string {
  if (activeKind === 'builtin') return `v${nativeVersion}`;
  const suffix = parseHotPatchSuffix(uiVersion);
  return suffix ? `v${nativeVersion} · 补丁 ${suffix}` : `v${uiVersion}`;
}

export function formatTriggerVersionLabel(uiVersion: string, nativeVersion: string, activeKind: HotUpdateState['activeKind']): string {
  const suffix = activeKind !== 'builtin' && parseHotPatchSuffix(uiVersion);
  return suffix ? `v${nativeVersion}·${suffix}` : `v${nativeVersion}`;
}

export function parseHotUpdateChangelog(notes?: string | null): string[] {
  const raw = typeof notes === 'string' ? notes.trim() : '';
  if (!raw) return [];
  const stripped = raw
    .replace(/^(?:v?\d+\.\d+\.\d+(?:-p\d+)?|补丁\s*P\d+)\s*[:：\-—]\s*/i, '')
    .trim();
  if (!stripped) return [];

  const cleanItem = (item: string) =>
    item
      .replace(/^[\s\-*•·▪▸▶]+/, '')
      .replace(/^(?:\d+[.、)）]|[①②③④⑤⑥⑦⑧⑨⑩])\s*/, '')
      .replace(/[；;]+$/, '')
      .trim();

  if (/\r?\n/.test(stripped)) {
    return stripped.split(/\r?\n/).map(cleanItem).filter(Boolean);
  }
  if (/[①②③④⑤⑥⑦⑧⑨⑩]/.test(stripped)) {
    return stripped.split(/(?=[①②③④⑤⑥⑦⑧⑨⑩])/).map(cleanItem).filter(Boolean);
  }
  if (/[；;]/.test(stripped)) {
    return stripped.split(/[；;]+/).map(cleanItem).filter(Boolean);
  }
  return [cleanItem(stripped)].filter(Boolean);
}

export function formatHotUpdateError(error?: string | null): string | null {
  const raw = typeof error === 'string' ? error.trim() : '';
  if (!raw) return null;

  if (/ERR_CONNECTION_REFUSED|ERR_PROXY_CONNECTION_FAILED|ERR_TUNNEL_CONNECTION_FAILED|ERR_SOCKS_CONNECTION_FAILED|ECONNREFUSED/i.test(raw)) {
    return `连接被拒绝（常见原因：代理/加速器关闭后系统代理未关闭，或网络拦截）。请关闭系统代理后重试（${raw}）`;
  }
  if (/ERR_TIMED_OUT|TimeoutError|ETIMEDOUT|超时/i.test(raw)) {
    return `连接或下载超时，当前网络波动较大，请稍后重试（${raw}）`;
  }
  if (/ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ECONNRESET/i.test(raw)) {
    return `网络连接被中途重置，请稍后点击重试（${raw}）`;
  }
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN/i.test(raw)) {
    return `域名解析失败，请检查网络连接或 DNS 设置后重试（${raw}）`;
  }
  if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/i.test(raw)) {
    return `当前网络未连接或刚发生切换，请检查网络后重试（${raw}）`;
  }
  if (/ERR_CERT_|SSL|TLS/i.test(raw)) {
    return `安全连接校验失败，请检查系统时间或网络代理设置（${raw}）`;
  }
  if (/SHA-256 mismatch|size or SHA-256/i.test(raw)) {
    return `补丁包校验未通过（可能下载中断），请重新点击更新（${raw}）`;
  }
  return raw;
}
