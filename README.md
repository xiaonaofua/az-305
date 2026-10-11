# AZ-305 备考学习应用

一个供单人本地使用的 Web 应用，围绕 **AZ-305（Designing Microsoft Azure Infrastructure Solutions）** 备考，
每天刷 5 题、自动发现软肋、并按要求偏向补弱，同时用六段式解析讲清「为什么这样设计」。

> **原创声明**：本应用所有题目均依据 Microsoft Learn 官方 AZ-305 技能清单（Study guide）
> **原创编写**，不含任何真实考试原题或 brain dump。请**不要**把公司机密、客户资料粘贴进本应用。

---

## 1. 技术选型与理由

| 项 | 选择 | 理由 |
|---|---|---|
| 运行形态 | 本地 Web 应用，`npm start` 一键启动 | 无需账号/云服务，浏览器即用，手机和电脑都能访问 |
| 后端 | Node.js 内置 `node:http`，**零第三方依赖** | 无需 `npm install`，Windows 免原生编译，离线可用 |
| 数据存储 | 本地 **JSON** 文件（`data/progress.json`） | 单用户数据量小；备份=复制文件；避免 SQLite 原生编译问题。若需 SQLite 可替换 `src/store.js` |
| 前端 | 原生 HTML/CSS/JS，响应式 | 简洁、无构建步骤；中文界面，题干/选项可中英切换（术语保留英文） |
| 考点分类 | `data/taxonomy.json`，可编辑 | 严格按官方 Study guide 建树，官方更新时改配置即可，不动代码 |

**环境**：Node.js ≥ 18（本机为 v22）。无需联网即可使用（题目与解析已内置在本地文件）。

---

## 2. 快速开始

```powershell
# 在项目目录下
npm start
# 或不装 npm 脚本，直接:
node server.js
```

然后浏览器打开 <http://localhost:3210>（默认端口为 3210）。

端口被占用时换一个：

```powershell
$env:PORT=4000; node server.js
```

其他命令：

```powershell
npm test          # 运行选题/间隔重复/软肋评分等单元测试
npm run validate  # 校验题库格式 + 各考点覆盖情况
npm run simulate  # 模拟 7 天作答，验证仪表盘能识别软肋（会先备份进度）
npm run extend    # 查看还需补题的考点

npm run stop               # 停止监听 3210 的服务（隐藏启动后用它停服）
npm run autostart:install  # 安装「登录自动启动」（见第 6 节）
npm run autostart:uninstall # 卸载「登录自动启动」
```

---

## 3. 目录结构

```
server.js               本地 HTTP 服务 + REST API（零依赖）
src/
  algorithms.js         核心算法：每日选题 / 间隔重复 / 软肋评分 / 掌握度 / 趋势
  content.js            加载 taxonomy.json、题库分片、对比卡
  store.js              进度持久化（原子写入 progress.json）
  design-scenarios.js   设计推演场景（不给选项）
data/
  taxonomy.json         官方考点树（4 领域 / 49 考点，权重来自官方）
  questions/            题库分片（每文件一个 JSON 数组，自动合并）
  charts.json           知识图表：4 个领域的决策树/流程图内容
  compare-cards.json    选型对比卡数据（后端保留，前端入口已移除）
  progress.json         你的学习进度（自动生成，已 gitignore）
public/                 前端（index.html / app.js / styles.css）
scripts/                启动与自启脚本（见第 6 节）
tools/
  validate-questions.js 题库校验 + 覆盖报告
  extend-questions.js   批量扩充题库（先校验后写入）
  simulate.js           7 天模拟数据 + 软肋识别验证
test/                   单元测试（node:test）
```

---

## 4. 功能对照

界面精简为 **3 个标签**：`做题` / `知识图表` / `错题本`。

- **做题（主页）**：每天一套 5 题，选题配比 ≈ **60% 软肋考点 + 20% 到期复习错题 + 20% 新考点**。
  页面顶部有**最显眼的复习进度条**（已练考点 / 49，以及已掌握、总正确率、今日进度）。
  提交作答后**原地替换该题卡片**（正误、正确答案、**六段式解析**：真正需求 / 五支柱取舍 /
  为什么选它 / 为什么不选其他 / 设计口诀 / 延伸思考，并可记录自信度与用时），不打断滚动。
  做完标记完成；「再来 5 题」作加练（自动避开已答过的题）。
- **知识图表**：按 **4 个领域**给出**决策树 / 流程图**（问题 → 分支 → 结论），
  每个领域一张大图覆盖该领域全部考点，用于快速建立「看到需求选什么」的判断路径。
- **错题本**：列出**完整题干 + 全部选项**；展开答案时正确项标绿、你选错的标红，
  并显示「正确答案 / 你选过」，再给出六段式解析。可按领域筛选。

### 算法要点（`src/algorithms.js`，均有单元测试）

- **间隔重复**：答错重置为 1 天，连续答对按 `1 → 3 → 7 → 14 → 30` 天递增；
  到期且上次答错的题会重新进入「复习」配额。
- **软肋评分**：`正确率低 + 高自信却答错（概念误解）+ 反复答错`，再乘以样本量可信度。
  高自信答错权重最高——它通常代表「以为懂但理解有偏差」。
- **每日选题**：软肋配额从软肋分最高的考点开始、先每个考点各取 1 题（分散），
  再取到期错题、最后取新考点，兜底补足；相同输入可复现（带种子）。

---

## 5. 备份与重置学习数据

- **备份**：复制 `data/progress.json` 即可（这就是你全部的学习记录）。
- **重置**：删除 `data/progress.json`，或在应用内 `POST /api/reset`。
- `npm run simulate` 会先自动备份现有进度到 `data/progress.backup-<时间>.json`。

---

## 6. 登录自动启动（后台隐藏运行）

登录 Windows 后自动在后台（**无窗口**）启动本地服务并打开浏览器，免管理员权限、仅影响当前用户。

```powershell
npm run autostart:install    # 安装：把 az305-study.vbs 写入当前用户的「启动」文件夹
npm run stop                 # 需要时停止 3210 端口的服务
npm run autostart:uninstall  # 卸载：从「启动」文件夹移除，不再自启
```

- 启动链：`启动\az305-study.vbs`（隐藏运行）→ `scripts\run-server.cmd`（`PORT=3210` + `node server.js`）→ 自动打开 <http://localhost:3210>。
- 日志写入项目根目录 `server.log`（已 gitignore）。
- `scripts\start-server.vbs` 是模板，安装脚本会把当前项目路径填入后复制到「启动」文件夹。

---

## 7. 扩充题库

题库按分片放在 `data/questions/*.json`，服务启动时自动合并。新增题目：

1. 按 `data/questions/domain1.json` 的字段格式，把新题写成一个 **JSON 数组**。
   每题字段：`id, domain, point, type, difficulty, stem, stemEn, options[], answer[], analysis{6 段}, services[], learn[]`。
2. 运行校验并写入：
   ```powershell
   node tools/extend-questions.js my-new-questions.json
   ```
   校验项：答案必须在选项内、解析六段齐全、考点存在于 `taxonomy.json`、id 不重复。
   **任一条不通过则整批不写入**，保证题库始终有效。
3. 查看还差哪些考点：`node tools/extend-questions.js --report`（目标：每考点 8 题）。

---

## 8. 关于不确定内容的标注

解析中凡涉及**具体数值/限制/SKU 能力**且无法 100% 确定者，均以
`待核对：… 以官方文档为准` 标注，并附对应 Microsoft Learn 链接位置。
请在刷题时以官方文档为准。

---

## 9. 免责声明

- 本应用与 Microsoft 无关联；AZ-305、Microsoft Azure 等为 Microsoft 的商标。
- 所有题目与解析为**学习用途的原创材料**，可能与你实际遇到的考试题目不同。
- 题目中出现的架构建议仅供参考，落地前请结合官方文档与自身合规要求评估。
