// 待核清单抽取：node audit-post.js <文章 md 路径> [--json] [--all]
// 只抽线索、不下结论。挑「会被事实打脸」的项，不把举例、修辞、比喻算进来。
// 用法：先跑它拿清单，再去抓一手原文逐条核（在干净会话里核，别带着写作时的辩解）。
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const target = argv.filter(function (a) { return !a.startsWith('--'); })[0];
const asJson = argv.indexOf('--json') >= 0;
const showAll = argv.indexOf('--all') >= 0;
if (!target) {
  console.error('用法：node audit-post.js <文章 md 路径> [--json] [--all]');
  process.exit(2);
}

const raw = fs.readFileSync(target, 'utf8').replace(/^\uFEFF/, '');
const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
const body = fm ? fm[2] : raw;
const bodyLines = body.split(/\r?\n/);

// 出处章节：从「出处/参考」标题到下一个同级标题；这一段本身不参与待核
function sourceSection(text) {
  const lines = text.split(/\r?\n/);
  let start = -1;
  lines.forEach(function (l, i) {
    if (start < 0 && /^#{1,4}\s*(?:[一二三四五六七八九十百0-9]+[、.．]\s*)?(?:权威出处|参考出处|参考资料|参考与出处|出处|参考)\s*$/.test(l.trim())) start = i;
  });
  if (start < 0) return { text: '', from: lines.length };
  const level = (lines[start].match(/^(#+)/) || ['', ''])[1].length;
  const out = [];
  let from = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(#+)\s/);
    if (m && m[1].length <= level) { from = i; break; }
    out.push(lines[i]);
  }
  return { text: out.join('\n'), from: start };
}
const srcInfo = sourceSection(body);
const src = srcInfo.text;

// 去掉空白与标点，图上的「自回归 · 只会猜下一个词」与引文才能对上
const PUNCT = /[\s\u3000，。、；：·「」“”"'‘’（）()\[\]①②③④⑤⑥⑦⑧⑨⑩]/g;
function bare(s) { return s.replace(PUNCT, ''); }
// 图解文本：引图上标签不算“无出处引语”，它引的是自家图，不是外部来源
function embedText() {
  if (!fm) return '';
  const m = fm[1].match(/^embed:\s*(.+)$/m);
  if (!m) return '';
  return m[1].split(',').map(function (s) { return s.trim(); }).filter(Boolean).map(function (rel) {
    const fp = path.join(path.dirname(target), rel);
    if (!fs.existsSync(fp)) return '';
    return fs.readFileSync(fp, 'utf8')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, '');
  }).join('\n').replace(PUNCT, '');
}
const figText = embedText();

// 判断一行是不是「在陈述可核实的事实」：有官方/公开/公告类触发词，或点名了机构
const TRIGGER = /(官方|公开|披露|数据显示|公告|财报|年报|白皮书|报告|论文|研究|统计|投产|上线|迁移|完成)/;
const ORG = /([\u4e00-\u9fa5]{2,8}(?:银行|公司|集团|研究院|大学|委员会|总局))/;
const QUOTE_MARK = /(官方|原文|原话|公告|声明|表示|称|写道|指出)/;
// 「存进银行」「你欠银行」「让银行」这类是句子成分，不是机构名
function isOrgLike(s) {
  if (/^(?:你|我|他|她|它|这|那|每|各|同|把|块|让|据|对|向|从|一|多|存|回)/.test(s)) return false;
  if (/(?:是|的|了|把|让|欠|给|借|贷|从|向|与|和|对|存进|交给)/.test(s)) return false;
  return true;
}

function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }

const items = [];
function add(kind, text, line, priority, ctx, why) {
  items.push({ line: line, kind: kind, text: text, priority: priority, ctx: ctx, why: why });
}

bodyLines.forEach(function (line, idx) {
  if (idx >= srcInfo.from) return;                       // 出处章节不核
  const t = line.trim();
  if (!t || /^#{1,4}\s/.test(t)) return;                 // 空行、标题不核
  if (/^https?:\/\//.test(t)) return;                    // 裸链接不核

  const hasTrigger = TRIGGER.test(t);
  const orgAll = t.match(new RegExp(ORG.source, 'g')) || [];
  const orgM = orgAll.filter(isOrgLike)[0];
  const hasOrg = !!orgM;
  const factLine = hasTrigger || hasOrg;                 // 这一行像在说事实，而不是打比方

  let m, seen;

  // 数字：只有落在「事实句」里才算高优先级，例子/示意数字折叠
  seen = {};
  const numRe = /(\d[\d,]*(?:\.\d+)?)\s*(万亿元|亿元|万元|亿笔|万笔|亿户|万户|亿|万|%|个百分点|倍|TPS|tps|笔\/秒|笔|户|家|台)/g;
  while ((m = numRe.exec(t))) {
    const text = m[1] + (m[2] || '');
    if (seen[text]) continue;
    seen[text] = 1;
    add('数字', text, idx + 1, factLine ? 'high' : 'low', t.slice(0, 46), '数字最容易被记错，每个都要在出处里找到对应');
  }

  // 时间：一律高优先级，错年份是硬伤
  seen = {};
  const yearRe = /(20\d{2})\s*年(?:\s*(\d{1,2})\s*月)?(?:\s*(\d{1,2})\s*日)?/g;
  while ((m = yearRe.exec(t))) {
    const text = m[1] + '年' + (m[2] ? m[2] + '月' : '') + (m[3] ? m[3] + '日' : '');
    if (seen[text]) continue;
    seen[text] = 1;
    add('时间', text, idx + 1, 'high', t.slice(0, 46), '时间点必须能在原文里指到，别用「去年」「今年」');
  }

  // 机构 + 数字同现：张冠李戴的高发区
  if (hasOrg && /\d/.test(t)) {
    add('归属', orgM, idx + 1, 'high', t.slice(0, 46), '机构和数字出现在同一句，要确认「是这个机构说的这个数」');
  }

  // 绝对化表述：只有挂在机构上才值得核，「唯一敢说这笔账算数的系统」是修辞
  if (hasOrg) {
    seen = {};
    const absRe = /(首个|首家|唯一|独一无二|最大|最小|最高|最低|第一|全部覆盖|无一例外)(?!个|次|天|周|步|行|层|件事|星期|工作日|季度|时间)/g;
    while ((m = absRe.exec(t))) {
      if (seen[m[1]]) continue;
      seen[m[1]] = 1;
      add('绝对化', m[1], idx + 1, 'high', t.slice(0, 46), '「首个/唯一/最大」说错就是硬伤，要官方原文');
    }
  }

  // 引语：只收「在引用官方说法」的，修辞引号不列
  if (QUOTE_MARK.test(t)) {
    seen = {};
    const qRe = /[「“]([^」”]{8,})[」”]/g;
    while ((m = qRe.exec(t))) {
      if (seen[m[1]]) continue;
      seen[m[1]] = 1;
      add('引语', m[1], idx + 1, 'high', t.slice(0, 46), '带引号的原话要逐字对得上，不能意译后加引号');
    }
  }
});

// 同一项在全文重复出现只留第一次，记次数
const merged = [];
const index = {};
items.forEach(function (i) {
  const k = i.kind + '|' + i.text;
  if (index[k]) { index[k].times++; return; }
  i.times = 1;
  index[k] = i;
  merged.push(i);
});
merged.forEach(function (i) {
  const key = i.text.match(/\d[\d,]*(?:\.\d+)?/);
  i.inSource = key ? src.indexOf(key[0]) >= 0 : src.indexOf(i.text) >= 0;
  // 出处里没有、但图里有：这是引用自家图解，按“有痕迹”处理，标成 [图]
  if (!i.inSource && figText) {
    const t = bare(i.text);
    if (t.length >= 3 && figText.indexOf(t) >= 0) i.inFig = true;
  }
});

const high = merged.filter(function (i) { return i.priority === 'high'; });
const low = merged.filter(function (i) { return i.priority === 'low'; });
const miss = high.filter(function (i) { return !i.inSource && !i.inFig; });
const urlCount = (src.match(/https?:\/\/[^\s)）]+/g) || []).length;
const srcCount = src.split(/\r?\n/).filter(function (l) { return /^\s*(?:\d+[.、)]|-)\s/.test(l); }).length;

if (asJson) {
  console.log(JSON.stringify({
    file: path.basename(target), total: merged.length, high: high.length,
    missing: miss.length, sourceLines: srcCount, sourceUrls: urlCount, items: merged
  }, null, 2));
  process.exit(0);
}

console.log('文章：' + path.basename(target));
console.log('事实类待核 ' + high.length + ' 项' + (low.length ? '（另有 ' + low.length + ' 个举例/示意数字已折叠）' : '') +
  '｜出处章节 ' + (srcCount || 0) + ' 条 / ' + urlCount + ' 个 URL');
if (!src) console.log('注意：没找到「出处 / 参考资料」章节，全部条目都会落到「出处无痕迹」');

function show(list) {
  list.forEach(function (i) {
    const tag = i.inSource ? '[ ]' : (i.inFig ? '[图]' : '[!]');
    console.log('  ' + tag + ' L' + pad(i.line, 4) + pad(i.kind, 5) + pad(i.text, 20) +
      (i.times > 1 ? '×' + i.times : '') + '｜' + i.ctx);
  });
}

console.log('\n--- 出处章节里找不到痕迹（先核这些） ---');
if (!miss.length) console.log('  （无）');
show(miss);

console.log('\n--- 出处章节有对应字样（仍要确认是不是同一件事） ---');
const hit = high.filter(function (i) { return i.inSource || i.inFig; });
if (!hit.length) console.log('  （无）');
show(hit.slice(0, 30));
if (hit.length > 30) console.log('  … 另有 ' + (hit.length - 30) + ' 项');

if (showAll && low.length) {
  console.log('\n--- 举例/示意数字（折叠项，--all 才显示） ---');
  show(low.slice(0, 40));
}

console.log('\n结论：' + high.length + ' 项事实待核，其中 ' + miss.length + ' 项在出处章节找不到痕迹。');
console.log('提醒：这是线索清单，不是判决书。核实要抓一手原文；「出处有字样」也可能张冠李戴。');
