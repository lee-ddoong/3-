'use strict';
/* =====================================================================
 * engine.js — I/O Engine + Ladder Engine + IL 변환 (XGK 스타일 교육용)
 * 실제 XGK/XG5000의 동작을 단순화한 교육용 독립 구현입니다.
 * ===================================================================== */

const COLS_DEFAULT = 10;

/* XGK 특수 릴레이(F) — 교육용 부분 구현 */
const SPECIAL = {
  _T20MS: 'F00090', _T100MS: 'F00091', _T200MS: 'F00092', _T1S: 'F00093', _T2S: 'F00094',
  _T10S: 'F00095', _T20S: 'F00096', _T60S: 'F00097', _ON: 'F00099', _OFF: 'F0009A',
  _1ON: 'F0009B', _1OFF: 'F0009C'
};
const SPECIAL_DESC = {
  _ON: '상시 ON', _OFF: '상시 OFF', _1ON: '첫 스캔만 ON', _1OFF: '첫 스캔만 OFF',
  _T20MS: '20ms 클럭', _T100MS: '100ms 클럭', _T200MS: '200ms 클럭', _T1S: '1초 클럭',
  _T2S: '2초 클럭', _T10S: '10초 클럭', _T20S: '20초 클럭', _T60S: '60초 클럭'
};
const AREA_WORDS = { P: 128, M: 256, K: 64, L: 64, F: 64 };
const T_COUNT = 256, C_COUNT = 256, D_COUNT = 10000;

/** 타이머 시간 단위(ms): 교육용 고정 파라미터 */
function timerBase(idx) { return idx < 200 ? 100 : 10; }

function pad(n, w) { return String(n).padStart(w, '0'); }

/* ---------------------------------------------------------------------
 * 오퍼랜드 해석
 * --------------------------------------------------------------------- */
function parseOperand(text, vars) {
  if (text == null) return { err: '오퍼랜드가 없습니다' };
  const raw = String(text).trim();
  if (!raw) return { err: '오퍼랜드가 없습니다' };
  let s = raw.toUpperCase();
  if (SPECIAL[s]) s = SPECIAL[s];
  else if (vars) { const a = vars.lookup(raw); if (a) s = a.toUpperCase(); }
  let m;
  if ((m = /^-?\d+$/.exec(s))) {
    let v = parseInt(s, 10);
    if (v < -32768 || v > 65535) return { err: '상수 범위(-32768~65535) 초과' };
    if (v > 32767) v -= 65536;
    return { kind: 'const', value: v, text: String(v) };
  }
  if ((m = /^H([0-9A-F]{1,4})$/.exec(s))) {
    let v = parseInt(m[1], 16); if (v > 32767) v -= 65536;
    return { kind: 'const', value: v, text: 'h' + m[1] };
  }
  if ((m = /^([PMKLF])(\d{4})([0-9A-F])$/.exec(s))) {
    const w = +m[2];
    if (w >= AREA_WORDS[m[1]]) return { err: `${m[1]} 영역 범위 초과 (최대 ${m[1]}${pad(AREA_WORDS[m[1]] - 1, 4)}F)` };
    return { kind: 'bit', area: m[1], word: w, bit: parseInt(m[3], 16), text: s };
  }
  if ((m = /^([PMKLF])(\d{4})$/.exec(s))) {
    const w = +m[2];
    if (w >= AREA_WORDS[m[1]]) return { err: `${m[1]} 영역 범위 초과` };
    return { kind: 'word', area: m[1], idx: w, text: s };
  }
  if ((m = /^([TC])(\d{4})$/.exec(s))) {
    const i = +m[2];
    if (i >= 256) return { err: `${m[1]}0000~${m[1]}0255 까지만 지원합니다` };
    return { kind: 'tc', area: m[1], idx: i, text: s };
  }
  if ((m = /^D(\d{5})$/.exec(s))) {
    const i = +m[1]; if (i >= D_COUNT) return { err: 'D00000~D09999 까지만 지원합니다' };
    return { kind: 'word', area: 'D', idx: i, text: s };
  }
  if ((m = /^D(\d{5})\.([0-9A-F])$/.exec(s))) {
    const i = +m[1]; if (i >= D_COUNT) return { err: 'D 영역 범위 초과' };
    return { kind: 'bit', area: 'D', word: i, bit: parseInt(m[2], 16), text: s };
  }
  if ((m = /^U([0-9A-F]{2})\.(\d{2})$/.exec(s))) {
    const sl = parseInt(m[1], 16), w = +m[2];
    if (sl >= 16 || w >= 32) return { err: 'U 디바이스 범위 초과 (U00.00~U0F.31)' };
    return { kind: 'word', area: 'U', idx: sl * 32 + w, text: s };
  }
  if ((m = /^U([0-9A-F]{2})\.(\d{2})\.([0-9A-F])$/.exec(s))) {
    const sl = parseInt(m[1], 16), w = +m[2];
    if (sl >= 16 || w >= 32) return { err: 'U 디바이스 범위 초과' };
    return { kind: 'bit', area: 'U', word: sl * 32 + w, bit: parseInt(m[3], 16), text: s };
  }
  return { err: `알 수 없는 디바이스/변수: ${raw}` };
}

/** 오퍼랜드 종류 검사 */
function checkArgKind(kind, op) {
  if (op.err) return op.err;
  switch (kind) {
    case 'bitR': return (op.kind === 'bit' || op.kind === 'tc') ? null : '비트 디바이스(P/M/K/L/F/T/C 등)가 필요합니다';
    case 'bitW':
      if (op.kind !== 'bit') return '쓰기 가능한 비트 디바이스가 필요합니다';
      if (op.area === 'F') return 'F(특수 릴레이) 영역은 쓰기 불가';
      return null;
    case 'rst':
      if (op.kind === 'const') return '상수는 리셋할 수 없습니다';
      if (op.area === 'F') return 'F 영역은 쓰기 불가';
      return null;
    case 'T': return (op.kind === 'tc' && op.area === 'T') ? null : '타이머 디바이스(T0000~T0255)가 필요합니다';
    case 'C': return (op.kind === 'tc' && op.area === 'C') ? null : '카운터 디바이스(C0000~C0255)가 필요합니다';
    case 'src': return (op.kind === 'const' || op.kind === 'word' || op.kind === 'tc') ? null : '워드 디바이스 또는 상수가 필요합니다';
    case 'dst':
      if (!(op.kind === 'word' || op.kind === 'tc')) return '쓰기 가능한 워드 디바이스가 필요합니다';
      if (op.area === 'F') return 'F 영역은 쓰기 불가';
      return null;
    case 'dstD': return (op.kind === 'word' && op.area === 'D' && op.idx <= D_COUNT - 5) ? null : 'D 영역 워드(연속 5워드 사용)가 필요합니다';
  }
  return null;
}

/* ---------------------------------------------------------------------
 * 명령어 사양
 * --------------------------------------------------------------------- */
const FN_SPECS = {
  TON: { args: ['T', 'src'], names: ['타이머', '설정값'], help: '온 딜레이 타이머: 입력 ON 후 설정시간 경과 시 T 접점 ON' },
  TOFF: { args: ['T', 'src'], names: ['타이머', '설정값'], help: '오프 딜레이 타이머: 입력 OFF 후 설정시간 동안 T 접점 ON 유지' },
  TMR: { args: ['T', 'src'], names: ['타이머', '설정값'], help: '적산 타이머: 입력 ON 시간 누적, RST로 리셋' },
  TMON: { args: ['T', 'src'], names: ['타이머', '설정값'], help: '모노스테이블: 입력 상승 시 설정시간 동안 ON' },
  CTU: { args: ['C', 'src'], names: ['카운터', '설정값'], help: '업 카운터: 입력 상승 에지마다 +1, 설정값 이상이면 C 접점 ON (RST로 리셋)' },
  CTD: { args: ['C', 'src'], names: ['카운터', '설정값'], help: '다운 카운터: 설정값에서 상승 에지마다 -1, 0이면 C 접점 ON' },
  MOV: { args: ['src', 'dst'], names: ['S', 'D'], help: '전송: S → D' },
  ADD: { args: ['src', 'src', 'dst'], names: ['S1', 'S2', 'D'], help: '덧셈: S1 + S2 → D' },
  SUB: { args: ['src', 'src', 'dst'], names: ['S1', 'S2', 'D'], help: '뺄셈: S1 - S2 → D' },
  MUL: { args: ['src', 'src', 'dst'], names: ['S1', 'S2', 'D'], help: '곱셈: S1 × S2 → D(하위), D+1(상위) 32비트' },
  DIV: { args: ['src', 'src', 'dst'], names: ['S1', 'S2', 'D'], help: '나눗셈: S1 ÷ S2 → D(몫), D+1(나머지)' },
  INC: { args: ['dst'], names: ['D'], help: '1 증가: D + 1 → D' },
  DEC: { args: ['dst'], names: ['D'], help: '1 감소: D - 1 → D' },
  PID: { args: ['src', 'src', 'dst', 'dstD'], names: ['SV', 'PV', 'MV', '파라미터'], help: '교육용 간소화 PID: 파라미터 D+0 Kp(×0.01), D+1 Ti(0.1s), D+2 Td(0.1s), D+3 방향(0=역동작,1=정동작), D+4 PV스팬(0이면 16000). MV 0~16000' }
};
['MOV', 'ADD', 'SUB', 'MUL', 'DIV', 'INC', 'DEC'].forEach(k => {
  FN_SPECS[k + 'P'] = Object.assign({}, FN_SPECS[k], { pulse: true, help: FN_SPECS[k].help + ' (입력 상승 에지 1회 실행)' });
});
const CMP_OPS = ['=', '<>', '>', '>=', '<', '<='];
const COIL_OPS = { OUT: 'bitW', OUTN: 'bitW', SET: 'bitW', RST: 'rst' };

/* ---------------------------------------------------------------------
 * 변수(심볼) 테이블
 * --------------------------------------------------------------------- */
class VarTable {
  constructor(list) { this.set(list || []); }
  set(list) {
    this.list = list; this.map = new Map(); this.byAddrMap = new Map();
    for (const e of list) {
      if (e.name) this.map.set(e.name.toUpperCase(), e.addr);
      if (e.addr && !this.byAddrMap.has(e.addr.toUpperCase())) this.byAddrMap.set(e.addr.toUpperCase(), e);
    }
  }
  lookup(name) { return this.map.get(String(name).trim().toUpperCase()) || null; }
  byAddr(addr) { return this.byAddrMap.get(String(addr).toUpperCase()) || null; }
}

/* ---------------------------------------------------------------------
 * 메모리 (디바이스 영역)
 * --------------------------------------------------------------------- */
class Memory {
  constructor() { this.reset(); }
  reset() {
    this.P = new Uint16Array(AREA_WORDS.P); this.M = new Uint16Array(AREA_WORDS.M);
    this.K = new Uint16Array(AREA_WORDS.K); this.L = new Uint16Array(AREA_WORDS.L);
    this.F = new Uint16Array(AREA_WORDS.F);
    this.D = new Int16Array(D_COUNT); this.U = new Int16Array(16 * 32);
    this.Tbit = new Uint8Array(T_COUNT); this.Tcur = new Int32Array(T_COUNT);
    this.Tacc = new Float64Array(T_COUNT); this.Tpre = new Int32Array(T_COUNT);
    this.Cbit = new Uint8Array(C_COUNT); this.Ccur = new Int32Array(C_COUNT);
    this.Cpre = new Int32Array(C_COUNT); this.Cdown = new Uint8Array(C_COUNT); this.Cinit = new Uint8Array(C_COUNT);
  }
  arr(area) { return this[area]; }
  getBit(op) {
    switch (op.kind) {
      case 'bit': return (this[op.area][op.word] >> op.bit) & 1;
      case 'tc': return op.area === 'T' ? this.Tbit[op.idx] : this.Cbit[op.idx];
      case 'const': return op.value ? 1 : 0;
      case 'word': return this.getWord(op) ? 1 : 0;
    }
    return 0;
  }
  setBit(op, v) {
    if (op.kind === 'bit') {
      const a = this[op.area];
      if (v) a[op.word] |= (1 << op.bit); else a[op.word] &= ~(1 << op.bit);
    } else if (op.kind === 'tc') {
      if (op.area === 'T') this.Tbit[op.idx] = v ? 1 : 0; else this.Cbit[op.idx] = v ? 1 : 0;
    }
  }
  getWord(op) {
    switch (op.kind) {
      case 'const': return op.value;
      case 'word': {
        const v = this[op.area][op.idx];
        return (op.area === 'D' || op.area === 'U') ? v : (v > 32767 ? v - 65536 : v);
      }
      case 'tc': return op.area === 'T' ? this.Tcur[op.idx] : this.Ccur[op.idx];
      case 'bit': return this.getBit(op);
    }
    return 0;
  }
  setWord(op, v) {
    v = Math.trunc(v) | 0;
    if (op.kind === 'word') this[op.area][op.idx] = v;
    else if (op.kind === 'tc') {
      v = Math.max(0, Math.min(32767, v));
      if (op.area === 'T') this.Tcur[op.idx] = v; else this.Ccur[op.idx] = v;
    } else if (op.kind === 'bit') this.setBit(op, v);
  }
  /** 32비트 연산용 다음 워드 */
  nextWord(op) {
    if (op.kind === 'word' && (op.area === 'D' || op.area === 'U')) {
      const max = op.area === 'D' ? D_COUNT : 512;
      if (op.idx + 1 < max) return { kind: 'word', area: op.area, idx: op.idx + 1 };
    }
    return null;
  }
}

/* ---------------------------------------------------------------------
 * 프로그램 구조
 *  prog = { cols, rungs:[{comment, rows, cells[r][c], v[r][c]}] }
 *  cell = {type:'contact'|'cmp'|'h'|'coil'|'fn', op, args:[...]}
 *  v[r][c] = 행 r 과 r+1 을 열 c 의 오른쪽 경계에서 연결하는 세로선
 * --------------------------------------------------------------------- */
function newRung(cols, rows) {
  rows = rows || 1;
  return {
    comment: '', rows,
    cells: Array.from({ length: rows }, () => new Array(cols).fill(null)),
    v: Array.from({ length: rows }, () => new Array(cols).fill(false))
  };
}
function newProgram() { return { cols: COLS_DEFAULT, rungs: [newRung(COLS_DEFAULT, 1)] }; }

function serializeProgram(prog) {
  return {
    cols: prog.cols,
    rungs: prog.rungs.map(r => ({
      comment: r.comment || '', rows: r.rows,
      cells: r.cells.map(row => row.map(c => c ? { type: c.type, op: c.op || '', args: (c.args || []).slice() } : null)),
      v: r.v.map(row => row.map(Boolean))
    }))
  };
}
function deserializeProgram(o) {
  const cols = Math.max(4, Math.min(30, o.cols | 0 || COLS_DEFAULT));
  const prog = { cols, rungs: [] };
  for (const r of (o.rungs || [])) {
    const rows = Math.max(1, r.rows | 0 || (r.cells ? r.cells.length : 1));
    const rung = newRung(cols, rows); rung.comment = r.comment || '';
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const c = r.cells && r.cells[i] && r.cells[i][j];
      if (c) rung.cells[i][j] = { type: c.type, op: c.op || '', args: (c.args || []).slice() };
      rung.v[i][j] = !!(r.v && r.v[i] && r.v[i][j]);
    }
    prog.rungs.push(rung);
  }
  if (!prog.rungs.length) prog.rungs.push(newRung(cols, 1));
  return prog;
}
function cloneProgram(p) { return deserializeProgram(serializeProgram(p)); }

function isOutputCell(c) { return c && (c.type === 'coil' || c.type === 'fn'); }

/* ---------------------------------------------------------------------
 * PLC (CPU) — 스캔 실행
 * --------------------------------------------------------------------- */
class PLC {
  constructor() {
    this.mem = new Memory();
    this.io = {
      phyIn: new Uint16Array(4), phyOut: new Uint16Array(4),
      ai: new Int16Array(16), ao: new Int16Array(4)
    };
    this.forceIn = { mask: new Uint16Array(4), val: new Uint16Array(4) };
    this.forceOut = { mask: new Uint16Array(4), val: new Uint16Array(4) };
    this.aiForce = [null, null, null, null];
    this.mode = 'STOP';
    this.scanCount = 0; this.timeMs = 0; this.firstScan = true;
    this.prog = newProgram(); this.vars = new VarTable();
    this.errors = []; this.runErrors = [];
    this.lastScanUs = 0;
  }
  load(prog, vars) { this.prog = prog; if (vars) this.vars = vars; this.compile(); }

  compile() {
    const errs = [], prog = this.prog, C = prog.cols, coilUse = new Map();
    prog.rungs.forEach((rung, ri) => {
      let hasOut = false, hasAny = false;
      for (let r = 0; r < rung.rows; r++) for (let c = 0; c < C; c++) {
        const cell = rung.cells[r][c];
        if (!cell) continue;
        hasAny = true; cell._err = null; cell._ops = [];
        const outCol = c === C - 1;
        const add = (msg, level) => { if (level !== 'warn') cell._err = msg; errs.push({ ri, r, c, msg, level: level || 'error' }); };
        if (outCol && !isOutputCell(cell)) { add('마지막 열에는 코일/응용명령만 배치할 수 있습니다'); continue; }
        if (!outCol && isOutputCell(cell)) { add('코일/응용명령은 마지막(출력) 열에 배치해야 합니다'); continue; }
        if (cell.type === 'h') continue;
        let kinds = [];
        if (cell.type === 'contact') kinds = ['bitR'];
        else if (cell.type === 'cmp') { kinds = ['src', 'src']; if (!CMP_OPS.includes(cell.op)) add('비교 연산자 오류'); }
        else if (cell.type === 'coil') { kinds = [COIL_OPS[cell.op] || 'bitW']; hasOut = true; }
        else if (cell.type === 'fn') {
          const sp = FN_SPECS[cell.op];
          if (!sp) { add('지원하지 않는 명령: ' + cell.op); continue; }
          kinds = sp.args; hasOut = true;
        }
        const args = cell.args || [];
        if (args.length < kinds.length) { add(`오퍼랜드 개수 부족 (${kinds.length}개 필요)`); continue; }
        for (let i = 0; i < kinds.length; i++) {
          const op = parseOperand(args[i], this.vars);
          const e = checkArgKind(kinds[i], op);
          if (e) { add(`${args[i] || '(빈칸)'}: ${e}`); break; }
          cell._ops.push(op);
        }
        if (!cell._err && cell.type === 'coil' && (cell.op === 'OUT' || cell.op === 'OUTN')) {
          const k = cell._ops[0].text;
          if (coilUse.has(k)) add(`이중 코일: ${k} 가 렁 ${coilUse.get(k) + 1} 에서도 OUT 으로 사용됨`, 'warn');
          else coilUse.set(k, ri);
        }
        if (!cell._err && cell._ops[0] && cell._ops[0].kind === 'bit' && cell._ops[0].area === 'P' &&
          (cell.type === 'coil') && cell._ops[0].word < 4) add(`${cell._ops[0].text}: 입력 영역(P0000~P0003)에 출력하고 있습니다`, 'warn');
      }
      if (hasAny && !hasOut) errs.push({ ri, r: 0, c: 0, msg: '출력(코일/응용명령)이 없는 렁입니다', level: 'warn' });
    });
    this.errors = errs;
    return errs;
  }
  get hasErrors() { return this.errors.some(e => e.level === 'error'); }

  /** 특수 릴레이 갱신 */
  updateSpecial() {
    const t = this.timeMs, F = this.mem.F;
    const clk = (per) => ((t % per) < per / 2) ? 1 : 0;
    let w = 0;
    w |= clk(20) << 0; w |= clk(100) << 1; w |= clk(200) << 2; w |= clk(1000) << 3; w |= clk(2000) << 4;
    w |= clk(10000) << 5; w |= clk(20000) << 6; w |= clk(60000) << 7;
    w |= 1 << 9; /* _ON */
    if (this.firstScan) w |= 1 << 11; else w |= 1 << 12;
    F[9] = w;
  }
  /** ① Input Scan: 물리 입력 → 입력 이미지 */
  inputScan() {
    const P = this.mem.P, io = this.io, f = this.forceIn;
    for (let w = 0; w < 4; w++) P[w] = (io.phyIn[w] & ~f.mask[w]) | (f.val[w] & f.mask[w]);
    const U = this.mem.U, base = 2 * 32;
    for (let i = 0; i < 16; i++) U[base + i] = (i < 4 && this.aiForce[i] != null) ? this.aiForce[i] : io.ai[i];
  }
  /** ③ Output Update: 출력 이미지 → 물리 출력 */
  outputUpdate() {
    const P = this.mem.P, io = this.io, f = this.forceOut;
    for (let w = 0; w < 4; w++) io.phyOut[w] = (P[4 + w] & ~f.mask[w]) | (f.val[w] & f.mask[w]);
    const U = this.mem.U, base = 3 * 32;
    for (let i = 0; i < 4; i++) io.ao[i] = Math.max(0, Math.min(16000, U[base + i]));
  }
  /** STOP 모드: 출력 OFF (강제 출력만 유지) */
  clearOutputs() {
    const io = this.io, f = this.forceOut;
    for (let w = 0; w < 4; w++) io.phyOut[w] = f.val[w] & f.mask[w];
    for (let i = 0; i < 4; i++) io.ao[i] = 0;
  }

  evalContact(cell) {
    if (cell._err) return false;
    const m = this.mem;
    switch (cell.type) {
      case 'h': return true;
      case 'contact': {
        const v = m.getBit(cell._ops[0]);
        switch (cell.op) {
          case 'NO': return !!v;
          case 'NC': return !v;
          case 'P': { const r = v && !cell._prev; cell._prev = v; return !!r; }
          case 'N': { const r = !v && cell._prev; cell._prev = v; return !!r; }
        }
        return false;
      }
      case 'cmp': {
        const a = m.getWord(cell._ops[0]), b = m.getWord(cell._ops[1]);
        cell._va = a; cell._vb = b;
        switch (cell.op) {
          case '=': return a === b; case '<>': return a !== b; case '>': return a > b;
          case '>=': return a >= b; case '<': return a < b; case '<=': return a <= b;
        }
      }
    }
    return false;
  }

  /** ② Program Execution: 렁 1개 실행 */
  execRung(ri, dt) {
    const rung = this.prog.rungs[ri]; if (!rung) return;
    const R = rung.rows, C = this.prog.cols;
    if (!rung._nodes || rung._nodes.length !== R || rung._nodes[0].length !== C)
      rung._nodes = Array.from({ length: R }, () => new Uint8Array(C));
    const left = new Array(R).fill(true), out = new Array(R);
    for (let c = 0; c < C - 1; c++) {
      for (let r = 0; r < R; r++) {
        const cell = rung.cells[r][c]; let p = false;
        if (cell) {
          const pass = this.evalContact(cell);
          p = left[r] && pass;
          cell._pin = left[r]; cell._pout = p; cell._act = pass;
        }
        out[r] = p;
      }
      let r = 0;
      while (r < R) {
        let r2 = r, v = out[r];
        while (r2 < R - 1 && rung.v[r2][c]) { r2++; v = v || out[r2]; }
        for (let k = r; k <= r2; k++) { left[k] = v; rung._nodes[k][c] = v ? 1 : 0; }
        r = r2 + 1;
      }
    }
    for (let r = 0; r < R; r++) {
      const cell = rung.cells[r][C - 1];
      if (cell) { cell._pin = left[r]; if (!cell._err) this.execOut(cell, left[r], dt, ri); }
    }
  }

  execOut(cell, p, dt, ri) {
    const m = this.mem, ops = cell._ops;
    const rise = p && !cell._pp; cell._pp = p;
    if (cell.type === 'coil') {
      const d = ops[0];
      switch (cell.op) {
        case 'OUT': m.setBit(d, p); break;
        case 'OUTN': m.setBit(d, !p); break;
        case 'SET': if (p) m.setBit(d, 1); break;
        case 'RST': if (p) this.resetDevice(d); break;
      }
      cell._act = m.getBit(d) ? true : false;
      if (cell.op === 'RST') cell._act = p;
      return;
    }
    const sp = FN_SPECS[cell.op];
    cell._act = p;
    if (sp.pulse && !rise) return;
    const base = cell.op.replace(/P$/, '');
    switch (base) {
      case 'TON': case 'TOFF': case 'TMR': case 'TMON': {
        const i = ops[0].idx, pre = Math.max(0, m.getWord(ops[1])), unit = timerBase(i);
        m.Tpre[i] = pre;
        if (base === 'TON') {
          if (p) { m.Tacc[i] += dt * 1000; let cur = Math.floor(m.Tacc[i] / unit + 1e-6); if (cur >= pre) { cur = pre; m.Tbit[i] = 1; } else m.Tbit[i] = 0; m.Tcur[i] = cur; }
          else { m.Tacc[i] = 0; m.Tcur[i] = 0; m.Tbit[i] = 0; }
        } else if (base === 'TOFF') {
          if (p) { m.Tbit[i] = 1; m.Tacc[i] = 0; m.Tcur[i] = pre; }
          else if (m.Tbit[i]) {
            m.Tacc[i] += dt * 1000; const cur = pre - Math.floor(m.Tacc[i] / unit + 1e-6);
            if (cur <= 0) { m.Tcur[i] = 0; m.Tbit[i] = 0; } else m.Tcur[i] = cur;
          }
        } else if (base === 'TMR') {
          if (p) { m.Tacc[i] += dt * 1000; }
          const cur = Math.min(pre, Math.floor(m.Tacc[i] / unit + 1e-6)); m.Tcur[i] = cur; m.Tbit[i] = cur >= pre ? 1 : 0;
        } else {
          if (rise && !m.Tbit[i]) { m.Tbit[i] = 1; m.Tacc[i] = 0; }
          if (m.Tbit[i]) {
            m.Tacc[i] += dt * 1000; const cur = Math.floor(m.Tacc[i] / unit + 1e-6);
            if (cur >= pre) { m.Tbit[i] = 0; m.Tcur[i] = 0; m.Tacc[i] = 0; } else m.Tcur[i] = cur;
          }
        }
        break;
      }
      case 'CTU': case 'CTD': {
        const i = ops[0].idx, pre = m.getWord(ops[1]);
        m.Cpre[i] = pre;
        if (base === 'CTU') {
          m.Cdown[i] = 0;
          if (rise) m.Ccur[i] = Math.min(32767, m.Ccur[i] + 1);
          m.Cbit[i] = m.Ccur[i] >= pre ? 1 : 0;
        } else {
          m.Cdown[i] = 1;
          if (!m.Cinit[i]) { m.Ccur[i] = pre; m.Cinit[i] = 1; }
          if (rise) m.Ccur[i] = Math.max(0, m.Ccur[i] - 1);
          m.Cbit[i] = m.Ccur[i] <= 0 ? 1 : 0;
        }
        break;
      }
      case 'MOV': if (p) m.setWord(ops[1], m.getWord(ops[0])); break;
      case 'ADD': if (p) m.setWord(ops[2], m.getWord(ops[0]) + m.getWord(ops[1])); break;
      case 'SUB': if (p) m.setWord(ops[2], m.getWord(ops[0]) - m.getWord(ops[1])); break;
      case 'MUL': if (p) {
        const r = m.getWord(ops[0]) * m.getWord(ops[1]);
        m.setWord(ops[2], r & 0xFFFF);
        const n = m.nextWord(ops[2]); if (n) m.setWord(n, (r >> 16) & 0xFFFF);
      } break;
      case 'DIV': if (p) {
        const a = m.getWord(ops[0]), b = m.getWord(ops[1]);
        if (b === 0) { this.runError(`렁 ${ri + 1}: DIV 0으로 나누기 (연산 에러)`); break; }
        m.setWord(ops[2], Math.trunc(a / b));
        const n = m.nextWord(ops[2]); if (n) m.setWord(n, a % b);
      } break;
      case 'INC': if (p) m.setWord(ops[0], m.getWord(ops[0]) + 1); break;
      case 'DEC': if (p) m.setWord(ops[0], m.getWord(ops[0]) - 1); break;
      case 'PID': this.execPID(cell, p, dt); break;
    }
  }

  resetDevice(d) {
    const m = this.mem;
    if (d.kind === 'tc') {
      if (d.area === 'T') { m.Tbit[d.idx] = 0; m.Tcur[d.idx] = 0; m.Tacc[d.idx] = 0; }
      else { m.Cbit[d.idx] = 0; m.Ccur[d.idx] = m.Cdown[d.idx] ? m.Cpre[d.idx] : 0; m.Cinit[d.idx] = 1; }
    } else if (d.kind === 'bit') m.setBit(d, 0);
    else if (d.kind === 'word') m.setWord(d, 0);
  }

  execPID(cell, p, dt) {
    const [sv, pv, mv, par] = cell._ops, m = this.mem, b = par.idx, D = m.D;
    const Kp = D[b] / 100, Ti = D[b + 1] / 10, Td = D[b + 2] / 10, dir = D[b + 3] === 1 ? -1 : 1;
    const span = D[b + 4] > 0 ? D[b + 4] : 16000;
    const st = cell._pid || (cell._pid = { I: 0, prevPV: 0, en: false });
    const SV = m.getWord(sv), PV = m.getWord(pv);
    if (!p) { st.en = false; return; }
    const e = dir * (SV - PV) / span * 100;
    const cur = m.getWord(mv) / 160;
    if (!st.en) { st.en = true; st.prevPV = PV; st.I = Kp > 0 ? cur / Kp - e : 0; }
    if (Ti > 0) st.I += e * dt / Ti;
    const dTerm = dt > 0 ? -dir * Td * ((PV - st.prevPV) / span * 100) / dt : 0;
    st.prevPV = PV;
    let out = Kp * (e + st.I + dTerm);
    if (out > 100) { if (Kp > 0) st.I = 100 / Kp - e - dTerm; out = 100; }
    else if (out < 0) { if (Kp > 0) st.I = -e - dTerm; out = 0; }
    st.out = out;
    m.setWord(mv, Math.round(out * 160));
  }

  runError(msg) {
    if (!this.runErrors.length || this.runErrors[this.runErrors.length - 1].msg !== msg)
      this.runErrors.push({ msg, t: this.timeMs });
    if (this.runErrors.length > 50) this.runErrors.shift();
  }

  /** 런타임 상태(에지 이력, PID 등) 초기화 */
  clearRuntime() {
    for (const rung of this.prog.rungs) {
      rung._nodes = null;
      for (const row of rung.cells) for (const c of row) if (c) {
        c._prev = 0; c._pp = false; c._pid = null; c._pin = false; c._pout = false; c._act = false;
      }
    }
  }
}

/* =====================================================================
 * IL(니모닉) ↔ 래더 변환
 * ===================================================================== */
const EX_T = { t: 'T', k: 'T' }, EX_F = { t: 'F', k: 'F' };

function cellAtomKey(cell) {
  if (cell.type === 'contact') return cell.op + ' ' + String(cell.args[0]).toUpperCase();
  if (cell.type === 'cmp') return 'CMP' + cell.op + ' ' + cell.args.map(a => String(a).toUpperCase()).join(' ');
  return '?';
}
function exAtom(cell) { return { t: 'A', cell, k: cellAtomKey(cell) }; }
function exKey(e) { return e.k; }
function seqOf(e) { return e.t === 'and' ? e.xs : [e]; }
function mkAnd(xs) {
  if (xs.length === 0) return EX_T;
  if (xs.length === 1) return xs[0];
  return { t: 'and', xs, k: '(' + xs.map(exKey).join('&') + ')' };
}
function exAnd(a, b) {
  if (a.t === 'F' || b.t === 'F') return EX_F;
  if (a.t === 'T') return b;
  if (b.t === 'T') return a;
  return mkAnd([...seqOf(a), ...seqOf(b)]);
}
function exOr(list) {
  let items = [];
  for (const e of list) { if (e.t === 'or') items.push(...e.xs); else items.push(e); }
  items = items.filter(e => e.t !== 'F');
  if (items.some(e => e.t === 'T')) return EX_T;
  const seen = new Set(), uniq = [];
  for (const e of items) if (!seen.has(e.k)) { seen.add(e.k); uniq.push(e); }
  if (!uniq.length) return EX_F;
  if (uniq.length === 1) return uniq[0];
  return factorOr(uniq);
}
function factorOr(items) {
  const seqs = items.map(seqOf);
  // 공통 접두
  let pre = 0;
  const minLen = Math.min(...seqs.map(s => s.length));
  while (pre < minLen && seqs.every(s => s[pre].k === seqs[0][pre].k)) pre++;
  if (pre > 0) {
    if (seqs.some(s => s.length === pre)) return mkAnd(seqs[0].slice(0, pre)); // 흡수법칙 A + A·B = A
    return mkAnd([...seqs[0].slice(0, pre), exOr(seqs.map(s => mkAnd(s.slice(pre))))]);
  }
  let suf = 0;
  while (suf < minLen && seqs.every(s => s[s.length - 1 - suf].k === seqs[0][seqs[0].length - 1 - suf].k)) suf++;
  if (suf > 0) {
    if (seqs.some(s => s.length === suf)) return mkAnd(seqs[0].slice(seqs[0].length - suf));
    return mkAnd([exOr(seqs.map(s => mkAnd(s.slice(0, s.length - suf)))), ...seqs[0].slice(seqs[0].length - suf)]);
  }
  return { t: 'or', xs: items, k: '(' + items.map(exKey).join('|') + ')' };
}

/** 렁의 각 출력에 대한 논리식 */
function rungToExprs(rung, cols) {
  const R = rung.rows;
  let left = new Array(R).fill(EX_T);
  for (let c = 0; c < cols - 1; c++) {
    const out = new Array(R);
    for (let r = 0; r < R; r++) {
      const cell = rung.cells[r][c];
      if (!cell || isOutputCell(cell)) out[r] = EX_F;
      else if (cell.type === 'h') out[r] = left[r];
      else out[r] = exAnd(left[r], exAtom(cell));
    }
    const nl = new Array(R);
    let r = 0;
    while (r < R) {
      let r2 = r; const grp = [out[r]];
      while (r2 < R - 1 && rung.v[r2][c]) { r2++; grp.push(out[r2]); }
      const v = grp.length > 1 ? exOr(grp) : grp[0];
      for (let k = r; k <= r2; k++) nl[k] = v;
      r = r2 + 1;
    }
    left = nl;
  }
  const outs = [];
  for (let r = 0; r < R; r++) {
    const cell = rung.cells[r][cols - 1];
    if (cell && isOutputCell(cell)) outs.push({ e: left[r], cell });
  }
  return outs;
}

function ilPad(s) { return s.padEnd(9, ' '); }
function atomIL(prefix, cell) {
  if (cell.type === 'contact') {
    const suf = { NO: '', NC: ' NOT', P: 'P', N: 'N' }[cell.op] || '';
    return ilPad(prefix + suf) + cell.args[0];
  }
  return ilPad(prefix + cell.op) + cell.args.join('  ');
}
function outIL(cell) {
  if (cell.type === 'coil') {
    const n = { OUT: 'OUT', OUTN: 'OUT NOT', SET: 'SET', RST: 'RST' }[cell.op];
    return ilPad(n) + cell.args[0];
  }
  return ilPad(cell.op) + cell.args.join('  ');
}
function genBlock(e, lines) {
  if (e.t === 'T') { lines.push(ilPad('LOAD') + '_ON'); return; }
  if (e.t === 'F') { lines.push(ilPad('LOAD') + '_OFF'); return; }
  if (e.t === 'A') { lines.push(atomIL('LOAD', e.cell)); return; }
  const isAnd = e.t === 'and';
  genBlock(e.xs[0], lines);
  for (let i = 1; i < e.xs.length; i++) {
    const x = e.xs[i];
    if (x.t === 'A') lines.push(atomIL(isAnd ? 'AND' : 'OR', x.cell));
    else { genBlock(x, lines); lines.push(isAnd ? 'ANDB' : 'ORB'); }
  }
}
function programToIL(prog) {
  const out = [];
  prog.rungs.forEach((rung, ri) => {
    const outs = rungToExprs(rung, prog.cols);
    const hasAny = rung.cells.some(row => row.some(Boolean));
    if (!hasAny && !rung.comment) return;
    if (rung.comment) rung.comment.split('\n').forEach(l => out.push('; ' + l));
    if (!outs.length) { if (hasAny) out.push('; (렁 ' + (ri + 1) + ': 출력 없음)'); out.push(''); return; }
    let i = 0;
    while (i < outs.length) {
      let j = i; while (j + 1 < outs.length && outs[j + 1].e.k === outs[i].e.k) j++;
      genBlock(outs[i].e, out);
      for (let k = i; k <= j; k++) out.push(outIL(outs[k].cell));
      i = j + 1;
    }
    out.push('');
  });
  out.push('END');
  return out.join('\n');
}

/** IL 파싱 → [{comment, outs:[{e, cell}]}] */
function parseIL(text) {
  const rungs = [], errors = [];
  let cur = null, stack = [], mstack = [], lastOut = false, pendingComment = [];
  const finish = () => {
    if (cur) {
      if (stack.length > 1) errors.push({ line: cur.line, msg: `렁 ${rungs.length + 1}: 블록이 ${stack.length}개 남았습니다 (ANDB/ORB 누락)` });
      if (cur.outs.length) rungs.push(cur);
    }
    cur = null; stack = []; mstack = []; lastOut = false;
  };
  const lines = text.split(/\r?\n/);
  for (let li = 0; li < lines.length; li++) {
    let line = lines[li];
    const sc = line.indexOf(';');
    let comment = null;
    if (sc >= 0) { comment = line.slice(sc + 1).trim(); line = line.slice(0, sc); }
    line = line.trim();
    if (!line) { if (comment != null && comment && !/^\(렁 \d+: 출력 없음\)$/.test(comment)) pendingComment.push(comment); continue; }
    let toks = line.split(/[\s,]+/).filter(Boolean);
    let ins = toks[0].toUpperCase(); let args = toks.slice(1);
    if (args.length && args[0].toUpperCase() === 'NOT' && ['LOAD', 'AND', 'OR', 'OUT'].includes(ins)) { ins += ' NOT'; args = args.slice(1); }
    const err = (msg) => errors.push({ line: li + 1, msg: `${li + 1}행: ${msg}` });
    if (ins === 'END' || ins === 'NOP') continue;
    let m;
    const isLoad = /^LOAD/.test(ins);
    if (isLoad && lastOut && mstack.length === 0) finish();
    if (!cur) { cur = { comment: pendingComment.join('\n'), outs: [], line: li + 1 }; pendingComment = []; }
    if ((m = /^(LOAD|AND|OR)( NOT|P|N)?$/.exec(ins))) {
      if (args.length < 1) { err('오퍼랜드가 없습니다'); continue; }
      const op = { undefined: 'NO', ' NOT': 'NC', P: 'P', N: 'N' }[m[2]];
      const atom = exAtom({ type: 'contact', op, args: [args[0]] });
      applyAtom(m[1], atom);
    } else if ((m = /^(LOAD|AND|OR)(<>|>=|<=|=|>|<)$/.exec(ins))) {
      if (args.length < 2) { err('비교 명령은 오퍼랜드 2개가 필요합니다'); continue; }
      const atom = exAtom({ type: 'cmp', op: m[2], args: [args[0], args[1]] });
      applyAtom(m[1], atom);
    } else if (ins === 'ANDB' || ins === 'ORB') {
      if (stack.length < 2) { err(ins + ': 결합할 블록이 부족합니다'); continue; }
      const b = stack.pop(), a = stack.pop();
      stack.push(ins === 'ANDB' ? exAnd(a, b) : exOr([a, b]));
    } else if (ins === 'MPUSH') {
      if (!stack.length) { err('MPUSH 이전에 LOAD가 필요합니다'); continue; }
      mstack.push(stack[stack.length - 1]);
    } else if (ins === 'MLOAD' || ins === 'MPOP') {
      if (!mstack.length) { err(ins + ': MPUSH가 없습니다'); continue; }
      const v = ins === 'MLOAD' ? mstack[mstack.length - 1] : mstack.pop();
      if (!stack.length) stack.push(v); else stack[stack.length - 1] = v;
      lastOut = false;
    } else if (['OUT', 'OUT NOT', 'SET', 'RST'].includes(ins) || FN_SPECS[ins]) {
      if (!stack.length) { err('출력 이전에 LOAD가 필요합니다'); continue; }
      let cell;
      if (FN_SPECS[ins]) {
        const n = FN_SPECS[ins].args.length;
        if (args.length < n) { err(`${ins}: 오퍼랜드 ${n}개 필요`); continue; }
        cell = { type: 'fn', op: ins, args: args.slice(0, n) };
      } else {
        if (args.length < 1) { err('오퍼랜드가 없습니다'); continue; }
        cell = { type: 'coil', op: ins === 'OUT NOT' ? 'OUTN' : ins, args: [args[0]] };
      }
      cur.outs.push({ e: stack[stack.length - 1], cell });
      lastOut = true;
    } else err('알 수 없는 명령: ' + toks[0]);

    function applyAtom(kind, atom) {
      if (kind === 'LOAD') { stack.push(atom); lastOut = false; return; }
      if (!stack.length) { err(kind + ' 이전에 LOAD가 필요합니다'); return; }
      const top = stack.pop();
      stack.push(kind === 'AND' ? exAnd(top, atom) : exOr([top, atom]));
      lastOut = false;
    }
  }
  finish();
  return { rungs, errors };
}

function cloneCell(c) { return { type: c.type, op: c.op, args: c.args.slice() }; }

/** 논리식 → 격자 배치 */
function layoutExpr(e) {
  if (e.t === 'A') return { w: 1, h: 1, items: [{ r: 0, c: 0, cell: cloneCell(e.cell) }], links: [] };
  if (e.t === 'T') return { w: 0, h: 1, items: [], links: [] };
  if (e.t === 'F') return { w: 1, h: 1, items: [{ r: 0, c: 0, cell: { type: 'contact', op: 'NO', args: ['_OFF'] } }], links: [] };
  if (e.t === 'and') {
    let c = 0, h = 1; const items = [], links = [];
    for (const x of e.xs) {
      const L = layoutExpr(x);
      L.items.forEach(it => items.push({ r: it.r, c: it.c + c, cell: it.cell }));
      L.links.forEach(l => links.push({ r: l.r, c: l.c + c }));
      c += L.w; h = Math.max(h, L.h);
    }
    return { w: c, h, items, links };
  }
  // or
  const subs = e.xs.map(layoutExpr);
  const w = Math.max(...subs.map(s => s.w));
  const items = [], links = [], tops = [];
  let r = 0;
  for (const L of subs) {
    tops.push(r);
    L.items.forEach(it => items.push({ r: it.r + r, c: it.c, cell: it.cell }));
    L.links.forEach(l => links.push({ r: l.r + r, c: l.c }));
    for (let cc = L.w; cc < w; cc++) items.push({ r, c: cc, cell: { type: 'h', op: '', args: [] } });
    r += L.h;
  }
  for (let rr = tops[0]; rr < tops[tops.length - 1]; rr++) { links.push({ r: rr, c: w - 1 }); links.push({ r: rr, c: -1 }); }
  return { w, h: r, items, links };
}

/** IL 텍스트 → 프로그램 */
function ilToProgram(text, minCols) {
  const res = parseIL(text);
  if (res.errors.length) return { errors: res.errors };
  let cols = Math.max(minCols || COLS_DEFAULT, 4);
  const built = [];
  for (const pr of res.rungs) {
    const groups = [];
    let i = 0;
    while (i < pr.outs.length) {
      let j = i; while (j + 1 < pr.outs.length && pr.outs[j + 1].e === pr.outs[i].e) j++;
      if (j === i) while (j + 1 < pr.outs.length && pr.outs[j + 1].e.k === pr.outs[i].e.k) j++;
      groups.push({ e: pr.outs[i].e, cells: pr.outs.slice(i, j + 1).map(o => o.cell), L: layoutExpr(pr.outs[i].e) });
      i = j + 1;
    }
    for (const g of groups) cols = Math.max(cols, g.L.w + 1);
    built.push({ comment: pr.comment, groups });
  }
  cols = Math.min(cols, 30);
  const prog = { cols, rungs: [] };
  for (const b of built) {
    const rows = b.groups.reduce((s, g) => s + Math.max(g.L.h, g.cells.length), 0);
    const rung = newRung(cols, rows); rung.comment = b.comment || '';
    let r0 = 0;
    for (const g of b.groups) {
      const L = g.L;
      if (L.w > cols - 1) return { errors: [{ line: 0, msg: '회로가 너무 넓습니다 (최대 29열)' }] };
      L.items.forEach(it => { rung.cells[r0 + it.r][it.c] = it.cell; });
      L.links.forEach(l => { if (l.c >= 0) rung.v[r0 + l.r][l.c] = true; });
      for (let c = L.w; c < cols - 1; c++) rung.cells[r0][c] = { type: 'h', op: '', args: [] };
      g.cells.forEach((cell, k) => { rung.cells[r0 + k][cols - 1] = cloneCell(cell); });
      for (let k = 0; k < g.cells.length - 1; k++) rung.v[r0 + k][cols - 2] = true;
      r0 += Math.max(L.h, g.cells.length);
    }
    prog.rungs.push(rung);
  }
  if (!prog.rungs.length) prog.rungs.push(newRung(cols, 1));
  return { prog, errors: [] };
}

/* =====================================================================
 * Sim — PLC + 공정(Process Engine) 연동, 스캔 사이클 단계 제어
 * ===================================================================== */
class Sim {
  constructor(plantId, prog, vars) {
    this.plantId = plantId; this.plant = PLANTS[plantId];
    this.plc = new PLC(); this.plc.load(prog, vars);
    this.faults = new Set(); this.hidden = new Set();
    this.st = this.plant.init(); this.t = 0;
    this.phase = 'idle'; this.rungIdx = -1; this.dt = 0.01;
    this.headless = false;
    this.trend = []; this.trendNext = 0;
    this.alarmActive = {}; this.alarmLog = []; this.events = [];
    this.lastInputScanAt = 0; this.lastOutputAt = 0;
  }
  has(id) { return this.faults.has(id) || this.hidden.has(id); }
  setFault(id, on, hidden) {
    const set = hidden ? this.hidden : this.faults;
    const was = set.has(id);
    if (on) set.add(id); else set.delete(id);
    if (this.plant.onFault) this.plant.onFault(this.st, id, on, this);
    if (!hidden && was !== !!on) {
      const f = this.plant.faults.find(x => x.id === id);
      this.log(on ? '고장 주입' : '고장 해제', f ? f.name : id, 'event');
    }
  }
  log(type, text, sev) {
    if (this.headless) return;
    this.alarmLog.push({ t: this.t, type, text, sev: sev || 'info', ack: sev === 'event' || sev === 'info' });
    if (this.alarmLog.length > 500) this.alarmLog.shift();
  }
  beginScan() {
    this.plant.sense(this.st, this.plc.io, this);
    this.plc.updateSpecial();
    this.plc.inputScan();
    this.lastInputScanAt = this.t;
    this.phase = 'input'; this.rungIdx = -1;
  }
  execNext() {
    this.rungIdx++;
    if (this.plc.mode === 'RUN') this.plc.execRung(this.rungIdx, this.dt);
    this.phase = 'exec';
  }
  output() {
    if (this.plc.mode === 'RUN') this.plc.outputUpdate(); else this.plc.clearOutputs();
    this.plant.act(this.st, this.plc.io, this.dt, this);
    this.phase = 'output';
  }
  endScan() {
    this.t += this.dt; this.plc.timeMs = Math.round(this.t * 1000);
    this.plc.scanCount++; if (this.plc.mode === 'RUN') this.plc.firstScan = false;
    this.phase = 'idle'; this.rungIdx = -1;
    if (!this.headless) { this.sampleTrend(); this.checkAlarms(); }
  }
  scan(dt) {
    this.dt = dt;
    if (this.phase !== 'idle') { while (this.phase !== 'idle') this.stepPhase(); return; }
    this.beginScan();
    if (this.plc.mode === 'RUN') {
      const n = this.plc.prog.rungs.length;
      for (let i = 0; i < n; i++) this.plc.execRung(i, dt);
    }
    this.output();
    this.endScan();
  }
  /** 단계 실행 (Step Scan) */
  stepPhase() {
    const n = this.plc.prog.rungs.length;
    if (this.phase === 'idle') this.beginScan();
    else if (this.phase === 'input' || this.phase === 'exec') {
      if (this.plc.mode === 'RUN' && this.rungIdx < n - 1) this.execNext(); else this.output();
    } else if (this.phase === 'output') this.endScan();
  }
  sampleTrend() {
    if (this.t + 1e-9 < this.trendNext) return;
    this.trendNext = this.t + 0.2;
    const vals = this.plant.trends.map(tr => tr.get(this.st, this.plc.io, this));
    const extra = (this.trendDevs || []).map(op => this.plc.mem.getWord(op));
    this.trend.push({ t: this.t, v: vals, x: extra });
    if (this.trend.length > 900) this.trend.shift();
  }
  checkAlarms() {
    for (const a of this.plant.alarms) {
      const on = !!a.cond(this.st, this.plc.io, this);
      const was = !!this.alarmActive[a.id];
      if (on && !was) { this.alarmActive[a.id] = true; this.log('발생', a.text, a.sev || 'warn'); }
      else if (!on && was) { this.alarmActive[a.id] = false; this.log('해제', a.text, 'info'); }
    }
  }
  reset() {
    this.plc.mem.reset(); this.plc.firstScan = true; this.plc.scanCount = 0; this.plc.timeMs = 0;
    this.plc.runErrors = []; this.plc.clearRuntime();
    this.plc.io.phyIn.fill(0); this.plc.io.phyOut.fill(0); this.plc.io.ai.fill(0); this.plc.io.ao.fill(0);
    this.st = this.plant.init(); this.t = 0; this.phase = 'idle'; this.rungIdx = -1;
    for (const id of [...this.faults, ...this.hidden]) if (this.plant.onFault) this.plant.onFault(this.st, id, true, this);
    this.trend = []; this.trendNext = 0; this.alarmActive = {};
    this.log('이벤트', 'PLC/공정 초기화', 'event');
  }
  hmiWrite(addr, value) {
    const op = parseOperand(addr, this.plc.vars);
    if (op.err) return;
    if (op.kind === 'bit') this.plc.mem.setBit(op, value); else this.plc.mem.setWord(op, value);
  }
}

/* 공용 I/O 헬퍼: 'P0000x' 형식의 물리 입력/출력 비트 */
function ioBitIndex(addr) {
  const m = /^P(\d{4})([0-9A-F])$/.exec(addr);
  return { w: +m[1], b: parseInt(m[2], 16) };
}
function setDI(io, addr, v) {
  const { w, b } = ioBitIndex(addr);
  if (v) io.phyIn[w] |= (1 << b); else io.phyIn[w] &= ~(1 << b);
}
function getDO(io, addr) {
  const { w, b } = ioBitIndex(addr);
  return (io.phyOut[w - 4] >> b) & 1;
}
function getDI(io, addr) {
  const { w, b } = ioBitIndex(addr);
  return (io.phyIn[w] >> b) & 1;
}
/** 4~20mA → XGF 아날로그 디지털값(0~16000, -192~16191 클램프) */
function mAtoRaw(mA) { return Math.max(-192, Math.min(16191, Math.round((mA - 4) / 16 * 16000))); }

if (typeof module !== 'undefined') module.exports = { parseOperand, PLC, Memory, VarTable, newProgram, newRung, serializeProgram, deserializeProgram, cloneProgram, programToIL, ilToProgram, parseIL, rungToExprs, Sim, FN_SPECS, CMP_OPS, SPECIAL, timerBase };
