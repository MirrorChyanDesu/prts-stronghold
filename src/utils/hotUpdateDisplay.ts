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
