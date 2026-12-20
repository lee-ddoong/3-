'use strict';
/* =====================================================================
 * plants.js — Process Engine (가상 설비 모델)
 *  slot0: DI 32점  P00000~P0001F   slot1: DO 32점  P00040~P0005F
 *  slot2: AI 4ch   U02.00~U02.03 (0~16000 = 4~20mA), U02.08 단선 플래그, U02.09 범위초과 플래그
 *  slot3: AO 4ch   U03.00~U03.03 (0~16000 = 4~20mA)
 * ===================================================================== */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const f1 = v => (Math.round(v * 10) / 10).toFixed(1);

/* ---------- SVG 공용 조각 ---------- */
function svgTank(x, y, w, h, id, extra) {
  return `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" class="tank-shell"/>
    <clipPath id="clip-${id}"><rect x="${x + 3}" y="${y + 3}" width="${w - 6}" height="${h - 6}" rx="6"/></clipPath>
    <g clip-path="url(#clip-${id})"><rect data-k="${id}-fill" x="${x}" y="${y + h}" width="${w}" height="0" class="liquid"/>
    <path data-k="${id}-wave" class="liquid-wave" d=""/></g>
    ${extra || ''}
  </g>`;
}
function svgPump(cx, cy, id, label) {
  return `<g data-k="${id}" class="pump">
    <circle cx="${cx}" cy="${cy}" r="18" class="pump-body"/>
    <g data-k="${id}-imp" transform="translate(${cx} ${cy})"><path d="M0,-12 L4,0 L0,12 L-4,0 Z M-12,0 L0,-4 L12,0 L0,4 Z" class="pump-imp"/></g>
    <text x="${cx}" y="${cy + 32}" class="lbl c">${label}</text>
  </g>`;
}
function svgValve(cx, cy, id, label, vertical) {
  const t = vertical ? `rotate(90 ${cx} ${cy})` : '';
  return `<g data-k="${id}" class="valve"><g transform="${t}">
    <path d="M${cx - 11},${cy - 8} L${cx + 11},${cy + 8} L${cx + 11},${cy - 8} L${cx - 11},${cy + 8} Z" class="valve-body"/></g>
    <text x="${cx}" y="${cy - 13}" class="lbl c">${label}</text></g>`;
}
function svgLamp(cx, cy, id, label) {
  return `<g><circle cx="${cx}" cy="${cy}" r="15" class="lamp" data-k="${id}"/><circle cx="${cx - 5}" cy="${cy - 5}" r="4" class="lamp-gloss"/>
    <text x="${cx}" y="${cy + 30}" class="lbl c" data-k="${id}-lbl">${label}</text></g>`;
}
function setFill(root, id, x, y, w, h, level) {
  const el = root.querySelector(`[data-k="${id}-fill"]`);
  if (!el) return;
  const fh = h * clamp(level, 0, 100) / 100;
  el.setAttribute('y', y + h - fh); el.setAttribute('height', fh);
  const wv = root.querySelector(`[data-k="${id}-wave"]`);
  if (wv) {
    const yy = y + h - fh, ph = (performance.now() / 400) % (Math.PI * 2);
    let d = `M${x},${yy}`;
    for (let i = 0; i <= 10; i++) d += ` L${x + w * i / 10},${yy + Math.sin(ph + i) * (fh > 2 ? 1.5 : 0)}`;
    d += ` L${x + w},${yy + 4} L${x},${yy + 4} Z`;
    wv.setAttribute('d', d);
  }
}
function setCls(root, k, cls, on) { const el = root.querySelector(`[data-k="${k}"]`); if (el) el.classList.toggle(cls, !!on); }
function setTxt(root, k, txt) { const el = root.querySelector(`[data-k="${k}"]`); if (el && el.textContent !== txt) el.textContent = txt; }
function spin(root, k, st, key, running, dt, speed) {
  st[key] = (st[key] || 0) + (running ? (speed || 360) * dt : 0);
}
function setRot(root, k, cx, cy, ang) {
  const el = root.querySelector(`[data-k="${k}"]`); if (el) el.setAttribute('transform', `translate(${cx} ${cy}) rotate(${ang % 360})`);
}
function hmiBox(x, y, w, h, rows) {
  return `<g class="hmi"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" class="hmi-frame"/>
    <rect x="${x + 6}" y="${y + 6}" width="${w - 12}" height="${h - 12}" rx="3" class="hmi-screen"/>
    <text x="${x + 12}" y="${y + 21}" class="hmi-title">HMI</text><circle data-k="hmi-hb" cx="${x + w - 16}" cy="${y + 17}" r="4" class="hmi-hb"/>
    ${rows.map((r, i) => `<text x="${x + 12}" y="${y + 40 + i * 16}" class="hmi-txt">${r[0]}</text><text x="${x + w - 12}" y="${y + 40 + i * 16}" class="hmi-val" data-k="hmi-${r[1]}">-</text>`).join('')}
    <text x="${x + w / 2}" y="${y + h - 12}" class="hmi-comm" data-k="hmi-comm"></text></g>`;
}
/* HMI 통신 모델: 0.5초마다 PLC 데이터 갱신, 통신 이상 시 값 정지 */
function hmiTick(st, dt, sim, readFn) {
  st.hmi = st.hmi || { vals: {}, age: 0, acc: 0, hb: 0 };
  const h = st.hmi;
  h.acc += dt;
  if (sim.has('hmi_comm')) { h.age += dt; return; }
  if (h.acc >= 0.5) { h.acc = 0; h.age = 0; h.hb ^= 1; h.vals = readFn(); }
}
function hmiRender(root, st, rows) {
  const h = st.hmi; if (!h) return;
  for (const k of rows) setTxt(root, 'hmi-' + k, h.vals[k] != null ? String(h.vals[k]) : '-');
  setCls(root, 'hmi-hb', 'on', h.hb);
  setTxt(root, 'hmi-comm', h.age > 3 ? '⚠ 통신 이상 (데이터 갱신 정지)' : '');
}

/* =====================================================================
 * 1) 기초 조작반 (Level 1~2)
 * ===================================================================== */
const PLANT_PANEL = {
  id: 'panel', name: '기초 조작반 (푸시버튼·램프·센서)',
  desc: '푸시버튼 4개, 선택 스위치, 비상정지, 부품 감지 센서와 램프 4개, 부저로 구성된 교육용 조작반',
  io: [
    { addr: 'P00000', name: 'PB0', type: 'DI', desc: '푸시버튼 0 (누르면 ON)' },
    { addr: 'P00001', name: 'PB1', type: 'DI', desc: '푸시버튼 1 (누르면 ON)' },
    { addr: 'P00002', name: 'PB2', type: 'DI', desc: '푸시버튼 2 (누르면 ON)' },
    { addr: 'P00003', name: 'PB3', type: 'DI', desc: '푸시버튼 3 (누르면 ON)' },
    { addr: 'P00004', name: 'SS0', type: 'DI', desc: '선택 스위치 (유지형)' },
    { addr: 'P00005', name: 'ESD_OK', type: 'DI', desc: '비상정지 정상 (정상 시 ON, 눌리면 OFF)' },
    { addr: 'P00006', name: 'SENSOR', type: 'DI', desc: '부품 감지 센서 (부품 통과 시 펄스)' },
    { addr: 'P00040', name: 'L0', type: 'DO', desc: '램프 0' },
    { addr: 'P00041', name: 'L1', type: 'DO', desc: '램프 1' },
    { addr: 'P00042', name: 'L2', type: 'DO', desc: '램프 2' },
    { addr: 'P00043', name: 'L3', type: 'DO', desc: '램프 3' },
    { addr: 'P00044', name: 'BZ', type: 'DO', desc: '부저' }
  ],
  controls: [
    { id: 'pb0', kind: 'mom', addr: 'P00000', label: 'PB0', color: 'green' },
    { id: 'pb1', kind: 'mom', addr: 'P00001', label: 'PB1', color: 'red' },
    { id: 'pb2', kind: 'mom', addr: 'P00002', label: 'PB2', color: 'yellow' },
    { id: 'pb3', kind: 'mom', addr: 'P00003', label: 'PB3', color: 'blue' },
    { id: 'ss0', kind: 'tog', addr: 'P00004', label: 'SS0', on: 'ON', off: 'OFF' },
    { id: 'esd', kind: 'esd', addr: 'P00005', label: '비상정지' },
    { id: 'part', kind: 'act', addr: 'P00006', label: '부품 1개 투입' },
    { id: 'feed', kind: 'tog', label: '자동 투입', on: '2초마다', off: '정지' }
  ],
  faults: [
    { id: 'pb0_stuck', name: 'PB0 접점 융착 (항상 ON)', desc: 'PB0 접점이 붙어 손을 떼도 입력이 ON으로 유지됩니다.', clue: 'PB0를 누르지 않아도 P00000 LED가 켜져 있음' },
    { id: 'pb1_open', name: 'PB1 배선 단선 (항상 OFF)', desc: 'PB1 신호선이 끊어져 눌러도 입력이 들어오지 않습니다.', clue: 'PB1을 눌러도 P00001 이 OFF' },
    { id: 'l0_burnt', name: '램프 L0 단선', desc: 'PLC 출력은 ON이지만 램프가 점등되지 않습니다.', clue: 'P00040 출력 LED는 ON 인데 현장 램프는 소등' },
    { id: 'esd_open', name: '비상정지 회로 단선', desc: 'ESD_OK 신호가 끊어져 비상정지 상태로 인식됩니다.', clue: 'ESD 버튼이 정상인데 P00005 가 OFF' },
    { id: 'sensor_chatter', name: '센서 채터링', desc: '부품 1개 통과 시 센서 펄스가 여러 번 발생합니다.', clue: '부품 1개에 카운터가 2~3씩 증가' }
  ],
  init() { return { ctl: { pb0: 0, pb1: 0, pb2: 0, pb3: 0, ss0: 0, esd: 0, feed: 0 }, pulses: [], tt: 0, feedAcc: 0, parts: 0, lamps: [0, 0, 0, 0], bz: 0, partAnim: 0 }; },
  action(st, id) {
    if (id === 'part') {
      st.parts++;
      const t = st.tt + 0.05;
      st.pulses.push([t, t + 0.25]);
      st.partAnim = 1;
      if (st._chatter) { st.pulses.push([t + 0.3, t + 0.34]); st.pulses.push([t + 0.4, t + 0.44]); }
    }
  },
  onFault(st, id, on) { if (id === 'sensor_chatter') st._chatter = on; },
  sense(st, io, sim) {
    const c = st.ctl;
    setDI(io, 'P00000', c.pb0 || sim.has('pb0_stuck'));
    setDI(io, 'P00001', c.pb1 && !sim.has('pb1_open'));
    setDI(io, 'P00002', c.pb2); setDI(io, 'P00003', c.pb3);
    setDI(io, 'P00004', c.ss0);
    setDI(io, 'P00005', !c.esd && !sim.has('esd_open'));
    setDI(io, 'P00006', st.pulses.some(p => st.tt >= p[0] && st.tt < p[1]));
  },
  act(st, io, dt, sim) {
    st.tt += dt;
    st.pulses = st.pulses.filter(p => p[1] > st.tt);
    if (st.ctl.feed) { st.feedAcc += dt; if (st.feedAcc >= 2) { st.feedAcc = 0; this.action(st, 'part'); } } else st.feedAcc = 0;
    for (let i = 0; i < 4; i++) st.lamps[i] = getDO(io, 'P0004' + i);
    if (sim.has('l0_burnt')) st.lamps[0] = 0;
    st.bz = getDO(io, 'P00044');
    if (st.partAnim) st.partAnim = Math.max(0, st.partAnim - dt / 1.2);
  },
  svg(labels) {
    const L = a => (labels && labels[a]) || this.io.find(x => x.addr === a).name;
    return `<svg viewBox="0 0 460 260" class="plant-svg">
      <rect x="10" y="10" width="440" height="130" rx="10" class="panel-face"/>
      <text x="22" y="30" class="lbl">조작반 램프</text>
      ${svgLamp(70, 75, 'lamp0', L('P00040'))}${svgLamp(160, 75, 'lamp1', L('P00041'))}
      ${svgLamp(250, 75, 'lamp2', L('P00042'))}${svgLamp(340, 75, 'lamp3', L('P00043'))}
      <g data-k="bz" class="buzzer"><rect x="398" y="58" width="34" height="34" rx="6"/><path d="M406,75 h6 l8,-8 v16 l-8,-8" class="bz-ic"/>
      <text x="415" y="120" class="lbl c">${L('P00044')}</text></g>
      <rect x="10" y="150" width="440" height="100" rx="10" class="panel-face dim"/>
      <text x="22" y="170" class="lbl">부품 컨베이어 / 감지 센서 (${L('P00006')})</text>
      <rect x="40" y="205" width="380" height="16" rx="8" class="belt"/>
      <rect data-k="part" x="40" y="187" width="22" height="18" rx="3" class="part"/>
      <line x1="300" y1="178" x2="300" y2="232" class="beam" data-k="beam"/>
      <rect x="292" y="232" width="16" height="10" class="sensor-head"/>
      <text x="22" y="244" class="lbl small" data-k="parts">투입 부품: 0</text>
    </svg>`;
  },
  update(root, st, io, sim) {
    for (let i = 0; i < 4; i++) setCls(root, 'lamp' + i, 'on', st.lamps[i]);
    const lp = root.querySelector('[data-k="lamp0"]');
    if (lp) lp.classList.toggle('burnt', sim.has('l0_burnt'));
    setCls(root, 'bz', 'on', st.bz);
    setCls(root, 'beam', 'on', getDI(io, 'P00006'));
    const p = root.querySelector('[data-k="part"]');
    if (p) { p.setAttribute('x', 40 + (1 - st.partAnim) * 360); p.style.opacity = st.partAnim > 0 ? 1 : 0; }
    setTxt(root, 'parts', '투입 부품: ' + st.parts);
  },
  trends: [
    { name: 'L0', color: '#22c55e', get: s => s.lamps[0] ? 100 : 0, digital: true },
    { name: 'L1', color: '#3b82f6', get: s => s.lamps[1] ? 80 : 0, digital: true },
    { name: 'L2', color: '#f59e0b', get: s => s.lamps[2] ? 60 : 0, digital: true },
    { name: 'L3', color: '#ef4444', get: s => s.lamps[3] ? 40 : 0, digital: true }
  ],
  alarms: [
    { id: 'esd', text: '비상정지 입력 (ESD_OK OFF)', sev: 'crit', cond: (s, io) => !getDI(io, 'P00005') },
    { id: 'bz', text: '부저 출력 동작', sev: 'warn', cond: (s) => s.bz }
  ]
};

/* =====================================================================
 * 2) 펌프 P-101 급수 설비 (MVP)
 * ===================================================================== */
const PLANT_PUMP1 = {
  id: 'pump1', name: '급수 펌프 P-101 + 탱크 TK-101 (MVP)',
  desc: '펌프 1대가 탱크에 급수하고, 수요처로 배출되는 단순 공정. 레벨 스위치, 과부하 접점, 운전 피드백 포함',
  io: [
    { addr: 'P00000', name: 'PB_START', type: 'DI', desc: '기동 푸시버튼' },
    { addr: 'P00001', name: 'PB_STOP', type: 'DI', desc: '정지 푸시버튼 (누르면 ON)' },
    { addr: 'P00002', name: 'ESD_OK', type: 'DI', desc: '비상정지 정상 (정상 시 ON)' },
    { addr: 'P00003', name: 'OL_OK', type: 'DI', desc: '모터 과부하 정상 (정상 시 ON)' },
    { addr: 'P00004', name: 'P101_RUN_FB', type: 'DI', desc: '펌프 운전 피드백 (MC 보조접점)' },
    { addr: 'P00005', name: 'LSL', type: 'DI', desc: '탱크 저수위 스위치 (20% 이하 ON)' },
    { addr: 'P00006', name: 'LSH', type: 'DI', desc: '탱크 고수위 스위치 (80% 이상 ON)' },
    { addr: 'P00007', name: 'SEL_AUTO', type: 'DI', desc: '운전 선택 (ON=자동, OFF=수동)' },
    { addr: 'P00008', name: 'PB_RESET', type: 'DI', desc: '경보/트립 리셋 버튼' },
    { addr: 'P00040', name: 'P101_START', type: 'DO', desc: '펌프 기동 출력 (MC 코일)' },
    { addr: 'P00041', name: 'ALARM', type: 'DO', desc: '공통 경보 출력' }
  ],
  controls: [
    { id: 'pb_start', kind: 'mom', addr: 'P00000', label: 'START', color: 'green' },
    { id: 'pb_stop', kind: 'mom', addr: 'P00001', label: 'STOP', color: 'red' },
    { id: 'pb_reset', kind: 'mom', addr: 'P00008', label: 'RESET', color: 'yellow' },
    { id: 'sel_auto', kind: 'tog', addr: 'P00007', label: '운전 선택', on: '자동', off: '수동' },
    { id: 'esd', kind: 'esd', addr: 'P00002', label: '비상정지' },
    { id: 'ol_reset', kind: 'mom', label: 'OL 계전기 복귀', color: 'gray' },
    { id: 'outValve', kind: 'slider', label: '배출 밸브 HV-101', min: 0, max: 100, unit: '%' },
    { id: 'level', kind: 'slider', label: '탱크 수위 (실습용 직접 설정)', min: 0, max: 100, unit: '%', state: true }
  ],
  faults: [
    { id: 'fb_fail', name: 'RUN 피드백 미수신 (보조접점 불량)', desc: '펌프는 실제로 운전되지만 MC 보조접점 불량으로 RUN FB가 들어오지 않습니다.', clue: 'P00040 ON, 모터 전류 정상, 수위 상승 중인데 P00004 OFF' },
    { id: 'fb_slow', name: 'RUN 피드백 지연 (3초)', desc: '기동 후 3초 뒤에 RUN FB가 들어옵니다.', clue: '기동 직후 수 초간 P00004 OFF 후 ON' },
    { id: 'ol_trip', name: '모터 과부하 (OL 트립)', desc: '열동형 계전기가 동작하여 모터가 정지하고 OL_OK 접점이 OFF 됩니다.', clue: 'P00003 OFF, 모터 전류 0' },
    { id: 'impeller', name: '임펠러 손상 / 공회전', desc: '모터는 회전하지만 유량이 거의 없습니다.', clue: '운전 중인데 수위가 오르지 않고 전류가 낮음' },
    { id: 'lsl_stuck_off', name: 'LSL 레벨 스위치 고착 (OFF)', desc: '저수위에서도 LSL 이 ON 되지 않습니다.', clue: '수위가 20% 아래인데 P00005 OFF → 자동 기동 안 됨' },
    { id: 'lsh_stuck_off', name: 'LSH 레벨 스위치 고착 (OFF)', desc: '고수위에서도 LSH 가 ON 되지 않아 넘칠 수 있습니다.', clue: '수위가 80% 이상인데 P00006 OFF' },
    { id: 'esd_open', name: '비상정지 회로 단선', desc: 'ESD_OK 신호선 단선으로 비상정지로 인식됩니다.', clue: 'ESD 버튼이 정상인데 P00002 OFF' },
    { id: 'hmi_comm', name: 'PLC-HMI 통신 끊김', desc: 'HMI 데이터가 갱신되지 않습니다 (PLC 제어는 정상).', clue: 'HMI 하트비트 정지, 값이 고정됨' }
  ],
  init() {
    return { ctl: { pb_start: 0, pb_stop: 0, pb_reset: 0, sel_auto: 0, esd: 0, ol_reset: 0 }, level: 50, outValve: 40, motor: false, fb: false, fbT: 0, ol: false, flowIn: 0, flowOut: 0, amp: 0, ang: 0 };
  },
  onFault(st, id, on) { if (id === 'ol_trip' && on) st.ol = true; },
  sense(st, io, sim) {
    const c = st.ctl;
    setDI(io, 'P00000', c.pb_start); setDI(io, 'P00001', c.pb_stop);
    setDI(io, 'P00002', !c.esd && !sim.has('esd_open'));
    setDI(io, 'P00003', !st.ol);
    setDI(io, 'P00004', st.fb && !sim.has('fb_fail'));
    setDI(io, 'P00005', sim.has('lsl_stuck_off') ? 0 : st.level <= 20);
    setDI(io, 'P00006', sim.has('lsh_stuck_off') ? 0 : st.level >= 80);
    setDI(io, 'P00007', c.sel_auto); setDI(io, 'P00008', c.pb_reset);
  },
  act(st, io, dt, sim) {
    if (sim.has('ol_trip')) st.ol = true;
    else if (st.ctl.ol_reset) st.ol = false;
    const cmd = getDO(io, 'P00040');
    st.motor = !!cmd && !st.ol;
    if (st.motor) { st.fbT += dt; st.fb = st.fbT >= (sim.has('fb_slow') ? 3.0 : 0.4); } else { st.fbT = 0; st.fb = false; }
    const imp = sim.has('impeller');
    st.flowIn = st.motor ? (imp ? 0.2 : 3.0) : 0;
    st.flowOut = st.level > 0 ? st.outValve / 100 * 2.0 : 0;
    st.level = clamp(st.level + (st.flowIn - st.flowOut) * dt, 0, 100);
    const target = st.motor ? (imp ? 6.2 : 11.8 + st.outValve * 0.01) : 0;
    st.amp += (target - st.amp) * Math.min(1, dt * 4);
    st.alarm = getDO(io, 'P00041');
    st.ang = (st.ang + (st.motor ? 600 * dt : 0)) % 360;
    hmiTick(st, dt, sim, () => ({ lv: f1(st.level) + ' %', pump: st.motor ? '운전' : '정지', amp: f1(st.amp) + ' A', mode: st.ctl.sel_auto ? '자동' : '수동', alm: st.alarm ? '경보' : '정상' }));
  },
  svg() {
    return `<svg viewBox="0 0 460 270" class="plant-svg">
      <text x="14" y="22" class="lbl">수원</text>
      <rect x="10" y="30" width="44" height="60" rx="4" class="source"/>
      <path d="M54,70 H100" class="pipe" data-k="pipe-in1"/>
      ${svgPump(118, 70, 'pump', 'P-101')}
      <path d="M136,70 H190 V40 H262 V58" class="pipe" data-k="pipe-in2"/>
      <text x="150" y="112" class="lbl small" data-k="amp">0.0 A</text>
      <text x="150" y="126" class="lbl small" data-k="fb">FB: OFF</text>
      ${svgTank(220, 58, 100, 170, 'tank', `
        <line x1="216" y1="92" x2="228" y2="92" class="mark"/><text x="196" y="96" class="lbl small" data-k="lsh">LSH</text>
        <line x1="216" y1="194" x2="228" y2="194" class="mark"/><text x="196" y="198" class="lbl small" data-k="lsl">LSL</text>
        <text x="270" y="150" class="lbl c big" data-k="lv">50.0%</text><text x="270" y="250" class="lbl c">TK-101</text>`)}
      <path d="M320,214 H360" class="pipe" data-k="pipe-out1"/>
      ${svgValve(372, 214, 'hv', 'HV-101')}
      <path d="M384,214 H446 V240" class="pipe" data-k="pipe-out2"/>
      <text x="446" y="256" class="lbl c small">수요처</text>
      <text x="372" y="236" class="lbl c small" data-k="hvpct">40%</text>
      <g data-k="olbox"><rect x="60" y="150" width="104" height="40" rx="5" class="olbox"/><text x="112" y="166" class="lbl c small">과부하 계전기</text>
      <text x="112" y="182" class="lbl c small" data-k="olst">정상</text></g>
      <g data-k="alarm-lamp"><circle cx="30" cy="190" r="11" class="alarm-lamp"/><text x="30" y="216" class="lbl c small">ALARM</text></g>
      ${hmiBox(332, 22, 120, 140, [['수위', 'lv'], ['펌프', 'pump'], ['전류', 'amp'], ['모드', 'mode'], ['상태', 'alm']])}
    </svg>`;
  },
  update(root, st, io, sim) {
    setFill(root, 'tank', 220, 58, 100, 170, st.level);
    setTxt(root, 'lv', f1(st.level) + '%');
    const pump = root.querySelector('[data-k="pump"]');
    pump.classList.toggle('run', st.motor); pump.classList.toggle('trip', st.ol);
    setRot(root, 'pump-imp', 118, 70, st.ang);
    ['pipe-in1', 'pipe-in2'].forEach(k => setCls(root, k, 'flow', st.flowIn > 0.5));
    ['pipe-out1', 'pipe-out2'].forEach(k => setCls(root, k, 'flow', st.flowOut > 0.05));
    setTxt(root, 'amp', '전류 ' + f1(st.amp) + ' A');
    setTxt(root, 'fb', 'RUN FB: ' + (getDI(io, 'P00004') ? 'ON' : 'OFF'));
    setCls(root, 'lsh', 'act', getDI(io, 'P00006')); setCls(root, 'lsl', 'act', getDI(io, 'P00005'));
    setCls(root, 'hv', 'open', st.outValve > 0); setTxt(root, 'hvpct', st.outValve + '%');
    setCls(root, 'olbox', 'trip', st.ol); setTxt(root, 'olst', st.ol ? 'TRIP (복귀 필요)' : '정상');
    setCls(root, 'alarm-lamp', 'on', st.alarm);
    hmiRender(root, st, ['lv', 'pump', 'amp', 'mode', 'alm']);
  },
  trends: [
    { name: '탱크 수위 %', color: '#38bdf8', get: s => s.level },
    { name: 'P00040 기동출력', color: '#22c55e', get: (s, io) => getDO(io, 'P00040') ? 95 : 0, digital: true },
    { name: 'P00004 RUN FB', color: '#a3e635', get: (s, io) => getDI(io, 'P00004') ? 90 : 0, digital: true },
    { name: '모터 전류 (A×5)', color: '#f59e0b', get: s => s.amp * 5 },
    { name: 'P00041 ALARM', color: '#ef4444', get: (s, io) => getDO(io, 'P00041') ? 85 : 0, digital: true }
  ],
  alarms: [
    { id: 'ol', text: 'P-101 모터 과부하(OL) 트립', sev: 'crit', cond: s => s.ol },
    { id: 'esd', text: '비상정지 입력 (ESD_OK OFF)', sev: 'crit', cond: (s, io) => !getDI(io, 'P00002') },
    { id: 'alm', text: 'PLC 공통 경보 출력 (P00041)', sev: 'warn', cond: (s, io) => getDO(io, 'P00041') },
    { id: 'hh', text: 'TK-101 수위 매우 높음 (95% 이상)', sev: 'crit', cond: s => s.level >= 95 },
    { id: 'll', text: 'TK-101 수위 매우 낮음 (5% 이하)', sev: 'warn', cond: s => s.level <= 5 },
    { id: 'hmi', text: 'HMI 통신 타임아웃', sev: 'warn', cond: s => s.hmi && s.hmi.age > 3 }
  ]
};

/* =====================================================================
 * 3) 아날로그 레벨 제어 (LT-101 / FCV-101)
 * ===================================================================== */
const PLANT_ANALOG = {
  id: 'analog', name: '레벨 제어 루프 LT-101 / FCV-101 (아날로그·PID)',
  desc: '4~20mA 레벨 트랜스미터와 제어밸브로 탱크 레벨을 제어하는 공정. HMI에서 SV와 수동 MV 설정',
  io: [
    { addr: 'P00000', name: 'SS_AUTO', type: 'DI', desc: '제어 모드 (ON=자동/PID, OFF=수동)' },
    { addr: 'P00001', name: 'PB_RESET', type: 'DI', desc: '경보 리셋' },
    { addr: 'U02.00', name: 'LT101_RAW', type: 'AI', desc: 'LT-101 레벨 (4~20mA → 0~16000)' },
    { addr: 'U02.01', name: 'ZT101_RAW', type: 'AI', desc: 'FCV-101 개도 피드백 (4~20mA → 0~16000)' },
    { addr: 'U02.08', name: 'AI_DISC', type: 'AI', desc: '단선 검출 플래그 (bit0=CH0, bit1=CH1)' },
    { addr: 'U02.09', name: 'AI_RANGE', type: 'AI', desc: '범위 초과 플래그 (bit0=CH0, bit1=CH1)' },
    { addr: 'U03.00', name: 'FCV101_MV', type: 'AO', desc: 'FCV-101 개도 지령 (0~16000 → 4~20mA)' },
    { addr: 'P00040', name: 'LAH', type: 'DO', desc: '고레벨 경보 램프' },
    { addr: 'P00041', name: 'LAL', type: 'DO', desc: '저레벨 경보 램프' },
    { addr: 'P00042', name: 'ALARM', type: 'DO', desc: '계기 이상 경보' }
  ],
  extraVars: [
    { addr: 'D00100', name: 'LT101_PV', desc: '레벨 PV (0~1000 = 0.0~100.0%)' },
    { addr: 'D00101', name: 'ZT101_PV', desc: '밸브 개도 PV (0~1000)' },
    { addr: 'D00110', name: 'HMI_MAN_MV', desc: 'HMI 수동 개도 설정 (0~1000)' },
    { addr: 'D00200', name: 'HMI_SV', desc: 'HMI 레벨 설정값 SV (0~1000)' },
    { addr: 'D00300', name: 'PID_PARAM', desc: 'PID 파라미터 시작 (Kp,Ti,Td,방향,스팬)' }
  ],
  controls: [
    { id: 'ss_auto', kind: 'tog', addr: 'P00000', label: '제어 모드', on: '자동(PID)', off: '수동' },
    { id: 'pb_reset', kind: 'mom', addr: 'P00001', label: 'RESET', color: 'yellow' },
    { id: 'hmi_sv', kind: 'hmi', addr: 'D00200', label: 'HMI 레벨 SV', min: 0, max: 100, step: 1, scale: 10, unit: '%' },
    { id: 'hmi_mv', kind: 'hmi', addr: 'D00110', label: 'HMI 수동 개도', min: 0, max: 100, step: 1, scale: 10, unit: '%' },
    { id: 'hv', kind: 'slider', label: '배출 밸브 HV-102 (외란)', min: 0, max: 100, unit: '%' },
    { id: 'level', kind: 'slider', label: '탱크 수위 (실습용 직접 설정)', min: 0, max: 100, unit: '%', state: true }
  ],
  faults: [
    { id: 'lt_open', name: 'LT-101 신호선 단선 (0mA)', desc: '4~20mA 루프가 끊어져 0mA가 됩니다. 단선 플래그 U02.08.0 ON.', clue: 'U02.00 이 -192(하한), U02.08 bit0 ON' },
    { id: 'lt_over', name: 'LT-101 범위 초과 (22.5mA)', desc: '트랜스미터 이상으로 20mA를 넘는 신호가 들어옵니다.', clue: 'U02.00 이 16191(상한), U02.09 bit0 ON' },
    { id: 'lt_stuck', name: 'LT-101 신호 고정', desc: '실제 레벨이 변해도 측정값이 고정되어 있습니다.', clue: '밸브·유량이 변하는데 PV가 전혀 변하지 않음' },
    { id: 'valve_stuck', name: 'FCV-101 밸브 고착', desc: '개도 지령이 변해도 밸브가 움직이지 않습니다.', clue: 'U03.00(지령) 변화에도 ZT 피드백 고정' },
    { id: 'valve_mismatch', name: 'FCV-101 지령/피드백 불일치', desc: '포지셔너 이상으로 지령의 절반만 열립니다.', clue: '지령 60% → 피드백 30%' },
    { id: 'hmi_comm', name: 'PLC-HMI 통신 끊김', desc: 'HMI 데이터가 갱신되지 않습니다.', clue: 'HMI 하트비트 정지' }
  ],
  init() {
    return { ctl: { ss_auto: 0, pb_reset: 0 }, level: 30, hv: 40, vPos: 0, vCmd: 0, ltStuck: null, posStuck: null, inflow: 0, outflow: 0, mA: [4, 4] };
  },
  onFault(st, id, on) {
    if (id === 'lt_stuck') st.ltStuck = on ? st.level : null;
    if (id === 'valve_stuck') st.posStuck = on ? st.vPos : null;
  },
  sense(st, io, sim) {
    const c = st.ctl;
    setDI(io, 'P00000', c.ss_auto); setDI(io, 'P00001', c.pb_reset);
    const lvMeas = st.ltStuck != null ? st.ltStuck : st.level;
    let mA0 = 4 + 16 * lvMeas / 100 + (sim.headless ? 0 : (Math.random() - 0.5) * 0.01);
    if (sim.has('lt_open')) mA0 = 0;
    if (sim.has('lt_over')) mA0 = 22.5;
    const mA1 = 4 + 16 * st.vPos / 100;
    st.mA = [mA0, mA1];
    io.ai[0] = mAtoRaw(mA0); io.ai[1] = mAtoRaw(mA1);
    let disc = 0, rng = 0;
    st.mA.forEach((m, i) => { if (m < 3.2) disc |= 1 << i; if (m < 3.8 || m > 20.2) rng |= 1 << i; });
    io.ai[8] = disc; io.ai[9] = rng;
  },
  act(st, io, dt, sim) {
    st.vCmd = clamp(io.ao[0] / 160, 0, 100);
    let target = sim.has('valve_mismatch') ? st.vCmd * 0.5 : st.vCmd;
    if (st.posStuck != null) target = st.posStuck;
    const d = target - st.vPos, maxStep = 25 * dt;
    st.vPos += clamp(d, -maxStep, maxStep);
    st.inflow = st.vPos / 100 * 4.0;
    st.outflow = 0.35 * (st.hv / 100) * Math.sqrt(Math.max(0, st.level));
    st.level = clamp(st.level + (st.inflow - st.outflow) * dt, 0, 100);
    st.lah = getDO(io, 'P00040'); st.lal = getDO(io, 'P00041'); st.alarm = getDO(io, 'P00042');
    const D = sim.plc.mem.D;
    hmiTick(st, dt, sim, () => ({ pv: f1(D[100] / 10) + ' %', sv: f1(D[200] / 10) + ' %', mv: f1(io.ao[0] / 160) + ' %', mode: st.ctl.ss_auto ? '자동' : '수동', alm: st.alarm ? '계기이상' : (st.lah ? 'LAH' : st.lal ? 'LAL' : '정상') }));
  },
  svg() {
    return `<svg viewBox="0 0 460 270" class="plant-svg">
      <text x="12" y="22" class="lbl">공급 헤더</text>
      <path d="M10,52 H90" class="pipe" data-k="pin1"/>
      ${svgValve(104, 52, 'fcv', 'FCV-101')}
      <path d="M104,40 V22 H126" class="sig"/><rect x="126" y="12" width="74" height="22" rx="4" class="inst"/><text x="163" y="27" class="lbl c small" data-k="fcvtxt">0%/0%</text>
      <path d="M116,52 H170 V70" class="pipe" data-k="pin2"/>
      ${svgTank(130, 70, 110, 160, 'tank', `<text x="185" y="160" class="lbl c big" data-k="lv">30.0%</text><text x="185" y="250" class="lbl c">TK-102</text>
        <line x1="240" y1="102" x2="250" y2="102" class="mark warn"/><line x1="240" y1="198" x2="250" y2="198" class="mark warn"/>
        <line data-k="svline" x1="126" y1="150" x2="244" y2="150" class="svline"/>`)}
      <g><circle cx="275" cy="120" r="17" class="inst-c"/><text x="275" y="117" class="lbl c small">LT</text><text x="275" y="128" class="lbl c small">101</text>
      <path d="M240,120 H258" class="sig"/><text x="275" y="152" class="lbl c small" data-k="ma">4.00mA</text></g>
      <path d="M240,216 H300" class="pipe" data-k="pout1"/>
      ${svgValve(312, 216, 'hv', 'HV-102')}
      <path d="M324,216 H360 V246" class="pipe" data-k="pout2"/>
      <text x="312" y="240" class="lbl c small" data-k="hvpct">40%</text>
      <g data-k="lah"><circle cx="40" cy="120" r="10" class="alarm-lamp"/><text x="40" y="145" class="lbl c small">LAH</text></g>
      <g data-k="lal"><circle cx="40" cy="170" r="10" class="alarm-lamp amber"/><text x="40" y="195" class="lbl c small">LAL</text></g>
      <g data-k="alm"><circle cx="40" cy="220" r="10" class="alarm-lamp"/><text x="40" y="245" class="lbl c small">계기이상</text></g>
      ${hmiBox(332, 22, 120, 140, [['PV', 'pv'], ['SV', 'sv'], ['MV', 'mv'], ['모드', 'mode'], ['상태', 'alm']])}
    </svg>`;
  },
  update(root, st, io, sim) {
    setFill(root, 'tank', 130, 70, 110, 160, st.level);
    setTxt(root, 'lv', f1(st.level) + '%');
    setTxt(root, 'fcvtxt', `지령${Math.round(st.vCmd)}% 개도${Math.round(st.vPos)}%`);
    setCls(root, 'fcv', 'open', st.vPos > 1);
    setTxt(root, 'ma', st.mA[0].toFixed(2) + 'mA');
    ['pin1', 'pin2'].forEach(k => setCls(root, k, 'flow', st.inflow > 0.05));
    ['pout1', 'pout2'].forEach(k => setCls(root, k, 'flow', st.outflow > 0.05));
    setCls(root, 'hv', 'open', st.hv > 0); setTxt(root, 'hvpct', st.hv + '%');
    const sv = sim.plc.mem.D[200] / 10, y = 70 + 160 - 160 * clamp(sv, 0, 100) / 100;
    const l = root.querySelector('[data-k="svline"]'); if (l) { l.setAttribute('y1', y); l.setAttribute('y2', y); }
    root.querySelector('[data-k="lah"] circle').classList.toggle('on', !!st.lah);
    root.querySelector('[data-k="lal"] circle').classList.toggle('on', !!st.lal);
    root.querySelector('[data-k="alm"] circle').classList.toggle('on', !!st.alarm);
    hmiRender(root, st, ['pv', 'sv', 'mv', 'mode', 'alm']);
  },
  trends: [
    { name: '실제 레벨 %', color: '#38bdf8', get: s => s.level },
    { name: 'PV(D00100) %', color: '#a78bfa', get: (s, io, sim) => sim.plc.mem.D[100] / 10 },
    { name: 'SV(D00200) %', color: '#f472b6', get: (s, io, sim) => sim.plc.mem.D[200] / 10 },
    { name: 'MV 지령 %', color: '#22c55e', get: (s, io) => io.ao[0] / 160 },
    { name: '밸브 개도 %', color: '#f59e0b', get: s => s.vPos }
  ],
  alarms: [
    { id: 'disc', text: 'LT-101 단선 검출 (U02.08.0)', sev: 'crit', cond: (s, io) => io.ai[8] & 1 },
    { id: 'rng', text: 'LT-101 신호 범위 이상 (U02.09.0)', sev: 'warn', cond: (s, io) => io.ai[9] & 1 },
    { id: 'hh', text: 'TK-102 수위 매우 높음 (95% 이상)', sev: 'crit', cond: s => s.level >= 95 },
    { id: 'lah', text: 'PLC 고레벨 경보 LAH (P00040)', sev: 'warn', cond: s => s.lah },
    { id: 'lal', text: 'PLC 저레벨 경보 LAL (P00041)', sev: 'warn', cond: s => s.lal },
    { id: 'dev', text: 'FCV-101 지령/개도 편차 10% 초과', sev: 'warn', cond: s => Math.abs(s.vCmd - s.vPos) > 10 },
    { id: 'hmi', text: 'HMI 통신 타임아웃', sev: 'warn', cond: s => s.hmi && s.hmi.age > 3 }
  ]
};

/* =====================================================================
 * 4) 펌프 패키지 P-102A/B (Duty/Standby + 2oo3)
 * ===================================================================== */
function pumpModel(st, key, cmd, dt, failFb) {
  const p = st[key];
  p.motor = !!cmd && !p.ol;
  if (p.motor) { p.fbT += dt; p.fb = p.fbT >= 0.4; } else { p.fbT = 0; p.fb = false; }
  p.ang = (p.ang + (p.motor ? 600 * dt : 0)) % 360;
  p.fbIn = p.fb && !failFb;
}
const PLANT_DUTY = {
  id: 'duty', name: '펌프 패키지 P-102A/B (Duty/Standby·2oo3)',
  desc: '펌프 2대가 병렬로 탱크에 급수. 토출 헤더 압력 스위치 3개(PSH-1/2/3)로 2oo3 트립 구성',
  io: [
    { addr: 'P00000', name: 'SS_AUTO', type: 'DI', desc: '자동 운전 허가 (ON=자동)' },
    { addr: 'P00001', name: 'PB_RESET', type: 'DI', desc: '고장/트립 리셋' },
    { addr: 'P00002', name: 'ESD_OK', type: 'DI', desc: '비상정지 정상 (정상 시 ON)' },
    { addr: 'P00003', name: 'P102A_OL_OK', type: 'DI', desc: 'A 펌프 과부하 정상' },
    { addr: 'P00004', name: 'P102A_RUN_FB', type: 'DI', desc: 'A 펌프 운전 피드백' },
    { addr: 'P00005', name: 'P102B_OL_OK', type: 'DI', desc: 'B 펌프 과부하 정상' },
    { addr: 'P00006', name: 'P102B_RUN_FB', type: 'DI', desc: 'B 펌프 운전 피드백' },
    { addr: 'P00007', name: 'LSL', type: 'DI', desc: '저수위 스위치 (20% 이하 ON)' },
    { addr: 'P00008', name: 'LSH', type: 'DI', desc: '고수위 스위치 (80% 이상 ON)' },
    { addr: 'P00009', name: 'PSH1', type: 'DI', desc: '토출압 고 스위치 1 (5.0 bar)' },
    { addr: 'P0000A', name: 'PSH2', type: 'DI', desc: '토출압 고 스위치 2 (5.1 bar)' },
    { addr: 'P0000B', name: 'PSH3', type: 'DI', desc: '토출압 고 스위치 3 (4.9 bar)' },
    { addr: 'P00040', name: 'P102A_START', type: 'DO', desc: 'A 펌프 기동' },
    { addr: 'P00041', name: 'P102B_START', type: 'DO', desc: 'B 펌프 기동' },
    { addr: 'P00042', name: 'ALARM', type: 'DO', desc: '펌프 고장 경보' },
    { addr: 'P00043', name: 'TRIP', type: 'DO', desc: '2oo3 고압 트립 표시' },
    { addr: 'P00044', name: 'DISC_ALM', type: 'DO', desc: '압력 스위치 불일치 경보' }
  ],
  controls: [
    { id: 'ss_auto', kind: 'tog', addr: 'P00000', label: '자동 운전', on: '자동', off: '정지' },
    { id: 'pb_reset', kind: 'mom', addr: 'P00001', label: 'RESET', color: 'yellow' },
    { id: 'esd', kind: 'esd', addr: 'P00002', label: '비상정지' },
    { id: 'ol_reset', kind: 'mom', label: 'OL 계전기 복귀', color: 'gray' },
    { id: 'dValve', kind: 'slider', label: '토출 밸브 (닫으면 압력↑)', min: 0, max: 100, unit: '%' },
    { id: 'demand', kind: 'slider', label: '수요 유량', min: 0, max: 100, unit: '%' },
    { id: 'level', kind: 'slider', label: '탱크 수위 (실습용 직접 설정)', min: 0, max: 100, unit: '%', state: true }
  ],
  faults: [
    { id: 'pa_ol', name: 'P-102A 과부하 트립', desc: 'A 펌프 열동 계전기 동작', clue: 'P00003 OFF' },
    { id: 'pa_fb', name: 'P-102A 운전 피드백 불량', desc: 'A 펌프는 돌지만 FB 미수신', clue: 'P00040 ON, P00004 OFF' },
    { id: 'pb_ol', name: 'P-102B 과부하 트립', desc: 'B 펌프 열동 계전기 동작', clue: 'P00005 OFF' },
    { id: 'pb_fb', name: 'P-102B 운전 피드백 불량', desc: 'B 펌프는 돌지만 FB 미수신', clue: 'P00041 ON, P00006 OFF' },
    { id: 'psh1_on', name: 'PSH-1 고착 (ON)', desc: '압력과 무관하게 PSH-1 ON', clue: '압력 정상인데 P00009 ON' },
    { id: 'psh2_on', name: 'PSH-2 고착 (ON)', desc: '압력과 무관하게 PSH-2 ON', clue: '압력 정상인데 P0000A ON' },
    { id: 'psh3_on', name: 'PSH-3 고착 (ON)', desc: '압력과 무관하게 PSH-3 ON', clue: '압력 정상인데 P0000B ON' },
    { id: 'psh2_off', name: 'PSH-2 고착 (OFF)', desc: '고압에서도 PSH-2 OFF', clue: '고압인데 P0000A OFF' },
    { id: 'lsl_off', name: 'LSL 고착 (OFF)', desc: '저수위에서도 LSL OFF', clue: '수위 20% 미만인데 P00007 OFF' }
  ],
  init() {
    const p = () => ({ motor: false, fb: false, fbT: 0, ol: false, ang: 0, fbIn: false });
    return { ctl: { ss_auto: 0, pb_reset: 0, esd: 0, ol_reset: 0 }, level: 50, dValve: 80, demand: 50, press: 0, pa: p(), pb: p(), flowIn: 0, flowOut: 0 };
  },
  onFault(st, id, on) { if (on && id === 'pa_ol') st.pa.ol = true; if (on && id === 'pb_ol') st.pb.ol = true; },
  sense(st, io, sim) {
    const c = st.ctl;
    setDI(io, 'P00000', c.ss_auto); setDI(io, 'P00001', c.pb_reset);
    setDI(io, 'P00002', !c.esd);
    setDI(io, 'P00003', !st.pa.ol); setDI(io, 'P00004', st.pa.fb && !sim.has('pa_fb'));
    setDI(io, 'P00005', !st.pb.ol); setDI(io, 'P00006', st.pb.fb && !sim.has('pb_fb'));
    setDI(io, 'P00007', sim.has('lsl_off') ? 0 : st.level <= 20);
    setDI(io, 'P00008', st.level >= 80);
    const p = st.press;
    setDI(io, 'P00009', sim.has('psh1_on') || p >= 5.0);
    setDI(io, 'P0000A', !sim.has('psh2_off') && (sim.has('psh2_on') || p >= 5.1));
    setDI(io, 'P0000B', sim.has('psh3_on') || p >= 4.9);
  },
  act(st, io, dt, sim) {
    if (sim.has('pa_ol')) st.pa.ol = true; else if (st.ctl.ol_reset) st.pa.ol = false;
    if (sim.has('pb_ol')) st.pb.ol = true; else if (st.ctl.ol_reset) st.pb.ol = false;
    pumpModel(st, 'pa', getDO(io, 'P00040'), dt);
    pumpModel(st, 'pb', getDO(io, 'P00041'), dt);
    const n = (st.pa.motor ? 1 : 0) + (st.pb.motor ? 1 : 0);
    const target = n ? 3.0 + 3.5 * (1 - st.dValve / 100) + (n === 2 ? 0.8 : 0) : 0;
    st.press += (target - st.press) * Math.min(1, dt / 0.8);
    st.flowIn = n * 2.2 * (st.dValve / 100);
    st.flowOut = st.level > 0 ? 1.5 * st.demand / 100 : 0;
    st.level = clamp(st.level + (st.flowIn - st.flowOut) * dt, 0, 100);
    st.alarm = getDO(io, 'P00042'); st.trip = getDO(io, 'P00043'); st.disc = getDO(io, 'P00044');
    hmiTick(st, dt, sim, () => ({ lv: f1(st.level) + ' %', pa: st.pa.ol ? '트립' : st.pa.motor ? '운전' : '정지', pb: st.pb.ol ? '트립' : st.pb.motor ? '운전' : '정지', pr: st.press.toFixed(2) + ' bar', alm: st.trip ? 'TRIP' : st.alarm ? '고장' : '정상' }));
  },
  svg() {
    return `<svg viewBox="0 0 460 270" class="plant-svg">
      <rect x="8" y="40" width="40" height="150" rx="4" class="source"/><text x="10" y="32" class="lbl small">수원</text>
      <path d="M48,70 H86" class="pipe" data-k="ina"/><path d="M48,160 H86" class="pipe" data-k="inb"/>
      ${svgPump(104, 70, 'pa', 'P-102A')}${svgPump(104, 160, 'pb', 'P-102B')}
      <text x="104" y="40" class="lbl c small" data-k="pa-st">정지</text><text x="104" y="130" class="lbl c small" data-k="pb-st">정지</text>
      <path d="M122,70 H160 V115" class="pipe" data-k="outa"/><path d="M122,160 H160 V115" class="pipe" data-k="outb"/>
      <path d="M160,115 H196" class="pipe" data-k="hdr"/>
      ${svgValve(208, 115, 'dv', '토출밸브')}
      <path d="M220,115 H262 V70" class="pipe" data-k="hdr2"/>
      <g><rect x="126" y="190" width="108" height="64" rx="5" class="inst"/><text x="180" y="205" class="lbl c small">토출 헤더 압력</text>
      <text x="180" y="222" class="lbl c" data-k="press">0.00 bar</text>
      <g data-k="psh1"><circle cx="148" cy="240" r="6" class="sw"/></g><g data-k="psh2"><circle cx="180" cy="240" r="6" class="sw"/></g><g data-k="psh3"><circle cx="212" cy="240" r="6" class="sw"/></g>
      <text x="148" y="252" class="lbl c tiny">PSH1</text><text x="180" y="252" class="lbl c tiny">PSH2</text><text x="212" y="252" class="lbl c tiny">PSH3</text></g>
      <path d="M180,115 V190" class="sig"/>
      ${svgTank(240, 70, 80, 150, 'tank', `<text x="280" y="150" class="lbl c big" data-k="lv">50%</text><text x="280" y="236" class="lbl c">TK-103</text>`)}
      <path d="M320,205 H350 V250" class="pipe" data-k="dem"/><text x="350" y="264" class="lbl c small">수요처</text>
      <g data-k="trip"><rect x="330" y="176" width="54" height="20" rx="4" class="trip-lamp"/><text x="357" y="190" class="lbl c small">TRIP</text></g>
      <g data-k="alm"><circle cx="400" cy="186" r="9" class="alarm-lamp"/><text x="400" y="210" class="lbl c tiny">ALARM</text></g>
      <g data-k="discl"><circle cx="432" cy="186" r="9" class="alarm-lamp amber"/><text x="432" y="210" class="lbl c tiny">DISC</text></g>
      ${hmiBox(332, 14, 120, 140, [['수위', 'lv'], ['A 펌프', 'pa'], ['B 펌프', 'pb'], ['압력', 'pr'], ['상태', 'alm']])}
    </svg>`;
  },
  update(root, st, io, sim) {
    setFill(root, 'tank', 240, 70, 80, 150, st.level);
    setTxt(root, 'lv', f1(st.level) + '%');
    for (const [k, cy] of [['pa', 70], ['pb', 160]]) {
      const el = root.querySelector(`[data-k="${k}"]`); el.classList.toggle('run', st[k].motor); el.classList.toggle('trip', st[k].ol);
      setRot(root, k + '-imp', 104, cy, st[k].ang);
      setTxt(root, k + '-st', st[k].ol ? 'OL 트립' : st[k].motor ? ('운전 FB:' + (st[k].fbIn ? 'ON' : 'OFF')) : '정지');
    }
    setCls(root, 'ina', 'flow', st.pa.motor); setCls(root, 'outa', 'flow', st.pa.motor);
    setCls(root, 'inb', 'flow', st.pb.motor); setCls(root, 'outb', 'flow', st.pb.motor);
    setCls(root, 'hdr', 'flow', st.flowIn > 0.05); setCls(root, 'hdr2', 'flow', st.flowIn > 0.05);
    setCls(root, 'dem', 'flow', st.flowOut > 0.05); setCls(root, 'dv', 'open', st.dValve > 0);
    setTxt(root, 'press', st.press.toFixed(2) + ' bar');
    setCls(root, 'psh1', 'on', getDI(io, 'P00009')); setCls(root, 'psh2', 'on', getDI(io, 'P0000A')); setCls(root, 'psh3', 'on', getDI(io, 'P0000B'));
    setCls(root, 'trip', 'on', st.trip);
    root.querySelector('[data-k="alm"] circle').classList.toggle('on', !!st.alarm);
    root.querySelector('[data-k="discl"] circle').classList.toggle('on', !!st.disc);
    hmiRender(root, st, ['lv', 'pa', 'pb', 'pr', 'alm']);
  },
  trends: [
    { name: '탱크 수위 %', color: '#38bdf8', get: s => s.level },
    { name: 'A 펌프 운전', color: '#22c55e', get: s => s.pa.motor ? 95 : 0, digital: true },
    { name: 'B 펌프 운전', color: '#a78bfa', get: s => s.pb.motor ? 88 : 0, digital: true },
    { name: '토출압 (bar×10)', color: '#f59e0b', get: s => s.press * 10 },
    { name: 'TRIP', color: '#ef4444', get: (s, io) => getDO(io, 'P00043') ? 80 : 0, digital: true }
  ],
  alarms: [
    { id: 'paol', text: 'P-102A 과부하 트립', sev: 'crit', cond: s => s.pa.ol },
    { id: 'pbol', text: 'P-102B 과부하 트립', sev: 'crit', cond: s => s.pb.ol },
    { id: 'esd', text: '비상정지 입력 (ESD_OK OFF)', sev: 'crit', cond: (s, io) => !getDI(io, 'P00002') },
    { id: 'hp', text: '토출 헤더 고압 (5.0 bar 이상)', sev: 'warn', cond: s => s.press >= 5.0 },
    { id: 'trip', text: 'PLC 2oo3 트립 출력 (P00043)', sev: 'crit', cond: s => s.trip },
    { id: 'alm', text: 'PLC 펌프 고장 경보 (P00042)', sev: 'warn', cond: s => s.alarm },
    { id: 'disc', text: 'PLC 압력 스위치 불일치 경보 (P00044)', sev: 'warn', cond: s => s.disc }
  ]
};

const PLANTS = { panel: PLANT_PANEL, pump1: PLANT_PUMP1, analog: PLANT_ANALOG, duty: PLANT_DUTY };
if (typeof module !== 'undefined') module.exports = { PLANTS };
