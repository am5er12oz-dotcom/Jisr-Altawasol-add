// ============================================================
//  Avatar: الأفاتار ثلاثي الأبعاد (Three.js) اللي بيعمل الإشارة
//   - بيحمّل /avatar/avatar.glb
//   - بيحرّك الدراع (IK) والإيد والصوابع من نقط ميديا بايب
//   - تكبير/تصغير: setZoom(0..1)   (0 = كامل ، 1 = النص الفوقاني)
//   - لو التحميل فشل بيرسم هيكل إيدين مؤقت بدل ما الصفحة تقف
// ============================================================
const Avatar = (() => {
  const C = SIGN_CONFIG, A = C.AVATAR;
  let box = null, canvas = null, ctx = null, ro = null, W = 1, H = 1;
  let token = 0, raf = 0, playing = false;
  let target = null;            // آخر فريم مطلوب ({l, r})
  let rig = null;               // بيتعمل لما الموديل يتحمّل
  let T = null;                 // مكتبة three
  let gltfLoader = null, curModel = null, loadSeq = 0;
  let readyPromise = null;      // وعد يكتمل لما الموديل يتحمّل بالكامل (مهم جداً على الموبايل والنت البطيء)
  let renderer, scene, camera;
  let zoom = A.ZOOM_DEFAULT, zoomCur = A.ZOOM_DEFAULT;
  let yaw = 0, yawCur = 0;      // زاوية دوران الكاميرا حوالين الأفاتار بالدرجات (-180..180)

  const MODELS = Array.isArray(A.MODELS) && A.MODELS.length
    ? A.MODELS
    : [{ id: "default", name: "شخصية 1", url: A.URL }];
  const MODEL_KEY = "jisr.avatarModel";
  let curModelId = MODELS[0].id;
  try {
    const saved = localStorage.getItem(MODEL_KEY);
    if (saved && MODELS.some((m) => m.id === saved)) curModelId = saved;
  } catch (e) {}

  function resolveModel(idOrUrl) {
    if (!idOrUrl) return MODELS.find((m) => m.id === curModelId) || MODELS[0];
    return MODELS.find((m) => m.id === idOrUrl || m.url === idOrUrl) || { id: idOrUrl, name: idOrUrl, url: idOrUrl };
  }

  function mount(el) {
    box = el;
    canvas = document.createElement("canvas");
    canvas.className = "avatar-canvas";
    box.appendChild(canvas);
    ctx = canvas.getContext("2d");
    ro = new ResizeObserver(resize);
    ro.observe(box);
    window.addEventListener("resize", resize);
    window.addEventListener("orientationchange", () => setTimeout(resize, 120));
    resize();
    readyPromise = initThree().catch((e) => {
      console.warn("[Avatar] تعذّر تحميل الأفاتار ثلاثي الأبعاد:", e);
      const m = document.createElement("div");
      m.className = "avatar-msg";
      m.textContent = "تعذّر تحميل الأفاتار — بنعرض رسم مؤقت (" + String((e && (e.message || e.name)) || e).slice(0, 80) + ")";
      box.appendChild(m);
    });
  }

  // نقل نفس الأفاتار (بدون إعادة تحميل الموديل) لحاوية تانية (مفيد في التبديل بين تبويبات القاموس)
  function attach(el) {
    if (!el) return;
    if (!canvas) { mount(el); return; }
    if (el === box) { resize(); return; }
    if (ro && box) ro.unobserve(box);
    box = el;
    box.appendChild(canvas);
    if (renderer && renderer.domElement) box.appendChild(renderer.domElement);
    if (ro) ro.observe(box);
    resize();
  }

  function resize() {
    if (!box) return;
    const r = box.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (renderer) {
      renderer.setPixelRatio(Math.min(dpr, 2));
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
    }
    if (!rig) drawPlaceholder(target);
  }

  // ---------- المكان اللي الأفاتار بيتحرّك منه ----------
  // frame = { l: [21 نقطة [x,y,z]] | null, r: [...] | null }
  function applyFrameToModel(frame) {
    target = frame;
    if (!rig) drawPlaceholder(frame);
  }

  // ضبط حجم ومكان أي موديل GLB تلقائياً من عظام الكتف والراس (مثلاً لو الموديل بمقياس 100x زي بعض موديلات Sketchfab/FBX)
  function normalizeModelScale(model) {
    model.updateMatrixWorld(true);
    const bones = {};
    model.traverse((o) => { if (o.isBone) bones[baseName(o.name)] = o; });
    const la = bones.LeftArm, ra = bones.RightArm, hd = bones.Head;
    if (!la || !ra) return;
    const v = () => new T.Vector3();
    const pl = la.getWorldPosition(v()), pr = ra.getWorldPosition(v());
    const sw = pl.distanceTo(pr);
    if (sw > 1e-4 && (sw < 0.22 || sw > 0.52)) {
      const s = 0.36 / sw;
      model.scale.multiplyScalar(s);
      model.updateMatrixWorld(true);
    }
    const pl2 = la.getWorldPosition(v()), pr2 = ra.getWorldPosition(v());
    const cx = (pl2.x + pr2.x) / 2, cz = (pl2.z + pr2.z) / 2;
    const headY = hd ? hd.getWorldPosition(v()).y : (pl2.y + 0.16);
    if (Math.abs(cx) > 0.05 || Math.abs(cz) > 0.08 || Math.abs(headY - 1.61) > 0.12) {
      model.position.x -= cx;
      model.position.z -= cz;
      model.position.y += (1.61 - headY);
      model.updateMatrixWorld(true);
    }
  }

  async function loadAvatarModel(idOrUrl) {
    const entry = resolveModel(idOrUrl);
    curModelId = entry.id;
    try { localStorage.setItem(MODEL_KEY, curModelId); } catch (e) {}
    if (!gltfLoader || !scene) return entry;
    const my = ++loadSeq;
    const task = (async () => {
      const gltf = await gltfLoader.loadAsync(entry.url);
      if (my !== loadSeq) return entry;
      const model = gltf.scene;
      model.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      if (curModel) scene.remove(curModel);
      scene.add(model);
      normalizeModelScale(model);
      rig = buildRig(model);
      curModel = model;
      return entry;
    })();
    readyPromise = task.catch((e) => { throw e; });
    return task;
  }

  // ======================= Three.js =======================
  async function initThree() {
    let GLTFLoader;
    try {
      T = await import("three");
      ({ GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js"));
    } catch (e) {
      // بديل تلقائي للموبايلات والمتصفحات الداخلية (WhatsApp / WebView / iOS قديم) اللي مش بتدعم importmap
      T = await import("https://esm.sh/three@0.160.0");
      ({ GLTFLoader } = await import("https://esm.sh/three@0.160.0/examples/jsm/loaders/GLTFLoader.js"));
    }
    gltfLoader = new GLTFLoader();
    renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H, false);
    renderer.domElement.className = "avatar-canvas";
    renderer.domElement.style.display = "none";
    box.appendChild(renderer.domElement);

    scene = new T.Scene();
    camera = new T.PerspectiveCamera(30, W / H, 0.05, 20);
    scene.add(new T.HemisphereLight(0xffffff, 0x8a93a8, 1.35));
    const key = new T.DirectionalLight(0xffffff, 1.6);
    key.position.set(1.2, 2.5, 3);
    scene.add(key);
    const fill = new T.DirectionalLight(0xffffff, 0.55);
    fill.position.set(-1.6, 1.8, -2.2);
    scene.add(fill);

    await loadAvatarModel(curModelId);

    canvas.style.display = "none";
    renderer.domElement.style.display = "block";
    box.querySelectorAll(".avatar-msg").forEach((n) => n.remove());
    loop();
  }

  const baseName = (n) => n.replace(/_\d+$/, "");

  function buildRig(model) {
    const bones = {};
    model.traverse((o) => { if (o.isBone) bones[baseName(o.name)] = o; });
    const need = (n) => { if (!bones[n]) throw new Error("عظمة مفقودة في الأفاتار: " + n); return bones[n]; };

    const FINGERS = [["Thumb", 1], ["Index", 5], ["Middle", 9], ["Ring", 13], ["Pinky", 17]];
    const rest = new Map(), idle = new Map(), prev = new Map();
    const keep = (b) => { rest.set(b, b.quaternion.clone()); prev.set(b, b.quaternion.clone()); };
    const v = (x, y, z) => new T.Vector3(x, y, z);

    const sides = {};
    ["Left", "Right"].forEach((side) => {
      const sgn = side === "Left" ? 1 : -1;
      const sideSign = side === "Right" ? 1 : -1; // (dir x side) بيشاور لبره الكف في الإيد اليمين ولظهر الكف في الشمال
      const arm = need(side + "Arm"), fore = need(side + "ForeArm"), hand = need(side + "Hand");
      [arm, fore, hand].forEach(keep);

      const p = (b) => b.getWorldPosition(v(0, 0, 0));
      const toLocal = (parent, b) => parent.worldToLocal(p(b));
      const S = p(arm), E = p(fore), Wr = p(hand);
      const idx = need(`${side}HandIndex1`), mid = need(`${side}HandMiddle1`), pin = need(`${side}HandPinky1`);

      // إطار الكف في الإحداثيات المحلية لعظمة اليد (باستخدام مثلث الكف بالكامل لثبات أعلى)
      const pIdx = toLocal(hand, idx), pMid = toLocal(hand, mid), pPin = toLocal(hand, pin);
      const e1Rest = pMid.clone().normalize();
      const e3Rest = new T.Vector3().crossVectors(pIdx, pPin).normalize();
      const e2Rest = new T.Vector3().crossVectors(e3Rest, e1Rest).normalize();
      const restBasis = new T.Matrix4().makeBasis(e1Rest, e2Rest, e3Rest);
      const palmOutHand = e3Rest.clone().multiplyScalar(sideSign); // متجه عمودي لبره الكف
      const sideHand = new T.Vector3().crossVectors(palmOutHand, e1Rest).normalize();
      const handWorldQ = hand.getWorldQuaternion(new T.Quaternion());

      const fingers = FINGERS.map(([nm, start]) => {
        const chain = [1, 2, 3, 4].map((j) => need(`${side}Hand${nm}${j}`));
        chain.slice(0, 3).forEach(keep);
        const isThumb = nm === "Thumb";
        const joints = [0, 1, 2].map((j) => {
          const bone = chain[j], child = chain[j + 1];
          const boneDir = child.position.clone().normalize();
          const qHandToBone = bone.getWorldQuaternion(new T.Quaternion()).invert().multiply(handWorldQ);
          const palmOutLocal = palmOutHand.clone().applyQuaternion(qHandToBone).normalize();
          const curlAxis = new T.Vector3().crossVectors(boneDir, palmOutLocal);
          if (curlAxis.lengthSq() < 1e-6) curlAxis.set(1, 0, 0); else curlAxis.normalize();
          const spreadAxis = palmOutLocal.clone();
          return { bone, child, restQ: bone.quaternion.clone(), boneDir, curlAxis, spreadAxis };
        });
        // زاوية تفرّق الصابع في وضع الراحة (عشان ما يحصلش انحراف ثابت)
        const dirInHand = toLocal(hand, chain[1]).sub(toLocal(hand, chain[0])).normalize();
        const restSpread = Math.atan2(dirInHand.dot(sideHand), dirInHand.dot(e1Rest));
        return { nm, isThumb, chain, joints, start, restSpread };
      });

      const foreAxisLocal = hand.position.clone().normalize();
      sides[side] = {
        side, sgn, sideSign, arm, fore, hand, fingers, S,
        L1: S.distanceTo(E), L2: E.distanceTo(Wr),
        foreAxisLocal, handRestQ: hand.quaternion.clone(),
        pole: v(0.65 * sgn, -1.0, -0.25),
        restBasis, palmOutHand,
      };
    });

    // وضعية الوقوف الطبيعية المسترخية (بدل وضع الـ A-Pose المفرود لما الإيد مش شغالة)
    ["Left", "Right"].forEach((side) => {
      const s = sides[side], sgn = s.sgn;
      aim(s.arm, s.fore, v(0.14 * sgn, -0.97, 0.06));
      aim(s.fore, s.hand, v(-0.04 * sgn, -0.94, 0.28));
      // الكف يبص لجوه ناحية الجسم بشكل طبيعي
      const foreDir = v(-0.04 * sgn, -0.94, 0.28).normalize();
      const sideIdle = v(0, 0, -1); // الخنصر لورا، الإبهام لقدام
      applyHandAndForeTwist(s, foreDir, sideIdle, true);
      // ثني خفيف وطبيعي للصوابع
      s.fingers.forEach((f) => {
        if (f.isThumb) {
          const j1 = f.joints[1], j2 = f.joints[2];
          j1.bone.quaternion.copy(j1.restQ).multiply(new T.Quaternion().setFromAxisAngle(j1.curlAxis, 0.14));
          j2.bone.quaternion.copy(j2.restQ).multiply(new T.Quaternion().setFromAxisAngle(j2.curlAxis, 0.18));
        } else {
          const curls = [0.18, 0.28, 0.18];
          f.joints.forEach((jt, idx) => {
            jt.bone.quaternion.copy(jt.restQ).multiply(new T.Quaternion().setFromAxisAngle(jt.curlAxis, curls[idx]));
          });
        }
      });
      [s.arm, s.fore, s.hand].forEach((b) => idle.set(b, b.quaternion.clone()));
      s.fingers.forEach((f) => f.chain.slice(0, 3).forEach((b) => idle.set(b, b.quaternion.clone())));
    });

    // نبدأ من وضعية الوقوف المسترخية
    idle.forEach((q, b) => { b.quaternion.copy(q); prev.set(b, q.clone()); });
    sides.Left.arm.parent.updateMatrixWorld(true);
    sides.Right.arm.parent.updateMatrixWorld(true);

    // ضبط تلقائي: نقيس مكان الكتف والدقن في الأفاتار ونطابقهم مع الدقن والكتف في صورة الكاميرا
    let fit = null, body = null;
    if (A.BODY_SPACE) {
      const sl = sides.Left.S, sr = sides.Right.S;
      body = { cx: (sl.x + sr.x) / 2, sy: (sl.y + sr.y) / 2, w: Math.abs(sl.x - sr.x) };
    } else if (A.AUTO_FIT && bones.Head) {
      const shoulderY = sides.Left.S.y;
      const chinY = bones.Head.getWorldPosition(v(0, 0, 0)).y - (A.CHIN_BELOW_HEAD || 0.04);
      const span = A.IMG_SHOULDER_Y - A.IMG_CHIN_Y;
      if (span > 0.02 && chinY > shoulderY) {
        const ky = (chinY - shoulderY) / span;
        fit = { oy: shoulderY, ay: A.IMG_SHOULDER_Y, ky, kx: ky * (A.SCALE[0] / A.SCALE[1]), ox: (sides.Left.S.x + sides.Right.S.x) / 2 };
      }
    }
    return { sides, rest, idle, prev, fit, body };
  }

  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

  // فصل الدوران إلى Twist (لف حوالين المحور u) و Swing (ميل من غير لف): q = twist * swing
  function swingTwist(q, u) {
    const qn = q.w < 0 ? new T.Quaternion(-q.x, -q.y, -q.z, -q.w) : q.clone();
    const proj = qn.x * u.x + qn.y * u.y + qn.z * u.z;
    const twist = new T.Quaternion(u.x * proj, u.y * proj, u.z * proj, qn.w);
    if (twist.lengthSq() < 1e-10) twist.identity(); else twist.normalize();
    const swing = twist.clone().invert().multiply(qn).normalize();
    return { twist, swing };
  }

  // تقييد زاوية دوران quaternion لحد أقصى maxRad
  function clampQuat(q, maxRad) {
    const w = clamp(q.w < 0 ? -q.w : q.w, -1, 1);
    const angle = 2 * Math.acos(w);
    if (angle <= maxRad || angle < 1e-5) return q;
    const s = q.w < 0 ? -1 : 1;
    const sinHalf = Math.sqrt(Math.max(1e-12, 1 - w * w));
    const axis = new T.Vector3((q.x * s) / sinHalf, (q.y * s) / sinHalf, (q.z * s) / sinHalf);
    return new T.Quaternion().setFromAxisAngle(axis, maxRad);
  }

  // توجيه الكف + توزيع اللف (pronation/supination) على الساعد عشان الرسغ ما يتلويش
  function applyHandAndForeTwist(s, dirT, crossVec, isRawSide) {
    const e3 = isRawSide
      ? new T.Vector3().crossVectors(dirT, crossVec)
      : crossVec.clone();
    if (dirT.lengthSq() < 1e-10 || e3.lengthSq() < 1e-10) return null;
    const e1 = dirT.clone().normalize();
    e3.normalize();
    const e2 = new T.Vector3().crossVectors(e3, e1).normalize();
    const targetBasis = new T.Matrix4().makeBasis(e1, e2, e3);
    const R = targetBasis.multiply(s.restBasis.clone().transpose());
    const qWorld = new T.Quaternion().setFromRotationMatrix(R);

    const foreWorldQ = s.fore.getWorldQuaternion(new T.Quaternion());
    const qHandLocal = foreWorldQ.clone().invert().multiply(qWorld);
    const qRel = qHandLocal.clone().multiply(s.handRestQ.clone().invert());

    const u = s.foreAxisLocal;
    const { twist, swing } = swingTwist(qRel, u);

    // استخراج زاوية اللف وتوزيعها: 78% على الساعد و 22% على الرسغ (بحدود تشريحية طبيعية)
    const twistDot = twist.x * u.x + twist.y * u.y + twist.z * u.z;
    const twistAngle = clamp(2 * Math.atan2(twistDot, twist.w), -2.25, 2.25);
    const foreTwistAngle = twistAngle * 0.78;
    const handTwistAngle = clamp(twistAngle * 0.22, -0.45, 0.45);

    const qForeTwist = new T.Quaternion().setFromAxisAngle(u, foreTwistAngle);
    s.fore.quaternion.multiply(qForeTwist);
    s.fore.updateMatrixWorld(true);

    // تقييد ميل الرسغ لـ ±70° عشان ما يتكسرش لورا
    const qHandSwing = clampQuat(swing, 1.22);
    const qHandTwist = new T.Quaternion().setFromAxisAngle(u, handTwistAngle);
    s.hand.quaternion.copy(qHandTwist.multiply(qHandSwing).multiply(s.handRestQ));
    s.hand.updateMatrixWorld(true);

    // فرق الدوران بين الكف الفعلي (بعد التقييد) والكف المطلوب عشان الإبهام يفضل متناسق مع الكف
    const qActualWorld = s.hand.getWorldQuaternion(new T.Quaternion());
    const qDeltaHand = qActualWorld.clone().multiply(qWorld.clone().invert());
    return { e1, e2, e3, qDeltaHand };
  }

  // نخلّي عظمة "bone" تشاور ناحية "dir" (في العالم) من غير ما نلفّها حوالين نفسها
  const _p0 = () => new T.Vector3();
  function aim(bone, child, dir, maxRad) {
    const p0 = bone.getWorldPosition(_p0()), p1 = child.getWorldPosition(_p0());
    const cur = p1.sub(p0);
    if (cur.lengthSq() < 1e-12 || dir.lengthSq() < 1e-12) return;
    let q = new T.Quaternion().setFromUnitVectors(cur.normalize(), dir.clone().normalize());
    if (maxRad != null) q = clampQuat(q, maxRad);
    const wq = bone.getWorldQuaternion(new T.Quaternion()).premultiply(q);
    const pq = bone.parent.getWorldQuaternion(new T.Quaternion()).invert();
    bone.quaternion.copy(pq.multiply(wq));
    bone.updateMatrixWorld(true);
  }

  // متجه اتجاه بين نقطتين من ميديا بايب بدون تشويه نسب (متساوي المحاور)
  const lmVec = (a, b) => new T.Vector3(b[0] - a[0], -(b[1] - a[1]), -(b[2] - a[2]));

  function solveSide(s, L) {
    // 1) مكان الرسغ المطلوب
    const F = rig && rig.fit, B = rig && rig.body;
    const baseZ = A.ORIGIN[2] + A.FRONT_Z;
    let wx, wy;
    if (B) {
      wx = B.cx + L[0][0] * B.w * A.X_GAIN;
      wy = B.sy - L[0][1] * B.w * A.Y_GAIN;
    } else if (F) {
      wx = F.ox + (L[0][0] - A.ANCHOR[0]) * F.kx;
      wy = F.oy - (L[0][1] - F.ay) * F.ky;
    } else {
      wx = A.ORIGIN[0] + (L[0][0] - A.ANCHOR[0]) * A.SCALE[0];
      wy = A.ORIGIN[1] - (L[0][1] - A.ANCHOR[1]) * A.SCALE[1];
    }
    // تعديل لطيف لعمق الرسغ (Z): لما الإيد تنزل لتحت تقرب شوية للجسم عشان الكوع والرسغ يبانوا طبيعيين
    const drop = Math.max(0, s.S.y - wy);
    const wz = baseZ - Math.min(0.08, drop * 0.22);
    const wrist = new T.Vector3(wx, wy, wz);

    // 2) IK للدراع (كتف-كوع-رسغ)
    const dv = wrist.clone().sub(s.S);
    let d = dv.length();
    const maxD = (s.L1 + s.L2) * 0.992, minD = Math.abs(s.L1 - s.L2) + 0.04;
    d = Math.min(maxD, Math.max(minD, d));
    dv.setLength(d);
    const dir = dv.clone().normalize();
    const a = (s.L1 * s.L1 - s.L2 * s.L2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, s.L1 * s.L1 - a * a));
    const pv = s.pole.clone().sub(dir.clone().multiplyScalar(s.pole.dot(dir)));
    if (pv.lengthSq() < 1e-6) pv.set(s.sgn, -1, 0);
    pv.normalize();
    const elbow = s.S.clone().add(dir.clone().multiplyScalar(a)).add(pv.multiplyScalar(h));
    aim(s.arm, s.fore, elbow.clone().sub(s.S));
    const reach = s.S.clone().add(dv);
    aim(s.fore, s.hand, reach.sub(s.fore.getWorldPosition(_p0())));

    // 3) اتجاه الكف (باستخدام مثلث الكف 0-5-17 لثبات أعلى + تعويض انحناء الرسغ لقدام لما ميديا بايب يضغطه في 2D + نقل اللف للساعد)
    const dirT = lmVec(L[0], L[9]);
    const v5 = lmVec(L[0], L[5]), v17 = lmVec(L[0], L[17]);
    const palmCross = new T.Vector3().crossVectors(v5, v17);
    let dirUse = dirT, crossUse = palmCross;
    if (dirT.lengthSq() > 1e-10 && palmCross.lengthSq() > 1e-10) {
      const pDir0 = dirT.clone().normalize();
      const pOut0 = palmCross.clone().normalize().multiplyScalar(s.sideSign);
      let minMcp = Infinity;
      for (const k of [5, 9, 13, 17]) {
        const u1 = lmVec(L[k], L[k + 1]);
        if (u1.lengthSq() < 1e-10) { minMcp = 0; break; }
        u1.normalize();
        const m = Math.atan2(u1.dot(pOut0), u1.dot(pDir0));
        if (m < minMcp) minMcp = m;
      }
      // العقلة الأولى تشريحياً آخرها ~90°؛ لو الأربع صوابع كلهم > 95° فالفائض ده انحناء رسغ لقدام (زي هزّة "نعم") ضغطه ميديا بايب في 2D
      if (minMcp > 1.65 && minMcp < Math.PI) {
        const wristFlex = clamp((minMcp - 1.65) * 1.35, 0, 1.15);
        const flexAxis = new T.Vector3().crossVectors(pDir0, pOut0).normalize();
        const qNod = new T.Quaternion().setFromAxisAngle(flexAxis, wristFlex);
        dirUse = dirT.clone().applyQuaternion(qNod);
        crossUse = palmCross.clone().applyQuaternion(qNod);
      }
    }
    const palmFrame = applyHandAndForeTwist(s, dirUse, crossUse, false);
    if (!palmFrame) return;

    // 4) الصوابع (نحسب الزوايا في إطار الكف الخام من ميديا بايب، وبعدها نطبقها على مفاصل الإيد التشريحية)
    const pDir = dirT.clone().normalize();
    const pOut = palmCross.clone().normalize().multiplyScalar(s.sideSign); // عمودي لبره الكف
    const pSide = new T.Vector3().crossVectors(pOut, pDir).normalize();
    const curlAxisWorld = new T.Vector3().crossVectors(pDir, pOut).normalize();
    const s3d = lmVec(L[0], L[9]).length() || 1;
    const OPEN_TIP = { 5: 1.90, 9: 2.00, 13: 1.90, 17: 1.62 };

    // فرق الدوران من الإطار الخام (قبل تعويض الانحناء) إلى الكف الفعلي (عشان الإبهام يلف مع هزّة الرسغ)
    const qRawToUse = dirUse === dirT ? new T.Quaternion() : new T.Quaternion().setFromUnitVectors(pDir, palmFrame.e1);
    const qThumbAdjust = palmFrame.qDeltaHand.clone().multiply(qRawToUse);

    const hingeCurlRaw = (uPrev, uCurr) => {
      // إسقاط المتجهين على مستوى ثني الصابع عشان نلغي أي ميل جانبي/نويز من ميديا بايب
      const a1 = uPrev.clone().sub(pSide.clone().multiplyScalar(uPrev.dot(pSide)));
      const a2 = uCurr.clone().sub(pSide.clone().multiplyScalar(uCurr.dot(pSide)));
      if (a1.lengthSq() < 1e-6 || a2.lengthSq() < 1e-6) return 0;
      a1.normalize(); a2.normalize();
      const sinV = new T.Vector3().crossVectors(a1, a2).dot(curlAxisWorld);
      const cosV = clamp(a1.dot(a2), -1, 1);
      return Math.atan2(sinV, cosV);
    };

    s.fingers.forEach((f) => {
      const k = f.start;
      const u1 = lmVec(L[k], L[k + 1]);
      const u2 = lmVec(L[k + 1], L[k + 2]);
      const u3 = lmVec(L[k + 2], L[k + 3]);
      if (u1.lengthSq() < 1e-10 || u2.lengthSq() < 1e-10 || u3.lengthSq() < 1e-10) return;
      u1.normalize(); u2.normalize(); u3.normalize();

      if (f.isThumb) {
        // الإبهام: تحويل الاتجاه لإطار الكف الفعلي بعد التقييد وهزّة الرسغ + حدود كافية لقفل الإبهام على الكف
        aim(f.joints[0].bone, f.joints[0].child, u1.clone().applyQuaternion(qThumbAdjust), 1.25);
        aim(f.joints[1].bone, f.joints[1].child, u2.clone().applyQuaternion(qThumbAdjust), 1.05);
        aim(f.joints[2].bone, f.joints[2].child, u3.clone().applyQuaternion(qThumbAdjust), 1.25);
        return;
      }

      const fDir = u1.dot(pDir), fOut = u1.dot(pOut), fSide = u1.dot(pSide);
      const mcpRaw = Math.atan2(fOut, fDir);
      let pipRaw = hingeCurlRaw(u1, u2);
      let dipRaw = hingeCurlRaw(u2, u3);

      // لما ميديا بايب يثني العقلة الأولى > 95° (في القبضة المقفولة زي "نعم") إشارة PIP/DIP ممكن تتقلب، فناخد زاوية الثني مباشرة
      if (mcpRaw > 1.65) {
        pipRaw = Math.max(pipRaw, Math.acos(clamp(u1.dot(u2), -1, 1)));
        dipRaw = Math.max(dipRaw, Math.acos(clamp(u2.dot(u3), -1, 1)));
      }

      // توزيع فائض الثني بين العقل بدل ما يضيع بالقص (عشان القبضة والصوابع المقفولة زي "نعم" و"لا" تتقفل صح)
      let mcpCurl = mcpRaw;
      let pipCurl = Math.max(0, pipRaw);
      let dipCurl = Math.max(0, dipRaw);
      if (pipCurl > 1.80) {
        const ov = pipCurl - 1.80;
        pipCurl = 1.80;
        mcpCurl += ov * 0.72;
        dipCurl += ov * 0.28;
      }
      if (mcpCurl > 1.58) {
        const ov = mcpCurl - 1.58;
        mcpCurl = 1.58;
        pipCurl += ov * 0.70;
        dipCurl += ov * 0.30;
      }

      // التحقق من قرب طرف الصابع من الرسغ لضمان قفل القبضة بالكامل حتى لو ميديا بايب وزّع الزوايا غلط
      const tipW = lmVec(L[0], L[k + 3]).length() / s3d;
      const openW = OPEN_TIP[k] || 1.9;
      const closure = clamp((openW * 0.76 - tipW) / (openW * 0.40), 0, 1);
      if (closure > 0) {
        mcpCurl = Math.max(mcpCurl, closure * 1.48);
        pipCurl = Math.max(pipCurl, closure * 1.82);
        dipCurl = Math.max(dipCurl, closure * 1.22);
      }

      mcpCurl = clamp(mcpCurl, -0.15, 1.62);
      pipCurl = clamp(pipCurl, 0, 1.88);
      dipCurl = clamp(dipCurl, 0, 1.38);

      const fade = Math.max(0, 1 - Math.max(0, mcpCurl) / 1.35);
      const rawSpread = Math.atan2(fSide, Math.hypot(Math.max(0.05, fDir), Math.max(0, fOut))) - f.restSpread;
      const mcpSpread = clamp(rawSpread, -0.24, 0.24) * fade;

      const j0 = f.joints[0], j1 = f.joints[1], j2 = f.joints[2];
      const qMcp = new T.Quaternion()
        .setFromAxisAngle(j0.spreadAxis, mcpSpread)
        .multiply(new T.Quaternion().setFromAxisAngle(j0.curlAxis, mcpCurl));
      j0.bone.quaternion.copy(j0.restQ).multiply(qMcp);

      // العقلة التانية والتالتة (PIP / DIP): مفصل أحادي المحور (لا يثني للجنب ولا لورا)
      j1.bone.quaternion.copy(j1.restQ).multiply(new T.Quaternion().setFromAxisAngle(j1.curlAxis, pipCurl));
      j2.bone.quaternion.copy(j2.restQ).multiply(new T.Quaternion().setFromAxisAngle(j2.curlAxis, dipCurl));
    });
  }

  function applySidePose(s, poseMap) {
    [s.arm, s.fore, s.hand].forEach((b) => b.quaternion.copy(poseMap.get(b)));
    s.fingers.forEach((f) => f.chain.slice(0, 3).forEach((b) => b.quaternion.copy(poseMap.get(b))));
  }

  function updateRig() {
    const { sides, rest, idle, prev } = rig;
    const slotL = A.SLOT_L_TO === "Left" ? "Left" : "Right";
    const slotR = slotL === "Left" ? "Right" : "Left";
    const activeL = !!(target && target.l);
    const activeR = !!(target && target.r);

    // الإيد الشغالة نبدأها من rest ونحل حركتها، والإيد اللي مش شغالة ترجع لوضع الوقوف المسترخي
    applySidePose(sides[slotL], activeL ? rest : idle);
    applySidePose(sides[slotR], activeR ? rest : idle);
    sides.Left.arm.parent.updateMatrixWorld(true);
    sides.Right.arm.parent.updateMatrixWorld(true);

    if (activeL) solveSide(sides[slotL], target.l);
    if (activeR) solveSide(sides[slotR], target.r);

    // نعومة الحركة (الرجوع للوضع المسترخي أهدى شوية عشان الإيد ما تنطّش فجأة)
    const smoothSide = (s, active) => {
      const k = active ? A.SMOOTH : Math.min(A.SMOOTH, 0.16);
      const list = [s.arm, s.fore, s.hand];
      s.fingers.forEach((f) => list.push(f.chain[0], f.chain[1], f.chain[2]));
      list.forEach((b) => {
        const pq = prev.get(b);
        pq.slerp(b.quaternion, k);
        b.quaternion.copy(pq);
      });
    };
    smoothSide(sides[slotL], activeL);
    smoothSide(sides[slotR], activeR);
    sides.Left.arm.updateMatrixWorld(true);
    sides.Right.arm.updateMatrixWorld(true);
  }

  // ---------- الكاميرا والتكبير والدوران ----------
  function updateCamera() {
    zoomCur += (zoom - zoomCur) * 0.18;
    yawCur += (yaw - yawCur) * 0.18;
    const Hv = 2.15 + (1.05 - 2.15) * zoomCur;    // الارتفاع اللي بيظهر بالمتر
    const cy = 0.95 + (1.36 - 0.95) * zoomCur;    // مركز الكادر
    const dist = Hv / 2 / Math.tan((camera.fov * Math.PI) / 360);
    const rad = (yawCur * Math.PI) / 180;
    camera.position.set(Math.sin(rad) * dist, cy, Math.cos(rad) * dist);
    camera.lookAt(0, cy, 0);
  }

  function loop() {
    raf = requestAnimationFrame(loop);
    if (!rig || !box) return;
    if ((W < 4 || H < 4) && box.offsetWidth >= 4 && box.offsetHeight >= 4) resize();
    if (box.offsetWidth < 2 || box.offsetHeight < 2) return;
    try { updateRig(); } catch (e) { if (!loop.warned) { loop.warned = true; console.error("[Avatar] updateRig", e); } }
    updateCamera();
    renderer.render(scene, camera);
  }

  function setZoom(z) { zoom = Math.max(0, Math.min(1, z)); }
  function getZoom() { return zoom; }
  function setYaw(deg) { yaw = Math.max(-180, Math.min(180, Number(deg) || 0)); }
  function getYaw() { return yaw; }

  // ======================= رسم مؤقت (لو الأفاتار مش متحمّل) =======================
  function css(v) { return getComputedStyle(document.documentElement).getPropertyValue(v).trim() || "#22305F"; }
  function drawPlaceholder(frame) {
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    const ink = css("--ink"), sun = css("--sun");
    ctx.fillStyle = css("--sky-soft");
    ctx.beginPath(); ctx.ellipse(W / 2, H * 1.02, W * 0.34, H * 0.4, 0, Math.PI, 2 * Math.PI); ctx.fill();
    ctx.fillStyle = sun; ctx.strokeStyle = ink; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(W / 2, H * 0.24, Math.min(W, H) * 0.14, 0, 7); ctx.fill(); ctx.stroke();
    if (!frame) return;
    const body = A.BODY_SPACE;
    const sx = (v) => (body ? W / 2 + v * W * 0.3 : v * W), sy = (v) => (body ? H * 0.5 + v * W * 0.3 : v * H);
    ["l", "r"].forEach((k) => {
      const p = frame[k];
      if (!p) return;
      ctx.strokeStyle = ink; ctx.lineWidth = 4; ctx.lineCap = "round";
      C.HAND_BONES.forEach(([a, b]) => {
        ctx.beginPath(); ctx.moveTo(sx(p[a][0]), sy(p[a][1])); ctx.lineTo(sx(p[b][0]), sy(p[b][1])); ctx.stroke();
      });
    });
  }

  function reset() { applyFrameToModel(null); }

  // ======================= التشغيل =======================
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function lerpHand(a, b, f) {
    return a.map((p, i) => [p[0] + (b[i][0] - p[0]) * f, p[1] + (b[i][1] - p[1]) * f, p[2] + (b[i][2] - p[2]) * f]);
  }
  function frameAt(frames, pos) {
    const p = Math.max(0, Math.min(frames.length - 1, Number(pos) || 0));
    const i = Math.floor(p), f = p - i;
    const a = frames[i] || {}, b = frames[Math.min(i + 1, frames.length - 1)] || {};
    const out = {};
    ["l", "r"].forEach((k) => { out[k] = a[k] && b[k] ? lerpHand(a[k], b[k], f) : f < 0.5 ? a[k] : b[k]; });
    return out;
  }

  // clips: [{ frames, fps }]   opts: { speed, onWord(i), onDone() }
  async function play(clips, opts) {
    const o = opts || {}, speed = o.speed || 1, my = ++token;
    playing = true;
    // على الموبايل التحميل بياخد كام ثانية: نستنى الموديل يجهز الأول بدل ما الحركة تخلص قبل ظهوره!
    if (readyPromise) {
      try { await readyPromise; } catch (e) {}
      if (my !== token) return;
    }
    if (W < 4 || H < 4) resize();
    for (let ci = 0; ci < clips.length; ci++) {
      if (my !== token) return;
      const clip = clips[ci];
      if (!clip || !Array.isArray(clip.frames) || !clip.frames.length) continue;
      const n = clip.frames.length, fps = clip.fps || C.DEFAULT_FPS;
      if (o.onWord) o.onWord(ci);
      const dur = Math.max(1, ((n - 1) / fps) * 1000 / speed);
      await new Promise((res) => {
        let t0 = null;
        const step = (now) => {
          if (my !== token) return res();
          if (t0 === null) t0 = now;
          const t = Math.max(0, Math.min(1, (now - t0) / dur));
          applyFrameToModel(frameAt(clip.frames, t * (n - 1)));
          if (t < 1) requestAnimationFrame(step); else res();
        };
        requestAnimationFrame(step);
      });
      await sleep(250 / speed);
    }
    if (my === token) { playing = false; if (o.onDone) o.onDone(); }
  }

  function stop() { token++; playing = false; }

  function captureCanvas() {
    if (renderer && scene && camera && rig) {
      renderer.render(scene, camera);
      return renderer.domElement;
    }
    return canvas;
  }

  return {
    mount, attach, play, stop, reset,
    setZoom, getZoom, setYaw, getYaw,
    setModel: loadAvatarModel,
    getModel: () => curModelId,
    getModels: () => MODELS.slice(),
    getCanvas: captureCanvas,
    isPlaying: () => playing,
  };
})();
