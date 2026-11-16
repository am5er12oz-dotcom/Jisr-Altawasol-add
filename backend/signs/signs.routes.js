// API الإشارات (من قاعدة البيانات)
//   GET  /api/signs            -> قائمة الكلمات (من غير الإحداثيات)
//   GET  /api/signs/:id        -> إحداثيات إشارة للأفاتار
//   POST /api/signs/recognize  -> الإحداثيات من الكاميرا -> أقرب إشارة في القاعدة
//   GET  /api/signs/status     -> تشخيص
const router = require("express").Router();
const Sign = require("../models/Sign");

const HAND_UNIT = 0.26;      // طول الكف (الرسغ -> المفصل الأوسط) بوحدة عرض الكتفين
const MAX_PLAY_MS = 4000;    // أطول مدة تشغيل للأفاتار لإشارة واحدة

const r3 = (n) => Math.round(n * 1000) / 1000;

// عيّنة من الملف  ->  { fps, frames: [{ l, r }] }
// كل نقطة بتبقى بالنسبة للكتفين (الكتف الأيسر والأيمن على بُعد 1)، والمحور y لتحت
function convertSample(sm) {
  const src = Array.isArray(sm && sm.frames) ? sm.frames : [];
  const frames = src.map((f) => {
    const out = { l: null, r: null };
    const hands = Array.isArray(f && f.hands) ? f.hands : [];
    const pose = Array.isArray(f && f.pose) ? f.pose : [];
    hands.forEach((h) => {
      if (!h || !Array.isArray(h.p) || h.p.length !== 21) return;
      let key = String(h.label || "").toLowerCase().indexOf("left") >= 0 ? "l" : "r";
      if (out[key]) key = key === "l" ? "r" : "l";
      const w = pose[key === "r" ? 6 : 5];
      if (!w) return;
      out[key] = h.p.map((q) => [r3(w[0] + q[0] * HAND_UNIT), r3(w[1] + q[1] * HAND_UNIT), r3(q[2] * HAND_UNIT)]);
    });
    return out;
  });
  // فجوات قصيرة في النص (الإيد اختفت فريم أو اتنين): نملاها بالتدريج
  ["l", "r"].forEach((k) => {
    let last = -1;
    for (let i = 0; i < frames.length; i++) {
      if (!frames[i][k]) continue;
      if (last >= 0 && i - last > 1 && i - last <= 4) {
        for (let j = last + 1; j < i; j++) {
          const t = (j - last) / (i - last), a = frames[last][k], b = frames[i][k];
          frames[j][k] = a.map((p, n) => [r3(p[0] + (b[n][0] - p[0]) * t), r3(p[1] + (b[n][1] - p[1]) * t), r3(p[2] + (b[n][2] - p[2]) * t)]);
        }
      }
      last = i;
    }
  });
  const dur = Math.min(Number(sm && sm.duration) || 0, MAX_PLAY_MS) || (frames.length / 30) * 1000;
  const fps = frames.length > 1 ? Math.max(1, ((frames.length - 1) / dur) * 1000) : 30;
  return { fps: Math.round(fps * 100) / 100, frames };
}
const handFrames = (c) => c.frames.filter((f) => f.l || f.r).length;

// أفضل عيّنة للأفاتار: أكتر فريمات فيها إيد
function bestSample(list) {
  return list.slice().sort((a, b) => handFrames(b) - handFrames(a) || b.frames.length - a.frames.length)[0];
}


// ---------- ذاكرة مؤقتة لإشارات القاعدة ----------
let state = { at: 0, signs: [], empty: [] };
let loading = null;

async function refresh(force) {
  if (!force && state.signs.length && Date.now() - state.at < 5 * 60 * 1000) return state;
  if (loading) return loading;
  loading = (async () => {
    const docs = await Sign.find({}).sort({ no: 1 }).lean();
    const signs = [], empty = [];
    docs.forEach((d) => {
      const word = String(d.meaning || d.word || "").trim();
      const raw = Array.isArray(d.samples) ? d.samples : [];
      const conv = raw.map(convertSample).filter((c) => handFrames(c) >= 2);
      if (!word || !conv.length) { if (word) empty.push(word); return; }
      const best = bestSample(conv);
      signs.push({
        id: String(d._id), word, aliases: Array.isArray(d.aliases) ? d.aliases.map(String) : [],
        clip: { fps: best.fps, frames: best.frames },
        feats: raw.filter((x) => x && Array.isArray(x.frames) && x.frames.length >= 2).map((x) => resample(x.frames, 30)),
      });
    });
    state = { at: Date.now(), signs, empty };
    return state;
  })().finally(() => { loading = null; });
  return loading;
}

// ---------- المطابقة (نفس أسلوب صفحة التسجيل القديمة) ----------
function feat(frame) {
  const v = [];
  const slots = { Left: null, Right: null };
  for (const h of (frame && frame.hands) || []) {
    if (h && (h.label === "Left" || h.label === "Right") && Array.isArray(h.p) && h.p.length === 21 && !slots[h.label]) slots[h.label] = h;
  }
  for (const k of ["Left", "Right"]) {
    const h = slots[k];
    if (h) {
      for (const q of h.p) v.push(q[0], q[1]);
      for (let i = 0; i < 6; i++) {
        if (h.rel && h.rel[i]) v.push(h.rel[i][0], h.rel[i][1]); else v.push(0, 0);
      }
    } else {
      for (let i = 0; i < 54; i++) v.push(0);
    }
  }
  const P = frame && frame.pose;
  for (let i = 3; i < 7; i++) {
    if (P && P.length === 7) v.push(P[i][0], P[i][1]); else v.push(0, 0);
  }
  return v;
}
function resample(frames, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(feat(frames[Math.round((i * (frames.length - 1)) / (n - 1))]));
  return out;
}
function dist(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s / a.length);
}
function dtw(a, b, band) {
  const n = a.length, m = b.length;
  let prev = new Array(m + 1).fill(1e18);
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    const cur = new Array(m + 1).fill(1e18);
    const lo = Math.max(1, i - band), hi = Math.min(m, i + band);
    for (let j = lo; j <= hi; j++) cur[j] = dist(a[i - 1], b[j - 1]) + Math.min(prev[j], cur[j - 1], prev[j - 1]);
    prev = cur;
  }
  return prev[m] / (n + m);
}

// ---------- المسارات ----------
router.get("/status", async (req, res) => {
  try {
    const st = await refresh(true);
    res.json({
      source: "mongodb", collection: Sign.collection.name, totalSigns: st.signs.length,
      words: st.signs.map((s) => s.word + " (" + s.feats.length + ")"), withoutSamples: st.empty,
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get("/", async (req, res) => {
  try {
    const st = await refresh();
    res.json({ signs: st.signs.map((s) => ({ id: s.id, word: s.word, aliases: s.aliases, file: "/api/signs/" + s.id })) });
  } catch (e) { res.status(500).json({ error: "تعذّر قراءة الإشارات" }); }
});

router.post("/recognize", async (req, res) => {
  try {
    const frames = req.body && req.body.frames;
    if (!Array.isArray(frames) || frames.length < 2) return res.status(400).json({ error: "التسجيل قصير" });
    const st = await refresh();
    const q = resample(frames, 30);
    const scores = [];
    st.signs.forEach((sg) => {
      let best = 1e18;
      sg.feats.forEach((f) => { const d = dtw(q, f, 8); if (d < best) best = d; });
      if (best < 1e17) scores.push({ id: sg.id, meaning: sg.word, score: Math.round(best * 1000) / 1000 });
    });
    scores.sort((a, b) => a.score - b.score);
    if (!scores.length) return res.json({ best: null, sure: false, top: [] });
    const sure = scores.length < 2 ? true : scores[0].score < scores[1].score * 0.85;
    res.json({ best: scores[0].meaning, sure, top: scores.slice(0, 3) });
  } catch (e) { res.status(500).json({ error: "حصل خطأ، حاول تاني" }); }
});

router.get("/:id", async (req, res) => {
  try {
    const st = await refresh();
    const s = st.signs.find((x) => x.id === req.params.id);
    if (!s) return res.status(404).json({ error: "الإشارة مش موجودة" });
    res.json(s.clip);
  } catch (e) { res.status(500).json({ error: "حصل خطأ" }); }
});

module.exports = router;
