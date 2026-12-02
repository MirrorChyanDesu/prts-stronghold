import assert from 'node:assert/strict';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { DOMParser } from '@xmldom/xmldom';
import { ASSIST_OPERATORS } from '../src/data/assistOperators.ts';

async function fetchPage(name) {
  const api = 'https://prts.wiki/api.php?action=parse&page=' + encodeURIComponent(name) + '&prop=text&format=json';
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await fetch(api, {
        headers: { 'User-Agent': 'PRTS-Stronghold/1.0 (offline operator reference sync)' },
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error('HTTP ' + response.status + ' ' + response.statusText);
      const data = await response.json();
      assert.equal(data.parse?.title, name, data.error?.info ?? '词条标题不符');
      return data.parse.text['*'];
    } catch (error) {
      if (attempt >= 3 || (response && response.status < 500 && error.name !== 'TimeoutError')) throw error;
      await delay(1000 * attempt);
    }
  }
}

function sectionHtml(html, heading) {
  const start = html.indexOf('<h2 id="' + heading + '">');
  assert(start >= 0, '缺少章节 ' + heading);
  const end = html.indexOf('<h2 ', start + 1);
  return html.slice(start, end < 0 ? undefined : end);
}

function wikiTables(section) {
  if (!section.includes('<table')) return [];
  const tables = section.slice(section.indexOf('<table'), section.lastIndexOf('</table>') + 8)
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const doc = new DOMParser().parseFromString('<div>' + tables + '</div>', 'text/html');
  return Array.from(doc.getElementsByTagName('table')).filter(t => t.getAttribute('class').split(/\s+/).includes('wikitable'));
}

function visibleText(node) {
  if (node.nodeType === 3) return node.data;
  if (node.nodeType !== 1 || ['rt', 'rp', 'sup', 'style', 'script'].includes(node.tagName)
    || /display\s*:\s*none/i.test(node.getAttribute('style'))) return '';
  if (node.tagName === 'br') return ' ';
  return Array.from(node.childNodes, visibleText).join('');
}

function clean(node) {
  return visibleText(node).replace(/\s+/g, ' ').trim();
}

function tableRows(table) {
  return Array.from(table.getElementsByTagName('tr'))
    .filter(tr => tr.parentNode === table || tr.parentNode.parentNode === table)
    .map(tr => Array.from(tr.childNodes).filter(n => n.tagName === 'td' || n.tagName === 'th'));
}

// 特性和天赋都可能将首列跨行合并，末尾的“备注 / 分支信息”另占一整行。
function namedRows(rows, width, label) {
  const result = [];
  let name = '';
  let remaining = 0;
  for (const cells of rows) {
    if (!cells.length || cells.every(c => c.tagName === 'th')) continue;
    const values = cells.map(clean);
    if (!values.some(Boolean) || (cells.length === 1 && Number(cells[0].getAttribute('colspan')) > 1)) continue;
    if (remaining > 0) {
      values.unshift(name);
      remaining--;
    } else {
      name = values[0];
      remaining = Number(cells[0].getAttribute('rowspan') || 1) - 1;
    }
    assert(values.length === width && values.every(Boolean), label + ' 字段缺失：' + values.join(' | '));
    result.push(values);
  }
  return result;
}

function parseSkill(table) {
  const rows = tableRows(table);
  assert(rows[0]?.[2] && rows[1]?.[0] && clean(rows[1][0]) === '等级', '技能表缺少名称、类型或等级表头');
  const name = clean(rows[0][1]);
  const type = Array.from(rows[0][2].childNodes, visibleText).map(s => s.trim()).filter(Boolean).join(' ');
  const levels = [];
  for (const cells of rows.slice(2)) {
    const values = cells.map(clean);
    if (/^(Rank\s*(?:Ⅲ|III)|专精3)$/.test(values[0])) values[0] = '专精3';
    if (!['4', '7', '专精3'].includes(values[0])) continue;
    assert(values.length === 5 && values[1], name + ' 等级 ' + values[0] + ' 字段缺失');
    if (type.includes('被动') && values[3] === '0') {
      if (values[2] === '0') values[2] = '';
      values[3] = '';
    }
    levels.push(values);
  }
  assert(name && type, '技能名或类型为空');
  for (const level of ['4', '7']) assert(levels.some(row => row[0] === level), name + ' 缺少等级 ' + level);
  assert.equal(new Set(levels.map(row => row[0])).size, levels.length, name + ' 技能等级重复');
  return { name, type, levels };
}

export function parseAbility(html, name, skillCount = 3) {
  const traits = wikiTables(sectionHtml(html, '特性')).flatMap(table => {
    const [header, ...rows] = tableRows(table);
    const columns = header?.map(clean).join('|');
    if (columns !== '分支|描述' && columns !== '分支|条件|描述') return [];
    return namedRows(rows, header.length, '特性').map(([branch, value, description]) =>
      description === undefined ? branch + ' · ' + value : branch + '（' + value + '）· ' + description);
  });
  assert(traits.length, '缺少分支或特性');
  const talents = wikiTables(sectionHtml(html, '天赋')).flatMap(table => {
    const [header, ...rows] = tableRows(table);
    if (!header?.length || !clean(header[0]).includes('天赋')) return [];
    return namedRows(rows, 3, '天赋').filter(([, condition]) => !/模组|潜能|级|ISW|RA-|SO-/.test(condition));
  });
  assert(talents.some(([, condition]) => /精英[12]/.test(condition)), '缺少精英1或精英2基础天赋');
  const section = sectionHtml(html, '技能');
  const slots = Array.from(section.matchAll(/<p>\s*<b>技能\s*([1-3])[^<]*<\/b>/g));
  assert.deepEqual(slots.map(m => m[1]), ['1', '2', '3'].slice(0, skillCount), '主干员技能编号异常：' + slots.map(m => m[1]).join('、'));
  const skills = slots.map((slot, i) => {
    const block = section.slice(slot.index + slot[0].length, slots[i + 1]?.index);
    const table = wikiTables(block).find(t => t.getAttribute('class').split(/\s+/).includes('nomobile'));
    assert(table, '缺少主干员技能' + slot[1] + '表');
    return parseSkill(table);
  });
  assert.equal(new Set(skills.map(s => s.name)).size, skillCount, '主干员技能名重复：' + skills.map(s => s.name).join('、'));
  return { url: 'https://prts.wiki/w/' + encodeURIComponent(name), trait: traits, talents, skills };
}

async function syncAssists() {
  const file = new URL('../src/data/operatorReference.json', import.meta.url);
  const original = await readFile(file, 'utf8');
  const reference = JSON.parse(original);
  const missing = ASSIST_OPERATORS.map(([name]) => name).filter(name => !Object.hasOwn(reference.abilities, name));
  const existingCount = Object.keys(reference.abilities).length;
  if (!missing.length) {
    console.log(`外援已全部同步，abilities 共 ${existingCount} 条`);
    return;
  }
  assert.equal(new Set(missing).size, missing.length, '重复外援');
  const failures = [];
  for (const [i, name] of missing.entries()) {
    try {
      const ability = parseAbility(await fetchPage(name), name);
      reference.abilities[name] = ability;
      console.log(`${i + 1}/${missing.length} ${name} ${ability.skills.map(s => s.name).join('、')}`);
    } catch (error) {
      failures.push(name + '：' + error.message + (error.cause?.message ? '（' + error.cause.message + '）' : ''));
    }
  }

  if (failures.length) {
    console.error(`解析成功 ${missing.length - failures.length}/${missing.length}，未写回。失败清单：\n` + failures.join('\n'));
    process.exitCode = 1;
  } else {
    assert.equal(Object.keys(reference.abilities).length, existingCount + missing.length, '导入后的能力条数异常');
    const newline = original.includes('\r\n') ? '\r\n' : '\n';
    const temporary = new URL('operatorReference.' + randomUUID() + '.tmp', file);
    try {
      await writeFile(temporary, JSON.stringify(reference, null, 2).replaceAll('\n', newline) + newline, { flag: 'wx' });
      assert(await readFile(file, 'utf8') === original, '抓取期间数据文件被修改');
      await rename(temporary, file);
    } finally {
      await rm(temporary, { force: true });
    }
    console.log(`已新增 ${missing.length} 条，abilities 共 ${existingCount + missing.length} 条`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await syncAssists();
