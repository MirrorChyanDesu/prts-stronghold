// 青逝痕 Tenkinoko 制作
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CORE_COVENANTS = [
  '炎', '萨尔贡', '阿戈尔', '叙拉古', '卡西米尔', '维多利亚', '谢拉格', '乌萨斯', '伊比利亚', '莱塔尼亚',
];
const SUB_COVENANTS = [
  '精准', '远见', '投资人', '突袭', '不屈', '调和', '协防干员', '独行', '绝技', '聚合',
  '奥术', '迅捷', '灵巧', '坚守', '助力', '奇迹',
];
const COVENANT_NAMES = [...CORE_COVENANTS, ...SUB_COVENANTS];
const CORE_SET = new Set(CORE_COVENANTS);
const SUB_SET = new Set(SUB_COVENANTS);
const BADGE_OFFSET_RATIOS = [2.8, 2.25, 3.15, 3.85, 4.35];
const SORTED_NAMES = [...COVENANT_NAMES].sort((a, b) => b.length - a.length);
const UNIQUE_SINGLE_CHAR_MAP = {
  坚: ['坚守', 0, 2], 守: ['坚守', 1, 2],
  灵: ['灵巧', 0, 2], 巧: ['灵巧', 1, 2],
  助: ['助力', 0, 2], 力: ['助力', 1, 2],
  远: ['远见', 0, 2], 见: ['远见', 1, 2],
  奇: ['奇迹', 0, 2], 迹: ['奇迹', 1, 2], 屈: ['不屈', 1, 2],
  调: ['调和', 0, 2], 和: ['调和', 1, 2],
  独: ['独行', 0, 2], 行: ['独行', 1, 2],
  绝: ['绝技', 0, 2], 技: ['绝技', 1, 2],
  精: ['精准', 0, 2], 准: ['精准', 1, 2],
  迅: ['迅捷', 0, 2], 捷: ['迅捷', 1, 2],
  突: ['突袭', 0, 2], 袭: ['突袭', 1, 2],
  聚: ['聚合', 0, 2], 合: ['聚合', 1, 2],
  奥: ['奥术', 0, 2], 术: ['奥术', 1, 2],
  谢: ['谢拉格', 0, 3], 格: ['谢拉格', 2, 3],
  乌: ['乌萨斯', 0, 3], 斯: ['乌萨斯', 2, 3],
  阿: ['阿戈尔', 0, 3], 戈: ['阿戈尔', 1, 3],
  叙: ['叙拉古', 0, 3], 古: ['叙拉古', 2, 3],
  卡: ['卡西米尔', 0, 4], 西: ['卡西米尔', 1, 4], 米: ['卡西米尔', 2, 4],
  莱: ['莱塔尼亚', 0, 4], 塔: ['莱塔尼亚', 1, 4], 尼: ['莱塔尼亚', 2, 4],
  维: ['维多利亚', 0, 4], 多: ['维多利亚', 1, 4],
  伊: ['伊比利亚', 0, 4], 比: ['伊比利亚', 1, 4], 贡: ['萨尔贡', 2, 3],
  投: ['投资人', 0, 3], 资: ['投资人', 1, 3],
  协: ['协防干员', 0, 4], 防: ['协防干员', 1, 4],
};
const SHORTCUT = 'CommandOrControl+Shift+F8';
const AUTO_POLL_MS = 900;
const MAX_STDOUT = 2 * 1024 * 1024;

const PS_WINRT_OCR_SCRIPT = String.raw`
$engine = $null
$ErrorActionPreference = 'Stop'
$initError = ''
try {
  try { [Console]::InputEncoding = [System.Text.Encoding]::UTF8 } catch {}
  try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
  $OutputEncoding = [System.Text.Encoding]::UTF8
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  Add-Type -AssemblyName System.Drawing
  $null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Foundation, ContentType = WindowsRuntime]
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name.StartsWith('IAsyncOperation')
  })[0]
  function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    $netTask.Result
  }
  foreach ($tag in @('zh-Hans-CN', 'zh-Hans', 'zh-CN')) {
    $lang = New-Object Windows.Globalization.Language($tag)
    if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($lang)) {
      $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
      if ($engine) { break }
    }
  }
  if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
  if (-not $engine) { $initError = '系统未安装简体中文 OCR 语言组件。' }
} catch { $initError = $_.Exception.Message }

function Run-OcrOnBitmap([System.Drawing.Bitmap]$bmp, [double]$invScale, [double]$offsetX, [double]$offsetY, [double]$padLeft) {
  $ms = [System.IO.MemoryStream]::new()
  $ras = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
  $writer = [Windows.Storage.Streams.DataWriter]::new($ras)
  $decoder = $null
  $soft = $null
  try {
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Bmp)
    $writer.WriteBytes($ms.ToArray())
    $null = Await ($writer.StoreAsync()) ([uint32])
    $ras.Seek(0)
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $soft = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Await ($engine.RecognizeAsync($soft)) ([Windows.Media.Ocr.OcrResult])
    $out = @()
    foreach ($line in $res.Lines) {
      $words = @()
      foreach ($w in $line.Words) {
        $rx = ($w.BoundingRect.X - $padLeft) * $invScale + $offsetX
        $ry = $w.BoundingRect.Y * $invScale + $offsetY
        $rw = $w.BoundingRect.Width * $invScale
        $rh = $w.BoundingRect.Height * $invScale
        if ($rx + $rw -gt 0 -and $rw -gt 1 -and $rh -gt 1) {
          $words += @{ t = $w.Text; x = [math]::Round($rx, 1); y = [math]::Round($ry, 1); w = [math]::Round($rw, 1); h = [math]::Round($rh, 1) }
        }
      }
      if ($words.Count -gt 0) { $out += ,$words }
    }
    return $out
  } finally {
    if ($soft) { $soft.Dispose() }
    if ($decoder -is [System.IDisposable]) { $decoder.Dispose() }
    $writer.Dispose()
    $ras.Dispose()
    $ms.Dispose()
  }
}

while (($line = [Console]::In.ReadLine()) -ne $null) {
  if (-not $line.Trim()) { continue }
  $reqId = ''
  try {
    $req = $line | ConvertFrom-Json
    $reqId = [string]$req.id
    if ($req.warmup) {
      $resp = @{ id = $reqId; ready = [bool]$engine; error = $initError } | ConvertTo-Json -Compress
      [Console]::Out.WriteLine($resp)
      continue
    }
    if (-not $engine) { throw "Windows OCR 组件不可用：$initError（精简版系统请安装简体中文语言包，或手动点选受限盟约）" }
    $raw = [Convert]::FromBase64String([string]$req.image)
    $inStream = [System.IO.MemoryStream]::new($raw)
    $src = [System.Drawing.Bitmap]::new($inStream)
    $scaled = $null
    $leftBmp = $null
    $g = $null
    $lg = $null
    $imgAttr = $null
    try {
      # 裁掉右侧 20% 无效地图预览区，仅保留左侧 0..80% 宽度与全高度（含顶部模式标题）
      $mainCropW = [Math]::Max(1, [int]($src.Width * 0.80))
      $scale = if ($src.Width -lt 1800) { 2.0 } elseif ($src.Width -lt 2400) { 1.5 } else { 1.0 }
      $scaled = [System.Drawing.Bitmap]::new([int]($mainCropW * $scale), [int]($src.Height * $scale))
      $g = [System.Drawing.Graphics]::FromImage($scaled)
      $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $g.DrawImage($src, [System.Drawing.Rectangle]::new(0, 0, $scaled.Width, $scaled.Height), [System.Drawing.Rectangle]::new(0, 0, $mainCropW, $src.Height), [System.Drawing.GraphicsUnit]::Pixel)
      $g.Dispose()
      $g = $null
      $lines = @(Run-OcrOnBitmap $scaled (1.0 / $scale) 0 0 0)
      $scaled.Dispose()
      $scaled = $null

      # 按去重后的盟约数量决定是否补扫，左列排序随对局变化。
      $sb = [System.Text.StringBuilder]::new()
      foreach ($ln in $lines) {
        foreach ($w in $ln) {
          $null = $sb.Append([string]$w.t)
        }
      }
      $firstText = $sb.ToString() -replace '\s+', ''
      $isQuickTitle = $firstText.Contains('极速模拟')
      $recognizedCount = @('${COVENANT_NAMES.join("','")}' | Where-Object { $firstText.Contains($_) }).Count
      $targetCount = if ($isQuickTitle) { 18 } else { 26 }
      $skipLeftRescue = $firstText.Length -lt 6 -or $recognizedCount -ge $targetCount

      $extra = @()
      if (-not $skipLeftRescue) {
        $cropW = [Math]::Min($src.Width, [Math]::Max(80, [int]($src.Width * 0.80)))
        $cropY = [int]($src.Height * 0.16)
        $cropH = [Math]::Max(1, $src.Height - $cropY)
        $subScale = if ($src.Width -lt 1400) { 3.0 } else { 2.0 }
        $pad = 48
        $leftBmp = [System.Drawing.Bitmap]::new([int]($cropW * $subScale + $pad * 2), [int]($cropH * $subScale + $pad))
        $lg = [System.Drawing.Graphics]::FromImage($leftBmp)
        $lg.Clear([System.Drawing.Color]::FromArgb(18, 22, 24))
        $lg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $destRect = [System.Drawing.Rectangle]::new($pad, 0, [int]($cropW * $subScale), [int]($cropH * $subScale))
        $matrix = [System.Drawing.Imaging.ColorMatrix]::new()
        $matrix.Matrix00 = $matrix.Matrix11 = $matrix.Matrix22 = 1.65
        $matrix.Matrix40 = $matrix.Matrix41 = $matrix.Matrix42 = -0.06
        $imgAttr = [System.Drawing.Imaging.ImageAttributes]::new()
        $imgAttr.SetColorMatrix($matrix)
        $lg.DrawImage($src, $destRect, 0, $cropY, $cropW, $cropH, [System.Drawing.GraphicsUnit]::Pixel, $imgAttr)
        $lg.Dispose()
        $lg = $null
        $extra = @(Run-OcrOnBitmap $leftBmp (1.0 / $subScale) 0 $cropY $pad)
        $leftBmp.Dispose()
        $leftBmp = $null
      }

      $allLines = @($lines) + @($extra)
      $resp = @{ id = $reqId; width = $src.Width; height = $src.Height; lines = $allLines } | ConvertTo-Json -Compress -Depth 6
      [Console]::Out.WriteLine($resp)
    } finally {
      if ($imgAttr) { $imgAttr.Dispose() }
      if ($lg) { $lg.Dispose() }
      if ($leftBmp) { $leftBmp.Dispose() }
      if ($g) { $g.Dispose() }
      if ($scaled -and ($scaled -ne $src)) { $scaled.Dispose() }
      $src.Dispose()
      $inStream.Dispose()
    }
  } catch {
    $err = @{ id = $reqId; error = $_.Exception.Message } | ConvertTo-Json -Compress
    [Console]::Out.WriteLine($err)
  }
}
`;

function classifyCircleBgra(bgra, width, height, cx, cy, radius) {
  if (!bgra || width <= 0 || height <= 0 || bgra.length < width * height * 4) return 0;
  if (radius < 6 || cx - radius < 0 || cy - radius < 0 || cx + radius >= width || cy + radius >= height) return 0;
  const r2 = radius * radius;
  let count = 0;
  let green = 0;
  let neutral = 0;
  let bright = 0;
  const yStart = Math.floor(cy - radius);
  const yEnd = Math.ceil(cy + radius);
  const xStart = Math.floor(cx - radius);
  const xEnd = Math.ceil(cx + radius);
  for (let y = yStart; y <= yEnd; y += 2) {
    const dy = y - cy;
    for (let x = xStart; x <= xEnd; x += 2) {
      const dx = x - cx;
      if (dx * dx + dy * dy > r2) continue;
      const offset = (y * width + x) * 4;
      const b = bgra[offset];
      const g = bgra[offset + 1];
      const r = bgra[offset + 2];
      count++;
      if (g > 110 && g - r > 55 && b - r > 35) green++;
      if (g > 45 && Math.max(r, g, b) - Math.min(r, g, b) < 45) neutral++;
      if (r > 92 && g > 92 && b > 92) bright++;
    }
  }
  if (!count) return 0;
  if (green > count * 0.20) return 1;
  if (green < count * 0.018 && neutral > count * 0.25 && bright > count * 0.020) return -1;
  return 0;
}

function classifyBadgeBgra(bgra, width, height, box) {
  const textHeight = box.bottom - box.top;
  if (textHeight < 6 || textHeight > height * 0.085) return 0;
  const cx = (box.left + box.right) / 2;
  const radius = 1.65 * textHeight;
  for (const ratio of BADGE_OFFSET_RATIOS) {
    const state = classifyCircleBgra(bgra, width, height, cx, box.top - ratio * textHeight, radius);
    if (state !== 0) return state;
  }
  return 0;
}

function isBlankOrBlackBgra(bgra, width, height) {
  if (!bgra || width <= 0 || height <= 0 || bgra.length < width * height * 4) return true;
  const stepX = Math.max(1, Math.floor(width / 48));
  const stepY = Math.max(1, Math.floor(height / 27));
  let total = 0;
  let blank = 0;
  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      const offset = (y * width + x) * 4;
      const b = bgra[offset];
      const g = bgra[offset + 1];
      const r = bgra[offset + 2];
      const a = bgra[offset + 3];
      total++;
      if (a === 0 || (r <= 2 && g <= 2 && b <= 2)) blank++;
    }
  }
  return total === 0 || (blank / total) >= 0.99;
}

function looksLikeCovenantScreen(bgra, width, height) {
  if (!bgra || width < 240 || height < 80 || bgra.length < width * height * 4) return { match: false, fingerprint: '' };
  let total = 0;
  let emerald = 0;
  let dark = 0;
  let bright = 0;
  let warm = 0;
  let hash = 2166136261;
  const stepX = Math.max(2, Math.floor(width / 96));
  const stepY = Math.max(2, Math.floor(height / 54));
  const xMin = Math.max(2, Math.floor(width * 0.01));
  const yMin = Math.floor(height * 0.16);
  const yMax = Math.floor(height * 0.88);
  const xMax = Math.floor(width * 0.78);
  for (let y = yMin; y < yMax; y += stepY) {
    for (let x = xMin; x < xMax; x += stepX) {
      const offset = (y * width + x) * 4;
      const b = bgra[offset];
      const g = bgra[offset + 1];
      const r = bgra[offset + 2];
      total++;
      if ((g > 110 && g - r > 55 && b - r > 35) || (g > 88 && g - r > 40 && b - r > 22)) emerald++;
      if (r < 56 && g < 64 && b < 68) dark++;
      if (Math.max(r, g, b) > 212) bright++;
      if (r > 155 && (r - g) > 45) warm++;
      hash = Math.imul(hash ^ ((r >> 3) << 10 | (g >> 3) << 5 | (b >> 3)), 16777619) >>> 0;
    }
  }
  if (!total) return { match: false, fingerprint: '' };
  const emeraldRatio = emerald / total;
  const darkRatio = dark / total;
  const brightRatio = bright / total;
  const warmRatio = warm / total;
  return {
    match: emeraldRatio >= 0.004
      && emeraldRatio <= 0.42
      && darkRatio >= 0.46
      && darkRatio <= 0.995
      && brightRatio <= 0.12
      && warmRatio <= 0.10,
    fingerprint: `${width}x${height}:${hash.toString(16)}`,
  };
}

function uniqueFuzzyCovenant(token) {
  if (COVENANT_NAMES.includes(token)) return token;
  if (token.length < 2 || token.length > 4) return null;
  const matches = COVENANT_NAMES.filter(target => {
    if (target.length !== token.length) return false;
    let diff = 0;
    for (let i = 0; i < target.length; i++) {
      if (target[i] !== token[i]) diff++;
    }
    // 2 字盟约要求高可信同音形近字表；3~4 字盟约允许最多 1 字形近误差且唯一命中
    if (target.length >= 3) return diff === 1;
    return false;
  });
  if (matches.length === 1) return matches[0];
  if (token.length === 3) {
    const sub4 = COVENANT_NAMES.filter(target => target.length === 4 && target.includes(token));
    if (sub4.length === 1) return sub4[0];
  }
  const nearTwo = {
    '迅漣': '迅捷', '迅连': '迅捷', '迅建': '迅捷', '谌和': '调和', '周和': '调和',
    '精淮': '精准', '精难': '精准', '奇迹': '奇迹', '聚台': '聚合', '独仃': '独行',
    '不居': '不屈', '助カ': '助力', '奥木': '奥术', '坚宁': '坚守',
    '灵污': '灵巧', '灵功': '灵巧', '远觅': '远见', '炎国': '炎',
    '绝枝': '绝技', '绝妓': '绝技', '绝伎': '绝技', '奇连': '奇迹', '奇绩': '奇迹',
    '突装': '突袭', '突袋': '突袭', '远现': '远见', '独街': '独行',
    '坚宇': '坚守', '紧守': '坚守', '竖守': '坚守', '鉴守': '坚守', '坚寺': '坚守',
    '坚寸': '坚守', '悭守': '坚守', '坚宝': '坚守', '坚安': '坚守',
    '不届': '不屈', '不屁': '不屈', '丕屈': '不屈', '聚会': '聚合', '娶合': '聚合',
    '奧术': '奥术', '粤术': '奥术', '精佳': '精准', '情准': '精准', '讯捷': '迅捷',
    '调禾': '调和', '肋力': '助力', '劲力': '助力', '炅巧': '灵巧', '绝投': '绝技',
    '突表': '突袭', '独衍': '独行', '运见': '远见',
  };
  return nearTwo[token] ?? null;
}

function extractCovenantBoxesFromLine(words) {
  if (!Array.isArray(words) || !words.length) return [];
  const chars = [];
  for (const w of words) {
    const text = String(w?.t ?? '');
    if (!text) continue;
    const len = [...text].length;
    const cw = Number(w.w) / Math.max(1, len);
    [...text].forEach((ch, idx) => {
      if (/^[\s,，.。、·:：;；!！?？'"“”‘’()（）[\]【】<>《》0-9A-Za-z+\-=_/\\|~`]+$/.test(ch)) return;
      chars.push({
        ch,
        left: Number(w.x) + idx * cw,
        top: Number(w.y),
        right: Number(w.x) + (idx + 1) * cw,
        bottom: Number(w.y) + Number(w.h),
      });
    });
  }
  chars.sort((a, b) => a.left - b.left);

  // 将同行字按水平间距拆成紧凑词组（同一盟约相邻字间距通常 < 0.9 * 字高）
  const clusters = [];
  for (const item of chars) {
    const prev = clusters[clusters.length - 1];
    const h = Math.max(6, item.bottom - item.top);
    if (prev && Math.abs(item.top - prev[0].top) <= h * 0.65 && item.left - prev[prev.length - 1].right <= h * 1.45) {
      prev.push(item);
    } else {
      clusters.push([item]);
    }
  }

  const found = [];
  for (const cluster of clusters) {
    const joined = cluster.map(c => c.ch).join('');
    let i = 0;
    while (i < cluster.length) {
      let matchedName = null;
      let matchedLen = 0;
      for (const name of SORTED_NAMES) {
        if (joined.startsWith(name, i)) {
          matchedName = name;
          matchedLen = name.length;
          break;
        }
      }
      if (!matchedName) {
        for (const len of [4, 3, 2]) {
          if (i + len > cluster.length) continue;
          matchedName = uniqueFuzzyCovenant(joined.slice(i, i + len));
          if (matchedName) {
            matchedLen = len;
            break;
          }
        }
      }
      // 处理中间漏掉 1 个字的情况，如“谢 格”（x 跨度约 3 个字）或“叙 古”
      if (!matchedName && i === 0 && cluster.length === 2) {
        const span = cluster[1].right - cluster[0].left;
        const h = Math.max(10, cluster[0].bottom - cluster[0].top);
        if (span >= h * 2.4 && span <= h * 4.2) {
          const gapped = COVENANT_NAMES.filter(n => n.length === 3 && n[0] === cluster[0].ch && n[2] === cluster[1].ch);
          if (gapped.length === 1) {
            matchedName = gapped[0];
            matchedLen = 2;
          }
        }
      }
      if (matchedName) {
        const slice = cluster.slice(i, i + matchedLen);
        found.push({
          name: matchedName,
          box: {
            left: Math.min(...slice.map(c => c.left)),
            top: Math.min(...slice.map(c => c.top)),
            right: Math.max(...slice.map(c => c.right)),
            bottom: Math.max(...slice.map(c => c.bottom)),
          },
        });
        i += matchedLen;
      } else {
        const c = cluster[i];
        if (cluster.length === 1 && UNIQUE_SINGLE_CHAR_MAP[c.ch]) {
          const [name, charIdx, totalChars] = UNIQUE_SINGLE_CHAR_MAP[c.ch];
          const cw = Math.max(6, c.right - c.left);
          const left = c.left - charIdx * cw;
          found.push({ name, singleChar: true, box: { left, right: left + totalChars * cw, top: c.top, bottom: c.bottom } });
        }
        i += 1;
      }
    }
  }
  return found;
}

function probeBottomSixSubBadges(bgra, width, height, subHits, missingSub, coreLeftCx) {
  if (!bgra || !Array.isArray(subHits) || !Array.isArray(missingSub) || missingSub.length !== 6 || subHits.length < 6) {
    return {};
  }
  let minTop = Infinity;
  for (const b of subHits) {
    if (b.top < minTop) minTop = b.top;
  }
  const row1 = subHits
    .filter(b => Math.abs(b.top - minTop) <= Math.max(12, b.th * 1.4))
    .sort((a, b) => a.cx - b.cx);
  if (row1.length < 6) return {};

  let sumTh = 0;
  let sumTop = 0;
  for (const b of row1) {
    sumTh += b.th;
    sumTop += b.top;
  }
  const avgTh = sumTh / row1.length;
  const row1Top = sumTop / row1.length;
  if (avgTh < 6) return {};

  const gaps = [];
  let minGap = Infinity;
  for (let i = 0; i + 1 < row1.length; i++) {
    const g = row1[i + 1].cx - row1[i].cx;
    if (g >= avgTh * 3.0 && g <= avgTh * 10.5) {
      gaps.push(g);
      if (g < minGap) minGap = g;
    }
  }
  if (!gaps.length) return {};

  let gapSum = 0;
  let gapCnt = 0;
  for (const g of gaps) {
    if (g <= minGap * 1.45) {
      gapSum += g;
      gapCnt++;
    }
  }
  if (!gapCnt) return {};
  const dx = gapSum / gapCnt;
  if (dx < avgTh * 3.0 || dx > width * 0.25) return {};

  const firstCx = row1[0].cx;
  const lastCx = row1[row1.length - 1].cx;
  const spanCols = Math.round((lastCx - firstCx) / dx);
  let baseX0 = firstCx;
  if (row1.length < 10 && spanCols < 9 && Number.isFinite(coreLeftCx)) {
    const shiftCols = Math.round((firstCx - coreLeftCx) / dx);
    if (shiftCols >= 0 && shiftCols <= 4) {
      baseX0 = firstCx - shiftCols * dx;
    }
  }
  let x0Sum = 0;
  let x0Cnt = 0;
  for (const b of row1) {
    const col = Math.round((b.cx - baseX0) / dx);
    if (col >= 0 && col <= 9) {
      x0Sum += b.cx - col * dx;
      x0Cnt++;
    }
  }
  const x0 = x0Cnt > 0 ? x0Sum / x0Cnt : baseX0;

  const py1 = row1Top + avgTh * 6.8;
  const py2 = row1Top + avgTh * 6.1;
  const py3 = row1Top + avgTh * 7.35;
  const r1 = avgTh * 1.95;
  const r2 = avgTh * 1.65;
  let unified = 0;
  for (let k = 0; k < 6; k++) {
    const px = x0 + dx * k;
    let s = classifyCircleBgra(bgra, width, height, px, py1, r1);
    if (s === 0) s = classifyCircleBgra(bgra, width, height, px, py2, r2);
    if (s === 0) s = classifyCircleBgra(bgra, width, height, px, py3, r2);
    if (s === 0) return {};
    if (unified === 0) unified = s;
    else if (s !== unified) return {};
  }
  const out = {};
  for (const name of missingSub) {
    out[name] = unified;
  }
  return out;
}

function inferMissingGridCovenants(bgra, width, height, coreHits, subHits, missingCore, missingSub) {
  const inferred = {};
  const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
  const byX = (a, b) => a.cx - b.cx;
  const coreRow = [...coreHits].sort(byX);
  const coreAvgTh = coreRow.length ? mean(coreRow.map(hit => hit.th)) : 0;
  const isSplitCoreLayout = coreRow.length >= 2
    && (Math.max(...coreRow.map(hit => hit.top)) - Math.min(...coreRow.map(hit => hit.top))) >= coreAvgTh * 1.8;
  const inferCore = !isSplitCoreLayout
    && missingCore.length >= 1
    && missingCore.length <= 3
    && coreHits.length >= 7
    && coreHits.length + missingCore.length === 10;
  const inferSub = missingSub.length >= 1 && missingSub.length <= 6 && subHits.length >= 10;
  if (!inferCore && !inferSub) return inferred;

  const minSubTop = subHits.length ? Math.min(...subHits.map(hit => hit.top)) : Infinity;
  const inFirstSubRow = hit => Math.abs(hit.top - minSubTop) <= Math.max(12, hit.th * 1.4);
  const subRow0 = subHits.filter(inFirstSubRow).sort(byX);
  const subRow1 = subHits.filter(hit => !inFirstSubRow(hit)).sort(byX);
  const usableCoreRow = isSplitCoreLayout ? [] : coreRow;
  const anchors = [...usableCoreRow, ...subRow0, ...subRow1];
  const subOnlyValid = usableCoreRow.length === 0
    && subRow0.length >= 8
    && (subRow0.length + subRow1.length) >= 13;
  if (anchors.length < 10 || (usableCoreRow.length === 0 && !subOnlyValid)) return inferred;
  const avgTh = mean(anchors.map(hit => hit.th));
  const subRow1SingleRow = subRow1.length >= 2
    && (Math.max(...subRow1.map(hit => hit.top)) - Math.min(...subRow1.map(hit => hit.top))) <= Math.max(12, avgTh * 1.4);
  const gapRows = [
    usableCoreRow,
    subRow0,
    ...(subRow1SingleRow ? [subRow1] : []),
  ].filter(row => row.length);
  const allRows = [usableCoreRow, subRow0, subRow1].filter(row => row.length);
  if (!gapRows.length || !allRows.length) return inferred;
  const gaps = [];
  for (const row of gapRows) {
    for (let i = 1; i < row.length; i++) {
      const gap = row[i].cx - row[i - 1].cx;
      if (gap >= avgTh * 3.0 && gap <= avgTh * 10.5) gaps.push(gap);
    }
  }
  if (!gaps.length) return inferred;
  const minGap = Math.min(...gaps);
  const dx = mean(gaps.filter(gap => gap <= minGap * 1.45));
  if (dx < avgTh * 3.0 || dx > width * 0.25) return inferred;
  const span = row => row[row.length - 1].cx - row[0].cx;
  const widest = allRows.reduce((best, row) => span(row) > span(best) ? row : best);
  const minLeft = Math.min(...allRows.map(row => row[0].cx));
  const baseX0 = widest[0].cx - Math.round((widest[0].cx - minLeft) / dx) * dx;
  const origins = [];
  for (const hit of anchors) {
    const col = Math.round((hit.cx - baseX0) / dx);
    if (col >= 0 && col <= 9) origins.push(hit.cx - col * dx);
  }
  if (!origins.length) return inferred;
  const x0 = mean(origins);

  function occupiedColumns(row, count) {
    const occupied = new Set();
    for (const hit of row) {
      const col = Math.round((hit.cx - x0) / dx);
      if (col < 0 || col >= count || occupied.has(col) || Math.abs(hit.cx - (x0 + col * dx)) > dx * 0.38) return null;
      occupied.add(col);
    }
    return occupied;
  }

  function sampleAboveText(px, top, th) {
    for (const ratio of BADGE_OFFSET_RATIOS) {
      for (const radius of [1.65 * th, 1.9 * th]) {
        const state = classifyCircleBgra(bgra, width, height, px, top - ratio * th, radius);
        if (state !== 0) return state;
      }
    }
    return 0;
  }

  if (inferCore) {
    const occupied = occupiedColumns(coreRow, 10);
    if (occupied) {
      const emptyCoreCols = [];
      for (let col = 0; col < 10; col++) {
        if (!occupied.has(col)) emptyCoreCols.push(col);
      }
      if (emptyCoreCols.length === missingCore.length) {
        const coreTop = mean(coreRow.map(hit => hit.top));
        const coreTh = mean(coreRow.map(hit => hit.th));
        const sampledCoreStates = [];
        for (const col of emptyCoreCols) {
          const state = sampleAboveText(x0 + col * dx, coreTop, coreTh);
          if (!state) {
            sampledCoreStates.length = 0;
            break;
          }
          sampledCoreStates.push(state);
        }
        if (
          sampledCoreStates.length === missingCore.length
          && sampledCoreStates.every(state => state === sampledCoreStates[0])
        ) {
          for (const name of missingCore) inferred[name] = sampledCoreStates[0];
        }
      }
    }
  }

  if (!inferSub) return inferred;
  const occupied0 = occupiedColumns(subRow0, 10);
  const occupied1 = occupiedColumns(subRow1, 6);
  if (!occupied0 || !occupied1) return inferred;
  const subTh = mean(subHits.map(hit => hit.th));
  const subRow0Top = mean(subRow0.map(hit => hit.top));
  const subRow1Top = subRow1.length ? mean(subRow1.map(hit => hit.top)) : subRow0Top + 6.8 * subTh;
  const emptySlots = [];
  for (let c = 0; c < 10; c++) if (!occupied0.has(c)) emptySlots.push([0, c]);
  for (let c = 0; c < 6; c++) if (!occupied1.has(c)) emptySlots.push([1, c]);
  if (emptySlots.length !== missingSub.length) return inferred;

  const sampledStates = [];
  for (const [row, col] of emptySlots) {
    const px = x0 + col * dx;
    let state;
    if (row === 0 || subRow1.length) {
      state = sampleAboveText(px, row === 0 ? subRow0Top : subRow1Top, subTh);
    } else {
      // 整排文字缺失时，按已有六圆章探测的中心与半径取样。
      state = classifyCircleBgra(bgra, width, height, px, subRow1Top, 1.95 * subTh)
        || classifyCircleBgra(bgra, width, height, px, subRow0Top + 6.1 * subTh, 1.65 * subTh)
        || classifyCircleBgra(bgra, width, height, px, subRow0Top + 7.35 * subTh, 1.65 * subTh);
    }
    if (!state) return inferred;
    sampledStates.push(state);
  }
  if (sampledStates.every(state => state === sampledStates[0])) {
    for (const name of missingSub) inferred[name] = sampledStates[0];
  }
  return inferred;
}

function evaluateOcrLines(lines, bgra, width, height, options = {}) {
  const { allowPartialQuickComplete = true } = options;
  const states = new Map();
  const gridStates = new Map();
  const flatText = (lines || []).map(words => (words || []).map(w => w.t).join('')).join(' ');
  const compactText = flatText.replace(/\s+/g, '');
  const isQuickMode = /极速模拟/.test(compactText);
  const isSoloGroupChoice = /请选择一组|未被选择的盟约/.test(compactText);
  const isSoloMode = !isQuickMode && (/单人模拟|规程等级/.test(compactText) || isSoloGroupChoice);
  const headerConfirmed = /确认.?局信息|核心盟约|附加盟约|极速模拟|单人模拟|规程等级|激活的盟约/.test(compactText) || isSoloGroupChoice;

  const gridHits = new Map();
  const confirmedNames = new Set();
  const candidates = (lines || []).flatMap(extractCovenantBoxesFromLine);
  candidates.sort((a, b) => Number(Boolean(a.singleChar)) - Number(Boolean(b.singleChar)));
  for (const { name, box, singleChar } of candidates) {
    const inGrid = box.top >= height * 0.18 && box.right <= width * 0.80;
    if (singleChar && (!inGrid || confirmedNames.has(name))) continue;
    const state = classifyBadgeBgra(bgra, width, height, box);
    if (state === 0) continue;
    if (!singleChar) confirmedNames.add(name);
    if (!states.has(name)) states.set(name, new Set());
    states.get(name).add(state);
    if (box.top >= height * 0.20) {
      if (!gridStates.has(name)) gridStates.set(name, new Set());
      gridStates.get(name).add(state);
    }
    if (inGrid && !gridHits.has(name)) {
      gridHits.set(name, { name, cx: (box.left + box.right) / 2, top: box.top, th: box.bottom - box.top });
    }
  }

  for (const [name, gridState] of gridStates) {
    if (gridState.size === 1) states.set(name, gridState);
  }

  let cleanSet = new Set(COVENANT_NAMES.filter(name => states.get(name)?.size === 1));
  if (!isQuickMode) {
    let hits = [...gridHits.values()].filter(hit => cleanSet.has(hit.name));
    let coreHits = hits.filter(hit => CORE_SET.has(hit.name));
    let missingCore = CORE_COVENANTS.filter(name => !cleanSet.has(name));
    if ((isSoloMode || isSoloGroupChoice) && missingCore.length === 1 && coreHits.length === 9) {
      const avgCoreTh = coreHits.reduce((sum, hit) => sum + hit.th, 0) / coreHits.length;
      const minCoreTop = Math.min(...coreHits.map(hit => hit.top));
      const maxCoreTop = Math.max(...coreHits.map(hit => hit.top));
      if (isSoloGroupChoice || (maxCoreTop - minCoreTop >= avgCoreTh * 1.8)) {
        let activeCore = 0;
        let bannedCore = 0;
        for (const hit of coreHits) {
          if (states.get(hit.name)?.has(-1)) bannedCore++;
          else activeCore++;
        }
        if (activeCore === 5 && bannedCore === 4) {
          states.set(missingCore[0], new Set([-1]));
        } else if (activeCore === 4 && bannedCore === 5) {
          states.set(missingCore[0], new Set([1]));
        }
        if (states.get(missingCore[0])?.size === 1) {
          cleanSet = new Set(COVENANT_NAMES.filter(name => states.get(name)?.size === 1));
          hits = [...gridHits.values()].filter(hit => cleanSet.has(hit.name));
          coreHits = hits.filter(hit => CORE_SET.has(hit.name));
          missingCore = CORE_COVENANTS.filter(name => !cleanSet.has(name));
        }
      }
    }
    const missingSub = SUB_COVENANTS.filter(name => !cleanSet.has(name));
    const inferred = inferMissingGridCovenants(bgra, width, height,
      coreHits, hits.filter(hit => SUB_SET.has(hit.name)), missingCore, missingSub);
    for (const [name, inferredState] of Object.entries(inferred)) {
      states.set(name, new Set([inferredState]));
    }
  }

  let seenCovenants = COVENANT_NAMES.filter(name => states.get(name)?.size === 1);
  const seenCoreCount = CORE_COVENANTS.filter(name => seenCovenants.includes(name)).length;
  const seenSubCount = SUB_COVENANTS.filter(name => seenCovenants.includes(name)).length;
  const quickAutoComplete = isQuickMode && (
    seenCovenants.length === 18
    || (allowPartialQuickComplete && seenCovenants.length >= 16 && seenCovenants.length <= 18)
    || (seenCoreCount >= 8 && seenSubCount >= 10 && seenCovenants.length >= 18)
  );
  if (quickAutoComplete) {
    for (const name of COVENANT_NAMES) {
      if (states.get(name)?.size !== 1) {
        states.set(name, new Set([-1]));
      }
    }
    seenCovenants = [...COVENANT_NAMES];
  }

  const bannedCovenants = seenCovenants.filter(name => states.get(name).has(-1));
  const missingCovenants = COVENANT_NAMES.filter(name => !seenCovenants.includes(name));
  const stateByName = {};
  for (const name of seenCovenants) {
    stateByName[name] = states.get(name).has(-1) ? -1 : 1;
  }

  return {
    headerConfirmed,
    isQuickMode,
    isSoloMode,
    isSoloGroupChoice,
    seenCovenants,
    bannedCovenants,
    missingCovenants,
    complete: seenCovenants.length === COVENANT_NAMES.length,
    stateByName,
  };
}

function mergeCovenantScanResult(accumulatedStates, nextResult, { forceReset = false } = {}) {
  const nextEntries = Object.entries(nextResult?.stateByName || {});
  if (forceReset) {
    accumulatedStates.clear();
  }
  let conflicts = 0;
  let added = 0;
  for (const [name, val] of nextEntries) {
    const prev = accumulatedStates.get(name);
    if (prev === undefined) added++;
    else if (prev !== val) conflicts++;
  }
  if (!forceReset && accumulatedStates.size > 0 && (conflicts >= 2 || (nextResult?.complete && conflicts >= 1))) {
    accumulatedStates.clear();
    conflicts = 0;
    added = nextEntries.length;
  }
  for (const [name, val] of nextEntries) {
    accumulatedStates.set(name, val);
  }
  const seenCovenants = COVENANT_NAMES.filter(name => accumulatedStates.has(name));
  const bannedCovenants = seenCovenants.filter(name => accumulatedStates.get(name) === -1);
  const missingCovenants = COVENANT_NAMES.filter(name => !accumulatedStates.has(name));
  const coreCount = CORE_COVENANTS.filter(name => accumulatedStates.has(name)).length;
  return {
    headerConfirmed: Boolean(nextResult?.headerConfirmed),
    isQuickMode: Boolean(nextResult?.isQuickMode),
    isSoloMode: Boolean(nextResult?.isSoloMode),
    seenCovenants,
    bannedCovenants,
    missingCovenants,
    complete: seenCovenants.length === COVENANT_NAMES.length,
    coreCount,
    added,
    conflicts,
  };
}

function createWinRtOcrRunner(options = {}) {
  const spawnFn = options.spawnFn || spawn;
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 20_000;
  let child;
  let activeJob = null;
  const queue = [];
  const encoded = Buffer.from(PS_WINRT_OCR_SCRIPT, 'utf16le').toString('base64');
  const scriptDir = options.scriptDir || path.join(os.tmpdir(), 'prts-ocr');
  const scriptPath = path.join(scriptDir, 'winrt-ocr-v2.ps1');
  let useScriptFile = true;
  try {
    fs.mkdirSync(scriptDir, { recursive: true });
    fs.writeFileSync(scriptPath, `\uFEFF${PS_WINRT_OCR_SCRIPT}`, 'utf8');
  } catch { useScriptFile = false; }

  function stop(error = new Error('OCR 进程已停止')) {
    const prev = child;
    child = undefined;
    try { prev?.kill(); } catch { /* ignore */ }
    const toReject = [];
    if (activeJob) {
      toReject.push(activeJob);
      activeJob = null;
    }
    while (queue.length > 0) {
      toReject.push(queue.shift());
    }
    for (const job of toReject) {
      clearTimeout(job.timer);
      job.reject(error);
    }
  }

  function failWarmup() {
    const job = activeJob;
    const previous = child;
    activeJob = null;
    child = undefined;
    clearTimeout(job.timer);
    try { previous?.kill(); } catch {}
    job.resolve({ ready: false });
    pumpQueue();
  }

  function pumpQueue() {
    if (activeJob || queue.length === 0) return;
    let proc;
    try {
      proc = ensure();
    } catch (err) {
      const failed = queue.shift();
      failed?.reject(err instanceof Error ? err : new Error(String(err)));
      pumpQueue();
      return;
    }
    const job = queue.shift();
    activeJob = job;
    job.timer = setTimeout(() => {
      if (activeJob !== job) return;
      if (job.warmup) return failWarmup();
      activeJob = null;
      job.reject(new Error('本机 OCR 识别超时，请重试。'));
      stop();
    }, timeoutMs);
    try {
      if (job.warmup) {
        proc.stdin.write(JSON.stringify({ id: job.id, warmup: true }) + '\n');
      } else {
        const payload = (Buffer.isBuffer(job.pngBuffer) ? job.pngBuffer : Buffer.from(job.pngBuffer)).toString('base64');
        proc.stdin.write(JSON.stringify({ id: job.id, image: payload }) + '\n');
      }
    } catch (err) {
      if (activeJob === job) {
        if (job.warmup) return failWarmup();
        activeJob = null;
        clearTimeout(job.timer);
        job.reject(err instanceof Error ? err : new Error(String(err)));
        stop();
      }
    }
  }

  function ensure() {
    if (child) return child;
    const powershellPath = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const executable = fs.existsSync(powershellPath) ? powershellPath : 'powershell.exe';
    const args = useScriptFile
      ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath]
      : ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded];
    const proc = spawnFn(executable, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    child = proc;
    let buf = '';
    let lastStderr = '';
    proc.stdout.setEncoding('utf8');
    const onExit = () => {
      if (child !== proc) return;
      if (activeJob?.warmup) return failWarmup();
      const detail = lastStderr.toString('utf8').replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
      stop(new Error(detail ? `OCR 进程已停止（${detail}）` : 'OCR 进程已停止'));
    };
    proc.on('error', onExit);
    proc.on('close', onExit);
    proc.stdin.on('error', onExit);
    if (proc.stderr) {
      proc.stderr.setEncoding?.('utf8');
      proc.stderr.on('data', chunk => { lastStderr = Buffer.concat([Buffer.from(lastStderr), Buffer.from(chunk)]).subarray(-2048); });
    }
    proc.stdout.on('data', chunk => {
      if (child !== proc) return;
      buf += chunk;
      if (buf.length > MAX_STDOUT) return activeJob?.warmup ? failWarmup() : stop();
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (!activeJob || msg.id !== activeJob.id) continue;
        if (activeJob.warmup && (msg.error || msg.ready === false)) return failWarmup();
        const job = activeJob;
        activeJob = null;
        clearTimeout(job.timer);
        if (msg.error) job.reject(new Error(msg.error));
        else job.resolve(msg);
        pumpQueue();
      }
    });
    return proc;
  }

  function recognizePng(pngBuffer) {
    if (!Buffer.isBuffer(pngBuffer) && !(pngBuffer instanceof Uint8Array)) {
      return Promise.reject(new Error('无效的 OCR 图像缓冲区'));
    }
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      queue.push({ id, pngBuffer, resolve, reject, timer: null });
      pumpQueue();
    });
  }

  function warmup() {
    if (child || activeJob || queue.length > 0) return Promise.resolve({ ready: true });
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      queue.push({ id, warmup: true, resolve, reject, timer: null });
      pumpQueue();
    });
  }

  return { recognizePng, warmup, stop };
}

const NON_GAME_WINDOW_RE = /(?:Google\s*Chrome|Microsoft\s*Edge|Mozilla\s*Firefox|\b(?:Brave|Opera|Vivaldi|Safari|Discord|Slack|Telegram|WeChat|QQ)\b|浏览器|Visual\s*Studio\s*Code|PRTS\s*Stronghold|卫戍战报仪|Stronghold\s*Telemetry|微缩遥测条|记事本|Notepad|文件资源管理器|微信|钉钉|飞书)/i;
const EMULATOR_HOST_RE = /(?:MuMu|雷电|LDPlayer|NemuPlayer)/i;

function isNonGameHostWindow(text) {
  if (NON_GAME_WINDOW_RE.test(text)) return true;
  if (/(?:哔哩哔哩|bilibili)/i.test(text) && !EMULATOR_HOST_RE.test(text)) return true;
  return false;
}

function isArknightsWindowName(name) {
  const text = String(name || '').trim();
  if (!text || isNonGameHostWindow(text)) return false;
  return text === '明日方舟'
    || /^Arknights\b/i.test(text)
    || /(?:明日方舟|Arknights).*(?:MuMu|雷电|LDPlayer)|(?:MuMu|雷电|LDPlayer).*(?:明日方舟|Arknights)/i.test(text);
}

function isMumuEmulatorWindowName(name) {
  const text = String(name || '').trim();
  if (!text || NON_GAME_WINDOW_RE.test(text)) return false;
  if (/(?:多开器|游戏中心|应用中心|模拟器中心|Multi[-\s]?Instance|App\s*Center)/i.test(text)) {
    return false;
  }
  return /(?:MuMu安卓设备|MuMu\s*Android|MuMu模拟器|MuMu\s*Player|NemuPlayer)/i.test(text);
}

function isLdplayerEmulatorWindowName(name) {
  const text = String(name || '').trim();
  if (!text || NON_GAME_WINDOW_RE.test(text)) return false;
  if (/(?:多开器|游戏中心|应用中心|模拟器中心|雷电圈|Multi[-\s]?Instance|App\s*Center|LDMultiPlayer|LDStore)/i.test(text)) {
    return false;
  }
  return /(?:雷电模拟器|LDPlayer)/i.test(text);
}

function normalizeExcludedHandles(excludedHandles) {
  const excluded = new Set();
  if (!excludedHandles) return excluded;
  const items = typeof excludedHandles === 'string'
    ? [excludedHandles]
    : (excludedHandles instanceof Set || Array.isArray(excludedHandles) ? excludedHandles : []);
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const handle = trimmed.startsWith('window:') ? trimmed.split(':')[1] : trimmed;
    if (handle) excluded.add(handle);
  }
  return excluded;
}

function listGameCaptureWindows(windows, excludedHandles) {
  const excluded = normalizeExcludedHandles(excludedHandles);
  const external = (Array.isArray(windows) ? windows : []).filter(s => {
    if (!s) return false;
    if (s.id?.startsWith('window:')) {
      const handle = s.id.split(':')[1];
      if (handle && excluded.has(handle)) return false;
    }
    return true;
  });
  const arknights = [];
  const mumu = [];
  const ldplayer = [];
  for (const s of external) {
    if (isArknightsWindowName(s.name)) arknights.push(s);
    else if (isMumuEmulatorWindowName(s.name)) mumu.push(s);
    else if (isLdplayerEmulatorWindowName(s.name)) ldplayer.push(s);
  }
  return [...arknights, ...mumu, ...ldplayer];
}

function pickGameCaptureWindow(windows, ownHandle) {
  return listGameCaptureWindows(windows, ownHandle)[0] || null;
}

function encodeImageForOcr(nativeImg) {
  if (typeof nativeImg?.toJPEG === 'function') {
    const jpg = nativeImg.toJPEG(92);
    if (jpg && jpg.length > 0) return jpg;
  }
  return nativeImg.toPNG();
}

function formatIncompleteOcrMessage(merged) {
  if (merged.isSoloMode && merged.coreCount >= 8 && merged.seenCovenants.length <= 14) {
    return `已自动识别核心盟约 ${merged.seenCovenants.length}/26（受限 ${merged.bannedCovenants.length} 项），请向下滚动游戏列表自动补齐剩余附加盟约。`;
  }
  const missingPreview = merged.missingCovenants.slice(0, 6).join('、') + (merged.missingCovenants.length > 6 ? '…' : '');
  const count = `已识别 ${merged.seenCovenants.length}/26（受限 ${merged.bannedCovenants.length} 项`;
  if (merged.isSoloMode && merged.missingCovenants.length >= 4) {
    return `${count}），请向下滚动查看其余附加盟约后再次扫描（待补：${missingPreview}）。`;
  }
  return `${count}；未看清：${missingPreview}，请确认画面无遮挡后点按重扫或手动核对）。`;
}

function installCovenantOcr({
  mainWindow,
  ipcMain,
  desktopCapturer,
  clipboard,
  globalShortcut,
  ocrRunner,
  setHudTemporarilyHidden,
  setGameOverlayTemporarilyHidden,
  setMainWindowTemporarilyHidden,
  isSingleDisplay,
  getExcludedWindowHandles,
  getExcludedDisplayIds,
  captureSettleMs = 80,
  windowCaptureRetryMs = captureSettleMs > 0 ? 40 : 0,
  autoPollMs = AUTO_POLL_MS,
  fastRetryMs = autoPollMs <= 5000 ? Math.min(350, Math.max(120, Math.floor(autoPollMs * 0.4))) : 0,
  missCooldownMs = 2800,
  warmupMs = ocrRunner ? 0 : 1500,
}) {
  const runner = ocrRunner || createWinRtOcrRunner();
  let disposed = false;
  let manualBusy = false;
  let pollPromise = null;
  let manualRequestSeq = 0;
  let autoPublishSeq = 0;
  let autoPollEnabled = true;
  const lastAutoFingerprintBySource = new Map();
  const missStateBySource = new Map();
  const sourceMissCooldownUntil = new Map();
  let autoIncompleteCount = 0;
  let lastIncompleteFingerprint = '';
  let lastAutoAppliedSignature = '';
  let nonGateStreak = 0;
  let rearmedAfterLeave = false;
  const accumulatedStates = new Map();
  let pollTimer;
  let warmupTimer;
  let fastRetryTimer = null;

  const sameMissCooldownMs = fastRetryMs > 0
    ? Math.floor(fastRetryMs * 0.5)
    : Math.min(1000, Math.floor(autoPollMs * 0.5));

  function clearSourceFingerprints() {
    lastAutoFingerprintBySource.clear();
    missStateBySource.clear();
    sourceMissCooldownUntil.clear();
  }

  function collectExcludedDisplayIds() {
    const ids = new Set();
    if (typeof getExcludedDisplayIds !== 'function') return ids;
    try {
      const raw = getExcludedDisplayIds();
      const items = raw instanceof Set || Array.isArray(raw) ? raw : [];
      for (const item of items) {
        if (item === null || item === undefined) continue;
        const text = String(item).trim();
        if (text) ids.add(text);
      }
    } catch {
      // ignore display id lookup errors
    }
    return ids;
  }

  function isSourceFingerprintSuppressed(sourceKey, fingerprint, isFastRetry) {
    if (lastAutoFingerprintBySource.get(sourceKey) === fingerprint) return true;
    if (!isFastRetry) {
      const miss = missStateBySource.get(sourceKey);
      if (miss && miss.fingerprint === fingerprint && miss.lastAt > 0 && Date.now() - miss.lastAt < sameMissCooldownMs) {
        return true;
      }
    }
    return false;
  }

  function clearFastRetry() {
    if (fastRetryTimer) {
      clearTimeout(fastRetryTimer);
      fastRetryTimer = null;
    }
  }

  function scheduleFastRetry() {
    if (disposed || !autoPollEnabled || manualBusy || !(fastRetryMs > 0)) return;
    clearFastRetry();
    fastRetryTimer = setTimeout(() => {
      fastRetryTimer = null;
      if (!disposed && autoPollEnabled && !manualBusy) {
        void pollOnce(true);
      }
    }, fastRetryMs);
    fastRetryTimer.unref?.();
  }

  let state = {
    id: '',
    status: 'idle',
    source: 'none',
    message: '',
    progress: 0,
    stageLabel: '',
    complete: false,
    bannedCovenants: [],
    seenCovenants: [],
    missingCovenants: [],
    shortcutAvailable: false,
  };

  function publish(patch) {
    state = { ...state, ...patch };
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send('covenant-ocr-state', state);
    return state;
  }

  async function withOverlaysHidden(hideMainWindow, action) {
    let hidHud = false;
    let hidGameOverlay = false;
    let hidMain = false;
    try {
      if (typeof setHudTemporarilyHidden === 'function') {
        hidHud = Boolean(await setHudTemporarilyHidden(true));
      }
      if (typeof setGameOverlayTemporarilyHidden === 'function') {
        hidGameOverlay = Boolean(await setGameOverlayTemporarilyHidden(true));
      }
      if (hideMainWindow && typeof setMainWindowTemporarilyHidden === 'function') {
        hidMain = Boolean(await setMainWindowTemporarilyHidden(true));
      }
      if ((hidHud || hidGameOverlay || hidMain) && captureSettleMs > 0) {
        await new Promise(resolve => setTimeout(resolve, captureSettleMs));
      }
      return await action();
    } finally {
      if (hidMain && typeof setMainWindowTemporarilyHidden === 'function') {
        try {
          await setMainWindowTemporarilyHidden(false);
        } catch {
          // ignore mainWindow restore errors
        }
      }
      if (hidGameOverlay && typeof setGameOverlayTemporarilyHidden === 'function') {
        try {
          await setGameOverlayTemporarilyHidden(false);
        } catch {
          // ignore game overlay restore errors
        }
      }
      if (hidHud && typeof setHudTemporarilyHidden === 'function') {
        try {
          await setHudTemporarilyHidden(false);
        } catch {
          // ignore HUD restore errors
        }
      }
    }
  }

  function collectExcludedHandles() {
    const handles = new Set();
    try {
      const ownMediaId = typeof mainWindow?.getMediaSourceId === 'function' ? mainWindow.getMediaSourceId() : '';
      const ownHandle = typeof ownMediaId === 'string' ? ownMediaId.split(':')[1] : '';
      if (ownHandle) handles.add(ownHandle);
    } catch {
      // ignore destroyed window errors
    }
    if (typeof getExcludedWindowHandles === 'function') {
      try {
        for (const handle of normalizeExcludedHandles(getExcludedWindowHandles())) {
          handles.add(handle);
        }
      } catch {
        // ignore external handle lookup errors
      }
    }
    return handles;
  }

  function selectValidGameWindow(windows, excludedHandles) {
    const candidates = listGameCaptureWindows(windows, excludedHandles);
    if (!candidates.length) return { matchedCount: 0, picked: null };
    const valid = [];
    for (const win of candidates) {
      if (!win?.thumbnail || win.thumbnail.isEmpty()) continue;
      const size = win.thumbnail.getSize?.();
      if (!size || size.width <= 0 || size.height <= 0) continue;
      const bgra = typeof win.thumbnail.toBitmap === 'function' ? win.thumbnail.toBitmap() : null;
      if (bgra && isBlankOrBlackBgra(bgra, size.width, size.height)) continue;
      valid.push({ win, bgra, size });
    }
    if (!valid.length) return { matchedCount: candidates.length, picked: null };
    let picked = valid[0];
    if (valid.length > 1) {
      picked = valid.find(item => item.bgra && looksLikeCovenantScreen(item.bgra, item.size.width, item.size.height).match) || valid[0];
    }
    return {
      matchedCount: candidates.length,
      picked: {
        image: picked.win.thumbnail,
        label: picked.win.name,
        isWindow: true,
        sourceKey: picked.win.id || picked.win.name || 'window',
      },
    };
  }

  async function capturePrimaryScreen(thumbnailSize = { width: 1920, height: 1080 }) {
    const screens = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize,
    });
    const candidates = [];
    for (const s of screens) {
      if (!s?.thumbnail || s.thumbnail.isEmpty()) continue;
      const size = s.thumbnail.getSize?.();
      if (!size || size.width <= 0 || size.height <= 0) continue;
      const bgra = typeof s.thumbnail.toBitmap === 'function' ? s.thumbnail.toBitmap() : null;
      if (bgra && isBlankOrBlackBgra(bgra, size.width, size.height)) continue;
      candidates.push({ source: s, bgra, size });
    }
    let selected = candidates[0];
    if (candidates.length > 1) {
      selected = candidates.find(item => item.bgra && looksLikeCovenantScreen(item.bgra, item.size.width, item.size.height).match) || selected;
    }
    if (!selected) return null;
    const displayId = selected.source.display_id !== undefined && selected.source.display_id !== null
      ? String(selected.source.display_id).trim()
      : '';
    return {
      image: selected.source.thumbnail,
      label: '当前屏幕',
      isWindow: false,
      sourceKey: selected.source.id || (displayId ? `display:${displayId}` : 'screen:primary'),
    };
  }

  async function captureGameOrScreen(allowScreenFallback, thumbnailSize = { width: 1920, height: 1080 }) {
    const excludedHandles = collectExcludedHandles();
    const windows = await desktopCapturer.getSources({
      types: ['window'],
      thumbnailSize,
    });
    let attempt = selectValidGameWindow(windows, excludedHandles);
    if (attempt.picked) return attempt.picked;
    if (attempt.matchedCount > 0 && windowCaptureRetryMs > 0) {
      await new Promise(resolve => setTimeout(resolve, windowCaptureRetryMs));
      if (disposed) return null;
      const retryWindows = await desktopCapturer.getSources({
        types: ['window'],
        thumbnailSize,
      });
      attempt = selectValidGameWindow(retryWindows, excludedHandles);
      if (attempt.picked) return attempt.picked;
    }
    if (!allowScreenFallback) return null;
    return capturePrimaryScreen(thumbnailSize);
  }

  async function captureForAutoPoll(
    thumbnailSize = { width: 1920, height: 1080 },
    { preferredSourceKey = '', isFastRetry = false, isAutoSupplement = false } = {},
  ) {
    const excludedDisplayIds = collectExcludedDisplayIds();
    if (typeof isSingleDisplay !== 'function' || Boolean(isSingleDisplay())) {
      // 单屏或未提供多屏探针：直接抓取游戏窗口，仅在无游戏窗口且无 PRTS 可见屏幕时才回退抓屏，彻底避免自识别污染
      return captureGameOrScreen(excludedDisplayIds.size === 0, thumbnailSize);
    }
    // 多屏快路径：Win11 下遍历 30+ 窗口需 1.5~3.5s，而抓屏仅 ~40ms；排除 PRTS 所在屏并逐屏扫描避免前屏遮蔽后屏
    const screens = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize,
    });
    const candidates = [];
    for (let i = 0; i < screens.length; i++) {
      const s = screens[i];
      if (!s) continue;
      const displayId = s.display_id !== undefined && s.display_id !== null ? String(s.display_id).trim() : '';
      if (displayId && excludedDisplayIds.has(displayId)) continue;
      const sourceKey = s.id || (displayId ? `display:${displayId}` : `screen:${i}`);
      candidates.push({ s, sourceKey });
    }
    if (preferredSourceKey) {
      candidates.sort((a, b) => Number(b.sourceKey === preferredSourceKey) - Number(a.sourceKey === preferredSourceKey));
    }
    let validSuppressed = null;
    for (const { s, sourceKey } of candidates) {
      if (!s?.thumbnail || s.thumbnail.isEmpty()) continue;
      const size = s.thumbnail.getSize?.();
      if (!size || size.width < 240 || size.height < 80) continue;
      const bgra = typeof s.thumbnail.toBitmap === 'function' ? s.thumbnail.toBitmap() : null;
      if (!bgra || isBlankOrBlackBgra(bgra, size.width, size.height)) continue;
      const gate = looksLikeCovenantScreen(bgra, size.width, size.height);
      if (!gate.match) continue;
      if (!preferredSourceKey || sourceKey !== preferredSourceKey) {
        if (!isFastRetry && !isAutoSupplement) {
          const cooldownUntil = sourceMissCooldownUntil.get(sourceKey) || 0;
          if (Date.now() < cooldownUntil) {
            continue;
          }
        }
        if (isSourceFingerprintSuppressed(sourceKey, gate.fingerprint, isFastRetry)) {
          const miss = missStateBySource.get(sourceKey);
          const isKnownMiss = Boolean(
            miss
            && miss.fingerprint === gate.fingerprint
            && (miss.count >= 2 || (!isFastRetry && miss.lastAt > 0 && Date.now() - miss.lastAt < sameMissCooldownMs)),
          );
          if (!isKnownMiss && !validSuppressed) {
            validSuppressed = { image: s.thumbnail, label: '当前屏幕', isWindow: false, sourceKey, bgra, size, gate, suppressed: true };
          }
          continue;
        }
      }
      return { image: s.thumbnail, label: '当前屏幕', isWindow: false, sourceKey, bgra, size, gate };
    }
    if (validSuppressed) return validSuppressed;
    if (disposed) return null;
    // 无屏幕直接命中时回退至游戏窗口抓帧
    return captureGameOrScreen(false, thumbnailSize);
  }

  async function captureForManualWindowScan(thumbnailSize = { width: 1920, height: 1080 }) {
    const singleScreen = typeof isSingleDisplay === 'function' && Boolean(isSingleDisplay());
    if (singleScreen) {
      // 单屏快路径：先短暂隐藏主窗口与悬浮窗，直接抓唯一屏幕（避免遍历全系统 20+ 窗口做 1080p 缩略图，同时防止置顶主窗口遮挡游戏画面）
      const screenShot = await withOverlaysHidden(true, () => capturePrimaryScreen(thumbnailSize));
      if (screenShot) {
        const size = screenShot.image.getSize();
        const bgra = screenShot.image.toBitmap();
        if (looksLikeCovenantScreen(bgra, size.width, size.height).match) {
          return screenShot;
        }
        // 若单屏下游戏窗口被浏览器/QQ 挡住，再精准回退抓取游戏窗口表面
        const winShot = await captureGameOrScreen(false, thumbnailSize);
        return winShot || screenShot;
      }
    }
    return withOverlaysHidden(false, async () => {
      const winShot = await captureGameOrScreen(false, thumbnailSize);
      if (winShot) return winShot;
      // 回退到整屏截屏前，若可隐藏主窗口则先让出画面，避免截到 PRTS 自己
      if (typeof setMainWindowTemporarilyHidden === 'function') {
        let hidMain = false;
        try {
          hidMain = Boolean(await setMainWindowTemporarilyHidden(true));
          if (hidMain && captureSettleMs > 0) {
            await new Promise(resolve => setTimeout(resolve, captureSettleMs));
          }
          return await capturePrimaryScreen(thumbnailSize);
        } finally {
          if (hidMain) {
            try { await setMainWindowTemporarilyHidden(false); } catch { /* ignore */ }
          }
        }
      }
      return capturePrimaryScreen(thumbnailSize);
    });
  }

  async function recognizeNativeImage(nativeImg) {
    const size = nativeImg.getSize();
    if (Math.min(size.width, size.height) < 120) {
      throw new Error('画面尺寸过小，请展开游戏窗口后重试。');
    }
    const bgra = nativeImg.toBitmap();
    const encodedImg = encodeImageForOcr(nativeImg);
    const ocr = await runner.recognizePng(encodedImg);
    return evaluateOcrLines(ocr.lines, bgra, size.width, size.height);
  }

  function handleNonGateTick() {
    nonGateStreak++;
    if (state.complete && nonGateStreak >= 3) {
      rearmedAfterLeave = true;
      clearSourceFingerprints();
      lastAutoAppliedSignature = '';
    } else if (!state.complete && accumulatedStates.size > 0 && nonGateStreak >= 8) {
      clearSourceFingerprints();
      lastAutoAppliedSignature = '';
      autoIncompleteCount = 0;
      lastIncompleteFingerprint = '';
      accumulatedStates.clear();
    }
  }

  async function pollOnce(isFastRetry = false) {
    if (disposed || manualBusy || pollPromise || !autoPollEnabled || mainWindow.isDestroyed()) return;
    const seqAtStart = manualRequestSeq;
    let shouldFastRetry = false;
    let emittedAutoScanning = false;
    let publishedFinal = false;
    let prevStableState = null;
    const run = (async () => {
      try {
        const isAutoSupplement = !rearmedAfterLeave && accumulatedStates.size > 0 && !state.complete;
        // Stage 1：极轻量 320×180 缩略图门控，日常带宽降低 ~97%，未命中时不抓 1080p
        const thumbCaptured = await captureForAutoPoll({ width: 320, height: 180 }, { isFastRetry, isAutoSupplement });
        if (disposed || !autoPollEnabled || mainWindow.isDestroyed() || seqAtStart !== manualRequestSeq) return;
        if (!thumbCaptured) {
          handleNonGateTick();
          return;
        }
        if (thumbCaptured.suppressed) {
          nonGateStreak = 0;
          return;
        }
        const thumbSize = thumbCaptured.size || thumbCaptured.image.getSize();
        if (thumbSize.width < 240 || thumbSize.height < 80) return;
        const thumbBgra = thumbCaptured.bgra || thumbCaptured.image.toBitmap();
        const gate = thumbCaptured.gate || looksLikeCovenantScreen(thumbBgra, thumbSize.width, thumbSize.height);
        if (!gate.match) {
          handleNonGateTick();
          return;
        }
        nonGateStreak = 0;
        const sourceKey = thumbCaptured.sourceKey || (thumbCaptured.isWindow ? 'window' : 'screen');
        if (!isFastRetry && !isAutoSupplement) {
          const cooldownUntil = sourceMissCooldownUntil.get(sourceKey) || 0;
          if (Date.now() < cooldownUntil) {
            return;
          }
        }
        if (isSourceFingerprintSuppressed(sourceKey, gate.fingerprint, isFastRetry)) {
          return;
        }

        // 仅在已确认处于部分「1/3」画面且正在滚动补扫时发送 scanning 进度；
        // 未经 OCR 验证的新局探测保持完全静默，确认 validOpening 后由前端串联四段视觉过渡，杜绝主界面误触发闪烁。
        if (isAutoSupplement) {
          prevStableState = { ...state };
          emittedAutoScanning = true;
          publish({
            status: 'scanning',
            source: 'auto',
            progress: 34,
            stageLabel: `自动补扫中（已录 ${accumulatedStates.size}/26）`,
            message: `检测到画面滚动，正在自动补齐剩余盟约（已录 ${accumulatedStates.size}/26）…`,
          });
        }

        // Stage 2：屏优先快路径抓 1080p（优先锁定 Stage 1 命中的屏幕），未命中时回退游戏窗口，后台轮询始终保持窗口可见。
        const captured = await captureForAutoPoll(
          { width: 1920, height: 1080 },
          { preferredSourceKey: sourceKey, isFastRetry, isAutoSupplement },
        );
        if (!captured || captured.suppressed || disposed || !autoPollEnabled || mainWindow.isDestroyed() || seqAtStart !== manualRequestSeq) return;
        const size = captured.size || captured.image.getSize();
        if (Math.min(size.width, size.height) < 200) return;
        const bgra = captured.bgra || captured.image.toBitmap();

        if (emittedAutoScanning && !disposed && autoPollEnabled && !mainWindow.isDestroyed() && seqAtStart === manualRequestSeq) {
          publish({
            status: 'scanning',
            source: 'auto',
            progress: Math.max(58, Math.min(92, Math.round((accumulatedStates.size / 26) * 100))),
            stageLabel: `自动补扫中（已录 ${accumulatedStates.size}/26）`,
            message: `检测到画面滚动，正在自动补齐剩余盟约（已录 ${accumulatedStates.size}/26）…`,
          });
        }

        const evalOpts = { allowPartialQuickComplete: isFastRetry || autoIncompleteCount >= 1 };
        const checkOpening = (res) => {
          const coreSeenInRes = res.seenCovenants.filter(name => CORE_SET.has(name)).length;
          const mergePartial = !rearmedAfterLeave && accumulatedStates.size > 0 && !state.complete && res.seenCovenants.length >= 4;
          return {
            canMergePartial: mergePartial,
            validOpening: res.complete
              || (res.headerConfirmed && (res.seenCovenants.length >= 16 || ((res.isSoloMode || res.isSoloGroupChoice) && coreSeenInRes >= 8)))
              || mergePartial,
          };
        };

        const ocr = await runner.recognizePng(encodeImageForOcr(captured.image));
        if (disposed || !autoPollEnabled || mainWindow.isDestroyed() || seqAtStart !== manualRequestSeq) return;
        let result = evaluateOcrLines(ocr.lines, bgra, size.width, size.height, evalOpts);
        let { canMergePartial, validOpening } = checkOpening(result);

        // 若整屏抓帧未通过开局门控（例如右侧窗口化游戏被 0..80% 裁剪截断），立即回退抓取游戏窗口补救一次
        if (!validOpening && !captured.isWindow) {
          const winFallback = await captureGameOrScreen(false, { width: 1920, height: 1080 });
          if (disposed || !autoPollEnabled || mainWindow.isDestroyed() || seqAtStart !== manualRequestSeq) return;
          if (winFallback) {
            const winSize = winFallback.size || winFallback.image.getSize();
            if (Math.min(winSize.width, winSize.height) >= 200) {
              const winBgra = winFallback.bgra || winFallback.image.toBitmap();
              const winOcr = await runner.recognizePng(encodeImageForOcr(winFallback.image));
              if (disposed || !autoPollEnabled || mainWindow.isDestroyed() || seqAtStart !== manualRequestSeq) return;
              const winResult = evaluateOcrLines(winOcr.lines, winBgra, winSize.width, winSize.height, evalOpts);
              const winCheck = checkOpening(winResult);
              if (winCheck.validOpening) {
                result = winResult;
                canMergePartial = winCheck.canMergePartial;
                validOpening = true;
              }
            }
          }
        }

        if (!validOpening) {
          const now = Date.now();
          if (!result.headerConfirmed && result.seenCovenants.length < 4) {
            // 非盟约界面（如主菜单 Live2D / 深色过渡页）：立即冷却并锁定指纹，禁止触发 fastRetry
            sourceMissCooldownUntil.set(sourceKey, now + missCooldownMs);
            lastAutoFingerprintBySource.set(sourceKey, gate.fingerprint);
            missStateBySource.set(sourceKey, { fingerprint: gate.fingerprint, count: 2, lastAt: now });
            return;
          }
          const prevMiss = missStateBySource.get(sourceKey);
          if (prevMiss && prevMiss.fingerprint === gate.fingerprint) {
            const nextCount = prevMiss.count + 1;
            missStateBySource.set(sourceKey, { fingerprint: gate.fingerprint, count: nextCount, lastAt: now });
            if (nextCount >= 2) {
              lastAutoFingerprintBySource.set(sourceKey, gate.fingerprint);
            }
          } else {
            missStateBySource.set(sourceKey, { fingerprint: gate.fingerprint, count: 1, lastAt: now });
            shouldFastRetry = true;
          }
          return;
        }
        missStateBySource.delete(sourceKey);
        sourceMissCooldownUntil.delete(sourceKey);

        let conflictsBefore = 0;
        for (const [name, val] of Object.entries(result.stateByName || {})) {
          const prev = accumulatedStates.get(name);
          if (prev !== undefined && prev !== val) conflictsBefore++;
        }
        if (state.complete && !rearmedAfterLeave && !result.complete && conflictsBefore === 0) {
          lastAutoFingerprintBySource.set(sourceKey, gate.fingerprint);
          autoIncompleteCount = 0;
          lastIncompleteFingerprint = '';
          return;
        }

        const merged = mergeCovenantScanResult(accumulatedStates, result, {
          forceReset: rearmedAfterLeave || (state.complete && (result.complete || conflictsBefore > 0)),
        });
        if (merged.complete) {
          lastAutoFingerprintBySource.set(sourceKey, gate.fingerprint);
          autoIncompleteCount = 0;
          lastIncompleteFingerprint = '';
        } else {
          autoIncompleteCount = gate.fingerprint === lastIncompleteFingerprint ? autoIncompleteCount + 1 : 1;
          lastIncompleteFingerprint = gate.fingerprint;
          if (autoIncompleteCount === 1) shouldFastRetry = true;
          if (autoIncompleteCount >= 2) lastAutoFingerprintBySource.set(sourceKey, gate.fingerprint);
        }
        if (!result.complete && canMergePartial && merged.added === 0 && conflictsBefore === 0) return;

        const signature = `${merged.complete ? 1 : 0}:${merged.seenCovenants.length}:${merged.bannedCovenants.join(',')}`;
        if (signature === lastAutoAppliedSignature) return;
        lastAutoAppliedSignature = signature;

        publishedFinal = true;
        rearmedAfterLeave = false;
        publish({
          id: `ocr-auto-${Date.now()}-${++autoPublishSeq}`,
          status: merged.complete ? 'ready' : 'incomplete',
          source: 'auto',
          progress: merged.complete ? 100 : Math.min(96, Math.round((merged.seenCovenants.length / 26) * 100)),
          stageLabel: merged.complete
            ? (merged.isQuickMode ? '已读全 18/18' : '已读全 26/26')
            : `已识别 ${merged.seenCovenants.length}/26`,
          complete: merged.complete,
          bannedCovenants: merged.bannedCovenants,
          seenCovenants: merged.seenCovenants,
          missingCovenants: merged.missingCovenants,
          message: merged.complete
            ? (merged.isQuickMode
              ? `极速模拟已读全 18 项（其余 8 项自动标记受限），识别到 ${merged.bannedCovenants.length} 项受限盟约（${merged.bannedCovenants.join('、') || '本局无受限'}）。`
              : `已从开局画面自动识别 ${merged.bannedCovenants.length} 项受限盟约（${merged.bannedCovenants.join('、') || '本局无受限'}）。`)
            : formatIncompleteOcrMessage(merged),
        });
      } catch {
        // 后台静默探测忽略瞬时失败，不影响前台体验
      } finally {
        if (emittedAutoScanning && !publishedFinal && !disposed && seqAtStart === manualRequestSeq) {
          publish(prevStableState);
        }
        if (pollPromise === run) pollPromise = null;
        if (shouldFastRetry && seqAtStart === manualRequestSeq) {
          scheduleFastRetry();
        }
      }
    })();
    pollPromise = run;
    return run;
  }

  async function manualScan(mode) {
    if (disposed) return state;
    if (manualBusy) return state;
    manualBusy = true;
    const seqAtStart = ++manualRequestSeq;
    rearmedAfterLeave = false;
    clearFastRetry();
    clearSourceFingerprints();
    autoIncompleteCount = 0;
    lastIncompleteFingerprint = '';
    nonGateStreak = 0;
    const id = randomUUID();
    const singleScreen = mode !== 'clipboard' && typeof isSingleDisplay === 'function' && Boolean(isSingleDisplay());
    publish({
      id,
      status: 'scanning',
      source: mode === 'clipboard' ? 'clipboard' : 'manual',
      progress: 18,
      stageLabel: mode === 'clipboard'
        ? '读取剪贴板截图'
        : (singleScreen ? '短暂避让窗口并截取画面' : '暂时隐藏悬浮窗并截取画面'),
      message: mode === 'clipboard'
        ? '正在识别剪贴板截图中的盟约…'
        : (singleScreen ? '单屏模式已短暂避让主窗口，正在极速截取游戏画面…' : '已暂时隐藏悬浮窗，正在截取游戏画面…'),
    });
    try {
      // 若后台自动轮询恰好在跑，已通过 manualRequestSeq 通知其放弃写入，等当前轻量步骤退出后立即接管，绝不丢弃用户点击
      if (pollPromise) {
        await pollPromise.catch(() => {});
        if (disposed || seqAtStart !== manualRequestSeq) return state;
      }
      let image;
      if (mode === 'clipboard') {
        image = clipboard.readImage();
        if (!image || image.isEmpty()) {
          throw new Error('剪贴板中没有截图，请先按 Win+Shift+S 截图后再粘贴识别。');
        }
      } else {
        const captured = await captureForManualWindowScan({ width: 1920, height: 1080 });
        if (disposed || seqAtStart !== manualRequestSeq) return state;
        if (!captured) throw new Error('未找到明日方舟窗口或可用屏幕画面。');
        image = captured.image;
      }
      publish({
        id,
        status: 'scanning',
        progress: 56,
        stageLabel: 'OCR 文字识别与图标采样',
        message: '正在识别画面中的盟约文字与灰态受限标记…',
      });
      const result = await recognizeNativeImage(image);
      if (disposed || seqAtStart !== manualRequestSeq) return state;
      if (result.seenCovenants.length === 0) {
        throw new Error('未在画面中识别到盟约总览，请确认游戏处于「1/3 确认本局信息」界面且未被遮挡。');
      }
      publish({
        id,
        status: 'scanning',
        progress: 88,
        stageLabel: '合并与校验盟约状态',
        message: `已提取 ${result.seenCovenants.length} 项盟约，正在校验合并结果…`,
      });
      const merged = mergeCovenantScanResult(accumulatedStates, result, { forceReset: state.complete });
      lastAutoAppliedSignature = `${merged.complete ? 1 : 0}:${merged.seenCovenants.length}:${merged.bannedCovenants.join(',')}`;
      return publish({
        id,
        status: merged.complete ? 'ready' : 'incomplete',
        source: mode === 'clipboard' ? 'clipboard' : 'manual',
        progress: merged.complete ? 100 : Math.min(96, Math.round((merged.seenCovenants.length / 26) * 100)),
        stageLabel: merged.complete
          ? (merged.isQuickMode ? '已读全 18/18' : '已读全 26/26')
          : `已识别 ${merged.seenCovenants.length}/26`,
        complete: merged.complete,
        bannedCovenants: merged.bannedCovenants,
        seenCovenants: merged.seenCovenants,
        missingCovenants: merged.missingCovenants,
        message: merged.complete
          ? (merged.isQuickMode
            ? `极速模拟已读全 18 项（其余 8 项自动标记受限），识别到 ${merged.bannedCovenants.length} 项受限盟约（${merged.bannedCovenants.join('、') || '无受限'}）。`
            : `OCR 已读全 26 项，识别到 ${merged.bannedCovenants.length} 项受限盟约（${merged.bannedCovenants.join('、') || '无受限'}）。`)
          : formatIncompleteOcrMessage(merged),
      });
    } catch (err) {
      if (disposed || seqAtStart !== manualRequestSeq) return state;
      return publish({
        id,
        status: 'error',
        source: mode === 'clipboard' ? 'clipboard' : 'manual',
        progress: 0,
        stageLabel: '识别未完成',
        message: err instanceof Error ? err.message : 'OCR 识别失败，请重试或手动点选。',
      });
    } finally {
      manualBusy = false;
    }
  }

  function setAutoPoll(enabled) {
    autoPollEnabled = Boolean(enabled);
    if (autoPollEnabled) {
      clearSourceFingerprints();
      autoIncompleteCount = 0;
      lastIncompleteFingerprint = '';
      nonGateStreak = 0;
    } else {
      clearFastRetry();
      sourceMissCooldownUntil.clear();
    }
    return state;
  }

  function reset() {
    manualRequestSeq++;
    rearmedAfterLeave = false;
    clearFastRetry();
    clearSourceFingerprints();
    autoIncompleteCount = 0;
    lastIncompleteFingerprint = '';
    lastAutoAppliedSignature = '';
    nonGateStreak = 0;
    accumulatedStates.clear();
    return publish({
      id: '',
      status: 'idle',
      source: 'none',
      message: '',
      progress: 0,
      stageLabel: '',
      complete: false,
      bannedCovenants: [],
      seenCovenants: [],
      missingCovenants: [],
    });
  }

  const handlers = {
    'covenant-ocr-get': () => state,
    'covenant-ocr-window': () => manualScan('window'),
    'covenant-ocr-clipboard': () => manualScan('clipboard'),
    'covenant-ocr-auto': (flag) => setAutoPoll(flag),
    'covenant-ocr-reset': () => reset(),
  };

  for (const [channel, handle] of Object.entries(handlers)) {
    ipcMain.handle(channel, (event, value) => {
      if (mainWindow.isDestroyed() || event.sender !== mainWindow.webContents
        || event.senderFrame !== mainWindow.webContents.mainFrame
        || !event.senderFrame.url.startsWith('prts://app/')) throw new Error('Forbidden');
      return handle(value);
    });
  }

  if (globalShortcut) {
    try {
      state.shortcutAvailable = globalShortcut.register(SHORTCUT, () => { void manualScan('window'); });
    } catch {
      state.shortcutAvailable = false;
    }
  }

  pollTimer = setInterval(() => { void pollOnce(); }, autoPollMs);
  pollTimer.unref?.();
  if (warmupMs > 0 && typeof runner.warmup === 'function') {
    warmupTimer = setTimeout(() => {
      if (!disposed) {
        void runner.warmup().catch(() => {});
      }
    }, warmupMs);
    warmupTimer.unref?.();
  }

  return {
    pollOnce: () => pollOnce(false),
    dispose() {
      disposed = true;
      clearFastRetry();
      clearInterval(pollTimer);
      clearTimeout(warmupTimer);
      runner.stop();
      try { globalShortcut?.unregister(SHORTCUT); } catch { /* ignore */ }
      for (const channel of Object.keys(handlers)) ipcMain.removeHandler(channel);
    },
  };
}

module.exports = {
  CORE_COVENANTS,
  SUB_COVENANTS,
  COVENANT_NAMES,
  PS_WINRT_OCR_SCRIPT,
  classifyCircleBgra,
  classifyBadgeBgra,
  isBlankOrBlackBgra,
  looksLikeCovenantScreen,
  extractCovenantBoxesFromLine,
  probeBottomSixSubBadges,
  inferMissingGridCovenants,
  evaluateOcrLines,
  mergeCovenantScanResult,
  encodeImageForOcr,
  createWinRtOcrRunner,
  isArknightsWindowName,
  isMumuEmulatorWindowName,
  isLdplayerEmulatorWindowName,
  listGameCaptureWindows,
  pickGameCaptureWindow,
  installCovenantOcr,
};
