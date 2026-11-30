// 博客自检：零依赖，node check-blog.js
// 退出码 0 = 全 PASS；1 = 有 FAIL。改完文章/分类/构建脚本后必须跑一遍。
// node check-blog.js --selftest  → 只跑规则回归测试，验证检查器本身没坏
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const argv = process.argv.slice(2);
const wsIdx = argv.indexOf('--workspace');
const WORKSPACE = wsIdx >= 0 ? path.resolve(argv[wsIdx + 1] || '') : null;

// 四处同步点：本仓库 content/ 与 new_ai_blog/；工作区同名两处（--workspace 指定时才校验）
const MINTS = [path.join(ROOT, 'content'), path.join(ROOT, 'new_ai_blog')];
if (WORKSPACE) {
  MINTS.push(path.join(WORKSPACE, 'content'), path.join(WORKSPACE, 'new_ai_blog'));
}

let pass = 0, fail = 0, warn = 0;
function ok(msg) { pass++; console.log('  PASS ' + msg); }
function bad(msg) { fail++; console.log('  FAIL ' + msg); }
function note(msg) { warn++; console.log('  WARN ' + msg); }
function info(msg) { console.log('  ---- ' + msg); }
function section(t) { console.log('\n[' + t + ']'); }

function md5(file) {
  try { return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex'); }
  catch (e) { return null; }
}
function list(dir, suffix) {
  try { return fs.readdirSync(dir).filter(function (f) { return !suffix || f.endsWith(suffix); }).sort(); }
  catch (e) { return []; }
}
// 递归收集相对路径（embed/threadpool/xxx.png 这类子目录也要覆盖）
function walk(dir, base) {
  base = base || '';
  let out = [];
  try {
    fs.readdirSync(path.join(dir, base), { withFileTypes: true }).forEach(function (e) {
      const rel = base ? base + '/' + e.name : e.name;
      if (e.isDirectory()) out = out.concat(walk(dir, rel));
      else out.push(rel);
    });
  } catch (e) {}
  return out.sort();
}
function slugFor(meta) {
  const datePart = String(meta.date || '').replace(/[^0-9-]/g, '') || 'undated';
  const h = crypto.createHash('sha1').update(String(meta.title || '').trim(), 'utf8').digest('hex').slice(0, 6);
  return datePart + '-' + h;
}
function parseMeta(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  const meta = {};
  m[1].split(/\r?\n/).forEach(function (line) {
    const i = line.indexOf(':');
    if (i < 0) return;
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    meta[line.slice(0, i).trim()] = v;
  });
  return { meta: meta, body: m[2].trim() };
}

/* ===== 共用判定规则：--selftest 直接复用，所以必须定义在检查流程之前 ===== */
// 白名单：权威机构在 UGC 平台开的官方账号，内容等同官方发布，优先于黑名单匹配
const ALLOW = [['opengroup.blog.csdn.net', 'The Open Group 官方中文博客']];
// 命中即 FAIL：可编辑百科 + UGC 内容平台（人人可发，不可作为事实依据）
const BANNED = [
  ['baike.baidu.com', '百度百科'], ['baike.sogou.com', '搜狗百科'], ['baike.so.com', '360百科'],
  ['baike.haosou.com', '好搜百科'], ['wiki.mbalib.com', 'MBA智库百科'], ['wikipedia.org', '维基百科'],
  ['zhihu.com', '知乎'], ['csdn.net', 'CSDN'], ['cnblogs.com', '博客园'],
  ['jianshu.com', '简书'], ['renrendoc.com', '人人文库'], ['docin.com', '豆丁'],
  ['doc88.com', '道客巴巴'], ['wenku.baidu.com', '百度文库']
];
// 允许但需人工确认是官方账号
const GREY = [['mp.weixin.qq.com', '微信公众号'], ['medium.com', 'Medium'], ['weibo.com', '微博']];

function hostOf(url) {
  const m = url.match(/https?:\/\/([^\s/)]+)/i);
  return m ? m[1].toLowerCase() : '';
}
// 一行文字里是否出现禁用来源名（同行写了白名单官方账号则豁免）；返回中文名或 null
function bannedInText(line) {
  if (ALLOW.filter(function (a) { return line.indexOf(a[0]) >= 0; }).length) return null;
  const names = BANNED.map(function (b) { return b[1]; }).filter(function (n, i, a) { return a.indexOf(n) === i; });
  const hit = names.filter(function (n) { return line.indexOf(n) >= 0; })[0];
  return hit || null;
}
// 域名是否命中禁用来源；返回中文名或 null
function bannedByHost(host) {
  if (ALLOW.filter(function (a) { return host === a[0]; }).length) return null;
  const hit = BANNED.filter(function (b) { return host.indexOf(b[0]) >= 0; })[0];
  return hit ? hit[1] : null;
}

/* ===== 文内一致性探针的纯函数 ===== */
const CN_NUM = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
function numOf(tok) {
  if (/^\d+$/.test(tok)) return parseInt(tok, 10);
  return CN_NUM[tok] || null;
}
// 标题里的数量断言：「三层」「四个」「5 大类」「三条」；章节序号「四、」「第 3 步」不算
// 量词后紧跟「字/种/手」的多是修辞（三个字、四道手），不是结构数量，排除
function countClaims(title) {
  const out = [];
  const re = /(第\s*)?([0-9]+|[一二两三四五六七八九十])\s*(层|个大类|个|大类|块|张|项|道)(?![字种手])/g;
  let m;
  while ((m = re.exec(title))) {
    if (m[1]) continue;
    const n = numOf(m[2]);
    if (n && n >= 2 && n <= 10) out.push({ n: n, text: m[0] });
  }
  return out;
}
// 数一数这一节里有多少个「独立条目」：粗体引导的列表项、有序列表项、`**词**：解释`
function countItems(lines) {
  let items = 0;
  lines.forEach(function (l) {
    const t = l.trim();
    if (/^(?:-|\*|\+)\s+\*\*[^*]+\*\*/.test(t)) items++;
    else if (/^\d+[.、)]\s+\*\*[^*]+\*\*/.test(t)) items++;
    else if (/^\*\*[^*]{2,24}\*\*\s*[：:]/.test(t)) items++;
  });
  return items;
}
function isItemLine(l) {
  const t = l.trim();
  return /^(?:-|\*|\+)\s+\*\*[^*]+\*\*/.test(t) || /^\d+[.、)]\s+\*\*[^*]+\*\*/.test(t) || /^\*\*[^*]{2,24}\*\*\s*[：:]/.test(t);
}
// 表格数据行的条数（很多节用表格列举，不是列表）
function tableRowCounts(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*\|[\s:|-]*-[\s:|-]*\|\s*$/.test(lines[i])) continue;
    let c = 0, j = i + 1;
    for (; j < lines.length; j++) {
      if (!/^\s*\|.*\|\s*$/.test(lines[j])) break;
      c++;
    }
    if (c >= 2) out.push(c);
    i = j;
  }
  return out;
}
// 节内直接下级标题的数量（「五个房间」这类其实是 5 个 ### 子节，不是列表）
function subSectionCount(lines, level) {
  let c = 0;
  lines.forEach(function (l) {
    const m = l.match(/^(#+)\s/);
    if (m && m[1].length === level + 1) c++;
  });
  return c;
}
// 术语小抄的候选写法：去括号注释、按 / 、 拆分、去掉「处理/机制/系统」这类泛后缀
const TERM_SUFFIX = /(处理|机制|系统|模式|流程|问题|能力|客户|窗口|场景)$/;
function termVariants(name) {
  const base = name.replace(/[（(][^）)]*[）)]/g, '').split(/\s*[\/／、|]\s*/)
    .map(function (s) { return s.trim(); })
    .filter(function (s) { return s.length >= 2; });
  const out = [];
  base.forEach(function (s) {
    if (out.indexOf(s) < 0) out.push(s);
    const stripped = s.replace(TERM_SUFFIX, '').trim();
    if (stripped.length >= 2 && out.indexOf(stripped) < 0) out.push(stripped);
    // 中英混写的术语（如「M×N 集成问题」）再按空格切出技术词，正文往往只写前半
    s.split(/\s+/).forEach(function (seg) {
      if (seg.length >= 2 && /[A-Za-z]/.test(seg) && out.indexOf(seg) < 0) out.push(seg);
    });
  });
  return out;
}
// 只数节内「第一组连续条目」的条数——标题说的数量通常对应紧跟着的第一个清单，
// 用整节条目数会把后续无关的粗体段落也算进来，噪声太大
function firstBlockItems(lines) {
  let best = 0, cur = 0, started = false;
  lines.forEach(function (l) {
    if (isItemLine(l)) { cur++; started = true; return; }
    if (started && l.trim() === '') return; // 空行不打断（markdown 松列表）
    if (started) { if (cur > best) best = cur; cur = 0; started = false; }
  });
  if (cur > best) best = cur;
  return best;
}

/* ===== --selftest：检查器本身也要被检查（注入已知问题，验证能抓到） ===== */
if (argv.indexOf('--selftest') >= 0) {
  function eq(actual, expect, label) {
    if (actual === expect) ok(label);
    else bad(label + '（实际 ' + actual + '，期望 ' + expect + '）');
  }
  section('S1. 出处规则回归');
  eq(bannedInText('7. 百度百科「核心银行系统」——CORE 缩写来源'), '百度百科', '文字兜底能抓到百度百科');
  eq(bannedInText('7. The Open Group 官方中文博客 https://opengroup.blog.csdn.net/x'), null, '白名单官方账号同行豁免');
  eq(bannedByHost('baike.baidu.com'), '百度百科', '域名命中百度百科');
  eq(bannedByHost('blog.csdn.net'), 'CSDN', '域名命中 CSDN');
  eq(bannedByHost('opengroup.blog.csdn.net'), null, '白名单域名放行');
  eq(bannedByHost('www.psbc.com'), null, '银行官网放行');

  section('S2. 数量词比对');
  eq(countClaims('四、账务模型：三层账，缺一不可').map(function (c) { return c.n; }).join(','), '3', '标题「三层」识别为 3');
  eq(countClaims('四、账务模型：四层账').map(function (c) { return c.n; }).join(','), '4', '标题「四层」识别为 4');
  eq(countClaims('四、账务模型').length, 0, '章节序号「四、」不误判为数量断言');
  eq(countItems(['- **账户**：台账', '- **分录**：记账', '- **科目**：分类', '- **总账**：汇总']), 4, '四个粗体条目数到 4');
  eq(countItems(['这是一段话。', '这也是普通段落。']), 0, '普通段落不算条目');
  eq(countItems(['1. **甲**', '2. **乙**', '3. **丙**']), 3, '有序列表条目数到 3');

  section('S3. 判定一致性');
  eq(countClaims('四、账务模型：三层账')[0].n === countItems(['- **账户**：a', '- **分录**：b', '- **科目**：c', '- **总账**：d']), false, '「三层」配四项 → 判定为不一致（今天抓到的那个硬伤）');

  section('S4. 术语小抄的正文范围');
  const gLines = [
    '## 正文',
    '这里只讲 harness 与插件，它由 Cordis 驱动。',
    '## 术语小抄',
    '- **元框架（meta-framework）**：只提供组装方式。',
    '- **Cordis**：底层插件框架。',
    '## 权威出处',
    '1. 项目文档 —— 提到了元框架与 Cordis 的分工。https://example.com/doc'
  ];
  const gIdx = gLines.findIndex(function (l) { return /^#{2,4}\s*.*(术语|名词|小抄)/.test(l); });
  const gOut = bodyOutside(gLines, gIdx);
  eq(gOut.indexOf('元框架') < 0, true, '出处章节里出现的术语不算「正文讲过」');
  eq(gOut.indexOf('Cordis') >= 0, true, '正文真实出现的术语仍被计入');
  eq(bodyOutside(gLines, gIdx).indexOf('权威出处') < 0, true, '出处章节整体被排除出正文范围');

  section('S5. 图说引文');
  eq(normText('一次吐完，中间不可验') === '一次吐完中间不可验', true, '归一化去掉中文逗号');
  eq(normText('JSON 文本') === normText('json文本'), true, '归一化忽略空格与大小写');
  const qp = '（见图 2）**怎么看这张图**：右端标着「一次吐完」，左边挂着「不存在的字」，说明「这只是强调」。';
  eq(figCaptionQuotes(qp).length === 2, true, '只抓引述动词后的引号，强调用法放过');
  eq(figCaptionQuotes(qp).indexOf('不存在的字') >= 0, true, '图里没有的引文能被抽出');
  eq(figCaptionQuotes('「怎么看这张图」：图里写着「成立」。').join('|') === '成立', true, '标题式引号不当成引文');

  console.log('\n' + '='.repeat(48));
  console.log('SELFTEST  PASS ' + pass + '  FAIL ' + fail);
  process.exit(fail ? 1 : 0);
}

/* 1. 分类登记表 */
section('1. 分类登记表');
const regFile = path.join(ROOT, 'content', 'categories.json');
let reg = [];
try {
  reg = JSON.parse(fs.readFileSync(regFile, 'utf8'));
  if (!Array.isArray(reg)) throw new Error('not array');
  const badEntry = reg.filter(function (e) { return !e || !e.n || !/^#[0-9a-fA-F]{6}$/.test(e.color || ''); });
  if (badEntry.length) bad('categories.json 有 ' + badEntry.length + ' 条缺少 n 或 color 格式错误');
  else ok('categories.json 结构合法（' + reg.length + ' 个分类）');
  const names = reg.map(function (e) { return e.n; });
  if (new Set(names).size !== names.length) bad('分类名重复');
  else ok('分类名无重复');
  if (!names.includes('技术')) bad('缺少常驻分类「技术」');
} catch (e) { bad('categories.json 解析失败：' + e.message); }
const known = new Set(reg.map(function (e) { return e.n; }));

/* 2. 文章来源一致性 */
section('2. 文章来源一致性');
const allMdFiles = list(MINTS[0], '.md');
if (!allMdFiles.length) bad('content/ 下没有 md 文件');
else ok('文章数：' + allMdFiles.length + ' 篇');
MINTS.forEach(function (dir, idx) {
  const label = idx < 2 ? '仓库/' + path.basename(dir) : '工作区/' + path.basename(dir);
  const files = list(dir, '.md');
  if (files.length !== allMdFiles.length) {
    bad(label + ' 文章数 ' + files.length + ' ≠ ' + allMdFiles.length);
    return;
  }
  let diff = [];
  files.forEach(function (f) {
    const a = md5(path.join(MINTS[0], f));
    const b = md5(path.join(dir, f));
    if (a !== b) diff.push(f);
  });
  if (diff.length) bad(label + ' 有 ' + diff.length + ' 篇与 content/ 不一致：' + diff.slice(0, 3).join('、'));
  else ok(label + ' 全部 ' + files.length + ' 篇 md5 一致');
});

/* 3. front matter / 分类 / embed 引用 / slug */
section('3. front matter / 分类 / embed / slug');
const expectedSlugs = [];
const embedRefs = [];
allMdFiles.forEach(function (f) {
  const fp = path.join(MINTS[0], f);
  const parsed = parseMeta(fp);
  if (!parsed) { bad(f + '：无合法 front matter'); return; }
  const m = parsed.meta;
  const miss = ['title', 'date', 'category'].filter(function (k) { return !m[k]; });
  if (miss.length) { bad(f + '：front matter 缺 ' + miss.join('/')); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(m.date)) bad(f + '：date 格式应为 YYYY-MM-DD，实际 ' + m.date);
  if (m.time && !/^\d{2}:\d{2}$/.test(m.time)) bad(f + '：time 格式应为 HH:mm，实际 ' + m.time);
  if (!known.has(m.category)) bad(f + '：分类「' + m.category + '」未登记在 categories.json（CI 会重算颜色！）');
  if (m.embed) {
    if (m.embed.startsWith('[')) bad(f + '：embed 不能写成数组字面量，用逗号分隔或直接单值');
    // 历史文章有逗号分隔多值，构建脚本用 splitList 支持，属合法用法
    m.embed.split(',').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (e) {
      embedRefs.push({ file: f, embed: e });
    });
  }
  // 正文里禁止「图片式引用 HTML 嵌入块」（html 应放 front matter + 见图 N）；png 插图是合法的
  const htmlEmbeds = parsed.body.match(/\]\(\s*embed\/[^)]+\.html\s*\)/g);
  if (htmlEmbeds) bad(f + '：正文出现 ' + htmlEmbeds.length + ' 处图片式 HTML 嵌入引用，应改用 front matter embed + 「见图 N」');
  // 误入的英文思维标记
  ['remember', 'confusing'].forEach(function (w) {
    if (new RegExp('\\b' + w + '\\b', 'i').test(parsed.body)) bad(f + '：正文出现英文标记「' + w + '」，应改成中文');
  });
  expectedSlugs.push(slugFor(m));
});
ok('front matter 检查完成（' + expectedSlugs.length + ' 篇）');
if (new Set(expectedSlugs).size !== expectedSlugs.length) bad('slug 有重复（date + title 撞车）');
else ok('slug 无重复');

/* 3b. 文内一致性：机器能判的三件事（数量词 / 图号 / 术语小抄） */
section('3b. 文内一致性');
let claimChecked = 0, claimHints = 0, figChecked = 0, glossChecked = 0, figQuoteChecked = 0;
function sectionEnd(lines, start) {
  const level = (lines[start].match(/^(#+)/) || ['', ''])[1].length;
  for (let j = start + 1; j < lines.length; j++) {
    const m = lines[j].match(/^(#+)\s/);
    if (m && m[1].length <= level) return j;
  }
  return lines.length;
}
// 出处章节标题：与 4b 同一套正则，兼容「## 十二、权威出处」这类带序号前缀
// 「正文」= 全文减去小抄段与出处段。出处里出现某个词，不代表正文讲过它。
function bodyOutside(lines, glossIdx) {
  const SRC_HEAD = /^#{1,4}\s*(?:[一二三四五六七八九十百0-9]+[、.．]\s*)?(?:权威出处|参考出处|参考资料|参考与出处|出处|参考)\s*$/;
  const skip = new Set();
  const starts = [glossIdx];
  lines.forEach(function (l, i) { if (SRC_HEAD.test(l.trim())) starts.push(i); });
  starts.forEach(function (s) {
    const end = sectionEnd(lines, s);
    for (let j = s; j < end; j++) skip.add(j);
  });
  return lines.filter(function (_, i) { return !skip.has(i); }).join('\n');
}
// 图说引文：正文在「怎么看这张图」里拿引号括起来的短句，必须真能在图里找到。
// 归一化掉空白与常见标点，避免「一次吐完，中间不可验」被逗号卡住。
function normText(s) {
  return s.replace(/[\s\u3000]/g, '').replace(/[，。、；：！？·「」“”"'‘’（）()\[\]]/g, '').toLowerCase();
}
function figCaptionQuotes(body) {
  const out = [];
  // 只有紧跟「标着 / 写着 / 刻度是」这类引述动词的引号，才算“引用图上文字”；
  // 其余引号多是作者强调，机器不该管。
  const LEAD = /标着|写着|挂着|印着|列着|刻着|标的是|刻度是|标注|注明/;
  body.split(/\n{2,}/).forEach(function (p) {
    const k = p.search(/怎么看这张图|怎么看：|怎么看:/);
    if (k < 0) return;
    const tail = p.slice(k);
    const re = /「([^」]{2,24})」|“([^”]{2,24})”/g;
    let m;
    while ((m = re.exec(tail))) {
      const q = m[1] || m[2];
      if (/^怎么看这张图$|^见图/.test(q)) continue;
      if (!LEAD.test(tail.slice(Math.max(0, m.index - 14), m.index).split(/[，。；：、\n]/).pop())) continue;
      out.push(q);
    }
  });
  return out;
}
// 把图解 HTML 剥成纯文本（去掉脚本、样式、标签），用于比对引文
function embedPlain(embedField) {
  return embedField.split(',').map(function (s) { return s.trim(); }).filter(Boolean).map(function (rel) {
    const fp = path.join(MINTS[0], rel);
    if (!fs.existsSync(fp)) return '';
    return fs.readFileSync(fp, 'utf8')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, '');
  }).join('\n');
}
allMdFiles.forEach(function (f) {
  const parsed = parseMeta(path.join(MINTS[0], f));
  if (!parsed) return;
  const body = parsed.body;
  const lines = body.split(/\r?\n/);

  // (1) 标题说「三层」，紧跟的清单却列了四项 —— 名实不符
  lines.forEach(function (line, i) {
    const hm = line.match(/^(#{2,4})\s+(.+)$/);
    if (!hm) return;
    if (/还是|取决于|或者|对比|不仅/.test(hm[2])) return;
    const claims = countClaims(hm[2]);
    if (!claims.length) return;
    const sec = lines.slice(i + 1, sectionEnd(lines, i));
    const counts = [firstBlockItems(sec), subSectionCount(sec, hm[1].length)]
      .concat(tableRowCounts(sec))
      .filter(function (c) { return c >= 2; });
    claims.forEach(function (c) {
      claimChecked++;
      if (counts.length && counts.indexOf(c.n) < 0) {
        claimHints++;
        info('待核 ' + f + '：「' + c.text + '」vs 清单/表格 ' + counts.join('/') + ' 条 → ' + hm[2].trim().slice(0, 26));
      }
    });
  });

  // (2) 正文「见图 N」必须有嵌入图（图号与张数的对应交给 review 人工核，机器不比图号）
  const figRefs = [];
  (body.match(/见图\s*(\d+)/g) || []).forEach(function (s) {
    const n = String(parseInt(s.replace(/[^0-9]/g, ''), 10));
    if (figRefs.indexOf(n) < 0) figRefs.push(n);
  });
  if (figRefs.length) {
    figChecked++;
    if (!parsed.meta.embed) bad(f + '：正文引用了「见图 ' + figRefs.join('/') + '」，但 front matter 没有 embed');
  }

  // (3) 术语小抄列出的词，正文必须真的讲到过
  const gIdx = lines.findIndex(function (l) { return /^#{2,4}\s*.*(术语|名词|小抄)/.test(l); });
  if (gIdx >= 0) {
    const terms = [];
    lines.slice(gIdx + 1, sectionEnd(lines, gIdx)).forEach(function (l) {
      const t = l.trim();
      const m1 = t.match(/^(?:-|\*|\+)\s+\*\*([^*]{1,40})\*\*/);
      const m2 = t.match(/^(?:-|\*|\+)\s+([^：:\s][^：:]{0,38})[：:]/);
      const name = (m1 && m1[1]) || (m2 && m2[1]);
      if (!name) return;
      const cands = termVariants(name);
      if (cands.length) terms.push({ raw: name.trim(), cands: cands });
    });
    if (terms.length) {
      glossChecked++;
      const outside = bodyOutside(lines, gIdx);
      // 英文术语大小写不敏感：小抄写 Workflow、正文写 workflow 算讲到
      const outsideLower = outside.toLowerCase();
      const missing = terms.filter(function (t) {
        return !t.cands.some(function (c) { return outsideLower.indexOf(c.toLowerCase()) >= 0; });
      });
      if (missing.length) note(f + '：术语小抄里的「' + missing.slice(0, 3).map(function (t) { return t.raw; }).join('、') + '」正文没讲到 → 要么补讲要么删掉');
    }
  }

  // (4) 图说里用引号引的短句，必须真能在图里找到（图改过、图说没跟着改的高频错）
  if (parsed.meta.embed) {
    const quotes = figCaptionQuotes(body);
    if (quotes.length) {
      figQuoteChecked++;
      const plain = normText(embedPlain(parsed.meta.embed));
      const absent = quotes.filter(function (q) { return plain.indexOf(normText(q)) < 0; });
      if (absent.length) note(f + '：图说引了「' + absent.slice(0, 3).join('」「') + '」，但图里找不到这段字 → 照图改写或改图');
    }
  }
});
ok('数量词断言 ' + claimChecked + ' 处（' + claimHints + ' 处待人工核），见图引用 ' + figChecked + ' 篇，术语小抄 ' + glossChecked + ' 篇，图说引文 ' + figQuoteChecked + ' 篇');
if (claimHints) info('上面「待核」不算失败：标题数量词与清单条数只是弱信号，看一眼即可');

/* 4. embed 文件四处存在且一致 */
section('4. embed 文件');
const embeds = walk(path.join(MINTS[0], 'embed'));
ok('嵌入文件数：' + embeds.length + ' 个（含子目录）');
embedRefs.forEach(function (r) {
  const rel = r.embed.replace(/^embed\//, '');
  if (!embeds.includes(rel)) bad(r.file + '：embed 引用 ' + r.embed + ' 在 content/embed/ 不存在');
});
// 正文里的 png 插图也必须真实存在（build-blog.js 会改写为 ../embed/...）
allMdFiles.forEach(function (f) {
  const body = parseMeta(path.join(MINTS[0], f)).body;
  const imgs = body.match(/\]\(\s*embed\/[^)]+\.(png|jpe?g|gif|webp|svg)\s*\)/g) || [];
  imgs.forEach(function (raw) {
    const rel = raw.replace(/^.*?\(\s*embed\//, '').replace(/\s*\)$/, '');
    if (!embeds.includes(rel)) bad(f + '：插图 ' + rel + ' 不存在');
  });
});
ok('embed 引用与正文插图路径检查完成');
MINTS.forEach(function (dir, idx) {
  const label = idx < 2 ? '仓库/' + path.basename(dir) : '工作区/' + path.basename(dir);
  const es = walk(path.join(dir, 'embed'));
  if (es.length !== embeds.length) bad(label + ' embed 数 ' + es.length + ' ≠ ' + embeds.length);
  let diff = es.filter(function (e) { return md5(path.join(dir, 'embed', e)) !== md5(path.join(MINTS[0], 'embed', e)); });
  if (diff.length) bad(label + ' embed 有 ' + diff.length + ' 个不一致：' + diff.slice(0, 3).join('、'));
  else ok(label + ' embed 全一致');
});
const distEmb = walk(path.join(ROOT, 'dist', 'embed'));
if (distEmb.length !== embeds.length) bad('dist/embed 数 ' + distEmb.length + ' ≠ content/embed 数 ' + embeds.length);
else {
  const diff = embeds.filter(function (e) {
    return md5(path.join(ROOT, 'dist', 'embed', e)) !== md5(path.join(MINTS[0], 'embed', e));
  });
  if (diff.length) bad('dist/embed 有 ' + diff.length + ' 个与源不一致：' + diff.slice(0, 3).join('、'));
  else ok('dist/embed 与源全一致');
}

/* 4c. 正文图卡：图说段落有没有真的并进图卡 */
section('4c. 正文图卡');
const dpostFiles = list(path.join(ROOT, 'dist', 'posts'), '.html');
let carded = 0;
const stuck = [];
dpostFiles.forEach(function (f) {
  const s = fs.readFileSync(path.join(ROOT, 'dist', 'posts', f), 'utf8');
  const cards = (s.match(/<figure class="fig-inline"/g) || []).length;
  const ifr = (s.match(/<figure class="embed-figure"/g) || []).length;
  const left = (s.match(/<p>（见图\s*\d/g) || []).length;
  if (cards) {
    carded++;
    if (ifr) bad(f + ' 同时存在图卡与整页嵌入，正文会重复');
    else if (left) bad(f + ' 已内联 ' + cards + ' 张，仍有 ' + left + ' 段图说留在正文');
    // 放大弹窗从页面内嵌的图解文档和图目录取内容，缺了就会掉回相对路径（预览面板里 404）
    ['fig-doc', 'fig-list'].forEach(function (id) {
      const at = s.indexOf('id="' + id + '"');
      if (at === -1) { bad(f + ' 有图卡但缺 ' + id + '（放大弹窗会失效）'); return; }
      const from = s.indexOf('>', at) + 1;
      const to = s.indexOf('</scr' + 'ipt>', from);
      try { JSON.parse(s.slice(from, to)); }
      catch (e) { bad(f + ' ' + id + ' 不是合法 JSON：' + e.message.slice(0, 60)); }
    });
  } else if (left) {
    stuck.push(f);
  }
});
if (stuck.length) note(stuck.length + ' 篇有图说但未内联（核对「见图 N」编号与图解章节是否对得上）：' + stuck.slice(0, 3).join('、'));
ok('正文图卡检查完成（' + carded + ' 篇已内联）');

/* 4b. 出处权威性：扫「出处 / 参考资料 / 参考出处」章节的 URL 与文字 */
section('4b. 出处权威性');
function sourceSection(body) {
  const lines = body.split(/\r?\n/);
  let start = -1;
  lines.forEach(function (l, i) {
    // 允许「## 十二、权威出处」「## 3. 参考资料」这类带序号前缀的标题
    if (start < 0 && /^#{1,4}\s*(?:[一二三四五六七八九十百0-9]+[、.．]\s*)?(?:权威出处|参考出处|参考资料|参考与出处|出处|参考)\s*$/.test(l.trim())) start = i;
  });
  if (start < 0) return '';
  // 从出处标题到下一个同级或更高级标题为止
  const level = (lines[start].match(/^(#+)/) || ['', ''])[1].length;
  let out = [];
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(#+)\s/);
    if (m && m[1].length <= level) break;
    out.push(lines[i]);
  }
  return out.join('\n');
}
let srcChecked = 0;
allMdFiles.forEach(function (f) {
  const body = parseMeta(path.join(MINTS[0], f)).body;
  const src = sourceSection(body);
  if (!src) return;
  const urls = src.match(/https?:\/\/[^\s)）]+/g) || [];
  // 兜底：即使一条 URL 都没有，也要按文字关键词查禁用来源（例如「7. 百度百科「核心银行系统」——…」）
  src.split(/\r?\n/).forEach(function (line) {
    const name = bannedInText(line);
    if (name) bad(f + '：出处文字引用了不可靠的「' + name + '」（文字兜底）→ ' + line.trim().slice(0, 70));
  });
  if (!urls.length) { note(f + '：「出处」章节没有可识别的 URL，人工确认来源是否充分'); return; }
  urls.forEach(function (u) {
    const host = hostOf(u);
    if (!host) return;
    srcChecked++;
    const hitAllow = ALLOW.filter(function (a) { return host === a[0]; })[0];
    if (hitAllow) { info(f + '：' + hitAllow[1] + '（白名单，官方账号）→ ' + host); return; }
    const bannedName = bannedByHost(host);
    if (bannedName) { bad(f + '：出处引用了不可靠的「' + bannedName + '」→ ' + host); return; }
    const hitGrey = GREY.filter(function (g) { return host.indexOf(g[0]) >= 0; })[0];
    if (hitGrey) note(f + '：出处引用「' + hitGrey[1] + '」→ ' + host + '（确认是官方账号，否则替换）');
  });
});
if (srcChecked) ok('出处域名检查完成，共 ' + srcChecked + ' 条 URL');
else note('没有文章含「出处」章节 URL，检查未生效');

/* 5. dist 产物与 slug 对应 */
section('5. dist 产物');
const posts = list(path.join(ROOT, 'dist', 'posts'), '.html');
if (posts.length !== expectedSlugs.length) bad('dist/posts 数 ' + posts.length + ' ≠ 文章数 ' + expectedSlugs.length);
else ok('dist/posts 数正确：' + posts.length);
const postSet = new Set(posts.map(function (f) { return f.replace(/\.html$/, ''); }));
expectedSlugs.forEach(function (s) {
  if (!postSet.has(s)) bad('缺少 dist/posts/' + s + '.html（slug 由 date+title 决定，改标题会断链）');
});
const expectedSet = new Set(expectedSlugs);
posts.forEach(function (f) {
  const s = f.replace(/\.html$/, '');
  if (!expectedSet.has(s)) note('孤儿文章页 dist/posts/' + f + '（无对应 md，可能是删文后残留）');
});
['index.html', 'search-index.json'].forEach(function (f) {
  const p = path.join(ROOT, 'dist', f);
  if (!fs.existsSync(p) || fs.statSync(p).size < 100) bad('dist/' + f + ' 缺失或过小');
  else ok('dist/' + f + ' 存在（' + Math.round(fs.statSync(p).size / 1024) + 'KB）');
});

/* 6. 废弃分类残留（改名后 index/post/搜索索引不能留旧名） */
section('6. 分类名残留');
function readDist(f) {
  try { return fs.readFileSync(path.join(ROOT, 'dist', f), 'utf8'); } catch (e) { return ''; }
}
const indexHtml = readDist('index.html');
const searchJson = readDist('search-index.json');
known.forEach(function (n) {
  if (indexHtml.indexOf(n) < 0) bad('首页 index.html 缺少分类「' + n + '」');
});
ok('首页分类名检查完成');
// 常见旧分类名：如果它们曾出现在索引里但现在不在登记表，提示残留
const legacyNames = ['agent开发'];
legacyNames.filter(function (n) { return !known.has(n); }).forEach(function (n) {
  if (indexHtml.indexOf(n) >= 0 || searchJson.indexOf(n) >= 0) bad('检测到废弃分类「' + n + '」残留（需重建 dist）');
});
ok('废弃分类残留检查完成');

/* 7. 工作区 dist 一致性（可选） */
if (WORKSPACE) {
  section('7. 工作区 dist 一致性');
  const wd = path.join(WORKSPACE, 'dist');
  const wPosts = list(path.join(wd, 'posts'), '.html');
  if (wPosts.length !== posts.length) bad('工作区 dist/posts ' + wPosts.length + ' ≠ 仓库 ' + posts.length);
  let d = [];
  posts.forEach(function (f) {
    if (md5(path.join(wd, 'posts', f)) !== md5(path.join(ROOT, 'dist', 'posts', f))) d.push(f);
  });
  if (d.length) bad('工作区 dist/posts 有 ' + d.length + ' 个不一致：' + d.slice(0, 3).join('、'));
  else ok('工作区 dist/posts 全一致');
  ['index.html', 'search-index.json'].forEach(function (f) {
    if (md5(path.join(wd, f)) !== md5(path.join(ROOT, 'dist', f))) bad('工作区 dist/' + f + ' 与仓库不一致');
  });
  ok('工作区 dist 索引检查完成');
}

/* 总结 */
console.log('\n' + '='.repeat(48));
console.log('PASS ' + pass + '  FAIL ' + fail + '  WARN ' + warn);
if (fail) {
  console.log('结果：不通过。修完所有 FAIL 再报告「完成」。');
  process.exit(1);
} else {
  console.log('结果：全部通过。');
  process.exit(0);
}
