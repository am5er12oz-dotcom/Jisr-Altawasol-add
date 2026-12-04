// ============================================================
//  قاموس جسر التواصل التفاعلي 3D
//   - يقرأ الإشارات الحقيقية من /api/signs (على الاستضافة مع MongoDB)
//   - وبيرجع تلقائياً لـ /chat/sign/signs.json (لو بتجرب محلياً بدون سيرفر Node)
//   - بيشغّل الشخصيتين ثلاثيتي الأبعاد (شاب / بنت) من Avatar Engine
//   - يدعم تصدير وتنزيل الجملة المتصلة كفيديو (MP4 / WebM) مباشرة من المتصفح!
// ============================================================
(() => {
  "use strict";

  const HAND_UNIT = 0.26;
  const MAX_PLAY_MS = 2600;
  const MAX_STEP_MS = 260;
  const r3 = (n) => Math.round(n * 1000) / 1000;

  const SIGN_META = {
    "مرحبا": {
      icon: "👋", category: "التحيات", categoryIcon: "🤝", bg: "#E0F2FE",
      handshape: "open", location: "head",
      desc: "ارفع يدك بمحاذاة الوجه مع كف مفتوحة وحرّكها بلطف للترحيب."
    },
    "اهلا وسهلا": {
      icon: "🤗", category: "التحيات", categoryIcon: "🤝", bg: "#DCFCE7",
      handshape: "open", location: "chest",
      desc: "افتح الكفين أمام الصدر وحرّكهما بحركة ترحيبية دافئة للداخل."
    },
    "صباح الخير": {
      icon: "🌅", category: "التحيات", categoryIcon: "🤝", bg: "#FEF3C7",
      handshape: "open", location: "hands",
      desc: "ابدأ بإشارة الصباح أمام الصدر ثم افتح الحركة بابتسامة ترحيبية."
    },
    "مساء النور": {
      icon: "🌙", category: "التحيات", categoryIcon: "🤝", bg: "#EDE9FE",
      handshape: "open", location: "chest",
      desc: "أدِّ إشارة المساء أمام الصدر بحركة هادئة وواضحة."
    },
    "عامل إية": {
      icon: "💬", category: "التحيات", categoryIcon: "🤝", bg: "#E0E7FF",
      handshape: "open", location: "chest",
      desc: "ارفع اليدين أمام الصدر بحركة استفهامية ودودة للسؤال عن الحال."
    },
    "الحمد لله": {
      icon: "🤲", category: "الردود", categoryIcon: "✨", bg: "#D1FAE5",
      handshape: "open", location: "head",
      desc: "ضع اليد قرب الصدر والذقن ثم حرّكها لأعلى تعبيراً عن الشكر والحمد."
    },
    "10على10": {
      icon: "💯", category: "الردود", categoryIcon: "✨", bg: "#FEF9C3",
      handshape: "fingers", location: "hands",
      desc: "شكّل الإشارة بوضوح أمام الكتف للدلالة على أن كل شيء ممتاز 10/10."
    },
    "نعم": {
      icon: "✅", category: "الردود", categoryIcon: "✨", bg: "#DCFCE7",
      handshape: "fist", location: "head",
      desc: "اقبض يدك وهزّ المعصم للأمام ولأسفل بوضوح كحركة الموافقة."
    },
    "لا": {
      icon: "❌", category: "الردود", categoryIcon: "✨", bg: "#FEE2E2",
      handshape: "fingers", location: "head",
      desc: "ارفع السبابة وحرّكها يميناً ويساراً بوضوح للتعبير عن الرفض أو النفي."
    },
    "لا مش تمام": {
      icon: "😕", category: "الردود", categoryIcon: "✨", bg: "#FFEDD5",
      handshape: "open", location: "chest",
      desc: "عبّر بحركة اليد عن أن الحال ليس على ما يرام."
    },
    "لا مش اوى": {
      icon: "🤏", category: "الردود", categoryIcon: "✨", bg: "#FFEDD5",
      handshape: "open", location: "chest",
      desc: "أمل الكف يميناً ويساراً للتعبير عن (متوسط / مش أوي)."
    },
    "قليل": {
      icon: "🤏", category: "الوصف", categoryIcon: "📏", bg: "#FCE7F3",
      handshape: "fingers", location: "hands",
      desc: "قرّب الأصابع من بعضها أمام الصدر للدلالة على الكمية القليلة."
    },
    "كبير": {
      icon: "↔️", category: "الوصف", categoryIcon: "📏", bg: "#E0F2FE",
      handshape: "open", location: "hands",
      desc: "باعد بين الكفين أمام الصدر لإظهار الحجم الكبير."
    }
  };

  const CATEGORY_ICONS = {
    "الكل": "🌐",
    "التحيات": "🤝",
    "الردود": "✨",
    "الوصف": "📏",
    "عام": "🤟"
  };

  const SOS_CARDS = [
    { id: "sos_deaf", icon: "🧏‍♂️", title: "أنا أصم", speech: "أنا أصم وأتواصل بلغة الإشارة، أرجو التحدث ببطء أو الكتابة لي.", sub: "أتواصل بلغة الإشارة أو الكتابة", bg: "#e0f2fe" },
    { id: "sos_ambulance", icon: "🚑", title: "أحتاج إسعاف فوراً", speech: "حالة طوارئ! أنا أصم وأحتاج إلى سيارة إسعاف فوراً!", sub: "حالة طبية طارئة وعاجلة", bg: "#fee2e2" },
    { id: "sos_pain", icon: "⚡", title: "عندي ألم شديد", speech: "أنا أشعر بألم شديد وأحتاج إلى طبيب لمساعدتي الآن.", sub: "أحتاج إلى فحص طبي عاجل", bg: "#ffedd5" },
    { id: "sos_medicine", icon: "💊", title: "أحتاج دواء / صيدلية", speech: "من فضلك، أين أقرب صيدلية؟ أحتاج إلى صرف هذا الدواء.", sub: "إرشاد لأقرب صيدلية أو طبيب", bg: "#d1fae5" },
    { id: "sos_help", icon: "🆘", title: "أحتاج مساعدة الآن", speech: "من فضلك ساعدني! أنا أصم وأحتاج إلى المساعدة في هذا الموقف.", sub: "طلب مساعدة فورية من المحيطين", bg: "#ede9fe" },
    { id: "sos_transport", icon: "🚕", title: "توصيل للمستشفى", speech: "من فضلك أريد الذهاب إلى أقرب مستشفى بأسرع وقت.", sub: "رسالة جاهزة للسائق أو المارة", bg: "#cffafe" }
  ];

  // ============================================================
  //  محوّل إحداثيات signs.json (مطابق 100% للـ backend/signs/signs.routes.js)
  // ============================================================
  function curlChirality(p) {
    const vx = (a, b) => [p[b][0] - p[a][0], -(p[b][1] - p[a][1]), -(p[b][2] - p[a][2])];
    const v5 = vx(0, 5), v17 = vx(0, 17);
    const ex = v5[1] * v17[2] - v5[2] * v17[1];
    const ey = v5[2] * v17[0] - v5[0] * v17[2];
    const ez = v5[0] * v17[1] - v5[1] * v17[0];
    const el = Math.hypot(ex, ey, ez);
    if (el < 1e-6) return 0;
    const nx = ex / el, ny = ey / el, nz = ez / el;
    let score = 0;
    for (const st of [5, 9, 13, 17]) {
      const u1 = vx(st, st + 1), u2 = vx(st + 1, st + 2);
      const l1 = Math.hypot(u1[0], u1[1], u1[2]), l2 = Math.hypot(u2[0], u2[1], u2[2]);
      if (l1 < 1e-6 || l2 < 1e-6) continue;
      const a0 = u1[0] / l1, a1 = u1[1] / l1, a2 = u1[2] / l1;
      const b0 = u2[0] / l2, b1 = u2[1] / l2, b2 = u2[2] / l2;
      const d = a0 * b0 + a1 * b1 + a2 * b2;
      if (d < 0.85) {
        const px = b0 - d * a0, py = b1 - d * a1, pz = b2 - d * a2;
        score += px * nx + py * ny + pz * nz;
      }
    }
    return score;
  }

  function resolveHandKey(h, singleHand) {
    let key = String(h.label || "").toLowerCase().indexOf("left") >= 0 ? "l" : "r";
    if (singleHand && Array.isArray(h.rel) && h.rel[0]) {
      const rx = h.rel[0][0];
      const ch = curlChirality(h.p);
      if (key === "r" && rx > 1.0 && ch <= 0.15) key = "l";
      else if (key === "l" && rx < -1.0 && ch >= -0.15) key = "r";
    }
    return key;
  }

  function convertSample(sm) {
    const src = Array.isArray(sm && sm.frames) ? sm.frames : [];
    const frames = src.map((f) => {
      const out = { l: null, r: null };
      const hands = Array.isArray(f && f.hands) ? f.hands : [];
      const pose = Array.isArray(f && f.pose) ? f.pose : [];
      const singleHand = hands.length === 1;
      hands.forEach((h) => {
        if (!h || !Array.isArray(h.p) || h.p.length !== 21) return;
        let key = resolveHandKey(h, singleHand);
        if (out[key]) key = key === "l" ? "r" : "l";
        const w = pose[key === "r" ? 6 : 5];
        if (!w) return;
        const p0 = h.p[0], p9 = h.p[9];
        const s3d = Math.hypot(p9[0] - p0[0], p9[1] - p0[1], p9[2] - p0[2]);
        const sc = HAND_UNIT / (s3d > 0.2 ? s3d : 1);
        out[key] = h.p.map((q) => [
          r3(w[0] + (q[0] - p0[0]) * sc),
          r3(w[1] + (q[1] - p0[1]) * sc),
          r3((q[2] - p0[2]) * sc)
        ]);
      });
      return out;
    });
    ["l", "r"].forEach((k) => {
      let last = -1;
      for (let i = 0; i < frames.length; i++) {
        if (!frames[i][k]) continue;
        if (last >= 0 && i - last > 1 && i - last <= 4) {
          for (let j = last + 1; j < i; j++) {
            const t = (j - last) / (i - last), a = frames[last][k], b = frames[i][k];
            frames[j][k] = a.map((p, n) => [
              r3(p[0] + (b[n][0] - p[0]) * t),
              r3(p[1] + (b[n][1] - p[1]) * t),
              r3(p[2] + (b[n][2] - p[2]) * t)
            ]);
          }
        }
        last = i;
      }
    });
    const maxDur = Math.min(MAX_PLAY_MS, Math.max(950, Math.max(1, frames.length - 1) * MAX_STEP_MS));
    const rawDur = Number(sm && sm.duration) || (frames.length / 10) * 1000;
    const dur = Math.max(600, Math.min(rawDur, maxDur));
    const fps = frames.length > 1 ? Math.max(1, ((frames.length - 1) / dur) * 1000) : 30;
    return { fps: Math.round(fps * 100) / 100, frames };
  }

  const handFrames = (c) => c.frames.filter((f) => f.l || f.r).length;
  function bestSample(list) {
    return list.slice().sort((a, b) => handFrames(b) - handFrames(a) || b.frames.length - a.frames.length)[0];
  }

  // ============================================================
  //  حالة التطبيق
  // ============================================================
  let WORDS_DATA = [];
  let clipCache = new Map();
  let dataSource = "local";

  let activeTab = "dictionary";
  let currentWordIndex = 0;
  let selectedCategory = "all";
  let selectedHandshape = "all";
  let selectedLocation = "all";
  let isSlowMotion = false;
  let isLooping = false;
  let avatarAngle = 0;
  let playRunId = 0;

  let sentenceIds = [];
  let isExportingVideo = false;
  let videoBgImg = null;

  let coachStream = null;
  let coachWordId = null;
  let activeSosCard = null;

  // تحميل صورة الخلفية مسبقاً لاستخدامها في تصدير فيديو الجملة
  (() => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { videoBgImg = img; };
    img.src = "/images/bg-desktop.jpg";
  })();

  function normalizeArabic(str) {
    if (!str) return "";
    return String(str)
      .replace(/[\u064B-\u065F\u0670]/g, "")
      .replace(/[إأآا]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .trim()
      .toLowerCase();
  }

  function lookupMeta(word) {
    if (SIGN_META[word]) return SIGN_META[word];
    const norm = normalizeArabic(word);
    for (const k of Object.keys(SIGN_META)) {
      if (normalizeArabic(k) === norm) return SIGN_META[k];
    }
    return {
      icon: "🤟",
      category: "عام",
      categoryIcon: "🤟",
      bg: "#E0F2FE",
      handshape: "open",
      location: "hands",
      desc: `شاهد حركة الأفاتار ثلاثي الأبعاد لإشارة «${word}» ودوّر الزاوية لرؤية تفاصيل اليد والأصابع.`
    };
  }

  function detectHandStyle(clip) {
    if (!clip || !Array.isArray(clip.frames)) return "إشارة 3D";
    const bothCount = clip.frames.filter((f) => f.l && f.r).length;
    return bothCount >= 2 ? "بكلتا اليدين" : "بيد واحدة";
  }

  function enrichSignEntry(id, word, aliases, file, clip) {
    const meta = lookupMeta(word);
    const cat = meta.category || "عام";
    return {
      id: String(id),
      word: String(word).trim(),
      aliases: Array.isArray(aliases) ? aliases : [],
      file: file || null,
      clip: clip || null,
      icon: meta.icon,
      category: cat,
      categoryIcon: meta.categoryIcon || CATEGORY_ICONS[cat] || "🤟",
      bg: meta.bg || "#E0F2FE",
      handshape: meta.handshape || "open",
      location: meta.location || "hands",
      handStyle: clip ? detectHandStyle(clip) : "إشارة 3D",
      desc: meta.desc
    };
  }

  async function loadAllSigns() {
    try {
      const res = await fetch("/api/signs", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.signs) && data.signs.length) {
          dataSource = "api";
          return data.signs.map((s) => enrichSignEntry(s.id, s.word, s.aliases, s.file, null));
        }
      }
    } catch (e) {}

    const res = await fetch("/chat/sign/signs.json", { cache: "no-store" });
    if (!res.ok) throw new Error("تعذّر تحميل ملف الإشارات signs.json");
    const raw = await res.json();
    const arr = Array.isArray(raw) ? raw : (raw.signs || []);
    const list = [];
    arr.forEach((d) => {
      const word = String(d.meaning || d.word || "").trim();
      const samples = Array.isArray(d.samples) ? d.samples : [];
      const conv = samples.map(convertSample).filter((c) => handFrames(c) >= 2);
      if (!word || !conv.length) return;
      const best = bestSample(conv);
      const id = String(d.id || d._id || word);
      const clip = { fps: best.fps, frames: best.frames };
      clipCache.set(id, clip);
      list.push(enrichSignEntry(id, word, d.aliases, null, clip));
    });
    dataSource = "local";
    return list;
  }

  async function ensureClip(wordObj) {
    if (!wordObj) return null;
    if (wordObj.clip) return wordObj.clip;
    if (clipCache.has(wordObj.id)) {
      wordObj.clip = clipCache.get(wordObj.id);
      return wordObj.clip;
    }
    if (wordObj.file) {
      const res = await fetch(wordObj.file);
      if (res.ok) {
        const clip = await res.json();
        clipCache.set(wordObj.id, clip);
        wordObj.clip = clip;
        wordObj.handStyle = detectHandStyle(clip);
        return clip;
      }
    }
    return null;
  }

  // ============================================================
  //  النطق الصوتي بالنيابة عنك (Web Speech API + مؤشر بصري للموجات الصوتية)
  // ============================================================
  function speakArabicText(text, callbacks) {
    const cb = callbacks || {};
    if (!("speechSynthesis" in window)) {
      if (cb.onEnd) cb.onEnd();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "ar-SA";
      utter.rate = 0.95;
      utter.volume = 1.0;
      if (cb.onStart) utter.onstart = cb.onStart;
      if (cb.onEnd) {
        utter.onend = cb.onEnd;
        utter.onerror = cb.onEnd;
      }
      window.speechSynthesis.speak(utter);
    } catch (e) {
      if (cb.onEnd) cb.onEnd();
    }
  }

  let activeSpeakText = "";
  function openSpeakForMeCard(text) {
    activeSpeakText = text;
    const modal = document.getElementById("speakForMeModal");
    const giant = document.getElementById("speakCardGiantText");
    const wave = document.getElementById("speakWaveIndicator");
    const st = document.getElementById("speakWaveStatus");
    if (!modal) return;

    giant.textContent = text;
    modal.classList.add("open");

    const triggerVoice = () => {
      wave.classList.add("speaking");
      st.textContent = "🔊 الجهاز ينطق الرسالة الآن بالنيابة عنك...";
      speakArabicText(text, {
        onEnd: () => {
          wave.classList.remove("speaking");
          st.textContent = "✅ تم النطق — يمكنك الإعادة أو توجيه الشاشة للقراءة";
        }
      });
    };
    triggerVoice();
  }

  // ============================================================
  //  التبديل بين الشخصيتين 3D (شاب / بنت) في كل التبويبات
  // ============================================================
  function initCharacterPickers() {
    const models = Avatar.getModels();
    const curId = Avatar.getModel();
    const containers = document.querySelectorAll(".js-char-picker");

    const syncButtons = (activeId, busy) => {
      document.querySelectorAll(".avatar-char-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.model === activeId);
        b.disabled = !!busy;
      });
    };

    containers.forEach((wrap) => {
      wrap.innerHTML = "";
      models.forEach((m) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "avatar-char-btn" + (m.id === curId ? " active" : "");
        btn.dataset.model = m.id;
        const icon = m.id === "female" ? "👩" : "🧑";
        btn.textContent = `${icon} ${m.name}`;
        btn.addEventListener("click", async () => {
          if (btn.disabled || isExportingVideo || Avatar.getModel() === m.id) return;
          syncButtons(m.id, true);
          const lbl = document.getElementById("stageModeLabel");
          if (lbl) lbl.textContent = `جاري تحميل ${m.name}...`;
          try {
            await Avatar.setModel(m.id);
            syncButtons(m.id, false);
            if (lbl) lbl.textContent = "أداء ثلاثي الأبعاد 360°";
            if (activeTab === "dictionary" && WORDS_DATA[currentWordIndex]) {
              playDictionarySign(WORDS_DATA[currentWordIndex]);
            } else if (activeTab === "coach" && coachWordId) {
              const cw = WORDS_DATA.find((x) => x.id === coachWordId);
              if (cw) playCoachSign(cw);
            }
          } catch (e) {
            console.error("[Dictionary] فشل تبديل الشخصية:", e);
            syncButtons(Avatar.getModel(), false);
            if (lbl) lbl.textContent = "أداء ثلاثي الأبعاد 360°";
          }
        });
        wrap.appendChild(btn);
      });
    });
  }

  // ============================================================
  //  تشغيل الإشارات على الأفاتار 3D
  // ============================================================
  function stopAllPlayback() {
    playRunId++;
    Avatar.stop();
    Avatar.reset();
    updatePlayBtnUI(false);
  }

  function updatePlayBtnUI(isPlayingNow) {
    const icon = document.getElementById("playSignIcon");
    const label = document.getElementById("playSignLabel");
    if (icon) icon.textContent = isPlayingNow ? "⏹️" : "▶️";
    if (label) label.textContent = isPlayingNow ? "إيقاف" : "تشغيل الإشارة";
  }

  async function playDictionarySign(wordObj) {
    if (!wordObj) return;
    const myRun = ++playRunId;
    Avatar.stop();
    const clip = await ensureClip(wordObj);
    if (myRun !== playRunId || !clip) return;

    const handBadge = document.getElementById("studioHandBadge");
    if (handBadge) handBadge.textContent = `🖐️ ${wordObj.handStyle}`;

    const runOnce = () => {
      if (myRun !== playRunId || activeTab !== "dictionary") return;
      updatePlayBtnUI(true);
      Avatar.play([clip], {
        speed: isSlowMotion ? 0.5 : 1.0,
        onDone: () => {
          if (myRun !== playRunId) return;
          if (isLooping && activeTab === "dictionary") {
            setTimeout(() => {
              if (myRun === playRunId && isLooping && activeTab === "dictionary") runOnce();
            }, 350);
          } else {
            Avatar.reset();
            updatePlayBtnUI(false);
          }
        }
      });
    };
    runOnce();
  }

  async function playCoachSign(wordObj) {
    if (!wordObj) return;
    const myRun = ++playRunId;
    Avatar.stop();
    const clip = await ensureClip(wordObj);
    if (myRun !== playRunId || !clip) return;

    const runLoop = () => {
      if (myRun !== playRunId || activeTab !== "coach") return;
      Avatar.play([clip], {
        speed: 0.75,
        onDone: () => {
          if (myRun !== playRunId || activeTab !== "coach") return;
          Avatar.reset();
          setTimeout(() => {
            if (myRun === playRunId && activeTab === "coach") runLoop();
          }, 900);
        }
      });
    };
    runLoop();
  }

  // ============================================================
  //  التبديل بين التبويبات الأربعة ونقل الأفاتار بسلاسة
  // ============================================================
  function switchAppTab(tabId) {
    if (isExportingVideo) return;
    if (activeTab === "coach" && tabId !== "coach" && coachStream) {
      stopCoachCamera();
    }
    activeTab = tabId;
    stopAllPlayback();

    document.querySelectorAll(".app-tab-view").forEach((sec) => {
      sec.classList.toggle("active-view", sec.id === `view-${tabId}`);
    });
    document.querySelectorAll(".bottom-nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabId);
    });

    if (tabId === "dictionary") {
      Avatar.attach(document.getElementById("avatarStageDict"));
      Avatar.setYaw(avatarAngle);
      if (WORDS_DATA[currentWordIndex]) playDictionarySign(WORDS_DATA[currentWordIndex]);
    } else if (tabId === "sentence") {
      Avatar.attach(document.getElementById("avatarStageSentence"));
      Avatar.setYaw(0);
    } else if (tabId === "coach") {
      Avatar.attach(document.getElementById("avatarStageCoach"));
      Avatar.setYaw(0);
      const cw = WORDS_DATA.find((w) => w.id === coachWordId) || WORDS_DATA[0];
      if (cw) playCoachSign(cw);
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ============================================================
  //  TAB 1: القاموس + تدوير 360° حقيقي
  // ============================================================
  function renderCategories() {
    const slider = document.getElementById("categorySlider");
    const counts = new Map();
    WORDS_DATA.forEach((w) => counts.set(w.category, (counts.get(w.category) || 0) + 1));

    const cats = [{ name: "all", label: "الكل", icon: "🌐", count: WORDS_DATA.length }];
    counts.forEach((count, name) => {
      cats.push({ name, label: name, icon: CATEGORY_ICONS[name] || "🤟", count });
    });

    slider.innerHTML = "";
    cats.forEach((c) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cat-pill-btn" + (selectedCategory === c.name ? " active" : "");
      btn.dataset.category = c.name;
      btn.innerHTML = `<span>${c.icon}</span><span>${c.label}</span><span class="cat-count-badge">${c.count}</span>`;
      btn.addEventListener("click", () => {
        selectedCategory = c.name;
        slider.querySelectorAll(".cat-pill-btn").forEach((b) => b.classList.toggle("active", b === btn));
        applyFilters();
      });
      slider.appendChild(btn);
    });
  }

  function renderWordsGrid(wordsList) {
    const grid = document.getElementById("wordsGridContainer");
    document.getElementById("wordsCounterBadge").textContent = `الإشارات المتاحة (${wordsList.length})`;
    grid.innerHTML = "";

    if (!wordsList.length) {
      grid.innerHTML = `<div class="empty-state-box">لا توجد إشارات مطابقة للبحث الحالي — جرّب مسح الفلاتر</div>`;
      return;
    }

    const currentWord = WORDS_DATA[currentWordIndex];
    wordsList.forEach((w) => {
      const card = document.createElement("div");
      card.className = `word-card ${currentWord && w.id === currentWord.id ? "active" : ""}`;
      card.dataset.id = w.id;
      card.setAttribute("role", "button");
      card.setAttribute("tabindex", "0");
      card.innerHTML = `
        <div class="card-icon-container" style="background:${w.bg};">${w.icon}</div>
        <h3 class="card-word-title">${w.word}</h3>
        <span class="card-word-cat">${w.categoryIcon} ${w.category}</span>
      `;
      card.addEventListener("click", () => selectWordById(w.id, true));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectWordById(w.id, true); }
      });
      grid.appendChild(card);
    });
  }

  function selectWordById(id, openMobileSheet) {
    const idx = WORDS_DATA.findIndex((w) => w.id === id);
    if (idx === -1) return;
    currentWordIndex = idx;
    renderCurrentWord();

    document.querySelectorAll("#wordsGridContainer .word-card").forEach((c) => {
      c.classList.toggle("active", c.dataset.id === id);
    });
    document.getElementById("alphabetSelect").value = id;

    if (openMobileSheet && window.innerWidth <= 960) {
      const studioEl = document.getElementById("studioSection");
      if (studioEl) studioEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    playDictionarySign(WORDS_DATA[currentWordIndex]);
  }

  function renderCurrentWord() {
    const word = WORDS_DATA[currentWordIndex];
    if (!word) return;
    document.getElementById("studioWordTitle").textContent = word.word;
    document.getElementById("studioCatBadge").textContent = `${word.categoryIcon} ${word.category}`;
    document.getElementById("studioHandBadge").textContent = `🖐️ ${word.handStyle}`;
    document.getElementById("studioSignDesc").textContent = word.desc;
  }

  function setAvatarRotation(deg) {
    avatarAngle = Math.max(-180, Math.min(180, Math.round(Number(deg) || 0)));
    Avatar.setYaw(avatarAngle);

    const slider = document.getElementById("avatarAngleSlider");
    const badge = document.getElementById("stageAngleBadge");
    if (slider) slider.value = avatarAngle;

    let dirLabel = "أمام";
    if (Math.abs(avatarAngle) >= 135) dirLabel = "خلف";
    else if (avatarAngle > 20) dirLabel = "جنب يسار";
    else if (avatarAngle < -20) dirLabel = "جنب يمين";
    if (badge) badge.textContent = `زاوية: ${avatarAngle}° (${dirLabel})`;

    document.querySelectorAll(".angle-preset-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.angle) === avatarAngle);
    });
  }

  function initTurntableDrag() {
    const stage = document.getElementById("avatarStageDict");
    let dragging = false, startX = 0, startAngle = 0;

    const onDown = (clientX) => { dragging = true; startX = clientX; startAngle = avatarAngle; };
    const onMove = (clientX) => {
      if (!dragging) return;
      const delta = (clientX - startX) * 0.6;
      let next = Math.round(startAngle + delta);
      if (next > 180) next -= 360;
      if (next < -180) next += 360;
      setAvatarRotation(next);
    };
    const onUp = () => { dragging = false; };

    stage.addEventListener("mousedown", (e) => onDown(e.clientX));
    window.addEventListener("mousemove", (e) => onMove(e.clientX));
    window.addEventListener("mouseup", onUp);

    stage.addEventListener("touchstart", (e) => { if (e.touches[0]) onDown(e.touches[0].clientX); }, { passive: true });
    stage.addEventListener("touchmove", (e) => { if (e.touches[0]) onMove(e.touches[0].clientX); }, { passive: true });
    stage.addEventListener("touchend", onUp);
  }

  // ============================================================
  //  TAB 2: كوّن جملة + تشغيل متصل + تنزيل فيديو للجملة (MP4 / WebM)
  // ============================================================
  function buildNaturalSentence(words) {
    if (!words.length) return "اضغط على الكروت لتكوين جملة متصلة...";
    const names = words.map((w) => w.word);
    const joined = names.join("، ");

    const has = (k) => words.some((w) => normalizeArabic(w.word) === normalizeArabic(k));
    if (has("صباح الخير") && has("عامل إية")) return "« صباح الخير! عامل إيه النهاردة؟ »";
    if (has("مرحبا") && has("عامل إية")) return "« مرحباً! عامل إيه؟ »";
    if (has("اهلا وسهلا") && has("عامل إية")) return "« أهلاً وسهلاً بك، عامل إيه؟ »";
    if (has("الحمد لله") && has("10على10")) return "« الحمد لله، كله تمام 10 على 10! »";
    if (has("نعم") && has("الحمد لله")) return "« نعم، الحمد لله بخير »";
    return `« ${joined} »`;
  }

  function renderSentenceTranslator() {
    const strip = document.getElementById("sentenceStripBox");
    const naturalOut = document.getElementById("sentenceNaturalOutput");
    const words = sentenceIds.map((id) => WORDS_DATA.find((w) => w.id === id)).filter(Boolean);

    strip.innerHTML = "";
    if (!words.length) {
      strip.innerHTML = `<span style="color:var(--text-subtle); font-weight:700;">لم تختر كلمات بعد — اضغط على الكروت بجانبك لإضافتها</span>`;
    } else {
      words.forEach((w, idx) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "cat-pill-btn active";
        chip.dataset.seqIndex = idx;
        chip.innerHTML = `<span>${w.icon} ${w.word}</span> <span style="opacity:0.85;">✕</span>`;
        chip.addEventListener("click", () => {
          if (isExportingVideo) return;
          sentenceIds.splice(idx, 1);
          renderSentenceTranslator();
        });
        strip.appendChild(chip);
      });
    }

    naturalOut.textContent = buildNaturalSentence(words);
  }

  function initSentencePickerGrid() {
    const grid = document.getElementById("sentencePickerGrid");
    grid.innerHTML = "";
    WORDS_DATA.forEach((w) => {
      const card = document.createElement("div");
      card.className = "word-card";
      card.innerHTML = `
        <div class="card-icon-container" style="background:${w.bg};">${w.icon}</div>
        <h3 class="card-word-title">${w.word}</h3>
        <span class="card-word-cat">${w.categoryIcon} ${w.category}</span>
      `;
      card.addEventListener("click", () => {
        if (isExportingVideo) return;
        if (sentenceIds.length < 6) {
          sentenceIds.push(w.id);
          renderSentenceTranslator();
        }
      });
      grid.appendChild(card);
    });
  }

  async function playConnectedAvatarSentence() {
    if (isExportingVideo) return;
    const words = sentenceIds.map((id) => WORDS_DATA.find((w) => w.id === id)).filter(Boolean);
    if (!words.length) return;

    const myRun = ++playRunId;
    Avatar.stop();

    const caption = document.getElementById("sentenceLiveCaption");
    const status = document.getElementById("sentenceStepIndicator");
    status.textContent = "جاري تجهيز الإشارات...";

    const clips = [];
    for (const w of words) {
      const c = await ensureClip(w);
      if (c) clips.push({ word: w, clip: c });
    }
    if (myRun !== playRunId || !clips.length) return;

    const chips = document.querySelectorAll("#sentenceStripBox .cat-pill-btn");
    Avatar.play(
      clips.map((x) => x.clip),
      {
        speed: isSlowMotion ? 0.6 : 1.0,
        onWord: (i) => {
          if (myRun !== playRunId) return;
          const w = clips[i].word;
          status.textContent = `جاري الأداء (${i + 1}/${clips.length})`;
          caption.textContent = `✋ يؤدي الآن: «${w.word}»`;
          chips.forEach((ch, idx) => ch.classList.toggle("sentence-chip-playing", idx === i));
        },
        onDone: () => {
          if (myRun !== playRunId) return;
          Avatar.reset();
          chips.forEach((ch) => ch.classList.remove("sentence-chip-playing"));
          status.textContent = "✅ اكتمل عرض الجملة";
          caption.textContent = buildNaturalSentence(words);
        }
      }
    );
  }

  // اختيار أفضل صيغة فيديو يدعمها المتصفح (MP4 أولاً إن وُجد، وإلا WebM عالي الجودة)
  function pickVideoMime() {
    const candidates = [
      { mime: "video/mp4;codecs=avc1.42E01E", ext: "mp4" },
      { mime: "video/mp4", ext: "mp4" },
      { mime: "video/webm;codecs=vp9", ext: "webm" },
      { mime: "video/webm;codecs=vp8", ext: "webm" },
      { mime: "video/webm", ext: "webm" }
    ];
    for (const c of candidates) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(c.mime)) {
        return c;
      }
    }
    return { mime: "", ext: "webm" };
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // تسجيل وتنزيل الجملة كفيديو جاهز للمشاركة مع ترجمة الكلمة والجملة داخل الفيديو
  async function downloadSentenceVideo() {
    if (isExportingVideo) return;
    const words = sentenceIds.map((id) => WORDS_DATA.find((w) => w.id === id)).filter(Boolean);
    const caption = document.getElementById("sentenceLiveCaption");
    const status = document.getElementById("sentenceStepIndicator");
    const dlBtn = document.getElementById("downloadSentenceVideoBtn");

    if (!words.length) {
      caption.textContent = "⚠️ اختر كلمة واحدة على الأقل لتنزيل الفيديو";
      return;
    }
    if (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream) {
      caption.textContent = "⚠️ المتصفح الحالي لا يدعم تسجيل الفيديو مباشرة — جرّب Chrome أو Edge";
      return;
    }

    const srcCanvas = Avatar.getCanvas && Avatar.getCanvas();
    if (!srcCanvas || srcCanvas.width < 2) {
      caption.textContent = "⏳ انتظر ثانية حتى يكتمل تحميل الأفاتار 3D";
      return;
    }

    isExportingVideo = true;
    const myRun = ++playRunId;
    Avatar.stop();
    Avatar.reset();

    dlBtn.disabled = true;
    dlBtn.classList.add("recording");
    dlBtn.innerHTML = "<span>🔴</span><span>جاري تجهيز الفيديو...</span>";
    status.textContent = "🔴 جاري تسجيل الفيديو...";

    const clips = [];
    for (const w of words) {
      const c = await ensureClip(w);
      if (c) clips.push({ word: w, clip: c });
    }
    if (!clips.length) {
      isExportingVideo = false;
      dlBtn.disabled = false;
      dlBtn.classList.remove("recording");
      dlBtn.innerHTML = "<span>⬇️</span><span>تنزيل فيديو للجملة</span>";
      return;
    }

    const W = 720, H = 720;
    const recCanvas = document.createElement("canvas");
    recCanvas.width = W;
    recCanvas.height = H;
    const ctx = recCanvas.getContext("2d");

    const naturalSentence = buildNaturalSentence(words).replace(/[«»]/g, "").trim();
    let curLabel = clips[0].word.word;
    let curStepText = `1 / ${clips.length}`;
    let rafId = 0;

    const drawFrame = () => {
      // 1) خلفية الاستوديو
      if (videoBgImg) {
        const iw = videoBgImg.naturalWidth || W, ih = videoBgImg.naturalHeight || H;
        const sc = Math.max(W / iw, H / ih);
        const dw = iw * sc, dh = ih * sc;
        ctx.drawImage(videoBgImg, 0, (H - dh) / 2, dw, dh);
      } else {
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, "#e6f4fe");
        grad.addColorStop(1, "#bae6fd");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
      }

      // 2) رسم الأفاتار ثلاثي الأبعاد بحجمه النسبي الصحيح
      const avCanvas = Avatar.getCanvas();
      if (avCanvas && avCanvas.width > 1 && avCanvas.height > 1) {
        const sc = Math.min(W / avCanvas.width, (H - 95) / avCanvas.height);
        const dw = avCanvas.width * sc, dh = avCanvas.height * sc;
        ctx.drawImage(avCanvas, (W - dw) / 2, (H - 80 - dh) / 2 + 12, dw, dh);
      }

      // 3) شريط العلامة التجارية والعداد في الأعلى
      ctx.save();
      ctx.direction = "rtl";
      roundRectPath(ctx, W - 260, 18, 242, 42, 21);
      ctx.fillStyle = "rgba(11, 25, 44, 0.80)";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "800 18px Tajawal, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("جسر التواصل • لغة الإشارة 3D", W - 139, 40);

      roundRectPath(ctx, 18, 18, 92, 42, 21);
      ctx.fillStyle = "rgba(0, 188, 212, 0.92)";
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "900 18px Tajawal, sans-serif";
      ctx.fillText(curStepText, 64, 40);

      // 4) شريط الترجمة العربي السفلي (الكلمة الحالية + الجملة الكاملة)
      roundRectPath(ctx, 20, H - 118, W - 40, 100, 20);
      ctx.fillStyle = "rgba(11, 25, 44, 0.86)";
      ctx.fill();
      ctx.strokeStyle = "rgba(0, 188, 212, 0.65)";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = "#38bdf8";
      ctx.font = "900 28px Tajawal, sans-serif";
      ctx.fillText(`✋ ${curLabel}`, W / 2, H - 84);

      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 20px Tajawal, sans-serif";
      ctx.fillText(naturalSentence, W / 2, H - 42, W - 80);
      ctx.restore();

      rafId = requestAnimationFrame(drawFrame);
    };

    const { mime, ext } = pickVideoMime();
    const stream = recCanvas.captureStream(30);
    const chunks = [];
    let recorder;
    try {
      recorder = mime
        ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 3200000 })
        : new MediaRecorder(stream);
    } catch (e) {
      recorder = new MediaRecorder(stream);
    }

    recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };

    const recordingDone = new Promise((resolve) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || "video/webm" }));
    });

    drawFrame();
    recorder.start(100);

    // مهلة قصيرة جداً لإطار البداية قبل أول إشارة
    await new Promise((r) => setTimeout(r, 250));

    const chips = document.querySelectorAll("#sentenceStripBox .cat-pill-btn");
    await new Promise((resolve) => {
      Avatar.play(
        clips.map((x) => x.clip),
        {
          speed: 0.9,
          onWord: (i) => {
            if (myRun !== playRunId) return;
            const w = clips[i].word;
            curLabel = w.word;
            curStepText = `${i + 1} / ${clips.length}`;
            status.textContent = `🔴 تسجيل (${i + 1}/${clips.length})`;
            caption.textContent = `🔴 جاري تسجيل إشارة: «${w.word}»`;
            chips.forEach((ch, idx) => ch.classList.toggle("sentence-chip-playing", idx === i));
          },
          onDone: () => resolve()
        }
      );
    });

    Avatar.reset();
    curLabel = "✅ اكتملت الجملة";
    await new Promise((r) => setTimeout(r, 550));

    cancelAnimationFrame(rafId);
    if (recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((t) => t.stop());

    const blob = await recordingDone;
    const url = URL.createObjectURL(blob);
    const safeName = words.map((w) => w.word).join("-").replace(/[^\u0600-\u06FFa-zA-Z0-9_-]+/g, "_").slice(0, 48);
    const a = document.createElement("a");
    a.href = url;
    a.download = `جسر-التواصل-${safeName || "جملة"}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);

    chips.forEach((ch) => ch.classList.remove("sentence-chip-playing"));
    status.textContent = "✅ تم تنزيل الفيديو!";
    caption.textContent = `✅ تم حفظ فيديو الجملة بنجاح (.${ext})`;
    dlBtn.disabled = false;
    dlBtn.classList.remove("recording");
    dlBtn.innerHTML = "<span>⬇️</span><span>تنزيل فيديو للجملة</span>";
    isExportingVideo = false;
  }

  // ============================================================
  //  TAB 3: التدريب بالكاميرا (الأفاتار 3D + الكاميرا الحية للتقليد)
  // ============================================================
  function stopCoachCamera() {
    if (coachStream) {
      coachStream.getTracks().forEach((t) => t.stop());
      coachStream = null;
    }
    const video = document.getElementById("coachWebcamVideo");
    const ph = document.getElementById("coachCamPlaceholder");
    const btn = document.getElementById("startCoachCamBtn");
    if (video) video.srcObject = null;
    if (ph) ph.style.display = "flex";
    if (btn) btn.textContent = "📷 تشغيل الكاميرا";
  }

  function selectCoachWord(wordId) {
    const w = WORDS_DATA.find((item) => item.id === wordId) || WORDS_DATA[0];
    if (!w) return;
    coachWordId = w.id;
    document.getElementById("coachWordSelect").value = w.id;
    document.getElementById("coachSignStepDesc").textContent = w.desc;
    document.getElementById("aiCoachFeedbackText").textContent = `شاهد إشارة «${w.word}» وقلّد حركة الأفاتار أمام الكاميرا`;
    document.querySelectorAll("#coachWordsPickerGrid .word-card").forEach((c) => {
      c.classList.toggle("active", c.dataset.id === w.id);
    });
    if (activeTab === "coach") playCoachSign(w);
  }

  function initCoachSection() {
    const select = document.getElementById("coachWordSelect");
    const pickerGrid = document.getElementById("coachWordsPickerGrid");
    select.innerHTML = "";
    pickerGrid.innerHTML = "";

    WORDS_DATA.forEach((w, idx) => {
      const opt = document.createElement("option");
      opt.value = w.id;
      opt.textContent = `${w.icon} ${w.word}`;
      select.appendChild(opt);

      const card = document.createElement("div");
      card.className = `word-card ${idx === 0 ? "active" : ""}`;
      card.dataset.id = w.id;
      card.innerHTML = `
        <div class="card-icon-container" style="background:${w.bg};">${w.icon}</div>
        <h3 class="card-word-title">${w.word}</h3>
        <span class="card-word-cat">${w.categoryIcon} ${w.category}</span>
      `;
      card.addEventListener("click", () => selectCoachWord(w.id));
      pickerGrid.appendChild(card);
    });

    if (WORDS_DATA[0]) selectCoachWord(WORDS_DATA[0].id);

    select.addEventListener("change", () => selectCoachWord(select.value));

    document.getElementById("replayCoachSignBtn").addEventListener("click", () => {
      const w = WORDS_DATA.find((item) => item.id === coachWordId) || WORDS_DATA[0];
      if (w) playCoachSign(w);
    });

    document.getElementById("startCoachCamBtn").addEventListener("click", async () => {
      const video = document.getElementById("coachWebcamVideo");
      const ph = document.getElementById("coachCamPlaceholder");
      const btn = document.getElementById("startCoachCamBtn");
      if (coachStream) {
        stopCoachCamera();
        return;
      }
      try {
        coachStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
        video.srcObject = coachStream;
        ph.style.display = "none";
        btn.textContent = "⏹️ إيقاف الكاميرا";
        document.getElementById("aiCoachFeedbackText").textContent = "🤳 الكاميرا شغالة — قلّد حركة الأفاتار أمامك!";
      } catch (e) {
        document.getElementById("aiCoachFeedbackText").textContent = "⚠️ تعذّر فتح الكاميرا (تأكد من إذن الكاميرا في المتصفح)";
      }
    });
  }

  // ============================================================
  //  TAB 4: وضع الطوارئ السريع (SOS)
  // ============================================================
  function initSosSection() {
    const grid = document.getElementById("sosCardsGrid");
    grid.innerHTML = "";
    SOS_CARDS.forEach((c) => {
      const card = document.createElement("div");
      card.className = "sos-big-card";
      card.dataset.id = c.id;
      card.innerHTML = `
        <div class="sos-big-icon" style="background:${c.bg};">${c.icon}</div>
        <h3 class="sos-big-title">${c.title}</h3>
        <p class="sos-big-sub">${c.sub}</p>
        <span class="sos-speak-tag">🔊 اضغط للتكبير والنطق الفوري</span>
      `;
      card.addEventListener("click", () => triggerSosAlert(c));
      grid.appendChild(card);
    });
  }

  function triggerSosAlert(cardData) {
    activeSosCard = cardData;
    document.getElementById("sosAlertIcon").textContent = cardData.icon;
    document.getElementById("sosAlertTitle").textContent = cardData.title;
    document.getElementById("sosAlertSpeech").textContent = cardData.speech;
    document.getElementById("sosAlertModal").classList.add("open");
    speakArabicText(cardData.speech);
  }

  // ============================================================
  //  البحث والفلاتر
  // ============================================================
  function getFilteredWords() {
    const q = normalizeArabic(document.getElementById("searchInput").value);
    return WORDS_DATA.filter((w) => {
      if (selectedCategory !== "all" && w.category !== selectedCategory) return false;
      if (selectedHandshape !== "all" && w.handshape !== selectedHandshape) return false;
      if (selectedLocation !== "all" && w.location !== selectedLocation) return false;
      if (!q) return true;
      return normalizeArabic(w.word).includes(q)
        || normalizeArabic(w.category).includes(q)
        || normalizeArabic(w.desc).includes(q)
        || w.aliases.some((a) => normalizeArabic(a).includes(q));
    });
  }

  function applyFilters() {
    renderWordsGrid(getFilteredWords());
  }

  function populateAlphabetSelect() {
    const alphaSelect = document.getElementById("alphabetSelect");
    alphaSelect.innerHTML = `<option value="">ترتيب أبجدي...</option>`;
    [...WORDS_DATA]
      .sort((a, b) => a.word.localeCompare(b.word, "ar"))
      .forEach((w) => {
        const opt = document.createElement("option");
        opt.value = w.id;
        opt.textContent = `${w.icon} ${w.word} (${w.category})`;
        alphaSelect.appendChild(opt);
      });
  }

  // ============================================================
  //  التهيئة الرئيسية
  // ============================================================
  document.addEventListener("DOMContentLoaded", async () => {
    const themeBtn = document.getElementById("themeToggleBtn");
    const syncThemeIcon = () => {
      const dark = document.documentElement.getAttribute("data-theme") === "dark";
      themeBtn.textContent = dark ? "☀️" : "🌙";
    };
    syncThemeIcon();
    themeBtn.addEventListener("click", () => {
      if (window.JisrTheme) window.JisrTheme.toggle();
      else {
        const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        try { localStorage.setItem("jisr_theme", next); } catch (e) {}
      }
      syncThemeIcon();
    });

    Avatar.mount(document.getElementById("avatarStageDict"));
    Avatar.setZoom(0.65);
    initCharacterPickers();

    document.querySelectorAll(".bottom-nav-item").forEach((btn) => {
      btn.addEventListener("click", () => switchAppTab(btn.dataset.tab));
    });
    document.getElementById("topSosBtn").addEventListener("click", () => switchAppTab("sos"));

    document.getElementById("avatarAngleSlider").addEventListener("input", (e) => setAvatarRotation(e.target.value));
    document.querySelectorAll(".angle-preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => setAvatarRotation(btn.dataset.angle));
    });
    initTurntableDrag();

    document.getElementById("zoomInBtn").addEventListener("click", () => {
      Avatar.setZoom(Math.min(1, Avatar.getZoom() + 0.15));
    });
    document.getElementById("zoomOutBtn").addEventListener("click", () => {
      Avatar.setZoom(Math.max(0, Avatar.getZoom() - 0.15));
    });

    const searchInput = document.getElementById("searchInput");
    const clearBtn = document.getElementById("clearSearchBtn");
    searchInput.addEventListener("input", () => {
      clearBtn.style.display = searchInput.value.trim() ? "block" : "none";
      applyFilters();
    });
    clearBtn.addEventListener("click", () => {
      searchInput.value = "";
      clearBtn.style.display = "none";
      applyFilters();
    });

    document.getElementById("alphabetSelect").addEventListener("change", (e) => {
      if (e.target.value) selectWordById(e.target.value, true);
    });

    const hfBtn = document.getElementById("handFilterToggleBtn");
    const hfDrawer = document.getElementById("visualFilterDrawer");
    hfBtn.addEventListener("click", () => {
      const open = hfDrawer.classList.toggle("open");
      hfBtn.classList.toggle("active", open);
    });
    document.querySelectorAll(".vfilter-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const type = chip.dataset.filterType;
        document.querySelectorAll(`.vfilter-chip[data-filter-type="${type}"]`).forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        if (type === "handshape") selectedHandshape = chip.dataset.value;
        if (type === "location") selectedLocation = chip.dataset.value;
        applyFilters();
      });
    });

    document.getElementById("playSignBtn").addEventListener("click", () => {
      if (Avatar.isPlaying()) {
        stopAllPlayback();
      } else if (WORDS_DATA[currentWordIndex]) {
        playDictionarySign(WORDS_DATA[currentWordIndex]);
      }
    });

    document.getElementById("speedToggleBtn").addEventListener("click", () => {
      isSlowMotion = !isSlowMotion;
      document.getElementById("speedToggleBtn").classList.toggle("active", isSlowMotion);
      document.getElementById("speedLabel").textContent = isSlowMotion ? "عادي 1.0x" : "بطيء 0.5x";
      if (WORDS_DATA[currentWordIndex] && activeTab === "dictionary") {
        playDictionarySign(WORDS_DATA[currentWordIndex]);
      }
    });

    document.getElementById("loopToggleBtn").addEventListener("click", () => {
      isLooping = !isLooping;
      document.getElementById("loopToggleBtn").classList.toggle("active", isLooping);
      if (isLooping && WORDS_DATA[currentWordIndex] && !Avatar.isPlaying()) {
        playDictionarySign(WORDS_DATA[currentWordIndex]);
      }
    });

    document.getElementById("addCurrentToSentenceBtn").addEventListener("click", () => {
      const cur = WORDS_DATA[currentWordIndex];
      if (cur && sentenceIds.length < 6) sentenceIds.push(cur.id);
      renderSentenceTranslator();
      switchAppTab("sentence");
    });

    document.getElementById("nextWordBtn").addEventListener("click", () => {
      if (!WORDS_DATA.length) return;
      currentWordIndex = (currentWordIndex + 1) % WORDS_DATA.length;
      selectWordById(WORDS_DATA[currentWordIndex].id, false);
    });
    document.getElementById("prevWordBtn").addEventListener("click", () => {
      if (!WORDS_DATA.length) return;
      currentWordIndex = (currentWordIndex - 1 + WORDS_DATA.length) % WORDS_DATA.length;
      selectWordById(WORDS_DATA[currentWordIndex].id, false);
    });
    document.getElementById("mobileCloseStudioBtn").addEventListener("click", () => {
      document.getElementById("studioSection").classList.remove("mobile-fullscreen-sheet");
    });

    // أزرار الجملة المتصلة + تنزيل الفيديو + النطق الصوتي
    document.getElementById("playConnectedSentenceBtn").addEventListener("click", playConnectedAvatarSentence);
    document.getElementById("downloadSentenceVideoBtn").addEventListener("click", downloadSentenceVideo);
    document.getElementById("clearSentenceBuilderBtn").addEventListener("click", () => {
      if (isExportingVideo) return;
      stopAllPlayback();
      sentenceIds = [];
      renderSentenceTranslator();
    });
    document.getElementById("speakSentenceVoiceBtn").addEventListener("click", () => {
      const words = sentenceIds.map((id) => WORDS_DATA.find((w) => w.id === id)).filter(Boolean);
      if (!words.length) {
        const caption = document.getElementById("sentenceLiveCaption");
        if (caption) caption.textContent = "⚠️ اختر كلمة واحدة على الأقل عشان الجهاز يتكلم بالنيابة عنك";
        return;
      }
      const text = buildNaturalSentence(words).replace(/[«»]/g, "").trim();
      openSpeakForMeCard(text);
    });

    document.getElementById("repeatSpeakForMeBtn").addEventListener("click", () => {
      if (activeSpeakText) openSpeakForMeCard(activeSpeakText);
    });
    document.getElementById("copySpeakForMeBtn").addEventListener("click", async () => {
      if (!activeSpeakText) return;
      const btn = document.getElementById("copySpeakForMeBtn");
      try {
        await navigator.clipboard.writeText(activeSpeakText);
        btn.innerHTML = "<span>✅</span><span>تم النسخ</span>";
        setTimeout(() => { btn.innerHTML = "<span>📋</span><span>نسخ النص</span>"; }, 1800);
      } catch (e) {}
    });
    const closeSpeakModal = () => {
      document.getElementById("speakForMeModal").classList.remove("open");
      try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
    };
    document.getElementById("closeSpeakForMeBtn").addEventListener("click", closeSpeakModal);
    document.getElementById("speakForMeModal").addEventListener("click", (e) => {
      if (e.target.id === "speakForMeModal") closeSpeakModal();
    });

    initSosSection();
    document.getElementById("repeatSosVoiceBtn").addEventListener("click", () => {
      if (activeSosCard) speakArabicText(activeSosCard.speech);
    });
    document.getElementById("closeSosModalBtn").addEventListener("click", () => {
      document.getElementById("sosAlertModal").classList.remove("open");
    });
    document.getElementById("sosAlertModal").addEventListener("click", (e) => {
      if (e.target.id === "sosAlertModal") e.target.classList.remove("open");
    });

    try {
      WORDS_DATA = await loadAllSigns();
      if (!WORDS_DATA.length) {
        document.getElementById("studioWordTitle").textContent = "لا توجد إشارات مسجلة";
        return;
      }

      const srcBadge = document.getElementById("signsSourceBadge");
      if (srcBadge) {
        srcBadge.textContent = dataSource === "api"
          ? `متصل بقاعدة البيانات (${WORDS_DATA.length} إشارات)`
          : `إشارات المشروع الحقيقية (${WORDS_DATA.length} إشارات)`;
      }

      const findByWord = (w) => WORDS_DATA.find((x) => normalizeArabic(x.word) === normalizeArabic(w));
      const starter = [findByWord("صباح الخير"), findByWord("عامل إية")].filter(Boolean);
      sentenceIds = starter.length ? starter.map((x) => x.id) : WORDS_DATA.slice(0, 2).map((x) => x.id);

      renderCategories();
      populateAlphabetSelect();
      initSentencePickerGrid();
      renderSentenceTranslator();
      initCoachSection();

      currentWordIndex = 0;
      renderCurrentWord();
      applyFilters();
      document.getElementById("alphabetSelect").value = WORDS_DATA[0].id;

      setTimeout(() => {
        if (activeTab === "dictionary" && WORDS_DATA[currentWordIndex]) {
          playDictionarySign(WORDS_DATA[currentWordIndex]);
        }
      }, 900);
    } catch (err) {
      console.error("[Dictionary] خطأ في تحميل الإشارات:", err);
      document.getElementById("studioWordTitle").textContent = "تعذّر تحميل الإشارات";
      document.getElementById("studioSignDesc").textContent = String((err && err.message) || err);
    }
  });
})();
