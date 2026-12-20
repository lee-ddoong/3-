'use strict';
{
const $ = id => document.getElementById(id);
const cv = $('stage'), g = cv.getContext('2d');
const { SW, SH, CX, FLOOR, KINDS } = ART;
const KEY = 'xmas-tree-maker-v1';
const DUR = 20; // 동영상 길이(초)

/* ---------- 상태 ---------- */
let S, nid = 1, sel = null, recording = false, tab = 'tree', textColor = 0;
const undoStack = [], redoStack = [];
const clone = o => JSON.parse(JSON.stringify(o));
const rand = (a, b) => a + Math.random() * (b - a);
const DEF = { tree: 'classic', bg: 'night', top: 'star', light: 'multi', song: 'jingle' };
function fresh() {
  const s = { ...DEF, photo: null, items: [] };
  S = s;
  [['ball', 0], ['ball', 1], ['ball', 2], ['bell', 0], ['cane', 0], ['ball', 5], ['flake', 0], ['ball', 3]].forEach(([k, v]) => S.items.push(make(k, v)));
  S.items.push(make('gift', 0), make('gift', 2), make('snowman', 0));
  return s;
}
function make(k, v = 0, extra = {}) {
  const K = KINDS[k], it = { id: nid++, k, v, s: 1, ph: rand(0, 6.28), ...extra };
  Object.assign(it, place(K.cat, it));
  return it;
}
function place(cat, it) {
  const others = S.items.filter(o => KINDS[o.k].cat === cat);
  let best = null, bd = -1;
  for (let i = 0; i < 50; i++) {
    let x, y;
    if (cat === 'orn') { y = rand(350, 930); const hw = ART.treeHalf(y) * .78; x = CX + rand(-hw, hw); }
    else if (cat === 'text') { x = CX; y = rand(96, 118); }
    else { y = rand(1040, 1190); x = rand(80, SW - 80); if (Math.abs(x - CX) < 60 && y < 1080) continue; }
    const d = others.length ? Math.min(...others.map(o => Math.hypot(o.x - x, o.y - y))) : 999;
    if (d > bd) { bd = d; best = { x, y }; }
  }
  const out = { ...best };
  if (cat === 'orn') out.s = +(.78 + (best.y - 350) / 580 * .32).toFixed(2);
  if (cat === 'doll') out.s = .95;
  if (cat === 'gift') out.s = +rand(.8, 1.15).toFixed(2);
  return out;
}

/* ---------- 저장·되돌리기 ---------- */
let saveT;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }, 300);
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && Array.isArray(s.items)) return s; } catch (e) {}
  return null;
}
const snap = () => JSON.stringify(S);
function pushUndo(before) {
  if (before === snap()) return;
  undoStack.push(before); if (undoStack.length > 60) undoStack.shift();
  redoStack.length = 0; save(); syncUI();
}
function commit(fn) { const b = snap(); fn(); pushUndo(b); }
function restore(json) {
  S = JSON.parse(json); nid = Math.max(0, ...S.items.map(i => i.id)) + 1;
  if (!S.items.some(i => i.id === sel)) sel = null;
  loadPhoto(); save(); syncUI(); renderPanel();
}
$('undo').onclick = () => { if (!undoStack.length) return; redoStack.push(snap()); restore(undoStack.pop()); };
$('redo').onclick = () => { if (!redoStack.length) return; undoStack.push(snap()); restore(redoStack.pop()); };
$('reset').onclick = () => modal(`<h2>처음부터 다시 꾸밀까요?</h2><p class="note">지금 꾸민 트리는 지워져요. 되돌리기로 다시 살릴 수 있어요.</p>
  <div class="acts"><button class="pri" data-act="clear">장식 모두 지우기</button><button data-act="default">처음 모습으로</button><button data-act="close">취소</button></div>`, {
  clear: () => { commit(() => { S.items = []; sel = null; }); closeModal(); },
  default: () => { const b = snap(); const p = S.photo; fresh(); S.photo = p; sel = null; pushUndo(b); renderPanel(); closeModal(); }
});

/* ---------- 사진 ---------- */
let photoSrc = null;
function loadPhoto() {
  if (S.photo === photoSrc) return;
  photoSrc = S.photo;
  if (!S.photo) { ART.setPhoto(null); return; }
  const img = new Image(); img.onload = () => ART.setPhoto(img); img.src = S.photo;
}
$('photoIn').onchange = e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const url = URL.createObjectURL(f), img = new Image();
  img.onload = () => {
    const m = 360, sc = Math.min(1, m / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    commit(() => {
      S.photo = c.toDataURL('image/jpeg', .85); loadPhoto();
      if (!S.items.some(i => i.k === 'photo')) { const it = make('photo'); S.items.push(it); sel = it.id; }
    });
    renderPanel(); toast('사진 액자를 달았어요');
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast('이 사진은 열 수 없어요'); };
  img.src = url;
};

/* ---------- 그리기 ---------- */
function drawList() {
  const by = c => S.items.filter(i => KINDS[i.k] && KINDS[i.k].cat === c);
  return { orn: by('orn'), floor: [...by('doll'), ...by('gift')].sort((a, b) => a.y - b.y), text: by('text') };
}
function draw(t) {
  g.setTransform(1, 0, 0, 1, 0, 0);
  const bg = ART.BGS[S.bg] || ART.BGS.night;
  bg.draw(g, t);
  ART.drawTree(g, S.tree);
  ART.drawLights(g, S.light, t);
  const L = drawList();
  L.orn.forEach(it => ART.drawItem(g, it, t));
  (ART.TOPPERS[S.top] || ART.TOPPERS.star).draw(g, t);
  L.floor.forEach(it => ART.drawItem(g, it, t));
  L.text.forEach(it => ART.drawItem(g, it, t));
  if (bg.front) bg.front(g, t);
  const it = !recording && S.items.find(i => i.id === sel);
  if (it) {
    const b = ART.bounds(g, it);
    g.save(); g.setLineDash([12, 8]); g.lineDashOffset = -t * 30; g.lineWidth = 4;
    g.strokeStyle = '#fff'; ART.rrect(g, it.x - b.hw - 8, it.y - b.hh - 8, b.hw * 2 + 16, b.hh * 2 + 16, 18); g.stroke();
    g.strokeStyle = '#e23a4f'; g.lineDashOffset = -t * 30 + 10; g.stroke(); g.restore();
  }
}
function loop(now) { draw(now / 1000); requestAnimationFrame(loop); }

/* ---------- 끌기·크기 조절 ---------- */
const pts = new Map(); let drag = null, pinch = null;
function toStage(e) { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * SW, y: (e.clientY - r.top) / r.height * SH }; }
function hit(p) {
  const L = drawList(), order = [...L.orn, ...L.floor, ...L.text].reverse();
  return order.find(it => { const b = ART.bounds(g, it); return Math.abs(p.x - it.x) <= b.hw + 10 && Math.abs(p.y - it.y) <= b.hh + 10; });
}
cv.addEventListener('pointerdown', e => {
  if (recording) return;
  try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  const p = toStage(e); pts.set(e.pointerId, p);
  const it = S.items.find(i => i.id === sel);
  if (pts.size === 2 && it) {
    const [a, b] = [...pts.values()];
    pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y), s0: it.s, before: drag ? drag.before : snap() }; drag = null; return;
  }
  const h = hit(p);
  if (h) { sel = h.id; drag = { it: h, dx: p.x - h.x, dy: p.y - h.y, before: snap() }; }
  else sel = null;
  syncUI();
});
cv.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId)) return;
  const p = toStage(e); pts.set(e.pointerId, p);
  const it = S.items.find(i => i.id === sel);
  if (pinch && it && pts.size >= 2) {
    const [a, b] = [...pts.values()];
    it.s = Math.max(.4, Math.min(3, pinch.s0 * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(10, pinch.d0)));
  } else if (drag) {
    drag.it.x = Math.max(20, Math.min(SW - 20, p.x - drag.dx));
    drag.it.y = Math.max(20, Math.min(SH - 20, p.y - drag.dy));
  }
});
function up(e) {
  pts.delete(e.pointerId);
  if (pinch && pts.size < 2) { pushUndo(pinch.before); pinch = null; }
  if (drag && !pts.size) { pushUndo(drag.before); drag = null; }
}
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);

/* ---------- 선택 도구 ---------- */
function withSel(fn) { const it = S.items.find(i => i.id === sel); if (it) commit(() => fn(it)); }
$('smaller').onclick = () => withSel(it => it.s = Math.max(.4, +(it.s / 1.15).toFixed(3)));
$('bigger').onclick = () => withSel(it => it.s = Math.min(3, +(it.s * 1.15).toFixed(3)));
$('front').onclick = () => withSel(it => { S.items.splice(S.items.indexOf(it), 1); S.items.push(it); if (KINDS[it.k].cat !== 'orn') it.y += .01; });
$('dup').onclick = () => withSel(it => { const c = { ...clone(it), id: nid++, x: Math.min(SW - 40, it.x + 40), y: Math.min(SH - 40, it.y + 20), ph: rand(0, 6.28) }; S.items.push(c); sel = c.id; });
$('del').onclick = () => withSel(it => { S.items.splice(S.items.indexOf(it), 1); sel = null; });

function syncUI() {
  $('undo').disabled = !undoStack.length; $('redo').disabled = !redoStack.length;
  $('selbar').hidden = !S.items.some(i => i.id === sel);
  if (tab === 'text') syncTextTab();
}

/* ---------- 메뉴 ---------- */
const TABS = [['tree', '트리'], ['orn', '장식'], ['doll', '인형'], ['gift', '선물'], ['light', '조명'], ['top', '꼭대기'], ['bg', '배경'], ['text', '글·사진'], ['music', '음악']];
$('tabs').innerHTML = TABS.map(([id, l]) => `<button role="tab" id="tab-${id}" data-tab="${id}" aria-selected="${id === tab}">${l}</button>`).join('');
$('tabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (!b) return; tab = b.dataset.tab; [...$('tabs').children].forEach(x => x.setAttribute('aria-selected', x === b)); renderPanel(); };

function thumb(cx, cy, size, fn) {
  const c = document.createElement('canvas'); c.width = c.height = 120;
  const t = c.getContext('2d'); t.translate(60, 60); t.scale(120 / size, 120 / size); t.translate(-cx, -cy);
  try { fn(t); } catch (e) {}
  return c;
}
function grid(items) {
  const wrap = document.createElement('div'); wrap.className = 'grid';
  for (const o of items) {
    const b = document.createElement('button'); b.className = o.thumb ? 'item' : 'item txt'; b.type = 'button';
    if (o.on != null) b.setAttribute('aria-pressed', o.on);
    if (o.thumb) b.append(o.thumb);
    b.append(document.createTextNode(o.label)); b.onclick = o.click; wrap.append(b);
  }
  return wrap;
}
const itemThumb = (k, v = 0) => { const K = KINDS[k]; return thumb(0, 0, K.r * 2.5, t => K.draw(t, { k, v, ph: 0, s: 1 }, 0)); };
function add(k, v) {
  const it = make(k, v);
  commit(() => { S.items.push(it); sel = it.id; });
  if (!localStorage.getItem(KEY + '-tip')) { toast('끌어서 옮기고, 두 손가락으로 크기를 바꿔요'); try { localStorage.setItem(KEY + '-tip', '1'); } catch (e) {} }
}
function setKey(key, val) { commit(() => S[key] = val); renderPanel(); }

function renderPanel() {
  const P = $('panel'); P.innerHTML = ''; P.setAttribute('aria-labelledby', 'tab-' + tab);
  if (tab === 'tree') P.append(grid(Object.entries(ART.TREES).map(([id, T]) => ({ label: T.label, on: S.tree === id, thumb: thumb(360, 640, 820, t => ART.drawTree(t, id)), click: () => setKey('tree', id) }))));
  if (tab === 'orn') {
    const list = ART.ORN_COLORS.map((c, v) => ({ label: ART.ORN_NAMES[v] + ' 구슬', thumb: itemThumb('ball', v), click: () => add('ball', v) }));
    ['cane', 'bell', 'pine', 'bowo', 'flake'].forEach(k => list.push({ label: KINDS[k].label, thumb: itemThumb(k), click: () => add(k, 0) }));
    list.unshift({ label: '자동 5개', thumb: thumb(0, 0, 90, t => { [[-18, -12, 0], [18, -8, 2], [0, 18, 1]].forEach(([x, y, v]) => { t.save(); t.translate(x, y); t.scale(.7, .7); KINDS.ball.draw(t, { v }, 0); t.restore(); }); }), click: () => {
      const keys = ['ball', 'ball', 'ball', 'cane', 'bell', 'pine', 'bowo', 'flake'];
      commit(() => { for (let i = 0; i < 5; i++) { const k = keys[Math.floor(Math.random() * keys.length)]; S.items.push(make(k, k === 'ball' ? Math.floor(Math.random() * 6) : 0)); } sel = null; });
    } });
    P.append(grid(list));
  }
  if (tab === 'doll') P.append(grid(['santa', 'deer', 'snowman', 'bear', 'ginger', 'penguin'].map(k => ({ label: KINDS[k].label, thumb: itemThumb(k), click: () => add(k, 0) }))));
  if (tab === 'gift') P.append(grid(ART.GIFT_COLORS.map((c, v) => ({ label: '선물 ' + (v + 1), thumb: itemThumb('gift', v), click: () => add('gift', v) }))));
  if (tab === 'light') {
    const MODES = { multi: ['#ff4053', '#ffd23f', '#3d8bff', '#3fdc7c', '#ff6fcf'], warm: Array(5).fill('#ffcf5c'), cool: ['#5fb6ff', '#fff', '#5fb6ff', '#fff', '#5fb6ff'], rainbow: ['#ff4053', '#ff9a2b', '#ffd23f', '#3fdc7c', '#3d8bff'], off: Array(5).fill('#cfd4d8') };
    P.append(grid(Object.entries(ART.LIGHT_MODES).map(([id, M]) => ({ label: M.label, on: S.light === id, thumb: thumb(0, 0, 120, t => {
      t.strokeStyle = '#24402a'; t.lineWidth = 3; t.beginPath(); t.moveTo(-55, -10); t.quadraticCurveTo(0, 30, 55, -10); t.stroke();
      MODES[id].forEach((c, i) => { const u = i / 4, x = -48 + u * 96, y = -6 + Math.sin(u * Math.PI) * 14; t.fillStyle = c; t.beginPath(); t.ellipse(x, y + 10, 7, 11, 0, 0, 7); t.fill(); });
    }), click: () => setKey('light', id) }))));
  }
  if (tab === 'top') P.append(grid(Object.entries(ART.TOPPERS).map(([id, T]) => ({ label: T.label, on: S.top === id, thumb: thumb(360, 268, 190, t => T.draw(t, 0)), click: () => setKey('top', id) }))));
  if (tab === 'bg') P.append(grid(Object.entries(ART.BGS).map(([id, B]) => ({ label: B.label, on: S.bg === id, thumb: thumb(360, 640, 1280, t => { t.beginPath(); t.rect(0, 0, SW, SH); t.clip(); B.draw(t, 0); }), click: () => setKey('bg', id) }))));
  if (tab === 'text') renderTextTab(P);
  if (tab === 'music') {
    P.append(grid(Object.entries(MUSIC.SONGS).map(([id, M]) => ({ label: M.label, on: S.song === id, click: () => { setKey('song', id); if (id !== 'none') { MUSIC.play(id, 10); toast('미리듣기 10초'); } else MUSIC.stop(); } }))));
    const n = document.createElement('p'); n.className = 'note';
    n.textContent = '오래되어 저작권이 끝난 캐럴을 앱이 직접 오르골 소리로 연주해요. 고른 노래가 동영상에 들어가요.';
    const st = document.createElement('button'); st.textContent = '미리듣기 멈추기'; st.onclick = () => MUSIC.stop(); st.style.marginTop = '8px';
    P.append(st, n);
  }
}
function renderTextTab(P) {
  P.innerHTML = `<div class="row"><textarea id="txt" maxlength="40" placeholder="예: 메리 크리스마스!" aria-label="넣을 글"></textarea></div>
    <div class="row" id="sws">${ART.TEXT_COLORS.map((c, i) => `<button class="sw" data-c="${i}" style="background:${c}" aria-label="글자 색 ${i + 1}"></button>`).join('')}</div>
    <div class="row"><button class="pri" id="addTxt">글 넣기</button><button id="editTxt" hidden>선택한 글 바꾸기</button></div>
    <div class="row"><button id="pickPhoto">${S.photo ? '다른 사진 고르기' : '사진 고르기'}</button>${S.photo ? '<button id="morePhoto">사진 액자 하나 더</button>' : ''}</div>
    <p class="note">사진은 이 휴대폰 안에서만 쓰이고 어디에도 올라가지 않아요. 글은 두 줄까지 쓸 수 있어요.</p>`;
  const txt = $('txt');
  $('addTxt').onclick = () => {
    const v = txt.value.trim().split('\n').slice(0, 2).join('\n'); if (!v) { txt.focus(); return; }
    const it = make('text', textColor, { text: v }); commit(() => { S.items.push(it); sel = it.id; }); txt.value = '';
  };
  $('editTxt').onclick = () => withSel(it => { if (it.k === 'text' && txt.value.trim()) it.text = txt.value.trim().split('\n').slice(0, 2).join('\n'); });
  $('sws').onclick = e => {
    const b = e.target.closest('[data-c]'); if (!b) return; textColor = +b.dataset.c;
    const it = S.items.find(i => i.id === sel); if (it && it.k === 'text') commit(() => it.v = textColor);
    syncTextTab();
  };
  $('pickPhoto').onclick = () => $('photoIn').click();
  if ($('morePhoto')) $('morePhoto').onclick = () => add('photo', 0);
  syncTextTab(true);
}
function syncTextTab(first) {
  const it = S.items.find(i => i.id === sel), isT = it && it.k === 'text';
  if (!$('editTxt')) return;
  $('editTxt').hidden = !isT;
  if (isT) { textColor = it.v; if (first || document.activeElement !== $('txt')) $('txt').value = it.text; }
  [...$('sws').children].forEach(b => b.setAttribute('aria-pressed', +b.dataset.c === textColor));
}

/* ---------- 알림·창 ---------- */
let toastT;
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200); }
let acts = {};
function modal(html, a = {}) { $('box').innerHTML = html; acts = a; $('modal').hidden = false; }
function closeModal() { $('modal').hidden = true; $('box').innerHTML = ''; if (videoURL) { URL.revokeObjectURL(videoURL); videoURL = null; } }
$('box').onclick = e => { const b = e.target.closest('[data-act]'); if (!b) return; if (b.dataset.act === 'close') return closeModal(); acts[b.dataset.act] && acts[b.dataset.act](); };

/* ---------- 동영상 만들기 ---------- */
let videoURL = null;
const TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
function savePNG() {
  sel = null; syncUI(); draw(performance.now() / 1000);
  cv.toBlob(b => { if (!b) return; downloadBlob(b, 'my-christmas-tree.png'); }, 'image/png');
}
function downloadBlob(blob, name) {
  const u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
$('make').onclick = () => {
  if (recording) return;
  MUSIC.stop(); sel = null; syncUI();
  if (!(window.MediaRecorder && cv.captureStream)) {
    modal(`<h2>이 휴대폰에서는 동영상을 만들 수 없어요</h2><p class="note">브라우저가 오래되었거나 녹화를 지원하지 않아요. 최신 Chrome이나 Safari에서 열어 보세요. 대신 사진으로 저장할 수 있어요.</p>
      <div class="acts"><button class="pri" data-act="png">사진(PNG)으로 저장</button><button data-act="close">닫기</button></div>`, { png: savePNG });
    return;
  }
  MUSIC.init();
  const type = TYPES.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
  const vs = cv.captureStream(30), tracks = [...vs.getVideoTracks()];
  const as = S.song !== 'none' && MUSIC.stream(); if (as) tracks.push(...as.getAudioTracks());
  let rec;
  try { rec = new MediaRecorder(new MediaStream(tracks), type ? { mimeType: type, videoBitsPerSecond: 5e6 } : {}); }
  catch (e) { try { rec = new MediaRecorder(new MediaStream(tracks)); } catch (e2) { toast('녹화를 시작할 수 없어요'); return; } }
  const chunks = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  recording = true;
  modal(`<h2>동영상을 만들고 있어요</h2><p class="note">${DUR}초 동안 트리를 녹화해요. 화면을 끄지 말고 기다려 주세요.</p><div class="bar"><i id="prog"></i></div><p id="secs">0 / ${DUR}초</p>`);
  const t0 = performance.now();
  const tick = setInterval(() => { const s = Math.min(DUR, (performance.now() - t0) / 1000); if ($('prog')) { $('prog').style.width = s / DUR * 100 + '%'; $('secs').textContent = Math.floor(s) + ' / ' + DUR + '초'; } }, 200);
  rec.onstop = () => {
    clearInterval(tick); recording = false; vs.getTracks().forEach(t => t.stop());
    const mt = (rec.mimeType || type || 'video/webm').split(';')[0];
    const blob = new Blob(chunks, { type: mt });
    if (!blob.size) { modal(`<h2>녹화가 비어 있어요</h2><p class="note">다시 한 번 눌러 주세요.</p><div class="acts"><button data-act="close">닫기</button></div>`); return; }
    showResult(blob, mt);
  };
  rec.start(500);
  if (S.song !== 'none') MUSIC.play(S.song, DUR);
  setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, DUR * 1000 + 200);
};
function showResult(blob, mt) {
  const ext = mt.includes('mp4') ? 'mp4' : 'webm', name = 'my-christmas-tree.' + ext;
  const file = new File([blob], name, { type: mt });
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [file] }));
  videoURL = URL.createObjectURL(blob);
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  modal(`<h2>완성! 메리 크리스마스</h2><video src="${videoURL}" controls playsinline loop></video>
    <div class="acts">
      ${canShare ? '<button class="pri" data-act="share">공유하기</button>' : ''}
      <button ${canShare ? '' : 'class="pri"'} data-act="dl">휴대폰에 저장</button>
      <button data-act="png">사진(PNG)으로도 저장</button>
      <button data-act="close">닫기</button>
    </div>
    <p class="note">${ios && canShare ? '아이폰은 공유하기에서 \u2018동영상 저장\u2019을 누르면 사진 앱에 들어가요.' : ext === 'webm' ? '안드로이드에서는 WebM 동영상으로 저장돼요. 카카오톡으로 보낼 수 있어요.' : ''}</p>`, {
    share: async () => { try { await navigator.share({ files: [file], title: '나만의 크리스마스 트리' }); } catch (e) {} },
    dl: () => downloadBlob(blob, name),
    png: savePNG
  });
}

/* ---------- 화면 맞춤 ---------- */
function fit() {
  const w = $('wrap'), W = w.clientWidth - 16, H = w.clientHeight - 6;
  const h = Math.max(50, Math.min(H, W * 16 / 9));
  cv.style.height = h + 'px'; cv.style.width = h * 9 / 16 + 'px';
}
const fitObs = new ResizeObserver(fit); fitObs.observe($('wrap'));

/* ---------- 시작 ---------- */
function start() {
  S = load() || fresh();
  nid = Math.max(0, ...S.items.map(i => i.id)) + 1;
  for (const k of ['tree', 'bg', 'top', 'light', 'song']) if (!({ tree: ART.TREES, bg: ART.BGS, top: ART.TOPPERS, light: ART.LIGHT_MODES, song: MUSIC.SONGS })[k][S[k]]) S[k] = DEF[k];
  S.items = S.items.filter(i => KINDS[i.k]);
  loadPhoto(); save(); syncUI(); renderPanel();
  requestAnimationFrame(loop);
  if (document.fonts && document.fonts.load) document.fonts.load('56px Jua').then(renderPanel).catch(() => {});
}
start();
}
