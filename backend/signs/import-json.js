// تشغيل يدوي:  node backend/signs/import-json.js            (يضيف الناقص بس)
//              node backend/signs/import-json.js --replace   (يمسح الكوليكشن ويحمّل من الملف)
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });
const mongoose = require("mongoose");
const Sign = require("../models/Sign");
const { readDocs, slim } = require("./seed");

(async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const docs = readDocs();
  if (!docs.length) { console.log("مفيش ملف إشارات في backend/signs/data أو frontend/json"); return process.exit(0); }
  if (process.argv.includes("--replace")) await Sign.deleteMany({});
  const have = new Set((await Sign.find({}, "meaning").lean()).map((s) => s.meaning));
  const fresh = docs.filter((d) => !have.has(String(d.meaning).trim()));
  if (fresh.length) await Sign.insertMany(fresh.map(slim));
  console.log("اتضاف " + fresh.length + " من " + docs.length);
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
