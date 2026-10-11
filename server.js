// AZ-305 备考学习应用 —— 本地服务（零依赖，仅用 node:http）
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, extname } from "node:path";

import { loadTaxonomy, loadQuestions, loadCompareCards, loadCharts } from "./src/content.js";
import { DESIGN_SCENARIOS } from "./src/design-scenarios.js";
import * as store from "./src/store.js";
import {
  toDateKey,
  selectDailyQuestions,
  computePointStats,
  masteryLevel,
  pointWeakness,
  rankWeaknesses,
  trend,
  errorBook
} from "./src/algorithms.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(__dirname, "public");
const PORT = process.env.PORT ? Number(process.env.PORT) : 3210;

const tax = loadTaxonomy();
const ALL_QUESTIONS = loadQuestions();
const QMAP = new Map(ALL_QUESTIONS.map((q) => [q.id, q]));
const COMPARE_CARDS = loadCompareCards();
const CHARTS = loadCharts();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function today() {
  return toDateKey(new Date());
}

function safeQuestion(q) {
  return {
    id: q.id,
    domain: q.domain,
    point: q.point,
    type: q.type,
    difficulty: q.difficulty,
    stem: q.stem,
    stemEn: q.stemEn || null,
    options: q.options,
    services: q.services || [],
    learn: q.learn || [],
    flags: q.flags || []
  };
}

function taxonomyForClient() {
  return {
    exam: tax.exam,
    title: tax.title,
    source: tax.source,
    skillsMeasuredAsOf: tax.skillsMeasuredAsOf,
    lastReviewed: tax.lastReviewed,
    domains: tax.domains
  };
}

// 获取（或生成）某天的题目集合
function getDailySet(progress, dateKey, { regenerate = false, seedSalt = "" } = {}) {
  if (!progress.dailySets[dateKey]) {
    progress.dailySets[dateKey] = { questionIds: [], extra: [], completed: false, generatedAt: Date.now() };
  }
  const set = progress.dailySets[dateKey];
  const needGenerate = regenerate || set.questionIds.length === 0;

  if (needGenerate) {
    const sel = selectDailyQuestions({
      questions: ALL_QUESTIONS,
      history: progress.attempts,
      todayKey: dateKey,
      count: 5,
      seed: dateKey + seedSalt,
      excludeIds: set.extra.flat()
    });
    if (regenerate) {
      set.questionIds = sel.map((q) => q.id);
    } else {
      set.questionIds = sel.map((q) => q.id);
    }
  }
  return set;
}

function buildDashboard(progress) {
  const stats = computePointStats(progress.attempts);
  const points = [];
  for (const d of tax.domains) {
    for (const sa of d.subareas) {
      for (const p of sa.points) {
        const s = stats.get(p.id);
        points.push({
          point: p.id,
          name: p.name,
          nameZh: p.nameZh,
          domain: d.id,
          domainNameZh: d.nameZh,
          subarea: sa.id,
          subareaNameZh: sa.nameZh,
          attempts: s ? s.attempts : 0,
          correct: s ? s.correct : 0,
          accuracy: s ? Math.round(s.accuracy * 100) : null,
          avgTimeMs: s ? s.avgTimeMs : 0,
          highConfidenceWrong: s ? s.highConfidenceWrong : 0,
          repeatWrong: s ? s.repeatWrong : 0,
          weakness: s ? pointWeakness(s) : 0,
          mastery: masteryLevel(s)
        });
      }
    }
  }

  const domains = tax.domains.map((d) => {
    const dp = points.filter((p) => p.domain === d.id && p.attempts > 0);
    const attempts = dp.reduce((a, b) => a + b.attempts, 0);
    const correct = dp.reduce((a, b) => a + b.correct, 0);
    const covered = points.filter((p) => p.domain === d.id && p.attempts > 0).length;
    const total = points.filter((p) => p.domain === d.id).length;
    return {
      id: d.id,
      nameZh: d.nameZh,
      name: d.name,
      weight: d.weight,
      attempts,
      correct,
      accuracy: attempts ? Math.round((correct / attempts) * 100) : null,
      avgTimeMs: attempts ? Math.round(dp.reduce((a, b) => a + b.avgTimeMs * b.attempts, 0) / attempts) : 0,
      coverage: `${covered}/${total}`
    };
  });

  const ranked = rankWeaknesses(progress.attempts, tax, 5);
  const weaknesses = ranked.map((r) => {
    const p = tax._points.get(r.point);
    return {
      ...r,
      name: p ? p.name : r.point,
      nameZh: p ? p.nameZh : r.point,
      suggestion: suggestFor(r)
    };
  });

  return {
    today: today(),
    totals: {
      attempts: progress.attempts.length,
      correct: progress.attempts.filter((a) => a.correct).length,
      questionsTotal: ALL_QUESTIONS.length,
      pointsTotal: tax._points.size
    },
    domains,
    points,
    weaknesses,
    trend7: trend(progress.attempts, 7, today()),
    trend30: trend(progress.attempts, 30, today())
  };
}

function buildProgress(progress, dateKey) {
  const stats = computePointStats(progress.attempts);
  let practiced = 0;
  let mastered = 0;
  for (const id of tax._points.keys()) {
    const s = stats.get(id);
    if (!s || s.attempts === 0) continue;
    practiced++;
    if (masteryLevel(s) === "proficient") mastered++;
  }
  const attempts = progress.attempts.length;
  const correct = progress.attempts.filter((a) => a.correct).length;
  const set = progress.dailySets[dateKey];
  const todayTotal = set ? set.questionIds.length : 0;
  const todayAnswered = progress.attempts.filter((a) => a.date === dateKey).length;
  return {
    pointsTotal: tax._points.size,
    pointsPracticed: practiced,
    pointsMastered: mastered,
    attemptsTotal: attempts,
    correctTotal: correct,
    accuracy: attempts ? Math.round((correct / attempts) * 100) : null,
    todayTotal,
    todayAnswered
  };
}

function suggestFor(r) {
  if (r.labels.includes("高自信却答错（概念误解）")) return "你对这一点“以为懂但理解有偏差”，建议先读官方文档并做设计推演，重点搞清概念边界。";
  if (r.labels.includes("反复答错")) return "同一考点反复出错，建议回到该考点的选型对比卡，用“为什么其他选项不行”的方式重新梳理。";
  if (r.labels.includes("正确率低")) return "正确率偏低，建议先复习该考点的等保/可靠性/成本取舍要点，再做题。";
  if (r.labels.includes("答题偏慢")) return "答题偏慢，说明对服务选型不够熟，建议熟记该考点的决策口诀以提速。";
  return "建议复习该考点相关服务与设计原则。";
}

function send(res, code, body, headers = {}) {
  const isStr = typeof body === "string";
  res.writeHead(code, isStr ? { "Content-Type": "text/html; charset=utf-8", ...headers } : { "Content-Type": "application/json; charset=utf-8", ...headers });
  res.end(isStr ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function serveStatic(req, res, pathname) {
  let rel = pathname === "/" ? "/index.html" : pathname;
  const filePath = join(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR)) return send(res, 403, "forbidden");
  if (!existsSync(filePath) || !statSync(filePath).isFile()) return send(res, 404, "not found");
  const ext = extname(filePath);
  const content = readFileSync(filePath);
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  res.end(content);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const { pathname } = url;

  try {
    if (!pathname.startsWith("/api/")) return serveStatic(req, res, pathname);

    const progress = store.load();

    // ---- 元数据 ----
    if (pathname === "/api/meta" && req.method === "GET") {
      return send(res, 200, {
        taxonomy: taxonomyForClient(),
        questionsTotal: ALL_QUESTIONS.length,
        disclaimer: "本应用所有题目均为依据 Microsoft Learn 官方 AZ-305 技能清单原创编写，不含任何真实考试原题或 brain dump。请勿把公司机密或客户资料粘贴进本应用。",
        today: today()
      });
    }

    // ---- 今日 5 题 ----
    if (pathname === "/api/daily" && req.method === "GET") {
      const date = url.searchParams.get("date") || today();
      const set = getDailySet(progress, date);
      store.save(progress);
      const questions = set.questionIds.map((id) => QMAP.get(id)).filter(Boolean).map(safeQuestion);
      const answeredIds = progress.attempts.filter((a) => a.date === date).map((a) => a.questionId);
      return send(res, 200, { date, questions, completed: set.completed, answeredIds, extraCount: set.extra.length });
    }

    if (pathname === "/api/daily/extra" && req.method === "POST") {
      const { date = today() } = await readBody(req);
      const set = getDailySet(progress, date);
      const used = [...set.questionIds, ...set.extra.flat()];
      const sel = selectDailyQuestions({
        questions: ALL_QUESTIONS,
        history: progress.attempts,
        todayKey: date,
        count: 5,
        seed: date + ":extra:" + set.extra.length,
        excludeIds: used
      });
      const ids = sel.map((q) => q.id);
      set.extra.push(ids);
      store.save(progress);
      return send(res, 200, { date, questions: ids.map((id) => safeQuestion(QMAP.get(id))).filter(Boolean), extraIndex: set.extra.length - 1 });
    }

    if (pathname === "/api/daily/complete" && req.method === "POST") {
      const { date = today() } = await readBody(req);
      const set = getDailySet(progress, date);
      set.completed = true;
      store.save(progress);
      return send(res, 200, { ok: true, date, completed: true });
    }

    // ---- 作答（返回批改与六段解析）----
    if (pathname === "/api/answer" && req.method === "POST") {
      const body = await readBody(req);
      const q = QMAP.get(body.questionId);
      if (!q) return send(res, 404, { error: "题目不存在" });
      const selected = Array.isArray(body.selected) ? body.selected : [body.selected].filter(Boolean);
      const answerSet = new Set(q.answer);
      const correct = selected.length === q.answer.length && selected.every((s) => answerSet.has(s));
      const date = body.date || today();
      progress.attempts.push({
        questionId: q.id,
        point: q.point,
        domain: q.domain,
        date,
        ts: Date.now(),
        correct,
        confidence: body.confidence === "guess" ? "guess" : "sure",
        timeMs: Number(body.timeMs) || 0,
        selected,
        reason: body.reason || null,
        services: q.services || []
      });
      store.save(progress);
      return send(res, 200, {
        correct,
        answer: q.answer,
        selected,
        analysis: q.analysis,
        stem: q.stem,
        options: q.options,
        point: q.point,
        services: q.services,
        learn: q.learn,
        flags: q.flags || []
      });
    }

    // ---- 仪表盘 / 软肋 ----
    if (pathname === "/api/dashboard" && req.method === "GET") {
      return send(res, 200, buildDashboard(progress));
    }
    if (pathname === "/api/weaknesses" && req.method === "GET") {
      const d = buildDashboard(progress);
      return send(res, 200, { weaknesses: d.weaknesses });
    }
    if (pathname === "/api/progress" && req.method === "GET") {
      const date = url.searchParams.get("date") || today();
      return send(res, 200, buildProgress(progress, date));
    }

    // ---- 错题本 ----
    if (pathname === "/api/errors" && req.method === "GET") {
      const filters = {
        domain: url.searchParams.get("domain") || undefined,
        point: url.searchParams.get("point") || undefined,
        service: url.searchParams.get("service") || undefined,
        reason: url.searchParams.get("reason") || undefined,
        includeResolved: url.searchParams.get("resolved") === "1"
      };
      const items = errorBook(progress.attempts, ALL_QUESTIONS, filters).map((it) => {
        const q = QMAP.get(it.questionId);
        const p = tax._points.get(it.point);
        return { ...it, stem: q ? q.stem : "", stemEn: q ? q.stemEn || null : null, pointNameZh: p ? p.nameZh : it.point, options: q ? q.options : [], answer: q ? q.answer : [], analysis: q ? q.analysis : null };
      });
      return send(res, 200, { items });
    }

    // ---- 选型对比卡 ----
    if (pathname === "/api/compare-cards" && req.method === "GET") {
      return send(res, 200, { cards: COMPARE_CARDS });
    }

    // ---- 知识图表（决策树）----
    if (pathname === "/api/charts" && req.method === "GET") {
      return send(res, 200, { charts: CHARTS });
    }

    // ---- 设计推演 ----
    if (pathname === "/api/design/scenarios" && req.method === "GET") {
      return send(res, 200, { scenarios: DESIGN_SCENARIOS });
    }
    if (pathname === "/api/design/record" && req.method === "POST") {
      const body = await readBody(req);
      progress.designJournal.push({ scenarioId: body.scenarioId, date: body.date || today(), ts: Date.now(), answer: body.answer || "", selfRating: body.selfRating || null });
      store.save(progress);
      return send(res, 200, { ok: true });
    }

    // ---- 维护 ----
    if (pathname === "/api/reset" && req.method === "POST") {
      store.reset();
      return send(res, 200, { ok: true });
    }

    return send(res, 404, { error: "未知 API" });
  } catch (err) {
    return send(res, 500, { error: String(err && err.message ? err.message : err) });
  }
});

server.listen(PORT, () => {
  console.log(`\n  AZ-305 备考学习应用已启动`);
  console.log(`  打开浏览器访问:  http://localhost:${PORT}`);
  console.log(`  题库: ${ALL_QUESTIONS.length} 题 | 考点: ${tax._points.size} | 端口: ${PORT}`);
  console.log(`  数据文件: data/progress.json （备份=复制此文件）\n`);
});
