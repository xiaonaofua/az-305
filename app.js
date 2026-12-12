// 前端逻辑
// 所有数据都在浏览器里处理（见 src/local-api.js），不需要服务器。
import { api as API, exportProgress, importProgress } from "./src/local-api.js";
const state = {
  lang: "zh", // boot() 里按考试名从 localStorage 读取
  meta: null,
  tab: "daily",
  // daily runtime
  daily: null,
  answers: {},      // questionId -> {selected, submitted, result, confidence, timeMs}
  timers: {},        // questionId -> start ts
  selections: {},    // questionId -> [optionId]  未提交的临时选择（用于重渲染后保留）
  extras: [],        // 加练题 [{ date, extraIndex, questions }]
  extrasDate: null,  // 当前加练所属日期，换日期清空
  dailyAnswered: new Set(), // 今日基础 5 题中已提交的 questionId
  // design runtime
  designIdx: 0
};

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function text(obj, field) {
  if (!obj) return "";
  if (state.lang === "en") {
    const en = obj[field + "En"];
    if (en) return en;
  }
  return obj[field] || "";
}
function optText(o) {
  return state.lang === "en" && o.en ? o.en : o.zh;
}

function masteryLabel(m) {
  return { unseen: "未学", weak: "薄弱", fair: "一般", proficient: "熟练" }[m] || m;
}
function fmtTime(ms) {
  if (!ms) return "-";
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${s % 60}s`;
}

// ---------- 初始化 ----------
// 解析各段的标题。题目里有哪几段就显示哪几段（AZ-305 六段，AZ-400 只有一段）。
const ANALYSIS_SECTIONS = [
  ["requirement", "题目的真正需求"],
  ["framework", "决策依据（Well-Architected 五支柱）"],
  ["whyChosen", "为什么选它"],
  ["whyNotOthers", "为什么不选其他选项"],
  ["mnemonic", "设计口诀 / 决策规则"],
  ["extension", "延伸思考"]
];

function analysisHtml(a, { only } = {}) {
  const rows = ANALYSIS_SECTIONS.filter(([k]) => (!only || only.includes(k)) && (a[k] || a[k + "En"]));
  const numbered = rows.length > 1;
  return rows
    .map(([k, label], i) => {
      const body = state.lang === "en" && a[k + "En"] ? a[k + "En"] : a[k] || a[k + "En"];
      const cls = k === "mnemonic" ? ' class="mnemonic"' : "";
      return `<h4>${numbered ? `${i + 1}. ` : ""}${label}</h4><p${cls}>${esc(body)}</p>`;
    })
    .join("");
}

async function boot() {
  state.meta = await API("/api/meta");
  const exam = state.meta.taxonomy.exam;
  const langKey = exam.toLowerCase().replace(/[^a-z0-9]/g, "") + ".lang";
  state.lang = localStorage.getItem(langKey) || "zh";
  document.title = `${exam} 备考学习`;
  $(".logo").textContent = exam;
  if (!state.meta.hasCharts) $('.tab[data-tab="charts"]').remove();
  $("#disclaimer").textContent = state.meta.disclaimer;
  $("#langToggle").textContent = state.lang === "zh" ? "EN" : "中文";
  $("#langToggle").onclick = () => {
    state.lang = state.lang === "zh" ? "en" : "zh";
    localStorage.setItem(langKey, state.lang);
    $("#langToggle").textContent = state.lang === "zh" ? "EN" : "中文";
    render({ scroll: "preserve" });
  };
  $("#refreshBtn").onclick = () => render({ scroll: "preserve" });
  $("#exportBtn").onclick = () => {
    const n = exportProgress();
    alert(`已导出进度（${n} 条作答记录）。换设备时用「导入」读入这个文件。`);
  };
  $("#importFile").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (!confirm("导入会覆盖当前浏览器里的进度，确定吗？")) return;
    try {
      const n = await importProgress(file);
      alert(`已导入 ${n} 条作答记录。`);
      render({ scroll: "top" });
    } catch (err) {
      alert("导入失败：" + err.message);
    }
  };
  $("#importBtn").onclick = () => $("#importFile").click();
  document.querySelectorAll(".tab").forEach((t) => {
    t.onclick = () => {
      state.tab = t.dataset.tab;
      document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
      render({ scroll: "top" });
    };
  });
  render();
}

// 先构建到游离节点，再一次性替换，避免清空高度导致的滚动跳变
async function render({ scroll = "preserve" } = {}) {
  const view = $("#view");
  const y = window.scrollY;
  const firstLoad = view.childElementCount === 0;
  if (firstLoad) view.appendChild(el("p", "hint", "加载中…"));

  const box = document.createElement("main");
  if (state.tab === "daily") await renderDaily(box);
  else if (state.tab === "charts") await renderCharts(box);
  else if (state.tab === "errors") await renderErrors(box);

  view.replaceChildren(...box.childNodes);
  if (scroll === "top") window.scrollTo(0, 0);
  else window.scrollTo(0, y);
}

// ---------- 今日 5 题 ----------
async function renderDaily(view) {
  const data = await API("/api/daily");
  state.daily = data;
  if (state.extrasDate !== data.date) {
    state.extras = [];
    state.extrasDate = data.date;
  }
  state.dailyAnswered = new Set(data.answeredIds);

  const prog = await API("/api/progress?date=" + encodeURIComponent(data.date));
  view.appendChild(renderProgressHero(prog));

  const head = el("div", "card");
  head.appendChild(el("div", "stem", `<b>今日 ${data.date} · 5 题</b> ｜ <span id="dailyCount">已答 ${data.answeredIds.length}/5</span> <span id="dailyDone">${data.completed ? "· ✅ 已完成" : ""}</span>`));
  head.appendChild(el("p", "hint", "配比：约 60% 软肋考点 + 20% 到期复习错题 + 20% 新考点。作答后立即给出六段式解析。"));
  const actions = el("div", "q-actions");
  const completeBtn = el("button", "btn secondary", data.completed ? "已完成今日" : "标记今日完成");
  completeBtn.disabled = data.completed;
  completeBtn.onclick = async () => {
    await API("/api/daily/complete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: data.date }) });
    state.daily.completed = true;
    completeBtn.disabled = true;
    completeBtn.textContent = "已完成今日";
    const done = document.getElementById("dailyDone");
    if (done) done.textContent = "· ✅ 已完成";
  };
  const extraBtn = el("button", "btn", "再来 5 题（加练）");
  extraBtn.onclick = async () => {
    const r = await API("/api/daily/extra", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: data.date }) });
    state.extras.push({ date: data.date, extraIndex: r.extraIndex, questions: r.questions });
    renderExtraQuestions(view, r.questions, data.date, r.extraIndex, true);
  };
  actions.appendChild(completeBtn);
  actions.appendChild(extraBtn);
  head.appendChild(actions);
  view.appendChild(head);

  data.questions.forEach((q, i) => view.appendChild(renderQuestion(q, i + 1, data.date)));
  state.extras.forEach((ex) => renderExtraQuestions(view, ex.questions, data.date, ex.extraIndex, false));
}

function renderProgressHero(p) {
  const wrap = el("div", "progress-hero");
  const pct = p.pointsTotal ? Math.round((p.pointsPracticed / p.pointsTotal) * 100) : 0;
  const barColor = pct >= 80 ? "var(--accent2)" : pct >= 40 ? "var(--accent)" : "var(--warn)";
  wrap.innerHTML = `
    <div class="ph-head"><span class="ph-title">复习进度</span><span class="ph-big">${pct}%</span></div>
    <div class="ph-bar"><span style="width:${pct}%;background:${barColor}"></span></div>
    <div class="ph-sub">
      已练考点 <b>${p.pointsPracticed}</b>/${p.pointsTotal}　·　已掌握 <b>${p.pointsMastered}</b>/${p.pointsTotal}　·　
      总正确率 <b>${p.accuracy == null ? "-" : p.accuracy + "%"}</b>　·　累计作答 <b>${p.attemptsTotal}</b> 题　·　
      今日 <b>${p.todayAnswered}</b>/${p.todayTotal}
    </div>`;
  return wrap;
}

function updateDailyHead() {
  const span = document.getElementById("dailyCount");
  if (span) span.textContent = `已答 ${state.dailyAnswered.size}/5`;
}

function renderExtraQuestions(view, questions, date, extraIndex, doScroll) {
  const head = el("div", "card");
  head.appendChild(el("div", "stem", `<b>加练 5 题 #${extraIndex + 1}</b>`));
  view.appendChild(head);
  questions.forEach((q, i) => view.appendChild(renderQuestion(q, i + 1, date)));
  if (doScroll) head.scrollIntoView({ behavior: "smooth" });
}

function renderQuestion(q, num, date) {
  const card = el("div", "card");
  const known = state.answers[q.id];
  const head = el("div", "q-head");
  head.appendChild(el("span", "pill", `第 ${num} 题`));
  head.appendChild(el("span", "pill point", q.point));
  head.appendChild(el("span", "pill type", { single: "单选", multi: "多选", scenario: "场景题" }[q.type] || q.type));
  head.appendChild(el("span", "pill diff", "难度 " + "★".repeat(q.difficulty || 3)));
  card.appendChild(head);
  card.appendChild(el("div", "stem", esc(text(q, "stem"))));
  if (q.type === "multi") card.appendChild(el("div", "multi-hint", "多选题：请选择所有正确项。"));

  const opts = el("div", "options");
  const selected = new Set(known && known.submitted ? known.selected : (state.selections[q.id] || []));
  q.options.forEach((o) => {
    const div = el("div", "option");
    div.appendChild(el("span", "key", o.id + "."));
    div.appendChild(el("span", null, esc(optText(o))));
    const submitted = known && known.submitted;
    if (submitted) {
      const isAnswer = known.result.answer.includes(o.id);
      const isSel = known.selected.includes(o.id);
      if (isAnswer) div.classList.add("correct");
      else if (isSel) div.classList.add("wrong");
    } else if (selected.has(o.id)) div.classList.add("selected");
    if (!submitted) {
      div.onclick = () => {
        if (q.type === "multi") {
          selected.has(o.id) ? selected.delete(o.id) : selected.add(o.id);
        } else {
          selected.clear();
          selected.add(o.id);
        }
        state.selections[q.id] = [...selected];
        [...opts.children].forEach((c, idx) => c.classList.toggle("selected", selected.has(q.options[idx].id)));
      };
    }
    opts.appendChild(div);
  });
  card.appendChild(opts);

  if (!known || !known.submitted) {
    if (!state.timers[q.id]) state.timers[q.id] = Date.now();
    const confWrap = el("div", "conf");
    confWrap.innerHTML = `<span>自信度：</span>`;
    ["sure", "guess"].forEach((v) => {
      const lab = el("label", null, `<input type="radio" name="conf-${q.id}" value="${v}" ${v === "sure" ? "checked" : ""}> ${v === "sure" ? "有把握" : "猜的"}`);
      if (known && known.confidence === v) lab.querySelector("input").checked = true;
      confWrap.appendChild(lab);
    });
    card.appendChild(confWrap);

    const actions = el("div", "q-actions");
    const submit = el("button", "btn", "提交作答");
    submit.onclick = async () => {
      if (selected.size === 0) return alert("请先选择答案");
      const conf = card.querySelector(`input[name="conf-${q.id}"]:checked`).value;
      const timeMs = Date.now() - (state.timers[q.id] || Date.now());
      const result = await API("/api/answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: q.id, selected: [...selected], confidence: conf, timeMs, date })
      });
      state.answers[q.id] = { selected: [...selected], submitted: true, result, confidence: conf, timeMs };
      if (state.dailyAnswered) state.dailyAnswered.add(q.id);
      updateDailyHead();
      card.replaceWith(renderQuestion(q, num, date));
    };
    actions.appendChild(submit);
    card.appendChild(actions);
  } else {
    card.appendChild(renderResult(q, known.result, known));
  }
  return card;
}

function renderResult(q, result, known) {
  const wrap = el("div", "result");
  wrap.appendChild(el("div", "verdict " + (result.correct ? "ok" : "no"), result.correct ? "✅ 正确" : "❌ 错误"));
  wrap.appendChild(el("div", null, `<b>正确答案：</b>${result.answer.join(", ")}　<b>你选了：</b>${known.selected.join(", ") || "-"}　<b>自信度：</b>${known.confidence === "sure" ? "有把握" : "猜的"}　<b>用时：</b>${fmtTime(known.timeMs)}`));
  const a = result.analysis || {};
  const an = el("div", "analysis");
  an.innerHTML = analysisHtml(a);
  wrap.appendChild(an);
  if (result.flags && result.flags.length) {
    wrap.appendChild(el("div", "flag", "⚠ " + result.flags.join("；")));
  }
  const links = el("div", "learn-links");
  links.appendChild(el("h4", null, "Microsoft Learn 参考"));
  (result.learn || []).forEach((u) => links.appendChild(el("a", null, esc(u))).setAttribute("href", u));
  wrap.appendChild(links);
  return wrap;
}

// ---------- 知识图表（决策树）----------
async function renderCharts(view) {
  view.appendChild(el("p", "hint", "每个领域一张决策图：按场景逐层选，走到终点就是答案。"));
  const { charts } = await API("/api/charts");
  charts.forEach((chart) => {
    const card = el("div", "card chart-card");
    card.appendChild(el("h3", null, `${esc(chart.title)} <span class="hint">(${esc(chart.weight)})</span>`));
    chart.trees.forEach((tree) => {
      const t = el("div", "dt-tree");
      t.appendChild(el("div", "dt-topic", esc(tree.topic)));
      t.appendChild(renderTreeNode(tree.root, 0));
      if (tree.note) t.appendChild(el("div", "dt-note", "★ " + esc(tree.note)));
      card.appendChild(t);
    });
    view.appendChild(card);
  });
}

function renderTreeNode(node, depth) {
  const wrap = el("div", "dt-node" + (depth ? " dt-sub" : ""));
  wrap.appendChild(el("div", "dt-q", esc(node.q)));
  const branches = el("div", "dt-branches");
  node.branches.forEach((b) => {
    const br = el("div", "dt-branch");
    const line = el("div", "dt-line");
    line.appendChild(el("span", "dt-label", esc(b.label)));
    if (b.result) line.appendChild(el("span", "dt-result", esc(b.result)));
    br.appendChild(line);
    if (b.node) br.appendChild(renderTreeNode(b.node, depth + 1));
    branches.appendChild(br);
  });
  wrap.appendChild(branches);
  return wrap;
}

// ---------- 错题本 ----------
async function renderErrors(view) {
  const filters = el("div", "filters");
  const domSel = el("select");
  domSel.innerHTML = `<option value="">全部领域</option>` + state.meta.taxonomy.domains.map((d) => `<option value="${d.id}">${esc(d.nameZh)}</option>`).join("");
  const reasonSel = el("select");
  reasonSel.innerHTML = `<option value="">全部错因</option><option value="concept">概念不清</option><option value="careless">粗心</option><option value="scenario">没读懂场景</option>`;
  filters.appendChild(domSel);
  filters.appendChild(reasonSel);
  view.appendChild(filters);

  const list = el("div");
  view.appendChild(list);
  async function load() {
    list.innerHTML = "";
    const params = new URLSearchParams();
    if (domSel.value) params.set("domain", domSel.value);
    if (reasonSel.value) params.set("reason", reasonSel.value);
    const { items } = await API("/api/errors?" + params.toString());
    if (!items.length) return list.appendChild(el("p", "hint", "没有匹配的错题。"));
    items.forEach((it) => {
      const c = el("div", "card");
      c.appendChild(el("div", "q-head", `<span class="pill point">${esc(it.pointNameZh || it.point)}</span><span class="pill">错 ${it.wrongCount} 次</span><span class="badge ${it.resolved ? "m-proficient" : "m-weak"}">${it.resolved ? "已解决" : "待复习"}</span>`));
      c.appendChild(el("div", "stem", esc(it.stem)));
      const opts = el("div", "options");
      const selected = new Set(it.lastWrong ? it.lastWrong.selected || [] : []);
      (it.options || []).forEach((o) => {
        const div = el("div", "option");
        div.appendChild(el("span", "key", o.id + "."));
        div.appendChild(el("span", null, esc(optText(o))));
        div.dataset.oid = o.id;
        if (selected.has(o.id)) div.classList.add("selected");
        opts.appendChild(div);
      });
      c.appendChild(opts);
      const btn = el("button", "btn secondary", "查看答案与解析");
      const detail = el("div", "result");
      detail.style.display = "none";
      btn.onclick = () => {
        if (detail.style.display === "none") {
          [...opts.children].forEach((div) => {
            div.classList.remove("selected");
            const oid = div.dataset.oid;
            if (it.answer.includes(oid)) div.classList.add("correct");
            else if (selected.has(oid)) div.classList.add("wrong");
          });
          const a = it.analysis || {};
          detail.innerHTML = `<b>正确答案：</b>${it.answer.join(", ")}　<b>你选过：</b>${[...selected].join(", ") || "-"}<div class="analysis">${analysisHtml(a, { only: ["requirement", "whyChosen", "whyNotOthers", "mnemonic"] })}</div>`;
          detail.style.display = "block";
          btn.textContent = "收起";
        } else {
          [...opts.children].forEach((div) => div.classList.remove("correct", "wrong"));
          [...opts.children].forEach((div) => { if (selected.has(div.dataset.oid)) div.classList.add("selected"); });
          detail.style.display = "none";
          btn.textContent = "查看答案与解析";
        }
      };
      c.appendChild(btn);
      c.appendChild(detail);
      list.appendChild(c);
    });
  }
  domSel.onchange = load;
  reasonSel.onchange = load;
  await load();
}

boot();
