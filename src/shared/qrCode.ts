// 青逝痕 Tenkinoko 制作
// Self-contained offline ISO/IEC 18004 QR Code encoder (Byte mode, Versions 1–10, ECC L/M).

export type QrEccLevel = 'L' | 'M';

export interface QrCodeMatrix {
  version: number;
  size: number;
  ecc: QrEccLevel;
  mask: number;
  modules: boolean[][];
}

interface VersionSpec {
  ecCodewordsPerBlock: number;
  g1Blocks: number;
  g1DataCodewords: number;
  g2Blocks: number;
  g2DataCodewords: number;
}

// ISO/IEC 18004 Table 9 — Versions 1..10 for ECC levels M and L
const VERSION_SPECS: Record<QrEccLevel, readonly VersionSpec[]> = {
  M: [
    { ecCodewordsPerBlock: 10, g1Blocks: 1, g1DataCodewords: 16, g2Blocks: 0, g2DataCodewords: 0 }, // V1 (26)
    { ecCodewordsPerBlock: 16, g1Blocks: 1, g1DataCodewords: 28, g2Blocks: 0, g2DataCodewords: 0 }, // V2 (44)
    { ecCodewordsPerBlock: 26, g1Blocks: 1, g1DataCodewords: 44, g2Blocks: 0, g2DataCodewords: 0 }, // V3 (70)
    { ecCodewordsPerBlock: 18, g1Blocks: 2, g1DataCodewords: 32, g2Blocks: 0, g2DataCodewords: 0 }, // V4 (100)
    { ecCodewordsPerBlock: 24, g1Blocks: 2, g1DataCodewords: 43, g2Blocks: 0, g2DataCodewords: 0 }, // V5 (134)
    { ecCodewordsPerBlock: 16, g1Blocks: 4, g1DataCodewords: 27, g2Blocks: 0, g2DataCodewords: 0 }, // V6 (172)
    { ecCodewordsPerBlock: 18, g1Blocks: 4, g1DataCodewords: 31, g2Blocks: 0, g2DataCodewords: 0 }, // V7 (196)
    { ecCodewordsPerBlock: 22, g1Blocks: 2, g1DataCodewords: 38, g2Blocks: 2, g2DataCodewords: 39 }, // V8 (242)
    { ecCodewordsPerBlock: 22, g1Blocks: 3, g1DataCodewords: 36, g2Blocks: 2, g2DataCodewords: 37 }, // V9 (292)
    { ecCodewordsPerBlock: 26, g1Blocks: 4, g1DataCodewords: 43, g2Blocks: 1, g2DataCodewords: 44 }, // V10 (346)
  ],
  L: [
    { ecCodewordsPerBlock: 7, g1Blocks: 1, g1DataCodewords: 19, g2Blocks: 0, g2DataCodewords: 0 }, // V1 (26)
    { ecCodewordsPerBlock: 10, g1Blocks: 1, g1DataCodewords: 34, g2Blocks: 0, g2DataCodewords: 0 }, // V2 (44)
    { ecCodewordsPerBlock: 15, g1Blocks: 1, g1DataCodewords: 55, g2Blocks: 0, g2DataCodewords: 0 }, // V3 (70)
    { ecCodewordsPerBlock: 20, g1Blocks: 1, g1DataCodewords: 80, g2Blocks: 0, g2DataCodewords: 0 }, // V4 (100)
    { ecCodewordsPerBlock: 26, g1Blocks: 1, g1DataCodewords: 108, g2Blocks: 0, g2DataCodewords: 0 }, // V5 (134)
    { ecCodewordsPerBlock: 18, g1Blocks: 2, g1DataCodewords: 68, g2Blocks: 0, g2DataCodewords: 0 }, // V6 (172)
    { ecCodewordsPerBlock: 20, g1Blocks: 2, g1DataCodewords: 78, g2Blocks: 0, g2DataCodewords: 0 }, // V7 (196)
    { ecCodewordsPerBlock: 24, g1Blocks: 2, g1DataCodewords: 97, g2Blocks: 0, g2DataCodewords: 0 }, // V8 (242)
    { ecCodewordsPerBlock: 30, g1Blocks: 2, g1DataCodewords: 116, g2Blocks: 0, g2DataCodewords: 0 }, // V9 (292)
    { ecCodewordsPerBlock: 18, g1Blocks: 2, g1DataCodewords: 68, g2Blocks: 2, g2DataCodewords: 69 }, // V10 (346)
  ],
};

// ISO/IEC 18004 Annex E — Alignment pattern center positions for Versions 1..10
const ALIGNMENT_CENTERS: readonly (readonly number[])[] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function initGaloisField() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

export function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

export function computeReedSolomonRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = buildGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

export function computeFormatBits(ecc: QrEccLevel, mask: number): number {
  const eclIndicator = ecc === 'L' ? 0b01 : 0b00; // M = 00, L = 01
  const data5 = ((eclIndicator << 3) | (mask & 0b111)) & 0x1f;
  let rem = data5 << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return (((data5 << 10) | rem) ^ 0x5412) & 0x7fff;
}

export function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x1f25 << (i - 12);
    }
  }
  return ((version << 12) | rem) & 0x3ffff;
}

function charCountBitsForByteMode(version: number): number {
  return version <= 9 ? 8 : 16;
}

function totalDataCodewords(spec: VersionSpec): number {
  return spec.g1Blocks * spec.g1DataCodewords + spec.g2Blocks * spec.g2DataCodewords;
}

function selectVersion(byteLength: number, preferredEcc: QrEccLevel): { version: number; ecc: QrEccLevel; spec: VersionSpec } {
  const levels: QrEccLevel[] = preferredEcc === 'M' ? ['M', 'L'] : ['L'];
  for (const ecc of levels) {
    const specs = VERSION_SPECS[ecc];
    for (let v = 1; v <= specs.length; v++) {
      const spec = specs[v - 1];
      const capacityBits = totalDataCodewords(spec) * 8;
      const neededBits = 4 + charCountBitsForByteMode(v) + byteLength * 8;
      if (neededBits <= capacityBits) {
        return { version: v, ecc, spec };
      }
    }
  }
  throw new RangeError(`QR payload too long (${byteLength} bytes; max 271 bytes supported)`);
}

function encodeDataCodewords(payload: Uint8Array, version: number, spec: VersionSpec): Uint8Array {
  const dataBytesCap = totalDataCodewords(spec);
  const capacityBits = dataBytesCap * 8;
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator = 0100
  pushBits(0b0100, 4);
  pushBits(payload.length, charCountBitsForByteMode(version));
  for (let i = 0; i < payload.length; i++) {
    pushBits(payload[i], 8);
  }

  // Terminator (up to 4 zero bits)
  const terminatorLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, terminatorLen);

  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const out = new Uint8Array(dataBytesCap);
  const writtenBytes = bits.length >>> 3;
  for (let i = 0; i < writtenBytes; i++) {
    let b = 0;
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i * 8 + j];
    }
    out[i] = b;
  }

  // Pad alternating 0xEC, 0x11
  for (let i = writtenBytes, padIdx = 0; i < dataBytesCap; i++, padIdx++) {
    out[i] = padIdx % 2 === 0 ? 0xec : 0x11;
  }
  return out;
}

function interleaveCodewords(dataCodewords: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < spec.g1Blocks; i++) {
    const block = dataCodewords.subarray(offset, offset + spec.g1DataCodewords);
    offset += spec.g1DataCodewords;
    dataBlocks.push(block);
    ecBlocks.push(computeReedSolomonRemainder(block, spec.ecCodewordsPerBlock));
  }
  for (let i = 0; i < spec.g2Blocks; i++) {
    const block = dataCodewords.subarray(offset, offset + spec.g2DataCodewords);
    offset += spec.g2DataCodewords;
    dataBlocks.push(block);
    ecBlocks.push(computeReedSolomonRemainder(block, spec.ecCodewordsPerBlock));
  }

  const totalBlocks = dataBlocks.length;
  const maxDataLen = Math.max(spec.g1DataCodewords, spec.g2DataCodewords);
  const totalLen = dataCodewords.length + totalBlocks * spec.ecCodewordsPerBlock;
  const result = new Uint8Array(totalLen);
  let pos = 0;

  for (let col = 0; col < maxDataLen; col++) {
    for (let b = 0; b < totalBlocks; b++) {
      if (col < dataBlocks[b].length) {
        result[pos++] = dataBlocks[b][col];
      }
    }
  }
  for (let col = 0; col < spec.ecCodewordsPerBlock; col++) {
    for (let b = 0; b < totalBlocks; b++) {
      result[pos++] = ecBlocks[b][col];
    }
  }
  return result;
}

function drawFunctionPatterns(version: number, size: number): { modules: boolean[][]; isFunction: boolean[][] } {
  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const setFunc = (row: number, col: number, dark: boolean) => {
    if (row < 0 || row >= size || col < 0 || col >= size) return;
    modules[row][col] = dark;
    isFunction[row][col] = true;
  };

  // Finder patterns + 1-module white separator
  const placeFinder = (topRow: number, leftCol: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topRow + dr;
        const c = leftCol + dc;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (onBorder || inCenter));
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    setFunc(6, i, dark);
    setFunc(i, 6, dark);
  }

  // Alignment patterns
  const centers = ALIGNMENT_CENTERS[version - 1];
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      if (
        (i === 0 && j === 0)
        || (i === 0 && j === centers.length - 1)
        || (i === centers.length - 1 && j === 0)
      ) {
        continue;
      }
      const cr = centers[i];
      const cc = centers[j];
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Dark module
  setFunc(4 * version + 9, 8, true);

  // Reserve Format Information slots
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunction[8][i] = true;
      isFunction[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    isFunction[8][size - 1 - i] = true;
  }
  for (let i = 0; i < 7; i++) {
    isFunction[size - 1 - i][8] = true;
  }

  // Version Information (version >= 7)
  if (version >= 7) {
    const verBits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const dark = ((verBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  return { modules, isFunction };
}

function writeFormatInformation(modules: boolean[][], size: number, ecc: QrEccLevel, mask: number) {
  const bits = computeFormatBits(ecc, mask);
  for (let i = 0; i <= 5; i++) modules[i][8] = ((bits >>> i) & 1) === 1;
  modules[7][8] = ((bits >>> 6) & 1) === 1;
  modules[8][8] = ((bits >>> 7) & 1) === 1;
  modules[8][7] = ((bits >>> 8) & 1) === 1;
  for (let i = 9; i < 15; i++) modules[8][14 - i] = ((bits >>> i) & 1) === 1;

  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = ((bits >>> i) & 1) === 1;
  for (let i = 8; i < 15; i++) modules[size - 15 + i][8] = ((bits >>> i) & 1) === 1;
}

function placeCodewordsZigzag(modules: boolean[][], isFunction: boolean[][], size: number, codewords: Uint8Array) {
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const col = rightCol - dx;
        if (!isFunction[row][col]) {
          let dark = false;
          if (bitIndex < totalBits) {
            dark = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
            bitIndex++;
          }
          modules[row][col] = dark;
        }
      }
    }
    upward = !upward;
  }
}

export function maskCondition(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0: return (row + col) % 2 === 0;
    case 1: return row % 2 === 0;
    case 2: return col % 3 === 0;
    case 3: return (row + col) % 3 === 0;
    case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default: return false;
  }
}

function hasFinderLikePattern(line: readonly boolean[], start: number): boolean {
  // 1:1:3:1:1 dark-light-dark3-light-dark with >= 4 light modules on either side
  if (
    !line[start]
    || line[start + 1]
    || !line[start + 2]
    || !line[start + 3]
    || !line[start + 4]
    || line[start + 5]
    || !line[start + 6]
  ) {
    return false;
  }
  const leftClear = start >= 4 && !line[start - 1] && !line[start - 2] && !line[start - 3] && !line[start - 4];
  const rightClear = start + 10 < line.length && !line[start + 7] && !line[start + 8] && !line[start + 9] && !line[start + 10];
  return leftClear || rightClear;
}

function computePenaltyScore(modules: readonly (readonly boolean[])[], size: number): number {
  let penalty = 0;

  // N1: Adjacent modules in row/col of same color (5+ consecutive)
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // N2: 2x2 same-color blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const color = modules[r][c];
      if (color === modules[r][c + 1] && color === modules[r + 1][c] && color === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // N3: Finder-like 1:1:3:1:1 patterns in rows and columns
  const colBuf: boolean[] = new Array(size);
  for (let r = 0; r < size; r++) {
    const row = modules[r];
    for (let c = 0; c <= size - 7; c++) {
      if (hasFinderLikePattern(row, c)) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r < size; r++) colBuf[r] = modules[r][c];
    for (let r = 0; r <= size - 7; r++) {
      if (hasFinderLikePattern(colBuf, r)) penalty += 40;
    }
  }

  // N4: Proportion of dark modules
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) darkCount++;
    }
  }
  const total = size * size;
  const k = Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1;
  if (k > 0) penalty += k * 10;

  return penalty;
}

export function encodeQrCode(text: string, preferredEcc: QrEccLevel = 'M'): QrCodeMatrix {
  const bytes = new TextEncoder().encode(text);
  const { version, ecc, spec } = selectVersion(bytes.length, preferredEcc);
  const size = 17 + version * 4;
  const dataCodewords = encodeDataCodewords(bytes, version, spec);
  const fullCodewords = interleaveCodewords(dataCodewords, spec);
  const { modules: baseModules, isFunction } = drawFunctionPatterns(version, size);
  placeCodewordsZigzag(baseModules, isFunction, size, fullCodewords);

  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestModules: boolean[][] = baseModules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row, r) =>
      row.map((cell, c) => (isFunction[r][c] ? cell : (cell !== maskCondition(mask, r, c)))),
    );
    writeFormatInformation(candidate, size, ecc, mask);
    const score = computePenaltyScore(candidate, size);
    if (score < bestPenalty) {
      bestPenalty = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  return {
    version,
    size,
    ecc,
    mask: bestMask,
    modules: bestModules,
  };
}

export function renderQrSvgPath(
  modules: readonly (readonly boolean[])[],
  margin = 4,
): { viewBoxSize: number; pathData: string } {
  const size = modules.length;
  const pad = Math.max(0, Math.trunc(margin));
  const parts: string[] = [];
  for (let r = 0; r < size; r++) {
    const row = modules[r];
    let c = 0;
    while (c < size) {
      if (!row[c]) {
        c++;
        continue;
      }
      let run = 1;
      while (c + run < size && row[c + run]) run++;
      parts.push(`M${c + pad} ${r + pad}h${run}v1h-${run}z`);
      c += run;
    }
  }
  return {
    viewBoxSize: size + pad * 2,
    pathData: parts.join(''),
  };
}
