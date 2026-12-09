// 青逝痕 Tenkinoko 制作
/**
 * Theme-synchronized PRTS Stronghold chart palettes & SVG geometry helpers.
 * Provides vivid, high-contrast palettes tailored to all 4 terminal themes
 * (default Endfield, protocol Rhodes Mint, ursus Molten Amber, closure Cyber Neon).
 */
import type { TerminalThemeId } from '../shared/terminalThemes';

export const PRTS_FONT_NUM = '"MiSans", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", sans-serif';
export const PRTS_FONT_SANS = '"MiSans", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", sans-serif';

export interface ThemeChartPalette {
  id: TerminalThemeId;
  blue: string;
  blueFill: string;
  blueSoft: string;
  ochre: string;
  ochreBright: string;
  ochreSoft: string;
  ochreMuted: string;
  crimson: string;
  crimsonBright: string;
  crimsonSoft: string;
  sage: string;
  slate: string;
  slateLight: string;
  gridLine: string;
  gridSubtle: string;
  axisLine: string;
  plotBg: string;
  ringTrack: string;
  ringReticle: string;
  badgeBg: string;
  labelMuted: string;
  labelStrong: string;
  selfSeat: string;
  peerSeats: readonly [string, string, string, string];
  series: readonly [string, string, string, string, string, string];
}

export const THEME_CHART_PALETTES: Record<TerminalThemeId, ThemeChartPalette> = {
  endfield: {
    id: 'endfield',
    blue: '#00E5FF',
    blueFill: '#00B8D9',
    blueSoft: 'rgba(0, 229, 255, 0.22)',
    ochre: '#FFE600',
    ochreBright: '#FFF04D',
    ochreSoft: 'rgba(255, 230, 0, 0.24)',
    ochreMuted: '#9E8E18',
    crimson: '#FF4D4F',
    crimsonBright: '#FF8585',
    crimsonSoft: 'rgba(255, 77, 79, 0.20)',
    sage: '#10E896',
    slate: '#64748B',
    slateLight: '#94A3B8',
    gridLine: '#1F2938',
    gridSubtle: '#131A24',
    axisLine: '#36465D',
    plotBg: '#0B0F16',
    ringTrack: '#18202D',
    ringReticle: '#283548',
    badgeBg: '#141B26',
    labelMuted: '#94A3B8',
    labelStrong: '#F1F5F9',
    selfSeat: '#FFE600',
    peerSeats: ['#00E5FF', '#10E896', '#FF6B4A', '#A855F7'],
    series: ['#FFE600', '#00E5FF', '#10E896', '#FF6B4A', '#A855F7', '#38BDF8'],
  },
  protocol: {
    id: 'protocol',
    blue: '#1DE2B0',
    blueFill: '#0EA582',
    blueSoft: 'rgba(29, 226, 176, 0.22)',
    ochre: '#FFD43B',
    ochreBright: '#FFE066',
    ochreSoft: 'rgba(255, 212, 59, 0.24)',
    ochreMuted: '#997F24',
    crimson: '#FF5C5C',
    crimsonBright: '#FF8787',
    crimsonSoft: 'rgba(255, 92, 92, 0.20)',
    sage: '#34D399',
    slate: '#49736D',
    slateLight: '#8EB8B0',
    gridLine: '#1B373E',
    gridSubtle: '#0F2126',
    axisLine: '#2C5760',
    plotBg: '#081316',
    ringTrack: '#13292E',
    ringReticle: '#244950',
    badgeBg: '#102328',
    labelMuted: '#91BDB4',
    labelStrong: '#EAFAF5',
    selfSeat: '#FFD43B',
    peerSeats: ['#1DE2B0', '#38BDF8', '#FB7185', '#A78BFA'],
    series: ['#1DE2B0', '#FFD43B', '#38BDF8', '#FB7185', '#A78BFA', '#34D399'],
  },
  ursus: {
    id: 'ursus',
    blue: '#2DD4BF',
    blueFill: '#14B8A6',
    blueSoft: 'rgba(45, 212, 191, 0.22)',
    ochre: '#FF9F1C',
    ochreBright: '#FFBE55',
    ochreSoft: 'rgba(255, 159, 28, 0.24)',
    ochreMuted: '#9E6214',
    crimson: '#FF5A36',
    crimsonBright: '#FF8A70',
    crimsonSoft: 'rgba(255, 90, 54, 0.22)',
    sage: '#2DD4BF',
    slate: '#785B4A',
    slateLight: '#C9B09C',
    gridLine: '#38261F',
    gridSubtle: '#1E1511',
    axisLine: '#593C31',
    plotBg: '#120D0B',
    ringTrack: '#261B16',
    ringReticle: '#4D352B',
    badgeBg: '#221814',
    labelMuted: '#C9B09C',
    labelStrong: '#FFF4E8',
    selfSeat: '#FFD13B',
    peerSeats: ['#EF4444', '#38BDF8', '#22C55E', '#C084FC'],
    series: ['#FF9F1C', '#EF4444', '#38BDF8', '#22C55E', '#C084FC', '#FFD13B'],
  },
  closure: {
    id: 'closure',
    blue: '#1CF2FF',
    blueFill: '#2335F0',
    blueSoft: 'rgba(28, 242, 255, 0.22)',
    ochre: '#FFD83D',
    ochreBright: '#FFE770',
    ochreSoft: 'rgba(255, 216, 61, 0.24)',
    ochreMuted: '#9E8222',
    crimson: '#FF2E93',
    crimsonBright: '#FF75B5',
    crimsonSoft: 'rgba(255, 46, 147, 0.22)',
    sage: '#00F5A0',
    slate: '#5B6EE1',
    slateLight: '#9AAAE8',
    gridLine: '#1F2A70',
    gridSubtle: '#121847',
    axisLine: '#3B4DC4',
    plotBg: '#090C28',
    ringTrack: '#161D52',
    ringReticle: '#2D3CA6',
    badgeBg: '#121746',
    labelMuted: '#9AAAE8',
    labelStrong: '#F4F7FF',
    selfSeat: '#FFD83D',
    peerSeats: ['#1CF2FF', '#FF2E93', '#00F5A0', '#A855F7'],
    series: ['#FF2E93', '#1CF2FF', '#FFD83D', '#00F5A0', '#A855F7', '#5C7CFA'],
  },
};

export const PRTS_CHART: ThemeChartPalette = THEME_CHART_PALETTES.endfield;

export function getThemeChartPalette(theme?: TerminalThemeId | string | null): ThemeChartPalette {
  if (theme === 'protocol' || theme === 'ursus' || theme === 'closure' || theme === 'endfield') {
    return THEME_CHART_PALETTES[theme];
  }
  return THEME_CHART_PALETTES.endfield;
}

export function resolveSeatChartColor(palette: ThemeChartPalette, seat: number, isSelf = false): string {
  if (isSelf) return palette.selfSeat;
  const idx = ((Math.max(1, Math.trunc(seat)) - 1) % palette.peerSeats.length);
  return palette.peerSeats[idx] ?? palette.blue;
}

const DARK_INK_HEX = '#080B14';
const LIGHT_INK_HEX = '#FFFFFF';
// WCAG 2.1 relative luminance for #080B14 (r=8, g=11, b=20)
const DARK_INK_LUMINANCE = 0.2126 * (8 / 255 / 12.92)
  + 0.7152 * (11 / 255 / 12.92)
  + 0.0722 * (((20 / 255 + 0.055) / 1.055) ** 2.4);

function srgbChannelToLinear(channel8: number): number {
  const s = channel8 / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function contrastInkForHex(hex: string): string {
  const raw = hex.trim().replace(/^#/, '');
  const clean = raw.length === 3
    ? `${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`
    : raw;
  if (clean.length !== 6) return DARK_INK_HEX;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return DARK_INK_HEX;
  const lum = 0.2126 * srgbChannelToLinear(r)
    + 0.7152 * srgbChannelToLinear(g)
    + 0.0722 * srgbChannelToLinear(b);
  const darkContrast = (Math.max(lum, DARK_INK_LUMINANCE) + 0.05) / (Math.min(lum, DARK_INK_LUMINANCE) + 0.05);
  const lightContrast = (1 + 0.05) / (lum + 0.05);
  return darkContrast >= lightContrast ? DARK_INK_HEX : LIGHT_INK_HEX;
}

export interface ChartPoint {
  x: number;
  y: number;
}

/**
 * Generates a human-friendly ascending axis scale [0, step, 2*step, ..., top].
 */
export function niceTicks(maxValue: number, segments = 4): { top: number; ticks: number[] } {
  const safeMax = Number.isFinite(maxValue) && maxValue > 0 ? maxValue : 1;
  const roughStep = safeMax / Math.max(1, segments);
  const mag = 10 ** Math.floor(Math.log10(roughStep));
  const norm = roughStep / mag;
  const allowHalf = mag >= 10;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : (allowHalf && norm <= 2.5) ? 2.5 : norm <= 5 ? 5 : 10;
  const step = Math.max(1, niceNorm * mag);
  const top = Math.max(step, Math.ceil(safeMax / step) * step);
  const count = Math.round(top / step);
  const ticks: number[] = [];
  for (let i = 0; i <= count; i++) {
    ticks.push(Math.round(i * step * 1e6) / 1e6);
  }
  return { top, ticks };
}

/**
 * Compact axis label formatter using unified Chinese magnitude units for >= 1万
 * (e.g. 0, 1.5k, 2万, 50万, 100万, 5000万, 1.5亿 — never mixing 万 with English M).
 */
export function formatAxisNumber(n: number): string {
  if (!Number.isFinite(n) || Math.abs(n) < 1e-9) return '0';
  const abs = Math.abs(n);
  if (abs >= 100_000_000) return `${Number((n / 100_000_000).toFixed(2))}亿`;
  if (abs >= 10_000) return `${Number((n / 10_000).toFixed(1))}万`;
  if (abs >= 1_000) return `${Number((n / 1_000).toFixed(1))}k`;
  return String(Math.round(n));
}

/**
 * Fritsch-Carlson monotone cubic spline SVG path (`M ... C ...`).
 * Guarantees smooth BI curves without vertical overshoot below baseline or above local extrema.
 */
export function buildSmoothSplinePath(points: readonly ChartPoint[]): string {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(1)},${points[0].y.toFixed(1)} L ${points[1].x.toFixed(1)},${points[1].y.toFixed(1)}`;
  }

  const n = points.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dxi = Math.max(0.001, points[i + 1].x - points[i].x);
    const dyi = points[i + 1].y - points[i].y;
    dx.push(dxi);
    dy.push(dyi);
    slopes.push(dyi / dxi);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    const m0 = slopes[i - 1];
    const m1 = slopes[i];
    if (m0 * m1 <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / m0 + w2 / m1);
    }
  }

  // Fritsch-Carlson monotonicity enforcement:
  // 1) Zero both tangents on flat segments (e.g. 0 -> 0 -> N) so flat baselines stay strictly flat.
  // 2) Rescale alpha/beta when alpha^2 + beta^2 > 9 so cubic segments remain strictly monotone.
  for (let i = 0; i < n - 1; i++) {
    const delta = slopes[i];
    if (Math.abs(delta) < 1e-12) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const alpha = tangents[i] / delta;
      const beta = tangents[i + 1] / delta;
      const hyp = alpha * alpha + beta * beta;
      if (hyp > 9) {
        const tau = 3 / Math.sqrt(hyp);
        tangents[i] = tau * alpha * delta;
        tangents[i + 1] = tau * beta * delta;
      }
    }
  }

  const clampY = (y: number, a: number, b: number) => Math.min(Math.max(a, b), Math.max(Math.min(a, b), y));

  let d = `M ${points[0].x.toFixed(1)},${points[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const h = dx[i];
    const cp1x = p0.x + h / 3;
    const cp1y = clampY(p0.y + (tangents[i] * h) / 3, p0.y, p1.y);
    const cp2x = p1.x - h / 3;
    const cp2y = clampY(p1.y - (tangents[i + 1] * h) / 3, p0.y, p1.y);
    d += ` C ${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
  }
  return d;
}
