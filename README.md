# AZ-305 备考学习应用

一个供单人本地使用的 Web 应用，围绕 **AZ-305（Designing Microsoft Azure Infrastructure Solutions）** 备考，
每天刷 5 题、自动发现软肋、并按要求偏向补弱，同时用六段式解析讲清「为什么这样设计」。

> **原创声明**：本应用所有题目均依据 Microsoft Learn 官方 AZ-305 技能清单（Study guide）
> **原创编写**，不含任何真实考试原题或 brain dump。请**不要**把公司机密、客户资料粘贴进本应用。

---

**在线使用**：<https://xiaonaofua.github.io/az-305/>（手机、电脑浏览器直接打开，无需安装）

## 1. 技术选型与理由

| 项 | 选择 | 理由 |
|---|---|---|
| 运行形态 | **纯静态网页**，托管在 GitHub Pages | 无需服务器和账号，打开网址即用；推送到 `master` 后自动上线 |
| 构建 | **无构建步骤**，原生 HTML/CSS/JS（ES 模块） | 改完文件直接生效，在 Claude Code 网页版里也能直接修改 |
| 数据存储 | 浏览器 **localStorage** + 导出/导入 JSON | 单用户数据量小；换设备用「导出进度 / 导入进度」 |
| 题库 | `data/questions/*.json` 分片 + 清单 `index.json` | 静态网站不能列目录，网页按清单加载分片 |
| 考点分类 | `data/taxonomy.json`，可编辑 | 严格按官方 Study guide 建树，官方更新时改配置即可，不动代码 |
| 测试 | Node.js 内置 `node:test`，**零第三方依赖** | 无需 `npm install`；GitHub Actions 每次推送自动运行 |

---

## 2. 快速开始

直接打开在线地址即可。本地预览（需要 Node.js ≥ 18）：

```powershell
npm run serve     # 然后打开 http://localhost:3210
```

> 不能直接双击 `index.html`：浏览器禁止 `file://` 页面用 ES 模块和加载 JSON。

其他命令：

```powershell
npm test          # 单元测试：选题/间隔重复/软肋评分 + 各接口逻辑 + 题库清单
npm run validate  # 校验题库格式 + 各考点覆盖情况 + 清单是否一致
npm run simulate  # 在内存里模拟 7 天作答，验证能识别软肋
npm run extend    # 查看还需补题的考点；加题见第 6 节
npm run manifest  # 重新生成题库清单 data/questions/index.json
```

---

## 3. 目录结构

```
index.html / app.js / styles.css   前端（GitHub Pages 直接发布仓库根目录）
src/
  local-api.js          浏览器入口：加载题库、进度存 localStorage、导出/导入
  core.js               各“接口”的逻辑（每日选题、批改、仪表盘、错题本…），纯函数
  algorithms.js         核心算法：每日选题 / 间隔重复 / 软肋评分 / 掌握度 / 趋势
  taxonomy.js           考点分类索引
  content.js            Node 端加载题库（测试与 tools/ 使用）
  design-scenarios.js   设计推演场景（不给选项）
data/
  taxonomy.json         官方考点树（4 领域 / 49 考点，权重来自官方）
  questions/            题库分片（每文件一个 JSON 数组）+ index.json 清单
  charts.json           知识图表：4 个领域的决策树/流程图内容
  compare-cards.json    选型对比卡数据（前端入口已移除）
tools/                  校验、扩充、模拟、清单生成、本地预览
test/                   单元测试（node:test）
.github/workflows/      推送时自动运行测试和题库校验
```

前端仍以 `API("/api/...")` 的形式取数据，`src/local-api.js` 在浏览器里直接应答，
不发网络请求。原来的本地服务器（`server.js`）已移除。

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

- 进度保存在**当前浏览器**的 localStorage 里，不同浏览器、不同设备之间不共享。
- **备份 / 换设备**：点右上角「导出进度」下载 JSON 文件，在另一台设备上「导入进度」。
- 清理浏览器数据会清掉进度，清理前请先导出。

---

## 6. 扩充题库

题库按分片放在 `data/questions/*.json`，网页按清单 `data/questions/index.json` 加载。新增题目：

1. 按 `data/questions/domain1.json` 的字段格式，把新题写成一个 **JSON 数组**。
   每题字段：`id, domain, point, type, difficulty, stem, stemEn, options[], answer[], analysis{6 段}, services[], learn[]`。
2. 运行校验并写入：
   ```powershell
   node tools/extend-questions.js my-new-questions.json
   ```
   校验项：答案必须在选项内、解析六段齐全、考点存在于 `taxonomy.json`、id 不重复。
   **任一条不通过则整批不写入**，保证题库始终有效。新分片会自动登记到清单。
   手动新建分片文件时，记得运行 `npm run manifest`，否则网页上看不到这些题。
3. 查看还差哪些考点：`node tools/extend-questions.js --report`（目标：每考点 8 题）。

---

## 7. 关于不确定内容的标注

解析中凡涉及**具体数值/限制/SKU 能力**且无法 100% 确定者，均以
`待核对：… 以官方文档为准` 标注，并附对应 Microsoft Learn 链接位置。
请在刷题时以官方文档为准。

---

## 8. 免责声明

- 本应用与 Microsoft 无关联；AZ-305、Microsoft Azure 等为 Microsoft 的商标。
- 所有题目与解析为**学习用途的原创材料**，可能与你实际遇到的考试题目不同。
- 题目中出现的架构建议仅供参考，落地前请结合官方文档与自身合规要求评估。
