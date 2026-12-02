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
