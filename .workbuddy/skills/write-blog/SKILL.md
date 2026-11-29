---
name: write-blog
description: 在本博客仓库写新文章、改文章、改分类或重建站点时使用。加载后自动按仓库规范走：先读 AGENTS.md 与 WRITING.md、对齐五步大纲、同步四处、重建并自检。触发词：写篇文章、写博客、新文章、改文章、改分类、重建站点、发布文章。
---

# 写博客

本 skill 是**入口**，规矩本身在仓库文件里。换设备、换 AI 工具时，AGENTS.md 和 WRITING.md 会随 clone 一起到位，不需要额外安装。

## 强制流程

1. **先读仓库根目录的 `AGENTS.md` 和 `WRITING.md`**，再看三篇范文（RAG / Skill / MCP）。不要凭记忆写，也不要自创格式。
2. **跑 `node check-blog.js`** 确认仓库当前全 PASS。
3. **先对齐大纲**：把五步主线（痛点 → 一句话直觉 → 骨架 → 对比划界 → 失败模式）讲给用户听，等用户点头。
4. **写正文**：按 WRITING.md 的 front matter 规格、图解规格、三条硬规矩写。新文章同一天要填 `time: HH:mm`。
5. **同步四处**：`content/`、`new_ai_blog/`（本仓库）以及工作区同名两个目录，md5 一致。
6. **重建**：整目录删 `dist/` 再 `node build-blog.js`（不能只删 `dist/posts`）。
7. **自检**：`node check-blog.js --workspace <工作区路径>` 必须全 PASS；有浏览器再截图确认。
8. **审一遍**：`node audit-post.js content/<文章>.md` 抽待核清单，`[!]` 项逐条抓一手原文核（换新会话，别带写作时的辩解）。审只报不改，走 `review-post` skill。
9. **报告后等待**：只有用户明确说「提交推送」才 `git push origin main`。

## 红线

- 分类拿不准就问用户；新增分类必须先问，登记在 `content/categories.json` 末尾，颜色永不重算。
- 出处权威性是硬约束：可编辑百科（百度/搜狗/360百科）和 UGC 平台（知乎/CSDN/博客园/简书/人人文库）命中即 FAIL；微信公众号/Medium 等标 WARN 且须确认官方账号。check-blog.js 会逐条查域名，别靠记忆。
- 每篇必须有 SVG 图解 + 每段「怎么看」+ 术语小抄。
- 改标题 = 改 URL（slug 由 date + title 决定），要提醒用户旧链接问题。
