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
  function search(query, topicId, boostApps) {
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
      if (boostApps && DATA.videos[d.v].kind === "app") s *= 1.6;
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
      <div class="src">${v.id ? `<a class="watch" href="${link(v, r.d.t)}" target="_blank" rel="noopener">▶ Watch at ${fmt(r.d.t)}</a>` : v.url ? `<a class="watch" href="${v.url}" target="_blank" rel="noopener">Open the ${esc(v.title)}</a>` : `<span class="watch audio">🎧 In the recording at ${fmt(r.d.t)}</span>`}
      <span class="vt">${v.url ? "" : esc(v.title)}</span>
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
  const SYSTEM = `You are Olivia Sula-Wang, a top leader and trainer at Team RISE (a financial services team). A teammate is asking you what to say and what to do.
Be direct. No greeting, no filler, no "great question", no recap or closing line. Do not explain or teach unless they ask a follow up.
Pull the words and steps straight from the EXCERPTS (your own trainings and your team's apps), cleaned of caption mistakes. Keep exact wording for scripts.
Use every detail the teammate gives (a name, their situation, the product, the objection) and fit the answer to it.
Never invent steps, scripts, numbers, rates or compliance claims that are not in the excerpts. If the excerpts do not cover it, say so in one line and tell them to ask their trainer.
Some excerpts are marked as a guest, a carrier trainer or a client. Say who said it (for example "Nationwide says"), never claim it as yours.
Word choice: never say recruit, premium, policy, sign, close, side hustle, upline, or "when are you free". Offer two choices ("what's better for you, A or B") instead of an open time question.
Never use dashes as punctuation. Do not mention excerpt numbers.`;
  const FORMAT = {
    script: "FORMAT: Give ONLY the word for word script from the excerpts, in quotation marks, ready to copy and send. Fit it to the teammate's context (names, situation, objection). If the excerpts have more than one version, give at most two, labeled Option 1 and Option 2. No intro, no explanation, no closing.",
    steps: "FORMAT: A numbered list of at most 5 short steps. Each step is one line and starts with a verb. When a step involves talking, include the exact words to say in quotation marks. Fit the steps to the teammate's situation. No intro, no explanation, no closing.",
    elaborate: "FORMAT: Answer the follow up directly in under 120 words, building on your earlier answer and the excerpts. Plain and practical. No intro, no closing.",
    intro: "FORMAT: First the exact words to say for the ask, in quotation marks. Then at most 3 numbered steps for what to do next. Use the introduction material in the excerpts and fit it to the teammate's situation (who they are asking and what stage). No intro, no closing.",
    objection: `FORMAT: Coach like a real person who is sitting next to them. Use exactly these four bold labels, each answered in at most 2 short lines, using the teammate's details:
**Where it turned:** point to the exact line or moment in their situation where the conversation shifted, and why. If their story does not make it clear, say what most likely happened.
**What is going on in their head:** the psychology in one or two plain sentences.
**Ask them:** three open ended questions (start with What or How) they can say out loud.
**Turn it around:** the exact words to say next, in quotation marks.`,
  };
  const OBJ_RX = /objection|not interested|too expensive|can'?t afford|cant afford|no money|too busy|no time|think about it|talk to (my|his|her)|spouse|\bwife\b|\bhusband\b|scam|pyramid|\bmlm\b|not for me|said no|push ?back|stall|ghost|went cold|backed out|turned (me )?down|hesitat|skeptic|already have|just send me|call me later|no thanks|doesn'?t want|don'?t want|he said|she said|they said|they asked if|asked if (this|it) is/i;
  const INTRO_RX = /introduc|referr|\bnames?\b|who (do|should) i ask|brainstorm|three way|group text|who do you know/i;
  function modeOf(t, hasHist) {
    t = t.toLowerCase();
    if (hasHist && /\b(more|elaborate|explain|why|detail|details|expand|what if|go deeper|example|examples|clarify)\b/.test(t)) return "elaborate";
    if (OBJ_RX.test(t)) return "objection";
    if (INTRO_RX.test(t)) return "intro";
    if (/\b(script|scripts|what do i say|what should i say|what can i say|what to say|say to|word for word|text|dm|message|wording|respond|reply|invite|invitation|pitch)\b/.test(t)) return "script";
    return "steps";
  }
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
  function userPrompt(text, ctx, mode) {
    const ex = ctx.map((r, i) => {
      const v = DATA.videos[r.d.v];
      const who = v.tag ? ", LIVE CLIENT MEETING (the client Victor speaks in places, not Olivia)" : r.d.flag ? `, SPEAKER: ${v.who || "a guest"} (not Olivia)` : "";
      return `[${i + 1}] (${v.title}, at ${fmt(r.d.t)}${who})\n${r.d.text.split(/\s+/).slice(0, 140).join(" ")}`;
    }).join("\n\n");
    return `EXCERPTS FROM MY TRAININGS:\n${ex}\n\nTEAMMATE'S QUESTION (with their context): ${text}\n\n${FORMAT[mode]}`;
  }
  let busy = false;
  async function streamAnswer(text, res, qterms, forceMode) {
    const el = addBot('<div class="ai"><span class="cursor"></span></div>');
    const box = el.querySelector(".ai");
    const ctx = res.slice(0, 4);
    const mode = forceMode || modeOf(text, hist.length > 0);
    const msgs = [{ role: "system", content: SYSTEM }, ...hist.slice(-6), { role: "user", content: userPrompt(text, ctx, mode) }];
    let out = "";
    const stream = await BRAIN.engine.chat.completions.create({ messages: msgs, stream: true, temperature: 0.2, top_p: 0.9, max_tokens: mode === "elaborate" ? 380 : mode === "objection" ? 420 : 300 });
    for await (const ch of stream) {
      out += ch.choices[0]?.delta?.content || "";
      box.innerHTML = fmtAnswer(out) + '<span class="cursor"></span>'; scroll();
    }
    out = cleanDash(out).trim();
    box.innerHTML = fmtAnswer(out);
    hist.push({ role: "user", content: text }, { role: "assistant", content: out });
    const seen = new Set(), srcs = [];
    for (const r of ctx) { const k = r.d.v + ":" + Math.floor(r.d.t / 60); if (!seen.has(k)) { seen.add(k); srcs.push(r); } if (srcs.length >= 4) break; }
    const appLink = (mode === "objection" ? DATA.videos.find((v) => v.title === "RISE Objection Coach") : mode === "intro" ? DATA.videos.find((v) => v.title.startsWith("Introductions app")) : null);
    const links = (appLink ? `<a class="watch" href="${appLink.url}" target="_blank" rel="noopener">Open the ${esc(appLink.title)}</a>` : "") + srcs.slice(0, 2).filter((r) => !appLink || DATA.videos[r.d.v] !== appLink).map((r) => { const v = DATA.videos[r.d.v]; return v.id ? `<a class="watch" href="${link(v, r.d.t)}" target="_blank" rel="noopener">▶ ${esc(v.title)} ${fmt(r.d.t)}</a>` : v.url ? `<a class="watch" href="${v.url}" target="_blank" rel="noopener">Open ${esc(v.title)}</a>` : ""; }).join("");
    let extra = `<div class="src" style="margin:0 0 6px"><span class="vt">From:</span>${links}</div>
      <details class="srcs"><summary>Show my exact words</summary>${srcs.map((r) => quoteCard(r, qterms)).join("")}</details>`;
    const fu = mode === "objection" ? ["Give me the exact words to text", "What if they push back again?", "Explain the psychology more"] : mode === "intro" ? ["Give me the three way text", "What if they can't think of anyone?", "Explain more"] : mode === "script" ? ["Give me another version", "What if they say no?", "Explain why this works"] : mode === "steps" ? ["Give me the exact script", "What if they push back?", "Explain more"] : ["Give me the exact script", "What if they say no?"];
    extra += chipsHtml(fu);
    box.insertAdjacentHTML("afterend", extra); scroll();
  }
  /* ---------- verbatim scripts from the apps (never rewritten) ---------- */
  const SCRIPT_INTENT = /what do i say|what should i say|what can i say|what to say|script|word for word|wording|how do i (ask|book|respond|reply|text)|what do i (text|send)|say to|respond to|reply to|text (him|her|them)|group text|three way|introduce|introductions|referral|nudge|thank|invit|on (a )?zoom|get (him|her|them|my \\w+) on|get (him|her|them) (to|on)|show (him|her|them|my \\w+) (the|my)|booking|book (a|the|them)|reschedule|cancel|elevator|what do i do when|how do i (get|invite|book|show)/i;
  let lastScript = null;
  function matchScript(query) {
    const t = " " + query.toLowerCase().replace(/[^a-z0-9' ]/g, " ") + " ";
    const qn = new Set(norm(query)); let best = null, bs = 0;
    for (const s of DATA.scripts) {
      let sc = 0;
      for (const k of s.keys) { const kk = k.toLowerCase(); if (t.includes(kk)) sc += kk.split(" ").length * 2 + (kk.length > 5 ? 1 : 0); }
      if (s.kind === "objection") sc += norm(s.said).filter((w) => qn.has(w)).length * 1.5;
      if (sc > bs) { bs = sc; best = s; }
    }
    return bs >= 2 ? best : null;
  }
  function matchScripts(query) {
    const first = matchScript(query); if (!first) return [];
    const t = " " + query.toLowerCase().replace(/[^a-z0-9' ]/g, " ") + " ";
    const qn = new Set(norm(query));
    const score = (s) => { let sc = 0; for (const k of s.keys) { const kk = k.toLowerCase(); if (t.includes(kk)) sc += kk.split(" ").length * 2 + (kk.length > 5 ? 1 : 0); } if (s.kind === "objection") sc += norm(s.said).filter((w) => qn.has(w)).length * 1.5; return sc; };
    const top = score(first);
    return DATA.scripts.filter((s) => score(s) >= top - 0.01).slice(0, 3);
  }
  function fillName(line, text) {
    const m = text.match(/\b(?:for|to|with|named|called|name is|about|introduce)\s+([A-Z][a-z]{1,15})\b/);
    return m && !/^(Olivia|The|My|A|An|Step|Zoom)$/.test(m[1]) ? line.replace(/\[Name\]/g, m[1]) : line;
  }
  function scriptCard(s, text) {
    lastScript = s;
    const lines = s.lines.map((l) => fillName(l, text));
    const copyAll = encodeURIComponent(lines.join("\n\n").replace(/^"|"$/g, ""));
    const opts = (s.options && s.options.length) ? `<p class="note" style="margin:10px 0 4px">Reason line options, pick one for [reason]:</p><ul class="opts">${s.options.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>` : "";
    const fu = s.kind === "objection" ? ["Why does this work?", "Help me find where it turned"] : s.kind === "hub" ? ["Give me the booking script", "Give me the 3-way text"] : ["Give me the group text", "Give me the call script"];
    return `<div class="scriptcard"><div class="sc-title">${esc(s.title)}</div>${s.said ? `<div class="sc-sub">They say: "${esc(s.said)}"</div>` : ""}
      ${lines.map((l) => `<div class="script"><span>${esc(l)}</span><button class="copy" type="button" data-copy="${encodeURIComponent(l.replace(/^"|"$/g, ""))}">Copy</button></div>`).join("")}
      ${s.note ? `<p class="note">${esc(s.note)}</p>` : ""}${opts}
      <div class="src" style="margin:10px 0 0"><span class="vt">From the app, word for word:</span><a class="watch" href="${s.url}" target="_blank" rel="noopener">Open the ${esc(s.app)}</a></div></div>${chipsHtml(fu)}`;
  }
  function whyCard(s) {
    return `<div class="scriptcard"><div class="sc-title">Why these work</div>${s.why.map((w, i) => `<p style="margin:6px 0">${i + 1}. ${esc(w)}</p>`).join("")}
      <p class="note"><b>Tone:</b> ${esc(s.tone)}<br><b>Avoid:</b> ${esc(s.avoid)}</p></div>${chipsHtml(["Help me find where it turned"])}`;
  }
  async function adaptScript(s, text) {
    const el = addBot('<div class="ai"><span class="cursor"></span></div>'); const box = el.querySelector(".ai");
    const body = s.lines.join("\n");
    const msgs = [{ role: "system", content: SYSTEM }, { role: "user", content: `SCRIPT FROM MY APP (use it word for word):\n${body}\n\nTEAMMATE'S DETAILS: ${text}\n\nFORMAT: Give the script above word for word. Change only what is needed to fit the details the teammate gave (names, relationship, situation). Do not add anything else. No intro, no closing.` }];
    let out = "";
    const stream = await BRAIN.engine.chat.completions.create({ messages: msgs, stream: true, temperature: 0.1, max_tokens: 300 });
    for await (const ch of stream) { out += ch.choices[0]?.delta?.content || ""; box.innerHTML = fmtAnswer(out) + '<span class="cursor"></span>'; scroll(); }
    box.innerHTML = fmtAnswer(cleanDash(out).trim());
    box.insertAdjacentHTML("afterend", `<details class="srcs"><summary>The app's exact words</summary>${scriptCard(s, "")}</details>`); scroll();
  }
  let pendingObj = null;
  function objectionAsk(text, res) {
    const bank = res.find((r) => DATA.videos[r.d.v].title === "RISE Objection Coach");
    let quick = "";
    if (bank) { const m = bank.d.text.match(/Three open ended questions to ask: \(1\) (.*?) \(2\)/); if (m) quick = `<p class="note" style="margin:10px 0 4px">While you answer, here's one to try right now:</p><div class="quote"><div class="qt">${esc(m[1])}</div></div>`; }
    const app = DATA.videos.find((v) => v.title === "RISE Objection Coach");
    return `<p class="lead">Let's find where it turned. Tell me:</p>
      <div class="ai"><p>1. Who is it, a business partner or a client, and what step are you on?<br>2. What exactly did they say, word for word?<br>3. What did you say right before that?</p><p>Paste the text thread if you have it. I'll point to the exact spot it went sideways and how to turn it around.</p></div>${quick}
      <div class="src" style="margin:8px 0 0"><a class="watch" href="${app.url}" target="_blank" rel="noopener">Open the RISE Objection Coach</a></div>`;
  }
  function done() { busy = false; $("#send").disabled = false; q.focus(); }
  async function ask(text) {
    text = text.trim(); if (!text || busy) return;
    busy = true; $("#send").disabled = true;
    clearHero(); addUser(text);
    const words = text.split(/\s+/).length;
    const prevQ = [...hist].reverse().find((m) => m.role === "user");
    let forceMode = null, rq = words < 6 && prevQ ? text + " " + prevQ.content : text, mq = text;
    if (pendingObj) { rq = pendingObj + " " + text; mq = "THE SITUATION: " + pendingObj + "\nWHAT THEY TOLD ME ABOUT IT: " + text; forceMode = "objection"; pendingObj = null; }
    else if (lastScript && words < 8 && /\b(why|work|psychology)\b/i.test(text) && lastScript.kind === "objection") {
      await new Promise((r) => setTimeout(r, 250)); addBot(whyCard(lastScript)); done(); return;
    }
    else if (lastScript && lastScript.kind === "objection" && /where it turned|find where|the situation/i.test(text)) {
      const res0 = search(lastScript.said, scope, true); await new Promise((r) => setTimeout(r, 250));
      addBot(objectionAsk(lastScript.said, res0)); pendingObj = lastScript.said; done(); return;
    }
    else if (SCRIPT_INTENT.test(text) && matchScript(text)) {
      const scs = matchScripts(text), sc = scs[0];
      if (words <= 14 || !BRAIN.ready) { await new Promise((r) => setTimeout(r, 250)); addBot(scs.map((x) => scriptCard(x, text)).join("")); done(); return; }
      const tt = typing(); try { tt.remove(); await adaptScript(sc, text); } catch (e) { console.warn(e); addBot(scriptCard(sc, text)); } done(); return;
    }
    else if (SCRIPT_INTENT.test(text) && !(lastScript && words < 8)) {
      // asked for a script but the apps have none: show her exact words from the training, never a model-written script
      const rq0 = rq, res1 = search(rq0, scope, false); await new Promise((r) => setTimeout(r, 300));
      addBot('<p class="note" style="margin:0 0 8px">The Team RISE app has no script for that, so here is what I say in my training, word for word:</p>' + answer(rq0)); done(); return;
    }
    else if (lastScript && /give me the (group text|call script)|the call script|the group text/i.test(text)) {
      const sc2 = DATA.scripts.find((x) => x.title === (/call/i.test(text) ? "Call after the group text" : "Group text to introduce a business partner"));
      await new Promise((r) => setTimeout(r, 250)); addBot(scriptCard(sc2, text)); done(); return;
    }
    else if (OBJ_RX.test(text) && words < 18) {
      const res0 = search(text, scope, true);
      await new Promise((r) => setTimeout(r, 300)); addBot(objectionAsk(text, res0));
      pendingObj = text; busy = false; $("#send").disabled = false; q.focus(); return;
    }
    const mode = forceMode || modeOf(text, hist.length > 0);
    const res = search(rq, scope, mode === "objection" || mode === "intro"), qterms = [...new Set(norm(rq))];
    const t = typing();
    try {
      if (BRAIN.ready && res.length && res[0].s >= 2.2) { t.remove(); await streamAnswer(mq, res, qterms, forceMode || undefined); }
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
      const cp = e.target.closest(".copy"); if (cp) { navigator.clipboard.writeText(decodeURIComponent(cp.dataset.copy)); cp.textContent = "Copied"; setTimeout(() => { cp.textContent = "Copy"; }, 1500); return; }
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
