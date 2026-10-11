// 前端逻辑
const API = (p, opt) => fetch(p, opt).then((r) => r.json());
const state = {
  lang: localStorage.getItem("az305.lang") || "zh",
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
async function boot() {
  state.meta = await API("/api/meta");
  $("#disclaimer").textContent = state.meta.disclaimer;
  $("#langToggle").textContent = state.lang === "zh" ? "EN" : "中文";
  $("#langToggle").onclick = () => {
    state.lang = state.lang === "zh" ? "en" : "zh";
    localStorage.setItem("az305.lang", state.lang);
    $("#langToggle").textContent = state.lang === "zh" ? "EN" : "中文";
    render({ scroll: "preserve" });
  };
  $("#refreshBtn").onclick = () => render({ scroll: "preserve" });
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
  else if (state.tab === "dashboard") await renderDashboard(box);
  else if (state.tab === "map") await renderMap(box);
  else if (state.tab === "errors") await renderErrors(box);
  else if (state.tab === "cards") await renderCards(box);
  else if (state.tab === "design") await renderDesign(box);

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
  an.innerHTML = `
    <h4>1. 题目的真正需求</h4><p>${esc(a.requirement)}</p>
    <h4>2. 决策依据（Well-Architected 五支柱）</h4><p>${esc(a.framework)}</p>
    <h4>3. 为什么选它</h4><p>${esc(a.whyChosen)}</p>
    <h4>4. 为什么不选其他选项</h4><p>${esc(a.whyNotOthers)}</p>
    <h4>5. 设计口诀 / 决策规则</h4><p class="mnemonic">${esc(a.mnemonic)}</p>
    <h4>6. 延伸思考</h4><p>${esc(a.extension)}</p>`;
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

// ---------- 仪表盘 ----------
async function renderDashboard(view) {
  view.appendChild(el("p", "hint", "加载中…"));
  const d = await API("/api/dashboard");
  view.innerHTML = "";

  const s = el("div", "grid");
  s.appendChild(stat("总作答", d.totals.attempts));
  s.appendChild(stat("总正确率", d.totals.attempts ? Math.round((d.totals.correct / d.totals.attempts) * 100) + "%" : "-"));
  s.appendChild(stat("题库题数", d.totals.questionsTotal));
  s.appendChild(stat("考点数", d.totals.pointsTotal));
  view.appendChild(s);

  const w = el("div", "card");
  w.appendChild(el("h3", null, "🎯 前 3 个软肋考点与复习建议"));
  if (!d.weaknesses.length) w.appendChild(el("p", "hint", "还没有数据，先做几组题吧。"));
  d.weaknesses.slice(0, 3).forEach((x) => {
    const item = el("div", "weak-item");
    item.innerHTML = `<span class="score">软肋分 ${x.score}</span>
      <b>${esc(x.nameZh)}</b> <span class="hint">(${x.point})</span><br>
      ${x.labels.map((l) => `<span class="tag">${l}</span>`).join("")}
      <div class="hint">正确率 ${Math.round(x.accuracy * 100)}% · 作答 ${x.attempts} · 平均用时 ${fmtTime(x.avgTimeMs)}</div>
      <div>💡 ${esc(x.suggestion)}</div>`;
    w.appendChild(item);
  });
  view.appendChild(w);

  // 领域统计
  const dc = el("div", "card");
  dc.appendChild(el("h3", null, "按考试领域"));
  const t = el("table");
  t.innerHTML = `<tr><th>领域</th><th>权重</th><th>作答</th><th>正确率</th><th>平均用时</th><th>考点覆盖</th></tr>`;
  d.domains.forEach((dm) => {
    t.innerHTML += `<tr><td>${esc(dm.nameZh)}<br><span class="hint">${esc(dm.weight)}</span></td><td>${dm.weight}</td><td>${dm.attempts}</td><td>${dm.accuracy == null ? "-" : dm.accuracy + "%"}</td><td>${fmtTime(dm.avgTimeMs)}</td><td>${dm.coverage}</td></tr>`;
  });
  dc.appendChild(t);
  view.appendChild(dc);

  // 趋势
  view.appendChild(trendCard("近 7 天趋势", d.trend7));
  view.appendChild(trendCard("近 30 天趋势", d.trend30));

  // 考点明细
  const pc = el("div", "card");
  pc.appendChild(el("h3", null, "按考点明细"));
  const pt = el("table");
  pt.innerHTML = `<tr><th>考点</th><th>掌握度</th><th>作答</th><th>正确率</th><th>软肋分</th></tr>`;
  d.points.filter((p) => p.attempts > 0).sort((a, b) => b.weakness - a.weakness).forEach((p) => {
    pt.innerHTML += `<tr><td>${esc(p.nameZh)}</td><td><span class="badge m-${p.mastery}">${masteryLabel(p.mastery)}</span></td><td>${p.attempts}</td><td>${p.accuracy}%</td><td>${p.weakness}</td></tr>`;
  });
  if (!d.points.some((p) => p.attempts > 0)) pt.innerHTML += `<tr><td colspan="5" class="hint">暂无数据</td></tr>`;
  pc.appendChild(pt);
  view.appendChild(pc);
}

function stat(lbl, num) {
  return el("div", "stat", `<div class="num">${num}</div><div class="lbl">${lbl}</div>`);
}
function trendCard(title, data) {
  const c = el("div", "card");
  c.appendChild(el("h3", null, title));
  const max = Math.max(1, ...data.map((x) => x.attempts));
  const tr = el("div", "trend");
  data.forEach((x) => {
    const col = el("div", "col " + (x.attempts ? "" : "empty"));
    const h = x.attempts ? Math.max(6, (x.attempts / max) * 60) : 2;
    col.style.height = h + "px";
    col.title = `${x.date}: ${x.attempts} 题, 正确率 ${x.accuracy == null ? "-" : Math.round(x.accuracy * 100) + "%"}`;
    if (x.attempts) col.style.background = x.accuracy >= 0.8 ? "var(--accent2)" : x.accuracy >= 0.5 ? "var(--warn)" : "var(--danger)";
    tr.appendChild(col);
  });
  c.appendChild(tr);
  return c;
}

// ---------- 考点地图 ----------
async function renderMap(view) {
  const d = await API("/api/dashboard");
  const byPoint = new Map(d.points.map((p) => [p.point, p]));
  state.meta.taxonomy.domains.forEach((dom) => {
    const card = el("details", "card tree-domain");
    card.open = true;
    const covered = dom.subareas.flatMap((s) => s.points).filter((p) => (byPoint.get(p.id) || {}).attempts > 0).length;
    const total = dom.subareas.flatMap((s) => s.points).length;
    card.appendChild(el("summary", null, `${esc(dom.nameZh)} <span class="hint">(${dom.weight} · 覆盖 ${covered}/${total})</span>`));
    dom.subareas.forEach((sa) => {
      card.appendChild(el("div", "tree-sub", esc(sa.nameZh)));
      sa.points.forEach((p) => {
        const st = byPoint.get(p.id) || { mastery: "unseen", attempts: 0, accuracy: null };
        const line = el("div", "point-line");
        line.innerHTML = `<span class="badge m-${st.mastery}">${masteryLabel(st.mastery)}</span>
          <span class="name">${esc(p.nameZh)}<br><span class="hint">${esc(p.name)}</span></span>
          <span class="hint">${st.attempts ? st.accuracy + "% / " + st.attempts + "题" : "未练"}</span>`;
        card.appendChild(line);
      });
    });
    view.appendChild(card);
  });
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
      c.appendChild(el("div", "q-head", `<span class="pill point">${it.point}</span><span class="pill">错 ${it.wrongCount} 次</span><span class="badge ${it.resolved ? "m-proficient" : "m-weak"}">${it.resolved ? "已解决" : "待复习"}</span>`));
      c.appendChild(el("div", "stem", esc(it.stem)));
      const btn = el("button", "btn secondary", "查看答案与解析");
      const detail = el("div", "result");
      detail.style.display = "none";
      btn.onclick = () => {
        if (detail.style.display === "none") {
          const a = it.analysis || {};
          detail.innerHTML = `<b>正确答案：</b>${it.answer.join(", ")}<div class="analysis">
            <h4>真正需求</h4><p>${esc(a.requirement)}</p>
            <h4>为什么选它</h4><p>${esc(a.whyChosen)}</p>
            <h4>为什么不选其他</h4><p>${esc(a.whyNotOthers)}</p>
            <h4>口诀</h4><p class="mnemonic">${esc(a.mnemonic)}</p></div>`;
          detail.style.display = "block";
          btn.textContent = "收起";
        } else {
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

// ---------- 选型对比卡 ----------
async function renderCards(view) {
  const { cards } = await API("/api/compare-cards");
  cards.forEach((card) => {
    const c = el("div", "card cc-block");
    c.appendChild(el("h3", null, esc(card.title)));
    const t = el("table");
    t.innerHTML = `<tr><th>方案</th><th>最适用场景</th><th>取舍 / 注意</th></tr>`;
    card.rows.forEach((r) => {
      t.innerHTML += `<tr><td><b>${esc(r.option)}</b></td><td>${esc(r.bestFor)}</td><td>${esc(r.tradeoff)}</td></tr>`;
    });
    c.appendChild(t);
    view.appendChild(c);
  });
}

// ---------- 设计推演 ----------
async function renderDesign(view) {
  const { scenarios } = await API("/api/design/scenarios");
  scenarios.forEach((s, idx) => {
    const c = el("div", "card");
    c.appendChild(el("div", "q-head", `<span class="pill point">${s.domain}</span><span class="pill type">设计推演</span>`));
    c.appendChild(el("h3", null, esc(s.title)));
    c.appendChild(el("div", "stem", esc(s.stem)));
    c.appendChild(el("div", "hint", "思考要点（先自己想，再展开参考设计思路）："));
    const ul = el("ul");
    s.tasks.forEach((t) => ul.appendChild(el("li", null, esc(t))));
    c.appendChild(ul);
    const actions = el("div", "ds-actions");
    const reveal = el("button", "btn", "展示参考设计思路");
    const ref = el("div");
    ref.style.display = "none";
    reveal.onclick = () => {
      if (ref.style.display === "none") {
        const r = s.reference;
        ref.innerHTML = `<div class="analysis">
          <h4>真正需求</h4><p>${esc(r.requirement)}</p>
          <h4>五支柱取舍</h4><p>${esc(r.pillars)}</p>
          <h4>参考设计</h4><p>${esc(r.design)}</p>
          <h4>为什么不选其他</h4><p>${esc(r.alternatives)}</p>
          <h4>口诀</h4><p class="mnemonic">${esc(r.mnemonic)}</p>
          <h4>延伸思考</h4><p>${esc(r.extension)}</p></div>`;
        ref.style.display = "block";
        reveal.textContent = "收起参考设计思路";
      } else {
        ref.style.display = "none";
        reveal.textContent = "展示参考设计思路";
      }
    };
    actions.appendChild(reveal);
    c.appendChild(actions);
    c.appendChild(ref);
    view.appendChild(c);
  });
}

boot();
