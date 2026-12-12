// 应用核心（原 server.js 的接口）与题库清单的测试。
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTaxonomy, loadQuestions, listShardFiles, readManifest } from "../src/content.js";
import { createApp, memoryStorage, normalizeProgress } from "../src/core.js";

const tax = loadTaxonomy();
const questions = loadQuestions();
const FIXED = new Date("2026-10-10T09:00:00");

function makeApp() {
  const storage = memoryStorage();
  const app = createApp({ tax, questions, storage, now: () => FIXED });
  const post = (path, body) => app.handle(path, { method: "POST", body: JSON.stringify(body) });
  return { app, storage, post };
}

test("题库清单与实际分片一致（网页按清单加载）", () => {
  assert.deepEqual(readManifest(), listShardFiles());
});

test("meta：返回题库总数与考点分类", async () => {
  const { app } = makeApp();
  const meta = await app.handle("/api/meta");
  assert.equal(meta.questionsTotal, questions.length);
  assert.equal(meta.today, "2026-10-10");
  assert.ok(meta.taxonomy.domains.length > 0);
});

test("daily：每天 5 题，同一天再次请求题目不变，且不泄露答案", async () => {
  const { app } = makeApp();
  const a = await app.handle("/api/daily");
  const b = await app.handle("/api/daily");
  assert.equal(a.questions.length, 5);
  assert.deepEqual(a.questions.map((q) => q.id), b.questions.map((q) => q.id));
  for (const q of a.questions) {
    assert.equal(q.answer, undefined);
    assert.equal(q.analysis, undefined);
  }
});

test("answer：批改正误、返回解析，并记入进度", async () => {
  const { app, post, storage } = makeApp();
  const { questions: qs, date } = await app.handle("/api/daily");
  const q = questions.find((x) => x.id === qs[0].id);

  const right = await post("/api/answer", { questionId: q.id, selected: q.answer, date, confidence: "sure", timeMs: 1000 });
  assert.equal(right.correct, true);
  assert.ok(right.analysis.whyChosen);

  const wrongOpt = q.options.find((o) => !q.answer.includes(o.id)).id;
  const wrong = await post("/api/answer", { questionId: qs[1].id, selected: [wrongOpt], date });
  assert.equal(typeof wrong.correct, "boolean");

  assert.equal(storage.load().attempts.length, 2);
  const prog = await app.handle("/api/progress?date=" + date);
  assert.equal(prog.todayAnswered, 2);
  assert.equal(prog.todayTotal, 5);
});

test("answer：不存在的题目返回 error", async () => {
  const { post } = makeApp();
  const r = await post("/api/answer", { questionId: "no-such-id", selected: ["a"] });
  assert.match(r.error, /题目不存在/);
});

test("extra：加练题不与当天已出的题重复", async () => {
  const { app, post } = makeApp();
  const base = await app.handle("/api/daily");
  const extra = await post("/api/daily/extra", { date: base.date });
  assert.equal(extra.questions.length, 5);
  const baseIds = new Set(base.questions.map((q) => q.id));
  for (const q of extra.questions) assert.ok(!baseIds.has(q.id));
});

test("errors：答错的题进入错题本，带完整选项与答案", async () => {
  const { app, post } = makeApp();
  const q = questions[0];
  const wrongOpt = q.options.find((o) => !q.answer.includes(o.id)).id;
  await post("/api/answer", { questionId: q.id, selected: [wrongOpt] });
  const { items } = await app.handle("/api/errors");
  const item = items.find((it) => it.questionId === q.id);
  assert.ok(item);
  assert.deepEqual(item.answer, q.answer);
  assert.ok(item.options.length >= 2);
});

test("complete / reset：标记完成后可清空进度", async () => {
  const { app, post, storage } = makeApp();
  const { date } = await app.handle("/api/daily");
  await post("/api/daily/complete", { date });
  assert.equal(storage.load().dailySets[date].completed, true);
  await post("/api/reset", {});
  assert.equal(storage.load().attempts.length, 0);
  assert.deepEqual(storage.load().dailySets, {});
});

test("未知接口返回 error", async () => {
  const { app } = makeApp();
  assert.match((await app.handle("/api/nope")).error, /未知 API/);
});

test("导入进度：拒绝格式不对的文件，缺字段时补齐", () => {
  assert.throws(() => normalizeProgress({ foo: 1 }), /不是有效的进度文件/);
  const p = normalizeProgress({ attempts: [] });
  assert.deepEqual(p.dailySets, {});
  assert.deepEqual(p.designJournal, []);
});
