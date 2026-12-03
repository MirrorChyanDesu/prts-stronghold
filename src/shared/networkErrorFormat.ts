// 青逝痕 Tenkinoko 制作

export type NetworkErrorCategory = 'refused' | 'timeout' | 'reset' | 'dns' | 'offline' | 'tls';

export function classifyNetworkError(raw?: string | null): NetworkErrorCategory | null {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return null;

  if (/ERR_CONNECTION_REFUSED|ERR_PROXY_CONNECTION_FAILED|ERR_TUNNEL_CONNECTION_FAILED|ERR_SOCKS_CONNECTION_FAILED|ECONNREFUSED/i.test(text)) {
    return 'refused';
  }
  if (/ERR_TIMED_OUT|TimeoutError|ETIMEDOUT|aborted due to timeout|Download stalled|timed out|timeout|超时/i.test(text)) {
    return 'timeout';
  }
  if (/ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ECONNRESET|EPIPE|socket hang up|The operation was aborted|ABORT_ERR|UND_ERR_ABORT|\bterminated\b/i.test(text)) {
    return 'reset';
  }
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN/i.test(text)) {
    return 'dns';
  }
  if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ENETUNREACH|EHOSTUNREACH/i.test(text)) {
    return 'offline';
  }
  if (/ERR_CERT_|CERT_|SSL|TLS|UNABLE_TO_VERIFY_LEAF_SIGNATURE|DEPTH_ZERO_SELF_SIGNED_CERT/i.test(text)) {
    return 'tls';
  }
  return null;
}

const GENERIC_FETCH_MESSAGE = /^(?:TypeError:\s*)?(?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?|fetch failed|network_error)$/i;

export function formatPlazaNetworkError(rawDetail?: string | null): string {
  const raw = typeof rawDetail === 'string' ? rawDetail.trim() : '';
  const category = classifyNetworkError(raw);

  if (category === 'refused') {
    return `无法连接社区服务器：连接被拒绝（常见原因：代理/加速器关闭后系统代理未关闭，或网络拦截）。请关闭系统代理后重试（${raw}）`;
  }
  if (category === 'timeout') {
    return `无法连接社区服务器：连接超时，当前网络波动较大或直连节点受阻，请稍后重试（${raw}）`;
  }
  if (category === 'reset') {
    return `无法连接社区服务器：连接被中途重置（可能存在网络拦截或链路波动），请稍后重试（${raw}）`;
  }
  if (category === 'dns') {
    return `无法连接社区服务器：域名解析失败，请检查网络连接或 DNS 设置后重试（${raw}）`;
  }
  if (category === 'offline') {
    return `无法连接社区服务器：当前网络未连接或刚发生切换，请检查网络后重试（${raw}）`;
  }
  if (category === 'tls') {
    return `无法连接社区服务器：安全连接校验失败，请检查系统时间或网络代理设置（${raw}）`;
  }
  if (!raw || GENERIC_FETCH_MESSAGE.test(raw)) {
    return '无法连接社区服务器，请检查网络连接、确认未残留系统代理后重试';
  }
  return `无法连接社区服务器，请检查网络或稍后重试（${raw}）`;
}
