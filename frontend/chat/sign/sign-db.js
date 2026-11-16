// ============================================================
//  SignDB: قاعدة الإشارات
//   - بتحمّل الفهرس وملفات الجيسون
//   - نص عربي  -> سلسلة إشارات (للأفاتار)   : planFromText
//   - إحداثيات -> أقرب كلمات (للتسجيل)       : match
// ============================================================
const SignDB = (() => {
  const C = SIGN_CONFIG;
  let signs = [];
  let phraseMap = new Map(); // عبارة منظّفة -> إشارة
  let maxWords = 1;
  let indexPromise = null;

  // ---------- تنظيف النص العربي ----------
  function norm(s) {
    return String(s == null ? "" : s)
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/ى/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/ؤ/g, "و")
      .replace(/ئ/g, "ي")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  // ---------- ★ سطر الربط رقم 2: شكل بيانات الإشارة ----------
  // لو شكل ملفات الجيسون عندك مختلف، عدّلي الدالتين دول بس.

  // عنصر واحد من الفهرس
  function normalizeIndexEntry(e) {
    return {
      id: String(e.id || e.word || e.meaning || e.name),
      word: e.word || e.meaning || e.name || "",
      aliases: e.aliases || e.synonyms || [],
      file: e.file || e.url || null,
      inline: e.frames ? e : null, // لو الإحداثيات جوّه الفهرس نفسه
    };
  }

  // ملف إشارة واحد -> { fps, frames:[{l:[21 نقطة]|null, r:[...]|null}] }
  function toPts(h) {
    if (!h) return null;
    if (typeof h[0] === "number" && h.length === 63) { // مصفوفة مسطّحة x,y,z,x,y,z...
      const out = [];
      for (let i = 0; i < 63; i += 3) out.push([h[i], h[i + 1], h[i + 2]]);
      return out;
    }
    if (h.length !== 21) return null;
    return h.map((p) => (Array.isArray(p) ? [p[0], p[1], p[2] || 0] : [p.x, p.y, p.z || 0]));
  }
  // فريم واحد -> { l, r }  (بيقبل عدة أشكال شائعة، منها شكل ميديا بايب الأصلي)
  function labelOf(x) {
    if (!x) return "";
    const o = Array.isArray(x) ? x[0] : x;
    return String((o && (o.categoryName || o.label || o.displayName || o.handedness)) || (typeof o === "string" ? o : "")).toLowerCase();
  }
  function frameHands(f) {
    if (f == null) return { l: null, r: null };
    if (Array.isArray(f)) {
      if (f.length === 21 || f.length === 63) return { l: null, r: toPts(f) };           // إيد واحدة
      if (f.length && f[0] && f[0].length === 21 || (f[0] && f[0].length === 63)) return { l: toPts(f[0]), r: toPts(f[1]) }; // [إيد، إيد]
      return { l: toPts(f[0]), r: toPts(f[1]) };
    }
    const h = f.hands || f;
    // شكل ميديا بايب: landmarks = [ إيد، إيد ] + handedness/handednesses
    const lms = h.landmarks || h.multiHandLandmarks || h.multi_hand_landmarks;
    if (Array.isArray(lms) && lms.length && Array.isArray(lms[0]) && (lms[0].length === 21 || lms[0].length === 63)) {
      const hs = h.handedness || h.handednesses || h.multiHandedness || h.multi_handedness || [];
      const out = { l: null, r: null };
      lms.forEach((lm, i) => {
        const lab = labelOf(hs[i]);
        let k = lab.indexOf("left") >= 0 ? "l" : lab.indexOf("right") >= 0 ? "r" : (i === 0 ? "l" : "r");
        if (out[k]) k = k === "l" ? "r" : "l";
        out[k] = toPts(lm);
      });
      return out;
    }
    return { l: toPts(h.l || h.left || h.Left || h.leftHand || h.left_hand), r: toPts(h.r || h.right || h.Right || h.rightHand || h.right_hand) };
  }
  function normalizeSign(raw) {
    const arr = Array.isArray(raw) ? raw : raw.frames || raw.landmarks || [];
    return { fps: raw.fps || C.DEFAULT_FPS, frames: arr.map(frameHands) };
  }

  // ---------- تحميل الفهرس ----------
  function load() {
    if (indexPromise) return indexPromise;
    indexPromise = (async () => {
      let raw, usedUrl = null;
      {
        // نجرّب الـ API الأول (بيقرأ فولدر json)، ولو فشل أو فاضي نجرّب الفهرس مباشرة
        for (const u of [C.SIGNS_INDEX_URL].filter(Boolean)) {
          try {
            const res = await fetch(u, { cache: "no-cache" });
            if (!res.ok) continue;
            const j = await res.json();
            const l = Array.isArray(j) ? j : j.signs || [];
            if (l.length || !raw) { raw = j; usedUrl = u; }
            if (l.length) break;
          } catch (e) { /* جرّب اللي بعده */ }
        }
        if (!raw) throw new Error("signs index not found");
      }
      const list = Array.isArray(raw) ? raw : raw.signs || [];
      const base = new URL(usedUrl || C.SIGNS_INDEX_URL, location.href);
      signs = list.map(normalizeIndexEntry).filter((s) => s.word);
      signs.forEach((s) => {
        s.url = s.file ? new URL(s.file, base).href : null;
        s.clip = null;
        s.phrases = [s.word, ...s.aliases].map(norm).filter(Boolean);
      });
      phraseMap = new Map();
      maxWords = 1;
      signs.forEach((s) =>
        s.phrases.forEach((p) => {
          if (!phraseMap.has(p)) phraseMap.set(p, s);
          maxWords = Math.max(maxWords, p.split(" ").length);
        })
      );
      return signs;
    })().catch((e) => {
      indexPromise = null;
      throw e;
    });
    return indexPromise;
  }

  async function loadClip(s) {
    if (s.clip) return s.clip;
    if (s.failed) return null;
    try {
      let raw = s.inline;
      if (!raw) {
        const r = await fetch(s.url);
        if (!r.ok) throw new Error("missing " + s.url);
        raw = await r.json();
      }
      const clip = normalizeSign(raw);
      if (clip.frames.length < 2) throw new Error("empty clip");
      s.clip = clip;
      return clip;
    } catch (e) {
      s.failed = true;
      if (C.DEBUG) console.warn("[SignDB] تعذّر تحميل", s.word, e.message);
      return null;
    }
  }

  async function loadAll() {
    await load();
    await Promise.all(signs.map(loadClip));
    return signs.filter((s) => s.clip).length;
  }

  // ---------- مطابقة نص عربي -> إشارات ----------
  function lev(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }
  const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length);

  // تصريفات بسيطة: الـ ، و ، بال ، لل
  function variants(t) {
    const v = [t];
    if (t.length > 4 && t.startsWith("ال")) v.push(t.slice(2));
    if (t.length > 3 && t.startsWith("و")) {
      v.push(t.slice(1));
      if (t.length > 5 && t.startsWith("وال")) v.push(t.slice(3));
    }
    if (t.length > 4 && (t.startsWith("بال") || t.startsWith("لل"))) v.push(t.slice(3));
    return v;
  }

  function fuzzy(str) {
    if (str.length < 3) return null;
    let best = null, bestSim = 0;
    phraseMap.forEach((s, p) => {
      if (Math.abs(p.length - str.length) > 3) return;
      const v = sim(str, p);
      if (v > bestSim) { bestSim = v; best = s; }
    });
    return bestSim >= 0.8 ? best : null;
  }

  // بترجّع: [{kind:"sign", sign, said, approx} | {kind:"unknown", said}]
  function planFromText(text) {
    const toks = norm(text).split(" ").filter(Boolean);
    const plan = [];
    let i = 0;
    while (i < toks.length) {
      let hit = null;
      for (let len = Math.min(maxWords, toks.length - i); len >= 1 && !hit; len--) {
        const chunk = toks.slice(i, i + len);
        const joined = chunk.join(" ");
        let s = phraseMap.get(joined), approx = false;
        if (!s && len === 1) {
          for (const v of variants(joined)) { s = phraseMap.get(v); if (s) break; }
        }
        if (!s && len <= 2) { s = fuzzy(joined); approx = !!s; }
        if (s) hit = { kind: "sign", sign: s, said: chunk.join(" "), approx, len };
      }
      if (hit) { plan.push(hit); i += hit.len; }
      else { plan.push({ kind: "unknown", said: toks[i] }); i++; }
    }
    return plan;
  }

  // بتحمّل ملفات الإشارات المطلوبة وتحوّل الفاشل لـ unknown
  async function prepare(plan) {
    await Promise.all(plan.map((p) => (p.kind === "sign" ? loadClip(p.sign) : null)));
    plan.forEach((p) => { if (p.kind === "sign" && !p.sign.clip) { p.kind = "unknown"; } });
    return plan;
  }

  // ---------- التعرّف: إحداثيات الكاميرا -> أقرب كلمات من قاعدة البيانات (المقارنة على السيرفر) ----------
  async function recognize(frames, k = 3) {
    const r = await fetch(C.RECOGNIZE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ frames }),
    });
    if (!r.ok) throw new Error("recognize " + r.status);
    const d = await r.json();
    const top = (d.top || []).slice(0, k);
    if (!top.length) return [];
    const s1 = Math.max(top[0].score, 1e-6);
    const conf1 = top.length > 1 ? Math.max(0.2, 1 - 0.5 * (s1 / Math.max(top[1].score, s1))) : 0.9;
    const out = top
      .map((t, i) => {
        const sign = signs.find((x) => x.id === t.id) || signs.find((x) => x.word === t.meaning);
        if (!sign) return null;
        const conf = i === 0 ? conf1 : Math.max(0.2, conf1 * (s1 / Math.max(t.score, s1)) * 0.8);
        return { sign, dist: t.score, conf, level: i === 0 && d.sure ? "sure" : "approx" };
      })
      .filter(Boolean);
    if (C.DEBUG) console.log("[SignDB.recognize]", out.map((x) => `${x.sign.word} d=${x.dist} c=${x.conf.toFixed(2)} ${x.level}`));
    return out;
  }

  return { load, loadAll, prepare, planFromText, recognize, norm, count: () => signs.length, readyCount: () => signs.filter((s) => s.clip).length };
})();
