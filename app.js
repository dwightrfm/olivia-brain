/* Ask Olivia: a 100% free coach. The AI brain is a small open model that runs inside the
   visitor's own browser (WebLLM + WebGPU), so there is no server, no key and no cost.
   It searches Olivia's transcripts, then writes the answer from the best passages and shows where. */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const app = $("#app"), chat = $("#chat"), q = $("#q");
  const topicsEl = $("#topics"), scopeBar = $("#scope");

  let DATA = null;          // {videos, paras, topics}
  let scope = null;         // topic id or null
  let INDEX = null;

  /* ---------- load ---------- */
  fetch("data/data.json", { cache: "no-cache" }).then((r) => r.json()).then((d) => { DATA = d; app.hidden = false; start(); })
    .catch(() => { document.body.innerHTML = "<p style='padding:24px;font-family:sans-serif'>Could not load Olivia's data.</p>"; });

  /* ---------- search ---------- */
  const STOP = new Set("a an and are as at be but by can do does for from had has have how i if in into is it its me my of on or our so that the their them then there these they this to up us was we were what when where which who why will with would you your should could just really very about also than too get got like handle explain say says said someone somebody people thing things tell know go going need want make let lot kind one two yeah okay um uh he she him her his hers friend".split(" "));
  const SYN = {
    fia: ["annuity", "annuities"], annuity: ["fia"],
    rollover: ["401k", "rollovers"], "401k": ["rollover"],
    fna: ["needs", "analysis"], recruit: ["partner"], invite: ["invitation"], pay: ["cash", "flow", "commission", "paid"], paid: ["cash", "flow", "commission"], money: ["cash", "flow", "commission"], license: ["licensing", "licensed"], invitation: ["invite"], friend: ["warm", "contact"], close: ["closing"], objection: ["objections"],
  };
  function stem(w) {
    if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
    if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
    if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
    if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
    return w;
  }
  const toks = (t) => (t.toLowerCase().replace(/long[- ]?term[- ]care/g, "ltc").replace(/indexed universal life/g, "iul").match(/[a-z0-9']+/g) || []).map((w) => w.replace(/'/g, ""));
  const norm = (t) => toks(t).filter((w) => !STOP.has(w)).map(stem);

  function buildIndex() {
    const docs = DATA.paras.map((p, i) => {
      const v = DATA.videos[p[0]];
      const terms = norm(p[2]); const tf = new Map();
      terms.forEach((w) => tf.set(w, (tf.get(w) || 0) + 1));
      return { i, v: p[0], t: p[1], text: p[2], flag: p[3], len: terms.length || 1, tf, raw: " " + toks(p[2]).join(" ") + " ", title: new Set(norm(v.title)) };
    });
    const df = new Map(); let total = 0;
    docs.forEach((d) => { total += d.len; d.tf.forEach((_, w) => df.set(w, (df.get(w) || 0) + 1)); });
    INDEX = { docs, df, avg: total / docs.length, n: docs.length };
  }
  function search(query, topicId) {
    const base = norm(query); if (!base.length) return [];
    const qs = new Map(); base.forEach((w) => qs.set(w, 1));
    toks(query).forEach((w) => (SYN[w] || []).forEach((s) => { const k = stem(s); if (!qs.has(k)) qs.set(k, 0.45); }));
    const rawQ = toks(query).filter((w) => !STOP.has(w));
    const allowed = topicId ? new Set(DATA.topics.find((t) => t.id === topicId).videos) : null;
    const k1 = 1.4, b = 0.75, out = [];
    for (const d of INDEX.docs) {
      if (allowed && !allowed.has(d.v)) continue;
      let s = 0, hit = 0;
      qs.forEach((wt, w) => {
        const f = d.tf.get(w); const n = INDEX.df.get(w) || 0;
        const idf = Math.log(1 + (INDEX.n - n + 0.5) / (n + 0.5));
        if (f) { hit++; s += wt * idf * (f * (k1 + 1)) / (f + k1 * (1 - b + b * d.len / INDEX.avg)); }
        if (d.title.has(w)) s += wt * idf * 0.25;
      });
      if (!s) continue;
      for (let i = 0; i < rawQ.length - 1; i++) if (d.raw.includes(" " + rawQ[i] + " " + rawQ[i + 1] + " ")) s += 2.2;
      s *= Math.pow(Math.min(1, hit / Math.max(1, base.length)), 1.3);
      if (d.flag) s *= 0.65;
      out.push({ d, s });
    }
    out.sort((a, c) => c.s - a.s);
    // at most 2 per video
    const per = new Map(), res = [];
    for (const r of out) { const c = per.get(r.d.v) || 0; if (c >= 2) continue; per.set(r.d.v, c + 1); res.push(r); if (res.length >= 9) break; }
    return res;
  }

  /* ---------- rendering ---------- */
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const fmt = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(x).padStart(2, "0"); };
  const link = (v, t) => `https://youtu.be/${v.id}?t=${Math.max(0, Math.floor(t))}`;
  function scroll() { chat.scrollTop = chat.scrollHeight; }
  function addUser(text) {
    chat.insertAdjacentHTML("beforeend", `<div class="msg user"><div class="bubble">${esc(text)}</div></div>`); scroll();
  }
  function addBot(html) {
    const el = document.createElement("div"); el.className = "msg bot";
    el.innerHTML = `<img class="av" src="olivia.jpg" alt=""><div class="bubble">${html}</div>`;
    chat.appendChild(el); scroll(); return el;
  }
  function typing() { return addBot('<div class="dots"><i></i><i></i><i></i></div>'); }

  function excerpt(text, qterms) {
    const words = text.split(/\s+/); const W = 75;
    if (words.length <= W + 15) return { short: words.join(" "), full: null };
    const ql = new Set(qterms);
    let best = 0, bestScore = -1;
    for (let i = 0; i + W <= words.length; i += 5) {
      let c = 0; for (let j = i; j < i + W; j++) if (ql.has(stem(words[j].toLowerCase().replace(/[^a-z0-9]/g, "")))) c++;
      if (c > bestScore) { bestScore = c; best = i; }
    }
    const piece = words.slice(best, best + W).join(" ");
    return { short: (best > 0 ? "… " : "") + piece + (best + W < words.length ? " …" : ""), full: text };
  }
  function hl(text, qterms) {
    const ql = new Set(qterms);
    return esc(text).replace(/[A-Za-z0-9']+/g, (w) => (ql.has(stem(w.toLowerCase().replace(/'/g, ""))) ? `<mark>${w}</mark>` : w));
  }
  function quoteCard(r, qterms) {
    const v = DATA.videos[r.d.v]; const ex = excerpt(r.d.text, qterms);
    const id = "q" + Math.random().toString(36).slice(2, 8);
    return `<div class="quote"><div class="qt" id="${id}">${hl(ex.short, qterms)}</div>
      <div class="src">${v.id ? `<a class="watch" href="${link(v, r.d.t)}" target="_blank" rel="noopener">▶ Watch at ${fmt(r.d.t)}</a>` : `<span class="watch audio">🎧 In the recording at ${fmt(r.d.t)}</span>`}
      <span class="vt">${esc(v.title)}</span>
      ${ex.full ? `<button class="more" data-t="${id}" data-full="${encodeURIComponent(ex.full)}" data-short="${encodeURIComponent(ex.short)}" type="button">Show the whole part</button>` : ""}
      ${v.tag ? `<span class="warn">${esc(v.tag)}</span>` : ""}${r.d.flag ? `<span class="warn">A guest or another trainer may be speaking here, not Olivia</span>` : ""}</div></div>`;
  }
  function chipsHtml(qs) { return qs.length ? `<div class="chips">${qs.map((x) => `<button class="chip" data-ask="${esc(x)}" type="button">${esc(x)}</button>`).join("")}</div>` : ""; }

  function followUps(results) {
    const seen = new Set(), out = [];
    for (const r of results) {
      const v = DATA.videos[r.d.v]; if (seen.has(v.index)) continue; seen.add(v.index);
      (v.questions || []).slice(0, 1).forEach((x) => out.push(x));
      if (out.length >= 3) break;
    }
    return out;
  }
  function answer(query) {
    const res = search(query, scope);
    const qterms = [...new Set([...norm(query)])];
    const top = res.length ? res[0].s : 0;
    if (!res.length || top < 2.2) {
      const t = scope ? DATA.topics.find((x) => x.id === scope) : null;
      const sugg = t ? t.starters.slice(0, 3) : DATA.topics.flatMap((x) => x.starters.slice(0, 1)).slice(0, 4);
      return `<p class="lead">I don't think I covered that one in my trainings${t ? " in this topic" : ""}. Try asking it another way, or ask your trainer.</p>
        <p class="note">Some things you can ask me:</p>${chipsHtml(sugg)}`;
    }
    const shown = res.slice(0, 3), rest = res.slice(3, 6);
    const lead = top > 7 ? "Here's how I teach this. Watch the spot, then practice it out loud:" : "Here's the closest thing I teach on that:";
    let html = `<p class="lead">${lead}</p>` + shown.map((r) => quoteCard(r, qterms)).join("");
    if (rest.length) {
      const id = "m" + Math.random().toString(36).slice(2, 8);
      html += `<div id="${id}" hidden>${rest.map((r) => quoteCard(r, qterms)).join("")}</div>
        <button class="more" data-reveal="${id}" type="button">Show ${rest.length} more places I cover this</button>`;
    }
    const f = followUps(res).filter((x) => x.toLowerCase() !== query.toLowerCase());
    if (f.length) html += `<p class="note" style="margin-top:14px">You might ask next:</p>${chipsHtml(f)}`;
    return html;
  }
  /* ---------- AI brain (in the browser, free) ---------- */
  const BRAIN = { ready: false, state: "idle", engine: null };
  const isMobile = /iphone|ipad|android|mobile/i.test(navigator.userAgent) || (navigator.deviceMemory && navigator.deviceMemory <= 4);
  const MODEL = isMobile ? "Qwen2.5-1.5B-Instruct-q4f16_1-MLC" : "Qwen2.5-3B-Instruct-q4f16_1-MLC";
  const SIZE = isMobile ? "about 1 GB" : "about 2 GB";
  const SYSTEM = `You are Olivia Sula-Wang, a top leader and trainer at Team RISE (a financial services team). You are coaching a teammate.
Speak in first person as Olivia: warm, direct, practical, short plain sentences, like a coach talking to a teammate.
Use ONLY the excerpts from your own trainings that are given with the question. Never invent product details, numbers, rates, scripts or compliance claims.
If the excerpts do not answer the question, say you have not covered that one and suggest asking their trainer.
Some excerpts are marked as a guest, a carrier trainer or a client, not you. Say who said it (for example "the Nationwide trainer explains"), never claim it as yours.
When an excerpt contains a script or the exact words to say, give those words (cleaned up) in quotation marks instead of writing your own.
The excerpts come from messy automatic captions: clean up the wording but keep the meaning.
Keep it under 150 words unless the person asks for steps. For steps use a short numbered list. Refer to trainings by name, for example "in my Step 1 training". Never use dashes as punctuation. Do not mention excerpt numbers.`;
  const brainBox = $("#brain"), brainTxt = $("#brain-text"), brainBar = $("#brain-bar"), brainWrap = $("#brain-barwrap"), brainGo = $("#brain-go");
  function setBrain(state, p, detail) {
    brainBox.hidden = false; brainGo.hidden = true; brainWrap.hidden = true;
    if (state === "loading") {
      const pct = Math.round((p || 0) * 100);
      brainTxt.textContent = `Waking up Olivia's brain: ${pct}%. One time download (${SIZE}), then it stays on this device. Ask away meanwhile, I'll use her exact words until it's ready.`;
      brainWrap.hidden = false; brainBar.style.width = pct + "%";
    } else if (state === "ready") {
      brainTxt.textContent = "AI brain is on. I'll answer in my own words from my trainings and show you where.";
      const tg = document.querySelector(".top-tag"); tg.textContent = "AI brain on"; tg.classList.add("ok");
      setTimeout(() => { brainBox.hidden = true; }, 6000);
    } else if (state === "nogpu") {
      brainTxt.textContent = "This browser can't run the AI brain, so I'll show you my exact words from the trainings. Chrome on a computer works best.";
      setTimeout(() => { brainBox.hidden = true; }, 12000);
    } else if (state === "offer") {
      brainTxt.textContent = `Want me to answer in conversation? It's a one time download (${SIZE}). Use Wi-Fi.`; brainGo.hidden = false;
    } else if (state === "error") {
      brainTxt.textContent = "Couldn't start the AI brain, so I'll show my exact words instead."; brainGo.hidden = false; brainGo.textContent = "Try again";
    }
  }
  async function loadBrain() {
    if (BRAIN.state === "loading" || BRAIN.ready) return;
    BRAIN.state = "loading";
    try { if (!navigator.gpu || !(await navigator.gpu.requestAdapter())) throw new Error("nogpu"); }
    catch (e) { BRAIN.state = "nogpu"; setBrain("nogpu"); return; }
    setBrain("loading", 0);
    try {
      const wl = await import("https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm");
      BRAIN.engine = await wl.CreateMLCEngine(MODEL, { initProgressCallback: (r) => setBrain("loading", r.progress) });
      BRAIN.ready = true; BRAIN.state = "ready"; setBrain("ready");
      try { localStorage.setItem("olivia_brain_on", "1"); } catch (e) {}
    } catch (e) { console.warn("brain failed", e); BRAIN.state = "idle"; setBrain("error"); }
  }
  const hist = [];
  const cleanDash = (s) => s.replace(/\s*[\u2014\u2013]\s*/g, ", ");
  function fmtAnswer(t) {
    t = esc(cleanDash(t)).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    return t.split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
  }
  function userPrompt(text, ctx) {
    const ex = ctx.map((r, i) => {
      const v = DATA.videos[r.d.v];
      const who = v.tag ? ", LIVE CLIENT MEETING (the client Victor speaks in places, not Olivia)" : r.d.flag ? `, SPEAKER: ${v.who || "a guest"} (not Olivia)` : "";
      return `[${i + 1}] (${v.title}, at ${fmt(r.d.t)}${who})\n${r.d.text.split(/\s+/).slice(0, 140).join(" ")}`;
    }).join("\n\n");
    return `EXCERPTS FROM MY TRAININGS:\n${ex}\n\nTEAMMATE'S QUESTION: ${text}`;
  }
  let busy = false;
  async function streamAnswer(text, res, qterms) {
    const el = addBot('<div class="ai"><span class="cursor"></span></div>');
    const box = el.querySelector(".ai");
    const ctx = res.slice(0, 5);
    const msgs = [{ role: "system", content: SYSTEM }, ...hist.slice(-6), { role: "user", content: userPrompt(text, ctx) }];
    let out = "";
    const stream = await BRAIN.engine.chat.completions.create({ messages: msgs, stream: true, temperature: 0.35, top_p: 0.9, max_tokens: 420 });
    for await (const ch of stream) {
      out += ch.choices[0]?.delta?.content || "";
      box.innerHTML = fmtAnswer(out) + '<span class="cursor"></span>'; scroll();
    }
    out = cleanDash(out).trim();
    box.innerHTML = fmtAnswer(out);
    hist.push({ role: "user", content: text }, { role: "assistant", content: out });
    const seen = new Set(), srcs = [];
    for (const r of ctx) { const k = r.d.v + ":" + Math.floor(r.d.t / 60); if (!seen.has(k)) { seen.add(k); srcs.push(r); } if (srcs.length >= 4) break; }
    let extra = `<details class="srcs"><summary>Where I teach this (${srcs.length} spots, with video links)</summary>${srcs.map((r) => quoteCard(r, qterms)).join("")}</details>`;
    const f = followUps(res).filter((x) => x.toLowerCase() !== text.toLowerCase());
    if (f.length) extra += `<p class="note">You might ask next:</p>${chipsHtml(f)}`;
    box.insertAdjacentHTML("afterend", extra); scroll();
  }
  async function ask(text) {
    text = text.trim(); if (!text || busy) return;
    busy = true; $("#send").disabled = true;
    clearHero(); addUser(text);
    const prevQ = [...hist].reverse().find((m) => m.role === "user");
    const rq = text.split(/\s+/).length < 4 && prevQ ? text + " " + prevQ.content : text;
    const res = search(rq, scope), qterms = [...new Set(norm(rq))];
    const t = typing();
    try {
      if (BRAIN.ready && res.length && res[0].s >= 2.2) { t.remove(); await streamAnswer(text, res, qterms); }
      else { await new Promise((r) => setTimeout(r, 350)); t.remove(); addBot(answer(rq)); }
    } catch (e) {
      console.warn(e); t.remove(); addBot(answer(rq));
    }
    busy = false; $("#send").disabled = false; q.focus();
  }

  /* ---------- topics ---------- */
  function renderTopics() {
    topicsEl.innerHTML = `<button class="topic on" data-topic="" type="button"><span class="ico">★</span><span class="tn">All topics</span><span class="tc">${DATA.videos.length}</span></button>` +
      DATA.topics.map((t) => `<button class="topic" data-topic="${t.id}" type="button"><span class="ico">${t.icon}</span><span class="tn">${esc(t.name)}</span><span class="tc">${t.videos.length}</span></button>`).join("");
  }
  function setScope(id) {
    scope = id || null;
    topicsEl.querySelectorAll(".topic").forEach((b) => b.classList.toggle("on", (b.dataset.topic || "") === (id || "")));
    const t = scope ? DATA.topics.find((x) => x.id === scope) : null;
    $("#top-title").textContent = t ? t.name : "All topics";
    scopeBar.hidden = !t; if (t) $("#scope-name").textContent = t.name;
    document.querySelector(".app").classList.remove("open");
    if (!t) { newChat(); return; }
    clearHero();
    const vids = t.videos.map((i) => DATA.videos[i]);
    const list = vids.map((v) => `<div class="vrow"><b>${esc(v.title)}</b><span class="meta">${fmt(v.seconds)}</span><p>${esc(v.summary)}</p>${v.id ? `<a href="https://youtu.be/${v.id}" target="_blank" rel="noopener">Watch the full video</a>` : ""}</div>`).join("");
    const tel = addBot(`<p class="lead"><b>${esc(t.name)}.</b> ${esc(t.blurb)} I'll search only these videos now:</p><div class="vlist">${list}</div><p class="note">Ask me something, or start here:</p>${chipsHtml(t.starters.slice(0, 4))}`);
    chat.scrollTop = Math.max(0, tel.offsetTop - 16);
  }
  function clearHero() { const h = chat.querySelector(".hero"); if (h) h.remove(); const s = chat.querySelector(".starters"); if (s) s.remove(); }
  function newChat() {
    chat.innerHTML = "";
    const starters = DATA.topics.map((t) => ({ t: t.name, q: t.starters[0] })).filter((x) => x.q).slice(0, 6);
    chat.insertAdjacentHTML("beforeend", `<div class="hero"><img src="olivia.jpg" alt="Olivia"><h2>Hey, I'm Olivia.</h2>
      <p>Ask me about the steps, scripts, products, licensing, or building your business. I'll answer from my trainings and show you the exact spot in the video.</p></div>
      <div class="starters">${starters.map((s) => `<button class="chip" data-ask="${esc(s.q)}" type="button"><small>${esc(s.t)}</small>${esc(s.q)}</button>`).join("")}</div>`);
    q.focus();
  }

  /* ---------- wiring ---------- */
  function start() {
    buildIndex(); renderTopics(); newChat();
    brainGo.addEventListener("click", () => { BRAIN.state = "idle"; loadBrain(); });
    let wanted = false; try { wanted = localStorage.getItem("olivia_brain_on") === "1"; } catch (e) {}
    if (!isMobile || wanted) loadBrain(); else setBrain("offer");
    topicsEl.addEventListener("click", (e) => { const b = e.target.closest(".topic"); if (b) setScope(b.dataset.topic); });
    $("#new-chat").addEventListener("click", () => { setScope(null); });
    $("#scope-clear").addEventListener("click", () => setScope(null));
    $("#menu").addEventListener("click", () => document.querySelector(".app").classList.add("open"));
    $("#scrim").addEventListener("click", () => document.querySelector(".app").classList.remove("open"));
    chat.addEventListener("click", (e) => {
      const a = e.target.closest("[data-ask]"); if (a) { ask(a.dataset.ask); return; }
      const r = e.target.closest("[data-reveal]"); if (r) { const el = document.getElementById(r.dataset.reveal); el.hidden = false; r.remove(); return; }
      const m = e.target.closest(".more[data-t]");
      if (m) {
        const box = document.getElementById(m.dataset.t); const open = m.dataset.open === "1";
        const qterms = norm(lastQuery);
        box.innerHTML = hl(decodeURIComponent(open ? m.dataset.short : m.dataset.full), qterms);
        m.dataset.open = open ? "0" : "1"; m.textContent = open ? "Show the whole part" : "Show less";
      }
    });
    $("#composer").addEventListener("submit", (e) => { e.preventDefault(); const v = q.value; q.value = ""; grow(); lastQuery = v; ask(v); });
    q.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#composer").requestSubmit(); } });
    q.addEventListener("input", grow);
  }
  let lastQuery = "";
  const _ask = ask; ask = function (t) { lastQuery = t; return _ask(t); };
  function grow() { q.style.height = "auto"; q.style.height = Math.min(q.scrollHeight, 140) + "px"; }
})();
