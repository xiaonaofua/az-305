// 应用核心：原来 server.js 里的各个接口，改成不依赖服务器的纯逻辑。
//
// 浏览器端（src/local-api.js）把进度存进 localStorage 后调用这里；
// 测试里用内存存储调用这里。前端仍然用 API("/api/...") 的形式访问，接口与原来一致。
import {
  toDateKey,
  selectDailyQuestions,
  computePointStats,
  masteryLevel,
  pointWeakness,
  rankWeaknesses,
  trend,
  errorBook
} from "./algorithms.js";

export const PROGRESS_VERSION = 1;

export const emptyProgress = () => ({
  version: PROGRESS_VERSION,
  attempts: [], // 作答记录
  dailySets: {}, // date -> { questionIds:[], extra:[ [ids] ], completed:false }
  designJournal: [] // 设计推演记录
});

/** 读入的进度缺字段时补齐；格式不对时抛错（用于导入前检查）。 */
export function normalizeProgress(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.attempts)) {
    throw new Error("不是有效的进度文件（缺少 attempts 数组）");
  }
  return { ...emptyProgress(), ...data };
}

/** 内存存储。测试与工具脚本使用。 */
export function memoryStorage(initial = emptyProgress()) {
  let data = structuredClone(initial);
  return {
    load: () => data,
    save: (p) => {
      data = p;
    },
    reset: () => {
      data = emptyProgress();
    }
  };
}

// 免责声明写在 taxonomy.json 的 disclaimer 字段；没写时用这句
const DEFAULT_DISCLAIMER = "本应用题目仅供学习参考，不含任何真实考试原题或 brain dump。请勿把公司机密或客户资料粘贴进本应用。";

/**
 * @param {object} deps
 * @param {object} deps.tax        indexTaxonomy() 处理过的考点分类
 * @param {object[]} deps.questions 全部题目
 * @param {object[]} [deps.charts]
 * @param {object[]} [deps.compareCards]
 * @param {object[]} [deps.scenarios]
 * @param {{load:Function, save:Function, reset:Function}} deps.storage
 * @param {() => Date} [deps.now]  测试时可固定“今天”
 */
export function createApp({ tax, questions, charts = [], compareCards = [], scenarios = [], storage, now = () => new Date() }) {
  const QMAP = new Map(questions.map((q) => [q.id, q]));
  const today = () => toDateKey(now());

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
  function getDailySet(progress, dateKey) {
    if (!progress.dailySets[dateKey]) {
      progress.dailySets[dateKey] = { questionIds: [], extra: [], completed: false, generatedAt: Date.now() };
    }
    const set = progress.dailySets[dateKey];
    if (set.questionIds.length === 0) {
      const sel = selectDailyQuestions({
        questions,
        history: progress.attempts,
        todayKey: dateKey,
        count: 5,
        seed: dateKey,
        excludeIds: set.extra.flat()
      });
      set.questionIds = sel.map((q) => q.id);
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
        coverage: `${dp.length}/${total}`
      };
    });

    const weaknesses = rankWeaknesses(progress.attempts, tax, 5).map((r) => {
      const p = tax._points.get(r.point);
      return { ...r, name: p ? p.name : r.point, nameZh: p ? p.nameZh : r.point, suggestion: suggestFor(r) };
    });

    return {
      today: today(),
      totals: {
        attempts: progress.attempts.length,
        correct: progress.attempts.filter((a) => a.correct).length,
        questionsTotal: questions.length,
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
    return {
      pointsTotal: tax._points.size,
      pointsPracticed: practiced,
      pointsMastered: mastered,
      attemptsTotal: attempts,
      correctTotal: correct,
      accuracy: attempts ? Math.round((correct / attempts) * 100) : null,
      todayTotal: set ? set.questionIds.length : 0,
      todayAnswered: progress.attempts.filter((a) => a.date === dateKey).length
    };
  }

  function suggestFor(r) {
    if (r.labels.includes("高自信却答错（概念误解）")) return "你对这一点“以为懂但理解有偏差”，建议先读官方文档并做设计推演，重点搞清概念边界。";
    if (r.labels.includes("反复答错")) return "同一考点反复出错，建议回到该考点的选型对比卡，用“为什么其他选项不行”的方式重新梳理。";
    if (r.labels.includes("正确率低")) return "正确率偏低，建议先复习该考点的等保/可靠性/成本取舍要点，再做题。";
    if (r.labels.includes("答题偏慢")) return "答题偏慢，说明对服务选型不够熟，建议熟记该考点的决策口诀以提速。";
    return "建议复习该考点相关服务与设计原则。";
  }

  class HttpError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }

  /** 每个接口：返回响应对象；需要保存进度时调用 save()。 */
  const routes = {
    "GET /api/meta": () => ({
      taxonomy: taxonomyForClient(),
      questionsTotal: questions.length,
      hasCharts: charts.length > 0,
      disclaimer: tax.disclaimer || DEFAULT_DISCLAIMER,
      today: today()
    }),

    "GET /api/daily": ({ query, progress, save }) => {
      const date = query.get("date") || today();
      const set = getDailySet(progress, date);
      save();
      const qs = set.questionIds.map((id) => QMAP.get(id)).filter(Boolean).map(safeQuestion);
      const answeredIds = progress.attempts.filter((a) => a.date === date).map((a) => a.questionId);
      return { date, questions: qs, completed: set.completed, answeredIds, extraCount: set.extra.length };
    },

    "POST /api/daily/extra": ({ body, progress, save }) => {
      const date = body.date || today();
      const set = getDailySet(progress, date);
      const sel = selectDailyQuestions({
        questions,
        history: progress.attempts,
        todayKey: date,
        count: 5,
        seed: date + ":extra:" + set.extra.length,
        excludeIds: [...set.questionIds, ...set.extra.flat()]
      });
      const ids = sel.map((q) => q.id);
      set.extra.push(ids);
      save();
      return { date, questions: ids.map((id) => QMAP.get(id)).filter(Boolean).map(safeQuestion), extraIndex: set.extra.length - 1 };
    },

    "POST /api/daily/complete": ({ body, progress, save }) => {
      const date = body.date || today();
      getDailySet(progress, date).completed = true;
      save();
      return { ok: true, date, completed: true };
    },

    // 作答（返回批改与六段解析）
    "POST /api/answer": ({ body, progress, save }) => {
      const q = QMAP.get(body.questionId);
      if (!q) throw new HttpError(404, "题目不存在");
      const selected = Array.isArray(body.selected) ? body.selected : [body.selected].filter(Boolean);
      const answerSet = new Set(q.answer);
      const correct = selected.length === q.answer.length && selected.every((s) => answerSet.has(s));
      progress.attempts.push({
        questionId: q.id,
        point: q.point,
        domain: q.domain,
        date: body.date || today(),
        ts: Date.now(),
        correct,
        confidence: body.confidence === "guess" ? "guess" : "sure",
        timeMs: Number(body.timeMs) || 0,
        selected,
        reason: body.reason || null,
        services: q.services || []
      });
      save();
      return {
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
      };
    },

    "GET /api/dashboard": ({ progress }) => buildDashboard(progress),
    "GET /api/weaknesses": ({ progress }) => ({ weaknesses: buildDashboard(progress).weaknesses }),
    "GET /api/progress": ({ query, progress }) => buildProgress(progress, query.get("date") || today()),

    "GET /api/errors": ({ query, progress }) => {
      const filters = {
        domain: query.get("domain") || undefined,
        point: query.get("point") || undefined,
        service: query.get("service") || undefined,
        reason: query.get("reason") || undefined,
        includeResolved: query.get("resolved") === "1"
      };
      const items = errorBook(progress.attempts, questions, filters).map((it) => {
        const q = QMAP.get(it.questionId);
        const p = tax._points.get(it.point);
        return {
          ...it,
          stem: q ? q.stem : "",
          stemEn: q ? q.stemEn || null : null,
          pointNameZh: p ? p.nameZh : it.point,
          options: q ? q.options : [],
          answer: q ? q.answer : [],
          analysis: q ? q.analysis : null
        };
      });
      return { items };
    },

    "GET /api/compare-cards": () => ({ cards: compareCards }),
    "GET /api/charts": () => ({ charts }),
    "GET /api/design/scenarios": () => ({ scenarios }),

    "POST /api/design/record": ({ body, progress, save }) => {
      progress.designJournal.push({
        scenarioId: body.scenarioId,
        date: body.date || today(),
        ts: Date.now(),
        answer: body.answer || "",
        selfRating: body.selfRating || null
      });
      save();
      return { ok: true };
    },

    "POST /api/reset": () => {
      storage.reset();
      return { ok: true };
    }
  };

  /**
   * 与原来的 fetch 接口同形：handle("/api/progress?date=...", { method, body })。
   * 出错时返回 { error }（与原服务器一致），前端按原逻辑处理。
   */
  async function handle(path, opt = {}) {
    const url = new URL(path, "http://local");
    const method = (opt.method || "GET").toUpperCase();
    const route = routes[`${method} ${url.pathname}`];
    if (!route) return { error: "未知 API" };
    try {
      const body = typeof opt.body === "string" && opt.body ? JSON.parse(opt.body) : opt.body || {};
      const progress = storage.load();
      return await route({ query: url.searchParams, body, progress, save: () => storage.save(progress) });
    } catch (err) {
      return { error: String(err && err.message ? err.message : err) };
    }
  }

  return { handle, today };
}
