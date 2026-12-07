// 青逝痕 Tenkinoko 制作
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeFormatBits,
  computeVersionBits,
  encodeQrCode,
  gfMul,
  maskCondition,
  renderQrSvgPath,
  type QrCodeMatrix,
  type QrEccLevel,
} from './qrCode';

function buildFunctionMask(version: number, size: number): boolean[][] {
  const isFunc = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const markFinder = (tr: number, lc: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = tr + dr;
        const c = lc + dc;
        if (r >= 0 && r < size && c >= 0 && c < size) isFunc[r][c] = true;
      }
    }
  };
  markFinder(0, 0);
  markFinder(0, size - 7);
  markFinder(size - 7, 0);
  for (let i = 8; i < size - 8; i++) {
    isFunc[6][i] = true;
    isFunc[i][6] = true;
  }
  const centersTable = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  const centers = centersTable[version - 1];
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          isFunc[centers[i] + dr][centers[j] + dc] = true;
        }
      }
    }
  }
  isFunc[4 * version + 9][8] = true;
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunc[8][i] = true;
      isFunc[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) isFunc[8][size - 1 - i] = true;
  for (let i = 0; i < 7; i++) isFunc[size - 1 - i][8] = true;
  if (version >= 7) {
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      isFunc[a][b] = true;
      isFunc[b][a] = true;
    }
  }
  return isFunc;
}

function gfPow(alphaExp: number): number {
  let x = 1;
  for (let i = 0; i < alphaExp; i++) {
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  return x;
}

function evalPolyAtRoot(codewordBlock: readonly number[], rootExp: number): number {
  const root = gfPow(rootExp);
  let acc = 0;
  for (const byte of codewordBlock) {
    acc = gfMul(acc, root) ^ byte;
  }
  return acc;
}

function decodeQrMatrixForTest(qr: QrCodeMatrix): string {
  const { size, modules, version } = qr;
  // 1. Read both Format Information copies & verify agreement + BCH(15,5) syndrome = 0
  let fmt1 = 0;
  for (let i = 0; i <= 5; i++) if (modules[i][8]) fmt1 |= 1 << i;
  if (modules[7][8]) fmt1 |= 1 << 6;
  if (modules[8][8]) fmt1 |= 1 << 7;
  if (modules[8][7]) fmt1 |= 1 << 8;
  for (let i = 9; i < 15; i++) if (modules[8][14 - i]) fmt1 |= 1 << i;

  let fmt2 = 0;
  for (let i = 0; i < 8; i++) if (modules[8][size - 1 - i]) fmt2 |= 1 << i;
  for (let i = 8; i < 15; i++) if (modules[size - 15 + i][8]) fmt2 |= 1 << i;
  assert.equal(fmt1, fmt2, 'both format info copies must match');

  const unmaskedFmt = fmt1 ^ 0x5412;
  let bchRem = unmaskedFmt;
  for (let i = 14; i >= 10; i--) {
    if ((bchRem >>> i) & 1) bchRem ^= 0x537 << (i - 10);
  }
  assert.equal(bchRem, 0, 'format info BCH(15,5) syndrome must be 0');
  const eclBits = (unmaskedFmt >>> 13) & 0b11;
  const mask = (unmaskedFmt >>> 10) & 0b111;
  const ecc: QrEccLevel = eclBits === 0b01 ? 'L' : 'M';
  assert.equal(ecc, qr.ecc);
  assert.equal(mask, qr.mask);

  // Dark module invariant
  assert.equal(modules[4 * version + 9][8], true, 'dark module must be true');

  // 2. Unmask & read zigzag bits
  const isFunc = buildFunctionMask(version, size);
  const bits: number[] = [];
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const col = rightCol - dx;
        if (!isFunc[row][col]) {
          const bit = modules[row][col] !== maskCondition(mask, row, col);
          bits.push(bit ? 1 : 0);
        }
      }
    }
    upward = !upward;
  }

  const totalBytes = Math.floor(bits.length / 8);
  const rawCodewords = new Uint8Array(totalBytes);
  for (let i = 0; i < totalBytes; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    rawCodewords[i] = v;
  }

  // 3. De-interleave RS blocks & verify every RS syndrome == 0
  const tableM = [
    [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0],
    [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44],
  ];
  const tableL = [
    [7, 1, 19, 0, 0], [10, 1, 34, 0, 0], [15, 1, 55, 0, 0], [20, 1, 80, 0, 0], [26, 1, 108, 0, 0],
    [18, 2, 68, 0, 0], [20, 2, 78, 0, 0], [24, 2, 97, 0, 0], [30, 2, 116, 0, 0], [18, 2, 68, 2, 69],
  ];
  const [ecLen, g1Blocks, g1Data, g2Blocks, g2Data] = (ecc === 'M' ? tableM : tableL)[version - 1];
  const blockCount = g1Blocks + g2Blocks;
  const dataBlocks: number[][] = Array.from({ length: blockCount }, () => []);
  const ecBlocks: number[][] = Array.from({ length: blockCount }, () => []);
  const maxData = Math.max(g1Data, g2Data);
  let pos = 0;
  for (let col = 0; col < maxData; col++) {
    for (let b = 0; b < blockCount; b++) {
      const targetLen = b < g1Blocks ? g1Data : g2Data;
      if (col < targetLen) dataBlocks[b].push(rawCodewords[pos++]);
    }
  }
  for (let col = 0; col < ecLen; col++) {
    for (let b = 0; b < blockCount; b++) {
      ecBlocks[b].push(rawCodewords[pos++]);
    }
  }
  for (let b = 0; b < blockCount; b++) {
    const fullBlock = [...dataBlocks[b], ...ecBlocks[b]];
    for (let r = 0; r < ecLen; r++) {
      assert.equal(evalPolyAtRoot(fullBlock, r), 0, `RS syndrome root alpha^${r} must be 0 in block ${b}`);
    }
  }

  // 4. Reassemble data bitstream and decode Byte-mode UTF-8 payload
  const dataStream = dataBlocks.flat();
  const dataBits: number[] = [];
  for (const byte of dataStream) {
    for (let i = 7; i >= 0; i--) dataBits.push((byte >>> i) & 1);
  }
  let cursor = 0;
  const readBits = (n: number) => {
    let val = 0;
    for (let i = 0; i < n; i++) val = (val << 1) | dataBits[cursor++];
    return val;
  };
  const mode = readBits(4);
  assert.equal(mode, 0b0100, 'mode must be Byte (0100)');
  const charCount = readBits(version <= 9 ? 8 : 16);
  const outBytes = new Uint8Array(charCount);
  for (let i = 0; i < charCount; i++) {
    outBytes[i] = readBits(8);
  }
  return new TextDecoder().decode(outBytes);
}

test('ISO/IEC 18004 Format & Version BCH constants match specification tables', () => {
  // ISO/IEC 18004 Annex C Table C.1
  assert.equal(computeFormatBits('M', 0), 0x5412);
  assert.equal(computeFormatBits('M', 2), 0x5e7c);
  assert.equal(computeFormatBits('L', 0), 0x77c4);
  // ISO/IEC 18004 Annex D Table D.1
  assert.equal(computeVersionBits(7), 0x07c94);
  assert.equal(computeVersionBits(10), 0x0a4d3);
});

test('encodeQrCode round-trips LAN secondary screen URLs across multi-NIC IPs, USB loopback, and versions 1..10', () => {
  const samples = [
    'http://192.168.124.65:39527/?pin=4829',
    'http://192.168.5.50:39527/?pin=0042',
    'http://127.0.0.1:39527/?pin=9999',
    'http://10.0.0.8:39527/?companion=1&pin=7315',
    'PRTS',
    'https://plaza.prts325.top/board?topic=卫戍战术副屏扫码直连测试',
    `http://192.168.31.100:39527/?pin=1234&extra=${'abcdef0123456789'.repeat(10)}`,
    `http://192.168.31.100:39527/?pin=1234&long=${'x'.repeat(200)}`,
  ];

  for (const url of samples) {
    const qr = encodeQrCode(url, 'M');
    assert.equal(qr.size, 17 + qr.version * 4);
    assert.equal(decodeQrMatrixForTest(qr), url);

    const svg = renderQrSvgPath(qr.modules, 4);
    assert.equal(svg.viewBoxSize, qr.size + 8);
    assert.ok(svg.pathData.startsWith('M4 4h7v1h-7z'), 'top-left finder top bar must start at quiet-zone (4,4) with width 7');
  }
});

test('encodeQrCode rejects oversized payloads cleanly', () => {
  assert.throws(() => encodeQrCode('a'.repeat(300)), RangeError);
});
