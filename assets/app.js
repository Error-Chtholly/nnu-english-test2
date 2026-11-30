/* ==========================================================================
 * 学术英语翻译 · 刷题系统  v3
 * 纯静态单页应用：本地双击可用，也适合直接部署到 GitHub Pages
 * 数据保存在浏览器 localStorage，可导入/导出、可一键重置
 * ========================================================================== */
(function () {
  "use strict";

  /* ------------------------------------------------------------------ 常量 */
  const DB_KEY = "nnuquiz.db.v3";
  const LEGACY_KEY = "nnu_quiz_state_v1";
  const RESUME_KEY = "nnuquiz.resume.v3";
  const BANK = window.QUIZ_BANK || { papers: [], meta: {} };

  const APP_VERSION = "3.0";

  /* ------------------------------------------------------------------ 工具 */
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const pad2 = (n) => (n < 10 ? "0" + n : "" + n);
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const uniq = (a) => Array.from(new Set(a));
  const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const fmtClock = (ms) => {
    ms = Math.max(0, ms);
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return (h > 0 ? h + ":" + pad2(m) : pad2(m)) + ":" + pad2(s % 60);
  };
  const fmtDur = (sec) => {
    sec = Math.max(0, Math.round(sec || 0));
    if (sec < 60) return sec + " 秒";
    const m = Math.floor(sec / 60);
    if (m < 60) return m + " 分" + (sec % 60 ? " " + (sec % 60) + " 秒" : "");
    return Math.floor(m / 60) + " 时 " + (m % 60) + " 分";
  };
  const dayKey = (ts) => {
    const d = new Date(ts);
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  };
  const fmtDate = (ts) => {
    if (!ts) return "—";
    const d = new Date(ts);
    return (d.getMonth() + 1) + "/" + d.getDate() + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes());
  };
  const icon = (name, size) =>
    `<svg width="${size || 16}" height="${size || 16}" aria-hidden="true" style="vertical-align:-3px"><use href="#i-${name}"></use></svg>`;
  const CJK = /[\u4e00-\u9fa5]/;

  function download(name, text, mime) {
    const blob = new Blob([text], { type: mime || "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  /* ------------------------------------------------------------------ 题库索引 */
  const Papers = (BANK.papers || []).map((p) => Object.assign({}, p, {
    questions: (p.questions || []).map((q, i) => Object.assign({}, q, {
      id: q.id || `${p.id}-${pad2(q.no || i + 1)}`,
      paper: p.id,
      paperShort: p.shortTitle,
      paperTitle: p.paperTitle,
      indexInPaper: i,
    })),
  }));
  const Qs = Papers.flatMap((p) => p.questions);
  const QMAP = new Map(Qs.map((q) => [q.id, q]));
  const PMAP = new Map(Papers.map((p) => [p.id, p]));
  const META = BANK.meta || {};
  const qOf = (id) => QMAP.get(id);
  const paperOf = (id) => PMAP.get(id);
  const isMC = (q) => q && q.type === "mc";
  const typeName = (q) => (isMC(q) ? "选择题" : (q.direction === "en2zh" ? "英译汉" : "汉译英"));
  const answerOf = (q) => {
    if (isMC(q)) {
      const opt = (q.options || []).find((o) => o.key === q.answer);
      return `${q.answer}. ${opt ? opt.text : ""}`;
    }
    return q.reference || "";
  };
  /** 列表里用的试卷简称：真题卷（一）→ 卷（一） */
  const shortPaper = (q) => {
    const s = q.paperShort || "";
    const m = s.match(/（.+）/);
    if (m) return "卷" + m[0];
    return s.length > 4 ? s.slice(0, 4) : s;
  };
  const optionText = (q, key) => {
    const o = (q.options || []).find((x) => x.key === key);
    return o ? o.text : key;
  };

  /* ------------------------------------------------------------------ 数据层 */
  const blankDB = () => ({
    v: 3,
    attempts: [],
    wrong: {},
    fav: {},
    notes: {},
    sessions: [],
    progress: {},
    settings: {
      theme: "light",
      font: "m",
      autoNext: false,
      showTimer: true,
      wrongRule: "once",
      dailyGoal: 40,
      showAnalysis: true,
    },
    createdAt: Date.now(),
  });

  let DB = blankDB();

  function loadDB() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        DB = Object.assign(blankDB(), d);
        DB.settings = Object.assign(blankDB().settings, d.settings || {});
        return;
      }
      // 迁移旧版本（v1 离线模式）数据
      const old = localStorage.getItem(LEGACY_KEY);
      if (old) {
        const o = JSON.parse(old);
        const db = blankDB();
        (o.attempts || []).forEach((a) => db.attempts.push({
          qid: a.qid, paper: a.paper, mode: a.mode || "practice", ts: a.ts,
          chosen: a.chosen, correct: typeof a.correct === "number" ? a.correct : (a.correct ? 1 : 0),
          self: a.selfResult || null, dur: a.duration || 0,
        }));
        (o.wrong || []).forEach((w) => { db.wrong[w.qid] = { count: w.count || 1, ts: w.ts, lastTs: w.lastTs || w.ts, streak: 0 }; });
        (o.fav || []).forEach((f) => { db.fav[f.qid] = f.ts || Date.now(); });
        (o.notes || []).forEach((n) => { db.notes[n.qid] = { text: n.text, ts: n.ts || Date.now() }; });
        (o.sessions || []).forEach((s) => db.sessions.push(s));
        (o.settings || []).forEach((s) => { if (s.key === "theme") db.settings.theme = s.value; });
        DB = db;
        saveDB(true);
      }
    } catch (e) {
      console.warn("读取本地数据失败，已使用空数据", e);
      DB = blankDB();
    }
  }

  let saveTimer = null;
  function saveDB(now) {
    const run = () => {
      try {
        localStorage.setItem(DB_KEY, JSON.stringify(DB));
      } catch (e) {
        toast("本地存储写入失败（可能已满），请在数据管理中导出备份", "bad");
      }
    };
    if (now) { run(); return; }
    clearTimeout(saveTimer);
    saveTimer = setTimeout(run, 80);
  }

  function storageSize() {
    try {
      const raw = localStorage.getItem(DB_KEY) || "";
      return new Blob([raw]).size;
    } catch { return 0; }
  }
  const fmtSize = (b) => (b < 1024 ? b + " B" : b < 1048576 ? (b / 1024).toFixed(1) + " KB" : (b / 1048576).toFixed(2) + " MB");

  /* ------------------------------------------------------------------ 业务规则 */
  function recordAnswer(q, chosen, correct, self, mode, ts) {
    ts = ts || Date.now();
    DB.attempts.push({
      qid: q.id, paper: q.paper, mode: mode || "practice", ts,
      chosen: chosen == null ? null : String(chosen), correct, self: self || null, dur: 0,
    });
    if (DB.attempts.length > 20000) DB.attempts = DB.attempts.slice(-20000);

    const p = DB.progress[q.id] || { seen: 0, right: 0, wrong: 0, streak: 0, last: 0, ts: 0 };
    p.seen += 1;
    p.right += correct >= 1 ? 1 : 0;
    p.wrong += correct > 0 ? 0 : 1;
    p.last = correct >= 1 ? 1 : (correct > 0 ? 0.5 : 0);
    p.ts = ts;

    if (correct >= 1) {
      p.streak = (p.streak || 0) + 1;
      const w = DB.wrong[q.id];
      if (w) {
        const need = DB.settings.wrongRule === "twice" ? 2 : 1;
        if (p.streak >= need) delete DB.wrong[q.id];
        else w.lastTs = ts;
      }
    } else {
      p.streak = 0;
      const w = DB.wrong[q.id] || { count: 0, ts, lastTs: ts, streak: 0 };
      w.count = (w.count || 0) + 1;
      w.lastTs = ts;
      DB.wrong[q.id] = w;
    }
    DB.progress[q.id] = p;
    saveDB();
  }

  const wrongIds = () => Object.keys(DB.wrong).filter((id) => QMAP.has(id));
  const favIds = () => Object.keys(DB.fav).filter((id) => QMAP.has(id));
  const noteIds = () => Object.keys(DB.notes).filter((id) => QMAP.has(id));

  function stats() {
    const at = DB.attempts;
    const total = at.length;
    const correctSum = sum(at, (a) => Number(a.correct) || 0);
    const todayK = dayKey(Date.now());
    const todayCount = at.filter((a) => dayKey(a.ts) === todayK).length;
    const seenQ = new Set(at.map((a) => a.qid));
    const mastered = Qs.filter((q) => {
      const p = DB.progress[q.id];
      return p && p.last === 1;
    }).length;

    const daySet = new Set(at.map((a) => dayKey(a.ts)));
    let streak = 0;
    const d = new Date();
    for (let i = 0; i < 500; i++) {
      const k = dayKey(d.getTime());
      if (daySet.has(k)) streak++;
      else if (i > 0) break;
      d.setDate(d.getDate() - 1);
    }

    const perPaper = Papers.map((p) => {
      const ids = new Set(p.questions.map((q) => q.id));
      const rows = at.filter((a) => ids.has(a.qid));
      const done = new Set(rows.map((a) => a.qid)).size;
      return {
        paper: p, total: p.questions.length, done,
        attempts: rows.length,
        accuracy: pct(sum(rows, (a) => Number(a.correct) || 0), rows.length),
        wrong: wrongIds().filter((id) => qOf(id).paper === p.id).length,
        mastered: p.questions.filter((q) => (DB.progress[q.id] || {}).last === 1).length,
      };
    });

    const byType = { mc: { n: 0, c: 0 }, trans: { n: 0, c: 0 } };
    const bySection = {};
    for (const a of at) {
      const q = qOf(a.qid);
      if (!q) continue;
      const t = isMC(q) ? "mc" : "trans";
      byType[t].n++; byType[t].c += Number(a.correct) || 0;
      const sec = q.section || "其他";
      bySection[sec] = bySection[sec] || { n: 0, c: 0 };
      bySection[sec].n++; bySection[sec].c += Number(a.correct) || 0;
    }

    const days = [];
    for (let i = 13; i >= 0; i--) {
      const dt = new Date(); dt.setDate(dt.getDate() - i);
      const k = dayKey(dt.getTime());
      days.push({ key: k, label: (dt.getMonth() + 1) + "/" + dt.getDate(), count: at.filter((a) => dayKey(a.ts) === k).length });
    }

    return {
      total, correctSum, rate: pct(correctSum, total),
      distinct: seenQ.size, mastered, todayCount, streak,
      wrong: wrongIds().length, fav: favIds().length, notes: noteIds().length,
      perPaper, byType, bySection, days,
      sessions: DB.sessions.slice().sort((a, b) => b.ts - a.ts),
      questions: Qs.length,
      goal: DB.settings.dailyGoal || 40,
    };
  }

  /* ------------------------------------------------------------------ 路由 */
  const S = {
    route: "home",
    params: {},
    session: null,
    exam: null,
    report: null,
    ui: { sheet: false, noteOpen: false, searchQ: "" },
    setup: { range: "all", paper: "all", type: "all", order: "seq", count: "0", mode: "answer" },
    examCfg: { paper: "p1", minutes: "90", scope: "full" },
    filters: { wrongPaper: "all", wrongType: "all", wrongSort: "recent", wrongQ: "", favQ: "", favPaper: "all" },
  };

  function parseHash() {
    const h = (location.hash || "#/home").replace(/^#\/?/, "");
    const [path, query] = h.split("?");
    const seg = path.split("/").filter(Boolean);
    return { route: seg[0] || "home", params: seg.slice(1), query: query || "" };
  }

  function go(route, params) {
    const p = params && params.length ? "/" + params.join("/") : "";
    const target = "#/" + route + p;
    if (location.hash === target) render();
    else location.hash = target;
  }

  function onRouteChange() {
    const { route, params } = parseHash();
    if ((route === "run" || route === "report") && !S.session && !S.report) { go("home"); return; }
    if ((route === "examrun") && !S.exam) { go("home"); return; }
    if ((route === "result") && !S.report) { go("home"); return; }
    S.route = route;
    S.params = params;
    if (route !== "run" && route !== "examrun") S.ui.sheet = false;
    render();
    window.scrollTo(0, 0);
  }

  /* ------------------------------------------------------------------ UI 组件 */
  function toast(msg, type) {
    const box = $("#toasts");
    const el = document.createElement("div");
    el.className = "toast" + (type ? " " + type : "");
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => {
      el.style.transition = "opacity .22s, transform .22s";
      el.style.opacity = "0"; el.style.transform = "translateY(6px)";
      setTimeout(() => el.remove(), 240);
    }, 2100);
  }

  let overlayClose = null;

  function closeOverlay() {
    const root = $("#overlay-root");
    root.innerHTML = "";
    const cb = overlayClose;
    overlayClose = null;
    if (cb) cb();
  }

  function openModal(opts) {
    const root = $("#overlay-root");
    const foot = (opts.actions || []).map((a, i) =>
      `<button class="btn ${a.cls || ""}" data-macted="${i}">${a.label}</button>`).join("");
    root.innerHTML = `
      <div class="mask" data-mask="1">
        <div class="modal" role="dialog" aria-modal="true">
          <h3>${esc(opts.title || "")}</h3>
          <div class="modal-body">${opts.body || ""}</div>
          <div class="modal-foot">${foot}</div>
        </div>
      </div>`;
    overlayClose = opts.onClose || null;
    $$("[data-macted]", root).forEach((btn) => {
      btn.addEventListener("click", () => {
        const a = (opts.actions || [])[Number(btn.dataset.macted)];
        const keep = a && a.onClick ? a.onClick(root) : false;
        if (!keep) closeOverlay();
      });
    });
    const mask = $("[data-mask]", root);
    mask.addEventListener("click", (e) => { if (e.target === mask) closeOverlay(); });
    if (opts.onMount) opts.onMount(root);
  }

  function confirmBox(opts) {
    return new Promise((resolve) => {
      let done = false;
      openModal({
        title: opts.title,
        body: `<p>${opts.message}</p>${opts.note ? `<div class="danger-box">${opts.note}</div>` : ""}`,
        actions: [
          { label: "取消", cls: "ghost", onClick: () => { if (!done) { done = true; resolve(false); } } },
          { label: opts.confirmLabel || "确定", cls: opts.danger ? "solid-danger" : "primary", onClick: () => { if (!done) { done = true; resolve(true); } } },
        ],
        onClose: () => { if (!done) { done = true; resolve(false); } },
      });
    });
  }

  function typedConfirm(word, opts) {
    return new Promise((resolve) => {
      let done = false;
      openModal({
        title: opts.title,
        body: `
          <p>${opts.message}</p>
          <div class="danger-box">删除后无法恢复，建议先到「数据管理」导出备份。</div>
          <div class="field" style="margin-top:12px">
            <label>请输入「${esc(word)}」确认操作</label>
            <input class="input" id="typed-input" autocomplete="off" placeholder="${esc(word)}">
          </div>`,
        actions: [
          { label: "取消", cls: "ghost", onClick: () => { if (!done) { done = true; resolve(false); } } },
          {
            label: opts.confirmLabel || "确认删除", cls: "solid-danger",
            onClick: (root) => {
              const v = ($("#typed-input", root) || {}).value || "";
              if (v.trim() !== word) { toast("输入不一致，已取消", "bad"); return true; }
              if (!done) { done = true; resolve(true); }
            },
          },
        ],
        onClose: () => { if (!done) { done = true; resolve(false); } },
        onMount: (root) => setTimeout(() => { const i = $("#typed-input", root); if (i) i.focus(); }, 30),
      });
    });
  }

  /* ------------------------------------------------------------------ 壳渲染 */
  const NAV = [
    { group: "刷题" },
    { route: "home", label: "首页", icon: "home" },
    { route: "practice", label: "开始练习", icon: "pen" },
    { route: "exam", label: "模拟考试", icon: "clock" },
    { route: "papers", label: "试卷浏览", icon: "book" },
    { group: "复习" },
    { route: "wrong", label: "错题本", icon: "x", count: "wrong" },
    { route: "fav", label: "收藏夹", icon: "star", count: "fav" },
    { route: "notes", label: "笔记", icon: "note", count: "notes" },
    { group: "数据" },
    { route: "stats", label: "学习统计", icon: "chart" },
    { route: "search", label: "题目搜索", icon: "search" },
    { route: "data", label: "数据管理", icon: "db" },
    { route: "settings", label: "设置", icon: "cog" },
    { route: "help", label: "使用说明", icon: "help" },
  ];

  const TAB = [
    { route: "home", label: "首页", icon: "home" },
    { route: "practice", label: "练习", icon: "pen" },
    { route: "wrong", label: "错题", icon: "x", count: "wrong" },
    { route: "stats", label: "统计", icon: "chart" },
    { route: "data", label: "我的", icon: "cog" },
  ];

  const ROUTE_ALIAS = { run: "practice", report: "practice", examrun: "exam", result: "exam", "paper": "papers" };

  function renderChrome() {
    const st = stats();
    const active = ROUTE_ALIAS[S.route] || S.route;
    $("#sidebar").innerHTML = NAV.map((n) => {
      if (n.group) return `<div class="side-group">${n.group}</div>`;
      const c = n.count ? st[n.count] : 0;
      return `<button class="nav-item ${n.route === active ? "active" : ""}" data-act="nav" data-route="${n.route}">
        ${icon(n.icon, 17)}<span>${n.label}</span>${c ? `<span class="nav-count">${c}</span>` : ""}</button>`;
    }).join("") + `
      <div class="sidebar-foot">
        <button class="btn block danger" data-act="reset-all">${icon("trash", 15)} 重置学习数据</button>
        <div class="small muted center" style="margin-top:8px">v${APP_VERSION} · 数据存本地</div>
      </div>`;

    $("#tabbar").innerHTML = TAB.map((t) => {
      const c = t.count ? st[t.count] : 0;
      return `<button class="tab ${t.route === active ? "active" : ""}" data-act="nav" data-route="${t.route}">
        ${icon(t.icon, 19)}<span>${t.label}</span>${c ? `<span class="tab-dot">${c > 99 ? "99+" : c}</span>` : ""}</button>`;
    }).join("");
  }

  function applyTheme() {
    const t = DB.settings.theme === "auto"
      ? (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : DB.settings.theme;
    document.documentElement.setAttribute("data-theme", t === "dark" ? "dark" : "light");
    document.documentElement.setAttribute("data-font", DB.settings.font || "m");
    const btn = $("#btn-theme");
    if (btn) btn.innerHTML = t === "dark" ? icon("sun", 17) : icon("moon", 17);
  }

  function render() {
    renderChrome();
    applyTheme();
    const map = {
      home: viewHome, practice: viewPracticeSetup, run: viewRun, report: viewReport,
      exam: viewExamSetup, examrun: viewExamRun, result: viewResult,
      wrong: viewWrong, fav: viewFav, notes: viewNotes,
      stats: viewStats, search: viewSearch, data: viewData, settings: viewSettings,
      help: viewHelp, papers: viewPapers, paper: viewPaperDetail,
    };
    const fn = map[S.route] || viewHome;
    $("#main").innerHTML = fn();
    if (S.route === "run" || S.route === "examrun") {
      tickTimers();
      if (!timerId) timerId = setInterval(tickTimers, 1000);
      if (S.ui.sheet) renderSheet();
    } else if (timerId) {
      clearInterval(timerId); timerId = null;
    }
  }

  /* ------------------------------------------------------------------ 练习会话 */
  function makeSession(opts) {
    const ids = opts.ids.filter((id) => QMAP.has(id));
    if (!ids.length) { toast("没有符合条件的题目", "bad"); return null; }
    return {
      mode: opts.mode || "practice",
      title: opts.title || "练习",
      paper: opts.paper || "all",
      ids,
      idx: 0,
      answers: {},
      flags: {},
      review: !!opts.review,
      startTs: Date.now(),
      endTs: 0,
      limitMs: opts.limitMs || 0,
      scored: false,
    };
  }

  function startSession(session) {
    if (!session) return;
    S.session = session;
    S.report = null;
    if (session.mode === "exam") {
      S.exam = session;
      go("examrun");
    } else {
      go("run");
    }
    saveResume();
  }

  function saveResume() {
    try {
      const s = S.session;
      if (!s || s.mode === "review") return;
      localStorage.setItem(RESUME_KEY, JSON.stringify({
        mode: s.mode, title: s.title, paper: s.paper, ids: s.ids, idx: s.idx,
        answers: s.answers, flags: s.flags, startTs: s.startTs, limitMs: s.limitMs,
        savedAt: Date.now(),
      }));
    } catch { /* ignore */ }
  }

  function loadResume() {
    try {
      const raw = localStorage.getItem(RESUME_KEY);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || !Array.isArray(d.ids) || !d.ids.length) return null;
      if (Date.now() - (d.savedAt || 0) > 7 * 24 * 3600e3) return null;
      if (!d.ids.every((id) => QMAP.has(id))) return null;
      return d;
    } catch { return null; }
  }
  function clearResume() { try { localStorage.removeItem(RESUME_KEY); } catch { /* ignore */ } }

  /* ------------------------------------------------------------------ 首页 */
  function viewHome() {
    const st = stats();
    const resume = loadResume();
    const goalPct = Math.min(100, (st.todayCount / st.goal) * 100);
    const R = 40, C = 2 * Math.PI * R;

    const paperCards = st.perPaper.map((p) => {
      const prog = pct(p.done, p.total);
      return `<div class="card paper-card">
        <div class="pc-top">
          <h3>${esc(p.paper.shortTitle)}</h3>
          <span class="chip">${p.total} 题</span>
          ${p.wrong ? `<span class="chip bad">错 ${p.wrong}</span>` : ""}
        </div>
        <div class="pc-meta"><span>已练 ${p.done}/${p.total}</span><span>${p.attempts ? "正确率 " + p.accuracy + "%" : "未开始"}</span></div>
        <div class="bar ${prog >= 100 ? "ok" : ""}"><i style="width:${prog}%"></i></div>
        <div class="pc-actions">
          <button class="btn sm primary" data-act="paper-practice" data-paper="${p.paper.id}">${icon("play", 12)}练习</button>
          <button class="btn sm" data-act="paper-exam" data-paper="${p.paper.id}">考试</button>
          <button class="btn sm ghost" data-act="paper-review" data-paper="${p.paper.id}">背题</button>
          <button class="btn sm ghost" data-act="nav-paper" data-p="${p.paper.id}">详情</button>
        </div>
      </div>`;
    }).join("");

    return `
      <section class="hero">
        <div class="hero-top">
          <div style="flex:1;min-width:260px">
            <h1>${esc(META.title || "学术英语翻译题库")}</h1>
            <p>${esc(META.description || "")} · 共 ${st.questions} 题。做题记录保存在本机浏览器，可随时导出备份或一键重置。</p>
            <div class="hero-actions">
              ${resume ? `<button class="btn solid" data-act="resume">${icon("play", 15)}继续上次练习</button>` : ""}
              <button class="btn ${resume ? "" : "solid"}" data-act="nav" data-route="practice">${icon("pen", 15)}开始练习</button>
              <button class="btn" data-act="nav" data-route="exam">${icon("clock", 15)}模拟考试</button>
              ${st.wrong ? `<button class="btn" data-act="practice-wrong">${icon("x", 15)}错题重练（${st.wrong}）</button>` : ""}
            </div>
          </div>
          <div class="goal-ring">
            <svg width="92" height="92" viewBox="0 0 92 92">
              <circle cx="46" cy="46" r="${R}" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="7"/>
              <circle cx="46" cy="46" r="${R}" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round"
                stroke-dasharray="${C}" stroke-dashoffset="${C - (C * goalPct) / 100}"/>
            </svg>
            <div class="ring-txt"><b>${st.todayCount}</b><span>/ ${st.goal} 今日</span></div>
          </div>
        </div>
        <div class="hero-stats">
          <div class="hero-stat"><b>${st.streak}</b><span>连续练习天数</span></div>
          <div class="hero-stat"><b>${st.rate}%</b><span>总体正确率</span></div>
          <div class="hero-stat"><b>${st.mastered}</b><span>已掌握题数</span></div>
          <div class="hero-stat"><b>${st.wrong}</b><span>待复习错题</span></div>
        </div>
      </section>

      ${resume ? `<div class="card card-pad" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
        <span class="chip warn">未完成</span>
        <div style="flex:1;min-width:200px"><b>${esc(resume.title || "上次练习")}</b>
          <div class="small muted">已完成 ${Object.keys(resume.answers || {}).length}/${resume.ids.length} 题 · ${fmtDate(resume.savedAt)}</div></div>
        <button class="btn primary sm" data-act="resume">继续</button>
        <button class="btn sm danger" data-act="discard-resume">放弃并重新开始</button>
      </div>` : ""}

      <div class="grid g4" style="margin-top:14px">
        ${statCard("题库总量", st.questions, "题")}
        ${statCard("已练题数", st.distinct, "/ " + st.questions)}
        ${statCard("今日练习", st.todayCount, "次")}
        ${statCard("考试记录", st.sessions.filter((s) => s.mode === "exam").length, "场")}
      </div>

      <div class="card card-pad" style="margin-top:14px">
        <div class="row-line" style="justify-content:space-between;margin-bottom:10px">
          <div><div class="card-title">快捷入口</div><div class="card-sub">按场景直接开刷</div></div>
        </div>
        <div class="quick-grid">
          ${quickBtn("refresh", "随机 20 题", "全库乱序抽查", "random20")}
          ${quickBtn("x", "只刷错题", st.wrong + " 道待复习", "practice-wrong")}
          ${quickBtn("star", "只刷收藏", st.fav + " 道已收藏", "practice-fav")}
          ${quickBtn("grid", "没做过的题", (st.questions - st.distinct) + " 道未练", "practice-unseen")}
          ${quickBtn("flag", "做错过的题", "含已从错题本移出的", "practice-everwrong")}
          ${quickBtn("book", "背题模式", "直接看答案与解析", "practice-review")}
        </div>
      </div>

      <div class="page-head" style="margin-top:20px;margin-bottom:10px">
        <div><div class="page-title" style="font-size:1.1rem">试卷</div>
          <div class="page-desc">点击进入，或到「试卷浏览」查看完整卷面</div></div>
        <div class="grow"></div>
        <button class="btn sm" data-act="nav" data-route="papers">全部试卷</button>
      </div>
      <div class="grid g3">${paperCards}</div>

      ${st.sessions.length ? `
      <div class="card" style="margin-top:16px">
        <div class="card-head"><div class="card-title">最近记录</div></div>
        <div class="list">${st.sessions.slice(0, 5).map(sessionRow).join("")}</div>
      </div>` : ""}`;
  }

  function statCard(k, v, suffix) {
    return `<div class="card stat-card"><div class="k">${esc(k)}</div><div class="v">${v}${suffix ? `<small>${esc(suffix)}</small>` : ""}</div></div>`;
  }
  function quickBtn(iconName, title, sub, act) {
    return `<button class="quick" data-act="${act}">
      <span class="qi">${icon(iconName, 17)}</span>
      <span><b>${title}</b><span>${sub}</span></span></button>`;
  }
  function sessionRow(s) {
    const modeName = { practice: "练习", wrong: "错题重练", fav: "收藏重练", exam: "模拟考试", review: "背题", custom: "自定义" }[s.mode] || s.mode;
    const p = s.paper && s.paper !== "all" ? (paperOf(s.paper) || {}).shortTitle : "全部题目";
    return `<div class="list-row">
      <div class="lr-idx">${fmtDate(s.ts)}</div>
      <div class="lr-body"><div class="lr-title">${esc(modeName)} · ${esc(p || "")}</div>
        <div class="lr-meta"><span>${s.total} 题</span><span>正确 ${Math.round((Number(s.correct) || 0) * 10) / 10}</span>
        ${s.score != null ? `<span>得分 ${s.score}</span>` : ""}<span>用时 ${fmtDur(s.dur)}</span></div></div>
    </div>`;
  }

  /* ------------------------------------------------------------------ 练习设置 */
  function rangePool() {
    const s = S.setup;
    let list = Qs.slice();
    if (s.range === "paper") {
      if (s.paper !== "all") list = list.filter((q) => q.paper === s.paper);
    } else if (s.range === "wrong") {
      list = wrongIds().map(qOf);
    } else if (s.range === "fav") {
      list = favIds().map(qOf);
    } else if (s.range === "unseen") {
      list = list.filter((q) => !(DB.progress[q.id] || {}).seen);
    } else if (s.range === "everwrong") {
      list = list.filter((q) => (DB.progress[q.id] || {}).wrong > 0);
    }
    if (s.type === "mc") list = list.filter(isMC);
    if (s.type === "trans") list = list.filter((q) => !isMC(q));
    return list.filter(Boolean);
  }

  function viewPracticeSetup() {
    const s = S.setup;
    const pool = rangePool();
    const ranges = [
      ["all", "全部题目"], ["paper", "按试卷"], ["wrong", "错题本"], ["fav", "收藏夹"],
      ["unseen", "没做过"], ["everwrong", "做错过"],
    ];
    const paperOpts = [`<option value="all"${s.paper === "all" ? " selected" : ""}>全部试卷</option>`].concat(
      Papers.map((p) => `<option value="${p.id}"${s.paper === p.id ? " selected" : ""}>${esc(p.shortTitle)}</option>`)).join("");
    const counts = ["0", "10", "20", "30", "50", "100"];

    return `
      <div class="page-head">
        <div><h2 class="page-title">开始练习</h2>
          <p class="page-desc">选好范围直接开刷；答题即时判分并显示解析</p></div>
        <div class="grow"></div>
        <button class="btn sm" data-act="nav" data-route="papers">按试卷浏览</button>
      </div>

      <div class="grid g2" style="align-items:start">
        <div class="card card-pad stack">
          <div class="field">
            <label>题目范围</label>
            <div class="seg" id="range-seg">
              ${ranges.map(([v, l]) => `<button data-range="${v}" class="${s.range === v ? "on" : ""}">${l}</button>`).join("")}
            </div>
          </div>
          <div class="grid g2" style="gap:10px">
            <div class="field"><label>试卷</label><select class="input" id="setup-paper">${paperOpts}</select></div>
            <div class="field"><label>题型</label>
              <select class="input" id="setup-type">
                <option value="all"${s.type === "all" ? " selected" : ""}>全部题型</option>
                <option value="mc"${s.type === "mc" ? " selected" : ""}>仅选择题</option>
                <option value="trans"${s.type === "trans" ? " selected" : ""}>仅句子翻译</option>
              </select></div>
            <div class="field"><label>顺序</label>
              <select class="input" id="setup-order">
                <option value="seq"${s.order === "seq" ? " selected" : ""}>按卷面顺序</option>
                <option value="random"${s.order === "random" ? " selected" : ""}>随机打乱</option>
                <option value="wrongfirst"${s.order === "wrongfirst" ? " selected" : ""}>错题优先</option>
              </select></div>
            <div class="field"><label>题量</label>
              <select class="input" id="setup-count">
                ${counts.map((c) => `<option value="${c}"${s.count === c ? " selected" : ""}>${c === "0" ? "全部题目" : c + " 题"}</option>`).join("")}
              </select></div>
            <div class="field"><label>模式</label>
              <select class="input" id="setup-mode">
                <option value="answer"${s.mode === "answer" ? " selected" : ""}>作答模式（判分）</option>
                <option value="review"${s.mode === "review" ? " selected" : ""}>背题模式（直接看答案）</option>
              </select></div>
          </div>
          <hr class="hr">
          <div class="row-line">
            <span class="muted small">当前范围</span>
            <b style="font-size:1.3rem">${pool.length}</b><span class="muted small">题</span>
            <div class="grow"></div>
            <button class="btn primary lg" data-act="start-practice" ${pool.length ? "" : "disabled"}>${icon("play", 15)}开始练习</button>
          </div>
          <div class="small muted">背题模式不计入练习记录；作答模式答错会自动进错题本。</div>
        </div>

        <div class="stack">
          <div class="card card-pad">
            <div class="card-title">五套试卷</div>
            <div class="list" style="margin-top:8px">
              ${Papers.map((p) => `
                <div class="list-row" style="padding:10px 0">
                  <div class="lr-idx">${p.questionCount} 题</div>
                  <div class="lr-body"><div class="lr-title">${esc(p.shortTitle)}</div>
                    <div class="lr-meta"><span>选择 ${p.mcCount}</span><span>翻译 ${p.transCount}</span><span>${p.kind === "exam" ? "真题卷" : "自测题"}</span></div></div>
                  <div class="lr-acts"><button class="btn sm" data-act="paper-practice" data-paper="${p.id}">练习</button></div>
                </div>`).join("")}
            </div>
          </div>
          <div class="card card-pad">
            <div class="card-title">智能推荐</div>
            <div class="stack" style="margin-top:8px">
              <button class="btn block" data-act="practice-wrong" ${wrongIds().length ? "" : "disabled"}>错题本重练（${wrongIds().length}）</button>
              <button class="btn block" data-act="practice-unseen" ${Qs.length - stats().distinct ? "" : "disabled"}>只练没做过的 ${Qs.length - stats().distinct} 题</button>
              <button class="btn block" data-act="practice-everwrong">把做错过的题重刷一遍</button>
              <button class="btn block" data-act="random20">随机 20 题热身</button>
            </div>
          </div>
        </div>
      </div>`;
  }

  /* ------------------------------------------------------------------ 答题（练习 & 考试共用） */
  let timerId = null;

  function currentSession() { return S.session; }
  function curQ() {
    const s = S.session;
    if (!s) return null;
    return qOf(s.ids[s.idx]);
  }
  function isExamRun() { return S.route === "examrun"; }

  function tickTimers() {
    const s = S.session;
    if (!s) return;
    const el = $("#run-clock");
    if (el && DB.settings.showTimer) {
      el.textContent = s.mode === "exam" && s.limitMs
        ? fmtClock(s.limitMs - (Date.now() - s.startTs))
        : fmtClock(Date.now() - s.startTs);
    }
    if (s.mode === "exam" && s.limitMs) {
      const left = s.limitMs - (Date.now() - s.startTs);
      if (el) el.classList.toggle("low", left < 5 * 60000);
      if (left <= 0) {
        toast("考试时间到，自动交卷", "bad");
        submitExam(true);
      }
    }
  }

  function answeredCount(s) {
    return s.ids.filter((id) => {
      const a = s.answers[id];
      return a && (a.chosen != null || a.correct != null || a.self);
    }).length;
  }

  function viewRun() {
    const s = S.session;
    if (!s) return `<div class="empty">没有进行中的练习</div>`;
    const q = curQ();
    if (!q) return `<div class="empty">题目已结束</div>`;
    const exam = s.mode === "exam";
    const a = s.answers[q.id];
    const isFav = !!DB.fav[q.id];
    const note = (DB.notes[q.id] || {}).text || "";
    const idx = s.idx + 1;
    const total = s.ids.length;
    const done = answeredCount(s);
    const correctN = s.ids.filter((id) => (s.answers[id] || {}).correct >= 1).length;

    let body;
    if (s.review) body = renderReview(q, note);
    else if (isMC(q)) body = renderMC(q, a, exam);
    else body = renderTrans(q, a, exam, s);

    const canPrev = s.idx > 0;
    const canNext = s.idx < total - 1;
    const answered = !!a && (a.correct != null || (exam && a.chosen != null) || (exam && a.raw != null) || (a.chosen != null));

    return `
      <div class="runner">
        <div class="runner-bar">
          <button class="btn ghost sm" data-act="exit-run">${icon("left", 14)}退出</button>
          <div class="progress-wrap">
            <div class="progress-lbl"><span>第 ${idx} / ${total} 题</span><span>${exam ? `已答 ${done}` : `已答 ${done} · 对 ${correctN}`}</span></div>
            <div class="bar"><i style="width:${pct(done, total)}%"></i></div>
          </div>
          ${DB.settings.showTimer ? `<span class="timer" id="run-clock">00:00</span>` : ""}
          <button class="icon-btn" data-act="toggle-sheet" title="答题卡">${icon("grid", 16)}</button>
          <button class="icon-btn ${isFav ? "on" : ""}" data-act="toggle-fav" title="收藏（F）">${icon(isFav ? "star-fill" : "star", 16)}</button>
          <button class="icon-btn" data-act="toggle-note" title="笔记">${icon("note", 16)}</button>
        </div>

        <div class="card qcard">
          <div class="q-head">
            <span class="chip brand">${esc(q.paperShort)}</span>
            <span class="chip">第 ${q.no} 题</span>
            <span class="chip">${typeName(q)}</span>
            <span class="chip">${q.points} 分</span>
            ${q.section && q.section !== typeName(q) ? `<span class="muted small">${esc(q.section)}</span>` : ""}
            ${s.flags[q.id] ? `<span class="chip warn">${icon("flag", 11)} 已标记</span>` : ""}
          </div>
          <div class="q-stem ${CJK.test(q.stem) ? "zh" : ""}">${esc(q.stem)}</div>
          ${q.prompt ? `<div class="q-prompt">${esc(q.prompt)}</div>` : ""}
          ${body}
        </div>

        ${S.ui.noteOpen ? notePanel(q, note) : ""}

        <div class="runner-foot">
          <button class="btn" data-act="prev-q" ${canPrev ? "" : "disabled"}>${icon("left", 14)}上一题</button>
          <button class="btn ghost" data-act="flag-q">${icon("flag", 14)}${s.flags[q.id] ? "取消标记" : "标记"}</button>
          <div class="grow"></div>
          ${!exam && !s.review && !answered ? `<span class="muted small">${isMC(q) ? "选择选项即判分" : "写完点「对照参考答案」"}</span>` : ""}
          ${canNext
            ? `<button class="btn primary" data-act="next-q">下一题${icon("right", 14)}</button>`
            : `<button class="btn primary" data-act="finish-run">${exam ? "交卷" : "完成练习"}${icon("check", 14)}</button>`}
        </div>
      </div>`;
  }

  function renderMC(q, a, exam) {
    const opts = (q.options || []).map((o) => {
      let cls = "opt";
      if (a && !exam) {
        if (o.key === q.answer) cls += " right";
        else if (a.chosen === o.key) cls += " wrong";
        else cls += " dim";
      } else if (a && a.chosen === o.key) cls += " sel";
      return `<button class="${cls}" data-act="choose" data-key="${o.key}" ${a && !exam ? "disabled" : ""}>
        <span class="key">${esc(o.key)}</span><span class="txt">${esc(o.text)}</span></button>`;
    }).join("");

    let tail = "";
    if (a && !exam) {
      const ok = a.correct >= 1;
      tail = `
        <div class="verdict ${ok ? "ok" : "bad"}">
          ${icon(ok ? "check" : "x", 16)}${ok ? "回答正确" : "回答错误"}　正确答案 <b>${esc(q.answer)}</b>
          ${a.chosen && a.chosen !== q.answer ? `（你选了 ${esc(a.chosen)}）` : ""}
        </div>
        ${analysisBox(q)}`;
    }
    return `<div class="opts">${opts}</div>${tail}`;
  }

  function renderTrans(q, a, exam, s) {
    const revealed = !!a;
    const target = q.direction === "en2zh" ? "你的中文译文" : "你的英文译文";
    const draft = (s && s.drafts && s.drafts[q.id]) || "";
    const mine = a && a.chosen != null ? a.chosen : draft;
    const graded = a && a.correct != null;

    if (exam) {
      return `<div class="field" style="margin-top:16px">
        <label>${target}</label>
        <textarea class="input" id="trans-input" data-qid="${q.id}" placeholder="在这里作答，切换题目会自动保存">${esc(mine || "")}</textarea>
      </div>`;
    }

    const verdict = graded ? `
      <div class="verdict ${a.correct >= 1 ? "ok" : a.correct > 0 ? "warn" : "bad"}">
        ${icon(a.correct >= 1 ? "check" : "x", 16)}
        ${a.correct >= 1 ? "已记为掌握" : a.correct > 0 ? "已记为“基本正确”，仍留在错题本" : "已记为错误，已加入错题本"}
      </div>` : revealed ? `<div class="verdict warn">${icon("book", 16)}已显示参考译文，请对照后自评</div>` : "";

    return `
      <div class="field" style="margin-top:16px">
        <label>${target}</label>
        <textarea class="input" id="trans-input" data-qid="${q.id}" ${graded ? "disabled" : ""}
          placeholder="先自己写一遍，再点下面的按钮对照参考答案">${esc(mine || "")}</textarea>
        ${!revealed ? `<div class="row-line" style="margin-top:8px">
          <button class="btn primary" data-act="reveal-trans">对照参考答案</button>
          <span class="muted small">也可以直接跳过，之后在错题本里复习</span>
        </div>` : ""}
        ${verdict}
        ${revealed ? `
          <div class="analysis">
            <div class="ah">参考译文</div>
            <p class="${q.direction === "en2zh" ? "" : "q-answer-text"}">${esc(q.reference || "")}</p>
            ${q.explain ? `<div class="ah" style="margin-top:10px">评分提示</div><p>${esc(q.explain)}</p>` : ""}
          </div>
          <div class="selfgrade">
            <span class="muted small">自评：</span>
            <button class="btn sm primary" data-act="grade" data-g="1">完全正确</button>
            <button class="btn sm ${graded && a.correct > 0 && a.correct < 1 ? "soft" : ""}" data-act="grade" data-g="0.5">基本正确</button>
            <button class="btn sm danger" data-act="grade" data-g="0">答错了</button>
          </div>` : ""}
      </div>`;
  }

  function analysisBox(q) {
    if (!DB.settings.showAnalysis) return "";
    return `<div class="analysis">
      <div class="ah">解析</div>
      ${q.explain ? `<p>${esc(q.explain)}</p>` : `<p class="muted">原卷未提供该题解析。</p>`}
      ${isMC(q) ? `<p class="muted small">参考答案：${esc(answerOf(q))}</p>` : ""}
    </div>`;
  }

  function renderReview(q, note) {
    const opts = isMC(q) ? `<div class="opts">${(q.options || []).map((o) => `
      <div class="opt ${o.key === q.answer ? "right" : "dim"}">
        <span class="key">${esc(o.key)}</span><span class="txt">${esc(o.text)}</span></div>`).join("")}</div>` : "";
    return `${opts}
      <div class="analysis" style="margin-top:16px">
        <div class="ah">${isMC(q) ? "答案" : "参考译文"}</div>
        <p class="${isMC(q) ? "" : (q.direction === "en2zh" ? "" : "q-answer-text")}">${esc(answerOf(q))}</p>
        ${q.explain ? `<div class="ah" style="margin-top:10px">解析</div><p>${esc(q.explain)}</p>` : ""}
      </div>
      ${note ? `<div class="small muted" style="margin-top:10px">我的笔记：${esc(note)}</div>` : ""}`;
  }

  function notePanel(q, note) {
    return `<div class="card card-pad" style="margin-top:12px">
      <div class="row-line" style="justify-content:space-between">
        <div class="card-title">我的笔记</div>
        <span class="muted small">保存在本机</span>
      </div>
      <textarea class="input" id="note-input" style="margin-top:8px" placeholder="记下易错点、生词、句式替换……">${esc(note)}</textarea>
      <div class="row-line" style="margin-top:8px">
        <button class="btn primary sm" data-act="save-note">保存笔记</button>
        <button class="btn ghost sm" data-act="toggle-note">收起</button>
      </div>
    </div>`;
  }

  function pickOption(key) {
    const s = S.session, q = curQ();
    if (!s || !q) return;
    if (s.mode === "exam") {
      s.answers[q.id] = { chosen: key };
      saveResume();
      if (DB.settings.autoNext && s.idx < s.ids.length - 1) nextQ();
      else render();
      return;
    }
    if (s.answers[q.id] && s.answers[q.id].correct != null) return;
    const correct = key === q.answer ? 1 : 0;
    s.answers[q.id] = { chosen: key, correct, ts: Date.now() };
    recordAnswer(q, key, correct, correct >= 1 ? "right" : "wrong", s.mode);
    saveResume();
    if (DB.settings.autoNext && correct >= 1 && s.idx < s.ids.length - 1) {
      render();
      setTimeout(nextQ, 450);
    } else render();
  }

  function revealTrans() {
    const s = S.session, q = curQ();
    if (!s || !q) return;
    const ta = $("#trans-input");
    const raw = ta ? ta.value : "";
    s.drafts = s.drafts || {};
    s.drafts[q.id] = raw;
    s.answers[q.id] = { chosen: raw, correct: null, ts: Date.now() };
    render();
  }

  function gradeTrans(g) {
    const s = S.session, q = curQ();
    if (!s || !q) return;
    const prev = s.answers[q.id] || {};
    const raw = prev.chosen != null ? prev.chosen : ($("#trans-input") || {}).value || "";
    const self = g >= 1 ? "right" : g > 0 ? "partial" : "wrong";
    s.answers[q.id] = { chosen: raw, correct: g, self, ts: Date.now() };
    recordAnswer(q, raw, g, self, s.mode);
    saveResume();
    render();
  }

  function nextQ() {
    const s = S.session;
    if (!s) return;
    syncDraft();
    if (s.idx < s.ids.length - 1) { s.idx++; saveResume(); render(); }
    else if (s.mode === "exam") submitExam(false);
    else finishPractice();
  }
  function prevQ() {
    const s = S.session;
    if (!s || s.idx === 0) return;
    syncDraft();
    s.idx--; saveResume(); render();
  }
  function syncDraft() {
    const s = S.session;
    if (!s) return;
    const ta = $("#trans-input");
    if (!ta) return;
    const q = curQ();
    if (q && !isMC(q)) {
      s.drafts = s.drafts || {};
      s.drafts[q.id] = ta.value;
      if (s.mode === "exam") {
        const cur = s.answers[q.id] || {};
        s.answers[q.id] = Object.assign({}, cur, { raw: ta.value, chosen: ta.value });
      }
    }
  }

  function jumpTo(i) {
    const s = S.session;
    if (!s) return;
    syncDraft();
    s.idx = clamp(i, 0, s.ids.length - 1);
    S.ui.sheet = false;
    saveResume();
    render();
  }

  function renderSheet() {
    const s = S.session;
    const root = $("#overlay-root");
    if (!s) return;
    const cells = s.ids.map((id, i) => {
      const a = s.answers[id] || {};
      let cls = "sheet-cell";
      const answered = a.correct != null || (s.mode === "exam" ? (a.chosen != null && String(a.chosen).trim() !== "") : a.chosen != null);
      if (s.mode === "exam") {
        if (answered) cls += " done";
      } else if (a.correct != null) {
        cls += a.correct >= 1 ? " right" : " wrong";
      } else if (a.chosen != null) cls += " done";
      if (i === s.idx) cls += " cur";
      if (s.flags[id]) cls += " flag";
      return `<button class="${cls}" data-act="jump" data-i="${i}">${i + 1}</button>`;
    }).join("");
    root.innerHTML = `
      <div class="mask" data-close-sheet="1" style="display:block;background:rgba(10,16,30,.35)">
        <div class="drawer">
          <div class="row-line" style="justify-content:space-between">
            <b>答题卡</b>
            <button class="icon-btn" data-act="close-sheet">${icon("x", 16)}</button>
          </div>
          <div class="small muted" style="margin-top:6px">已答 ${answeredCount(s)} / ${s.ids.length}${s.mode === "exam" ? "" : ` · 正确 ${s.ids.filter((id) => (s.answers[id] || {}).correct >= 1).length}`}</div>
          <div class="sheet-grid">${cells}</div>
          <div class="legend">
            <span><i style="background:var(--ok-soft);border:1px solid var(--ok-line)"></i>答对</span>
            <span><i style="background:var(--bad-soft);border:1px solid var(--bad-line)"></i>答错</span>
            <span><i style="background:var(--brand-soft);border:1px solid var(--brand-line)"></i>已答</span>
            <span><i style="background:var(--warn)"></i>标记</span>
          </div>
          <hr class="hr">
          <button class="btn primary block" data-act="${s.mode === "exam" ? "submit-exam" : "finish-run"}">${s.mode === "exam" ? "交卷" : "结束本轮"}</button>
        </div>
      </div>`;
    const mask = $("[data-close-sheet]", root);
    if (mask) mask.addEventListener("click", (e) => {
      if (e.target === mask) { S.ui.sheet = false; closeOverlay(); }
    });
  }

  function finishPractice() {
    const s = S.session;
    if (!s) return;
    const ids = s.ids;
    const rows = ids.map((id) => ({ q: qOf(id), a: s.answers[id] || {} }));
    const answered = rows.filter((r) => r.a.correct != null);
    const right = answered.filter((r) => r.a.correct >= 1).length;
    const partial = answered.filter((r) => r.a.correct > 0 && r.a.correct < 1).length;
    const wrong = answered.length - right - partial;
    const dur = Math.round((Date.now() - s.startTs) / 1000);
    if (answered.length) {
      DB.sessions.push({
        id: Date.now(), mode: s.mode, paper: s.paper, ts: Date.now(),
        total: answered.length, correct: Math.round((sum(answered, (r) => r.a.correct) + Number.EPSILON) * 10) / 10,
        score: null, dur,
      });
      saveDB();
    }
    S.report = {
      kind: "practice", title: s.title, mode: s.mode, paper: s.paper,
      rows, right, partial, wrong, answered: answered.length, total: ids.length,
      dur, startTs: s.startTs,
    };
    S.session = null;
    S.ui.sheet = false;
    clearResume();
    closeOverlay();
    go("report");
  }

  /* ------------------------------------------------------------------ 练习报告 */
  function viewReport() {
    const r = S.report;
    if (!r) return `<div class="empty">没有报告</div>`;
    const rate = pct(r.right + r.partial * 0.5, r.answered || 1);
    const wrongRows = r.rows.filter((x) => x.a.correct != null && x.a.correct < 1);
    const skipped = r.rows.filter((x) => x.a.correct == null);

    return `<div class="runner">
      <div class="page-head">
        <div><h2 class="page-title">${esc(r.title || "练习报告")}</h2>
          <p class="page-desc">${r.mode === "exam" ? "模拟考试" : "练习"} · ${fmtDate(r.startTs)}</p></div>
        <div class="grow"></div>
        <button class="btn" data-act="nav" data-route="home">返回首页</button>
      </div>
      <div class="score-hero">
        <div class="score-lbl">本轮正确率（部分正确按半分计）</div>
        <div class="score-num">${rate}<small>%</small></div>
        <div class="score-meta">
          <div><b>${r.answered}</b>已答 / ${r.total} 题</div>
          <div><b>${r.right}</b>全对</div>
          <div><b>${r.partial}</b>基本正确</div>
          <div><b>${r.wrong}</b>答错</div>
          <div><b>${fmtDur(r.dur)}</b>用时</div>
        </div>
      </div>

      <div class="row-line" style="margin:16px 0 8px">
        <b>错题（${wrongRows.length}）</b>
        <div class="grow"></div>
        ${wrongRows.length ? `<button class="btn sm primary" data-act="report-retry">${icon("refresh", 13)}立即重练错题</button>` : ""}
        <button class="btn sm danger" data-act="report-clear">${icon("trash", 13)}删除本轮记录</button>
      </div>
      ${wrongRows.length ? `<div class="card"><div class="list">${wrongRows.map((x) => `
        <div class="list-row">
          <div class="lr-idx">${esc(x.q.paperShort)}<br>第 ${x.q.no} 题</div>
          <div class="lr-body"><div class="lr-title">${esc(x.q.stem)}</div>
            <div class="lr-meta"><span class="chip">${typeName(x.q)}</span>
              <span>${x.q.correct === 0 ? "" : ""}${x.a.correct > 0 ? "基本正确" : "答错"}</span></div></div>
          <div class="lr-acts"><button class="btn sm" data-act="view-q" data-qid="${x.q.id}">看解析</button></div>
        </div>`).join("")}</div></div>`
        : `<div class="empty"><b>这一轮没有错题</b>继续保持，或者换一套卷子试试。</div>`}
      ${skipped.length ? `<div class="card card-pad" style="margin-top:12px">
        <div class="card-title">未作答 ${skipped.length} 题</div>
        <div class="small muted" style="margin-top:4px">这些题没有计入本轮统计。</div></div>` : ""}
      <div class="row-line" style="margin-top:16px">
        <button class="btn" data-act="nav" data-route="stats">查看统计</button>
        <button class="btn primary" data-act="nav" data-route="practice">再来一轮</button>
      </div>
    </div>`;
  }

  async function clearThisRound() {
    const r = S.report;
    if (!r) return;
    const ok = await confirmBox({
      title: "删除本轮记录",
      message: "将删除本轮产生的答题记录（不影响其它记录），并撤回本轮加入错题本的题目。",
      confirmLabel: "删除", danger: true,
    });
    if (!ok) return;
    const t0 = r.startTs;
    DB.attempts = DB.attempts.filter((a) => a.ts < t0);
    Object.keys(DB.wrong).forEach((id) => {
      if ((DB.wrong[id].lastTs || 0) >= t0) delete DB.wrong[id];
    });
    DB.sessions = DB.sessions.filter((s) => s.ts < t0);
    // 重算 progress
    DB.progress = {};
    DB.attempts.forEach((a) => {
      const q = qOf(a.qid); if (!q) return;
      const p = DB.progress[q.id] || { seen: 0, right: 0, wrong: 0, streak: 0, last: 0, ts: 0 };
      p.seen++; p.right += a.correct >= 1 ? 1 : 0; p.wrong += a.correct > 0 ? 0 : 1;
      p.last = a.correct >= 1 ? 1 : (a.correct > 0 ? 0.5 : 0); p.ts = a.ts;
      DB.progress[q.id] = p;
    });
    saveDB(true);
    toast("本轮记录已删除", "ok");
    S.report = null;
    go("home");
  }

  /* ------------------------------------------------------------------ 模拟考试 */
  function viewExamSetup() {
    const c = S.examCfg;
    const p = paperOf(c.paper) || Papers[0];
    const paperOpts = Papers.map((x) => `<option value="${x.id}"${x.id === c.paper ? " selected" : ""}>${esc(x.shortTitle)}（${x.questionCount} 题）</option>`).join("");
    const mins = [["30", "30 分钟"], ["45", "45 分钟"], ["60", "60 分钟"], ["90", "90 分钟"], ["120", "120 分钟"], ["0", "不限时"]];
    const lastExams = DB.sessions.filter((s) => s.mode === "exam").slice(0, 5);

    return `
      <div class="page-head">
        <div><h2 class="page-title">模拟考试</h2>
          <p class="page-desc">按整卷限时作答，交卷后自动判选择题，翻译题对照参考译文自评</p></div>
      </div>
      <div class="grid g2" style="align-items:start">
        <div class="card card-pad stack">
          <div class="grid g2" style="gap:10px">
            <div class="field"><label>试卷</label><select class="input" id="exam-paper">${paperOpts}</select></div>
            <div class="field"><label>时长</label><select class="input" id="exam-minutes">
              ${mins.map(([v, l]) => `<option value="${v}"${c.minutes === v ? " selected" : ""}>${l}</option>`).join("")}
            </select></div>
          </div>
          <div class="inst-box">
            <b>${esc(p.shortTitle)}</b> · 来源：${esc(p.sourceFile || "")}<br>
            ${esc(p.instructions.paper)}<br>
            <span class="muted">${esc(p.instructions.trans)}</span>
          </div>
          <div class="row-line">
            <button class="btn primary lg" data-act="start-exam">${icon("play", 15)}开始考试</button>
            <span class="muted small">考试中不显示答案；时间到自动交卷</span>
          </div>
        </div>
        <div class="stack">
          <div class="card card-pad">
            <div class="card-title">考试说明</div>
            <ol class="small" style="margin:8px 0 0;padding-left:18px;line-height:1.95;color:var(--text-2)">
              <li>选择题作答后不会立刻判分，交卷时统一判定。</li>
              <li>答错的选择题会自动进入错题本。</li>
              <li>句子翻译题在成绩页对照参考译文自评，评为“基本正确/答错”也会进错题本。</li>
              <li>答题卡可随时跳题，右上角可以标记拿不准的题。</li>
            </ol>
          </div>
          <div class="card">
            <div class="card-head"><div class="card-title">最近的考试</div></div>
            ${lastExams.length ? `<div class="list">${lastExams.map(sessionRow).join("")}</div>` : `<div class="card-pad muted small">还没有考试记录</div>`}
          </div>
        </div>
      </div>`;
  }

  function startExam() {
    const pid = ($("#exam-paper") || {}).value || S.examCfg.paper;
    const mins = Number(($("#exam-minutes") || {}).value || S.examCfg.minutes);
    S.examCfg.paper = pid;
    S.examCfg.minutes = String(mins);
    const p = paperOf(pid);
    if (!p) return;
    startSession(makeSession({
      mode: "exam", title: p.shortTitle + " · 模拟考试", paper: pid,
      ids: p.questions.map((q) => q.id), limitMs: mins > 0 ? mins * 60000 : 0,
    }));
  }

  function viewExamRun() {
    return viewRun();
  }

  async function submitExam(auto) {
    const s = S.session;
    if (!s || s.mode !== "exam" || s.scored) return;
    syncDraft();
    const unanswered = s.ids.filter((id) => {
      const a = s.answers[id] || {};
      return isMC(qOf(id)) ? !a.chosen : !(a.chosen && String(a.chosen).trim());
    }).length;
    if (!auto && unanswered > 0) {
      const ok = await confirmBox({
        title: "还有题目没作答",
        message: `还有 <b>${unanswered}</b> 道题没作答，确定交卷吗？`,
        note: "未作答的题按 0 分计入。", confirmLabel: "仍然交卷",
      });
      if (!ok) return;
    }
    s.scored = true;
    const rows = s.ids.map((id) => {
      const q = qOf(id);
      const a = s.answers[id] || {};
      if (isMC(q)) {
        const ok = a.chosen === q.answer;
        const correct = ok ? 1 : 0;
        s.answers[id] = Object.assign({}, a, { correct });
        recordAnswer(q, a.chosen || "", correct, ok ? "right" : "wrong", "exam");
        return { q, a: s.answers[id], scored: true };
      }
      return { q, a, scored: false };
    });
    const mcRows = rows.filter((r) => r.scored);
    const mcRight = mcRows.filter((r) => r.a.correct >= 1).length;
    const mcPoints = sum(mcRows, (r) => Number(r.q.points) || 0);
    const earned = sum(mcRows.filter((r) => r.a.correct >= 1), (r) => Number(r.q.points) || 0);
    const dur = Math.round((Date.now() - s.startTs) / 1000);
    DB.sessions.push({
      id: Date.now(), mode: "exam", paper: s.paper, ts: Date.now(),
      total: s.ids.length, correct: mcRight, score: Math.round(earned * 10) / 10, dur,
    });
    saveDB(true);
    S.report = {
      kind: "exam", title: s.title, mode: "exam", paper: s.paper, rows,
      right: mcRight, partial: 0, wrong: mcRows.length - mcRight,
      answered: rows.filter((r) => r.a.chosen != null && String(r.a.chosen).trim() !== "").length,
      total: s.ids.length, dur, startTs: s.startTs,
      mcRight, mcPoints, earned, mcMax: mcPoints,
      pending: rows.filter((r) => !r.scored).length,
      unanswered,
    };
    S.session = null;
    S.exam = null;
    S.ui.sheet = false;
    clearResume();
    closeOverlay();
    go("result");
  }

  function viewResult() {
    const r = S.report;
    if (!r) return `<div class="empty">没有成绩</div>`;
    const scorePct = pct(r.earned, r.mcPoints || 1);
    const rows = r.rows.map((row, i) => {
      const q = row.q, a = row.a;
      if (isMC(q)) {
        const ok = a.correct >= 1;
        return `<div class="card qcard" style="margin-bottom:12px;padding:16px 18px">
          <div class="q-head">
            <span class="chip brand">${esc(q.paperShort)}</span>
            <span class="chip">第 ${q.no} 题</span><span class="chip">${typeName(q)}</span>
            <span class="chip ${ok ? "ok" : "bad"}">${ok ? "正确" : "错误"}</span>
          </div>
          <div class="q-stem" style="font-size:.95rem">${esc(q.stem)}</div>
          <div class="opts" style="margin-top:10px">${(q.options || []).map((o) => `
            <div class="opt ${o.key === q.answer ? "right" : o.key === a.chosen ? "wrong" : "dim"}">
              <span class="key">${esc(o.key)}</span><span class="txt">${esc(o.text)}</span></div>`).join("")}</div>
          <div class="small muted" style="margin-top:8px">你的选择：${esc(a.chosen || "未作答")} · 正确答案：${esc(q.answer)}</div>
          ${analysisBox(q)}
        </div>`;
      }
      const graded = a.correct != null;
      return `<div class="card qcard" style="margin-bottom:12px;padding:16px 18px">
        <div class="q-head">
          <span class="chip brand">${esc(q.paperShort)}</span>
          <span class="chip">第 ${q.no} 题</span><span class="chip">${typeName(q)}</span>
          <span class="chip ${graded ? (a.correct >= 1 ? "ok" : "warn") : "warn"}">${graded ? (a.correct >= 1 ? "已自评：正确" : a.correct > 0 ? "基本正确" : "错误") : "待自评"}</span>
        </div>
        <div class="q-stem" style="font-size:.95rem">${esc(q.stem)}</div>
        <div class="small muted" style="margin-top:8px">我的译文：${esc(a.chosen || "（未作答）")}</div>
        <div class="analysis">
          <div class="ah">参考译文</div>
          <p class="${q.direction === "en2zh" ? "" : "q-answer-text"}">${esc(q.reference || "")}</p>
          ${q.explain ? `<p class="muted small">${esc(q.explain)}</p>` : ""}
        </div>
        <div class="selfgrade">
          <span class="muted small">${graded ? "重新自评：" : "自评："}</span>
          <button class="btn sm" data-act="result-grade" data-qid="${q.id}" data-g="1">完全正确</button>
          <button class="btn sm" data-act="result-grade" data-qid="${q.id}" data-g="0.5">基本正确</button>
          <button class="btn sm" data-act="result-grade" data-qid="${q.id}" data-g="0">答错了</button>
        </div>
      </div>`;
    }).join("");

    return `<div class="runner">
      <div class="page-head">
        <div><h2 class="page-title">考试成绩</h2><p class="page-desc">${esc(r.title)} · ${fmtDate(r.startTs)}</p></div>
        <div class="grow"></div>
        <button class="btn" data-act="nav" data-route="exam">再考一次</button>
        <button class="btn primary" data-act="nav" data-route="home">返回首页</button>
      </div>
      <div class="score-hero">
        <div class="score-lbl">选择题自动判分（满分 ${r.mcPoints} 分）</div>
        <div class="score-num">${r.earned}<small> / ${r.mcPoints}</small></div>
        <div class="score-lbl">正确 ${r.mcRight} / ${r.rows.filter((x) => isMC(x.q)).length} 题 · 得分率 ${scorePct}%</div>
        <div class="score-meta">
          <div><b>${fmtDur(r.dur)}</b>用时</div>
          <div><b>${r.pending}</b>翻译题待自评</div>
          <div><b>${r.unanswered}</b>未作答</div>
        </div>
      </div>
      <div class="row-line" style="margin:16px 0 8px">
        <b>逐题复盘</b>
        <span class="muted small">翻译题自评后会更新错题本与正确率</span>
        <div class="grow"></div>
        <button class="btn sm" data-act="practice-wrong">${icon("x", 13)}重练错题（${wrongIds().length}）</button>
      </div>
      ${rows}
    </div>`;
  }

  function resultGrade(qid, g) {
    const q = qOf(qid);
    const r = S.report;
    if (!q || !r) return;
    const row = r.rows.find((x) => x.q.id === qid);
    if (!row) return;
    const raw = row.a.chosen || "";
    row.a = Object.assign({}, row.a, { correct: g, self: g >= 1 ? "right" : g > 0 ? "partial" : "wrong" });
    recordAnswer(q, raw, g, row.a.self, "exam");
    saveDB(true);
    toast(g >= 1 ? "已记为完全正确" : "已记入错题本", g >= 1 ? "ok" : undefined);
    render();
  }

  /* ------------------------------------------------------------------ 错题本 / 收藏 / 笔记 */
  function viewWrong() {
    const f = S.filters;
    let list = wrongIds().map((id) => ({ q: qOf(id), w: DB.wrong[id] }));
    if (f.wrongPaper !== "all") list = list.filter((x) => x.q.paper === f.wrongPaper);
    if (f.wrongType === "mc") list = list.filter((x) => isMC(x.q));
    if (f.wrongType === "trans") list = list.filter((x) => !isMC(x.q));
    if (f.wrongQ.trim()) {
      const k = f.wrongQ.trim().toLowerCase();
      list = list.filter((x) => (x.q.stem + " " + (x.q.reference || "") + " " + (x.q.explain || "")).toLowerCase().includes(k));
    }
    if (f.wrongSort === "count") list.sort((a, b) => (b.w.count || 0) - (a.w.count || 0));
    else if (f.wrongSort === "paper") list.sort((a, b) => a.q.paper.localeCompare(b.q.paper) || a.q.no - b.q.no);
    else list.sort((a, b) => (b.w.lastTs || 0) - (a.w.lastTs || 0));

    const paperOpts = [`<option value="all"${f.wrongPaper === "all" ? " selected" : ""}>全部试卷</option>`].concat(
      Papers.map((p) => `<option value="${p.id}"${f.wrongPaper === p.id ? " selected" : ""}>${esc(p.shortTitle)}</option>`)).join("");

    const rows = list.length ? list.map(({ q, w }) => `
      <div class="list-row">
        <div class="lr-idx">${esc(shortPaper(q))}<br>第 ${q.no} 题</div>
        <div class="lr-body">
          <div class="lr-title">${esc(q.stem)}</div>
          <div class="lr-meta"><span class="chip">${typeName(q)}</span>
            <span>错 ${w.count || 1} 次</span><span>最近 ${fmtDate(w.lastTs)}</span></div>
        </div>
        <div class="lr-acts">
          <button class="btn sm" data-act="view-q" data-qid="${q.id}">看解析</button>
          <button class="btn sm primary" data-act="retry-q" data-qid="${q.id}">重做</button>
          <button class="btn sm ghost" data-act="wrong-remove" data-qid="${q.id}" title="移出错题本">${icon("trash", 14)}</button>
        </div>
      </div>`).join("") : `<div class="empty"><b>${wrongIds().length ? "没有符合筛选条件的错题" : "错题本是空的"}</b>
        ${wrongIds().length ? "换个筛选条件试试" : "做题时选错、或翻译自评“基本正确/答错”，题目会自动收进这里"}</div>`;

    return `
      <div class="page-head">
        <div><h2 class="page-title">错题本</h2><p class="page-desc">共 ${wrongIds().length} 题 · 答对后自动移出（可在设置中改为连续答对 2 次）</p></div>
        <div class="grow"></div>
        <button class="btn" data-act="wrong-export" ${wrongIds().length ? "" : "disabled"}>${icon("down", 14)}导出</button>
        <button class="btn primary" data-act="practice-wrong" ${wrongIds().length ? "" : "disabled"}>${icon("play", 14)}全部重练</button>
        <button class="btn danger" data-act="wrong-clear" ${wrongIds().length ? "" : "disabled"}>${icon("trash", 14)}清空</button>
      </div>
      <div class="card">
        <div class="toolbar">
          <div class="search-box">${icon("search", 15)}
            <input class="input" id="wrong-q" placeholder="搜索题干 / 译文 / 解析" value="${esc(f.wrongQ)}"></div>
          <select class="input" id="wrong-paper">${paperOpts}</select>
          <div class="seg" id="wrong-type">
            <button data-type="all" class="${f.wrongType === "all" ? "on" : ""}">全部</button>
            <button data-type="mc" class="${f.wrongType === "mc" ? "on" : ""}">选择题</button>
            <button data-type="trans" class="${f.wrongType === "trans" ? "on" : ""}">翻译题</button>
          </div>
          <select class="input" id="wrong-sort">
            <option value="recent"${f.wrongSort === "recent" ? " selected" : ""}>最近错误</option>
            <option value="count"${f.wrongSort === "count" ? " selected" : ""}>错误次数</option>
            <option value="paper"${f.wrongSort === "paper" ? " selected" : ""}>按试卷</option>
          </select>
          <div class="grow"></div>
          <span class="muted small">显示 ${list.length} / ${wrongIds().length}</span>
        </div>
        <div class="list">${rows}</div>
      </div>`;
  }

  function viewFav() {
    const f = S.filters;
    let list = favIds().map((id) => ({ q: qOf(id), ts: DB.fav[id] }));
    if (f.favPaper !== "all") list = list.filter((x) => x.q.paper === f.favPaper);
    if (f.favQ.trim()) {
      const k = f.favQ.trim().toLowerCase();
      list = list.filter((x) => (x.q.stem + " " + (x.q.reference || "")).toLowerCase().includes(k));
    }
    list.sort((a, b) => b.ts - a.ts);
    const paperOpts = [`<option value="all"${f.favPaper === "all" ? " selected" : ""}>全部试卷</option>`].concat(
      Papers.map((p) => `<option value="${p.id}"${f.favPaper === p.id ? " selected" : ""}>${esc(p.shortTitle)}</option>`)).join("");

    const rows = list.length ? list.map(({ q }) => `
      <div class="list-row">
        <div class="lr-idx">${esc(shortPaper(q))}<br>第 ${q.no} 题</div>
        <div class="lr-body"><div class="lr-title">${esc(q.stem)}</div>
          <div class="lr-meta"><span class="chip">${typeName(q)}</span><span class="chip ok">${esc(isMC(q) ? q.answer : "译文")}</span></div></div>
        <div class="lr-acts">
          <button class="btn sm" data-act="view-q" data-qid="${q.id}">看解析</button>
          <button class="btn sm primary" data-act="retry-q" data-qid="${q.id}">重做</button>
          <button class="btn sm ghost" data-act="toggle-fav" data-qid="${q.id}">${icon("trash", 14)}</button>
        </div>
      </div>`).join("") : `<div class="empty"><b>还没有收藏题目</b>答题时点右上角 ★ 收藏，方便反复看</div>`;

    return `
      <div class="page-head">
        <div><h2 class="page-title">收藏夹</h2><p class="page-desc">共 ${favIds().length} 题</p></div>
        <div class="grow"></div>
        <button class="btn primary" data-act="practice-fav" ${favIds().length ? "" : "disabled"}>${icon("play", 14)}重练收藏</button>
        <button class="btn danger" data-act="fav-clear" ${favIds().length ? "" : "disabled"}>${icon("trash", 14)}清空</button>
      </div>
      <div class="card">
        <div class="toolbar">
          <div class="search-box">${icon("search", 15)}
            <input class="input" id="fav-q" placeholder="搜索题干 / 译文" value="${esc(f.favQ)}"></div>
          <select class="input" id="fav-paper">${paperOpts}</select>
          <div class="grow"></div><span class="muted small">显示 ${list.length} 题</span>
        </div>
        <div class="list">${rows}</div>
      </div>`;
  }

  function viewNotes() {
    const ids = noteIds().sort((a, b) => (DB.notes[b].ts || 0) - (DB.notes[a].ts || 0));
    const rows = ids.length ? ids.map((id) => {
      const q = qOf(id), n = DB.notes[id];
      return `<div class="list-row">
        <div class="lr-idx">${esc(shortPaper(q))}<br>第 ${q.no} 题</div>
        <div class="lr-body"><div class="lr-title">${esc(q.stem)}</div>
          <div class="lr-meta"><span class="chip">${typeName(q)}</span><span>${fmtDate(n.ts)}</span></div>
          <div style="margin-top:8px;padding:10px 12px;border-radius:9px;background:var(--surface-2);border:1px solid var(--line);font-size:.85rem;white-space:pre-wrap">${esc(n.text)}</div>
        </div>
        <div class="lr-acts">
          <button class="btn sm" data-act="edit-note" data-qid="${q.id}">编辑</button>
          <button class="btn sm ghost" data-act="delete-note" data-qid="${q.id}">${icon("trash", 14)}</button>
        </div>
      </div>`;
    }).join("") : `<div class="empty"><b>还没有笔记</b>答题页右上角的笔形按钮可以随手记</div>`;

    return `<div class="page-head">
        <div><h2 class="page-title">笔记</h2><p class="page-desc">共 ${ids.length} 条 · 集中查看与整理</p></div>
        <div class="grow"></div>
        ${ids.length ? `<button class="btn danger sm" data-act="notes-clear">${icon("trash", 13)}清空全部笔记</button>` : ""}
      </div>
      <div class="card"><div class="list">${rows}</div></div>`;
  }

  function editNote(qid) {
    const q = qOf(qid);
    if (!q) return;
    const note = (DB.notes[qid] || {}).text || "";
    openModal({
      title: "编辑笔记",
      body: `<p class="small muted">${esc(q.paperShort)} · 第 ${q.no} 题</p>
        <div class="q-stem" style="font-size:.9rem;margin-bottom:10px">${esc(q.stem)}</div>
        <textarea class="input" id="edit-note-input">${esc(note)}</textarea>`,
      actions: [
        { label: "取消", cls: "ghost" },
        {
          label: "保存", cls: "primary",
          onClick: (root) => {
            const v = ($("#edit-note-input", root) || {}).value || "";
            if (v.trim()) DB.notes[qid] = { text: v.trim(), ts: Date.now() };
            else delete DB.notes[qid];
            saveDB(true); toast("笔记已保存", "ok"); render();
          },
        },
      ],
    });
  }

  /* ------------------------------------------------------------------ 试卷浏览 */
  function viewPapers() {
    const st = stats();
    return `<div class="page-head">
      <div><h2 class="page-title">试卷浏览</h2><p class="page-desc">先看整卷内容和官方解析，再开始刷</p></div>
    </div>
    <div class="grid g2">${st.perPaper.map((p) => `
      <div class="card card-pad">
        <div class="row-line" style="justify-content:space-between">
          <div><div class="card-title">${esc(p.paper.shortTitle)}</div>
            <div class="card-sub">${esc(p.paper.sourceFile || "")} · ${p.total} 题</div></div>
          <span class="chip">${p.accuracy ? "正确率 " + p.accuracy + "%" : "未开始"}</span>
        </div>
        <div class="bar" style="margin:12px 0 8px"><i style="width:${pct(p.done, p.total)}%"></i></div>
        <div class="small muted">已练 ${p.done}/${p.total} · 已掌握 ${p.mastered} · 错题 ${p.wrong}</div>
        <div class="row-line" style="margin-top:12px">
          <button class="btn sm primary" data-act="paper-practice" data-paper="${p.paper.id}">${icon("play", 12)}练习</button>
          <button class="btn sm" data-act="paper-review" data-paper="${p.paper.id}">背题</button>
          <button class="btn sm" data-act="paper-exam" data-paper="${p.paper.id}">考试</button>
          <button class="btn sm ghost" data-act="nav-paper" data-p="${p.paper.id}">查看整卷</button>
        </div>
      </div>`).join("")}</div>`;
  }

  function viewPaperDetail() {
    const pid = S.params[0] || (Papers[0] || {}).id;
    const p = paperOf(pid);
    if (!p) return `<div class="empty">试卷不存在</div>`;
    const st = stats().perPaper.find((x) => x.paper.id === pid);
    const sections = p.sections || [];

    return `<div class="page-head">
      <div><h2 class="page-title">${esc(p.shortTitle)}</h2>
        <p class="page-desc">${esc(p.paperTitle || "")} · 共 ${p.questionCount} 题</p></div>
      <div class="grow"></div>
      <button class="btn" data-act="paper-review" data-paper="${p.id}">${icon("book", 14)}背题模式</button>
      <button class="btn" data-act="paper-exam" data-paper="${p.id}">${icon("clock", 14)}模拟考试</button>
      <button class="btn primary" data-act="paper-practice" data-paper="${p.id}">${icon("play", 14)}开始练习</button>
    </div>

    <div class="grid g2" style="align-items:start">
      <div class="card card-pad">
        <div class="card-title">卷面说明</div>
        <div class="inst-box" style="margin-top:10px">
          <b>分值构成：</b>${esc(p.instructions.paper)}<br><br>
          <b>选择题：</b>${esc(p.instructions.choice)}<br><br>
          <b>句子翻译：</b>${esc(p.instructions.trans)}
        </div>
        <div class="hr"></div>
        <div class="grid g2" style="gap:8px">
          ${sections.map((s) => `<div class="stat-card" style="padding:10px 12px">
            <div class="k">${esc(s.name)}</div>
            <div class="v" style="font-size:1.1rem">${s.count} 题 <small>${s.total} 分</small></div>
            <div class="small muted">${esc(s.desc || "")}</div></div>`).join("")}
        </div>
      </div>

      <div class="card card-pad">
        <div class="card-title">你的进度</div>
        <div class="row-line" style="gap:22px;margin-top:12px">
          <div class="ring-wrap">
            <div class="ring">
              <svg width="84" height="84" viewBox="0 0 84 84">
                <circle cx="42" cy="42" r="34" fill="none" stroke="var(--surface-3)" stroke-width="8"/>
                <circle cx="42" cy="42" r="34" fill="none" stroke="var(--brand)" stroke-width="8" stroke-linecap="round"
                  stroke-dasharray="${2 * Math.PI * 34}" stroke-dashoffset="${2 * Math.PI * 34 * (1 - pct(st.done, st.total) / 100)}"/>
              </svg>
              <div class="ring-txt"><b>${pct(st.done, st.total)}%</b><span>完成度</span></div>
            </div>
            <div class="small">
              <div>已练 <b>${st.done}</b> / ${st.total}</div>
              <div>正确率 <b>${st.accuracy}%</b></div>
              <div>错题 <b>${st.wrong}</b></div>
            </div>
          </div>
        </div>
        <div class="hr"></div>
        <div class="small muted">来源文件：${esc(p.sourceFile || "")}<br>
          题目与解析均按原件逐题录入，未做删改。</div>
      </div>
    </div>

    <div class="page-head" style="margin:20px 0 8px"><div><div class="card-title">全卷浏览</div>
      <div class="card-sub">点击题目展开答案与解析</div></div></div>
    <div class="card">
      ${p.questions.map((q) => `
        <details class="q-browse">
          <summary>
            <span class="chip">${typeName(q)}</span>
            <span style="flex:1">${q.no}. ${esc(q.stem.slice(0, 110))}${q.stem.length > 110 ? "…" : ""}</span>
            <span class="chip brand">${esc(isMC(q) ? q.answer : "译文")}</span>
          </summary>
          <div class="qb-body">
            <div class="q-stem" style="font-size:.95rem">${esc(q.stem)}</div>
            ${q.prompt ? `<div class="q-prompt">${esc(q.prompt)}</div>` : ""}
            ${isMC(q) ? `<div class="opts" style="margin-top:10px">${(q.options || []).map((o) => `
              <div class="opt ${o.key === q.answer ? "right" : "dim"}"><span class="key">${esc(o.key)}</span>
                <span class="txt">${esc(o.text)}</span></div>`).join("")}</div>` : ""}
            <div class="analysis">
              <div class="ah">${isMC(q) ? "答案" : "参考译文"}</div>
              <p class="${isMC(q) ? "" : (q.direction === "en2zh" ? "" : "q-answer-text")}">${esc(answerOf(q))}</p>
              ${q.explain ? `<div class="ah" style="margin-top:10px">解析</div><p>${esc(q.explain)}</p>` : ""}
            </div>
            <div class="row-line" style="margin-top:10px">
              <button class="btn sm" data-act="retry-q" data-qid="${q.id}">单题练习</button>
              <button class="btn sm ghost" data-act="toggle-fav" data-qid="${q.id}">${DB.fav[q.id] ? "取消收藏" : "收藏"}</button>
            </div>
          </div>
        </details>`).join("")}
    </div>`;
  }

  /* ------------------------------------------------------------------ 搜索 */
  function viewSearch() {
    const k = S.ui.searchQ.trim().toLowerCase();
    let list = [];
    if (k) {
      list = Qs.filter((q) => {
        const hay = [q.stem, q.prompt, q.reference || "", q.explain || "", (q.options || []).map((o) => o.text).join(" "), (DB.notes[q.id] || {}).text || ""]
          .join(" ").toLowerCase();
        return hay.includes(k);
      });
    }
    const rows = list.slice(0, 200).map((q) => `
      <div class="list-row">
        <div class="lr-idx">${esc(shortPaper(q))}<br>第 ${q.no} 题</div>
        <div class="lr-body"><div class="lr-title">${esc(q.stem)}</div>
          <div class="lr-meta"><span class="chip">${typeName(q)}</span>
            ${q.explain ? `<span>${esc(q.explain.slice(0, 40))}…</span>` : ""}</div></div>
        <div class="lr-acts">
          <button class="btn sm" data-act="view-q" data-qid="${q.id}">查看</button>
          <button class="btn sm primary" data-act="retry-q" data-qid="${q.id}">练习</button>
        </div>
      </div>`).join("");

    return `<div class="page-head">
        <div><h2 class="page-title">题目搜索</h2><p class="page-desc">题干、选项、解析、译文、笔记全文检索</p></div>
      </div>
      <div class="card card-pad">
        <div class="search-box">${icon("search", 16)}
          <input class="input" id="search-input" placeholder="输入关键词，例如：foster / 历史遗迹 / 定语从句" value="${esc(S.ui.searchQ)}">
        </div>
        <div class="small muted" style="margin-top:8px">${k ? `找到 ${list.length} 条结果` : "试试搜考点关键词，比如 “倒装”“虚拟语气”“attend”"}</div>
      </div>
      ${k ? `<div class="card" style="margin-top:12px"><div class="list">${rows || `<div class="empty">没有匹配的题目</div>`}</div></div>` : ""}`;
  }

  /* ------------------------------------------------------------------ 统计 */
  function viewStats() {
    const st = stats();
    const maxDay = Math.max(1, ...st.days.map((d) => d.count));
    const sections = Object.entries(st.bySection).sort((a, b) => b[1].n - a[1].n).slice(0, 12);
    const mcRate = pct(st.byType.mc.c, st.byType.mc.n);
    const trRate = pct(st.byType.trans.c, st.byType.trans.n);
    const masteryPct = pct(st.mastered, st.questions);

    return `<div class="page-head">
      <div><h2 class="page-title">学习统计</h2><p class="page-desc">数据全部来自本机记录</p></div>
      <div class="grow"></div>
      <button class="btn sm" data-act="nav" data-route="data">${icon("db", 13)}数据管理</button>
    </div>

    <div class="grid g4">
      ${statCard("累计答题", st.total, "次")}
      ${statCard("总体正确率", st.rate + "%", "")}
      ${statCard("已掌握", st.mastered, "/ " + st.questions)}
      ${statCard("连续天数", st.streak, "天")}
    </div>

    <div class="grid g2" style="margin-top:14px">
      <div class="card card-pad">
        <div class="row-line" style="justify-content:space-between">
          <div class="card-title">最近 14 天</div>
          <span class="muted small">每日答题数</span>
        </div>
        <div class="chart">
          ${st.days.map((d) => `<div class="col" title="${d.key}：${d.count} 题">
            <div class="v">${d.count || ""}</div>
            <div class="b ${d.count ? "" : "zero"}" style="height:${Math.max(3, (d.count / maxDay) * 100)}%"></div>
            <div class="l">${d.label}</div></div>`).join("")}
        </div>
      </div>

      <div class="card card-pad">
        <div class="card-title">掌握情况</div>
        <div class="ring-wrap" style="margin-top:16px">
          <div class="ring">
            <svg width="84" height="84" viewBox="0 0 84 84">
              <circle cx="42" cy="42" r="34" fill="none" stroke="var(--surface-3)" stroke-width="8"/>
              <circle cx="42" cy="42" r="34" fill="none" stroke="var(--ok)" stroke-width="8" stroke-linecap="round"
                stroke-dasharray="${2 * Math.PI * 34}" stroke-dashoffset="${2 * Math.PI * 34 * (1 - masteryPct / 100)}"/>
            </svg>
            <div class="ring-txt"><b>${masteryPct}%</b><span>已掌握</span></div>
          </div>
          <div class="small" style="line-height:2">
            <div>已掌握 <b>${st.mastered}</b> 题（最近一次答对）</div>
            <div>练过 <b>${st.distinct}</b> 题 / 共 ${st.questions} 题</div>
            <div>错题本 <b style="color:var(--bad)">${st.wrong}</b> 题</div>
            <div>今日已练 <b>${st.todayCount}</b> 题（目标 ${st.goal}）</div>
          </div>
        </div>
        <div class="hr"></div>
        <div class="stack">
          <div>
            <div class="row-line small" style="justify-content:space-between"><span>选择题</span><span class="muted">${Math.round(st.byType.mc.c * 10) / 10}/${st.byType.mc.n} · ${mcRate}%</span></div>
            <div class="bar" style="margin-top:5px"><i style="width:${mcRate}%"></i></div>
          </div>
          <div>
            <div class="row-line small" style="justify-content:space-between"><span>句子翻译</span><span class="muted">${Math.round(st.byType.trans.c * 10) / 10}/${st.byType.trans.n} · ${trRate}%</span></div>
            <div class="bar" style="margin-top:5px"><i style="width:${trRate}%"></i></div>
          </div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="card-head"><div class="card-title">各试卷进度</div></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>试卷</th><th class="num">题量</th><th class="num">已练</th><th class="num">已掌握</th><th class="num">正确率</th><th class="num">错题</th><th>完成度</th></tr></thead>
        <tbody>${st.perPaper.map((p) => `<tr>
          <td>${esc(p.paper.shortTitle)}</td><td class="num">${p.total}</td><td class="num">${p.done}</td>
          <td class="num">${p.mastered}</td><td class="num">${p.attempts ? p.accuracy + "%" : "—"}</td>
          <td class="num" style="color:${p.wrong ? "var(--bad)" : "inherit"}">${p.wrong}</td>
          <td style="min-width:110px"><div class="bar"><i style="width:${pct(p.done, p.total)}%"></i></div></td>
        </tr>`).join("")}</tbody>
      </table></div>
    </div>

    ${sections.length ? `<div class="card" style="margin-top:14px">
      <div class="card-head"><div class="card-title">考点正确率</div></div>
      <div class="card-pad stack">
        ${sections.map(([name, v]) => {
          const r = pct(v.c, v.n);
          return `<div>
            <div class="row-line small" style="justify-content:space-between"><span>${esc(name)}</span>
              <span class="muted">${Math.round(v.c * 10) / 10}/${v.n} · ${r}%</span></div>
            <div class="bar ${r >= 80 ? "ok" : r < 50 ? "warn" : ""}" style="margin-top:5px"><i style="width:${r}%"></i></div>
          </div>`;
        }).join("")}
      </div></div>` : ""}

    <div class="card" style="margin-top:14px">
      <div class="card-head"><div class="card-title">练习与考试记录</div></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>时间</th><th>类型</th><th>范围</th><th class="num">题数</th><th class="num">正确</th><th class="num">得分</th><th class="num">用时</th></tr></thead>
        <tbody>${st.sessions.slice(0, 30).map((s) => `<tr>
          <td class="nowrap">${fmtDate(s.ts)}</td>
          <td>${{ practice: "练习", wrong: "错题重练", fav: "收藏重练", exam: "模拟考试", review: "背题" }[s.mode] || s.mode}</td>
          <td>${esc(s.paper && s.paper !== "all" ? (paperOf(s.paper) || {}).shortTitle || "" : "全部题目")}</td>
          <td class="num">${s.total}</td><td class="num">${Math.round((Number(s.correct) || 0) * 10) / 10}</td>
          <td class="num">${s.score == null ? "—" : s.score}</td><td class="num">${fmtDur(s.dur)}</td>
        </tr>`).join("") || `<tr><td colspan="7" class="muted center" style="padding:26px">还没有记录，去练几题吧</td></tr>`}</tbody>
      </table></div>
    </div>`;
  }

  /* ------------------------------------------------------------------ 数据管理 */
  function viewData() {
    const st = stats();
    const size = storageSize();
    return `<div class="page-head">
      <div><h2 class="page-title">数据管理</h2><p class="page-desc">备份、恢复、清空与重置</p></div>
    </div>

    <div class="grid g2" style="align-items:start">
      <div class="card card-pad stack">
        <div class="card-title">存储状态</div>
        <div class="row-line"><span class="chip ok">浏览器本地存储</span>
          <span class="muted small">占用 ${fmtSize(size)}</span></div>
        <div class="inst-box">
          数据保存在<b>当前浏览器</b>的 localStorage 中（按网址区分）。<br>
          · 本地双击打开：网址是 file://，换浏览器会看不到记录；<br>
          · GitHub Pages：挂在你的网址下，换设备/清缓存前请先导出备份。
        </div>
        <div class="grid g2" style="gap:8px">
          ${statCard("答题记录", st.total, "条")}
          ${statCard("错题", st.wrong, "题")}
          ${statCard("收藏", st.fav, "题")}
          ${statCard("笔记", st.notes, "条")}
          ${statCard("练习记录", st.sessions.length, "次")}
          ${statCard("题库", st.questions, "题")}
        </div>
      </div>

      <div class="card card-pad stack">
        <div class="card-title">备份与恢复</div>
        <div class="row-line">
          <button class="btn primary" data-act="data-export">${icon("down", 14)}导出备份（JSON）</button>
          <button class="btn" data-act="data-import">${icon("up", 14)}导入备份</button>
          <input type="file" id="import-file" accept="application/json,.json" style="display:none">
        </div>
        <div class="small muted">导出的 JSON 含全部答题记录、错题、收藏、笔记与设置；导入会覆盖当前数据。</div>
        <hr class="hr">
        <div class="row-line">
          <button class="btn" data-act="data-export-wrong" ${st.wrong ? "" : "disabled"}>${icon("down", 14)}导出错题（txt）</button>
          <button class="btn" data-act="data-export-bank">${icon("down", 14)}导出题库（JSON）</button>
        </div>
        <div class="small muted">错题 txt 适合打印复习；题库 JSON 可留档或做二次开发。</div>
      </div>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="card-head"><div class="card-title">清空数据</div>
        <div class="card-sub">按需删除，操作不可撤销</div></div>
      <div class="list" style="margin-top:8px">
        ${clearRow("清空答题记录", "删除所有作答历史与统计，并清空错题本与练习记录", "clear-attempts", st.total)}
        ${clearRow("清空错题本", "只清空错题列表，历史做题记录保留", "clear-wrong", st.wrong)}
        ${clearRow("清空收藏夹", "删除全部收藏标记", "clear-fav", st.fav)}
        ${clearRow("清空笔记", "删除所有题目笔记", "clear-notes", st.notes)}
      </div>
    </div>

    <div class="card card-pad" style="margin-top:14px;border-color:var(--bad-line);background:var(--bad-soft)">
      <div class="row-line" style="justify-content:space-between">
        <div>
          <div class="card-title" style="color:var(--bad)">重置系统</div>
          <div class="small" style="color:var(--bad)">清空全部学习数据（记录、错题、收藏、笔记、设置），恢复到刚打开时的状态</div>
        </div>
        <button class="btn solid-danger lg" data-act="reset-all">${icon("refresh", 15)}一键重置</button>
      </div>
    </div>`;
  }

  function clearRow(title, desc, act, count) {
    return `<div class="list-row">
      <div class="lr-body"><div class="lr-title" style="font-weight:600">${esc(title)}</div>
        <div class="lr-meta">${esc(desc)}${count ? ` · 当前 ${count}` : ""}</div></div>
      <div class="lr-acts"><button class="btn sm danger" data-act="${act}" ${count ? "" : "disabled"}>执行</button></div>
    </div>`;
  }

  /* ------------------------------------------------------------------ 设置 */
  function viewSettings() {
    const s = DB.settings;
    return `<div class="page-head">
      <div><h2 class="page-title">设置</h2><p class="page-desc">偏好保存在本机</p></div>
    </div>
    <div class="card card-pad" style="max-width:760px">
      <div class="setting-row">
        <div class="sr-main"><b>主题</b><span>深色 / 浅色 / 跟随系统</span></div>
        <div class="seg" id="seg-theme">
          ${[["light", "浅色"], ["dark", "深色"], ["auto", "跟随系统"]].map(([v, l]) => `<button data-theme="${v}" class="${s.theme === v ? "on" : ""}">${l}</button>`).join("")}
        </div>
      </div>
      <div class="setting-row">
        <div class="sr-main"><b>字号</b><span>影响全站文字大小</span></div>
        <div class="seg" id="seg-font">
          ${[["s", "小"], ["m", "中"], ["l", "大"]].map(([v, l]) => `<button data-font="${v}" class="${s.font === v ? "on" : ""}">${l}</button>`).join("")}
        </div>
      </div>
      <div class="setting-row">
        <div class="sr-main"><b>答对自动下一题</b><span>选择题答对后自动跳转</span></div>
        <button class="switch ${s.autoNext ? "on" : ""}" data-act="toggle-setting" data-key="autoNext"></button>
      </div>
      <div class="setting-row">
        <div class="sr-main"><b>显示计时</b><span>练习/考试页顶部显示用时</span></div>
        <button class="switch ${s.showTimer ? "on" : ""}" data-act="toggle-setting" data-key="showTimer"></button>
      </div>
      <div class="setting-row">
        <div class="sr-main"><b>显示解析</b><span>答完题自动展示解析</span></div>
        <button class="switch ${s.showAnalysis ? "on" : ""}" data-act="toggle-setting" data-key="showAnalysis"></button>
      </div>
      <div class="setting-row">
        <div class="sr-main"><b>错题移出规则</b><span>答对后如何从错题本移除</span></div>
        <div class="seg" id="seg-rule">
          <button data-rule="once" class="${s.wrongRule === "once" ? "on" : ""}">答对即移出</button>
          <button data-rule="twice" class="${s.wrongRule === "twice" ? "on" : ""}">连续答对 2 次</button>
        </div>
      </div>
      <div class="setting-row">
        <div class="sr-main"><b>每日目标</b><span>首页进度环按此计算</span></div>
        <div class="row-line">
          <input class="input" type="number" min="5" max="300" step="5" id="goal-input" value="${s.dailyGoal}" style="width:100px">
          <button class="btn sm" data-act="save-goal">保存</button>
        </div>
      </div>
      <div class="setting-row">
        <div class="sr-main"><b>重置学习数据</b><span>清空全部记录，回到初始状态</span></div>
        <button class="btn danger" data-act="reset-all">${icon("trash", 14)}重置</button>
      </div>
    </div>

    <div class="card card-pad" style="max-width:760px;margin-top:14px">
      <div class="card-title">关于</div>
      <div class="small muted" style="margin-top:6px;line-height:1.9">
        版本 v${APP_VERSION} · 题库 ${Qs.length} 题 / ${Papers.length} 套 · 生成于 ${esc(META.generatedAt || "")}<br>
        纯静态网页，可直接部署到 GitHub Pages；数据只存在你自己的浏览器里。
      </div>
    </div>`;
  }

  /* ------------------------------------------------------------------ 使用说明 */
  function viewHelp() {
    return `<div class="page-head"><div><h2 class="page-title">使用说明</h2>
      <p class="page-desc">本地 / GitHub Pages 都能用</p></div></div>
    <div class="grid g2" style="align-items:start">
      <div class="card card-pad">
        <div class="card-title">怎么刷</div>
        <ol class="small" style="margin:8px 0 0;padding-left:18px;line-height:2;color:var(--text-2)">
          <li><b>开始练习</b>：选范围 → 开始；选择题点选项即判分，翻译题写完点「对照参考答案」再自评。</li>
          <li><b>模拟考试</b>：整卷限时，交卷后自动判选择题，翻译题在成绩页自评。</li>
          <li><b>错题本</b>：答错自动收录，答对自动移出；可筛选、搜索、导出、清空。</li>
          <li><b>背题模式</b>：直接看答案与解析，适合考前快速过一遍。</li>
          <li><b>重置</b>：左下角「重置学习数据」或「数据管理 → 重置系统」。</li>
        </ol>
      </div>
      <div class="card card-pad">
        <div class="card-title">快捷键</div>
        <div class="stack small" style="margin-top:8px;color:var(--text-2)">
          <div class="row-line"><span class="kbd">A</span><span class="kbd">B</span><span class="kbd">C</span> / <span class="kbd">1</span><span class="kbd">2</span><span class="kbd">3</span><span class="muted">选择选项</span></div>
          <div class="row-line"><span class="kbd">Enter</span><span class="muted">下一题 / 交卷</span></div>
          <div class="row-line"><span class="kbd">←</span><span class="kbd">→</span><span class="muted">上一题 / 下一题</span></div>
          <div class="row-line"><span class="kbd">F</span><span class="muted">收藏当前题</span></div>
          <div class="row-line"><span class="kbd">/</span><span class="muted">打开搜索</span></div>
          <div class="row-line"><span class="kbd">Esc</span><span class="muted">关闭弹窗 / 答题卡</span></div>
        </div>
      </div>
    </div>
    <div class="card card-pad" style="margin-top:14px">
      <div class="card-title">部署到 GitHub Pages（可选）</div>
      <ol class="small" style="margin:8px 0 0;padding-left:18px;line-height:2;color:var(--text-2)">
        <li>把你拿到的整个文件夹（index.html、assets、manifest 等）上传到 GitHub 仓库根目录。</li>
        <li>仓库 Settings → Pages → Source 选 <b>Deploy from a branch</b>，Branch 选 <b>main / (root)</b>，保存。</li>
        <li>等 1–2 分钟，访问 <span class="mono">https://用户名.github.io/仓库名/</span> 即可刷题。</li>
        <li>手机上打开同一网址也能刷，数据存在手机浏览器里；换设备时用「导出备份 → 导入备份」搬数据。</li>
      </ol>
      <div class="small muted" style="margin-top:8px">注意：不同网址（本地 file:// 与 GitHub Pages）的数据互相独立，互不同步。</div>
    </div>`;
  }

  /* ------------------------------------------------------------------ 题目详情弹窗 */
  function openQuestionModal(qid) {
    const q = qOf(qid);
    if (!q) return;
    const note = (DB.notes[qid] || {}).text || "";
    openModal({
      title: `${q.paperShort} · 第 ${q.no} 题（${typeName(q)}）`,
      body: `
        <div class="q-stem" style="font-size:.98rem">${esc(q.stem)}</div>
        ${q.prompt ? `<div class="q-prompt">${esc(q.prompt)}</div>` : ""}
        ${isMC(q) ? `<div class="opts" style="margin-top:10px">${(q.options || []).map((o) => `
          <div class="opt ${o.key === q.answer ? "right" : "dim"}"><span class="key">${esc(o.key)}</span>
          <span class="txt">${esc(o.text)}</span></div>`).join("")}</div>` : ""}
        <div class="analysis">
          <div class="ah">${isMC(q) ? "正确答案" : "参考译文"}</div>
          <p class="${isMC(q) ? "" : (q.direction === "en2zh" ? "" : "q-answer-text")}">${esc(answerOf(q))}</p>
          ${q.explain ? `<div class="ah" style="margin-top:10px">解析</div><p>${esc(q.explain)}</p>` : ""}
        </div>
        ${note ? `<div class="small muted" style="margin-top:10px">我的笔记：${esc(note)}</div>` : ""}`,
      actions: [
        { label: "关闭", cls: "ghost" },
        { label: "收藏/取消", cls: "", onClick: () => { toggleFav(qid); return false; } },
        { label: "重做这道题", cls: "primary", onClick: () => { closeOverlay(); startSession(makeSession({ mode: "practice", title: "单题练习", paper: q.paper, ids: [qid] })); } },
      ],
    });
  }

  function toggleFav(qid) {
    if (DB.fav[qid]) delete DB.fav[qid];
    else DB.fav[qid] = Date.now();
    saveDB(true);
    toast(DB.fav[qid] ? "已收藏" : "已取消收藏", "ok");
    render();
  }

  /* ------------------------------------------------------------------ 动作分发 */
  const handlers = {
    nav(el) { go(el.dataset.route); },
    "nav-paper"(el) { go("paper", [el.dataset.p]); },

    resume() {
      const r = loadResume();
      if (!r) return toast("没有可继续的练习", "bad");
      S.session = Object.assign({}, r, { answers: r.answers || {}, drafts: r.drafts || {}, flags: r.flags || {} });
      go(r.mode === "exam" ? "examrun" : "run");
    },
    "discard-resume"() {
      clearResume();
      toast("已放弃上次进度", "ok");
      render();
    },

    "start-practice"() {
      const s = S.setup;
      s.paper = ($("#setup-paper") || {}).value || s.paper;
      s.type = ($("#setup-type") || {}).value || s.type;
      s.order = ($("#setup-order") || {}).value || s.order;
      s.count = ($("#setup-count") || {}).value || s.count;
      s.mode = ($("#setup-mode") || {}).value || s.mode;
      let pool = rangePool().slice();
      if (s.order === "random") pool = shuffle(pool);
      else if (s.order === "wrongfirst") pool.sort((a, b) => ((DB.wrong[b.id] ? 1 : 0) - (DB.wrong[a.id] ? 1 : 0)));
      if (Number(s.count) > 0) pool = pool.slice(0, Number(s.count));
      if (!pool.length) return toast("当前范围没有题目", "bad");
      startSession(makeSession({
        mode: s.mode === "review" ? "review" : "practice",
        review: s.mode === "review",
        title: s.mode === "review" ? "背题模式" : "练习",
        paper: s.range === "paper" ? s.paper : "all",
        ids: pool.map((q) => q.id),
      }));
    },
    "practice-wrong"() {
      const ids = wrongIds();
      if (!ids.length) return toast("错题本是空的", "bad");
      startSession(makeSession({ mode: "wrong", title: "错题重练", paper: "all", ids: shuffle(ids) }));
    },
    "practice-fav"() {
      const ids = favIds();
      if (!ids.length) return toast("还没有收藏", "bad");
      startSession(makeSession({ mode: "fav", title: "收藏重练", paper: "all", ids }));
    },
    "practice-unseen"() {
      const ids = Qs.filter((q) => !(DB.progress[q.id] || {}).seen).map((q) => q.id);
      if (!ids.length) return toast("所有题都练过了，可以刷错题", "ok");
      startSession(makeSession({ mode: "practice", title: "未做过的题", paper: "all", ids: shuffle(ids) }));
    },
    "practice-everwrong"() {
      const ids = Qs.filter((q) => (DB.progress[q.id] || {}).wrong > 0).map((q) => q.id);
      if (!ids.length) return toast("还没有做错过的题", "ok");
      startSession(makeSession({ mode: "practice", title: "做错过的题", paper: "all", ids: shuffle(ids) }));
    },
    "practice-review"() {
      startSession(makeSession({ mode: "review", review: true, title: "背题模式", paper: "all", ids: Qs.map((q) => q.id) }));
    },
    random20() {
      const ids = shuffle(Qs).slice(0, 20).map((q) => q.id);
      startSession(makeSession({ mode: "practice", title: "随机 20 题", paper: "all", ids }));
    },

    "paper-practice"(el) {
      const p = paperOf(el.dataset.paper);
      if (!p) return;
      startSession(makeSession({ mode: "practice", title: p.shortTitle + " · 练习", paper: p.id, ids: p.questions.map((q) => q.id) }));
    },
    "paper-review"(el) {
      const p = paperOf(el.dataset.paper);
      if (!p) return;
      startSession(makeSession({ mode: "review", review: true, title: p.shortTitle + " · 背题", paper: p.id, ids: p.questions.map((q) => q.id) }));
    },
    "paper-exam"(el) {
      S.examCfg.paper = el.dataset.paper;
      go("exam");
    },

    choose(el) { pickOption(el.dataset.key); },
    "reveal-trans"() { revealTrans(); },
    grade(el) { gradeTrans(Number(el.dataset.g)); },
    "next-q"() { nextQ(); },
    "prev-q"() { prevQ(); },
    "jump"(el) { jumpTo(Number(el.dataset.i)); },
    "flag-q"() {
      const s = S.session, q = curQ();
      if (!s || !q) return;
      s.flags[q.id] = !s.flags[q.id];
      saveResume(); render();
    },
    "toggle-sheet"() {
      S.ui.sheet = !S.ui.sheet;
      if (S.ui.sheet) renderSheet();
      else closeOverlay();
    },
    "close-sheet"() { S.ui.sheet = false; closeOverlay(); },
    "toggle-fav"(el) {
      const s = S.session;
      const qid = el.dataset.qid || (s && curQ() ? curQ().id : null);
      if (qid) toggleFav(qid);
    },
    "toggle-note"() { S.ui.noteOpen = !S.ui.noteOpen; render(); },
    "save-note"() {
      const s = S.session, q = curQ();
      const ta = $("#note-input");
      if (!s || !q || !ta) return;
      const v = ta.value.trim();
      if (v) DB.notes[q.id] = { text: v, ts: Date.now() };
      else delete DB.notes[q.id];
      saveDB(true); toast("笔记已保存", "ok"); render();
    },
    "edit-note"(el) { editNote(el.dataset.qid); },
    "delete-note"(el) {
      delete DB.notes[el.dataset.qid];
      saveDB(true); toast("已删除", "ok"); render();
    },
    "notes-clear"() {
      confirmBox({ title: "清空全部笔记", message: "确定删除所有笔记吗？", confirmLabel: "清空", danger: true })
        .then((ok) => { if (!ok) return; DB.notes = {}; saveDB(true); toast("笔记已清空", "ok"); render(); });
    },

    "exit-run"() {
      const s = S.session;
      if (!s) return go("home");
      confirmBox({
        title: s.mode === "exam" ? "退出考试？" : "退出本次练习？",
        message: s.mode === "exam" ? "本次考试进度将不保存。" : "已作答的题目会保存在记录里，未完成的进度可以下次继续。",
        confirmLabel: "退出",
      }).then((ok) => {
        if (!ok) return;
        if (s.mode === "exam") { S.session = null; S.exam = null; clearResume(); }
        else saveResume();
        S.ui.sheet = false; closeOverlay();
        go("home");
      });
    },
    "finish-run"() {
      const s = S.session;
      if (!s) return;
      if (s.mode === "exam") submitExam(false);
      else {
        const answered = Object.keys(s.answers).filter((k) => s.answers[k] && s.answers[k].correct != null).length;
        if (answered === 0) {
          confirmBox({ title: "一轮都没答", message: "现在结束不会产生记录，确定退出吗？", confirmLabel: "结束" })
            .then((ok) => { if (ok) { S.session = null; clearResume(); go("home"); } });
          return;
        }
        finishPractice();
      }
    },
    "submit-exam"() { submitExam(false); },
    "result-grade"(el) { resultGrade(el.dataset.qid, Number(el.dataset.g)); },
    "report-retry"() {
      const r = S.report;
      if (!r) return;
      const ids = r.rows.filter((x) => x.a.correct != null && x.a.correct < 1).map((x) => x.q.id);
      startSession(makeSession({ mode: "wrong", title: "错题重练", paper: "all", ids }));
    },
    "report-clear"() { clearThisRound(); },

    "start-exam"() { startExam(); },

    "wrong-remove"(el) {
      delete DB.wrong[el.dataset.qid];
      saveDB(true); toast("已移出错题本", "ok"); render();
    },
    "wrong-clear"() {
      typedConfirm("清空", { title: "清空错题本", message: "将清空错题本中的全部题目（答题记录保留）。" })
        .then((ok) => { if (!ok) return; DB.wrong = {}; saveDB(true); toast("错题本已清空", "ok"); render(); });
    },
    "wrong-export"() { exportWrongTxt(); },
    "fav-clear"() {
      confirmBox({ title: "清空收藏夹", message: "确定取消全部收藏吗？", confirmLabel: "清空", danger: true })
        .then((ok) => { if (!ok) return; DB.fav = {}; saveDB(true); toast("收藏已清空", "ok"); render(); });
    },
    "retry-q"(el) { startSession(makeSession({ mode: "practice", title: "单题练习", paper: "all", ids: [el.dataset.qid] })); },
    "view-q"(el) { openQuestionModal(el.dataset.qid); },

    "toggle-setting"(el) {
      const k = el.dataset.key;
      DB.settings[k] = !DB.settings[k];
      saveDB(true);
      if (k === "showTimer") render();
      else render();
    },
    "save-goal"() {
      const v = Number(($("#goal-input") || {}).value || 40);
      DB.settings.dailyGoal = clamp(v || 40, 5, 300);
      saveDB(true); toast("已保存", "ok"); render();
    },

    "data-export"() {
      const payload = { app: "nnu-translation-quiz", version: 3, exportedAt: new Date().toISOString(), data: DB };
      download(`刷题备份-${dayKey(Date.now())}.json`, JSON.stringify(payload, null, 2), "application/json");
      toast("备份已导出", "ok");
    },
    "data-export-wrong"() { exportWrongTxt(); },
    "data-export-bank"() {
      download(`题库-${dayKey(Date.now())}.json`, JSON.stringify(BANK, null, 1), "application/json");
      toast("题库已导出", "ok");
    },
    "data-import"() { const i = $("#import-file"); if (i) i.click(); },
    "clear-wrong"() {
      typedConfirm("清空", { title: "清空错题本", message: "将清空错题本中的全部题目（答题记录保留）。" })
        .then((ok) => { if (!ok) return; clearScope("wrong"); toast("错题本已清空", "ok"); render(); });
    },
    "clear-fav"() {
      confirmBox({ title: "清空收藏夹", message: "确定取消全部收藏吗？", confirmLabel: "清空", danger: true })
        .then((ok) => { if (!ok) return; clearScope("fav"); toast("收藏已清空", "ok"); render(); });
    },
    "clear-notes"() {
      confirmBox({ title: "清空笔记", message: "确定删除全部笔记吗？", confirmLabel: "清空", danger: true })
        .then((ok) => { if (!ok) return; clearScope("notes"); toast("笔记已清空", "ok"); render(); });
    },
    "clear-attempts"() {
      typedConfirm("清空", { title: "清空答题记录", message: "将删除全部作答历史、统计、错题本与练习记录（收藏与笔记保留）。" })
        .then((ok) => {
          if (!ok) return;
          clearScope("attempts");
          toast("已清空答题记录", "ok");
          go("home");
        });
    },
    "reset-all"() { resetAll(); },
  };

  async function resetAll() {
    const ok = await typedConfirm("重置", {
      title: "重置系统",
      message: "将清空全部学习数据：答题记录、错题本、收藏、笔记、练习/考试记录与设置，恢复到刚打开时的状态（题库不受影响）。",
      confirmLabel: "确认重置",
    });
    if (!ok) return;
    hardReset();
    toast("已重置为初始状态", "ok");
    go("home");
  }

  /** 真正的重置动作（不含确认框），便于复用与自检 */
  function hardReset() {
    DB = blankDB();
    saveDB(true);
    clearResume();
    S.session = null; S.exam = null; S.report = null; S.ui.sheet = false;
    closeOverlay();
    applyTheme();
  }

  /** 按范围清空（不含确认框） */
  function clearScope(scope) {
    if (scope === "attempts") {
      DB.attempts = []; DB.wrong = {}; DB.sessions = []; DB.progress = {};
    } else if (scope === "wrong") DB.wrong = {};
    else if (scope === "fav") DB.fav = {};
    else if (scope === "notes") DB.notes = {};
    else if (scope === "all") return hardReset();
    saveDB(true);
    clearResume();
  }

  function exportWrongTxt() {
    const ids = wrongIds();
    if (!ids.length) return toast("错题本是空的", "bad");
    const lines = [`错题本  ${new Date().toLocaleString("zh-CN")}`, `共 ${ids.length} 题`, ""];
    ids.forEach((id, i) => {
      const q = qOf(id), w = DB.wrong[id];
      lines.push(`【${i + 1}】${q.paperShort} 第 ${q.no} 题（${typeName(q)}，错 ${w.count || 1} 次）`);
      lines.push(q.stem);
      if (isMC(q)) {
        (q.options || []).forEach((o) => lines.push(`   ${o.key}. ${o.text}`));
        lines.push(`   答案：${q.answer}`);
      } else {
        lines.push(`   参考译文：${q.reference || ""}`);
      }
      if (q.explain) lines.push(`   解析：${q.explain}`);
      lines.push("");
    });
    download(`错题本-${dayKey(Date.now())}.txt`, lines.join("\n"));
    toast("错题已导出", "ok");
  }

  /* ------------------------------------------------------------------ 事件绑定 */
  document.addEventListener("click", (e) => {
    const tab = e.target.closest(".tab, .nav-item");
    if (tab) { e.preventDefault(); go(tab.dataset.route); return; }

    const el = e.target.closest("[data-act]");
    if (el) {
      if (el.disabled) return;
      e.preventDefault();
      const fn = handlers[el.dataset.act];
      if (fn) {
        try { fn(el); } catch (err) { console.error(err); toast("操作失败：" + err.message, "bad"); }
      }
      return;
    }

    const rangeBtn = e.target.closest("#range-seg button");
    if (rangeBtn) { S.setup.range = rangeBtn.dataset.range; render(); return; }

    const themeBtn = e.target.closest("#seg-theme button");
    if (themeBtn) { DB.settings.theme = themeBtn.dataset.theme; saveDB(true); applyTheme(); render(); return; }

    const fontBtn = e.target.closest("#seg-font button");
    if (fontBtn) { DB.settings.font = fontBtn.dataset.font; saveDB(true); applyTheme(); render(); return; }

    const ruleBtn = e.target.closest("#seg-rule button");
    if (ruleBtn) { DB.settings.wrongRule = ruleBtn.dataset.rule; saveDB(true); render(); return; }

    const typeBtn = e.target.closest("#wrong-type button");
    if (typeBtn) { S.filters.wrongType = typeBtn.dataset.type; render(); return; }

    const mask = e.target.closest("[data-mask]");
    if (mask && e.target === mask) closeOverlay();
  });

  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "setup-paper") { S.setup.paper = t.value; render(); }
    else if (t.id === "setup-type") { S.setup.type = t.value; render(); }
    else if (t.id === "setup-order") { S.setup.order = t.value; }
    else if (t.id === "setup-count") { S.setup.count = t.value; }
    else if (t.id === "setup-mode") { S.setup.mode = t.value; }
    else if (t.id === "exam-paper") { S.examCfg.paper = t.value; render(); }
    else if (t.id === "exam-minutes") { S.examCfg.minutes = t.value; }
    else if (t.id === "wrong-paper") { S.filters.wrongPaper = t.value; render(); }
    else if (t.id === "wrong-sort") { S.filters.wrongSort = t.value; render(); }
    else if (t.id === "fav-paper") { S.filters.favPaper = t.value; render(); }
    else if (t.id === "import-file") {
      const f = t.files && t.files[0];
      if (f) importBackup(f);
    }
  });

  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "wrong-q") {
      S.filters.wrongQ = t.value;
      clearTimeout(t.__t);
      t.__t = setTimeout(() => {
        const pos = t.selectionStart;
        render();
        const again = $("#wrong-q");
        if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch { } }
      }, 300);
    } else if (t.id === "fav-q") {
      S.filters.favQ = t.value;
      clearTimeout(t.__t);
      t.__t = setTimeout(() => {
        const pos = t.selectionStart;
        render();
        const again = $("#fav-q");
        if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch { } }
      }, 300);
    } else if (t.id === "search-input") {
      S.ui.searchQ = t.value;
      clearTimeout(t.__t);
      t.__t = setTimeout(() => {
        const pos = t.selectionStart;
        render();
        const again = $("#search-input");
        if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch { } }
      }, 260);
    } else if (t.id === "trans-input") {
      const s = S.session;
      if (s) { s.drafts = s.drafts || {}; s.drafts[t.dataset.qid] = t.value; }
    }
  });

  async function importBackup(file) {
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const data = json.data || json;
      if (!data || (!Array.isArray(data.attempts) && !data.wrong)) throw new Error("文件格式不正确");
      const ok = await confirmBox({
        title: "导入备份",
        message: `将用备份覆盖当前全部数据（答题 ${(data.attempts || []).length} 条、错题 ${Object.keys(data.wrong || {}).length} 条）。`,
        confirmLabel: "覆盖导入", danger: true,
      });
      if (!ok) return;
      const base = blankDB();
      DB = Object.assign(base, data);
      DB.settings = Object.assign(base.settings, data.settings || {});
      saveDB(true);
      toast("导入完成", "ok");
      go("home");
    } catch (err) {
      toast("导入失败：" + err.message, "bad");
    }
  }

  document.addEventListener("keydown", (e) => {
    const inField = e.target.matches("input, textarea, select");
    if (e.key === "Escape") {
      if ($("#overlay-root").innerHTML) { closeOverlay(); S.ui.sheet = false; return; }
      if (inField) { e.target.blur(); return; }
    }
    if (inField) return;

    if (e.key === "/") { e.preventDefault(); go("search"); setTimeout(() => { const i = $("#search-input"); if (i) i.focus(); }, 60); return; }

    if (S.route !== "run" && S.route !== "examrun") return;
    const s = S.session;
    if (!s) return;
    const q = curQ();
    if (!q) return;
    const k = e.key.toLowerCase();
    const keyMap = { a: "A", b: "B", c: "C", 1: "A", 2: "B", 3: "C" };
    if (keyMap[k] && isMC(q)) {
      e.preventDefault();
      pickOption(keyMap[k]);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (s.mode === "exam" && s.idx === s.ids.length - 1) submitExam(false);
      else nextQ();
      return;
    }
    if (e.key === "ArrowRight") { e.preventDefault(); nextQ(); return; }
    if (e.key === "ArrowLeft") { e.preventDefault(); prevQ(); return; }
    if (k === "f") { e.preventDefault(); toggleFav(q.id); }
  });

  window.addEventListener("beforeunload", () => { if (saveTimer) { clearTimeout(saveTimer); try { localStorage.setItem(DB_KEY, JSON.stringify(DB)); } catch { } } });
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveDB(true); });
  window.addEventListener("resize", () => { if (S.route === "run" || S.route === "examrun") { if (S.ui.sheet) renderSheet(); } });

  $("#btn-theme").addEventListener("click", () => {
    DB.settings.theme = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    saveDB(true);
    applyTheme();
    if (S.route === "settings") render();
  });
  $("#btn-search-top").addEventListener("click", () => { go("search"); setTimeout(() => { const i = $("#search-input"); if (i) i.focus(); }, 60); });
  $("#btn-settings-top").addEventListener("click", () => go("settings"));

  /* ------------------------------------------------------------------ 启动 */
  function boot() {
    loadDB();
    if (!DB.settings.theme) DB.settings.theme = "light";
    applyTheme();
    window.addEventListener("hashchange", onRouteChange);
    if (!location.hash) location.hash = "#/home";
    onRouteChange();
    // 快捷键提示
    console.log("%c学术英语翻译刷题系统 v" + APP_VERSION + " · 题库 " + Qs.length + " 题", "color:#3457d5;font-weight:bold");

    // 仅 http(s) 环境注册 Service Worker（file:// 不支持；GitHub Pages 可离线）
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("sw.js").catch(() => { /* 忽略 */ });
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  // 暴露给自检脚本
  window.NNU = {
    DB: () => DB, S, Qs, Papers, stats, go, handlers,
    resetAll, hardReset, clearScope, recordAnswer, wrongIds, favIds, noteIds,
    _setDB: (d) => { DB = d; },
  };
})();
