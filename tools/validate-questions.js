// 题库校验：确保格式正确、答案在选项内、解析六段齐全、考点存在。
import { loadTaxonomy, loadQuestions, listShardFiles, readManifest } from "../src/content.js";

// 解析必填的段落。taxonomy.json 里可用 analysisKeys 覆盖（AZ-400 只有 whyChosen）
const DEFAULT_ANALYSIS_KEYS = ["requirement", "framework", "whyChosen", "whyNotOthers", "mnemonic", "extension"];
const TYPES = ["single", "multi", "scenario"];

export function validateQuestions(questions, tax) {
  const errors = [];
  const warnings = [];
  const ids = new Set();
  const pointCounts = new Map();

  for (const q of questions) {
    const where = `[${q.id || "无id"}]`;
    if (!q.id) errors.push(`${where} 缺少 id`);
    if (ids.has(q.id)) errors.push(`${where} id 重复`);
    ids.add(q.id);

    if (!TYPES.includes(q.type)) errors.push(`${where} type 非法: ${q.type}`);
    if (!tax._domains.has(q.domain)) errors.push(`${where} domain 不存在: ${q.domain}`);
    if (!tax._points.has(q.point)) errors.push(`${where} point 不存在于分类: ${q.point}`);
    else pointCounts.set(q.point, (pointCounts.get(q.point) || 0) + 1);

    if (!Array.isArray(q.options) || q.options.length < 2) errors.push(`${where} 选项不足`);
    const optIds = new Set((q.options || []).map((o) => o.id));
    if (optIds.size !== (q.options || []).length) errors.push(`${where} 选项 id 重复`);

    if (!Array.isArray(q.answer) || q.answer.length === 0) {
      errors.push(`${where} 缺少答案`);
    } else {
      for (const a of q.answer) if (!optIds.has(a)) errors.push(`${where} 答案 ${a} 不在选项内`);
      if ((q.type === "single" || q.type === "scenario") && q.answer.length !== 1) {
        errors.push(`${where} 单选/场景题必须恰好 1 个答案`);
      }
      if (q.type === "multi" && q.answer.length < 2) {
        warnings.push(`${where} 多选题答案只有 ${q.answer.length} 个`);
      }
    }

    if (!q.analysis) errors.push(`${where} 缺少 analysis`);
    else for (const k of tax.analysisKeys || DEFAULT_ANALYSIS_KEYS) {
      if (!q.analysis[k] || String(q.analysis[k]).trim().length < 4) {
        errors.push(`${where} 解析缺字段或过短: analysis.${k}`);
      }
    }

    if (!Array.isArray(q.services) || q.services.length === 0) warnings.push(`${where} 无关联服务`);
    if (!Array.isArray(q.learn) || q.learn.length === 0) warnings.push(`${where} 无 Microsoft Learn 参考`);
    else for (const l of q.learn) if (!/^https:\/\/learn\.microsoft\.com\//.test(l)) {
      warnings.push(`${where} Learn 链接非官方: ${l}`);
    }
    if (!q.stem || q.stem.length < 8) errors.push(`${where} 题干过短`);
  }

  return { errors, warnings, pointCounts, ids };
}

export function coverageReport(tax, pointCounts, target = 8) {
  const rows = [];
  for (const d of tax.domains) {
    for (const sa of d.subareas) {
      for (const p of sa.points) {
        const n = pointCounts.get(p.id) || 0;
        rows.push({ domain: d.id, point: p.id, name: p.name, count: n, ok: n >= target });
      }
    }
  }
  return rows;
}

// 直接运行时执行校验并打印报告
if (import.meta.url === `file://${process.argv[1].replace(/\\/g, "/")}` || process.argv[1].endsWith("validate-questions.js")) {
  const tax = loadTaxonomy();
  const questions = loadQuestions();
  const { errors, warnings, pointCounts } = validateQuestions(questions, tax);
  const rows = coverageReport(tax, pointCounts);

  console.log(`\n题库总数: ${questions.length}`);
  console.log(`校验错误: ${errors.length}  警告: ${warnings.length}`);
  console.log(`覆盖考点: ${rows.filter((r) => r.count > 0).length}/${rows.length}  (目标: 每考点 ≥8 题)`);
  const below = rows.filter((r) => !r.ok);
  if (below.length) {
    console.log(`\n未达 8 题的考点 (${below.length}):`);
    for (const r of below) console.log(`  - ${r.point}  当前 ${r.count}  < ${8}`);
  }
  // 网页按 data/questions/index.json 加载题库，清单漏写的分片在网页上看不到
  const shards = listShardFiles();
  const manifest = readManifest();
  if (JSON.stringify(shards) !== JSON.stringify(manifest)) {
    errors.push(`题库清单 data/questions/index.json 与实际分片不一致，请运行 npm run manifest`);
  }
  if (errors.length) {
    console.log("\n错误明细:");
    for (const e of errors) console.log("  ✗ " + e);
  }
  if (warnings.length && process.argv.includes("--verbose")) {
    console.log("\n警告明细:");
    for (const w of warnings) console.log("  ! " + w);
  }
  console.log("");
  process.exit(errors.length ? 1 : 0);
}
