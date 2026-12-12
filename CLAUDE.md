# CLAUDE.md

本仓库是 AZ-305 备考学习网页，纯静态，发布在 GitHub Pages：<https://xiaonaofua.github.io/az-305/>。
推送到 `master` 后 Pages 自动更新，**没有构建步骤**。

## 规则

- 用简体中文回答、写注释和提交信息。
- 保持零依赖：不要引入 npm 包、打包工具或框架。前端是原生 ES 模块。
- 页面里的路径一律用相对路径（站点挂在 `/az-305/` 子路径下，`/xxx` 会 404）。
- 进度只存在浏览器 localStorage（键名 `az305-study.progress`）。改动进度结构时要兼容旧数据，
  并在 `src/core.js` 的 `normalizeProgress` 里补齐缺省字段。
- 提交前必须通过：`npm test`、`npm run validate`。GitHub Actions 也会在推送时运行这两项和 `npm run simulate`。

## 结构

- `index.html` / `app.js` / `styles.css`：前端。`app.js` 通过 `API("/api/...")` 取数据。
- `src/local-api.js`：浏览器入口，加载 `data/` 下的 JSON，把请求交给 `src/core.js`。
- `src/core.js`：各接口逻辑（每日选题、批改、仪表盘、错题本），纯函数，测试在 `test/core.test.js`。
- `src/algorithms.js`：选题、间隔重复、软肋评分，测试在 `test/algorithms.test.js`。
- `data/questions/*.json`：题库分片；`data/questions/index.json` 是网页加载用的清单。

## 加题

1. 字段参照 `data/questions/domain1.json`：`id, domain, point, type, difficulty, stem, stemEn,
   options[], answer[], analysis{requirement, framework, whyChosen, whyNotOthers, mnemonic, extension},
   services[], learn[]`。`point` 必须是 `data/taxonomy.json` 里的考点 id，`learn` 用 learn.microsoft.com 链接。
2. 题目必须原创，不得使用真实考试原题或 brain dump。
3. 写成 JSON 数组后运行 `node tools/extend-questions.js 新题.json`（校验通过才写入，并自动更新清单）。
   直接新建或改名分片文件时，运行 `npm run manifest`。
4. `npm run extend` 查看哪些考点还不到 8 题。
