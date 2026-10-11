// 核心算法：选题 / 间隔重复 / 软肋评分 / 掌握度 / 趋势
// 全部为纯函数，便于单元测试。无副作用、无 IO。

export const REVIEW_INTERVALS = [1, 3, 7, 14, 30]; // 天：1、3、7、14，之后 30
export const MASTERY = {
  UNSEEN: "unseen",       // 未学
  WEAK: "weak",           // 薄弱
  FAIR: "fair",           // 一般
  PROFICIENT: "proficient" // 熟练
};

// ---------- 日期工具 ----------
export function toDateKey(d) {
  const dt = d instanceof Date ? d : new Date(d);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const day = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(dateKey, days) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return toDateKey(dt);
}

export function daysBetween(aKey, bKey) {
  const a = new Date(aKey + "T00:00:00");
  const b = new Date(bKey + "T00:00:00");
  return Math.round((b - a) / 86400000);
}

// ---------- 确定性随机（可复现，便于测试） ----------
export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle(arr, seed) {
  const rnd = mulberry32(typeof seed === "string" ? hashString(seed) : seed);
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- 间隔重复 ----------
// 对单个题目的历史作答，计算其复习状态。
// attempts: [{ date, correct }]，需已按时间升序。
export function questionReviewState(attempts) {
  if (!attempts || attempts.length === 0) {
    return { attempts: 0, intervalIndex: 0, dueDate: null, lastDate: null, lastCorrect: null };
  }
  let intervalIndex = 0;
  for (const a of attempts) {
    if (a.correct) {
      intervalIndex = Math.min(intervalIndex + 1, REVIEW_INTERVALS.length - 1);
    } else {
      intervalIndex = 0;
    }
  }
  const last = attempts[attempts.length - 1];
  return {
    attempts: attempts.length,
    intervalIndex,
    dueDate: addDays(last.date, REVIEW_INTERVALS[intervalIndex]),
    lastDate: last.date,
    lastCorrect: last.correct
  };
}

// 该题今天是否到期需要复习
export function isDue(attempts, todayKey) {
  const st = questionReviewState(attempts);
  if (!st.dueDate) return false;
  return daysBetween(st.dueDate, todayKey) >= 0;
}

// 到期复习的错题：到期 且 最近一次答错
export function isDueWrong(attempts, todayKey) {
  const st = questionReviewState(attempts);
  if (!st.dueDate) return false;
  return st.lastCorrect === false && daysBetween(st.dueDate, todayKey) >= 0;
}

// ---------- 软肋统计 ----------
// 按考点聚合历史，返回 pointId -> stats
export function computePointStats(history) {
  const map = new Map();
  for (const h of history) {
    if (!map.has(h.point)) {
      map.set(h.point, {
        point: h.point,
        domain: h.domain,
        attempts: 0,
        correct: 0,
        totalTimeMs: 0,
        highConfidenceWrong: 0, // 有把握却答错 → 概念误解
        repeatWrong: 0,         // 连续答错（含中断后再次答错）
        consecutiveWrong: 0,
        maxConsecutiveWrong: 0,
        lastWrong: false,
        byService: {}
      });
    }
    const s = map.get(h.point);
    s.attempts += 1;
    s.totalTimeMs += h.timeMs || 0;
    if (h.correct) {
      s.correct += 1;
      s.consecutiveWrong = 0;
    } else {
      if (h.confidence === "sure") s.highConfidenceWrong += 1;
      s.consecutiveWrong += 1;
      if (s.lastWrong) s.repeatWrong += 1; // 上一次也错 → 反复错
      s.maxConsecutiveWrong = Math.max(s.maxConsecutiveWrong, s.consecutiveWrong);
    }
    s.lastWrong = !h.correct;
    for (const svc of h.services || []) {
      s.byService[svc] = s.byService[svc] || { attempts: 0, correct: 0 };
      s.byService[svc].attempts += 1;
      if (h.correct) s.byService[svc].correct += 1;
    }
  }
  for (const s of map.values()) {
    s.accuracy = s.attempts ? s.correct / s.attempts : 0;
    s.avgTimeMs = s.attempts ? Math.round(s.totalTimeMs / s.attempts) : 0;
  }
  return map;
}

// 软肋评分：越高越薄弱
export function pointWeakness(stat) {
  if (!stat || stat.attempts === 0) return 0;
  const inaccuracy = 1 - stat.correct / stat.attempts;      // 0..1
  const confidentWrong = stat.highConfidenceWrong * 15;     // 概念误解惩罚最重
  const repeat = stat.repeatWrong * 10;                     // 反复答错
  const volumeTrust = 0.5 + 0.5 * Math.min(stat.attempts, 5) / 5; // 样本越多越可信
  const raw = inaccuracy * 70 + confidentWrong + repeat;
  return Math.round(raw * volumeTrust * 10) / 10;
}

export function rankWeaknesses(history, taxonomy, limit = 100) {
  const stats = computePointStats(history);
  const out = [];
  for (const s of stats.values()) {
    if (s.attempts === 0) continue;
    out.push({
      point: s.point,
      domain: s.domain,
      attempts: s.attempts,
      accuracy: Math.round(s.accuracy * 100) / 100,
      avgTimeMs: s.avgTimeMs,
      highConfidenceWrong: s.highConfidenceWrong,
      repeatWrong: s.repeatWrong,
      score: pointWeakness(s),
      labels: weaknessLabels(s)
    });
  }
  out.sort((a, b) => b.score - a.score || b.attempts - a.attempts);
  return out.slice(0, limit);
}

function weaknessLabels(s) {
  const labels = [];
  if (s.accuracy < 0.6 && s.attempts >= 2) labels.push("正确率低");
  if (s.highConfidenceWrong > 0) labels.push("高自信却答错（概念误解）");
  if (s.repeatWrong > 0) labels.push("反复答错");
  if (s.avgTimeMs > 90000) labels.push("答题偏慢");
  return labels;
}

export function masteryLevel(stat) {
  if (!stat || stat.attempts === 0) return MASTERY.UNSEEN;
  const acc = stat.accuracy;
  if (acc < 0.5 || (stat.attempts >= 3 && acc < 0.6)) return MASTERY.WEAK;
  if (acc < 0.8) return MASTERY.FAIR;
  return MASTERY.PROFICIENT;
}

// ---------- 趋势 ----------
// 返回近 N 天每日正确率与作答量
export function trend(history, days, todayKey) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = addDays(todayKey, -i);
    const dayItems = history.filter((h) => h.date === key);
    const correct = dayItems.filter((h) => h.correct).length;
    out.push({
      date: key,
      attempts: dayItems.length,
      correct,
      accuracy: dayItems.length ? Math.round((correct / dayItems.length) * 100) / 100 : null
    });
  }
  return out;
}

// ---------- 每日 5 题选题 ----------
// 配比：60% 软肋 + 20% 到期错题 + 20% 新考点（四舍五入，保证总数）
export function targetMix(count) {
  const weakness = Math.round(count * 0.6);
  const review = Math.round(count * 0.2);
  const fresh = count - weakness - review;
  return { weakness, review, fresh };
}

// questions: 全部题目；history: 全部作答记录
// todayKey: 'YYYY-MM-DD'；excludeIds: 当天已选的题目（用于“再来5题”）
export function selectDailyQuestions({ questions, history, todayKey, count = 5, seed, excludeIds = [] }) {
  const mix = targetMix(count);
  const stats = computePointStats(history);

  // 每题的尝试历史
  const byQuestion = new Map();
  for (const h of history) {
    if (!byQuestion.has(h.questionId)) byQuestion.set(h.questionId, []);
    byQuestion.get(h.questionId).push(h);
  }
  for (const arr of byQuestion.values()) arr.sort((a, b) => (a.ts || 0) - (b.ts || 0));

  const excluded = new Set(excludeIds);
  const chosen = [];
  const chosenIds = new Set();
  const chosenPoints = new Map(); // point -> count，尽量分散
  const s = seed || todayKey;

  function pick(candidates) {
    const shuffled = seededShuffle(candidates, s + ":" + chosen.length);
    for (const q of shuffled) {
      if (chosenIds.has(q.id) || excluded.has(q.id)) continue;
      chosen.push(q);
      chosenIds.add(q.id);
      chosenPoints.set(q.point, (chosenPoints.get(q.point) || 0) + 1);
      return true;
    }
    return false;
  }

  // 按给定优先顺序取第一道可用题（不随机打乱，保证高分考点优先）
  function pickOrdered(candidates) {
    for (const q of candidates) {
      if (chosenIds.has(q.id) || excluded.has(q.id)) continue;
      chosen.push(q);
      chosenIds.add(q.id);
      chosenPoints.set(q.point, (chosenPoints.get(q.point) || 0) + 1);
      return true;
    }
    return false;
  }

  // 1) 软肋：从软肋分最高的考点开始，先每个考点各取 1 题（分散），不足再允许同考点多题
  const ranked = rankWeaknesses(history, null, 999).filter((r) => r.score > 0);
  const byPointSorted = new Map();
  for (const r of ranked) {
    const qs = questions
      .filter((q) => q.point === r.point)
      .sort((a, b) => questionPriority(b, byQuestion, todayKey) - questionPriority(a, byQuestion, todayKey));
    byPointSorted.set(r.point, qs);
  }
  let weakPicked = 0;
  for (const r of ranked) {
    if (weakPicked >= mix.weakness) break;
    if (chosenPoints.has(r.point)) continue;
    if (pickOrdered(byPointSorted.get(r.point))) weakPicked++;
  }
  if (weakPicked < mix.weakness) {
    for (const r of ranked) {
      if (weakPicked >= mix.weakness) break;
      while (weakPicked < mix.weakness && pickOrdered(byPointSorted.get(r.point))) weakPicked++;
    }
  }

  // 2) 到期错题（间隔重复）
  const dueWrong = questions.filter((q) => isDueWrong(byQuestion.get(q.id) || [], todayKey));
  for (let i = 0; i < mix.review; i++) {
    if (!pick(dueWrong)) break;
  }

  // 3) 新考点：从未作答过的考点优先，其次从未练过的题
  const unseenPoints = new Set();
  const seenPoints = new Set(stats.keys());
  for (const q of questions) if (!seenPoints.has(q.point)) unseenPoints.add(q.point);
  const freshCandidates = questions.filter((q) =>
    unseenPoints.has(q.point) ? true : !byQuestion.has(q.id)
  );
  // 把“未见过的考点”排前面
  freshCandidates.sort((a, b) => (unseenPoints.has(b.point) ? 1 : 0) - (unseenPoints.has(a.point) ? 1 : 0));
  for (let i = 0; i < mix.fresh; i++) {
    if (!pick(freshCandidates)) break;
  }

  // 4) 兜底：若某桶不足，从剩余题里补足
  const allIds = questions.map((q) => q.id);
  const filler = questions.filter((q) => !excluded.has(q.id));
  let guard = 0;
  while (chosen.length < Math.min(count, allIds.length - excluded.size) && guard++ < 5000) {
    if (!pick(filler)) break;
  }

  return chosen.slice(0, count);
}

function questionPriority(q, byQuestion, todayKey) {
  const attempts = byQuestion.get(q.id) || [];
  if (attempts.length === 0) return 5;           // 没练过，优先
  const st = questionReviewState(attempts);
  let p = 0;
  if (st.lastCorrect === false) p += 40;         // 最近答错
  if (isDueWrong(attempts, todayKey)) p += 30;   // 到期错题
  p += st.intervalIndex * 2;                      // 复习进度越高越不优先
  return p;
}

// 错题本筛选
export function errorBook(history, questions, filters = {}) {
  const byQuestion = new Map();
  for (const h of history) {
    if (!byQuestion.has(h.questionId)) byQuestion.set(h.questionId, []);
    byQuestion.get(h.questionId).push(h);
  }
  const qmap = new Map(questions.map((q) => [q.id, q]));
  const items = [];
  for (const [qid, attempts] of byQuestion) {
    const wrong = attempts.filter((a) => !a.correct);
    if (wrong.length === 0) continue;
    const last = attempts[attempts.length - 1];
    if (last.correct && !filters.includeResolved) continue; // 默认只显示仍未解决的
    const q = qmap.get(qid);
    if (!q) continue;
    const lastWrong = wrong[wrong.length - 1];
    items.push({
      questionId: qid,
      point: q.point,
      domain: q.domain,
      services: q.services || [],
      wrongCount: wrong.length,
      totalAttempts: attempts.length,
      lastWrong: { date: lastWrong.date, confidence: lastWrong.confidence, reason: lastWrong.reason, selected: lastWrong.selected || [] },
      resolved: !!last.correct
    });
  }
  return items.filter((it) => {
    if (filters.domain && it.domain !== filters.domain) return false;
    if (filters.point && it.point !== filters.point) return false;
    if (filters.service && !it.services.includes(filters.service)) return false;
    if (filters.reason && it.lastWrong.reason !== filters.reason) return false;
    return true;
  });
}
