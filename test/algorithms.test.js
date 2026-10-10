import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  daysBetween,
  questionReviewState,
  isDue,
  isDueWrong,
  computePointStats,
  pointWeakness,
  rankWeaknesses,
  masteryLevel,
  trend,
  selectDailyQuestions,
  targetMix,
  errorBook,
  MASTERY
} from "../src/algorithms.js";

// ---------- 日期 ----------
test("addDays / daysBetween 基本正确", () => {
  assert.equal(addDays("2026-10-10", 1), "2026-10-11");
  assert.equal(addDays("2026-10-10", -1), "2026-10-09");
  assert.equal(daysBetween("2026-10-10", "2026-10-13"), 3);
  assert.equal(daysBetween("2026-10-13", "2026-10-10"), -3);
});

// ---------- 间隔重复 ----------
test("间隔重复：答错重置为 1 天，连续答对按 1/3/7/14/30 递增", () => {
  const wrong = questionReviewState([{ date: "2026-10-10", correct: false }]);
  assert.equal(wrong.intervalIndex, 0);
  assert.equal(wrong.dueDate, "2026-10-11"); // +1

  const c1 = questionReviewState([{ date: "2026-10-01", correct: true }]);
  assert.equal(c1.intervalIndex, 1);
  assert.equal(c1.dueDate, "2026-10-04"); // +3

  const c2 = questionReviewState([
    { date: "2026-10-01", correct: true },
    { date: "2026-10-04", correct: true }
  ]);
  assert.equal(c2.intervalIndex, 2);
  assert.equal(c2.dueDate, "2026-10-11"); // +7
});

test("到期判断：昨天答错的题今天到期；今天答对的不到期", () => {
  const wrongYesterday = [{ date: "2026-10-09", correct: false }];
  assert.equal(isDue(wrongYesterday, "2026-10-10"), true);
  assert.equal(isDueWrong(wrongYesterday, "2026-10-10"), true);

  const correctToday = [{ date: "2026-10-10", correct: true }];
  assert.equal(isDue(correctToday, "2026-10-10"), false); // +3 天后
  assert.equal(isDueWrong(correctToday, "2026-10-10"), false);
});

test("到期错题：最近一次答对后不再按错题复习", () => {
  const attempts = [
    { date: "2026-10-01", correct: false },
    { date: "2026-10-02", correct: true }
  ];
  // 最近一次答对 → intervalIndex=1 → due 10-05，且 lastCorrect=true
  assert.equal(isDueWrong(attempts, "2026-10-10"), false);
});

// ---------- 软肋评分 ----------
function hist(entries) {
  return entries.map((e, i) => ({
    questionId: e.q || "Q" + i,
    point: e.point,
    domain: e.domain || "d1",
    date: e.date || "2026-10-10",
    ts: e.ts || i,
    correct: e.correct,
    confidence: e.confidence || "sure",
    timeMs: e.timeMs || 30000,
    services: e.services || []
  }));
}

test("软肋评分：高自信却答错 明显高于 低自信答错", () => {
  const h = hist([
    { point: "d1.p1", correct: false, confidence: "sure" },
    { point: "d1.p2", correct: false, confidence: "guess" }
  ]);
  const stats = computePointStats(h);
  const s1 = pointWeakness(stats.get("d1.p1"));
  const s2 = pointWeakness(stats.get("d1.p2"));
  assert.ok(s1 > s2, `高自信答错(${s1}) 应 > 低自信答错(${s2})`);
});

test("软肋评分：未练过的考点为 0；反复答错累加", () => {
  const none = computePointStats([]);
  assert.equal(pointWeakness(none.get("nope")), 0);

  const h = hist([
    { point: "d1.p1", correct: false, date: "2026-10-01", ts: 1 },
    { point: "d1.p1", correct: false, date: "2026-10-02", ts: 2 },
    { point: "d1.p1", correct: false, date: "2026-10-03", ts: 3 }
  ]);
  const stats = computePointStats(h);
  const s = stats.get("d1.p1");
  assert.equal(s.repeatWrong, 2); // 第2、3次都算反复错
  assert.ok(pointWeakness(s) > 0);
});

test("rankWeaknesses 按软肋分降序，且排除未练过的考点", () => {
  const h = hist([
    { point: "d1.weak", correct: false, confidence: "sure", ts: 1 },
    { point: "d1.weak", correct: false, confidence: "sure", date: "2026-10-02", ts: 2 },
    { point: "d1.ok", correct: true, confidence: "sure", ts: 3 },
    { point: "d1.ok", correct: true, confidence: "sure", ts: 4 }
  ]);
  const r = rankWeaknesses(h);
  assert.equal(r[0].point, "d1.weak");
  assert.ok(!r.find((x) => x.point === "d1.newpoint"));
});

// ---------- 掌握度 ----------
test("掌握度阈值", () => {
  assert.equal(masteryLevel(undefined), MASTERY.UNSEEN);
  assert.equal(masteryLevel({ attempts: 2, accuracy: 0.4 }), MASTERY.WEAK);
  assert.equal(masteryLevel({ attempts: 5, accuracy: 0.7 }), MASTERY.FAIR);
  assert.equal(masteryLevel({ attempts: 5, accuracy: 0.9 }), MASTERY.PROFICIENT);
});

// ---------- 趋势 ----------
test("趋势：返回指定天数且默认天正确率", () => {
  const h = hist([
    { point: "d1.p1", correct: true, date: "2026-10-10", ts: 1 },
    { point: "d1.p1", correct: false, date: "2026-10-10", ts: 2 },
    { point: "d1.p1", correct: true, date: "2026-10-08", ts: 3 }
  ]);
  const t = trend(h, 7, "2026-10-10");
  assert.equal(t.length, 7);
  assert.equal(t[6].date, "2026-10-10");
  assert.equal(t[6].attempts, 2);
  assert.equal(t[6].accuracy, 0.5);
  assert.equal(t[5].attempts, 0);
  assert.equal(t[5].accuracy, null);
});

// ---------- 每日选题 ----------
function makeQuestions() {
  // 3 个考点各 10 题，共 30 题
  const qs = [];
  const points = ["d1.p1", "d1.p2", "d4.p1"];
  points.forEach((p, pi) => {
    for (let i = 0; i < 10; i++) {
      qs.push({ id: `${p}-q${i}`, point: p, domain: p.split(".")[0], services: [] });
    }
  });
  return qs;
}

test("targetMix：5 题 => 3 软肋 + 1 到期 + 1 新", () => {
  assert.deepEqual(targetMix(5), { weakness: 3, review: 1, fresh: 1 });
});

test("selectDailyQuestions：返回 5 道不重复的题", () => {
  const questions = makeQuestions();
  const h = hist([
    { point: "d1.p1", correct: false, confidence: "sure", q: "d1.p1-q0", ts: 1 },
    { point: "d1.p1", correct: false, confidence: "sure", q: "d1.p1-q1", date: "2026-10-09", ts: 2 },
    { point: "d1.p2", correct: true, q: "d1.p2-q0", ts: 3 }
  ]);
  const sel = selectDailyQuestions({ questions, history: h, todayKey: "2026-10-10", count: 5, seed: "2026-10-10" });
  assert.equal(sel.length, 5);
  assert.equal(new Set(sel.map((q) => q.id)).size, 5);
});

test("selectDailyQuestions：软肋考点占比最高", () => {
  const questions = makeQuestions();
  // 让 d1.p1 成为明显软肋
  const h = hist([
    { point: "d1.p1", correct: false, confidence: "sure", q: "d1.p1-q0", ts: 1 },
    { point: "d1.p1", correct: false, confidence: "sure", q: "d1.p1-q1", date: "2026-10-09", ts: 2 },
    { point: "d1.p1", correct: false, confidence: "sure", q: "d1.p1-q2", date: "2026-10-08", ts: 3 },
    { point: "d1.p2", correct: true, q: "d1.p2-q0", ts: 4 }
  ]);
  const sel = selectDailyQuestions({ questions, history: h, todayKey: "2026-10-10", count: 5, seed: "x" });
  const weakCount = sel.filter((q) => q.point === "d1.p1").length;
  assert.ok(weakCount >= 3, `软肋考点题数 ${weakCount} 应 >= 3`);
});

test("selectDailyQuestions：无历史时包含新考点且确定性可复现", () => {
  const questions = makeQuestions();
  const a = selectDailyQuestions({ questions, history: [], todayKey: "2026-10-10", count: 5, seed: "s1" });
  const b = selectDailyQuestions({ questions, history: [], todayKey: "2026-10-10", count: 5, seed: "s1" });
  assert.deepEqual(a.map((q) => q.id), b.map((q) => q.id));
  assert.equal(a.length, 5);
});

test("selectDailyQuestions：excludeIds 用于“再来 5 题”避免重复", () => {
  const questions = makeQuestions();
  const first = selectDailyQuestions({ questions, history: [], todayKey: "2026-10-10", count: 5, seed: "s1" });
  const second = selectDailyQuestions({
    questions,
    history: [],
    todayKey: "2026-10-10",
    count: 5,
    seed: "s2",
    excludeIds: first.map((q) => q.id)
  });
  for (const q of second) assert.ok(!first.find((f) => f.id === q.id));
});

test("selectDailyQuestions：到期错题会再次出现", () => {
  const questions = makeQuestions();
  const h = hist([
    { point: "d1.p1", correct: false, q: "d1.p1-q5", date: "2026-10-09", ts: 1 }
  ]);
  const sel = selectDailyQuestions({ questions, history: h, todayKey: "2026-10-10", count: 5, seed: "z" });
  assert.ok(sel.find((q) => q.id === "d1.p1-q5"), "昨天答错的题应再次出现");
});

// ---------- 错题本 ----------
test("错题本：默认只列未解决的错题，可按考点筛选", () => {
  const questions = makeQuestions();
  const h = hist([
    { point: "d1.p1", correct: false, q: "d1.p1-q0", ts: 1, date: "2026-10-08" },
    { point: "d1.p1", correct: true, q: "d1.p1-q1", ts: 2, date: "2026-10-09" }, // 已解决
    { point: "d1.p2", correct: false, q: "d1.p2-q0", ts: 3, date: "2026-10-09" }
  ]);
  const all = errorBook(h, questions);
  assert.equal(all.length, 2); // q0 与 d1.p2-q0，q1 已解决
  const onlyP2 = errorBook(h, questions, { point: "d1.p2" });
  assert.equal(onlyP2.length, 1);
  assert.equal(onlyP2[0].questionId, "d1.p2-q0");
});
