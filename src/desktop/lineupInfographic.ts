import { getPrimaryOperatorAvatar } from '../data/prtsAvatars';
import { getActiveSeasonCatalog, romanTiers } from '../data/seasonCatalog';
import { recomputeDerivedRounds, resolveEffectiveBanPolicy, type WorkshopLineup } from './lineupWorkshopModel';

export interface RenderedInfographicResult {
  pngBlob: Blob;
  previewDataUrl: string;
  storageDataUrl: string;
  width: number;
  height: number;
  usedSafeVectorFallback: boolean;
}

const TIER_COLORS: readonly string[] = [
  '#8b95a5', // I
  '#34d399', // II
  '#38bdf8', // III
  '#c084fc', // IV
  '#f59e0b', // V
  '#fb7185', // VI
];

const CANVAS_WIDTH = 1360;
const PADDING_X = 44;
const CONTENT_WIDTH = CANVAS_WIDTH - PADDING_X * 2;
const FONT_FAMILY = '"Noto Sans SC", "Microsoft YaHei", "PingFang SC", system-ui, -apple-system, sans-serif';
const STORAGE_MAX_EDGE = 1440;
const STORAGE_TARGET_BYTES = 260_000;

function safeSlug(raw: string): string {
  const cleaned = raw.trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'prts-lineup';
}

export function buildInfographicFilename(title: string): string {
  return `${safeSlug(title)}-一图流攻略.png`;
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 4): string[] {
  const paragraphs = text.replace(/\r/g, '').split('\n').map(s => s.trim()).filter(Boolean);
  if (paragraphs.length === 0) return [];
  const lines: string[] = [];
  for (const para of paragraphs) {
    let current = '';
    for (const ch of para) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = ch;
        if (lines.length >= maxLines) break;
      } else {
        current = test;
      }
    }
    if (lines.length >= maxLines) break;
    if (current) lines.push(current);
    if (lines.length >= maxLines) break;
  }
  if (lines.length === maxLines && paragraphs.join('').length > lines.join('').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 2 ? `${last.slice(0, -2)}…` : `${last}…`;
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill?: string | CanvasGradient,
  stroke?: string,
  lineWidth = 1
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function loadSafeImage(url: string, timeoutMs = 3000): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    let settled = false;
    const finish = (value: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => finish(img.naturalWidth > 0 ? img : null);
    img.onerror = () => finish(null);
    img.src = url;
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, body] = dataUrl.split(',');
  const mimeMatch = /^data:([^;]+);base64$/i.exec(header ?? '');
  const mime = mimeMatch?.[1] ?? 'image/png';
  const binary = atob(body ?? '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function canvasToBlobSafe(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob | null> {
  return new Promise(resolve => {
    try {
      canvas.toBlob(blob => {
        if (blob && blob.size > 0) {
          resolve(blob);
          return;
        }
        try {
          const dataUrl = canvas.toDataURL(mime, quality);
          resolve(dataUrl.startsWith('data:') ? dataUrlToBlob(dataUrl) : null);
        } catch {
          resolve(null);
        }
      }, mime, quality);
    } catch {
      try {
        const dataUrl = canvas.toDataURL(mime, quality);
        resolve(dataUrl.startsWith('data:') ? dataUrlToBlob(dataUrl) : null);
      } catch {
        resolve(null);
      }
    }
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('图片编码失败'));
    reader.readAsDataURL(blob);
  });
}

export async function compressCanvasForStorage(canvas: HTMLCanvasElement): Promise<string> {
  const scale = Math.min(1, STORAGE_MAX_EDGE / Math.max(canvas.width, canvas.height));
  const target = document.createElement('canvas');
  target.width = Math.max(1, Math.round(canvas.width * scale));
  target.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = target.getContext('2d');
  if (!ctx) throw new Error('无法创建图片压缩上下文');
  ctx.fillStyle = '#0d1016';
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.drawImage(canvas, 0, 0, target.width, target.height);

  for (const [mime, qualities] of [
    ['image/webp', [0.86, 0.74, 0.62]],
    ['image/jpeg', [0.85, 0.72, 0.6]],
  ] as const) {
    for (const q of qualities) {
      const dataUrl = target.toDataURL(mime, q);
      if (dataUrl.startsWith(`data:${mime}`) && (dataUrl.length <= STORAGE_TARGET_BYTES || q === qualities[qualities.length - 1])) {
        return dataUrl;
      }
    }
  }
  return target.toDataURL('image/png');
}

export async function compressImageFileForStorage(file: Blob): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadSafeImage(objectUrl, 6000);
    if (!img) throw new Error('无法解析该图片文件，请改用 PNG / JPG / WebP 格式');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, STORAGE_MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法初始化图片处理上下文');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await compressCanvasForStorage(canvas);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function extractInfographicSections(lineup: WorkshopLineup) {
  const derived = recomputeDerivedRounds(lineup);
  const banPolicy = resolveEffectiveBanPolicy(derived);
  const coreSet = new Set(banPolicy.coreCovenants);
  const criticalSet = new Set(banPolicy.criticalOperators);
  return {
    title: derived.title.trim() || '未命名战术阵容',
    category: derived.category,
    strategist: derived.strategist.trim() || '任意策略家',
    strategistNote: derived.strategistNote.trim(),
    alliances: derived.alliances.map(a => ({
      ...a,
      isPolicyCore: coreSet.has(a.name),
    })),
    stages: derived.stages.map(stage => ({
      ...stage,
      units: stage.units.map(u => ({
        ...u,
        isCritical: u.isCore || criticalSet.has(u.opId),
      })),
    })),
    prepZone: derived.prepZone,
    build: derived.summary.build.trim() || '围绕核心干员与刚需盟约展开，按经济与血量灵活升本。',
    tempo: derived.summary.tempo.trim() || '前期保血搜对子，关键节点稳定升本补齐阵容。',
    gear: derived.summary.gear.trim() || '优先合成主 C 核心输出装与关键转职装备。',
    rounds: derived.rounds,
  };
}

async function paintInfographicCanvas(
  lineup: WorkshopLineup,
  avatars: ReadonlyMap<string, HTMLImageElement | null> | null
): Promise<HTMLCanvasElement> {
  const data = extractInfographicSections(lineup);
  const catalog = getActiveSeasonCatalog();
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = CANVAS_WIDTH;
  measureCanvas.height = 400;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('当前环境不支持 Canvas 2D 渲染');

  // Pre-calculate wrapped text & dynamic heights
  mctx.font = `15px ${FONT_FAMILY}`;
  const strategistNoteLines = data.strategistNote ? wrapTextLines(mctx, data.strategistNote, CONTENT_WIDTH - 48, 2) : [];
  const stageLayouts = data.stages.map(stage => {
    const unitRows = Math.max(1, Math.ceil(stage.units.length / 4));
    mctx.font = `14px ${FONT_FAMILY}`;
    const noteText = [stage.stageNote.trim(), stage.gearNote.trim() ? `装备：${stage.gearNote.trim()}` : ''].filter(Boolean).join(' ｜ ');
    const noteLines = noteText ? wrapTextLines(mctx, noteText, CONTENT_WIDTH - 40, 2) : [];
    const height = 56 + unitRows * 96 + (noteLines.length > 0 ? 12 + noteLines.length * 20 : 0) + 18;
    return { stage, noteLines, unitRows, height };
  });

  const colW = (CONTENT_WIDTH - 32) / 3;
  mctx.font = `14px ${FONT_FAMILY}`;
  const summaryCols = [
    { label: '构筑核心', color: '#f3c623', lines: wrapTextLines(mctx, data.build, colW - 32, 6) },
    { label: '节奏运营', color: '#60a5fa', lines: wrapTextLines(mctx, data.tempo, colW - 32, 6) },
    { label: '核心出装', color: '#34d399', lines: wrapTextLines(mctx, data.gear, colW - 32, 6) },
  ];
  const maxSummaryLines = Math.max(2, ...summaryCols.map(c => c.lines.length));
  const summaryBoxH = 54 + maxSummaryLines * 22;

  const headerH = 128 + (strategistNoteLines.length > 0 ? strategistNoteLines.length * 22 + 12 : 0);
  const allianceH = data.alliances.length > 0 ? 64 : 0;
  const stagesTotalH = stageLayouts.reduce((sum, s) => sum + s.height + 14, 0);
  const prepH = data.prepZone.length > 0 ? 48 : 0;
  const roundsH = 290;
  const footerH = 52;
  const totalHeight = 32 + headerH + (allianceH ? allianceH + 16 : 0) + stagesTotalH + (prepH ? prepH + 14 : 0) + summaryBoxH + 18 + roundsH + footerH + 24;

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建一图流画布上下文');

  // Background
  const bgGrad = ctx.createLinearGradient(0, 0, 0, totalHeight);
  bgGrad.addColorStop(0, '#0b0e14');
  bgGrad.addColorStop(1, '#111622');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, CANVAS_WIDTH, totalHeight);

  // Subtle tactical grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx < CANVAS_WIDTH; gx += 48) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, totalHeight);
    ctx.stroke();
  }
  for (let gy = 0; gy < totalHeight; gy += 48) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(CANVAS_WIDTH, gy);
    ctx.stroke();
  }

  let cursorY = 32;

  // Header panel
  drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, headerH, 10, '#141923', '#2b3344', 1.5);
  ctx.fillStyle = '#f3c623';
  ctx.fillRect(PADDING_X, cursorY, 6, headerH);

  // Top badges
  ctx.font = `700 12px ${FONT_FAMILY}`;
  ctx.fillStyle = '#f3c623';
  ctx.fillText('PRTS STRONGHOLD // 卫戍协议一图流攻略', PADDING_X + 24, cursorY + 30);

  const dateText = `更新 ${new Date().toISOString().slice(0, 10)}`;
  ctx.font = `12px ${FONT_FAMILY}`;
  ctx.fillStyle = '#7b8799';
  const dateW = ctx.measureText(dateText).width;
  ctx.fillText(dateText, PADDING_X + CONTENT_WIDTH - dateW - 22, cursorY + 30);

  // Title + Difficulty pill + Strategist pill
  ctx.font = `700 32px ${FONT_FAMILY}`;
  ctx.fillStyle = '#f8fafc';
  const titleMaxW = CONTENT_WIDTH - 360;
  let titleText = data.title;
  while (ctx.measureText(titleText).width > titleMaxW && titleText.length > 4) {
    titleText = `${titleText.slice(0, -2)}…`;
  }
  ctx.fillText(titleText, PADDING_X + 24, cursorY + 74);

  const titleW = ctx.measureText(titleText).width;
  const diffX = PADDING_X + 24 + titleW + 16;
  ctx.font = `700 13px ${FONT_FAMILY}`;
  const diffW = ctx.measureText(data.category).width + 20;
  drawRoundedRect(ctx, diffX, cursorY + 49, diffW, 28, 5, 'rgba(243, 198, 35, 0.16)', '#f3c623', 1);
  ctx.fillStyle = '#f3c623';
  ctx.fillText(data.category, diffX + 10, cursorY + 68);

  const stratText = `策略家：${data.strategist}`;
  const stratW = ctx.measureText(stratText).width + 22;
  const stratX = diffX + diffW + 10;
  if (stratX + stratW < PADDING_X + CONTENT_WIDTH - 20) {
    drawRoundedRect(ctx, stratX, cursorY + 49, stratW, 28, 5, 'rgba(56, 189, 248, 0.12)', 'rgba(56, 189, 248, 0.45)', 1);
    ctx.fillStyle = '#93c5fd';
    ctx.fillText(stratText, stratX + 11, cursorY + 68);
  }

  // Strategist note or subtitle
  ctx.font = `14px ${FONT_FAMILY}`;
  if (strategistNoteLines.length > 0) {
    ctx.fillStyle = '#cbd5e1';
    strategistNoteLines.forEach((line, i) => {
      ctx.fillText(line, PADDING_X + 24, cursorY + 110 + i * 22);
    });
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`策略备注：${data.strategist} 体系通用路线`, PADDING_X + 24, cursorY + 110);
  }
  cursorY += headerH + 16;

  // Alliance pills
  if (data.alliances.length > 0) {
    drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, allianceH, 8, '#121720', '#232b3a', 1);
    ctx.font = `700 13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('目标盟约', PADDING_X + 18, cursorY + 37);

    let chipX = PADDING_X + 94;
    const chipY = cursorY + 17;
    for (const a of data.alliances) {
      const label = `${a.count}${a.name} · ${a.required ? '刚需' : '按需'}`;
      ctx.font = a.required ? `700 13px ${FONT_FAMILY}` : `500 13px ${FONT_FAMILY}`;
      const chipW = ctx.measureText(label).width + 20;
      if (chipX + chipW > PADDING_X + CONTENT_WIDTH - 16) break;
      const fill = a.required ? 'rgba(243, 198, 35, 0.16)' : 'rgba(148, 163, 184, 0.10)';
      const stroke = a.required ? '#d9aa1d' : a.isPolicyCore ? '#38bdf8' : '#334155';
      drawRoundedRect(ctx, chipX, chipY, chipW, 30, 5, fill, stroke, 1);
      ctx.fillStyle = a.required ? '#f7d358' : '#cbd5e1';
      ctx.fillText(label, chipX + 10, chipY + 20);
      chipX += chipW + 8;
    }
    cursorY += allianceH + 16;
  }

  // Stages
  for (const layout of stageLayouts) {
    const { stage, noteLines, height } = layout;
    drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, height, 8, '#131822', '#262f3f', 1);

    // Stage header strip
    drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, 42, 8, '#19202e');
    ctx.fillStyle = '#f3c623';
    ctx.font = `700 16px ${FONT_FAMILY}`;
    ctx.fillText(stage.name, PADDING_X + 18, cursorY + 27);

    const metaText = `${stage.startRound}~${stage.endRound}回合 · 推荐 ${stage.recommendedLevel} 本 · ${stage.units.length} 名干员`;
    ctx.font = `13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#94a3b8';
    const metaW = ctx.measureText(metaText).width;
    ctx.fillText(metaText, PADDING_X + CONTENT_WIDTH - metaW - 18, cursorY + 26);

    // Operator cards (4 columns)
    const cardGap = 12;
    const cardW = (CONTENT_WIDTH - 36 - cardGap * 3) / 4;
    const cardH = 84;
    const startCardX = PADDING_X + 18;
    let unitY = cursorY + 54;

    stage.units.forEach((u, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const cx = startCardX + col * (cardW + cardGap);
      const cy = unitY + row * (cardH + 12);
      const tierColor = TIER_COLORS[Math.max(0, Math.min(5, u.tier - 1))];
      const cardStroke = u.isCore ? '#d9aa1d' : '#2a3446';
      drawRoundedRect(ctx, cx, cy, cardW, cardH, 6, '#0f131c', cardStroke, u.isCore ? 1.5 : 1);

      // Avatar box
      const avSize = 62;
      const avX = cx + 10;
      const avY = cy + 11;
      const img = avatars?.get(u.opId) ?? null;
      drawRoundedRect(ctx, avX, avY, avSize, avSize, 5, '#1e2636', tierColor, 2);
      if (img) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect?.(avX + 2, avY + 2, avSize - 4, avSize - 4, 4);
        if (!ctx.roundRect) ctx.rect(avX + 2, avY + 2, avSize - 4, avSize - 4);
        ctx.clip();
        ctx.drawImage(img, avX + 2, avY + 2, avSize - 4, avSize - 4);
        ctx.restore();
      } else {
        ctx.font = `700 22px ${FONT_FAMILY}`;
        ctx.fillStyle = tierColor;
        const ch = u.opId.slice(0, 1);
        const chW = ctx.measureText(ch).width;
        ctx.fillText(ch, avX + (avSize - chW) / 2, avY + 40);
      }

      // Tier tag
      const tierRoman = romanTiers[u.tier - 1] ?? 'I';
      drawRoundedRect(ctx, avX - 2, avY - 2, 22, 18, 3, '#0b0e14', tierColor, 1);
      ctx.font = `700 11px ${FONT_FAMILY}`;
      ctx.fillStyle = tierColor;
      const tW = ctx.measureText(tierRoman).width;
      ctx.fillText(tierRoman, avX - 2 + (22 - tW) / 2, avY + 11);

      // Name + Core badge
      const tx = avX + avSize + 10;
      const maxNameW = cardW - (tx - cx) - 52;
      ctx.font = `700 15px ${FONT_FAMILY}`;
      ctx.fillStyle = '#f1f5f9';
      let opName = u.opId;
      while (ctx.measureText(opName).width > maxNameW && opName.length > 2) {
        opName = `${opName.slice(0, -2)}…`;
      }
      ctx.fillText(opName, tx, cy + 29);

      if (u.isCore) {
        drawRoundedRect(ctx, cx + cardW - 46, cy + 12, 36, 20, 4, '#f3c623');
        ctx.font = `700 11px ${FONT_FAMILY}`;
        ctx.fillStyle = '#11161f';
        ctx.fillText('核心', cx + cardW - 39, cy + 26);
      }

      // Covenants & skill + equips
      const covLine = (catalog.operatorByName.get(u.opId)?.covenants ?? []).slice(0, 2).join(' · ');
      const skillText = u.skill ? `${u.skill}技能` : '';
      const eqText = u.equips.length ? u.equips.join('、') : u.note.split('\n')[0] || covLine;
      const subLine = [skillText, eqText].filter(Boolean).join(' · ') || '常规配装';
      ctx.font = `12px ${FONT_FAMILY}`;
      ctx.fillStyle = '#94a3b8';
      const maxSubW = cardW - (tx - cx) - 10;
      let subDisplay = subLine;
      while (ctx.measureText(subDisplay).width > maxSubW && subDisplay.length > 3) {
        subDisplay = `${subDisplay.slice(0, -2)}…`;
      }
      ctx.fillText(subDisplay, tx, cy + 52);

      if (covLine && subDisplay !== covLine) {
        ctx.fillStyle = '#64748b';
        ctx.fillText(covLine, tx, cy + 71);
      }
    });

    if (stage.units.length === 0) {
      ctx.font = `14px ${FONT_FAMILY}`;
      ctx.fillStyle = '#64748b';
      ctx.fillText('本阶段暂未配置干员', startCardX, unitY + 34);
    }

    if (noteLines.length > 0) {
      const noteY = cursorY + 54 + layout.unitRows * 96 + 8;
      ctx.font = `13px ${FONT_FAMILY}`;
      ctx.fillStyle = '#cbd5e1';
      noteLines.forEach((line, i) => {
        ctx.fillText(line, PADDING_X + 18, noteY + i * 20);
      });
    }

    cursorY += height + 14;
  }

  // PrepZone
  if (data.prepZone.length > 0) {
    drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, prepH, 8, '#121720', '#232b3a', 1);
    ctx.font = `700 13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#f3c623';
    ctx.fillText('整备区关键留牌', PADDING_X + 18, cursorY + 29);
    ctx.font = `13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(data.prepZone.join('  /  '), PADDING_X + 132, cursorY + 29);
    cursorY += prepH + 14;
  }

  // Build / Tempo / Gear 3 columns
  summaryCols.forEach((col, i) => {
    const x = PADDING_X + i * (colW + 16);
    drawRoundedRect(ctx, x, cursorY, colW, summaryBoxH, 8, '#131822', '#262f3f', 1);
    ctx.fillStyle = col.color;
    ctx.fillRect(x + 14, cursorY + 16, 4, 16);
    ctx.font = `700 15px ${FONT_FAMILY}`;
    ctx.fillStyle = col.color;
    ctx.fillText(col.label, x + 26, cursorY + 29);
    ctx.font = `13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#d1d9e6';
    col.lines.forEach((line, li) => {
      ctx.fillText(line, x + 16, cursorY + 56 + li * 22);
    });
  });
  cursorY += summaryBoxH + 18;

  // R1-R15 Round Pace 5x3 grid
  drawRoundedRect(ctx, PADDING_X, cursorY, CONTENT_WIDTH, roundsH, 8, '#121720', '#262f3f', 1);
  ctx.font = `700 15px ${FONT_FAMILY}`;
  ctx.fillStyle = '#f3c623';
  ctx.fillText('R1–R15 全回合运营节拍摘要', PADDING_X + 18, cursorY + 28);

  const cellGap = 10;
  const cellW = (CONTENT_WIDTH - 36 - cellGap * 4) / 5;
  const cellH = 74;
  data.rounds.slice(0, 15).forEach((r, idx) => {
    const col = idx % 5;
    const row = Math.floor(idx / 5);
    const rx = PADDING_X + 18 + col * (cellW + cellGap);
    const ry = cursorY + 42 + row * (cellH + 8);
    drawRoundedRect(ctx, rx, ry, cellW, cellH, 6, '#0d1119', r.isManual ? '#4d411c' : '#1f2836', 1);

    ctx.font = `700 13px ${FONT_FAMILY}`;
    ctx.fillStyle = '#f3c623';
    ctx.fillText(`R${r.round}`, rx + 10, ry + 20);

    drawRoundedRect(ctx, rx + cellW - 44, ry + 7, 34, 18, 3, 'rgba(56, 189, 248, 0.14)');
    ctx.font = `700 11px ${FONT_FAMILY}`;
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(`${r.level}本`, rx + cellW - 36, ry + 20);

    ctx.font = `12px ${FONT_FAMILY}`;
    ctx.fillStyle = '#cbd5e1';
    const rLines = wrapTextLines(ctx, r.instruction.trim() || '按节奏稳步发育', cellW - 20, 2);
    rLines.forEach((line, li) => {
      ctx.fillText(line, rx + 10, ry + 42 + li * 16);
    });
  });
  cursorY += roundsH + 16;

  // Footer
  ctx.font = `12px ${FONT_FAMILY}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText('PRTS Stronghold · 卫戍协议战术终端自动生成一图流（可在工坊弹窗下载 / 复制 / 替换）', PADDING_X, cursorY + 18);

  return canvas;
}

export async function renderLineupInfographic(lineup: WorkshopLineup): Promise<RenderedInfographicResult> {
  const uniqueOps = [...new Set(lineup.stages.flatMap(s => s.units.map(u => u.opId)))];
  const avatarEntries = await Promise.all(uniqueOps.map(async opId => {
    const url = getPrimaryOperatorAvatar(opId);
    const img = url ? await loadSafeImage(url) : null;
    return [opId, img] as const;
  }));
  const avatarMap = new Map(avatarEntries);

  let canvas = await paintInfographicCanvas(lineup, avatarMap);
  let pngBlob = await canvasToBlobSafe(canvas, 'image/png');
  let usedSafeVectorFallback = false;

  if (!pngBlob) {
    // Re-render without raster avatars so any strict CORS/file origin security rule cannot block export.
    usedSafeVectorFallback = true;
    canvas = await paintInfographicCanvas(lineup, null);
    pngBlob = await canvasToBlobSafe(canvas, 'image/png');
  }
  if (!pngBlob) {
    throw new Error('一图流图片导出失败，请检查当前运行环境的 Canvas 支持');
  }

  const [previewDataUrl, storageDataUrl] = await Promise.all([
    blobToDataUrl(pngBlob),
    compressCanvasForStorage(canvas),
  ]);

  return {
    pngBlob,
    previewDataUrl,
    storageDataUrl,
    width: canvas.width,
    height: canvas.height,
    usedSafeVectorFallback,
  };
}

export async function exportDataUrlAsPngBlob(dataUrl: string): Promise<Blob> {
  if (dataUrl.startsWith('data:image/png')) return dataUrlToBlob(dataUrl);
  const img = await loadSafeImage(dataUrl, 5000);
  if (!img) throw new Error('无法转换当前图片为 PNG');
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化 PNG 转换画布');
  ctx.drawImage(img, 0, 0);
  const blob = await canvasToBlobSafe(canvas, 'image/png');
  if (!blob) throw new Error('PNG 导出失败');
  return blob;
}

export function downloadPngBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function copyPngBlobToClipboard(blob: Blob): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
      return { ok: false, error: '当前运行环境不支持写入图片剪贴板，请直接点击下载 PNG' };
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '复制图片到剪贴板失败' };
  }
}
