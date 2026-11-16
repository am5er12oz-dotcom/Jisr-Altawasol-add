// الكاميرا + ميديا بايب (إيدين + جسم + وجه) + تقسيم الإشارات لكلمات.
// الإحداثيات بتتاخد بنفس طريقة تسجيل الإشارات، والمقارنة بتتم على السيرفر من قاعدة البيانات.
const SignRecognizer = (() => {
  const C = SIGN_CONFIG;
  const GAP_MS = 66;                      // لقطة كل 66 ملي ثانية
  const KEEP = [0, 11, 12, 13, 14, 15, 16]; // الأنف، الكتفين، الكوعين، الرسغين
  let models = null, loading = null, stream = null;
  let finishFn = null, cancelled = false;

  function init() {
    if (models) return Promise.resolve(models);
    if (loading) return loading;
    loading = (async () => {
      const { FilesetResolver, HandLandmarker, PoseLandmarker, FaceLandmarker } = await import(C.MEDIAPIPE.BUNDLE);
      const fileset = await FilesetResolver.forVisionTasks(C.MEDIAPIPE.WASM);
      const build = async (Cls, model, extra) => {
        const make = (delegate) =>
          Cls.createFromOptions(fileset, { baseOptions: { modelAssetPath: model, delegate }, runningMode: "VIDEO", ...extra });
        try { return await make("GPU"); } catch (e) { return await make("CPU"); }
      };
      const hand = await build(HandLandmarker, C.MEDIAPIPE.MODEL, { numHands: 2 });
      let pose = null, face = null;
      try { pose = await build(PoseLandmarker, C.MEDIAPIPE.POSE_MODEL, { numPoses: 1 }); } catch (e) { pose = null; }
      try { face = await build(FaceLandmarker, C.MEDIAPIPE.FACE_MODEL, { numFaces: 1 }); } catch (e) { face = null; }
      models = { hand, pose, face };
      return models;
    })().catch((e) => { loading = null; throw e; });
    return loading;
  }

  const r3 = (v) => Math.round(v * 1000) / 1000;
  const r4 = (v) => Math.round(v * 10000) / 10000;

  // الإيد: بالنسبة للرسغ ومقاسة بحجم الكف
  function normHand(h, ar) {
    const o = h[0], m = h[9];
    let s = Math.hypot((m.x - o.x) * ar, m.y - o.y);
    if (s < 0.0001) s = 1;
    return h.map((q) => [r4(((q.x - o.x) * ar) / s), r4((q.y - o.y) / s), r4((q.z - o.z) / s)]);
  }

  // الجسم: بالنسبة لنص الكتفين ومقاس بعرضهم
  function poseSnapshot(res, ar) {
    const L = res && res.landmarks && res.landmarks[0];
    if (!L) return [];
    const a = L[11], b = L[12];
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, cz = (a.z + b.z) / 2;
    const s = Math.hypot((a.x - b.x) * ar, a.y - b.y);
    if (s < 0.02) return [];
    return KEEP.map((i) => {
      const q = L[i];
      return [r4(((q.x - cx) * ar) / s), r4((q.y - cy) / s), r4((q.z - cz) / s), r4(q.visibility ? q.visibility : 0)];
    });
  }

  // إطار الوجه: نص المسافة بين العينين
  function faceFrame(L, ar) {
    if (!L) return null;
    const a = L[33], b = L[263];
    const s = Math.hypot((a.x - b.x) * ar, a.y - b.y);
    if (s < 0.01) return null;
    return { ar, s, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }

  // نتيجة ميديا بايب -> [{label, p, rel, w}]
  function handsSnapshot(res, F, ar) {
    const hd = res.handedness || res.handednesses || [];
    return (res.landmarks || []).map((h, i) => {
      const o = { label: hd[i] && hd[i][0] ? hd[i][0].categoryName : "", p: normHand(h, ar), w: [h[0].x, h[0].y] };
      if (F) {
        o.rel = [0, 4, 8, 12, 16, 20].map((k) => [r3(((h[k].x - F.cx) * F.ar) / F.s), r3((h[k].y - F.cy) / F.s)]);
      }
      return o;
    });
  }

  function wristMotion(a, b) {
    const x = a.hands[0], y = b.hands[0];
    return x && y ? Math.hypot(x.w[0] - y.w[0], x.w[1] - y.w[1]) : 0;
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

  // opts: { video, onStatus({state, idleLeft}), onWords(parts), beforeMatch }
  // بترجّع Promise بـ { words, cancelled } لما التسجيل يخلص
  async function start(o) {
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

    let M;
    try { M = await init(); }
    catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null; o.video.srcObject = null;
      const err = new Error("mediapipe failed");
      err.name = "MediapipeError";
      throw err;
    }

    return new Promise((resolve) => {
      const words = [];
      let seg = [], lastHand = 0, signed = false, running = true, lastVT = -1, lastSaved = -1000;
      let faceKeep = null;
      const startedAt = performance.now();
      cancelled = false;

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
          .then(() =>
            Promise.all(
              rawParts.map(async (part) => {
                const frames = part.map((f) => ({ t: f.t, hands: f.hands.map(({ w, ...h }) => h), pose: f.pose }));
                let ranked = [];
                try { ranked = await SignDB.recognize(frames); } catch (e) { if (C.DEBUG) console.warn("[Sign] recognize", e); }
                return { ranked, frames: part.length };
              })
            )
          )
          .then((res) => resolve({ words: res, cancelled: false }));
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
          const ar = (o.video.videoWidth || 640) / (o.video.videoHeight || 480);
          const hres = M.hand.detectForVideo(o.video, now);
          const hasHands = !!(hres.landmarks && hres.landmarks.length);
          if (hasHands) {
            lastHand = now;
            if (now - lastSaved >= GAP_MS) {
              lastSaved = now;
              let poseRes = null, F = null;
              try { if (M.pose) poseRes = M.pose.detectForVideo(o.video, now); } catch (e) { /* الجسم اختياري */ }
              try {
                if (M.face) {
                  const fr = M.face.detectForVideo(o.video, now);
                  if (fr.faceLandmarks && fr.faceLandmarks.length) faceKeep = { L: fr.faceLandmarks[0], time: now };
                }
              } catch (e) { /* الوجه اختياري */ }
              if (faceKeep && now - faceKeep.time <= 700) F = faceFrame(faceKeep.L, ar);
              seg.push({ t: Math.round(now - startedAt), hands: handsSnapshot(hres, F, ar), pose: poseSnapshot(poseRes, ar) });
            }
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
