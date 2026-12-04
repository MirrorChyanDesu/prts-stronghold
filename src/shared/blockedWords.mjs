const BLOCKED_TERMS = [
  '代练', '代打', '刷赞', '卖外挂', '买外挂', '外挂出售', '开外挂', '脚本出售', '卖挂', '加vx', '加v信', '微信群', 'qq群发广告',
  '博彩', '赌博', '色情', '裸聊', '枪支', '毒品', '冰毒', '法轮功', '六四事件', '天安门事件',
  '台独', '港独', '藏独', '疆独', '纳粹', '反华', 'nmsl', 'cnm', '操你妈', '傻逼', '死妈',
];

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF]/g;

export function sanitizeUserText(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(CONTROL_CHARS_RE, '').trim();
}

export function normalizeForModeration(raw) {
  return sanitizeUserText(raw)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{Cf}._\-*/\\|·•~`'"!@#$%^&()+=\[\]{}<>,?;:，。！？、：；“”‘’（）【】]/gu, '');
}

export function containsBlockedWord(raw) {
  const normalized = normalizeForModeration(raw);
  if (!normalized) return false;
  return BLOCKED_TERMS.some(term => normalized.includes(term));
}

export function validateCleanText(raw, { minLen = 1, maxLen = 500, field = '内容' } = {}) {
  const clean = sanitizeUserText(raw);
  const codePointLen = [...clean].length;
  if (codePointLen < minLen) {
    return { ok: false, error: `${field}至少需要 ${minLen} 个字符`, value: clean };
  }
  if (codePointLen > maxLen) {
    return { ok: false, error: `${field}不能超过 ${maxLen} 个字符`, value: clean };
  }
  if (containsBlockedWord(clean)) {
    return { ok: false, error: `${field}包含敏感或违禁词汇，请修改后再提交`, value: clean };
  }
  return { ok: true, value: clean };
}
