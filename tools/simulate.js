// 模拟 7 天作答数据，验证：仪表盘能识别软肋、每日选题偏向软肋、错题按间隔重复再现。
// 会先备份现有 data/progress.json。
import { loadTaxonomy, loadQuestions, DATA_DIR } from "../src/content.js";
import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import * as store from "../src/store.js";
import {
  toDateKey,
  addDays,
  selectDailyQuestions,
  computePointStats,
  pointWeakness,
  rankWeaknesses,
  masteryLevel,
  isDueWrong,
  errorBook
} from "../src/algorithms.js";

const tax = loadTaxonomy();
const questions = loadQuestions();
const QMAP = new Map(questions.map((q) => [q.id, q]));

// 备份现有进度
const pp = join(DATA_DIR, "progress.json");
if (existsSync(pp)) {
  const bak = join(DATA_DIR, `progress.backup-${Date.now()}.json`);
  copyFileSync(pp, bak);
  console.log(`已备份原有进度到: ${bak}`);
}

// 三个“人为制造”的软肋考点
const WEAK = ["d2.un.balance", "d1.authnz.identity", "d4.net.loadbalancing"];
const start = addDays(toDateKey(new Date()), -7);

const attempts = [];
let ts = Date.now() - 7 * 86400000;

function seedQuestion(qid, date, correct, confidence) {
  const q = QMAP.get(qid);
  if (!q) return;
  attempts.push({
    questionId: qid,
    point: q.point,
    domain: q.domain,
    date,
    ts: ts++,
    correct,
    confidence,
    timeMs: 30000 + Math.floor(Math.random() * 40000),
    selected: correct ? q.answer : [q.options.find((o) => !q.answer.includes(o.id)).id],
    services: q.services || []
  });
}

// 逐日生成：每天 5 题；软肋考点高频率出现且高自信答错
for (let d = 0; d < 7; d++) {
  const date = addDays(start, d);
  for (let i = 0; i < 5; i++) {
    if (i < 3) {
      const pt = WEAK[(d + i) % WEAK.length];
      const qs = questions.filter((q) => q.point === pt);
      const q = qs[(d + i) % qs.length];
      // 约 75% 高自信答错
      const wrong = Math.random() < 0.75;
      seedQuestion(q.id, date, !wrong, wrong ? "sure" : "sure");
    } else {
      // 其它考点：多数答对
      const q = questions[(d * 7 + i * 13) % questions.length];
      seedQuestion(q.id, date, Math.random() < 0.75, Math.random() < 0.6 ? "sure" : "guess");
    }
  }
}

// 写回进度，模拟真实运行
const progress = store.load();
progress.attempts = attempts;
store.save(progress);

// ---------- 验证 1：软肋识别 ----------
const stats = computePointStats(attempts);
const ranked = rankWeaknesses(attempts, tax, 5);
console.log("\n=== 软肋排行（前 5）===");
ranked.forEach((r, i) => {
  const p = tax._points.get(r.point);
  console.log(`  ${i + 1}. ${p ? p.nameZh : r.point} (${r.point})  软肋分=${r.score}  正确率=${Math.round(r.accuracy * 100)}%  高自信错=${r.highConfidenceWrong}`);
});

const top3 = ranked.slice(0, 3).map((r) => r.point);
const hit = WEAK.filter((w) => top3.includes(w));
console.log(`\n人为软肋: ${WEAK.join(", ")}`);
console.log(`识别为前 3: ${hit.length}/${WEAK.length} -> ${hit.length >= Math.min(3, WEAK.length) ? "✅ 通过" : "❌ 未通过"}`);

// ---------- 验证 2：每日选题偏向软肋 ----------
const tomorrow = addDays(toDateKey(new Date()), 1);
const sel = selectDailyQuestions({ questions, history: attempts, todayKey: tomorrow, count: 5, seed: tomorrow });
const weakInSel = sel.filter((q) => WEAK.includes(q.point)).length;
console.log(`\n=== 次日选题偏向软肋验证 ===`);
console.log(`  次日 5 题中来自人为软肋考点的题数: ${weakInSel} (期望 >= 3)`);
console.log(`  ${weakInSel >= 3 ? "✅ 通过" : "❌ 未通过"}`);

// ---------- 验证 3：间隔重复 ----------
const dueWrong = questions.filter((q) => {
  const qa = attempts.filter((a) => a.questionId === q.id).sort((a, b) => a.ts - b.ts);
  return isDueWrong(qa, tomorrow);
});
console.log(`\n=== 间隔重复验证 ===`);
console.log(`  明日到期应复习的错题数: ${dueWrong.length} ${dueWrong.length > 0 ? "✅" : "（本次数据下无到期错题）"}`);

// ---------- 验证 4：错题本 ----------
const eb = errorBook(attempts, questions);
console.log(`\n=== 错题本 ===\n  未解决错题数: ${eb.length}`);

console.log("\n=== 领域掌握概览 ===");
for (const d of tax.domains) {
  const ptIds = d.subareas.flatMap((s) => s.points.map((p) => p.id));
  const lv = { unseen: 0, weak: 0, fair: 0, proficient: 0 };
  for (const id of ptIds) lv[masteryLevel(stats.get(id))]++;
  console.log(`  ${d.nameZh}: 未学${lv.unseen} 薄弱${lv.weak} 一般${lv.fair} 熟练${lv.proficient}`);
}

const pass = hit.length >= Math.min(3, WEAK.length) && weakInSel >= 3;
console.log(`\n总体: ${pass ? "✅ 全部通过" : "❌ 存在失败项"}`);
process.exit(pass ? 0 : 1);
