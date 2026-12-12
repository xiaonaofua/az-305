// 批量扩充题库：读取一个 JSON 数组文件，逐题校验（格式/答案在选项内/解析六段齐全/考点存在），
// 校验通过后追加到 data/questions/ 下的目标分片。未通过的题原样返回，不会写入。
//
// 用法:
//   node tools/extend-questions.js <新题文件.json>                  # 追加到 data/questions/extra-<时间戳>.json
//   node tools/extend-questions.js <新题文件.json> --file domain5.json
//   node tools/extend-questions.js --report                        # 只报告各考点还差多少题（目标 8/考点）
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { loadTaxonomy, loadQuestions, DATA_DIR, writeManifest } from "../src/content.js";
import { validateQuestions, coverageReport } from "./validate-questions.js";

const args = process.argv.slice(2);
const tax = loadTaxonomy();
const TARGET = 8;

if (args.includes("--report") || args.length === 0) {
  const questions = loadQuestions();
  const { pointCounts } = validateQuestions(questions, tax);
  const rows = coverageReport(tax, pointCounts, TARGET);
  const below = rows.filter((r) => !r.ok);
  console.log(`\n当前题库: ${questions.length} 题 / ${rows.length} 个考点`);
  console.log(`目标: 每考点 ${TARGET} 题（共需 ${rows.length * TARGET} 题）`);
  console.log(`\n还需补题的考点 (${below.length}):`);
  for (const r of below) console.log(`  ${r.point.padEnd(28)} 当前 ${String(r.count).padStart(2)}  还需 ${TARGET - r.count}`);
  console.log(`\n提示: 把新题写成 JSON 数组，字段参考 data/questions/domain1.json，然后运行:`);
  console.log(`  node tools/extend-questions.js my-new-questions.json\n`);
  process.exit(0);
}

const srcFile = args[0];
if (!existsSync(srcFile)) {
  console.error(`找不到文件: ${srcFile}`);
  process.exit(1);
}

let incoming;
try {
  incoming = JSON.parse(readFileSync(srcFile, "utf8"));
} catch (e) {
  console.error(`JSON 解析失败: ${e.message}`);
  process.exit(1);
}
if (!Array.isArray(incoming)) {
  console.error("新题文件必须是 JSON 数组。");
  process.exit(1);
}

const existing = loadQuestions();
const { errors, warnings } = validateQuestions(incoming, tax);

// 只保留“单题级”通过校验的题目：逐题校验
const perQuestionErrors = new Map();
for (const q of incoming) {
  const { errors: errs } = validateQuestions([q], tax);
  if (errs.length) perQuestionErrors.set(q.id || JSON.stringify(q).slice(0, 40), errs);
}

// 额外：检查与现有题库 id 冲突
const existingIds = new Set(existing.map((q) => q.id));
const dupErrors = [];
for (const q of incoming) if (existingIds.has(q.id)) dupErrors.push(`[${q.id}] id 与现有题库冲突`);

if (perQuestionErrors.size || dupErrors.length) {
  console.error(`\n❌ 校验未通过，未写入任何题目：\n`);
  for (const [id, errs] of perQuestionErrors) for (const e of errs) console.error("  ✗ " + e);
  for (const e of dupErrors) console.error("  ✗ " + e);
  process.exit(1);
}

const fileArgIdx = args.indexOf("--file");
const outFile = fileArgIdx >= 0 ? args[fileArgIdx + 1] : `extra-${Date.now()}.json`;
const outPath = join(DATA_DIR, "questions", outFile);
let merged = [];
if (existsSync(outPath)) merged = JSON.parse(readFileSync(outPath, "utf8"));
merged = merged.concat(incoming);
writeFileSync(outPath, JSON.stringify(merged, null, 2), "utf8");
writeManifest(); // 新分片要登记到清单里，网页才会加载

console.log(`\n✅ 已写入 ${incoming.length} 题 -> data/questions/${outFile}`);
if (warnings.length) console.log(`   （含 ${warnings.length} 条提示，用 --report 查看覆盖情况）`);
const after = loadQuestions();
const { pointCounts } = validateQuestions(after, tax);
const rows = coverageReport(tax, pointCounts, TARGET);
console.log(`\n现题库总数: ${after.length} 题；未达 ${TARGET} 题的考点: ${rows.filter((r) => !r.ok).length}`);
