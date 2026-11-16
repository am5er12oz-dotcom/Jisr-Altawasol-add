// تحميل إشارات ملف الجيسون في قاعدة البيانات (مرة واحدة، لو الكوليكشن فاضي)
const fs = require("fs");
const path = require("path");
const Sign = require("../models/Sign");

const DIRS = [path.join(__dirname, "data"), path.join(__dirname, "..", "..", "frontend", "json")];

function readDocs() {
  const out = [];
  DIRS.forEach((dir) => {
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => /\.json$/i.test(f) && f.toLowerCase() !== "index.json"); } catch (e) { return; }
    files.forEach((f) => {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
        const list = Array.isArray(j) ? j : Array.isArray(j.signs) ? j.signs : [j];
        list.forEach((d) => { if (d && d.meaning && Array.isArray(d.samples)) out.push(d); });
      } catch (e) { console.warn("[signs] تعذّرت قراءة", f, e.message); }
    });
  });
  return out;
}

// الوجه مش مستخدم في المطابقة ولا في الأفاتار، فبنشيله عشان الحجم
function slim(d, i) {
  return {
    no: d.no || i + 1,
    meaning: String(d.meaning).trim(),
    samples: d.samples.map((s) => ({
      duration: s.duration,
      norm: s.norm,
      frames: (s.frames || []).map((f) => ({ t: f.t, hands: f.hands || [], pose: f.pose || [] })),
    })),
  };
}

async function seedIfEmpty() {
  if ((await Sign.estimatedDocumentCount()) > 0) return { skipped: true };
  const docs = readDocs();
  if (!docs.length) return { skipped: true, note: "مفيش ملف إشارات" };
  await Sign.insertMany(docs.map(slim));
  console.log("[signs] اتحمّلت " + docs.length + " إشارة في قاعدة البيانات");
  return { inserted: docs.length };
}

module.exports = { seedIfEmpty, readDocs, slim };
