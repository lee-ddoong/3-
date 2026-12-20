// 9×9 큐브 3D — 휴대폰 터치 조작에 맞춘 큐브 퍼즐
// 빌드: npx esbuild cube/src/main.js --bundle --minify --format=iife --target=es2020 --outfile=cube/game.js (three 0.187)
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, BoxGeometry, PlaneGeometry,
  MeshStandardMaterial, MeshBasicMaterial, CanvasTexture, Color, Vector3, Vector2,
  Quaternion, Matrix4, Raycaster, HemisphereLight, DirectionalLight, SRGBColorSpace,
  BufferAttribute, DoubleSide,
} from 'three';

const $ = (s) => document.querySelector(s);
const HALF = Math.PI / 2;
const AXES = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
// 면 순서는 BoxGeometry와 같음: +x(R) -x(L) +y(U) -y(D) +z(F) -z(B)
const FACE_COLORS = [0xd0213d, 0xff7a00, 0xf5f5f5, 0xffd500, 0x00a35c, 0x0a5bd0];
const FACE_NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const STORE = 'cube3d.v1';
const SETTINGS = 'cube3d.settings';
const RECORDS = 'cube3d.records';
const MIN_N = 2, MAX_N = 9;

/* ---------------- 설정·기록 ---------------- */
const settings = Object.assign({ sound: true, vib: true, hi: true, helped: false },
  readJSON(SETTINGS) || {});
function saveSettings() { writeJSON(SETTINGS, settings); }
function readJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 공간 없음 */ } }

/* ---------------- 렌더러 ---------------- */
const stage = $('#stage');
let renderer;
try {
  renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch {
  $('#err').hidden = false;
  throw new Error('WebGL unavailable');
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = SRGBColorSpace;
renderer.setClearColor(0x000000, 0);
stage.prepend(renderer.domElement);
const canvas = renderer.domElement;

const scene = new Scene();
const camera = new PerspectiveCamera(32, 1, 0.1, 300);
scene.add(new HemisphereLight(0xffffff, 0x3a3f55, 2.0));
const sun = new DirectionalLight(0xffffff, 1.5); sun.position.set(4, 7, 8); scene.add(sun);
const fill = new DirectionalLight(0xffffff, 0.45); fill.position.set(-6, -3, 4); scene.add(fill);

const root = new Group(); scene.add(root);
const pivot = new Group(); root.add(pivot);

function stickerTexture() {
  const s = 256, c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
  const m = 16, r = 42, w = s - m * 2;
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(m + r, m); g.arcTo(m + w, m, m + w, m + w, r); g.arcTo(m + w, m + w, m, m + w, r);
  g.arcTo(m, m + w, m, m, r); g.arcTo(m, m, m + w, m, r); g.closePath(); g.fill();
  // 스티커 윗부분의 은은한 광택
  const grad = g.createLinearGradient(0, m, 0, m + w);
  grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,.10)');
  g.fillStyle = grad; g.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return t;
}
const stickerMap = stickerTexture();
const cubieMat = new MeshStandardMaterial({ vertexColors: true, map: stickerMap, roughness: 0.4, metalness: 0 });
const hiMat = new MeshStandardMaterial({ vertexColors: true, map: stickerMap, roughness: 0.4, metalness: 0, emissive: 0x262626 });
const plateMat = new MeshBasicMaterial({ color: 0x050505, side: DoubleSide });
const plateGeo = new PlaneGeometry(1, 1);
const plates = [new Mesh(plateGeo, plateMat), new Mesh(plateGeo, plateMat)];
plates.forEach((p) => { p.visible = false; root.add(p); });

/* ---------------- 큐브 만들기 ---------------- */
let N = 9, off = 4, cubies = [];
const BLACK = new Color(0x000000);

function build(n) {
  for (const c of cubies) { c.removeFromParent(); c.geometry.dispose(); }
  cubies = [];
  N = n; off = (n - 1) / 2;
  const size = 0.965;
  for (let x = 0; x < n; x++) for (let y = 0; y < n; y++) for (let z = 0; z < n; z++) {
    const outer = [x === n - 1, x === 0, y === n - 1, y === 0, z === n - 1, z === 0];
    if (!outer.includes(true)) continue; // 안쪽 조각은 보이지 않으므로 만들지 않음
    const geo = new BoxGeometry(size, size, size);
    const col = new Float32Array(24 * 3);
    const stickers = [];
    for (let f = 0; f < 6; f++) {
      const c = outer[f] ? new Color(FACE_COLORS[f]) : BLACK;
      for (let v = 0; v < 4; v++) col.set([c.r, c.g, c.b], (f * 4 + v) * 3);
      if (outer[f]) stickers.push({ n: new Vector3(...FACE_NORMALS[f]), c: f });
    }
    geo.setAttribute('color', new BufferAttribute(col, 3));
    const m = new Mesh(geo, cubieMat);
    m.position.set(x - off, y - off, z - off);
    m.userData.stickers = stickers;
    root.add(m);
    cubies.push(m);
  }
  plates.forEach((p) => { p.scale.set(n - 2, n - 2, 1); });
  fitCamera();
  kick();
}

const idx = (v) => Math.round(v + off);
const _m4 = new Matrix4();
function snap(c) {
  c.position.set(idx(c.position.x) - off, idx(c.position.y) - off, idx(c.position.z) - off);
  _m4.makeRotationFromQuaternion(c.quaternion);
  const e = _m4.elements;
  for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) e[i] = Math.round(e[i]);
  c.quaternion.setFromRotationMatrix(_m4).normalize();
}
const layerOf = (a, l) => cubies.filter((c) => idx(c.position.getComponent(a)) === l);

const _q = new Quaternion();
function applyInstant(m) {
  _q.setFromAxisAngle(AXES[m.a], m.q * HALF);
  for (const c of layerOf(m.a, m.l)) {
    c.position.applyQuaternion(_q);
    c.quaternion.premultiply(_q);
    snap(c);
  }
}

function isSolved() {
  const face = {}; const v = new Vector3();
  for (const c of cubies) {
    for (const s of c.userData.stickers) {
      v.copy(s.n).applyQuaternion(c.quaternion);
      const k = Math.round(v.x) + 1 + (Math.round(v.y) + 1) * 3 + (Math.round(v.z) + 1) * 9;
      if (face[k] === undefined) face[k] = s.c; else if (face[k] !== s.c) return false;
    }
  }
  return true;
}

/* ---------------- 줄 돌리기 (애니메이션) ---------------- */
let turn = null;   // { a, l, cs, angle }
let tween = null;  // { from, to, start, dur, done }

function showPlates(a, l) {
  if (N < 3) return;
  // 돌아가는 줄과 이웃한 줄 사이의 빈 속을 검은 판으로 가림
  [l - 0.5, l + 0.5].forEach((b, i) => {
    const p = plates[i];
    p.visible = b >= 0.5 && b <= N - 1.5;
    p.position.set(0, 0, 0);
    p.position.setComponent(a, b - off);
    p.quaternion.setFromUnitVectors(AXES[2], AXES[a]);
  });
}
function hidePlates() { plates.forEach((p) => { p.visible = false; }); }

function beginTurn(a, l) {
  pivot.quaternion.identity();
  root.updateMatrixWorld(true);
  const cs = layerOf(a, l);
  for (const c of cs) { pivot.attach(c); if (settings.hi) c.material = hiMat; }
  showPlates(a, l);
  turn = { a, l, cs, angle: 0 };
}
function setTurnAngle(ang) {
  turn.angle = ang;
  pivot.quaternion.setFromAxisAngle(AXES[turn.a], ang);
  kick();
}
function endTurn() {
  pivot.updateMatrixWorld(true);
  for (const c of turn.cs) { root.attach(c); c.material = cubieMat; snap(c); }
  pivot.quaternion.identity();
  hidePlates();
  const t = turn; turn = null; kick();
  return t;
}
function animateTurn(to, dur, done) {
  tween = { from: turn.angle, to, start: performance.now(), dur, done };
  kick();
}
function stepTween(now) {
  const t = Math.min(1, (now - tween.start) / tween.dur);
  const e = 1 - Math.pow(1 - t, 3);
  setTurnAngle(tween.from + (tween.to - tween.from) * e);
  if (t >= 1) { const d = tween.done; tween = null; d(); }
}
function finishTween() {
  if (!tween) return;
  const tw = tween; tween = null;
  setTurnAngle(tw.to); tw.done();
}
const normQ = (q) => { const r = ((q % 4) + 4) % 4; return r === 3 ? -1 : r; };

/* ---------------- 게임 상태 ---------------- */
const state = {
  scramble: [], history: [], elapsed: 0, running: false, startAt: 0,
  scrambled: false, solved: false, zoom: 1,
};
let pan = new Vector2();

const encMove = (m) => 'xyz'[m.a] + m.l.toString(36) + ({ 1: '+', '-1': '-', 2: '2' })[m.q];
const encMoves = (ms) => ms.map(encMove).join('');
function decMoves(s) {
  const out = [];
  for (let i = 0; i + 2 < s.length; i += 3) {
    out.push({ a: 'xyz'.indexOf(s[i]), l: parseInt(s[i + 1], 36), q: s[i + 2] === '+' ? 1 : s[i + 2] === '-' ? -1 : 2 });
  }
  return out;
}

function save() {
  writeJSON(STORE, {
    n: N, s: encMoves(state.scramble), h: encMoves(state.history),
    e: elapsedNow(), sc: state.scrambled, so: state.solved,
    v: root.quaternion.toArray(), z: state.zoom,
  });
}
let saveTimer = 0;
function saveSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(save, 400); }

function restore() {
  const d = readJSON(STORE);
  if (!d || !(d.n >= MIN_N && d.n <= MAX_N)) return false;
  try {
    build(d.n);
    state.scramble = decMoves(d.s || '');
    state.history = decMoves(d.h || '');
    for (const m of state.scramble) applyInstant(m);
    for (const m of state.history) applyInstant(m);
    state.elapsed = d.e || 0; state.running = false;
    state.scrambled = !!d.sc; state.solved = !!d.so;
    if (Array.isArray(d.v)) root.quaternion.fromArray(d.v).normalize();
    state.zoom = d.z || 1;
    fitCamera();
    return true;
  } catch { return false; }
}

function newGame(n, scramble) {
  finishTween();
  build(n);
  state.scramble = []; state.history = [];
  state.elapsed = 0; state.running = false; state.solved = false; state.scrambled = false;
  if (scramble) {
    state.scramble = makeScramble(n);
    for (const m of state.scramble) applyInstant(m);
    state.scrambled = true;
  }
  updateHud(); save(); kick();
}

function makeScramble(n) {
  const len = n === 2 ? 12 : n === 3 ? 25 : n * 15;
  const out = []; let prev = null;
  while (out.length < len) {
    const m = { a: (Math.random() * 3) | 0, l: (Math.random() * n) | 0, q: [1, -1, 2][(Math.random() * 3) | 0] };
    if (prev && prev.a === m.a && prev.l === m.l) continue;
    // 맞은편 바깥줄과 같은 축 회전만 반복되지 않도록
    out.push(m); prev = m;
  }
  return out;
}

function elapsedNow() { return state.elapsed + (state.running ? performance.now() - state.startAt : 0); }
function pauseTimer() {
  if (!state.running) return;
  state.elapsed = elapsedNow(); state.running = false; updateHud();
}

function userMove(m, fromUndo) {
  if (!fromUndo) state.history.push(m);
  if (state.scrambled && !state.solved && !state.running) {
    state.running = true; state.startAt = performance.now();
  }
  feedback();
  if (state.scrambled && !state.solved && isSolved()) win();
  updateHud(); saveSoon();
}

function undo() {
  finishTween();
  if (turn || !state.history.length) return;
  const m = state.history.pop();
  beginTurn(m.a, m.l);
  animateTurn(-m.q * HALF, 120 + 60 * Math.abs(m.q), () => { endTurn(); userMove(m, true); });
}

/* ---------------- 화면 표시 ---------------- */
function fmt(ms) {
  const t = Math.floor(ms / 100), d = t % 10, s = Math.floor(t / 10) % 60, mnt = Math.floor(t / 600) % 60, h = Math.floor(t / 36000);
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(mnt).padStart(2, '0')}:${ss}` : `${mnt}:${ss}.${d}`;
}
function updateHud() {
  $('#timer').textContent = fmt(elapsedNow());
  const paused = state.scrambled && !state.solved && !state.running && state.history.length > 0;
  $('#timer').classList.toggle('paused', paused || !state.scrambled);
  $('#timerLabel').textContent = !state.scrambled ? '연습 모드' : state.solved ? '완성' : paused ? '일시정지' : state.running ? '시간' : '첫 회전 시 시작';
  $('#moves').textContent = state.history.length;
  $('#sizeBtn').firstChild.textContent = `${N}×${N}`;
  $('#undoBtn').disabled = state.history.length === 0;
}
setInterval(() => { if (state.running) updateHud(); }, 100);

let hintTimer = 0;
function hint(text, ms = 2200) {
  const h = $('#hint'); h.textContent = text; h.classList.add('show');
  clearTimeout(hintTimer); hintTimer = setTimeout(() => h.classList.remove('show'), ms);
}
let toastTimer = 0;
function toast(text) {
  const t = $('#toast'); t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------------- 소리·진동 ---------------- */
let actx = null;
function unlockAudio() {
  if (!settings.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') actx.resume();
  } catch { actx = null; }
}
function feedback() {
  if (settings.vib && navigator.vibrate) { try { navigator.vibrate(10); } catch { /* 무시 */ } }
  if (!settings.sound || !actx) return;
  const sr = actx.sampleRate, len = Math.floor(sr * 0.04);
  const b = actx.createBuffer(1, len, sr), d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 5);
  const s = actx.createBufferSource(); s.buffer = b;
  const f = actx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400 + Math.random() * 600; f.Q.value = 1.2;
  const g = actx.createGain(); g.gain.value = 0.7;
  s.connect(f).connect(g).connect(actx.destination); s.start();
}

/* ---------------- 카메라 ---------------- */
let vw = 1, vh = 1;
function fitCamera() {
  camera.aspect = vw / vh;
  const f = (camera.fov * Math.PI) / 360;
  const fh = Math.atan(Math.tan(f) * camera.aspect);
  const r = N * 0.78; // 어떤 방향으로 돌려도 화면 안에 들어오는 크기
  const dist = r / Math.sin(Math.min(f, fh));
  camera.position.set(pan.x, pan.y, dist / state.zoom);
  camera.near = 0.1; camera.far = dist * 4;
  camera.updateProjectionMatrix();
  kick();
}
function defaultView() {
  const qx = new Quaternion().setFromAxisAngle(AXES[0], 0.52);
  const qy = new Quaternion().setFromAxisAngle(AXES[1], -0.72);
  root.quaternion.copy(qx).multiply(qy);
  state.zoom = 1; pan.set(0, 0);
  fitCamera();
}
function unitsPerPx() {
  return (2 * camera.position.z * Math.tan((camera.fov * Math.PI) / 360)) / vh;
}

new ResizeObserver(() => {
  const r = stage.getBoundingClientRect();
  vw = Math.max(1, r.width); vh = Math.max(1, r.height);
  renderer.setSize(vw, vh, false);
  fitCamera();
}).observe(stage);

/* ---------------- 그리기 (필요할 때만) ---------------- */
let raf = 0;
function kick() { if (!raf) raf = requestAnimationFrame(frame); }
function frame(now) {
  raf = 0;
  if (tween) stepTween(now);
  renderer.render(scene, camera);
  if (tween) kick();
}

/* ---------------- 터치 ---------------- */
const ray = new Raycaster();
const ndc = new Vector2();
let viewLock = false;

function pick(x, y) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(cubies, false)[0];
  if (!hit) return null;
  const n = hit.face.normal.clone().applyQuaternion(hit.object.quaternion);
  const ax = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
  const fa = ax.indexOf(Math.max(...ax));
  const fs = Math.sign(n.getComponent(fa));
  const c = hit.object;
  if (idx(c.position.getComponent(fa)) !== (fs > 0 ? N - 1 : 0)) return { inner: true };
  return { c, fa, fs, p: root.worldToLocal(hit.point.clone()) };
}

function toScreen(localP) {
  const w = root.localToWorld(localP.clone()).project(camera);
  return new Vector2(((w.x + 1) / 2) * vw, ((1 - w.y) / 2) * vh);
}

function chooseTurn(info, dx, dy) {
  const dl = Math.hypot(dx, dy);
  let best = null;
  for (let ti = 0; ti < 3; ti++) {
    if (ti === info.fa) continue;
    const s0 = toScreen(info.p);
    const s1 = toScreen(info.p.clone().add(AXES[ti]));
    const v = s1.sub(s0); const len = v.length();
    if (len < 1e-3) continue;
    const score = Math.abs((dx * v.x + dy * v.y) / (len * dl));
    if (!best || score > best.score) best = { ti, dir: v.divideScalar(len), len, score };
  }
  if (!best) return null;
  const nrm = AXES[info.fa].clone().multiplyScalar(info.fs);
  const a = new Vector3().crossVectors(nrm, AXES[best.ti]); // 이 축으로 +θ 돌리면 닿은 점이 +t 쪽으로 감
  const ab = [Math.abs(a.x), Math.abs(a.y), Math.abs(a.z)];
  const ai = ab.indexOf(Math.max(...ab));
  return { a: ai, sign: Math.sign(a.getComponent(ai)), l: idx(info.c.position.getComponent(ai)), dir: best.dir, pxPerUnit: best.len };
}

const ptrs = new Map();
let mode = null;      // pending | turn | orbit | pinch | wait
let start = null, last = null, pend = null, sel = null, turnPtr = -1, samples = [];
let pinch0 = null;

function rotateView(dx, dy) {
  const k = 3.2 / Math.min(vw, vh);
  const qy = new Quaternion().setFromAxisAngle(AXES[1], dx * k);
  const qx = new Quaternion().setFromAxisAngle(AXES[0], dy * k);
  root.quaternion.premultiply(qy).premultiply(qx).normalize();
  kick(); saveSoon();
}

function pinchInfo() {
  const [a, b] = [...ptrs.values()];
  return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
}

canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  try { canvas.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 1) {
    finishTween();
    start = { x: e.clientX, y: e.clientY }; last = { ...start };
    const info = viewLock ? null : pick(e.clientX, e.clientY);
    if (info && !info.inner) { mode = 'pending'; pend = info; } else mode = 'orbit';
  } else if (ptrs.size === 2 && mode !== 'turn') {
    mode = 'pinch';
    const p = pinchInfo();
    pinch0 = { ...p, zoom: state.zoom, pan: pan.clone() };
  }
});

canvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId);
  if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (mode === 'pending') {
    const dx = p.x - start.x, dy = p.y - start.y;
    if (Math.hypot(dx, dy) < 9) return;
    sel = chooseTurn(pend, dx, dy);
    if (!sel) { mode = 'orbit'; return; }
    beginTurn(sel.a, sel.l);
    mode = 'turn'; turnPtr = e.pointerId; samples = [];
  }
  if (mode === 'turn' && e.pointerId === turnPtr) {
    const dx = p.x - start.x, dy = p.y - start.y;
    const units = (dx * sel.dir.x + dy * sel.dir.y) / sel.pxPerUnit;
    const ang = sel.sign * units * 1.3 / (N / 2); // 스티커를 붙잡고 끄는 느낌 (휴대폰 화면에 맞게 조금 가볍게)
    setTurnAngle(ang);
    const now = performance.now();
    samples.push({ t: now, a: ang });
    while (samples.length > 2 && now - samples[0].t > 90) samples.shift();
  } else if (mode === 'orbit') {
    rotateView(p.x - last.x, p.y - last.y);
    last = { x: p.x, y: p.y };
  } else if (mode === 'pinch' && ptrs.size >= 2) {
    const q = pinchInfo();
    state.zoom = Math.min(4, Math.max(0.6, pinch0.zoom * (q.d / Math.max(20, pinch0.d))));
    fitCamera();
    const u = unitsPerPx();
    const lim = N * 0.6;
    pan.set(
      Math.max(-lim, Math.min(lim, pinch0.pan.x - (q.mx - pinch0.mx) * u)),
      Math.max(-lim, Math.min(lim, pinch0.pan.y + (q.my - pinch0.my) * u)),
    );
    fitCamera(); saveSoon();
  }
});

function pointerEnd(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (mode === 'turn' && e.pointerId === turnPtr) {
    let vel = 0;
    const now = performance.now();
    if (samples.length > 1 && now - samples[samples.length - 1].t < 60) {
      const a = samples[0], b = samples[samples.length - 1];
      vel = (b.a - a.a) / Math.max(1, b.t - a.t) * 1000; // rad/s
    }
    const cur = turn.angle;
    const qf = cur / HALF + Math.max(-0.45, Math.min(0.45, vel * 0.06));
    // 45°가 아니라 약 36°만 넘겨도 다음 칸으로 넘어감
    const q = Math.sign(qf) * Math.floor(Math.abs(qf) + 0.6);
    const dur = 70 + 150 * Math.min(1, Math.abs(q * HALF - cur) / HALF);
    const t = turn;
    animateTurn(q * HALF, dur, () => {
      endTurn();
      const nq = normQ(q);
      if (nq) userMove({ a: t.a, l: t.l, q: nq });
    });
    mode = ptrs.size ? 'wait' : null;
  } else if (mode === 'pinch') {
    mode = ptrs.size ? 'wait' : null;
  } else if (!ptrs.size) {
    if (mode === 'pending' && viewLock === false) hint('밀어서 줄을 돌려요 · 바깥을 밀면 전체 회전');
    mode = null;
  }
  if (!ptrs.size) mode = null;
}
canvas.addEventListener('pointerup', pointerEnd);
canvas.addEventListener('pointercancel', pointerEnd);
canvas.addEventListener('lostpointercapture', pointerEnd);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

// 마우스 휠 확대 (컴퓨터에서 열었을 때)
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  state.zoom = Math.min(4, Math.max(0.6, state.zoom * Math.exp(-e.deltaY * 0.0015)));
  fitCamera(); saveSoon();
}, { passive: false });

/* ---------------- 버튼 ---------------- */
// 브라우저 기본 confirm 대신 쓰는 페이지 안 확인 창
function ask(text) {
  const d = $('#ask');
  $('#askText').textContent = text;
  return new Promise((res) => {
    const done = (v) => { d.close(); res(v); };
    $('#askYes').onclick = () => done(true);
    $('#askNo').onclick = () => done(false);
    d.oncancel = () => res(false);
    d.showModal();
  });
}
function inProgress() { return state.scrambled && !state.solved && state.history.length > 0; }

$('#scrambleBtn').onclick = async () => {
  if (inProgress() && !(await ask('지금 맞추던 큐브를 버리고 새로 섞을까요?'))) return;
  newGame(N, true);
  toast('섞었어요! 첫 회전부터 시간이 흘러요');
};
$('#undoBtn').onclick = () => { unlockAudio(); undo(); };
$('#lockBtn').onclick = () => {
  viewLock = !viewLock;
  $('#lockBtn').setAttribute('aria-pressed', String(viewLock));
  $('#lockBadge').hidden = !viewLock;
};
$('#viewBtn').onclick = () => { defaultView(); saveSoon(); };

const menu = $('#menu');
function renderMenu() {
  const box = $('#sizes'); box.innerHTML = '';
  for (let n = MIN_N; n <= MAX_N; n++) {
    const b = document.createElement('button');
    b.textContent = `${n}×${n}`;
    b.setAttribute('aria-current', String(n === N));
    b.onclick = async () => {
      if (n === N) { menu.close(); return; }
      if (inProgress() && !(await ask(`맞추던 큐브를 버리고 ${n}×${n}로 바꿀까요?`))) return;
      newGame(n, false); defaultView(); menu.close();
      toast(`${n}×${n} 큐브 · '섞기'를 누르면 시작해요`);
    };
    box.appendChild(b);
  }
  const rec = readJSON(RECORDS) || {};
  const ul = $('#records'); ul.innerHTML = '';
  for (let n = MIN_N; n <= MAX_N; n++) {
    const li = document.createElement('li');
    li.textContent = `${n}×${n}  ${rec[n] ? `${fmt(rec[n].t)} · ${rec[n].m}회` : '—'}`;
    ul.appendChild(li);
  }
  $('#soundChk').checked = settings.sound;
  $('#vibChk').checked = settings.vib;
  $('#hiChk').checked = settings.hi;
}
$('#menuBtn').onclick = $('#sizeBtn').onclick = () => { renderMenu(); menu.showModal(); };
$('#menuClose').onclick = () => menu.close();
$('#soundChk').onchange = (e) => { settings.sound = e.target.checked; saveSettings(); unlockAudio(); };
$('#vibChk').onchange = (e) => { settings.vib = e.target.checked; saveSettings(); };
$('#hiChk').onchange = (e) => { settings.hi = e.target.checked; saveSettings(); };
$('#resetBtn').onclick = async () => {
  if (inProgress() && !(await ask('맞추던 큐브를 버리고 맞춰진 상태로 되돌릴까요?'))) return;
  newGame(N, false); menu.close();
};

const help = $('#help');
$('#helpBtn').onclick = () => help.showModal();
$('#helpClose').onclick = () => { help.close(); settings.helped = true; saveSettings(); };

const winDlg = $('#win');
function win() {
  state.elapsed = elapsedNow(); state.running = false; state.solved = true;
  const t = state.elapsed, m = state.history.length;
  const rec = readJSON(RECORDS) || {};
  const prev = rec[N];
  let best = '';
  if (!prev || t < prev.t) { rec[N] = { t, m }; writeJSON(RECORDS, rec); best = prev ? `🏆 ${N}×${N} 최고 기록 경신! (이전 ${fmt(prev.t)})` : `🏆 ${N}×${N} 첫 기록이에요!`; }
  else best = `${N}×${N} 최고 기록 ${fmt(prev.t)}`;
  $('#winTime').textContent = fmt(t);
  $('#winMoves').textContent = m;
  $('#winBest').textContent = best;
  save();
  setTimeout(() => winDlg.showModal(), 350);
}
$('#winAgain').onclick = () => { winDlg.close(); newGame(N, true); toast('섞었어요! 첫 회전부터 시간이 흘러요'); };
$('#winClose').onclick = () => winDlg.close();

/* ---------------- 앱 생명주기 ---------------- */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { finishTween(); pauseTimer(); save(); }
});
window.addEventListener('pagehide', () => { pauseTimer(); save(); });

/* ---------------- 시작 ---------------- */
if (!restore()) { newGame(9, false); defaultView(); }
updateHud();
kick();
if (!settings.helped) help.showModal();

// 자동 검사용 훅
window.__cube = { get state() { return state; }, get N() { return N; }, isSolved, applyInstant, undo, cubies: () => cubies, root, camera, newGame };
