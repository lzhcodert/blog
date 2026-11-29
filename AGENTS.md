# 博客仓库 · AI 协作入口

这是一个静态博客仓库：Markdown 在 `content/` 和 `new_ai_blog/`（两处内容必须完全一致），构建产物在 `dist/`，线上地址 <https://lzhcodert.github.io/blog/> 。

任何 AI 在本仓库里**写新文章、改文章、改分类、改构建脚本之前**，必须先做三件事：

1. **读 `WRITING.md`** —— 写作规范、五步叙事骨架、三条硬规矩、发布流程。
2. **读三篇范文** —— `content/2026-11-28-讲好RAG从大模型为什么胡说开始.md`、`content/2026-11-29-讲好Skill从长提示词的崩溃讲起.md`、`content/2026-11-29-讲好MCP从对接地狱讲起.md`。照它们的 front matter、结构、图解和「怎么看」写，不要自创格式。
3. **跑 `node check-blog.js`** —— 确认当前仓库是干净的（全 PASS）再动手；改完再跑一次，必须仍然全 PASS。

## 不可违反的硬约束

- **先对齐大纲，再动笔**：把五步主线讲给用户听，等用户点头才写正文。
- **分类按知识本质判断，不往旧抽屉里硬塞**：拿不准就问用户；新增分类前必须问。分类只在 `content/categories.json` 登记，颜色一旦分配永不重算、位置只在末尾追加。
- **出处权威性是硬约束，脚本会逐条查域名**：
  - 允许：官方产品页/文档/仓库 README、标准组织原文（The Open Group / RFC / IEEE）、论文原文、官方公告/采购公示、银行/厂商官网、GitHub API 元数据。
  - **禁止（命中即 FAIL）**：百度百科、搜狗百科、360百科、维基百科等一切可编辑百科；知乎、CSDN、博客园、简书、人人文库等 UGC 平台。
  - 灰色地带（允许但标 WARN，需确认是官方账号）：微信公众号、Medium、行业媒体。
  - 二手资料只能用于找线索，事实必须回到官方源核实。star 数、插件数等会过时的社区统计数字不写进文章。
  - 每条出处要写清「支撑了文章里的哪个事实」，不给无法核实的笼统引用。
- **每篇都要有 SVG 图解 + 每段「怎么看」+ 术语小抄**，大白话先行，术语后给。
- **写完不等于交付，要审一遍**：`node audit-post.js content/<文章>.md` 抽待核清单，`[!]` 项（出处章节找不到痕迹）逐条去抓一手原文；审只报问题不改文件，A 类硬伤清零再交付。事实核实要**在新会话里做**，别带着写作时的辩解。
- **同步四处**：`content/`、`new_ai_blog/`（本仓库）以及工作区同名的两个目录。少同步一处就是 bug。
- **只有用户明确说「提交推送」才 git push**；没说就只本地完成并报告。
- **重建站点要整目录删 `dist/` 再 build**，不能只删 `dist/posts`（会残留已废弃分类）。

## 常用命令

```sh
node check-blog.js                       # 校验（零依赖，退出码 0 = 全 PASS）
node check-blog.js --workspace <path>    # 额外比对工作区那两份是否同步
node check-blog.js --selftest            # 只跑规则回归，验证检查器本身没坏
node audit-post.js content/<文章>.md      # 抽「事实待核清单」（层 2，只给线索不下结论）
node build-blog.js                       # 用 new_ai_blog/ 构建到 dist/
MD_DIR=content node build-blog.js        # 用 content/ 构建（工作区用这条）
```

详细说明都在 `WRITING.md`。项目级 skill 在 `.workbuddy/skills/`：`write-blog` 管写，`review-post` 管审（审与改分离，只报不改）。换设备 clone 后即可用。

