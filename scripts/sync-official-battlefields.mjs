import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const Q_DESERT = [[225, 134], [798, 134], [855, 326], [182, 326]];
const Q_KJERAG = [[196, 190], [778, 190], [842, 388], [150, 388]];
const Q_LEITH_BOSS = [[187, 98], [786, 98], [862, 308], [130, 308]];
const Q_LEITH_MID = [[194, 132], [792, 132], [864, 340], [138, 340]];

const battlefields = [
  ['01', '阻隔工事', '标准训练场（阻隔工事）', '荒漠峡谷', undefined, Q_DESERT, Q_DESERT],
  ['02', '中央高台', '中央四格高台', '荒漠峡谷', undefined, Q_DESERT, Q_DESERT],
  ['03', '工事射击台', '阻隔工事与射击台', '荒漠峡谷', undefined, Q_DESERT, Q_DESERT],
  ['04', '源石地板', '活性源石地板', '荒漠峡谷', '活性源石地板', Q_DESERT, Q_DESERT],
  ['05', '领袖高台', '领袖高台阵地', '气球大道', undefined, Q_DESERT, Q_DESERT],
  ['06', '盐渍沼泽', '盐渍沼泽', '盐沼荒地', '盐渍沼泽', Q_DESERT, Q_DESERT],
  ['09', '决斗草坪', '决斗草坪', '谢拉格雪原', '决斗草坪', Q_KJERAG, Q_KJERAG],
  ['10', '莱塔尼亚', '莱塔尼亚街区', '莱塔尼亚街区', undefined, Q_LEITH_BOSS, Q_LEITH_MID],
  ['11', '谢拉格', '谢拉格雪原', '谢拉格雪原', undefined, Q_KJERAG, Q_KJERAG],
  ['12', '加速地板', '莱塔尼亚加速地板', '莱塔尼亚街区', '加速地板', Q_LEITH_BOSS, Q_LEITH_MID],
];
const tileTypes = new Map(Object.entries({
  tile_fence_bound: ['high'],
  tile_wall: ['high'],
  tile_infection: ['special', 'infection', '活性源石地板（地面可部署）'],
  tile_mire: ['special', 'mire', '盐渍沼泽（地面可部署）'],
  tile_duel_grassland: ['special', 'duel', '决斗草坪（地面可部署）'],
  tile_speedup: ['special', 'speedup', '加速地板（地面可部署）'],
  tile_road: ['ground'],
  tile_end: ['blueGate'],
  tile_start: ['redGate'],
  tile_telout: ['hole', 'stairs', '楼梯通道（不可部署）'],
  tile_telin: ['hole', 'stairs', '楼梯通道（不可部署）'],
  tile_floor: ['hole', 'wall', '不可部署区域'],
  tile_forbidden: ['hole', 'wall', '不可部署区域'],
}));
const crate = ['box', 'crate', '阻隔工事（不可部署）'];
const platform = ['high', 'platform', '射击台（高台可部署）'];

function readBoard(id, { mapData, predefines }, startRow) {
  const devices = new Map();
  for (const t of predefines.tokenInsts) {
    if (t.hidden) continue;
    const { position, inst } = t;
    const x = position.col - 2;
    const y = mapData.map.length - 1 - position.row - startRow;
    if (x < 0 || x >= 10 || y < 0 || y >= 4) continue;
    const cell = [x, y].join(',');
    const key = inst.characterKey;
    if (devices.has(cell)) throw new Error(`bf-${id} row ${startRow}, cell ${cell}: overlapping devices`);
    if (key === 'trap_1105_accrate') devices.set(cell, crate);
    else if (key === 'trap_1106_achplat') devices.set(cell, platform);
    else throw new Error(`bf-${id} row ${startRow}, cell ${cell}: unknown trap ${key}`);
  }
  const features = {};
  const tiles = Array.from({ length: 4 }, (_, y) => Array.from({ length: 10 }, (_, x) => {
    const cell = [x, y].join(',');
    const key = mapData.tiles[mapData.map[startRow + y][2 + x]]?.tileKey;
    if (!tileTypes.has(key)) throw new Error(`bf-${id} row ${startRow}, cell ${cell}: unknown tile ${key}`);
    // 列 x=9 (col 11) 位于右侧 Boss 楼梯/红门之外，属相邻玩家过渡区，不纳入本方部署范围。
    const [tile, kind, label] = x === 9 ? ['hole', 'wall', '不可部署区域'] : (devices.get(cell) ?? tileTypes.get(key));
    if (kind) features[cell] = { kind, label };
    return tile;
  }));
  return { tiles, features };
}

async function download(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'PRTS-Stronghold/2.4' }, signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return response;
}

async function fetchImage(id, stage, path) {
  const cached = await readFile(new URL(`../public${path}`, import.meta.url)).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (cached && execFileSync('python', ['-c', `
from io import BytesIO
from PIL import Image
import sys
try:
    with Image.open(BytesIO(sys.stdin.buffer.read())) as img:
        img.load()
        print(int(img.format == 'WEBP' and img.size == (910, 512)))
except (OSError, ValueError):
    print(0)
`], { input: cached }).toString().trim() === '1') return;
  const filename = `卫戍协议规程_战场${id}_场地${stage}_地图.png`;
  const hash = createHash('md5').update(filename).digest('hex');
  const response = await download(`https://media.prts.wiki/${hash[0]}/${hash.slice(0, 2)}/${encodeURIComponent(filename)}`);
  return execFileSync('python', ['-c', `
from io import BytesIO
from PIL import Image
import sys
with Image.open(BytesIO(sys.stdin.buffer.read())) as img:
    if img.format != 'PNG' or img.size != (910, 512):
        raise ValueError(f"{sys.argv[1]}: expected 910x512 PNG, received {img.format} {img.size}")
    img.save(sys.stdout.buffer, format='WEBP', quality=86, method=6)
`, filename], { input: Buffer.from(await response.arrayBuffer()), maxBuffer: 4 * 1024 * 1024 });
}

const images = new Map();
const catalog = { imageWidth: 910, imageHeight: 512, boardQuad: Q_DESERT, battlefields: [] };
for (const [id, short, full, region, specialTileLabel, boardQuad, midBoardQuad] of battlefields) {
  const level = await (await download(`https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/levels/activities/act3autochess/level_act3autochess_m${id}.json`)).json();
  const mid = readBoard(id, level, 1);
  const boss = readBoard(id, level, 15);
  const midImageUrl = `/assets/battlefields/bf-${id}-mid.webp`;
  const imageUrl = `/assets/battlefields/bf-${id}-boss.webp`;
  const [midImage, bossImage] = await Promise.all([fetchImage(id, 1, midImageUrl), fetchImage(id, 3, imageUrl)]);
  if (midImage) images.set(midImageUrl, midImage);
  if (bossImage) images.set(imageUrl, bossImage);
  catalog.battlefields.push({
    id: `bf-${id}`, code: `#${id}`, name: `战场 #${id} · ${full}`, shortName: `战场 #${id} · ${short}`, region,
    imageUrl, midImageUrl, specialTileLabel, hasMidDiff: JSON.stringify(mid) !== JSON.stringify(boss),
    boardQuad, midBoardQuad,
    tiles: boss.tiles, midTiles: mid.tiles, tileFeatures: boss.features, midTileFeatures: mid.features,
  });
  console.log(`Verified bf-${id}: two 910×512 images, two 10×4 boards`);
}
await mkdir(new URL('../public/assets/battlefields/', import.meta.url), { recursive: true });
for (const [path, bytes] of images) await writeFile(new URL(`../public${path}`, import.meta.url), bytes);
await writeFile(new URL('../src/data/officialBattlefields.json', import.meta.url), JSON.stringify(catalog, null, 2) + '\n');
