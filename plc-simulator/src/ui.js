'use strict';
/* =====================================================================
 * ui.js — 화면 구성 (① 하드웨어 ② Ladder 편집기 ③ 공정 ④ 모니터·진단)
 * ===================================================================== */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CW = 66, CWO = 140, CH = 58, WY = 40, MX = CW / 2, MO = CWO / 2;
const store = {
  get(k, d) { try { const v = localStorage.getItem('plcsim.v1.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('plcsim.v1.' + k, JSON.stringify(v)); } catch (e) { /* 저장 공간 없음 */ } }
};
const cmpSym = op => ({ '=': '=', '<>': '≠', '>': '>', '>=': '≥', '<': '<', '<=': '≤' }[op] || op);
const fmtT = t => { const m = Math.floor(t / 60), s = t - m * 60; return `${pad(m, 2)}:${s.toFixed(1).padStart(4, '0')}`; };

const App = {
  mission: null, prog: null, userVars: [], vars: null, sim: null,
  paused: false, speed: 1, scanMs: 10, cursor: { ri: 0, r: 0, c: 0 }, tool: 'select',
  undo: [], redo: [], tab: 'mission', watch: [], hintShown: 0, diag: null, lastGrade: null,
  ilDirty: false, cellEls: [], vlEls: [], trendOn: null, trendWin: 60
};

function toast(msg, ms) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._h); toast._h = setTimeout(() => t.classList.remove('show'), ms || 2200);
}

/* =====================================================================
 * 모달
 * ===================================================================== */
function modal(title, body, buttons, opts) {
  opts = opts || {};
  $('#mHead').textContent = title;
  $('#mBody').innerHTML = body;
  $('#mBox').classList.toggle('wide', !!opts.wide);
  const foot = $('#mFoot'); foot.innerHTML = '';
  (buttons || []).forEach(b => {
    const el = document.createElement('button'); el.textContent = b.label; if (b.cls) el.className = b.cls;
    el.onclick = () => { if (!b.onClick || b.onClick() !== false) closeModal(); };
    foot.appendChild(el);
  });
  $('#modal').classList.remove('hidden');
  App.modalPrimary = (buttons || []).find(b => b.primary);
  App.modalOpen = true;
  const inp = $('#mBody input:not([type=radio]):not([type=checkbox]), #mBody textarea');
  if (inp && !opts.noFocus) setTimeout(() => { inp.focus(); if (inp.select) inp.select(); }, 30);
  return $('#mBody');
}
function closeModal() { $('#modal').classList.add('hidden'); App.modalOpen = false; App.modalPrimary = null; $('#ladView').focus(); }
$('#mClose').onclick = closeModal;
$('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });

/* =====================================================================
 * 변수 테이블
 * ===================================================================== */
function buildVars() {
  const m = App.mission, p = PLANTS[m.plant], list = [];
  p.io.forEach(e => list.push({ name: (m.labels && m.labels[e.addr]) || e.name, addr: e.addr, desc: e.desc, type: e.type, sys: true }));
  (p.extraVars || []).forEach(e => list.push({ name: e.name, addr: e.addr, desc: e.desc, type: '변수', sys: true }));
  App.userVars.forEach(e => list.push(Object.assign({ type: '사용자' }, e)));
  App.vars = new VarTable(list);
  $('#dlVars').innerHTML = list.map(e => `<option value="${esc(e.name)}">${esc(e.addr)} ${esc(e.desc || '')}</option>`).join('') +
    Object.keys(SPECIAL).map(k => `<option value="${k}">${SPECIAL[k]} ${SPECIAL_DESC[k]}</option>`).join('');
}
function devLabel(text) {
  if (text == null || text === '') return { nm: '', ad: '?' };
  const op = parseOperand(text, App.vars);
  if (op.err) return { nm: String(text), ad: '??', err: true };
  if (op.kind === 'const') return { nm: '', ad: op.text };
  const up = String(text).trim().toUpperCase();
  if (SPECIAL[up]) return { nm: up, ad: op.text };
  const e = App.vars.byAddr(op.text);
  return { nm: e ? e.name : '', ad: op.text };
}

/* =====================================================================
 * 미션 로드
 * ===================================================================== */
function loadMission(id, opts) {
  opts = opts || {};
  const m = MISSIONS.find(x => x.id === id) || MISSIONS[0];
  App.mission = m; App.hintShown = 0; App.diag = null; App.undo = []; App.redo = [];
  const saved = store.get('prog.' + m.id, null);
  App.userVars = (saved && saved.userVars) || [];
  App.watch = (saved && saved.watch) || (m.watch ? m.watch.slice() : []);
  buildVars();
  if (m.diag) App.prog = ilToProgram(m.preload).prog;
  else if (saved && saved.prog && !opts.fresh) App.prog = deserializeProgram(saved.prog);
  else if (m.preload) App.prog = ilToProgram(m.preload).prog;
  else App.prog = newProgram();
  App.sim = new Sim(m.plant, App.prog, App.vars);
  App.sim.plc.mode = m.diag ? 'RUN' : 'STOP';
  applyInit();
  App.cursor = { ri: 0, r: 0, c: 0 };
  App.trendOn = PLANTS[m.plant].trends.map(() => true);
  App.paused = false; App.ilDirty = false;
  store.set('last', m.id);
  const li = LEVEL_INFO[m.level];
  $('#mLevel').textContent = m.level ? 'L' + m.level : '자유'; $('#mLevel').style.background = li.color;
  $('#mTitle').textContent = `${m.id} · ${m.title}`;
  renderRack(); renderHwInfo(); renderPlant(); renderToolbar(); renderLadder();
  if (m.diag) startDiag();
  setTab('mission');
  updateHeader();
}
function applyInit() {
  const i = App.mission.init; if (!i) return;
  if (i.state) Object.assign(App.sim.st, i.state);
  if (i.ctl) Object.assign(App.sim.st.ctl, i.ctl);
  if (i.write) for (const k in i.write) App.sim.hmiWrite(k, i.write[k]);
}
let saveTimer = null;
function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}
function saveNow() {
  if (App.mission.diag) return;
  store.set('prog.' + App.mission.id, { prog: serializeProgram(App.prog), userVars: App.userVars, watch: App.watch, t: Date.now() });
}

/* =====================================================================
 * 편집 공통
 * ===================================================================== */
function pushUndo() {
  App.undo.push(JSON.stringify(serializeProgram(App.prog)));
  if (App.undo.length > 100) App.undo.shift();
  App.redo = [];
}
function edit(fn) { pushUndo(); fn(); afterEdit(); }
function afterEdit() {
  App.sim.plc.load(App.prog, App.vars);
  clampCursor();
  renderLadder(); autosave();
  App.ilDirty = false;
  if (App.tab === 'il' || App.tab === 'dev') renderTab();
}
function setProgram(prog, withUndo) {
  if (withUndo !== false) pushUndo();
  App.prog = prog; afterEdit();
}
function undo() {
  if (!App.undo.length) return toast('되돌릴 내용이 없습니다');
  App.redo.push(JSON.stringify(serializeProgram(App.prog)));
  App.prog = deserializeProgram(JSON.parse(App.undo.pop())); afterEdit();
}
function redo() {
  if (!App.redo.length) return toast('다시 실행할 내용이 없습니다');
  App.undo.push(JSON.stringify(serializeProgram(App.prog)));
  App.prog = deserializeProgram(JSON.parse(App.redo.pop())); afterEdit();
}
function clampCursor() {
  const c = App.cursor, p = App.prog;
  c.ri = Math.max(0, Math.min(p.rungs.length - 1, c.ri));
  const rung = p.rungs[c.ri];
  c.r = Math.max(0, Math.min(rung.rows - 1, c.r));
  c.c = Math.max(0, Math.min(p.cols - 1, c.c));
}
function addRow(rung) {
  rung.rows++; rung.cells.push(new Array(App.prog.cols).fill(null)); rung.v.push(new Array(App.prog.cols).fill(false));
}

/* =====================================================================
 * ② Ladder 편집기
 * ===================================================================== */
const TOOLS = [
  { id: 'select', label: '↖ 선택', key: 'Esc' },
  { id: 'NO', label: '┤ ├ a접점', key: 'F3' },
  { id: 'NC', label: '┤/├ b접점', key: 'F4' },
  { id: 'P', label: '┤P├ 상승', key: '⇧F3' },
  { id: 'N', label: '┤N├ 하강', key: '⇧F4' },
  { id: 'CMP', label: '[≥] 비교', key: 'F7' },
  { id: 'H', label: '── 가로선', key: 'F5' },
  { id: 'V', label: '│ 세로선', key: 'F6' },
  { id: 'OUT', label: '( ) 코일', key: 'F9' },
  { id: 'OUTN', label: '(/) 반전코일', key: '⇧F9' },
  { id: 'SET', label: '(S) 셋', key: '' },
  { id: 'RST', label: '(R) 리셋', key: '' },
  { id: 'FN', label: '[F] 응용명령', key: 'F10' },
  { id: 'DEL', label: '✕ 삭제', key: 'Del' }
];
function renderToolbar() {
  const t = $('#ladTools');
  t.innerHTML = TOOLS.map(x => `<button data-tool="${x.id}" class="${App.tool === x.id ? 'on' : ''}" title="${x.key ? '단축키 ' + x.key : ''}">${x.label}${x.key ? ` <kbd>${x.key}</kbd>` : ''}</button>`).join('') +
    `<span class="sep"></span><button data-tact="insrung" title="커서 아래에 새 렁 (Ins)">+ 렁</button><button data-tact="addrow">+ 행</button><button data-tact="addcol" title="출력 앞에 열 추가">+ 열</button>
     <span class="sep"></span><button data-tact="undo" title="Ctrl+Z">↶</button><button data-tact="redo" title="Ctrl+Y">↷</button><button data-tact="check" title="프로그램 검사">✓ 검사</button>`;
}
$('#ladTools').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.tool) { App.tool = b.dataset.tool; renderToolbar(); $('#ladView').focus(); return; }
  const a = b.dataset.tact;
  if (a === 'undo') undo();
  else if (a === 'redo') redo();
  else if (a === 'insrung') rungAction('ins', App.cursor.ri);
  else if (a === 'addrow') edit(() => addRow(App.prog.rungs[App.cursor.ri]));
  else if (a === 'addcol') addColumn();
  else if (a === 'check') {
    App.sim.plc.compile(); renderLadder();
    const e2 = App.sim.plc.errors.filter(x => x.level === 'error').length, w = App.sim.plc.errors.length - e2;
    toast(e2 ? `오류 ${e2}건, 경고 ${w}건` : (w ? `오류 없음 · 경고 ${w}건` : '✓ 오류 없음 — RUN 가능합니다'));
  }
});
function addColumn() {
  if (App.prog.cols >= 30) return toast('최대 30열까지 지원합니다');
  edit(() => {
    const p = App.prog, C = p.cols;
    for (const rung of p.rungs) for (let r = 0; r < rung.rows; r++) {
      const before = rung.cells[r][C - 2];
      const fill = before && !isOutputCell(before) ? { type: 'h', op: '', args: [] } : null;
      rung.cells[r].splice(C - 1, 0, fill);
      const o = rung.v[r];
      rung.v[r] = [...o.slice(0, C - 2), false, o[C - 2], false];
    }
    p.cols = C + 1;
  });
}

function lblHTML(L) { return `<div class="cl"><div class="nm">${L.nm ? esc(L.nm) : '&nbsp;'}</div><div class="ad">${esc(L.ad)}</div></div>`; }
function cellTitle(cell) {
  let s = '';
  if (cell.type === 'contact') s = atomIL('LOAD', cell).replace(/\s+/g, ' ');
  else if (cell.type === 'cmp') s = atomIL('LOAD', cell).replace(/\s+/g, ' ');
  else if (cell.type === 'h') s = '가로선';
  else s = outIL(cell).replace(/\s+/g, ' ');
  if (cell._err) s += '\n⚠ ' + cell._err;
  return s;
}
function cellHTML(cell, ri, r, c, C) {
  const k = `${ri},${r},${c}`;
  if (!cell) return `<div class="cell" data-k="${k}"></div>`;
  const out = c === C - 1, W = out ? CWO : CW;
  let cls = 'cell', inner = '';
  if (cell._err) cls += ' err';
  switch (cell.type) {
    case 'h':
      inner = `<svg viewBox="0 0 ${W} ${CH}" preserveAspectRatio="none"><line class="wl" x1="0" y1="${WY}" x2="${W / 2}" y2="${WY}"/><line class="wr" x1="${W / 2}" y1="${WY}" x2="${W}" y2="${WY}"/></svg>`;
      break;
    case 'contact': {
      cls += ' contact';
      inner = lblHTML(devLabel(cell.args[0])) + `<svg viewBox="0 0 ${CW} ${CH}"><line class="wl" x1="0" y1="${WY}" x2="${MX - 8}" y2="${WY}"/><line class="wr" x1="${MX + 8}" y1="${WY}" x2="${CW}" y2="${WY}"/>
        <rect class="fillc" x="${MX - 8}" y="29" width="16" height="22"/><line class="sym" x1="${MX - 8}" y1="28" x2="${MX - 8}" y2="52"/><line class="sym" x1="${MX + 8}" y1="28" x2="${MX + 8}" y2="52"/>
        ${cell.op === 'NC' ? `<line class="sym" x1="${MX - 12}" y1="52" x2="${MX + 12}" y2="28"/>` : ''}${cell.op === 'P' || cell.op === 'N' ? `<text class="st" x="${MX}" y="44">${cell.op === 'P' ? '↑' : '↓'}</text>` : ''}</svg><div class="cv"></div>`;
      break;
    }
    case 'cmp': {
      cls += ' contact';
      const a = devLabel(cell.args[0]);
      inner = `<div class="cl"><div class="nm">${esc(a.nm || a.ad)}</div><div class="ad">${esc(cmpSym(cell.op))} ${esc(cell.args[1])}</div></div>
        <svg viewBox="0 0 ${CW} ${CH}"><line class="wl" x1="0" y1="${WY}" x2="8" y2="${WY}"/><line class="wr" x1="${CW - 8}" y1="${WY}" x2="${CW}" y2="${WY}"/>
        <rect class="boxs" x="8" y="30" width="${CW - 16}" height="20" rx="3"/><text class="st" x="${MX}" y="44">${esc(cmpSym(cell.op))}</text></svg><div class="cv"></div>`;
      break;
    }
    case 'coil': {
      cls += ' coil';
      const mark = { OUT: '', OUTN: '/', SET: 'S', RST: 'R' }[cell.op];
      inner = lblHTML(devLabel(cell.args[0])) + `<svg viewBox="0 0 ${CWO} ${CH}"><line class="wl" x1="0" y1="${WY}" x2="${MO - 11}" y2="${WY}"/>
        <ellipse class="fillc" cx="${MO}" cy="${WY}" rx="9" ry="11"/><path class="sym" d="M${MO - 7},28 Q${MO - 16},40 ${MO - 7},52"/><path class="sym" d="M${MO + 7},28 Q${MO + 16},40 ${MO + 7},52"/>
        <line class="wr" x1="${MO + 11}" y1="${WY}" x2="${CWO}" y2="${WY}"/>${mark ? `<text class="st" x="${MO}" y="44">${mark}</text>` : ''}</svg>`;
      break;
    }
    case 'fn': {
      cls += ' fn';
      const first = devLabel(cell.args[0]);
      inner = `<div class="cl"><div class="nm">${first.nm ? esc(first.nm) : '&nbsp;'}</div></div><svg viewBox="0 0 ${CWO} ${CH}"><line class="wl" x1="0" y1="${WY}" x2="8" y2="${WY}"/>
        <rect class="boxs" x="8" y="25" width="${CWO - 16}" height="27" rx="3"/><line class="wr" x1="${CWO - 8}" y1="${WY}" x2="${CWO}" y2="${WY}"/></svg>
        <div class="fnt"><b>${esc(cell.op)}</b>&nbsp;${esc(cell.args.join(' '))}</div><div class="cv"></div>`;
      break;
    }
  }
  return `<div class="${cls}" data-k="${k}" title="${esc(cellTitle(cell))}">${inner}</div>`;
}
function renderLadder() {
  const prog = App.prog, C = prog.cols, view = $('#ladView');
  const scrollTop = view.scrollTop, scrollLeft = view.scrollLeft;
  let h = '';
  prog.rungs.forEach((rung, ri) => {
    h += `<div class="rung" data-ri="${ri}"><div class="rhead"><span class="rno">${pad(ri + 1, 4)}</span><span class="rcmt" data-act="cmt">${esc(rung.comment || '')}</span>
      <span class="rbtn"><button data-act="up" title="위로">↑</button><button data-act="down" title="아래로">↓</button><button data-act="addrow" title="행 추가">+행</button><button data-act="delrow" title="빈 마지막 행 삭제">−행</button><button data-act="cmt" title="렁 설명">설명</button><button data-act="dup" title="렁 복제">복제</button><button data-act="ins" title="아래에 새 렁">+렁</button><button data-act="del" title="렁 삭제">삭제</button></span></div>
      <div class="rgrid" style="grid-template-columns:repeat(${C - 1},${CW}px) ${CWO}px">`;
    for (let r = 0; r < rung.rows; r++) for (let c = 0; c < C; c++) h += cellHTML(rung.cells[r][c], ri, r, c, C);
    for (let r = 0; r < rung.rows - 1; r++) for (let c = 0; c < C - 1; c++)
      if (rung.v[r][c]) h += `<div class="vl" data-vl="${ri},${r},${c}" style="left:${(c + 1) * CW}px;top:${r * CH + WY}px;height:${CH}px"></div>`;
    h += '</div></div>';
  });
  h += `<div class="endrung">END <button data-act="newrung">+ 새 렁 추가</button></div>`;
  view.innerHTML = h;
  view.scrollTop = scrollTop; view.scrollLeft = scrollLeft;
  App.cellEls = []; App.vlEls = [];
  $$('.cell', view).forEach(el => {
    const [ri, r, c] = el.dataset.k.split(',').map(Number);
    const cell = App.prog.rungs[ri].cells[r][c];
    if (cell) App.cellEls.push({ el, cell, ri, cv: el.querySelector('.cv') });
  });
  $$('.vl', view).forEach(el => { const [ri, r, c] = el.dataset.vl.split(',').map(Number); App.vlEls.push({ el, ri, r, c }); });
  App.rungEls = $$('.rung', view);
  updateCursor(); renderErrors(); updateLadderMonitor();
}
function updateCursor() {
  $$('.cell.cur').forEach(e => e.classList.remove('cur'));
  $$('.rung.sel').forEach(e => e.classList.remove('sel'));
  const { ri, r, c } = App.cursor;
  const el = $(`.cell[data-k="${ri},${r},${c}"]`);
  if (el) el.classList.add('cur');
  if (App.rungEls && App.rungEls[ri]) App.rungEls[ri].classList.add('sel');
}
function setCursor(ri, r, c, scroll) {
  App.cursor = { ri, r, c }; clampCursor(); updateCursor();
  if (scroll) { const el = $('.cell.cur'); if (el) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}
function moveCursor(dr, dc) {
  let { ri, r, c } = App.cursor; const p = App.prog;
  c = Math.max(0, Math.min(p.cols - 1, c + dc));
  r += dr;
  if (r < 0) { if (ri > 0) { ri--; r = p.rungs[ri].rows - 1; } else r = 0; }
  else if (r >= p.rungs[ri].rows) { if (ri < p.rungs.length - 1) { ri++; r = 0; } else r = p.rungs[ri].rows - 1; }
  setCursor(ri, r, c, true);
}
function renderErrors() {
  const errs = App.sim.plc.errors, box = $('#ladErr');
  const ne = errs.filter(e => e.level === 'error').length, nw = errs.length - ne;
  box.innerHTML = errs.slice(0, 60).map((e, i) => `<div class="${e.level === 'error' ? 'e' : 'w'}" data-i="${i}">${e.level === 'error' ? '⛔ 오류' : '⚠ 경고'} · 렁 ${e.ri + 1} [${e.r + 1}행 ${e.c + 1}열] ${esc(e.msg)}</div>`).join('');
  box.style.display = errs.length ? '' : 'none';
  App.errCount = { ne, nw };
  updateHeader();
}
$('#ladErr').addEventListener('click', e => {
  const d = e.target.closest('[data-i]'); if (!d) return;
  const er = App.sim.plc.errors[+d.dataset.i]; setCursor(er.ri, er.r, er.c, true);
});
function monText(c) {
  if (c._err || !c._ops || !c._ops.length) return '';
  const m = App.sim.plc.mem;
  if (c.type === 'cmp') return c._va == null ? '' : `${c._va} ${cmpSym(c.op)} ${c._vb}`;
  if (c.type === 'fn') {
    const b = c.op.replace(/P$/, ''), o = c._ops;
    if (['TON', 'TOFF', 'TMR', 'TMON'].includes(b)) { const i = o[0].idx, u = timerBase(i); return `${m.Tcur[i]}/${m.getWord(o[1])}  ${(m.Tcur[i] * u / 1000).toFixed(1)}s`; }
    if (b === 'CTU' || b === 'CTD') { const i = o[0].idx; return `${m.Ccur[i]}/${m.getWord(o[1])}`; }
    if (b === 'PID') return `MV ${(m.getWord(o[2]) / 160).toFixed(1)}%  PV ${m.getWord(o[1])}`;
    const d = o[o.length - 1]; return `→ ${m.getWord(d)}`;
  }
  return '';
}
function updateLadderMonitor() {
  const sim = App.sim, on = sim.plc.mode === 'RUN';
  const view = $('#ladView');
  view.classList.toggle('mon', on);
  App.rungEls && App.rungEls.forEach((el, i) => el.classList.toggle('exec', sim.phase === 'exec' && sim.rungIdx === i));
  if (!on) return;
  for (const o of App.cellEls) {
    const c = o.cell, cl = o.el.classList;
    cl.toggle('pi', !!c._pin); cl.toggle('po', !!c._pout); cl.toggle('act', !!c._act);
    if (o.cv) { const s = monText(c); if (o.cv.textContent !== s) o.cv.textContent = s; }
  }
  for (const v of App.vlEls) {
    const n = App.prog.rungs[v.ri]._nodes;
    v.el.classList.toggle('on', !!(n && n[v.r] && n[v.r][v.c]));
  }
}

/* --- 셀 클릭/도구 적용 --- */
$('#ladView').addEventListener('click', e => {
  const act = e.target.closest('[data-act]');
  if (act && act.tagName === 'BUTTON') {
    const rEl = act.closest('.rung');
    rungAction(act.dataset.act, rEl ? +rEl.dataset.ri : App.prog.rungs.length - 1); return;
  }
  const cell = e.target.closest('.cell'); if (!cell) return;
  const [ri, r, c] = cell.dataset.k.split(',').map(Number);
  setCursor(ri, r, c);
  if (App.tool !== 'select') applyTool(App.tool, ri, r, c);
});
$('#ladView').addEventListener('dblclick', e => {
  const cm = e.target.closest('.rcmt'); if (cm) { rungAction('cmt', +cm.closest('.rung').dataset.ri); return; }
  const cell = e.target.closest('.cell'); if (!cell) return;
  const [ri, r, c] = cell.dataset.k.split(',').map(Number);
  editCell(ri, r, c);
});
function rungAction(a, ri) {
  const p = App.prog, C = p.cols;
  if (a === 'newrung') { edit(() => p.rungs.push(newRung(C, 1))); setCursor(p.rungs.length - 1, 0, 0, true); return; }
  const rung = p.rungs[ri]; if (!rung) return;
  switch (a) {
    case 'up': if (ri > 0) { edit(() => { [p.rungs[ri - 1], p.rungs[ri]] = [p.rungs[ri], p.rungs[ri - 1]]; }); setCursor(ri - 1, 0, 0); } break;
    case 'down': if (ri < p.rungs.length - 1) { edit(() => { [p.rungs[ri + 1], p.rungs[ri]] = [p.rungs[ri], p.rungs[ri + 1]]; }); setCursor(ri + 1, 0, 0); } break;
    case 'addrow': edit(() => addRow(rung)); break;
    case 'delrow': {
      if (rung.rows <= 1) return toast('렁에는 최소 1행이 필요합니다');
      const last = rung.rows - 1;
      if (rung.cells[last].some(Boolean) || rung.v[last].some(Boolean)) return toast('마지막 행이 비어 있지 않습니다');
      edit(() => { rung.rows--; rung.cells.pop(); rung.v.pop(); rung.v[rung.rows - 1].fill(false); });
      break;
    }
    case 'dup': edit(() => { const cp = deserializeProgram({ cols: C, rungs: [serializeProgram({ cols: C, rungs: [rung] }).rungs[0]] }).rungs[0]; p.rungs.splice(ri + 1, 0, cp); }); setCursor(ri + 1, 0, 0); break;
    case 'ins': edit(() => p.rungs.splice(ri + 1, 0, newRung(C, 1))); setCursor(ri + 1, 0, 0, true); break;
    case 'del':
      edit(() => { if (p.rungs.length === 1) p.rungs[0] = newRung(C, 1); else p.rungs.splice(ri, 1); });
      break;
    case 'cmt': {
      modal(`렁 ${ri + 1} 설명 (주석)`, `<div class="field"><span>렁 설명 — IL 변환 시 "; 설명" 으로 출력됩니다</span><textarea id="cmtIn" rows="3" style="width:100%">${esc(rung.comment || '')}</textarea></div>`,
        [{ label: '취소' }, { label: '확인', cls: 'pri', primary: true, onClick: () => { const v = $('#cmtIn').value.trim(); edit(() => { rung.comment = v; }); } }]);
      break;
    }
  }
}
function applyTool(tool, ri, r, c) {
  const rung = App.prog.rungs[ri], C = App.prog.cols;
  if (tool === 'H') {
    if (c >= C - 1) return toast('마지막(출력) 열에는 가로선을 놓을 수 없습니다');
    edit(() => { rung.cells[r][c] = { type: 'h', op: '', args: [] }; }); setCursor(ri, r, c + 1); return;
  }
  if (tool === 'V') {
    if (c >= C - 1) c = C - 2;
    edit(() => { if (r === rung.rows - 1) addRow(rung); rung.v[r][c] = !rung.v[r][c]; }); return;
  }
  if (tool === 'DEL') {
    edit(() => { if (rung.cells[r][c]) rung.cells[r][c] = null; else if (c < C - 1 && rung.v[r][c]) rung.v[r][c] = false; }); return;
  }
  if (['NO', 'NC', 'P', 'N'].includes(tool)) {
    if (c >= C - 1) c = C - 2;
    const exi = rung.cells[r][c];
    dlgDevice('contact', tool, exi && exi.type === 'contact' ? exi.args[0] : '', (op, dev) => {
      edit(() => { rung.cells[r][c] = { type: 'contact', op, args: [dev] }; }); setCursor(ri, r, Math.min(c + 1, C - 2));
    });
    return;
  }
  if (tool === 'CMP') {
    if (c >= C - 1) c = C - 2;
    const exi = rung.cells[r][c];
    dlgCmp(exi && exi.type === 'cmp' ? exi : null, cell => { edit(() => { rung.cells[r][c] = cell; }); setCursor(ri, r, Math.min(c + 1, C - 2)); });
    return;
  }
  if (['OUT', 'OUTN', 'SET', 'RST'].includes(tool)) {
    const exi = rung.cells[r][C - 1];
    dlgDevice('coil', tool, exi && exi.type === 'coil' ? exi.args[0] : '', (op, dev) => edit(() => placeOut(rung, r, { type: 'coil', op, args: [dev] })));
    return;
  }
  if (tool === 'FN') {
    const exi = rung.cells[r][C - 1];
    dlgFn(exi && exi.type === 'fn' ? exi : null, cell => edit(() => placeOut(rung, r, cell)));
  }
}
function placeOut(rung, r, cell) {
  const C = App.prog.cols;
  rung.cells[r][C - 1] = cell;
  let last = -1;
  for (let c = 0; c < C - 1; c++) if (rung.cells[r][c]) last = c;
  if (last >= 0 || r === 0) for (let c = last + 1; c < C - 1; c++) rung.cells[r][c] = { type: 'h', op: '', args: [] };
}
function editCell(ri, r, c) {
  const rung = App.prog.rungs[ri], cell = rung.cells[r][c];
  if (!cell) { if (App.tool !== 'select' && App.tool !== 'DEL') applyTool(App.tool, ri, r, c); else applyTool(c === App.prog.cols - 1 ? 'OUT' : 'NO', ri, r, c); return; }
  if (cell.type === 'contact') dlgDevice('contact', cell.op, cell.args[0], (op, dev) => edit(() => { rung.cells[r][c] = { type: 'contact', op, args: [dev] }; }));
  else if (cell.type === 'cmp') dlgCmp(cell, nc => edit(() => { rung.cells[r][c] = nc; }));
  else if (cell.type === 'coil') dlgDevice('coil', cell.op, cell.args[0], (op, dev) => edit(() => { rung.cells[r][c] = { type: 'coil', op, args: [dev] }; }));
  else if (cell.type === 'fn') dlgFn(cell, nc => edit(() => { rung.cells[r][c] = nc; }));
}

/* --- 오퍼랜드 입력 대화상자 --- */
function varRefTable(filter) {
  const rows = App.vars.list.filter(filter || (() => true));
  return `<div class="sect">변수 목록 (클릭하여 입력)</div><div style="max-height:180px;overflow:auto"><table class="reftbl" style="width:100%">${rows.map(e => `<tr data-ins="${esc(e.name)}"><td class="mono">${esc(e.addr)}</td><td><b>${esc(e.name)}</b></td><td><small>${esc(e.desc || '')}</small></td></tr>`).join('')}</table></div>`;
}
function bindRefInsert(input) {
  $$('#mBody [data-ins]').forEach(tr => tr.onclick = () => { input.value = tr.dataset.ins; input.dispatchEvent(new Event('input')); input.focus(); });
}
function dlgDevice(kind, op, dev, onOk) {
  const ops = kind === 'contact' ? [['NO', 'a접점 ┤ ├'], ['NC', 'b접점 ┤/├'], ['P', '상승 에지 ┤P├'], ['N', '하강 에지 ┤N├']]
    : [['OUT', '출력 ( )'], ['OUTN', '반전 출력 (/)'], ['SET', '셋 (S)'], ['RST', '리셋 (R)']];
  let cur = op;
  const body = modal(kind === 'contact' ? '접점 입력' : '코일 입력',
    `<div class="radios">${ops.map(o => `<label class="${o[0] === op ? 'on' : ''}"><input type="radio" name="op" value="${o[0]}" ${o[0] === op ? 'checked' : ''}>${o[1]}</label>`).join('')}</div>
     <div class="field"><span>디바이스 또는 변수명 (예: P00000, M00010, T0000, _ON, PB_START)</span><input id="devIn" list="dlVars" value="${esc(dev || '')}" autocomplete="off"></div>
     <div class="vmsg" id="vmsg"></div>${varRefTable(e => !/^(AI|AO)$/.test(e.type) && !/^[DU]/.test(e.addr))}`,
    [{ label: '취소' }, { label: '확인 (Enter)', cls: 'pri', primary: true, onClick: () => { if (!validate()) return false; onOk(cur, $('#devIn').value.trim()); } }]);
  const inp = $('#devIn', body);
  const validate = () => {
    const op2 = parseOperand(inp.value, App.vars);
    const k = kind === 'contact' ? 'bitR' : (cur === 'RST' ? 'rst' : 'bitW');
    const e = checkArgKind(k, op2);
    const vm = $('#vmsg'); vm.className = 'vmsg ' + (e ? 'e' : 'o');
    vm.textContent = e ? '⛔ ' + e : `✓ ${op2.text}${(App.vars.byAddr(op2.text) || {}).desc ? ' — ' + App.vars.byAddr(op2.text).desc : ''}`;
    return !e;
  };
  inp.addEventListener('input', validate); if (inp.value) validate();
  $$('input[name=op]', body).forEach(r => r.onchange = () => { cur = r.value; $$('.radios label', body).forEach(l => l.classList.toggle('on', l.contains(r) && r.checked)); if (inp.value) validate(); });
  bindRefInsert(inp);
}
function dlgCmp(cell, onOk) {
  const body = modal('비교 접점 입력', `<div class="field"><span>비교 연산자 (XGK: LOAD= LOAD&lt;&gt; LOAD&gt; LOAD&gt;= LOAD&lt; LOAD&lt;=)</span>
    <select id="cmpOp">${CMP_OPS.map(o => `<option value="${esc(o)}" ${cell && cell.op === o ? 'selected' : ''}>${esc(o)}  (${cmpSym(o)})</option>`).join('')}</select></div>
    <div style="display:flex;gap:8px"><div class="field" style="flex:1"><span>S1 (워드/상수)</span><input id="cmpA" list="dlVars" value="${esc(cell ? cell.args[0] : '')}" autocomplete="off"></div>
    <div class="field" style="flex:1"><span>S2 (워드/상수)</span><input id="cmpB" list="dlVars" value="${esc(cell ? cell.args[1] : '')}" autocomplete="off"></div></div>
    <div class="vmsg" id="vmsg"></div><small>예: S1 = D00100, 연산자 &gt;=, S2 = 800 → D00100 이 800 이상이면 도통. T/C 현재값, U 아날로그 워드도 사용 가능합니다.</small>`,
    [{ label: '취소' }, { label: '확인 (Enter)', cls: 'pri', primary: true, onClick: () => { if (!validate()) return false; onOk({ type: 'cmp', op: $('#cmpOp').value, args: [$('#cmpA').value.trim(), $('#cmpB').value.trim()] }); } }]);
  const validate = () => {
    const vm = $('#vmsg');
    for (const id of ['cmpA', 'cmpB']) {
      const e = checkArgKind('src', parseOperand($('#' + id).value, App.vars));
      if (e) { vm.className = 'vmsg e'; vm.textContent = `⛔ ${id === 'cmpA' ? 'S1' : 'S2'}: ${e}`; return false; }
    }
    vm.className = 'vmsg o'; vm.textContent = '✓ 올바른 비교 명령입니다'; return true;
  };
  $$('input', body).forEach(i => i.addEventListener('input', validate));
}
function dlgFn(cell, onOk) {
  const txt = cell ? cell.op + ' ' + cell.args.join(' ') : '';
  const body = modal('응용 명령 입력 (F10)', `<div class="field"><span>명령어와 오퍼랜드를 공백으로 구분하여 입력 (예: TON T0000 30 / MOV D00100 D00200 / CTU C0000 5)</span>
    <input id="fnIn" value="${esc(txt)}" autocomplete="off" spellcheck="false"></div><div class="vmsg" id="vmsg"></div>
    <div class="sect">명령어 목록 (클릭하여 입력)</div><div style="max-height:260px;overflow:auto"><table class="reftbl" style="width:100%">
    ${Object.keys(FN_SPECS).map(k => `<tr data-fn="${k}"><td class="mono"><b>${k}</b> ${FN_SPECS[k].names.join(' ')}</td><td><small>${esc(FN_SPECS[k].help)}</small></td></tr>`).join('')}</table></div>
    <small>타이머 T0000~T0199 = 100ms 단위, T0200~T0255 = 10ms 단위 (예: TON T0000 30 → 3.0초)</small>`,
    [{ label: '취소' }, { label: '확인 (Enter)', cls: 'pri', primary: true, onClick: () => { const c = validate(); if (!c) return false; onOk(c); } }], { wide: true });
  const inp = $('#fnIn', body);
  const validate = () => {
    const vm = $('#vmsg');
    const toks = inp.value.trim().split(/[\s,]+/).filter(Boolean);
    if (!toks.length) { vm.className = 'vmsg e'; vm.textContent = '명령어를 입력하세요'; return null; }
    const op = toks[0].toUpperCase(), sp = FN_SPECS[op];
    if (!sp) { vm.className = 'vmsg e'; vm.textContent = `⛔ 지원하지 않는 명령: ${toks[0]}`; return null; }
    const args = toks.slice(1);
    if (args.length < sp.args.length) { vm.className = 'vmsg e'; vm.textContent = `${op} ${sp.names.join(' ')} — 오퍼랜드 ${sp.args.length}개 필요`; return null; }
    for (let i = 0; i < sp.args.length; i++) {
      const e = checkArgKind(sp.args[i], parseOperand(args[i], App.vars));
      if (e) { vm.className = 'vmsg e'; vm.textContent = `⛔ ${sp.names[i]} (${args[i]}): ${e}`; return null; }
    }
    vm.className = 'vmsg o'; vm.textContent = '✓ ' + sp.help;
    return { type: 'fn', op, args: args.slice(0, sp.args.length) };
  };
  inp.addEventListener('input', validate); if (inp.value) validate();
  $$('[data-fn]', body).forEach(tr => tr.onclick = () => { inp.value = tr.dataset.fn + ' '; inp.focus(); validate(); });
}

/* =====================================================================
 * ① PLC 하드웨어
 * ===================================================================== */
function renderRack() {
  const dio = (title, sub, dir, words) => {
    let g = `<div class="ledgrid"><span></span>${words.map(w => `<span>${pad(w, 2)}</span>`).join('')}`;
    for (let b = 0; b < 16; b++) {
      g += `<span>${b.toString(16).toUpperCase()}</span>` + words.map(w => `<div class="led${dir === 'in' ? ' g' : ''}" data-io="${dir},${w},${b}" title="P${pad(w, 4)}${b.toString(16).toUpperCase()}"></div>`).join('');
    }
    return `<div class="mod dio"><div class="mh">${title}</div><div class="ms">${sub}</div>${g}</div></div>`;
  };
  const ana = (title, sub, kind) => `<div class="mod ana"><div class="mh">${title}</div><div class="ms">${sub}</div><div class="abars">${[0, 1, 2, 3].map(i => `<div class="abar" data-an="${kind},${i}" title="CH${i}"><i></i></div>`).join('')}</div>
    <div class="aval" data-av="${kind}">CH0..3</div></div>`;
  $('#rack').innerHTML = `<div class="mod pwr"><div class="mh">PWR</div><div class="led g on" style="margin-top:8px"></div><div class="ms" style="writing-mode:vertical-rl;margin-top:30px">POWER</div></div>
    <div class="mod cpu"><div class="mh">CPU</div><div class="ms">XGK형<br>교육용</div>
    <div class="ledrow"><div class="led g" id="ledRun"></div>RUN</div><div class="ledrow"><div class="led y" id="ledStop"></div>STOP</div><div class="ledrow"><div class="led" id="ledErr"></div>ERR</div>
    <div class="key"><button data-key="RUN">RUN</button><button data-key="STOP">STOP</button></div><div class="scr" id="cpuScr">-</div></div>
    ${dio('0:DI32', 'P0000~1', 'in', [0, 1])}${dio('1:DO32', 'P0004~5', 'out', [4, 5])}${ana('2:AI4', 'U02', 'ai')}${ana('3:AO4', 'U03', 'ao')}`;
  App.leds = $$('#rack [data-io]').map(el => { const [d, w, b] = el.dataset.io.split(','); return { el, d, w: +w, b: +b }; });
  App.abars = $$('#rack [data-an]').map(el => { const [k, i] = el.dataset.an.split(','); return { el, k, i: +i, bar: el.firstChild }; });
}
$('#rack').addEventListener('click', e => {
  const k = e.target.closest('[data-key]'); if (k) { setMode(k.dataset.key); return; }
  const l = e.target.closest('[data-io]'); if (!l) return;
  const [d, w, b] = l.dataset.io.split(',');
  cycleForce(d, +w, +b);
});
function forceState(dir, w, b) {
  const f = dir === 'in' ? App.sim.plc.forceIn : App.sim.plc.forceOut, i = dir === 'in' ? w : w - 4;
  if (!((f.mask[i] >> b) & 1)) return null;
  return (f.val[i] >> b) & 1;
}
function setForce(dir, w, b, v) {
  const f = dir === 'in' ? App.sim.plc.forceIn : App.sim.plc.forceOut, i = dir === 'in' ? w : w - 4;
  if (v == null) { f.mask[i] &= ~(1 << b); f.val[i] &= ~(1 << b); }
  else { f.mask[i] |= 1 << b; if (v) f.val[i] |= 1 << b; else f.val[i] &= ~(1 << b); }
  const addr = `P${pad(w, 4)}${b.toString(16).toUpperCase()}`;
  App.sim.log('이벤트', `${dir === 'in' ? '입력' : '출력'} 강제 ${addr} → ${v == null ? '해제' : v ? 'ON' : 'OFF'}`, 'event');
}
function cycleForce(dir, w, b) {
  const s = forceState(dir, w, b);
  setForce(dir, w, b, s == null ? 1 : s === 1 ? 0 : null);
  const s2 = forceState(dir, w, b);
  toast(`P${pad(w, 4)}${b.toString(16).toUpperCase()} 강제 ${s2 == null ? '해제' : s2 ? 'ON' : 'OFF'}`);
}
function updateRack() {
  const plc = App.sim.plc, P = plc.mem.P, io = plc.io;
  for (const l of App.leds) {
    const v = l.d === 'in' ? (P[l.w] >> l.b) & 1 : (io.phyOut[l.w - 4] >> l.b) & 1;
    l.el.classList.toggle('on', !!v);
    l.el.classList.toggle('forced', forceState(l.d, l.w, l.b) != null);
  }
  for (const a of App.abars) {
    const raw = a.k === 'ai' ? plc.mem.U[64 + a.i] : io.ao[a.i];
    a.bar.style.height = Math.max(0, Math.min(100, raw / 160)) + '%';
    a.el.classList.toggle('err', a.k === 'ai' && ((io.ai[8] >> a.i) & 1));
  }
  const run = plc.mode === 'RUN';
  $('#ledRun').classList.toggle('on', run && (!App.paused || ((Date.now() / 300) | 0) % 2));
  $('#ledStop').classList.toggle('on', !run);
  $('#ledErr').classList.toggle('on', App.sim.plc.hasErrors || plc.runErrors.length > 0);
  $$('#rack [data-key]').forEach(b => b.classList.toggle('on', b.dataset.key === plc.mode));
  $('#cpuScr').innerHTML = `${plc.mode}<br>${plc.scanCount}`;
  const av = $('[data-av="ai"]'); if (av) av.textContent = Math.round(plc.mem.U[64] / 16) / 10 + '%';
  const ao = $('[data-av="ao"]'); if (ao) ao.textContent = Math.round(io.ao[0] / 16) / 10 + '%';
}
function renderHwInfo() {
  const p = PLANTS[App.mission.plant], m = App.mission;
  $('#hwInfo').innerHTML = `<div class="kv" id="cpuKv"></div>
    <div class="sect">입출력 목록 (클릭: 강제 ON→OFF→해제)</div>
    <table class="iolist">${p.io.map(e => `<tr data-addr="${e.addr}" style="cursor:${/^P/.test(e.addr) ? 'pointer' : 'default'}"><td><span class="dot${e.type === 'DO' ? ' do' : ''}"></span></td><td class="mono">${e.addr}</td><td>${esc((m.labels && m.labels[e.addr]) || e.name)}<span class="ff"></span></td><td class="mono" style="text-align:right;color:var(--tx2)"></td></tr>`).join('')}</table>
    <div class="sect">모듈 구성 / 주소 할당</div>
    <table class="iolist"><tr><td>0</td><td>DI 32점</td><td class="mono">P00000~P0003F</td></tr><tr><td>1</td><td>DO 32점</td><td class="mono">P00040~P0007F</td></tr>
    <tr><td>2</td><td>AI 4ch</td><td class="mono">U02.00~U02.03</td></tr><tr><td>3</td><td>AO 4ch</td><td class="mono">U03.00~U03.03</td></tr></table>
    <div class="sect">디바이스 영역</div><small>P(입출력) M(내부) K(킵) L(링크) F(특수) T/C(0000~0255) D(00000~09999) U(특수모듈)<br>RUN 전환 시 M·L·T·C 초기화, D·K 유지 (교육용 설정)</small>`;
  App.ioRows = $$('#hwInfo .iolist tr[data-addr]').map(tr => {
    const a = tr.dataset.addr;
    return { tr, a, dot: tr.querySelector('.dot'), val: tr.children[3], ff: tr.querySelector('.ff'), op: parseOperand(a) };
  });
}
$('#hwInfo').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-addr]'); if (!tr) return;
  const m = /^P(\d{4})([0-9A-F])$/.exec(tr.dataset.addr); if (!m) return;
  const w = +m[1]; cycleForce(w < 4 ? 'in' : 'out', w, parseInt(m[2], 16));
});
function updateHwInfo() {
  const plc = App.sim.plc, s = App.sim;
  const kv = $('#cpuKv');
  if (kv) kv.innerHTML = `<span>모드</span><span><b class="${plc.mode === 'RUN' ? 'pass' : ''}">${plc.mode}</b>${App.paused ? ' · 일시정지' : ''}</span>
    <span>스캔 횟수</span><span class="mono">${plc.scanCount}</span><span>스캔 시간</span><span class="mono">${(s.dt * 1000).toFixed(0)} ms (가상) · 연산 ${(App.realScanUs || 0).toFixed(1)} µs</span>
    <span>가상 시간</span><span class="mono">${fmtT(s.t)}</span><span>단계</span><span>${phaseName()}</span>
    ${plc.runErrors.length ? `<span>런타임 에러</span><span class="fail">${esc(plc.runErrors[plc.runErrors.length - 1].msg)}</span>` : ''}`;
  for (const r of App.ioRows || []) {
    let v, txt;
    if (r.op.kind === 'bit') { v = plc.mem.getBit(r.op); txt = v ? 'ON' : 'OFF'; if (/^P000[4-7]/.test(r.a)) { v = getDO(plc.io, r.a); txt = v ? 'ON' : 'OFF'; } }
    else { const w = plc.mem.getWord(r.op); v = w > 0; txt = r.a === 'U02.08' || r.a === 'U02.09' ? 'b' + (w & 15).toString(2).padStart(4, '0') : String(w); }
    r.dot.classList.toggle('on', !!v);
    if (r.val.textContent !== txt) r.val.textContent = txt;
    const m = /^P(\d{4})([0-9A-F])$/.exec(r.a);
    let f = '';
    if (m) { const w = +m[1]; const fs = forceState(w < 4 ? 'in' : 'out', w, parseInt(m[2], 16)); if (fs != null) f = `<span class="tagF">F${fs ? 'ON' : 'OFF'}</span>`; }
    if (r.ff.innerHTML !== f) r.ff.innerHTML = f;
  }
}
function phaseName() {
  const s = App.sim;
  return { idle: '스캔 대기', input: '① Input Scan 완료', exec: `② 렁 ${s.rungIdx + 1} 실행`, output: '③ Output Update 완료' }[s.phase];
}

/* =====================================================================
 * ③ 공정 시뮬레이터
 * ===================================================================== */
function renderPlant() {
  const m = App.mission, p = PLANTS[m.plant], L = m.labels || {};
  $('#plantName').textContent = p.name;
  $('#plantView').innerHTML = p.svg(L);
  $('#plantCtl').innerHTML = p.controls.map(c => {
    const label = (c.addr && L[c.addr]) || c.label, sub = c.addr ? `<small>${c.addr}</small>` : '';
    switch (c.kind) {
      case 'mom': return `<button class="ctl-pb ${c.color || 'gray'}" data-ctl="${c.id}" data-kind="mom">${esc(label)}${sub}</button>`;
      case 'tog': return `<button class="ctl-tog" data-ctl="${c.id}" data-kind="tog"><span>${esc(label)}</span><b data-tv></b>${sub}</button>`;
      case 'esd': return `<button class="ctl-esd" data-ctl="${c.id}" data-kind="esd">${esc(c.label)}<small data-tv>정상</small></button>`;
      case 'act': return `<button class="ctl-tog" data-ctl="${c.id}" data-kind="act">${esc(c.label)}${sub}</button>`;
      case 'slider': case 'hmi': return `<label class="ctl-slider">${esc(c.label)}${c.addr ? ` <span class="mono" style="font-size:10px">→ ${c.addr}</span>` : ''}<span class="row"><input type="range" min="${c.min}" max="${c.max}" step="${c.step || 1}" data-ctl="${c.id}" data-kind="${c.kind}"><b data-sv="${c.id}"></b></span></label>`;
    }
    return '';
  }).join('');
  renderFaults();
}
function renderFaults() {
  const p = PLANTS[App.mission.plant], diag = !!App.mission.diag;
  $('#faultList').innerHTML = (diag ? '<div class="diag-lock">🔒 진단 미션 중에는 숨겨진 고장 1건이 주입되어 있으며 고장 주입 패널을 사용할 수 없습니다.</div>' : '') +
    p.faults.map(f => `<label title="${esc(f.desc)}" class="${App.sim.faults.has(f.id) ? 'on' : ''}"><input type="checkbox" data-fault="${f.id}" ${App.sim.faults.has(f.id) ? 'checked' : ''} ${diag ? 'disabled' : ''}>${esc(f.name)}</label>`).join('');
}
$('#faultList').addEventListener('change', e => {
  const id = e.target.dataset.fault; if (!id) return;
  App.sim.setFault(id, e.target.checked);
  e.target.closest('label').classList.toggle('on', e.target.checked);
  toast((e.target.checked ? '⚡ 고장 주입: ' : '고장 해제: ') + PLANTS[App.mission.plant].faults.find(f => f.id === id).name);
});
function ctlSpec(id) { return PLANTS[App.mission.plant].controls.find(c => c.id === id); }
const plantCtl = $('#plantCtl');
plantCtl.addEventListener('pointerdown', e => {
  const b = e.target.closest('[data-kind="mom"]'); if (!b) return;
  b.setPointerCapture(e.pointerId);
  App.sim.st.ctl[b.dataset.ctl] = 1; b.classList.add('down');
});
const momUp = e => {
  const b = e.target.closest('[data-kind="mom"]'); if (!b) return;
  App.sim.st.ctl[b.dataset.ctl] = 0; b.classList.remove('down');
};
plantCtl.addEventListener('pointerup', momUp);
plantCtl.addEventListener('pointercancel', momUp);
plantCtl.addEventListener('click', e => {
  const b = e.target.closest('[data-kind]'); if (!b) return;
  const id = b.dataset.ctl, k = b.dataset.kind, st = App.sim.st;
  if (k === 'tog' || k === 'esd') st.ctl[id] = st.ctl[id] ? 0 : 1;
  else if (k === 'act') { const p = PLANTS[App.mission.plant]; if (p.action) p.action(st, id, App.sim); }
});
plantCtl.addEventListener('input', e => {
  const i = e.target; if (i.type !== 'range') return;
  const c = ctlSpec(i.dataset.ctl), v = +i.value;
  if (c.kind === 'hmi') App.sim.hmiWrite(c.addr, Math.round(v * (c.scale || 1)));
  else App.sim.st[c.id] = v;
  i._drag = performance.now();
});
function updatePlant() {
  const p = PLANTS[App.mission.plant], st = App.sim.st;
  p.update($('#plantView'), st, App.sim.plc.io, App.sim);
  $$('#plantCtl [data-kind]').forEach(el => {
    const id = el.dataset.ctl, k = el.dataset.kind, c = ctlSpec(id);
    if (k === 'tog') { const on = !!st.ctl[id]; el.classList.toggle('on', on); const tv = el.querySelector('[data-tv]'); const t = on ? c.on : c.off; if (tv.textContent !== t) tv.textContent = t; }
    else if (k === 'esd') { const on = !!st.ctl[id]; el.classList.toggle('on', on); el.querySelector('[data-tv]').textContent = on ? '눌림(동작)' : '정상'; }
    else if (k === 'slider' || k === 'hmi') {
      const v = k === 'hmi' ? App.sim.plc.mem.D[parseOperand(c.addr).idx] / (c.scale || 1) : st[id];
      if (!(el._drag && performance.now() - el._drag < 400) && document.activeElement !== el) el.value = v;
      const sv = $(`[data-sv="${id}"]`); const t = (Math.round(v * 10) / 10) + (c.unit || '');
      if (sv.textContent !== t) sv.textContent = t;
    }
  });
}

/* =====================================================================
 * PLC 모드 / 스캔 제어
 * ===================================================================== */
function setMode(mode) {
  const sim = App.sim, plc = sim.plc;
  if (mode === 'RUN') {
    plc.compile(); renderLadder();
    if (plc.hasErrors) { toast(`⛔ 프로그램 오류 ${plc.errors.filter(e => e.level === 'error').length}건 — 수정 후 RUN 하세요`, 3000); return false; }
    if (plc.mode !== 'RUN') {
      while (sim.phase !== 'idle') sim.stepPhase();
      const m = plc.mem; m.M.fill(0); m.L.fill(0); m.Tbit.fill(0); m.Tcur.fill(0); m.Tacc.fill(0); m.Cbit.fill(0); m.Ccur.fill(0); m.Cinit.fill(0);
      plc.firstScan = true; plc.clearRuntime(); plc.runErrors = [];
      sim.log('이벤트', 'PLC RUN 모드 전환', 'event');
    }
  } else if (plc.mode !== 'STOP') { while (sim.phase !== 'idle') sim.stepPhase(); sim.log('이벤트', 'PLC STOP 모드 전환 (출력 OFF)', 'event'); }
  plc.mode = mode;
  updateHeader(); updateLadderMonitor();
  return true;
}
function updateHeader() {
  if (!App.sim) return;
  const run = App.sim.plc.mode === 'RUN';
  $('#btnRun').classList.toggle('on', run); $('#btnStop').classList.toggle('on', !run);
  $('#btnPause').classList.toggle('on', App.paused);
  $('#btnPause').textContent = App.paused ? '▶ 재개' : '⏸ 일시정지';
  const ec = App.errCount || { ne: 0, nw: 0 };
  $('#ladStatus').innerHTML = `<span class="pill ${run ? 'run' : 'stop'}">${run ? '온라인 모니터링 (RUN)' : '편집 (STOP)'}</span>` +
    (ec.ne ? ` <span class="pill err">오류 ${ec.ne}</span>` : '') + (ec.nw ? ` <span class="pill">경고 ${ec.nw}</span>` : '');
  $('#hwMode').textContent = `${App.sim.plc.mode}${App.paused ? ' · 일시정지' : ''}`;
}
$('#btnRun').onclick = () => setMode('RUN');
$('#btnStop').onclick = () => setMode('STOP');
$('#btnCont').onclick = () => { if (setMode('RUN') !== false) { App.paused = false; updateHeader(); } };
$('#btnPause').onclick = () => { App.paused = !App.paused; updateHeader(); };
$('#btnStep').onclick = () => {
  App.paused = true;
  App.sim.dt = App.scanMs / 1000;
  App.sim.stepPhase();
  if (App.tab !== 'scan') setTab('scan');
  updateHeader(); refreshAll();
};
$('#btnOne').onclick = () => { App.paused = true; App.sim.scan(App.scanMs / 1000); updateHeader(); refreshAll(); };
$('#btnReset').onclick = () => {
  App.sim.reset(); applyInit();
  if (App.sim.plc.mode === 'RUN') App.sim.plc.firstScan = true;
  toast('PLC 메모리·공정 상태를 초기화했습니다'); refreshAll(); if (App.tab !== 'mission') renderTab();
};
$('#selSpeed').onchange = e => { App.speed = +e.target.value; };
$('#selScan').onchange = e => { App.scanMs = +e.target.value; };

/* =====================================================================
 * ④ 모니터링·진단 탭
 * ===================================================================== */
const TABS = [['mission', '📋 미션'], ['io', 'I/O 테이블'], ['dev', '디바이스 모니터'], ['vars', '변수/설명'], ['alarm', '🔔 알람'], ['trend', '📈 트렌드'], ['scan', '⟳ Scan Cycle'], ['il', 'IL 편집'], ['result', '✔ 평가 결과']];
function setTab(t) {
  App.tab = t;
  renderTabBar();
  renderTab();
}
function renderTabBar() {
  const unack = App.sim ? App.sim.alarmLog.filter(a => !a.ack).length : 0;
  $('#monTabs').innerHTML = TABS.map(([k, n]) => `<button data-tab="${k}" class="${App.tab === k ? 'on' : ''}">${n}${k === 'alarm' && unack ? `<span class="bdg">${unack}</span>` : ''}</button>`).join('');
  App.lastUnack = unack;
}
$('#monTabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) setTab(b.dataset.tab); });
function renderTab() {
  const b = $('#monBody');
  ({ mission: renderMissionTab, io: renderIoTab, dev: renderDevTab, vars: renderVarsTab, alarm: renderAlarmTab, trend: renderTrendTab, scan: renderScanTab, il: renderIlTab, result: renderResultTab }[App.tab])(b);
}
function updateTab() {
  const unack = App.sim.alarmLog.filter(a => !a.ack).length;
  if (unack !== App.lastUnack) renderTabBar();
  ({ io: updateIoTab, dev: updateDevTab, alarm: updateAlarmTab, trend: drawTrend, scan: updateScanTab, mission: updateMissionTab }[App.tab] || (() => { }))();
}

/* --- 미션 탭 --- */
function renderMissionTab(b) {
  const m = App.mission, li = LEVEL_INFO[m.level], best = store.get('best', {})[m.id], p = PLANTS[m.plant], L = m.labels || {};
  b.innerHTML = `<div class="mission"><h3><span class="lvl" style="background:${li.color}">${m.level ? 'LEVEL ' + m.level : '자유 실습'}</span>${esc(m.id)} · ${esc(m.title)} ${best != null ? `<span class="best">🏆 최고 ${best}점</span>` : ''}</h3>
    <div class="brief">${m.brief}</div>
    <div class="cols"><div>
      ${m.reqs.length ? `<div class="sect">요구 사항</div><ul>${m.reqs.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
      <div class="acts">
        ${m.tests ? '<button class="pri" data-act="grade">✔ 자동 평가 실행</button>' : ''}
        ${m.hints && m.hints.length ? `<button data-act="hint">💡 힌트 (${App.hintShown}/${m.hints.length})</button>` : ''}
        ${m.answer ? '<button data-act="answer">📖 모범 답안</button>' : ''}
        ${m.diag ? '' : '<button data-act="clear">🗑 새로 작성</button>'}
        <button data-act="missions">📚 다른 미션</button>
      </div>
      ${(m.hints || []).slice(0, App.hintShown).map(h => `<div class="hint">💡 ${esc(h)}</div>`).join('')}
      ${m.diag ? '<div id="diagBox"></div>' : ''}
      ${m.tests ? `<div class="sect">자동 평가 시나리오 (${m.tests.length}개)</div><ul>${m.tests.map(t => `<li>${esc(t.name)} <small>(${t.pts}점)</small></li>`).join('')}</ul><small>시나리오 85점 + 로직 완성도 15점 (이중 코일·권장 명령·렁 설명)</small>` : ''}
    </div><div>
      <div class="sect">I/O 할당 — ${esc(p.name)}</div>
      <table class="t"><tr><th>주소</th><th>변수명</th><th>종류</th><th>설명</th></tr>
      ${p.io.map(e => `<tr><td class="mono">${e.addr}</td><td><b>${esc(L[e.addr] || e.name)}</b></td><td>${e.type}</td><td>${esc(e.desc)}</td></tr>`).join('')}
      ${(p.extraVars || []).map(e => `<tr><td class="mono">${e.addr}</td><td><b>${esc(e.name)}</b></td><td>변수</td><td>${esc(e.desc)}</td></tr>`).join('')}</table>
    </div></div></div>`;
  if (m.diag) renderDiag();
}
function updateMissionTab() { }
$('#monBody').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, m = App.mission;
  if (a === 'grade') doGrade();
  else if (a === 'hint') { App.hintShown = Math.min(m.hints.length, App.hintShown + 1); renderTab(); }
  else if (a === 'answer') showAnswer();
  else if (a === 'missions') showMissionPicker();
  else if (a === 'clear') modal('새로 작성', '현재 프로그램을 지우고 빈 프로그램으로 시작할까요? (실행 취소 가능)', [{ label: '취소' }, { label: '지우기', cls: 'danger', primary: true, onClick: () => { setProgram(newProgram()); setMode('STOP'); } }]);
  else if (a === 'diagSubmit') diagSubmit();
  else if (a === 'diagNext') diagNext();
  else if (a === 'ilApply') ilApply();
  else if (a === 'ilRegen') { App.ilDirty = false; renderTab(); }
  else if (a === 'ilSave') download(`plc_${m.id}.il`, $('#ilText').value, 'text/plain');
  else if (a === 'ilCopy') { navigator.clipboard && navigator.clipboard.writeText($('#ilText').value).then(() => toast('IL을 클립보드에 복사했습니다')); }
  else if (a === 'ackAll') { App.sim.alarmLog.forEach(x => x.ack = true); renderTab(); renderTabBar(); }
  else if (a === 'clrLog') { App.sim.alarmLog = []; renderTab(); renderTabBar(); }
  else if (a === 'ack') { const x = App.sim.alarmLog[+b.dataset.i]; if (x) x.ack = true; renderTab(); renderTabBar(); }
  else if (a === 'force') { const [d, w, bit, v] = b.dataset.f.split(','); setForce(d, +w, +bit, v === 'x' ? null : +v); renderTab(); }
  else if (a === 'aiForce') { const i = +b.dataset.ch; const inp = $(`[data-aif="${i}"]`); const v = inp.value.trim(); App.sim.plc.aiForce[i] = v === '' ? null : Math.max(-192, Math.min(16191, +v | 0)); App.sim.log('이벤트', `AI CH${i} 강제 ${v === '' ? '해제' : v}`, 'event'); renderTab(); }
  else if (a === 'aiRel') { App.sim.plc.aiForce[+b.dataset.ch] = null; renderTab(); }
  else if (a === 'watchAdd') watchAdd();
  else if (a === 'watchDel') { App.watch.splice(+b.dataset.i, 1); autosave(); renderTab(); }
  else if (a === 'devToggle') { const op = parseOperand(b.dataset.dev, App.vars); App.sim.plc.mem.setBit(op, !App.sim.plc.mem.getBit(op)); }
  else if (a === 'devWrite') { const inp = b.previousElementSibling; const op = parseOperand(b.dataset.dev, App.vars); App.sim.plc.mem.setWord(op, +inp.value | 0); toast(`${op.text} ← ${+inp.value | 0}`); }
  else if (a === 'varAdd') varAdd();
  else if (a === 'varDel') { App.userVars.splice(+b.dataset.i, 1); buildVars(); afterEdit(); renderTab(); }
  else if (a === 'gotoTab') setTab(b.dataset.t);
  else if (a === 'scanStep') $('#btnStep').click();
  else if (a === 'scanOne') $('#btnOne').click();
  else if (a === 'scanCont') $('#btnCont').click();
  else if (a === 'scanPause') { App.paused = true; updateHeader(); }
});

/* --- I/O 테이블 --- */
function renderIoTab(b) {
  const p = PLANTS[App.mission.plant], L = App.mission.labels || {};
  const rows = p.io.map(e => {
    let force = '';
    const m = /^P(\d{4})([0-9A-F])$/.exec(e.addr);
    if (m) {
      const w = +m[1], bit = parseInt(m[2], 16), d = w < 4 ? 'in' : 'out', fs = forceState(d, w, bit);
      force = `<div class="fbtns"><button data-act="force" data-f="${d},${w},${bit},0" class="${fs === 0 ? 'on' : ''}">강제 OFF</button><button data-act="force" data-f="${d},${w},${bit},x">해제</button><button data-act="force" data-f="${d},${w},${bit},1" class="${fs === 1 ? 'on' : ''}">강제 ON</button></div>`;
    } else if (/^U02\.0[0-3]$/.test(e.addr)) {
      const ch = +e.addr.slice(-1), f = App.sim.plc.aiForce[ch];
      force = `<div class="fbtns"><input data-aif="${ch}" style="width:70px" placeholder="0~16000" value="${f == null ? '' : f}"><button data-act="aiForce" data-ch="${ch}" class="${f != null ? 'on' : ''}">강제</button><button data-act="aiRel" data-ch="${ch}">해제</button></div>`;
    }
    return `<tr data-io="${e.addr}"><td class="mono">${e.addr}</td><td><b>${esc(L[e.addr] || e.name)}</b></td><td>${e.type}</td><td>${esc(e.desc)}</td><td class="mono ph"></td><td class="mono im"></td><td>${force}</td></tr>`;
  }).join('');
  b.innerHTML = `<table class="t"><tr><th>주소</th><th>변수명</th><th>종류</th><th>설명</th><th>현장(물리)값</th><th>PLC 이미지/메모리</th><th>강제 (Force)</th></tr>${rows}</table>
    <small>현장값 = 설비/배선 상태 · PLC 이미지 = Input Scan 시점에 읽은 값(강제 반영). 출력은 PLC 메모리 → Output Update → 현장 출력 순서입니다.</small>`;
  App.ioTabRows = $$('#monBody tr[data-io]').map(tr => ({ tr, a: tr.dataset.io, ph: tr.querySelector('.ph'), im: tr.querySelector('.im'), op: parseOperand(tr.dataset.io) }));
  updateIoTab();
}
function updateIoTab() {
  const plc = App.sim.plc, io = plc.io;
  const bit = v => v ? '<span class="val-on">ON</span>' : '<span class="val-off">OFF</span>';
  for (const r of App.ioTabRows || []) {
    let ph = '', im = '';
    const m = /^P(\d{4})([0-9A-F])$/.exec(r.a);
    if (m) {
      const w = +m[1], b = parseInt(m[2], 16);
      if (w < 4) { ph = bit((io.phyIn[w] >> b) & 1); im = bit((plc.mem.P[w] >> b) & 1); }
      else { im = bit((plc.mem.P[w] >> b) & 1); ph = bit((io.phyOut[w - 4] >> b) & 1); }
    } else if (/^U02\.0[0-3]$/.test(r.a)) {
      const ch = +r.a.slice(-1), raw = io.ai[ch], mA = App.sim.st.mA ? App.sim.st.mA[ch] : null;
      ph = `${raw}${mA != null ? ` (${mA.toFixed(2)} mA)` : ''}`; im = String(plc.mem.U[64 + ch]);
    } else if (/^U02\.0[89]$/.test(r.a)) {
      const i = +r.a.slice(-1); ph = 'b' + (io.ai[i] & 15).toString(2).padStart(4, '0'); im = 'b' + (plc.mem.U[64 + i] & 15).toString(2).padStart(4, '0');
    } else if (/^U03/.test(r.a)) {
      const ch = +r.a.slice(-1); im = String(plc.mem.U[96 + ch]); ph = `${io.ao[ch]} (${(4 + io.ao[ch] / 1000).toFixed(2)} mA)`;
    }
    if (r.ph.innerHTML !== ph) r.ph.innerHTML = ph;
    if (r.im.innerHTML !== im) r.im.innerHTML = im;
  }
}

/* --- 디바이스 모니터 --- */
function usedDevices() {
  const set = new Map();
  for (const rung of App.prog.rungs) for (const row of rung.cells) for (const c of row) if (c && c._ops) for (const op of c._ops) if (op.kind !== 'const') set.set(op.text, op);
  const ord = { P: 0, M: 1, K: 2, L: 3, F: 4, T: 5, C: 6, D: 7, U: 8 };
  return [...set.values()].sort((a, b) => (ord[a.area] - ord[b.area]) || a.text.localeCompare(b.text));
}
function devValueHTML(op, dev) {
  const m = App.sim.plc.mem;
  if (op.kind === 'bit') return `<span class="${m.getBit(op) ? 'val-on' : 'val-off'}">${m.getBit(op) ? 'ON' : 'OFF'}</span>`;
  if (op.kind === 'tc') {
    const i = op.idx;
    return op.area === 'T' ? `<span class="${m.Tbit[i] ? 'val-on' : 'val-off'}">${m.Tbit[i] ? 'ON' : 'OFF'}</span> 현재 ${m.Tcur[i]} / 설정 ${m.Tpre[i]} <small>(${timerBase(i)}ms)</small>`
      : `<span class="${m.Cbit[i] ? 'val-on' : 'val-off'}">${m.Cbit[i] ? 'ON' : 'OFF'}</span> 현재 ${m.Ccur[i]} / 설정 ${m.Cpre[i]}`;
  }
  const w = m.getWord(op);
  return `${w} <small class="mono">h${(w & 0xFFFF).toString(16).toUpperCase().padStart(4, '0')}</small>`;
}
function renderDevTab(b) {
  const used = usedDevices();
  const row = (dev, op, i) => {
    const e = App.vars.byAddr(op.text);
    const wr = op.kind === 'bit' ? (op.area === 'F' ? '' : `<button data-act="devToggle" data-dev="${esc(dev)}">반전</button>`) : (op.kind === 'word' && op.area !== 'F' ? `<input style="width:70px" value="0"><button data-act="devWrite" data-dev="${esc(dev)}">쓰기</button>` : '');
    return `<tr data-dev="${esc(dev)}"><td class="mono">${esc(op.text)}</td><td>${esc(e ? e.name : '')}</td><td class="dv">${devValueHTML(op, dev)}</td><td><small>${esc(e ? e.desc || '' : '')}</small></td><td class="fbtns">${wr}${i != null ? ` <button data-act="watchDel" data-i="${i}">✕</button>` : ''}</td></tr>`;
  };
  b.innerHTML = `<div class="ilbar"><b>워치 리스트</b><input id="watchIn" list="dlVars" placeholder="디바이스 추가 (예: D00100, T0000, M00010)" style="width:280px"><button data-act="watchAdd">추가</button><small>값 쓰기는 PLC 메모리를 직접 변경합니다 (온라인 모니터 쓰기)</small></div>
    <table class="t"><tr><th>디바이스</th><th>변수명</th><th>값</th><th>설명</th><th>조작</th></tr>
    ${App.watch.map((d, i) => { const op = parseOperand(d, App.vars); return op.err ? '' : row(d, op, i); }).join('') || '<tr><td colspan="5"><small>워치할 디바이스를 추가하세요</small></td></tr>'}
    <tr><th colspan="5">프로그램에서 사용 중인 디바이스 (${used.length})</th></tr>
    ${used.map(op => row(op.text, op, null)).join('')}</table>`;
  App.devRows = $$('#monBody tr[data-dev]').map(tr => ({ td: tr.querySelector('.dv'), op: parseOperand(tr.dataset.dev, App.vars), dev: tr.dataset.dev }));
}
function updateDevTab() {
  for (const r of App.devRows || []) { if (r.op.err) continue; const h = devValueHTML(r.op, r.dev); if (r.td.innerHTML !== h) r.td.innerHTML = h; }
}
function watchAdd() {
  const v = $('#watchIn').value.trim(); if (!v) return;
  const op = parseOperand(v, App.vars);
  if (op.err) return toast('⛔ ' + op.err);
  if (op.kind === 'const') return toast('상수는 워치할 수 없습니다');
  App.watch.push(v); autosave(); renderTab();
}

/* --- 변수/설명 --- */
function renderVarsTab(b) {
  b.innerHTML = `<div class="ilbar"><b>사용자 변수 추가</b><input id="vName" placeholder="변수명 (예: RUN_LATCH)" style="width:170px"><input id="vAddr" placeholder="주소 (예: M00000)" style="width:120px">
    <input id="vDesc" placeholder="설명" style="width:240px"><button data-act="varAdd" class="pri">추가</button><small>변수명은 래더 오퍼랜드에 주소 대신 입력할 수 있습니다</small></div>
    <table class="t"><tr><th>변수명</th><th>주소</th><th>종류</th><th>설명</th><th></th></tr>
    ${App.vars.list.map(e => `<tr><td><b>${esc(e.name)}</b></td><td class="mono">${esc(e.addr)}</td><td>${esc(e.type || '')}</td><td>${esc(e.desc || '')}</td><td>${e.sys ? '<small>설비</small>' : `<button data-act="varDel" data-i="${App.userVars.indexOf(App.userVars.find(u => u.name === e.name))}">삭제</button>`}</td></tr>`).join('')}
    ${Object.keys(SPECIAL).map(k => `<tr><td><b>${k}</b></td><td class="mono">${SPECIAL[k]}</td><td>특수</td><td>${SPECIAL_DESC[k]}</td><td><small>시스템</small></td></tr>`).join('')}</table>`;
}
function varAdd() {
  const name = $('#vName').value.trim(), addr = $('#vAddr').value.trim().toUpperCase(), desc = $('#vDesc').value.trim();
  if (!/^[A-Za-z_가-힣][A-Za-z0-9_가-힣]*$/.test(name)) return toast('변수명은 영문/한글/숫자/_ 로 구성하세요');
  if (!parseOperand(name).err) return toast('디바이스 주소와 같은 형식의 이름은 사용할 수 없습니다');
  if (App.vars.lookup(name)) return toast('이미 있는 변수명입니다');
  const op = parseOperand(addr);
  if (op.err || op.kind === 'const') return toast('⛔ 주소 오류: ' + (op.err || '상수 불가'));
  App.userVars.push({ name, addr: op.text, desc }); buildVars(); afterEdit(); renderTab();
}

/* --- 알람 --- */
function renderAlarmTab(b) {
  const s = App.sim, p = PLANTS[App.mission.plant];
  const active = p.alarms.filter(a => s.alarmActive[a.id]);
  b.innerHTML = `<div class="ilbar"><b>현재 활성 알람 ${active.length}건</b><button data-act="ackAll">전체 확인 (ACK)</button><button data-act="clrLog">기록 지우기</button><small>HMI Engine: 설비 상태·PLC 출력·고장 주입·운전 이벤트 기록</small></div>
    <div id="almActive">${active.map(a => `<div class="alm-${a.sev}">● ${esc(a.text)}</div>`).join('') || '<small>활성 알람 없음</small>'}</div>
    <table class="t" style="margin-top:8px"><tr><th>시간</th><th>구분</th><th>내용</th><th></th></tr>
    ${s.alarmLog.map((x, i) => [x, i]).reverse().slice(0, 300).map(([x, i]) => `<tr class="almrow ${x.ack ? '' : 'unack'}"><td class="mono">${fmtT(x.t)}</td><td class="alm-${x.sev}">${esc(x.type)}</td><td>${esc(x.text)}</td><td>${x.ack ? '' : `<button data-act="ack" data-i="${i}">ACK</button>`}</td></tr>`).join('')}</table>`;
  App.almLen = s.alarmLog.length;
}
function updateAlarmTab() { if (App.sim.alarmLog.length !== App.almLen) renderTab(); }

/* --- 트렌드 --- */
function renderTrendTab(b) {
  const p = PLANTS[App.mission.plant];
  b.innerHTML = `<div class="trendwrap"><canvas id="trendCv"></canvas><div class="legend"><b>트렌드 (0~100%)</b>
    ${p.trends.map((t, i) => `<label><input type="checkbox" data-tr="${i}" ${App.trendOn[i] ? 'checked' : ''}><i style="background:${t.color}"></i>${esc(t.name)}</label>`).join('')}
    <label>표시 구간 <select id="trWin">${[30, 60, 120, 180].map(w => `<option ${w === App.trendWin ? 'selected' : ''}>${w}</option>`).join('')}</select>초</label>
    <small>가상 시간 기준 0.2초 샘플링. 속도 ×5~×10으로 PID 응답을 빠르게 관찰하세요.</small></div></div>`;
  $$('[data-tr]', b).forEach(c => c.onchange = () => { App.trendOn[+c.dataset.tr] = c.checked; drawTrend(); });
  $('#trWin').onchange = e => { App.trendWin = +e.target.value; drawTrend(); };
  drawTrend();
}
function drawTrend() {
  const cv = $('#trendCv'); if (!cv) return;
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const pl = 34, pr = 8, pt = 8, pb = 20, w = W - pl - pr, h = H - pt - pb;
  const data = App.sim.trend, tEnd = Math.max(App.trendWin, App.sim.t), t0 = tEnd - App.trendWin;
  g.strokeStyle = '#1e293b'; g.fillStyle = '#64748b'; g.font = '10px sans-serif'; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const y = pt + h - h * i / 4; g.beginPath(); g.moveTo(pl, y); g.lineTo(pl + w, y); g.stroke(); g.fillText(i * 25 + '%', 4, y + 3); }
  const step = App.trendWin <= 60 ? 10 : 30;
  for (let t = Math.ceil(t0 / step) * step; t <= tEnd; t += step) { const x = pl + (t - t0) / App.trendWin * w; g.beginPath(); g.moveTo(x, pt); g.lineTo(x, pt + h); g.stroke(); g.fillText(fmtT(t).slice(0, 5), x - 14, H - 5); }
  const p = PLANTS[App.mission.plant];
  p.trends.forEach((tr, i) => {
    if (!App.trendOn[i]) return;
    g.strokeStyle = tr.color; g.lineWidth = 1.8; g.beginPath(); let first = true;
    for (const d of data) {
      if (d.t < t0) continue;
      const x = pl + (d.t - t0) / App.trendWin * w, y = pt + h - h * Math.max(0, Math.min(100, d.v[i])) / 100;
      if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y);
    }
    g.stroke();
  });
}

/* --- Scan Cycle --- */
function renderScanTab(b) {
  const p = PLANTS[App.mission.plant], L = App.mission.labels || {};
  const dio = p.io.filter(e => /^P/.test(e.addr));
  b.innerHTML = `<div class="scanwrap"><div>
    <div class="ilbar"><button data-act="scanStep" class="pri">⤼ Step Scan</button><button data-act="scanOne">⏭ 한 스캔 실행</button><button data-act="scanCont">⏵ 연속 RUN</button><button data-act="scanPause">⏸ 일시정지</button></div>
    <div class="scanflow"><div class="sbox" data-ph="input"><b>① Input Scan</b><small>외부 입력 → 입력 이미지</small></div><span class="sarrow">→</span>
      <div class="sbox" data-ph="exec"><b>② Program Execution</b><small id="scExec">렁 순서대로 실행</small></div><span class="sarrow">→</span>
      <div class="sbox" data-ph="output"><b>③ Output Update</b><small>출력 이미지 → 실제 출력</small></div><span class="sarrow">↻</span>
      <div class="sbox" data-ph="idle"><b>④ Repeat</b><small>공정 갱신 후 다음 스캔</small></div></div>
    <div id="scInfo"></div>
    <div class="hint" id="scExplain"></div></div>
    <div><table class="t imgtbl"><tr><th>주소</th><th>변수명</th><th>현장 값 (지금)</th><th>PLC 이미지</th></tr>
    ${dio.map(e => `<tr data-sa="${e.addr}"><td class="mono">${e.addr}</td><td>${esc(L[e.addr] || e.name)}</td><td class="f"></td><td class="i"></td></tr>`).join('')}</table>
    <small>Step 모드에서 Input Scan 이후 버튼을 누르면 "현장 값"은 바뀌어도 "PLC 이미지"는 다음 Input Scan 까지 바뀌지 않습니다. 출력도 Output Update 시점에만 현장에 반영됩니다.</small></div></div>`;
  App.scanRows = $$('#monBody tr[data-sa]').map(tr => ({ a: tr.dataset.sa, f: tr.querySelector('.f'), i: tr.querySelector('.i'), tr }));
  updateScanTab();
}
const scratchIo = { phyIn: new Uint16Array(4), phyOut: new Uint16Array(4), ai: new Int16Array(16), ao: new Int16Array(4) };
function updateScanTab() {
  const s = App.sim, plc = s.plc;
  $$('#monBody .sbox').forEach(x => x.classList.toggle('on', x.dataset.ph === s.phase));
  const ex = $('#scExec'); if (ex) ex.textContent = s.phase === 'exec' ? `렁 ${s.rungIdx + 1} / ${plc.prog.rungs.length} 실행 완료` : `렁 1~${plc.prog.rungs.length} 순서 실행`;
  const info = $('#scInfo');
  if (info) info.innerHTML = `<small>스캔 #${plc.scanCount} · 가상시간 ${fmtT(s.t)} · 스캔주기 ${(App.scanMs)}ms · 모드 ${plc.mode}${App.paused ? ' (일시정지)' : ''} · 현재 단계: <b>${phaseName()}</b></small>`;
  const expl = {
    idle: '다음 [Step Scan]에서 <b>Input Scan</b>이 실행됩니다. 설비의 현재 입력 상태(버튼, 센서, 피드백)를 읽어 입력 이미지 영역(P0000~P0003)에 복사합니다.',
    input: '입력 이미지가 갱신되었습니다. 이제 프로그램은 이 이미지 값만 사용합니다. 다음 단계에서 <b>렁 1</b>부터 위→아래, 왼쪽→오른쪽 순서로 실행됩니다.',
    exec: `렁 ${s.rungIdx + 1} 실행 결과가 래더에 표시됩니다 (주황색 하이라이트). 코일 결과는 아직 <b>출력 이미지</b>(메모리)에만 반영되어 있고 현장 출력은 변하지 않았습니다.`,
    output: '<b>Output Update</b>: 출력 이미지(P0004~P0007, U03)가 실제 출력 모듈로 전송되어 펌프·램프·밸브가 동작합니다. 이어서 공정 모델이 스캔 시간만큼 진행합니다.'
  }[s.phase];
  const ee = $('#scExplain'); if (ee && ee.innerHTML !== expl) ee.innerHTML = expl;
  const p = App.mission && PLANTS[App.mission.plant];
  if (p && App.scanRows) {
    p.sense(s.st, scratchIo, s);
    const bit = v => v ? '<span class="val-on">ON</span>' : '<span class="val-off">OFF</span>';
    for (const r of App.scanRows) {
      const { w, b } = ioBitIndex(r.a);
      let f, i;
      if (w < 4) { f = (scratchIo.phyIn[w] >> b) & 1; i = (plc.mem.P[w] >> b) & 1; }
      else { f = (plc.io.phyOut[w - 4] >> b) & 1; i = (plc.mem.P[w] >> b) & 1; }
      const fh = bit(f), ih = bit(i);
      if (r.f.innerHTML !== fh) r.f.innerHTML = fh; if (r.i.innerHTML !== ih) r.i.innerHTML = ih;
      r.f.classList.toggle('diff', f !== i); r.i.classList.toggle('diff', f !== i);
    }
  }
}

/* --- IL 편집 --- */
function renderIlTab(b) {
  const cur = $('#ilText');
  const text = App.ilDirty && cur ? cur.value : programToIL(App.prog);
  b.innerHTML = `<div class="ilbar"><b>IL (니모닉) — XGK 스타일</b><button data-act="ilApply" class="pri">IL → 래더 적용</button><button data-act="ilRegen">래더에서 다시 생성</button>
    <button data-act="ilSave">IL 파일 저장</button><button data-act="ilCopy">복사</button><span class="ilerr" id="ilErr"></span>
    <small>LOAD/AND/OR [NOT|P|N], LOAD&gt;= 등 비교, ANDB/ORB, MPUSH/MLOAD/MPOP, OUT/SET/RST, 응용명령 지원 · ';' 주석은 렁 설명</small></div>
    <textarea id="ilText" spellcheck="false">${esc(text)}</textarea>`;
  $('#ilText').addEventListener('input', () => { App.ilDirty = true; });
}
function ilApply() {
  const r = ilToProgram($('#ilText').value, App.prog.cols);
  if (r.errors.length) { $('#ilErr').textContent = '⛔ ' + r.errors.slice(0, 3).map(e => e.msg).join(' / '); return; }
  setProgram(r.prog);
  toast(`IL → 래더 변환 완료 (렁 ${r.prog.rungs.length}개)`);
}

/* --- 평가 결과 --- */
function renderResultTab(b) {
  const g = App.lastGrade;
  if (!g || g.mission !== App.mission.id) {
    b.innerHTML = App.mission.tests ? '<p>아직 평가하지 않았습니다. <button class="pri" data-act="grade">✔ 자동 평가 실행</button></p>' : '<p><small>이 미션은 자동 평가 시나리오가 없습니다.</small></p>';
    return;
  }
  b.innerHTML = gradeHTML(g.res);
}
function gradeHTML(res) {
  if (res.compileErrors.length) return `<p class="fail"><b>컴파일 오류 ${res.compileErrors.length}건</b> — 래더 편집기 하단의 오류 목록을 확인하세요.</p>${res.compileErrors.slice(0, 8).map(e => `<div>렁 ${e.ri + 1}: ${esc(e.msg)}</div>`).join('')}`;
  const fails = res.scenarios.filter(s => !s.pass);
  return `<div style="display:flex;gap:20px;align-items:center"><div class="score-big ${res.score >= 80 ? 'pass' : res.score >= 50 ? '' : 'fail'}">${res.score}<small style="font-size:16px">/100</small></div>
    <div>${res.score >= 95 ? '🏆 훌륭합니다! 모든 조건을 만족했습니다.' : res.score >= 80 ? '👍 대부분 통과했습니다. 남은 항목을 개선해 보세요.' : '🔧 실패한 시나리오를 확인하고 로직을 보완하세요.'}<br><small>평가 시간 ${res.ms ? res.ms.toFixed(0) : '-'} ms (가상 공정에서 시나리오별 독립 실행)</small></div></div>
    <table class="t" style="margin-top:8px"><tr><th>시험 시나리오</th><th>결과</th><th>점수</th><th>상세</th></tr>
    ${res.scenarios.map(s => `<tr><td>${esc(s.name)}</td><td class="${s.pass ? 'pass' : 'fail'}">${s.pass ? '✔ 통과' : '✘ 실패'}</td><td>${s.pass ? s.pts : 0}/${s.pts}</td><td>${s.pass ? '' : esc(s.msg) + (s.t != null ? ` <small>(t=${s.t}s)</small>` : '')}</td></tr>`).join('')}
    ${res.quality.map(q => `<tr><td>${esc(q.name)}</td><td class="${q.pass ? 'pass' : 'fail'}">${q.pass ? '✔' : '✘'}</td><td>${q.pts}/${q.max}</td><td>${esc(q.msg || '')}</td></tr>`).join('')}</table>
    ${fails.length ? `<div class="sect">개선점</div><ul>${fails.map(f => `<li><b>${esc(f.name)}</b>: ${esc(f.msg)}</li>`).join('')}</ul><small>힌트 버튼으로 단계별 힌트를 확인하거나, 고장 주입·강제 입력으로 해당 상황을 직접 재현해 보세요.</small>` : ''}`;
}
function doGrade() {
  const m = App.mission; if (!m.tests) return;
  toast('⏳ 자동 평가 실행 중...');
  setTimeout(() => {
    const t0 = performance.now();
    const res = gradeMission(m, App.prog, App.vars); res.ms = performance.now() - t0;
    App.lastGrade = { mission: m.id, res };
    const best = store.get('best', {});
    if (best[m.id] == null || res.score > best[m.id]) { best[m.id] = res.score; store.set('best', best); }
    setTab('result');
    modal(`자동 평가 결과 — ${m.id} ${m.title}`, gradeHTML(res), [{ label: '닫기', primary: true }], { wide: true });
  }, 40);
}
function showAnswer() {
  const m = App.mission;
  modal(`모범 답안 — ${m.id}`, `<p><small>모범 답안은 하나의 예시입니다. 요구 조건을 만족한다면 다른 구성도 정답입니다.</small></p><pre class="mono" style="background:#070d19;padding:10px;border-radius:6px;max-height:50vh;overflow:auto">${esc(m.answer)}</pre>`,
    [{ label: '닫기' }, { label: '래더로 불러오기 (현재 프로그램 덮어쓰기)', cls: 'pri', primary: true, onClick: () => { const r = ilToProgram(m.answer); setProgram(r.prog); toast('모범 답안을 불러왔습니다 (Ctrl+Z 로 되돌리기)'); } }], { wide: true });
}

/* =====================================================================
 * 고장 진단 미션
 * ===================================================================== */
function startDiag() {
  App.diag = { round: 0, total: App.mission.diag.rounds, score: 0, fault: null, answered: false, last: null };
  diagNext();
}
function diagNext() {
  const d = App.diag, m = App.mission;
  if (d.round >= d.total) return;
  d.round++; d.answered = false;
  for (const id of [...App.sim.hidden]) App.sim.setFault(id, false, true);
  App.sim.reset(); applyInit();
  setMode('RUN'); App.paused = false;
  const pool = m.diag.faults.filter(f => f !== d.last);
  d.fault = pool[Math.floor(Math.random() * pool.length)]; d.last = d.fault;
  App.sim.setFault(d.fault, true, true);
  App.sim.log('이벤트', `진단 라운드 ${d.round} 시작 (숨겨진 고장 주입)`, 'event');
  if (App.tab === 'mission') renderTab();
  updateHeader();
}
function renderDiag() {
  const d = App.diag, box = $('#diagBox'); if (!d || !box) return;
  const p = PLANTS[App.mission.plant];
  const f = p.faults.find(x => x.id === d.fault);
  box.innerHTML = `<div class="quiz"><b>🔍 진단 라운드 ${d.round} / ${d.total}</b> · 점수 <b>${d.score}</b>
    <p>설비를 운전(START, 자동 전환, SV 변경 등)하며 증상을 관찰하고, I/O·래더·트렌드·알람을 근거로 원인을 고르세요.</p>
    ${d.answered ? '' : `<select id="diagSel"><option value="">— 고장 원인 선택 —</option>${p.faults.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select> <button class="pri" data-act="diagSubmit">제출</button>`}
    ${d.answered ? `<div class="res ${d.correct ? 'ok' : 'ng'}">${d.correct ? '✔ 정답입니다!' : `✘ 오답 (선택: ${esc((p.faults.find(x => x.id === d.picked) || {}).name || '')})`}<br>
      <b>실제 고장:</b> ${esc(f.name)}<br><small>${esc(f.desc)}</small><br><b>진단 단서:</b> ${esc(f.clue)}</div>
      ${d.round < d.total ? '<button class="pri" data-act="diagNext" style="margin-top:8px">다음 라운드 ▶</button>' : `<p><b>최종 점수: ${d.score} / ${d.total * 20}</b> <button data-act="diagRestart">다시 도전</button></p>`}` : ''}</div>`;
  const rb = box.querySelector('[data-act="diagRestart"]');
  if (rb) rb.onclick = () => { startDiag(); renderTab(); };
}
function diagSubmit() {
  const d = App.diag, v = $('#diagSel').value;
  if (!v) return toast('고장 원인을 선택하세요');
  d.picked = v; d.correct = v === d.fault; d.answered = true;
  if (d.correct) d.score += 20;
  if (d.round >= d.total) {
    const best = store.get('best', {}); const m = App.mission.id;
    if (best[m] == null || d.score > best[m]) { best[m] = d.score; store.set('best', best); }
  }
  renderTab();
}

/* =====================================================================
 * 미션 선택 / 도움말 / 파일
 * ===================================================================== */
function showMissionPicker() {
  const best = store.get('best', {});
  const lv = [1, 2, 3, 4, 5, 0];
  const body = lv.map(l => `<div class="lvh" style="color:${LEVEL_INFO[l].color}">${LEVEL_INFO[l].name}</div><div class="mgrid">${MISSIONS.filter(m => m.level === l).map(m => `<button class="mcard ${App.mission.id === m.id ? 'cur' : ''}" data-mid="${m.id}"><small>${m.id} · ${esc(PLANTS[m.plant].name)}</small><b>${esc(m.title)}</b>${best[m.id] != null ? `<span class="sc">🏆 ${best[m.id]}점</span>` : (m.tests ? '<span class="sc" style="color:#64748b">미평가</span>' : m.diag ? '<span class="sc" style="color:#64748b">진단 퀴즈</span>' : '')}</button>`).join('')}</div>`).join('');
  modal('미션 선택 — 난이도별 커리큘럼', body, [{ label: '닫기' }], { wide: true });
  $$('#mBody [data-mid]').forEach(b => b.onclick = () => { closeModal(); loadMission(b.dataset.mid); });
}
$('#btnMission').onclick = showMissionPicker;
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: type || 'application/json' }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
$('#btnSave').onclick = () => { saveNow(); toast('💾 브라우저에 저장했습니다 (미션별 자동 저장)'); };
$('#btnExport').onclick = () => {
  const m = App.mission;
  modal('내보내기', `<p>현재 프로그램을 파일로 저장합니다.</p><ul><li><b>프로젝트(JSON)</b>: 래더 구조, 렁 설명, 사용자 변수, 워치 리스트 포함</li><li><b>IL 텍스트</b>: 니모닉 리스트 (다른 PC에서 IL 편집 탭으로 불러오기 가능)</li></ul><p class="notice">※ XG5000 프로젝트(.xgwx) 형식과는 호환되지 않습니다.</p>`,
    [{ label: '취소' }, { label: 'IL 텍스트 (.il)', onClick: () => download(`plc_${m.id}.il`, programToIL(App.prog), 'text/plain') },
    { label: '프로젝트 (.json)', cls: 'pri', primary: true, onClick: () => download(`plc_${m.id}.json`, JSON.stringify({ format: 'plcsim-project', version: 1, mission: m.id, plant: m.plant, prog: serializeProgram(App.prog), userVars: App.userVars, watch: App.watch, il: programToIL(App.prog), savedAt: new Date().toISOString() }, null, 1)) }]);
};
$('#btnImport').onclick = () => $('#fileIn').click();
$('#fileIn').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    const text = String(rd.result);
    try {
      if (/\.json$/i.test(f.name)) {
        const j = JSON.parse(text);
        if (j.format !== 'plcsim-project' || !j.prog) throw new Error('이 시뮬레이터의 프로젝트 파일이 아닙니다');
        if (j.plant && j.plant !== App.mission.plant) {
          const target = MISSIONS.find(x => x.id === j.mission && !x.diag) || MISSIONS.find(x => x.id === 'F-' + j.plant);
          if (target) loadMission(target.id);
        }
        App.userVars = Array.isArray(j.userVars) ? j.userVars.filter(v => v && v.name && v.addr) : [];
        App.watch = Array.isArray(j.watch) ? j.watch.map(String) : App.watch;
        buildVars(); setProgram(deserializeProgram(j.prog));
        toast(`가져오기 완료: ${f.name}`);
      } else {
        const r = ilToProgram(text, App.prog.cols);
        if (r.errors.length) throw new Error(r.errors.slice(0, 2).map(x => x.msg).join(' / '));
        setProgram(r.prog); toast(`IL 가져오기 완료: 렁 ${r.prog.rungs.length}개`);
      }
    } catch (err) { toast('⛔ 가져오기 실패: ' + err.message, 4000); }
  };
  rd.readAsText(f, 'utf-8');
  e.target.value = '';
};
function showHelp() {
  modal('도움말 — PLC 가상 실습 시뮬레이터', `<div class="help">
  <p class="notice">본 프로그램은 LS ELECTRIC(구 LS산전) XGK 계열 PLC 학습을 돕기 위한 <b>비공식 교육용 독립 구현</b>입니다. XG5000 프로젝트와 호환되지 않으며, 실제 제품의 명령어 체계·실행 규칙과 다를 수 있습니다. 실제 설비의 비상정지·SIS/ESD·안전 인터록을 대체하지 않으며, 초기 버전은 가상 출력만 사용합니다.</p>
  <h4>빠른 시작</h4><ol><li>상단 <b>미션</b> 버튼으로 과제 선택 (LEVEL 1 부터 권장)</li><li>② 래더 편집기에서 도구 선택 → 셀 클릭으로 접점·코일 배치 (더블클릭: 수정)</li><li><b>▶ RUN</b> → ③ 공정 화면의 버튼·스위치로 운전, 래더 전원 흐름(초록색) 확인</li><li>④ <b>미션 탭 → 자동 평가</b>로 채점, 실패 항목은 힌트·고장 주입으로 재현</li></ol>
  <h4>단축키</h4><table><tr><td>F3 / F4</td><td>a접점 / b접점</td><td>⇧F3 / ⇧F4</td><td>상승 / 하강 에지 접점</td></tr><tr><td>F5 / F6</td><td>가로선 / 세로선(토글)</td><td>F7</td><td>비교 접점</td></tr>
  <tr><td>F9 / ⇧F9</td><td>코일 / 반전 코일</td><td>F10</td><td>응용명령</td></tr><tr><td>Enter</td><td>셀 편집</td><td>Del</td><td>셀(또는 세로선) 삭제</td></tr><tr><td>방향키</td><td>커서 이동</td><td>Ins</td><td>아래에 새 렁</td></tr><tr><td>Ctrl+Z / Y</td><td>실행 취소 / 다시</td><td>Ctrl+S</td><td>저장</td></tr></table>
  <h4>래더 규칙</h4><ul><li>각 렁의 마지막 열은 출력 열 — 코일·응용명령만 배치</li><li><b>세로선</b>은 선택한 셀의 <b>오른쪽 경계</b>에서 아래 행과 연결 (OR 분기)</li><li>전원은 왼쪽 → 오른쪽으로만 흐릅니다. 렁은 위 → 아래 순서로 실행됩니다.</li></ul>
  <h4>디바이스 (XGK 스타일)</h4><table><tr><th>영역</th><th>예</th><th>설명</th></tr><tr><td>P</td><td>P00000, P00040</td><td>입출력 (워드4자리+비트16진). 슬롯0 DI: P0000~P0003, 슬롯1 DO: P0004~P0007</td></tr>
  <tr><td>M / K / L</td><td>M00010</td><td>내부 릴레이 / 킵 / 링크</td></tr><tr><td>F</td><td>_ON, _1ON, _T1S</td><td>특수 릴레이 (읽기 전용)</td></tr><tr><td>T / C</td><td>T0000, C0000</td><td>타이머(0~199: 100ms, 200~255: 10ms) / 카운터 — 워드로 쓰면 현재값</td></tr>
  <tr><td>D</td><td>D00100, D00100.3</td><td>데이터 레지스터 (워드, .비트)</td></tr><tr><td>U</td><td>U02.00, U02.08.0</td><td>특수모듈: AI 0~16000(4~20mA), U02.08 단선, U02.09 범위초과, AO U03.xx</td></tr><tr><td>상수</td><td>100, h00FF</td><td>10진 / 16진</td></tr></table>
  <h4>명령어</h4><table>${Object.keys(FN_SPECS).filter(k => !FN_SPECS[k].pulse).map(k => `<tr><td class="mono">${k} ${FN_SPECS[k].names.join(' ')}</td><td>${esc(FN_SPECS[k].help)}</td></tr>`).join('')}
  <tr><td class="mono">MOVP, ADDP …</td><td>P 접미 명령: 입력 상승 에지에서 1회 실행</td></tr><tr><td class="mono">LOAD= &lt;&gt; &gt; &gt;= &lt; &lt;=</td><td>비교 접점 (워드/상수)</td></tr></table>
  <h4>Scan Cycle</h4><p>Input Scan → Program Execution(렁 순서) → Output Update → Repeat. <b>Step Scan</b> 버튼으로 각 단계와 렁별 실행 결과를 확인할 수 있습니다.</p>
  <h4>강제 입출력 / 고장 주입</h4><p>① 하드웨어의 LED 또는 입출력 목록을 클릭하면 강제 ON → 강제 OFF → 해제 순서로 바뀝니다. ④ I/O 테이블에서도 강제 및 아날로그 값 강제가 가능합니다. ③ 공정 화면 하단 ⚡ 고장 주입으로 센서 고착·단선·과부하·피드백 불량 등을 재현합니다.</p>
  </div>`, [{ label: '닫기', primary: true }], { wide: true, noFocus: true });
}
$('#btnHelp').onclick = showHelp;
// 데스크톱(Electron)판에서는 설치판 다운로드 버튼 숨김
if (/Electron/i.test(navigator.userAgent)) $('#btnDownload').remove();

/* =====================================================================
 * 키보드
 * ===================================================================== */
document.addEventListener('keydown', e => {
  if (App.modalOpen) {
    if (e.key === 'Escape') { closeModal(); e.preventDefault(); }
    else if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && App.modalPrimary) {
      e.preventDefault();
      const btns = $$('#mFoot button'); const b = btns[btns.length - 1]; if (b) b.click();
    }
    return;
  }
  const tag = (e.target.tagName || '').toLowerCase();
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); $('#btnSave').click(); return; }
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
    return;
  }
  const { ri, r, c } = App.cursor;
  const map = { F3: e.shiftKey ? 'P' : 'NO', F4: e.shiftKey ? 'N' : 'NC', F5: 'H', F6: 'V', F7: 'CMP', F9: e.shiftKey ? 'OUTN' : 'OUT', F10: 'FN' };
  if (map[e.key]) { e.preventDefault(); applyTool(map[e.key], ri, r, c); return; }
  switch (e.key) {
    case 'ArrowLeft': e.preventDefault(); moveCursor(0, -1); break;
    case 'ArrowRight': e.preventDefault(); moveCursor(0, 1); break;
    case 'ArrowUp': e.preventDefault(); moveCursor(-1, 0); break;
    case 'ArrowDown': e.preventDefault(); moveCursor(1, 0); break;
    case 'Delete': case 'Backspace': e.preventDefault(); applyTool('DEL', ri, r, c); break;
    case 'Enter': e.preventDefault(); editCell(ri, r, c); break;
    case 'Escape': App.tool = 'select'; renderToolbar(); break;
    case 'Insert': e.preventDefault(); rungAction('ins', ri); break;
  }
});

/* =====================================================================
 * 실행 루프
 * ===================================================================== */
function refreshAll() {
  updateLadderMonitor(); updateRack(); updateHwInfo(); updatePlant(); updateTab(); updateHeader();
}
let lastT = performance.now(), acc = 0, lastUi = 0, lastTab = 0;
function frame(now) {
  const el = Math.min(100, now - lastT); lastT = now;
  const sim = App.sim;
  if (sim && !App.paused) {
    acc += el * App.speed;
    const step = App.scanMs; let n = 0; const t0 = performance.now();
    while (acc >= step) {
      sim.scan(step / 1000); acc -= step; n++;
      if (performance.now() - t0 > 25) { acc = 0; break; }
    }
    if (n) App.realScanUs = (performance.now() - t0) * 1000 / n;
  }
  if (sim && now - lastUi > 33) {
    lastUi = now;
    updateLadderMonitor(); updateRack(); updatePlant();
    if (now - lastTab > 150) { lastTab = now; updateHwInfo(); updateTab(); }
  }
  requestAnimationFrame(frame);
}

/* 시작 */
(function boot() {
  const last = store.get('last', 'L1-1');
  loadMission(MISSIONS.find(m => m.id === last) ? last : 'L1-1');
  requestAnimationFrame(frame);
  if (!store.get('welcomed', false)) { store.set('welcomed', true); setTimeout(showHelp, 300); }
  window.addEventListener('resize', () => { if (App.tab === 'trend') drawTrend(); });
})();
