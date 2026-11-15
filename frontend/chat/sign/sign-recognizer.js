// ============================================================
//  SignRecognizer: الكاميرا + ميديا بايب + تقسيم الإشارات لكلمات
//  بيستخدم SignDB.match عشان يحوّل الإحداثيات لمعنى.
// ============================================================
const SignRecognizer = (() => {
  const C = SIGN_CONFIG;
  let landmarker = null, loading = null, stream = null;
  let finishFn = null, cancelled = false;

  // تحميل ميديا بايب (مرة واحدة): الإيدين + الجسم (الكتفين والدراعين والمناخير)
  function init() {
    if (landmarker) return Promise.resolve(landmarker);
    if (loading) return loading;
    loading = (async () => {
      const { FilesetResolver, HandLandmarker, PoseLandmarker } = await import(C.MEDIAPIPE.BUNDLE);
      const fileset = await FilesetResolver.forVisionTasks(C.MEDIAPIPE.WASM);
      const make = (Cls, model, delegate, extra) =>
        Cls.createFromOptions(fileset, { baseOptions: { modelAssetPath: model, delegate }, runningMode: "VIDEO", ...extra });
      const build = async (Cls, model, extra) => {
        try { return await make(Cls, model, "GPU", extra); } catch (e) { return await make(Cls, model, "CPU", extra); }
      };
      const hand = await build(HandLandmarker, C.MEDIAPIPE.MODEL, { numHands: 2 });
      let pose = null;
      try { pose = await build(PoseLandmarker, C.MEDIAPIPE.POSE_MODEL, { numPoses: 1 }); } catch (e) { pose = null; }
      landmarker = { hand, pose };
      return landmarker;
    })().catch((e) => { loading = null; throw e; });
    return loading;
  }

  // ---------- الجسم: الكتفين + الرسغين (بالبكسل) ----------
  const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };

  function bodyFromPose(res, W, H) {
    const lm = res && res.landmarks && res.landmarks[0];
    if (!lm || !lm[11] || !lm[12]) return null;
    if ((lm[11].visibility || 0) < 0.5 || (lm[12].visibility || 0) < 0.5) return null;
    const l = [lm[11].x * W, lm[11].y * H], r = [lm[12].x * W, lm[12].y * H];
    const sw = Math.hypot(l[0] - r[0], l[1] - r[1]);
    if (sw < 20) return null;
    const wr = (i) => (lm[i] && (lm[i].visibility || 0) >= 0.3 ? [lm[i].x * W, lm[i].y * H] : null);
    return { cx: (l[0] + r[0]) / 2, cy: (l[1] + r[1]) / 2, sw, wl: wr(15), wr: wr(16) };
  }

  // نتيجة ميديا بايب -> { l, r } بالبكسل. الإيد بتتحدد شمال/يمين من مكانها على الجسم (مش من تسمية ميديا بايب)
  function slotsFromResult(res, W, H, body) {
    const out = { l: null, r: null };
    const hands = (res.landmarks || []).map((lm) => ({ pts: lm.map((p) => [p.x * W, p.y * H, p.z * W]) }));
    const cx = body ? body.cx : W / 2;
    hands.forEach((h) => {
      const w = h.pts[0];
      let side;
      if (body && (body.wl || body.wr)) {
        const dl = body.wl ? Math.hypot(w[0] - body.wl[0], w[1] - body.wl[1]) : Infinity;
        const dr = body.wr ? Math.hypot(w[0] - body.wr[0], w[1] - body.wr[1]) : Infinity;
        side = dl < dr ? "l" : "r";
      } else side = w[0] > cx ? "l" : "r";
      h.side = side;
    });
    if (hands.length === 2 && hands[0].side === hands[1].side) {
      const [a, b] = hands[0].pts[0][0] > hands[1].pts[0][0] ? [hands[0], hands[1]] : [hands[1], hands[0]];
      a.side = "l"; b.side = "r";
    }
    hands.forEach((h) => { out[h.side] = h.pts; });
    return out;
  }

  // بكسل -> وحدات الكتفين (الكتفين على بُعد 1، المحور y لتحت) — نفس وحدات الملف
  function toBodySpace(seg, sh) {
    const f = (p) => [(p[0] - sh.cx) / sh.sw, (p[1] - sh.cy) / sh.sw, p[2] / sh.sw];
    return seg.map((fr) => ({ l: fr.l ? fr.l.map(f) : null, r: fr.r ? fr.r.map(f) : null }));
  }

  function wristMotion(a, b) {
    let m = 0;
    ["l", "r"].forEach((k) => { if (a[k] && b[k]) m += Math.hypot(a[k][0][0] - b[k][0][0], a[k][0][1] - b[k][0][1]); });
    return m;
  }

  // لو الإشارة طويلة قوي نقسمها عند أبطأ نقطة في النص
  function splitLong(seg) {
    if (seg.length <= C.MAX_SEG_FRAMES) return [seg];
    const lo = Math.floor(seg.length * 0.3), hi = Math.floor(seg.length * 0.7);
    let best = lo, bestM = Infinity;
    for (let i = lo; i < hi; i++) {
      const m = wristMotion(seg[i], seg[i - 1]);
      if (m < bestM) { bestM = m; best = i; }
    }
    return [...splitLong(seg.slice(0, best)), ...splitLong(seg.slice(best))];
  }

  // opts: { video, overlay, onStatus({state, idleLeft}), onWords(words) }
  // بترجّع Promise بـ { words, cancelled } لما التسجيل يخلص
  async function start(o) {
    // 1) نفتح الكاميرا الأول (عشان إذن الكاميرا يظهر فورًا ومتتعلّقش على تحميل ميديا بايب)
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const err = new Error("insecure context");
      err.name = "InsecureContext";
      throw err;
    }
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    o.video.srcObject = stream;
    o.video.muted = true;
    o.video.setAttribute("playsinline", "");
    try { await o.video.play(); } catch (e) { /* بيشتغل لما أول فريم يوصل */ }

    // 2) بعدين نجهّز ميديا بايب (بيتحمّل من النت أول مرة)
    let lm;
    try { lm = await init(); }
    catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null; o.video.srcObject = null;
      const err = new Error("mediapipe failed");
      err.name = "MediapipeError";
      throw err;
    }

    return new Promise((resolve) => {
      const bodies = [];
      let poseTick = 0, curBody = null;
      const words = [];
      let seg = [], lastHand = 0, signed = false, running = true, lastVT = -1;
      const startedAt = performance.now();
      cancelled = false;

      // بنحفظ الإشارات الخام الأول، والمطابقة (إحداثيات -> معنى) بتتم لما التسجيل يخلص
      const rawParts = [];
      const closeSeg = () => {
        if (seg.length >= C.MIN_FRAMES) {
          splitLong(seg).forEach((part) => rawParts.push(part));
          if (o.onWords) o.onWords(rawParts);
        }
        seg = [];
      };

      const finish = () => {
        if (!running) return;
        running = false;
        if (!cancelled) closeSeg();
        if (stream) stream.getTracks().forEach((t) => t.stop());
        stream = null;
        o.video.srcObject = null;
        finishFn = null;
        if (cancelled) return resolve({ words: [], cancelled: true });
        Promise.resolve(o.beforeMatch ? o.beforeMatch() : null)
          .catch(() => {})
          .then(() => {
            // ★ سطر الربط: إحداثيات الكاميرا -> المعنى من فولدر json
            const W = o.video.videoWidth || 640, H = o.video.videoHeight || 480;
            const sh = bodies.length
              ? { cx: med(bodies.map((b) => b.cx)), cy: med(bodies.map((b) => b.cy)), sw: med(bodies.map((b) => b.sw)) }
              : { cx: W / 2, cy: H * 0.62, sw: W * 0.42 };
            rawParts.forEach((part) => words.push({ ranked: SignDB.match(toBodySpace(part, sh)), frames: part.length }));
            resolve({ words, cancelled: false });
          });
      };
      finishFn = finish;

      const schedule = () => {
        if (!running) return;
        if (o.video.requestVideoFrameCallback) o.video.requestVideoFrameCallback(tick);
        else requestAnimationFrame(tick);
      };

      function tick() {
        if (!running) return;
        const now = performance.now();
        if (o.video.readyState >= 2 && o.video.currentTime !== lastVT) {
          lastVT = o.video.currentTime;
          const W = o.video.videoWidth || 640, H = o.video.videoHeight || 480;
          if (lm.pose && poseTick++ % 3 === 0) {
            try {
              const b = bodyFromPose(lm.pose.detectForVideo(o.video, now), W, H);
              if (b) { curBody = b; bodies.push(b); }
            } catch (e) { /* الجسم اختياري */ }
          }
          const slots = slotsFromResult(lm.hand.detectForVideo(o.video, now), W, H, curBody);
          if (slots.l || slots.r) {
            seg.push(slots);
            lastHand = now;
            if (seg.length >= C.MIN_FRAMES) signed = true;
            if (o.onStatus) o.onStatus({ state: "signing" });
          } else {
            if (seg.length && now - lastHand > C.WORD_GAP_MS) closeSeg();
            if (o.onStatus) {
              o.onStatus(signed
                ? { state: "paused", idleLeft: Math.max(0, C.AUTO_STOP_MS - (now - lastHand)) }
                : { state: "waiting" });
            }
          }
        }
        if (signed && lastHand && now - lastHand > C.AUTO_STOP_MS) return finish();
        if (!signed && now - startedAt > C.MAX_IDLE_MS) return finish();
        schedule();
      }
      schedule();
    });
  }

  return {
    start,
    stop: () => { if (finishFn) finishFn(); },
    cancel: () => { cancelled = true; if (finishFn) finishFn(); },
    preload: () => init().catch(() => {}),
  };
})();
