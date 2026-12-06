// 青逝痕 Tenkinoko 制作
// Deterministic builder for electron/operator-ban-index.cjs (zero external npm deps).
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const ENCYCLOPEDIA_PATH = path.join(ROOT, 'src', 'data', 'pactEncyclopediaData.json');
const BONDS_DIR = path.join(ROOT, 'public', 'assets', 'bonds');
const AVATARS_DIR = path.join(ROOT, 'public', 'assets', 'avatars');
const OUT_PATH = path.join(ROOT, 'electron', 'operator-ban-index.cjs');

const CORE_COVENANTS = [
  '炎', '萨尔贡', '阿戈尔', '叙拉古', '卡西米尔', '维多利亚', '谢拉格', '乌萨斯', '伊比利亚', '莱塔尼亚',
];
const SUB_COVENANTS = [
  '精准', '远见', '投资人', '突袭', '不屈', '调和', '协防干员', '独行', '绝技', '聚合',
  '奥术', '迅捷', '灵巧', '坚守', '助力', '奇迹',
];
const COVENANT_NAMES = [...CORE_COVENANTS, ...SUB_COVENANTS];

const BOND_GRID_SIZE = 24;
const BOND_DISC_RADIUS = 0.94;
const BOND_SCALE_MULT = 1.32;

const CARD_GRID_SIZE = 24;
const CARD_EXCLUSIONS = {
  topRight: { minX: 0.64, maxY: 0.36 },
  bottomLeft: { maxX: 0.36, minY: 0.65 },
};

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function decodePngRgba(pngBuffer) {
  if (!Buffer.isBuffer(pngBuffer) || pngBuffer.length < 33) {
    throw new Error('Invalid PNG buffer');
  }
  const sig = pngBuffer.subarray(0, 8);
  if (!sig.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    throw new Error('Not a PNG file');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette = null;
  let trns = null;
  const idatChunks = [];

  while (offset + 12 <= pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > pngBuffer.length) break;
    const data = pngBuffer.subarray(dataStart, dataEnd);
    offset = dataEnd + 4;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'PLTE') {
      palette = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || interlace !== 0) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, interlace=${interlace}`);
  }
  const bppByType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = bppByType[colorType];
  if (!bpp) {
    throw new Error(`Unsupported PNG colorType=${colorType}`);
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const recon = Buffer.alloc(height * stride);
  let src = 0;

  for (let y = 0; y < height; y++) {
    const filter = inflated[src++];
    const rowOff = y * stride;
    for (let x = 0; x < stride; x++) {
      const raw = inflated[src++];
      const a = x >= bpp ? recon[rowOff + x - bpp] : 0;
      const b = y > 0 ? recon[rowOff - stride + x] : 0;
      const c = y > 0 && x >= bpp ? recon[rowOff - stride + x - bpp] : 0;
      let val = raw;
      if (filter === 1) val = (raw + a) & 0xff;
      else if (filter === 2) val = (raw + b) & 0xff;
      else if (filter === 3) val = (raw + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (raw + paethPredictor(a, b, c)) & 0xff;
      recon[rowOff + x] = val;
    }
  }

  const rgba = Buffer.alloc(width * height * 4);
  const pixelCount = width * height;
  if (colorType === 6) {
    recon.copy(rgba);
  } else if (colorType === 2) {
    for (let i = 0; i < pixelCount; i++) {
      rgba[i * 4] = recon[i * 3];
      rgba[i * 4 + 1] = recon[i * 3 + 1];
      rgba[i * 4 + 2] = recon[i * 3 + 2];
      rgba[i * 4 + 3] = 255;
    }
  } else if (colorType === 4) {
    for (let i = 0; i < pixelCount; i++) {
      const g = recon[i * 2];
      rgba[i * 4] = g;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = g;
      rgba[i * 4 + 3] = recon[i * 2 + 1];
    }
  } else if (colorType === 0) {
    for (let i = 0; i < pixelCount; i++) {
      const g = recon[i];
      rgba[i * 4] = g;
      rgba[i * 4 + 1] = g;
      rgba[i * 4 + 2] = g;
      rgba[i * 4 + 3] = 255;
    }
  } else if (colorType === 3) {
    if (!palette) throw new Error('Indexed PNG missing PLTE');
    for (let i = 0; i < pixelCount; i++) {
      const idx = recon[i];
      rgba[i * 4] = palette[idx * 3] || 0;
      rgba[i * 4 + 1] = palette[idx * 3 + 1] || 0;
      rgba[i * 4 + 2] = palette[idx * 3 + 2] || 0;
      rgba[i * 4 + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }
  return { width, height, rgba };
}

function buildBondDiscMask() {
  const mask = [];
  const half = BOND_GRID_SIZE / 2;
  const r2 = BOND_DISC_RADIUS * BOND_DISC_RADIUS;
  for (let y = 0; y < BOND_GRID_SIZE; y++) {
    for (let x = 0; x < BOND_GRID_SIZE; x++) {
      const dx = (x + 0.5 - half) / half;
      const dy = (y + 0.5 - half) / half;
      if (dx * dx + dy * dy <= r2) {
        mask.push(y * BOND_GRID_SIZE + x);
      }
    }
  }
  return mask;
}

function buildCardActiveMask() {
  const mask = [];
  for (let y = 0; y < CARD_GRID_SIZE; y++) {
    const ry = (y + 0.5) / CARD_GRID_SIZE;
    for (let x = 0; x < CARD_GRID_SIZE; x++) {
      const rx = (x + 0.5) / CARD_GRID_SIZE;
      const inTopRight = rx > CARD_EXCLUSIONS.topRight.minX && ry < CARD_EXCLUSIONS.topRight.maxY;
      const inBottomLeft = rx < CARD_EXCLUSIONS.bottomLeft.maxX && ry > CARD_EXCLUSIONS.bottomLeft.minY;
      if (!inTopRight && !inBottomLeft) {
        mask.push(y * CARD_GRID_SIZE + x);
      }
    }
  }
  return mask;
}

function extractBondTemplateInt8(pngPath, discMask) {
  const { width, height, rgba } = decodePngRgba(fs.readFileSync(pngPath));
  const span = Math.max(width, height) * BOND_SCALE_MULT;
  const values = new Float64Array(discMask.length);

  for (let i = 0; i < discMask.length; i++) {
    const idx = discMask[i];
    const gy = Math.floor(idx / BOND_GRID_SIZE);
    const gx = idx % BOND_GRID_SIZE;
    const x0 = width / 2 + (gx / BOND_GRID_SIZE - 0.5) * span;
    const x1 = width / 2 + ((gx + 1) / BOND_GRID_SIZE - 0.5) * span;
    const y0 = height / 2 + (gy / BOND_GRID_SIZE - 0.5) * span;
    const y1 = height / 2 + ((gy + 1) / BOND_GRID_SIZE - 0.5) * span;
    let sum = 0;
    let cnt = 0;
    const ix0 = Math.floor(x0);
    const ix1 = Math.ceil(x1);
    const iy0 = Math.floor(y0);
    const iy1 = Math.ceil(y1);
    for (let py = iy0; py < iy1; py++) {
      for (let px = ix0; px < ix1; px++) {
        cnt++;
        if (px >= 0 && px < width && py >= 0 && py < height) {
          const o = (py * width + px) * 4;
          const alpha = rgba[o + 3] / 255;
          const luma = (0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]) / 255;
          // Official bond assets are white glyphs on alpha; blend alpha with luma to stay robust to dark-stroke variants
          sum += alpha * (0.7 + 0.3 * luma);
        }
      }
    }
    values[i] = cnt > 0 ? sum / cnt : 0;
  }

  let mean = 0;
  for (let i = 0; i < values.length; i++) mean += values[i];
  mean /= values.length;
  let maxAbs = 0;
  for (let i = 0; i < values.length; i++) {
    values[i] -= mean;
    const a = Math.abs(values[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scale = maxAbs > 1e-9 ? 127 / maxAbs : 0;
  const out = Buffer.alloc(discMask.length);
  for (let i = 0; i < values.length; i++) {
    const q = Math.max(-127, Math.min(127, Math.round(values[i] * scale)));
    out.writeInt8(q, i);
  }
  return out;
}

function extractOperatorRgb24(pngPath, cardMask) {
  const { width, height, rgba } = decodePngRgba(fs.readFileSync(pngPath));
  // Alpha-composite onto the in-game banned-card vertical gradient:
  // relY = 0.0 -> rgb(214,210,208) linearly down to relY >= 0.45 -> rgb(57,56,55)
  const comp = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const relY = (y + 0.5) / height;
    const t = Math.min(1, Math.max(0, relY / 0.45));
    const bgR = 214 + (57 - 214) * t;
    const bgG = 210 + (56 - 210) * t;
    const bgB = 208 + (55 - 208) * t;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const a = rgba[o + 3] / 255;
      const inv = 1 - a;
      const cOff = (y * width + x) * 3;
      comp[cOff] = rgba[o] * a + bgR * inv;
      comp[cOff + 1] = rgba[o + 1] * a + bgG * inv;
      comp[cOff + 2] = rgba[o + 2] * a + bgB * inv;
    }
  }

  const out = Buffer.alloc(cardMask.length * 3);
  for (let i = 0; i < cardMask.length; i++) {
    const idx = cardMask[i];
    const gy = Math.floor(idx / CARD_GRID_SIZE);
    const gx = idx % CARD_GRID_SIZE;
    const x0 = Math.floor((gx * width) / CARD_GRID_SIZE);
    const x1 = Math.max(x0 + 1, Math.ceil(((gx + 1) * width) / CARD_GRID_SIZE));
    const y0 = Math.floor((gy * height) / CARD_GRID_SIZE);
    const y1 = Math.max(y0 + 1, Math.ceil(((gy + 1) * height) / CARD_GRID_SIZE));
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let cnt = 0;
    for (let py = y0; py < Math.min(height, y1); py++) {
      for (let px = x0; px < Math.min(width, x1); px++) {
        const cOff = (py * width + px) * 3;
        sumR += comp[cOff];
        sumG += comp[cOff + 1];
        sumB += comp[cOff + 2];
        cnt++;
      }
    }
    const dOff = i * 3;
    out[dOff] = Math.max(0, Math.min(255, Math.round(sumR / cnt)));
    out[dOff + 1] = Math.max(0, Math.min(255, Math.round(sumG / cnt)));
    out[dOff + 2] = Math.max(0, Math.min(255, Math.round(sumB / cnt)));
  }
  return out;
}

function buildOperatorBanIndex() {
  const enc = JSON.parse(fs.readFileSync(ENCYCLOPEDIA_PATH, 'utf8'));
  const covenantByName = new Map();
  for (const cov of enc.covenants || []) {
    if (cov && cov.name && cov.id) {
      covenantByName.set(cov.name, cov.id);
    }
  }
  for (const name of COVENANT_NAMES) {
    if (!covenantByName.has(name)) {
      throw new Error(`Missing covenant in pactEncyclopediaData.json: ${name}`);
    }
  }

  const discMask = buildBondDiscMask();
  const bondChunks = [];
  const covenantIdByName = {};
  for (const name of COVENANT_NAMES) {
    const id = covenantByName.get(name);
    covenantIdByName[name] = id;
    const stem = id.replace(/Ship$/, '');
    const pngPath = path.join(BONDS_DIR, `${stem}.png`);
    if (!fs.existsSync(pngPath)) {
      throw new Error(`Missing bond icon PNG for ${name}: ${pngPath}`);
    }
    bondChunks.push(extractBondTemplateInt8(pngPath, discMask));
  }

  const visibleOps = (enc.operators || [])
    .filter(op => op && !op.isHidden && op.name && op.charId)
    .map(op => ({
      id: String(op.id || ''),
      name: String(op.name),
      charId: String(op.charId),
      tier: Number(op.tier) || 1,
      bonds: Array.isArray(op.bonds) ? op.bonds.map(String) : [],
    }))
    .sort((a, b) => (b.tier - a.tier) || a.id.localeCompare(b.id))
    .map(({ name, charId, tier, bonds }) => ({ name, charId, tier, bonds }));

  const cardMask = buildCardActiveMask();
  const opChunks = [];
  for (const op of visibleOps) {
    const avatarPath = path.join(AVATARS_DIR, `头像_${op.name}.png`);
    if (!fs.existsSync(avatarPath)) {
      throw new Error(`Missing avatar PNG for ${op.name}: ${avatarPath}`);
    }
    opChunks.push(extractOperatorRgb24(avatarPath, cardMask));
  }

  const payload = {
    version: String(enc.version || 'V3_1_1'),
    coreCovenants: CORE_COVENANTS,
    subCovenants: SUB_COVENANTS,
    covenantNames: COVENANT_NAMES,
    covenantIdByName,
    bondGridSize: BOND_GRID_SIZE,
    bondDiscRadius: BOND_DISC_RADIUS,
    bondScaleMult: BOND_SCALE_MULT,
    bondDiscCellCount: discMask.length,
    bondTemplatesB64: Buffer.concat(bondChunks).toString('base64'),
    cardGridSize: CARD_GRID_SIZE,
    cardExclusions: CARD_EXCLUSIONS,
    cardActiveCellCount: cardMask.length,
    operators: visibleOps,
    operatorRgbB64: Buffer.concat(opChunks).toString('base64'),
  };

  const output = [
    '// Auto-generated by scripts/build-operator-ban-index.cjs — DO NOT EDIT MANUALLY.',
    `module.exports = ${JSON.stringify(payload)};`,
    '',
  ].join('\n');

  fs.writeFileSync(OUT_PATH, output, 'utf8');
  return {
    outPath: OUT_PATH,
    bytes: Buffer.byteLength(output, 'utf8'),
    bondCount: COVENANT_NAMES.length,
    operatorCount: visibleOps.length,
    discCells: discMask.length,
    cardCells: cardMask.length,
  };
}

if (require.main === module) {
  const stats = buildOperatorBanIndex();
  console.log(
    `Generated ${path.relative(ROOT, stats.outPath)} (${(stats.bytes / 1024).toFixed(1)} KB): `
    + `${stats.bondCount} bonds (${stats.discCells} cells), ${stats.operatorCount} operators (${stats.cardCells} cells).`,
  );
}

module.exports = {
  decodePngRgba,
  buildBondDiscMask,
  buildCardActiveMask,
  extractBondTemplateInt8,
  extractOperatorRgb24,
  buildOperatorBanIndex,
};
