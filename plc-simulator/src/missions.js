'use strict';
/* =====================================================================
 * missions.js — 난이도별 미션, 자동 평가 시나리오, 힌트, 모범 답안(IL)
 * ===================================================================== */

/* ---------- 시나리오 작성 헬퍼 ---------- */
const at = (t, o) => Object.assign({ t }, o);
const press = (t, id, dur) => [at(t, { ctl: { [id]: 1 } }), at(t + (dur || 0.3), { ctl: { [id]: 0 } })];
const ex = (t, fn, msg) => at(t, { expect: [[fn, msg]] });
const ON = (a) => s => s.b(a) === 1;
const OFF = (a) => s => s.b(a) === 0;
const near = (a, v, tol) => s => Math.abs(s.w(a) - v) <= tol;

const LEVEL_INFO = {
  1: { name: 'LEVEL 1 · PLC 기초 / 입문', color: '#22c55e' },
  2: { name: 'LEVEL 2 · 시퀀스 제어 / 초급', color: '#3b82f6' },
  3: { name: 'LEVEL 3 · 공정 제어 / 중급', color: '#a855f7' },
  4: { name: 'LEVEL 4 · 고장 진단 / 고급', color: '#f59e0b' },
  5: { name: 'LEVEL 5 · 현장 응용 프로젝트', color: '#ef4444' },
  0: { name: '자유 실습 (샌드박스)', color: '#64748b' }
};

/* ---------- 모범 답안 (IL) ---------- */
const ANS = {};
ANS.mvp = `; [렁1] 기동 감시: 기동 출력 ON 인데 RUN FB 없으면 5초 타이머
LOAD     P00040
AND NOT  P00004
TON      T0000  50

; [렁2] 트립 래치: 기동실패 또는 과부하 → 트립, RESET으로 해제
LOAD     T0000
OR NOT   P00003
OR       M00001
AND NOT  P00008
OUT      M00001

; [렁3] 운전 자기유지: 수동 START 또는 자동(저수위) 기동 / STOP·고수위·비상정지·트립 시 정지
LOAD     P00000
AND NOT  P00007
LOAD     P00005
AND      P00007
ORB
OR       M00000
AND NOT  P00001
AND NOT  P00006
AND      P00002
AND NOT  M00001
OUT      M00000

; [렁4] 출력
LOAD     M00000
OUT      P00040

; [렁5] 공통 경보
LOAD     M00001
OUT      P00041
END`;

ANS.pid = `; [렁1] 첫 스캔: PID 파라미터 초기화 (Kp=2.00, Ti=30.0s, Td=0, 역동작, PV스팬 1000)
LOAD     _1ON
MOV      200  D00300
MOV      300  D00301
MOV      0  D00302
MOV      0  D00303
MOV      1000  D00304

; [렁2] 레벨 스케일링 0~16000 → 0~1000 (0.1%)
LOAD     _ON
DIV      U02.00  16  D00100

; [렁3] 자동: PID 연산 → FCV-101 개도 지령
LOAD     P00000
PID      D00200  D00100  U03.00  D00300

; [렁4] 수동: HMI 개도(0~1000) → 0~16000
LOAD NOT P00000
MUL      D00110  16  D00120
MOV      D00120  U03.00
END`;

ANS.duty = `; [렁1] 운전 요구: 저수위 기동, 고수위 정지 (자동·ESD 정상 조건)
LOAD     P00007
OR       M00000
AND NOT  P00008
AND      P00000
AND      P00002
AND NOT  M00030
OUT      M00000

; [렁2~3] 교번: 운전 요구 종료(하강 에지)마다 Duty 전환 (M00010 OFF=A, ON=B)
LOADN    M00000
AND NOT  M00010
OUT      M00011
LOADN    M00000
AND      M00010
OUT      M00012

LOAD     M00011
SET      M00010

LOAD     M00012
RST      M00010

; [렁] A 펌프 기동 실패 감시 (5초)
LOAD     P00040
AND NOT  P00004
TON      T0010  50

LOAD     P00041
AND NOT  P00006
TON      T0011  50

; [렁] A/B 고장 래치 (과부하 또는 기동 실패), RESET으로 해제
LOAD     T0010
OR NOT   P00003
OR       M00020
AND NOT  P00001
OUT      M00020

LOAD     T0011
OR NOT   P00005
OR       M00021
AND NOT  P00001
OUT      M00021

; [렁] A 운전: Duty=A 이거나 B 고장
LOAD     M00000
AND NOT  M00020
LOAD NOT M00010
OR       M00021
ANDB
OUT      P00040

; [렁] B 운전: Duty=B 이거나 A 고장
LOAD     M00000
AND NOT  M00021
LOAD     M00010
OR       M00020
ANDB
OUT      P00041

LOAD     M00020
OR       M00021
OUT      P00042
END`;

ANS.vote = `; [렁1] 2oo3 보팅: 3개 중 2개 이상 ON → 트립 래치 (조건 해소 후 RESET으로 해제)
LOAD     P00009
AND      P0000A
LOAD     P00009
AND      P0000B
ORB
LOAD     P0000A
AND      P0000B
ORB
LOAD     M00030
AND NOT  P00001
ORB
OUT      M00030

LOAD     M00030
OUT      P00043

; [렁2] 불일치: 3개가 같지 않은 상태 3초 지속 → DISC 경보
LOAD     P00009
OR       P0000A
OR       P0000B
LOAD NOT P00009
OR NOT   P0000A
OR NOT   P0000B
ANDB
TON      T0020  30

LOAD     T0020
OUT      P00044
END`;

ANS.pkg = ANS.vote.replace(/\nEND$/, '') + '\n\n' + ANS.duty;

/* ---------- 미션 목록 ---------- */
const MISSIONS = [
  /* ============ LEVEL 1 ============ */
  {
    id: 'L1-1', level: 1, plant: 'panel', title: 'a접점·b접점과 출력 코일',
    brief: 'PLC의 가장 기본인 <b>a접점(NO)</b>, <b>b접점(NC)</b>과 <b>출력 코일</b>을 이해합니다. 입력 이미지(P0000x)가 래더 접점을 통해 출력(P0004x)으로 연결되는 흐름을 관찰하세요.',
    reqs: ['PB0(P00000)을 누르고 있는 동안 램프 L0(P00040) 점등', 'PB1(P00001)을 누르지 않을 때 L1(P00041) 점등, 누르면 소등 (b접점 사용)'],
    hints: ['렁 1: [ P00000 a접점 ] ── ( P00040 코일 )', 'b접점은 입력이 OFF일 때 도통합니다. 툴바의 ┤/├ (F4)를 사용하세요.', 'IL로 쓰면: LOAD P00000 / OUT P00040 / LOAD NOT P00001 / OUT P00041'],
    answer: `LOAD     P00000\nOUT      P00040\n\nLOAD NOT P00001\nOUT      P00041\nEND`,
    tests: [
      { name: '초기 상태', pts: 30, steps: [ex(0.3, OFF('P00040'), 'PB0를 누르지 않았는데 L0가 켜져 있습니다'), ex(0.3, ON('P00041'), 'PB1을 누르지 않았을 때 L1은 켜져 있어야 합니다 (b접점)')] },
      { name: 'PB0 누름/뗌', pts: 35, steps: [...press(0.2, 'pb0', 0.5), ex(0.5, ON('P00040'), 'PB0를 누르는 동안 L0가 켜져야 합니다'), ex(1.0, OFF('P00040'), 'PB0를 떼면 L0가 꺼져야 합니다')] },
      { name: 'PB1 누름/뗌', pts: 35, steps: [...press(0.2, 'pb1', 0.5), ex(0.5, OFF('P00041'), 'PB1을 누르면 L1이 꺼져야 합니다'), ex(1.0, ON('P00041'), 'PB1을 떼면 L1이 다시 켜져야 합니다')] }
    ]
  },
  {
    id: 'L1-2', level: 1, plant: 'panel', title: 'AND · OR · XOR 논리 회로',
    brief: '직렬 연결은 <b>AND</b>, 병렬 연결(세로선)은 <b>OR</b> 입니다. 세로선(F6)으로 분기를 만들고, a/b 접점을 조합해 XOR(배타적 논리합)을 구성해 보세요.',
    reqs: ['L0 = PB0 AND PB1', 'L1 = PB2 OR PB3', 'L2 = PB0 XOR PB1 (둘 중 하나만 눌렸을 때)'],
    hints: ['OR 회로: 첫 줄에 PB2, 둘째 줄에 PB3를 놓고 PB2 셀 오른쪽 아래에 세로선을 넣습니다.', 'XOR = (PB0 · /PB1) + (/PB0 · PB1) — 두 줄의 직렬 회로를 병렬로 묶습니다.', '세로선은 "왼쪽 셀의 오른쪽 경계"에서 아래 행과 연결됩니다.'],
    answer: `LOAD     P00000\nAND      P00001\nOUT      P00040\n\nLOAD     P00002\nOR       P00003\nOUT      P00041\n\nLOAD     P00000\nAND NOT  P00001\nLOAD NOT P00000\nAND      P00001\nORB\nOUT      P00042\nEND`,
    tests: (() => {
      const combos = [[0, 0], [1, 0], [0, 1], [1, 1]];
      const t = combos.map(([a, b]) => ({
        name: `PB0=${a}, PB1=${b}`, pts: 15,
        steps: [at(0.1, { ctl: { pb0: a, pb1: b } }),
        ex(0.4, s => s.b('P00040') === (a & b), `PB0=${a}, PB1=${b} 일 때 L0(AND)는 ${a & b ? 'ON' : 'OFF'} 이어야 합니다`),
        ex(0.4, s => s.b('P00042') === (a ^ b), `PB0=${a}, PB1=${b} 일 때 L2(XOR)는 ${a ^ b ? 'ON' : 'OFF'} 이어야 합니다`)]
      }));
      t.push({
        name: 'OR 회로 (PB2/PB3)', pts: 40,
        steps: [ex(0.2, OFF('P00041'), '둘 다 OFF면 L1 OFF'), at(0.3, { ctl: { pb2: 1 } }), ex(0.5, ON('P00041'), 'PB2만 ON → L1 ON'),
        at(0.6, { ctl: { pb2: 0, pb3: 1 } }), ex(0.8, ON('P00041'), 'PB3만 ON → L1 ON'), at(0.9, { ctl: { pb3: 0 } }), ex(1.1, OFF('P00041'), '모두 OFF → L1 OFF')]
      });
      return t;
    })()
  },
  {
    id: 'L1-3', level: 1, plant: 'panel', title: '자기유지 회로 (정지 우선)',
    labels: { P00000: 'PB_START', P00001: 'PB_STOP', P00040: 'L_RUN' },
    brief: '순간 접점인 푸시버튼으로 램프를 켜고 유지하는 <b>자기유지(Self-holding)</b> 회로입니다. 출력 자신의 a접점을 START와 병렬로 연결합니다. START와 STOP이 동시에 눌리면 <b>정지가 우선</b>해야 합니다.',
    reqs: ['PB_START(P00000)를 눌렀다 떼도 L_RUN(P00040) 점등 유지', 'PB_STOP(P00001)을 누르면 소등', 'START·STOP 동시 입력 시 소등 (정지 우선)'],
    hints: ['START 와 병렬로 P00040 a접점을 넣으세요 (세로선).', 'STOP은 병렬 블록 뒤에 b접점으로 직렬 연결하면 정지 우선이 됩니다.', 'IL: LOAD P00000 / OR P00040 / AND NOT P00001 / OUT P00040'],
    answer: `LOAD     P00000\nOR       P00040\nAND NOT  P00001\nOUT      P00040\nEND`,
    tests: [
      { name: '기동 후 자기유지', pts: 35, steps: [...press(0.2, 'pb0'), ex(0.4, ON('P00040'), 'START 입력 시 L_RUN이 켜져야 합니다'), ex(1.5, ON('P00040'), 'START를 뗀 후에도 L_RUN이 유지되어야 합니다 (자기유지)')] },
      { name: '정지', pts: 30, steps: [...press(0.2, 'pb0'), ...press(1.0, 'pb1'), ex(1.2, OFF('P00040'), 'STOP 입력 시 꺼져야 합니다'), ex(2.0, OFF('P00040'), 'STOP을 뗀 후 다시 켜지면 안 됩니다')] },
      { name: '정지 우선', pts: 35, steps: [at(0.2, { ctl: { pb0: 1, pb1: 1 } }), ex(0.5, OFF('P00040'), 'START·STOP 동시 입력 시 정지가 우선해야 합니다'), at(0.6, { ctl: { pb0: 0, pb1: 0 } }), ...press(1.0, 'pb0'), at(1.6, { ctl: { pb0: 1 } }), at(1.7, { ctl: { pb1: 1 } }), ex(1.9, OFF('P00040'), 'START를 누른 채 STOP을 눌러도 꺼져야 합니다'), at(2, { ctl: { pb0: 0, pb1: 0 } })] }
    ]
  },
  {
    id: 'L1-4', level: 1, plant: 'panel', title: '인터록 회로 (정·역회전)',
    labels: { P00000: 'PB_FWD', P00001: 'PB_REV', P00002: 'PB_STOP', P00040: 'MC_FWD', P00041: 'MC_REV' },
    brief: '정회전·역회전 전자접촉기가 동시에 투입되면 단락 사고가 납니다. 서로의 b접점을 넣어 <b>인터록</b>을 구성하세요. 방향 전환은 반드시 정지 후 가능합니다.',
    reqs: ['PB_FWD → MC_FWD(L0) 자기유지, PB_REV → MC_REV(L1) 자기유지', 'PB_STOP → 모두 정지', 'MC_FWD와 MC_REV는 어떤 경우에도 동시에 ON 금지', '운전 중 반대 방향 버튼은 무시'],
    hints: ['각 회로에 상대 출력의 b접점을 직렬로 넣으세요.', '두 버튼을 동시에 눌러도 한쪽만 ON 되는지 확인하세요 (스캔 순서!).'],
    answer: `LOAD     P00000\nOR       P00040\nAND NOT  P00002\nAND NOT  P00041\nOUT      P00040\n\nLOAD     P00001\nOR       P00041\nAND NOT  P00002\nAND NOT  P00040\nOUT      P00041\nEND`,
    tests: [
      { name: '정회전 → 역회전 무시 → 정지', pts: 35, always: [{ fn: s => !(s.b('P00040') && s.b('P00041')), msg: 'MC_FWD와 MC_REV가 동시에 ON 되었습니다 (인터록 실패)' }], steps: [...press(0.2, 'pb0'), ex(0.8, ON('P00040'), 'PB_FWD 후 MC_FWD 자기유지'), ...press(1.0, 'pb1'), ex(1.5, s => s.b('P00040') && !s.b('P00041'), '정회전 중 PB_REV는 무시되어야 합니다'), ...press(2.0, 'pb2'), ex(2.5, s => !s.b('P00040') && !s.b('P00041'), 'PB_STOP 시 모두 정지')] },
      { name: '역회전 운전', pts: 30, always: [{ fn: s => !(s.b('P00040') && s.b('P00041')), msg: '동시 ON 발생' }], steps: [...press(0.2, 'pb1'), ex(0.8, s => s.b('P00041') && !s.b('P00040'), 'PB_REV 후 MC_REV 자기유지'), ...press(1.0, 'pb0'), ex(1.5, OFF('P00040'), '역회전 중 PB_FWD 무시'), ...press(2.0, 'pb2'), ex(2.5, OFF('P00041'), '정지')] },
      { name: '동시 입력', pts: 35, always: [{ fn: s => !(s.b('P00040') && s.b('P00041')), msg: '두 버튼 동시 입력 시 MC_FWD/MC_REV가 동시에 ON 되었습니다' }], steps: [at(0.2, { ctl: { pb0: 1, pb1: 1 } }), at(0.6, { ctl: { pb0: 0, pb1: 0 } }), ex(1.0, s => !(s.b('P00040') && s.b('P00041')), '동시 ON 금지')] }
    ]
  },
  {
    id: 'L1-5', level: 1, plant: 'panel', title: '비상정지 포함 램프 회로 (Fail-safe)',
    labels: { P00000: 'PB_START', P00001: 'PB_STOP', P00005: 'ESD_OK', P00040: 'L_RUN', P00043: 'L_ESD' },
    brief: '기획안 LEVEL 1 실습 과제입니다. 비상정지 신호는 <b>정상 시 ON</b>(b접점 배선, Fail-safe)으로 들어옵니다. 배선이 끊어져도 안전 측(정지)으로 동작하도록 <b>a접점</b>으로 사용합니다.',
    reqs: ['START/STOP 자기유지 회로로 L_RUN(P00040) 제어', 'ESD_OK(P00005)가 OFF 되면 즉시 소등', '비상정지 해제 후 자동 재기동 금지 (START 재입력 필요)', '비상정지 중 L_ESD(P00043) 점등'],
    hints: ['ESD_OK는 정상 시 ON 이므로 a접점으로 직렬 연결합니다.', 'ESD_OK를 자기유지 블록 뒤에 직렬로 넣으면 해제 후에도 재기동하지 않습니다.', 'L_ESD = ESD_OK의 b접점'],
    answer: `LOAD     P00000\nOR       P00040\nAND NOT  P00001\nAND      P00005\nOUT      P00040\n\nLOAD NOT P00005\nOUT      P00043\nEND`,
    tests: [
      { name: '정상 기동/정지', pts: 25, steps: [...press(0.2, 'pb0'), ex(1.0, ON('P00040'), '기동 후 L_RUN 유지'), ex(1.0, OFF('P00043'), '정상 시 L_ESD 소등'), ...press(1.2, 'pb1'), ex(1.6, OFF('P00040'), 'STOP 시 소등')] },
      { name: '비상정지 동작', pts: 30, steps: [...press(0.2, 'pb0'), at(1.0, { ctl: { esd: 1 } }), ex(1.05, OFF('P00040'), '비상정지 시 즉시(1~2 스캔 이내) 소등해야 합니다'), ex(1.2, ON('P00043'), '비상정지 중 L_ESD 점등')] },
      { name: '해제 후 재기동 금지', pts: 30, steps: [...press(0.2, 'pb0'), at(1.0, { ctl: { esd: 1 } }), at(1.5, { ctl: { esd: 0 } }), ex(2.5, OFF('P00040'), '비상정지 해제 후 자동으로 재기동되면 안 됩니다'), ...press(3.0, 'pb0'), ex(3.6, ON('P00040'), '해제 후 START 재입력 시 기동')] },
      { name: '배선 단선 시 안전 정지', pts: 15, steps: [...press(0.2, 'pb0'), at(1.0, { fault: { esd_open: true } }), ex(1.2, OFF('P00040'), 'ESD 회로 단선 시에도 정지해야 합니다 (Fail-safe)')] }
    ]
  },
  /* ============ LEVEL 2 ============ */
  {
    id: 'L2-1', level: 2, plant: 'panel', title: '기동 지연 타이머 (TON)',
    labels: { P00000: 'PB_START', P00001: 'PB_STOP', P00040: 'L_RUN', P00041: 'L_WAIT' },
    brief: '<b>TON</b>(온 딜레이)은 입력이 ON 된 뒤 설정시간이 지나면 접점이 ON 됩니다. T0000~T0199는 <b>100ms 단위</b>이므로 3초 = 설정값 30 입니다.',
    reqs: ['START 입력 시 운전 래치(M00000) ON, STOP 시 해제', '래치 ON 후 3초 뒤 L_RUN(P00040) 점등', '대기 중(래치 ON, 3초 전)에는 L_WAIT(P00041) 점등'],
    require: ['TON'],
    hints: ['M00000 자기유지 → M00000 a접점으로 TON T0000 30', 'L_RUN = T0000 a접점, L_WAIT = M00000 · /T0000', '응용명령(F10)에서 "TON T0000 30" 입력'],
    answer: `LOAD     P00000\nOR       M00000\nAND NOT  P00001\nOUT      M00000\n\nLOAD     M00000\nTON      T0000  30\n\nLOAD     T0000\nOUT      P00040\n\nLOAD     M00000\nAND NOT  T0000\nOUT      P00041\nEND`,
    tests: [
      { name: '3초 지연 기동', pts: 40, steps: [...press(0.2, 'pb0'), ex(1.0, ON('P00041'), '대기 중 L_WAIT 점등'), ex(2.9, OFF('P00040'), '3초가 지나기 전에 L_RUN이 켜졌습니다'), ex(3.5, ON('P00040'), '3초 후 L_RUN이 켜져야 합니다'), ex(3.5, OFF('P00041'), '운전 시작 후 L_WAIT 소등')] },
      { name: '정지 후 재기동 시 타이머 리셋', pts: 40, steps: [...press(0.2, 'pb0'), ...press(4.0, 'pb1'), ex(4.4, s => !s.b('P00040') && !s.b('P00041'), 'STOP 시 모두 소등'), ...press(5.0, 'pb0'), ex(7.6, OFF('P00040'), '재기동 시 타이머가 처음부터 다시 계수되어야 합니다'), ex(8.5, ON('P00040'), '재기동 3초 후 점등')] },
      { name: '대기 중 정지', pts: 20, steps: [...press(0.2, 'pb0'), ...press(1.5, 'pb1'), ex(4.0, OFF('P00040'), '대기 중 STOP 하면 운전하면 안 됩니다')] }
    ]
  },
  {
    id: 'L2-2', level: 2, plant: 'panel', title: '오프 딜레이 환기팬 (TOFF)',
    labels: { P00004: 'SS_FAN', P00040: 'FAN' },
    brief: '<b>TOFF</b>(오프 딜레이)는 입력이 OFF 된 뒤에도 설정시간 동안 접점을 유지합니다. 조명이 꺼진 뒤에도 일정 시간 환기팬을 돌리는 회로입니다.',
    reqs: ['SS_FAN(P00004) ON 시 FAN(P00040) 즉시 운전', 'SS_FAN OFF 후 5초 동안 계속 운전 후 정지'],
    require: ['TOFF'],
    hints: ['LOAD P00004 → TOFF T0001 50 → LOAD T0001 → OUT P00040'],
    answer: `LOAD     P00004\nTOFF     T0001  50\n\nLOAD     T0001\nOUT      P00040\nEND`,
    tests: [
      { name: '즉시 운전', pts: 30, steps: [at(0.2, { ctl: { ss0: 1 } }), ex(0.4, ON('P00040'), 'SS_FAN ON 시 즉시 운전')] },
      { name: '5초 오프 딜레이', pts: 50, steps: [at(0.2, { ctl: { ss0: 1 } }), at(2.0, { ctl: { ss0: 0 } }), ex(5.5, ON('P00040'), 'SS_FAN OFF 후 5초간 운전이 유지되어야 합니다'), ex(7.4, OFF('P00040'), 'OFF 후 5초가 지나면 정지해야 합니다')] },
      { name: '재투입', pts: 20, steps: [at(0.2, { ctl: { ss0: 1 } }), at(1.0, { ctl: { ss0: 0 } }), at(3.0, { ctl: { ss0: 1 } }), ex(8.5, ON('P00040'), '다시 ON 하면 계속 운전')] }
    ]
  },
  {
    id: 'L2-3', level: 2, plant: 'panel', title: '부품 계수 카운터 (CTU)',
    labels: { P00006: 'SENSOR', P00002: 'PB_RESET', P00040: 'L_FULL', P00044: 'BZ' },
    brief: '컨베이어의 부품 감지 센서 펄스를 <b>CTU</b>로 계수합니다. 5개가 모이면 박스 완료 램프와 부저를 켜고, RESET 버튼으로 카운터를 초기화합니다. CTU는 입력 <b>상승 에지</b>마다 1 증가합니다.',
    reqs: ['SENSOR(P00006) 펄스 5개 → L_FULL(P00040)·BZ(P00044) ON', 'PB_RESET(P00002) → 카운터 리셋, 램프 소등'],
    require: ['CTU'],
    hints: ['LOAD P00006 → CTU C0000 5', 'LOAD C0000 → OUT P00040, OUT P00044', 'LOAD P00002 → RST C0000', '"부품 1개 투입" 버튼으로 시험해 보세요. 센서 채터링 고장을 주입하면?'],
    answer: `LOAD     P00006\nCTU      C0000  5\n\nLOAD     C0000\nOUT      P00040\nOUT      P00044\n\nLOAD     P00002\nRST      C0000\nEND`,
    tests: [
      { name: '5개 계수', pts: 50, steps: [0.5, 1.5, 2.5, 3.5].map(t => at(t, { act: 'part' })).concat([ex(4.2, OFF('P00040'), '4개 투입 시점에는 아직 OFF 여야 합니다'), at(4.5, { act: 'part' }), ex(5.2, ON('P00040'), '5개째에 L_FULL이 켜져야 합니다'), ex(5.2, ON('P00044'), '5개째에 부저 ON')]) },
      { name: '리셋 후 재계수', pts: 50, steps: [0.5, 1.5, 2.5, 3.5, 4.5].map(t => at(t, { act: 'part' })).concat([...press(6.0, 'pb2'), ex(6.6, OFF('P00040'), 'RESET 후 소등되어야 합니다'), ...[7, 8, 9, 10].map(t => at(t, { act: 'part' })), ex(10.6, OFF('P00040'), '리셋 후 4개째에는 OFF'), at(11, { act: 'part' }), ex(11.6, ON('P00040'), '리셋 후 다시 5개에서 ON')]) }
    ]
  },
  {
    id: 'L2-4', level: 2, plant: 'panel', title: '모터 3대 순차 기동',
    labels: { P00000: 'PB_START', P00001: 'PB_STOP', P00040: 'M1', P00041: 'M2', P00042: 'M3' },
    brief: '돌입 전류를 줄이기 위해 모터를 <b>순차 기동</b>합니다. 기동 지연 타이머를 직렬로 연결해 2초 간격으로 M1 → M2 → M3 를 기동하세요.',
    reqs: ['START → M1 즉시, 2초 후 M2, 다시 2초 후 M3', 'STOP → 모두 즉시 정지'],
    require: ['TON'],
    hints: ['M00000 운전 래치 → OUT P00040 / TON T0002 20', 'T0002 → OUT P00041 / TON T0003 20 → T0003 → OUT P00042'],
    answer: `LOAD     P00000\nOR       M00000\nAND NOT  P00001\nOUT      M00000\n\nLOAD     M00000\nOUT      P00040\nTON      T0002  20\n\nLOAD     T0002\nOUT      P00041\nTON      T0003  20\n\nLOAD     T0003\nOUT      P00042\nEND`,
    tests: [
      { name: '순차 기동', pts: 70, steps: [...press(0.2, 'pb0'), ex(0.5, s => s.b('P00040') && !s.b('P00041'), 'START 직후 M1만 ON'), ex(2.0, OFF('P00041'), 'M2가 너무 빨리 기동했습니다'), ex(2.6, ON('P00041'), '2초 후 M2 기동'), ex(4.0, OFF('P00042'), 'M3가 너무 빨리 기동했습니다'), ex(4.6, ON('P00042'), '4초 후 M3 기동')] },
      { name: '일괄 정지', pts: 30, steps: [...press(0.2, 'pb0'), ...press(5.0, 'pb1'), ex(5.2, s => !s.b('P00040') && !s.b('P00041') && !s.b('P00042'), 'STOP 시 모두 정지')] }
    ]
  },
  {
    id: 'L2-5', level: 2, plant: 'pump1', title: '탱크 급수펌프 수동/자동 운전',
    brief: '기획안 LEVEL 2 실습 과제입니다. 운전 선택 스위치로 <b>수동</b>(START/STOP)과 <b>자동</b>(레벨 스위치) 운전을 전환합니다. 넘침 방지를 위해 고수위(LSH)에서는 어떤 모드에서도 정지합니다.',
    reqs: ['수동(SEL_AUTO OFF): START 기동·자기유지, STOP 정지', '자동(SEL_AUTO ON): LSL(P00005) ON 시 기동, LSH(P00006) ON 시 정지', 'LSH ON 이면 수동 기동 불가', 'ESD_OK(P00002) OFF 시 정지'],
    hints: ['기동 조건 = (START · /SEL_AUTO) + (LSL · SEL_AUTO) 를 병렬로 만들고 자기유지를 병렬 추가', '정지 조건은 모두 b접점(ESD_OK는 a접점)으로 직렬 연결', '시험할 때 "탱크 수위" 슬라이더와 배출 밸브를 활용하세요.'],
    answer: `LOAD     P00000\nAND NOT  P00007\nLOAD     P00005\nAND      P00007\nORB\nOR       P00040\nAND NOT  P00001\nAND NOT  P00006\nAND      P00002\nOUT      P00040\nEND`,
    init: { state: { level: 50 } },
    tests: [
      { name: '수동 기동/정지', pts: 25, setup: { state: { level: 50 } }, steps: [...press(0.2, 'pb_start'), ex(1.5, ON('P00040'), '수동 START 후 펌프 운전 유지'), ...press(2.0, 'pb_stop'), ex(2.5, OFF('P00040'), 'STOP 시 정지')] },
      { name: '고수위 시 수동 기동 불가', pts: 15, setup: { state: { level: 86 } }, steps: [...press(0.2, 'pb_start'), ex(1.0, OFF('P00040'), 'LSH ON 상태에서는 기동되면 안 됩니다')] },
      { name: '자동: 저수위 기동', pts: 20, setup: { state: { level: 15 }, ctl: { sel_auto: 1 } }, steps: [ex(1.0, ON('P00040'), '자동 모드에서 LSL ON 시 기동해야 합니다')] },
      { name: '자동: 고수위 정지', pts: 25, setup: { state: { level: 15, outValve: 0 }, ctl: { sel_auto: 1 } }, steps: [ex(10, ON('P00040'), '자동 운전이 유지되어야 합니다 (LSL 해제 후에도)'), ex(26, OFF('P00040'), 'LSH 도달 시 정지해야 합니다'), ex(26, s => s.st.level < 86, '탱크 수위가 너무 높습니다')] },
      { name: '비상정지', pts: 15, setup: { state: { level: 50 } }, steps: [...press(0.2, 'pb_start'), at(1.0, { ctl: { esd: 1 } }), ex(1.1, OFF('P00040'), '비상정지 시 즉시 정지')] }
    ]
  },
  /* ============ LEVEL 3 ============ */
  {
    id: 'L3-1', level: 3, plant: 'analog', title: '4~20mA 아날로그 스케일링',
    brief: '아날로그 입력 모듈은 4~20mA를 디지털값 <b>0~16000</b>으로 변환합니다(U02.00). 이를 공학 단위 <b>0~1000 (0.0~100.0%)</b>으로 변환하고, HMI 수동 개도(0~1000)를 아날로그 출력 0~16000(U03.00)으로 변환하세요. 16000 ÷ 1000 = 16 입니다.',
    reqs: ['LT-101 레벨: U02.00 → D00100 (0~1000)', '밸브 개도 피드백: U02.01 → D00101 (0~1000)', 'HMI 수동 개도 D00110 (0~1000) → U03.00 (0~16000)'],
    require: ['DIV'],
    watch: ['U02.00', 'D00100', 'U02.01', 'D00101', 'D00110', 'U03.00'],
    hints: ['상시 ON(_ON) 접점으로 DIV U02.00 16 D00100', 'MUL 결과는 32비트로 D(하위)·D+1(상위)에 저장됩니다. MUL D00110 16 D00120 → MOV D00120 U03.00', 'HMI의 "수동 개도" 슬라이더가 D00110에 값을 씁니다.'],
    answer: `LOAD     _ON\nDIV      U02.00  16  D00100\nDIV      U02.01  16  D00101\nMUL      D00110  16  D00120\nMOV      D00120  U03.00\nEND`,
    init: { state: { level: 40, hv: 30 } },
    tests: [
      { name: '레벨 스케일링', pts: 35, setup: { state: { level: 37.5, hv: 0 } }, steps: [ex(0.5, near('D00100', 375, 2), 'D00100 이 375(37.5%) 근처여야 합니다'), at(1.0, { state: { level: 82.3 } }), ex(1.5, near('D00100', 823, 2), '수위 82.3% → D00100 ≈ 823')] },
      { name: '수동 개도 출력', pts: 35, setup: { state: { level: 30, hv: 50 } }, steps: [at(0.2, { write: { D00110: 600 } }), ex(0.6, near('U03.00', 9600, 16), 'D00110=600 → U03.00 ≈ 9600 이어야 합니다'), at(1.0, { write: { D00110: 250 } }), ex(1.4, near('U03.00', 4000, 16), 'D00110=250 → U03.00 ≈ 4000')] },
      { name: '밸브 개도 피드백', pts: 30, setup: { state: { level: 30, hv: 50 } }, steps: [at(0.2, { write: { D00110: 600 } }), ex(5.0, near('D00101', 600, 5), '밸브 개도 피드백 D00101 ≈ 600')] }
    ]
  },
  {
    id: 'L3-2', level: 3, plant: 'analog', title: '레벨 경보와 계기 이상 감시',
    brief: '스케일링한 레벨로 비교 명령(LOAD&gt;= 등)을 이용해 고/저 경보를 만들고, <b>단선·범위 초과</b> 시에는 측정값을 신뢰할 수 없으므로 경보를 억제하고 계기 이상 경보를 냅니다. (단선 시 디지털값이 -192가 되어 저레벨로 오판할 수 있습니다!)',
    reqs: ['레벨 ≥ 80.0% → LAH(P00040)', '레벨 ≤ 20.0% → LAL(P00041)', 'U02.08.0(단선) 또는 U02.09.0(범위 초과) → ALARM(P00042), 이때 LAH·LAL 억제'],
    require: ['DIV'],
    watch: ['U02.00', 'D00100', 'U02.08', 'U02.09'],
    hints: ['비교 접점 툴바 [≥] 버튼: ">= D00100 800"', '계기 이상을 M00100 으로 먼저 만들고 경보 회로에 b접점으로 넣으세요.', '고장 주입: "LT-101 신호선 단선"으로 시험'],
    answer: `LOAD     _ON\nDIV      U02.00  16  D00100\n\nLOAD     U02.08.0\nOR       U02.09.0\nOUT      M00100\n\nLOAD>=   D00100  800\nAND NOT  M00100\nOUT      P00040\n\nLOAD<=   D00100  200\nAND NOT  M00100\nOUT      P00041\n\nLOAD     M00100\nOUT      P00042\nEND`,
    init: { state: { level: 50, hv: 30 } },
    tests: [
      { name: '고레벨 경보', pts: 20, setup: { state: { level: 85, hv: 0 } }, steps: [ex(0.5, s => s.b('P00040') && !s.b('P00041') && !s.b('P00042'), '85% → LAH만 ON')] },
      { name: '저레벨 경보', pts: 20, setup: { state: { level: 15, hv: 0 } }, steps: [ex(0.5, s => !s.b('P00040') && s.b('P00041') && !s.b('P00042'), '15% → LAL만 ON')] },
      { name: '정상 범위', pts: 15, setup: { state: { level: 50, hv: 0 } }, steps: [ex(0.5, s => !s.b('P00040') && !s.b('P00041') && !s.b('P00042'), '50% → 경보 없음')] },
      { name: '단선 시 계기 이상', pts: 25, setup: { state: { level: 50, hv: 0 }, fault: { lt_open: true } }, steps: [ex(0.5, ON('P00042'), '단선 시 ALARM(P00042) ON'), ex(0.5, OFF('P00041'), '단선 시 LAL을 억제해야 합니다 (값 신뢰 불가)')] },
      { name: '범위 초과 시 계기 이상', pts: 20, setup: { state: { level: 50, hv: 0 }, fault: { lt_over: true } }, steps: [ex(0.5, ON('P00042'), '범위 초과 시 ALARM ON'), ex(0.5, OFF('P00040'), '범위 초과 시 LAH 억제')] }
    ]
  },
  {
    id: 'L3-3', level: 3, plant: 'analog', title: 'PID 레벨 자동 제어',
    brief: '레벨 PV를 설정값 SV(HMI → D00200)에 맞추도록 제어밸브 개도를 <b>PID</b>로 조절합니다. 첫 스캔(_1ON)에 파라미터를 초기화하고, 자동/수동을 전환합니다.<br><small>PID 명령(교육용 간소화): <code>PID SV PV MV 파라미터</code> — D+0 Kp(×0.01), D+1 Ti(0.1s), D+2 Td(0.1s), D+3 방향(0=역동작), D+4 PV 스팬</small>',
    reqs: ['_1ON 으로 D00300~D00304 초기화 (권장: Kp 200, Ti 300, Td 0, 방향 0, 스팬 1000)', 'D00100 = 레벨 0~1000 (스케일링)', '자동(SS_AUTO ON): PID D00200 D00100 U03.00 D00300', '수동(SS_AUTO OFF): D00110(0~1000) × 16 → U03.00', 'SV 변경·외란에도 ±4% 이내 유지'],
    require: ['PID'],
    watch: ['D00100', 'D00200', 'U03.00', 'D00300', 'D00301'],
    hints: ['LOAD _1ON → MOV 200 D00300 / MOV 300 D00301 / MOV 0 D00302 / MOV 0 D00303 / MOV 1000 D00304', '트렌드 탭에서 PV·SV·MV 응답을 확인하세요. Kp를 크게 하면 빨라지지만 진동합니다.', 'Ti가 0 이면 적분이 없어 정상 편차(오프셋)가 남습니다.'],
    answer: ANS.pid,
    init: { state: { level: 20, hv: 40 }, write: { D00200: 500, D00110: 300 } },
    tests: [
      { name: '자동 제어 SV 50%', pts: 30, setup: { state: { level: 20, hv: 40 }, ctl: { ss_auto: 1 }, write: { D00200: 500 } }, steps: [ex(90, s => Math.abs(s.st.level - 50) <= 4, '90초 후 레벨이 50±4% 이내여야 합니다'), ex(120, s => Math.abs(s.st.level - 50) <= 4, '120초 후에도 50±4% 유지')] },
      { name: 'SV 변경 70%', pts: 25, setup: { state: { level: 50, hv: 40 }, ctl: { ss_auto: 1 }, write: { D00200: 700 } }, steps: [ex(90, s => Math.abs(s.st.level - 70) <= 4, 'SV 70% 변경 후 90초 내 70±4% 도달')] },
      { name: '외란 (배출 밸브 40→70%)', pts: 25, setup: { state: { level: 50, hv: 40 }, ctl: { ss_auto: 1 }, write: { D00200: 500 } }, steps: [at(40, { state: { hv: 70 } }), ex(130, s => Math.abs(s.st.level - 50) <= 4, '외란 후 다시 50±4% 로 회복해야 합니다')] },
      { name: '수동 모드', pts: 20, setup: { state: { level: 50, hv: 40 }, ctl: { ss_auto: 0 }, write: { D00110: 300 } }, steps: [ex(1.0, near('U03.00', 4800, 20), '수동 모드: D00110=300 → U03.00 ≈ 4800')] }
    ]
  },
  /* ============ LEVEL 4 ============ */
  {
    id: 'L4-1', level: 4, plant: 'pump1', title: 'MVP · 펌프 P-101 기동 감시와 트립',
    brief: '기획안의 <b>첫 번째 MVP</b> 과제이자 7장 미션입니다. 수동/자동 운전에 <b>기동 실패 감시</b>(START 후 5초 이내 RUN FB 미수신 시 Trip), 과부하 트립, 비상정지 우선, 경보 리셋을 모두 구현합니다.',
    reqs: ['수동 START 기동·자기유지 / STOP 정지', '자동: LSL 기동, LSH 정지 (LSH는 수동에서도 정지)', 'ESD_OK OFF → 즉시 정지, 해제 후 수동 자동재기동 금지', 'OL_OK OFF → 정지 + ALARM(P00041)', '기동 출력 후 5초 내 RUN FB(P00004) 미수신 → Trip + ALARM', '트립 중 재기동 불가, PB_RESET(P00008)로 해제 (원인 해소 후)'],
    require: ['TON'],
    watch: ['M00000', 'M00001', 'T0000'],
    hints: ['기동 감시: LOAD P00040 · AND NOT P00004 → TON T0000 50', '트립 래치 M00001 = (T0000 + /OL_OK + M00001) · /PB_RESET', '운전 래치에 트립(M00001) b접점을 직렬로 넣어 재기동을 막으세요.', '피드백 지연(3초) 고장에서는 트립이 나면 안 됩니다!'],
    answer: ANS.mvp,
    watchDefault: true,
    init: { state: { level: 50 } },
    tests: [
      { name: '정상 기동', pts: 12, setup: { state: { level: 50 } }, steps: [...press(0.2, 'pb_start'), ex(2.0, s => s.b('P00040') && s.b('P00004') && !s.b('P00041'), '정상 기동: 출력 ON, FB ON, 경보 없음')] },
      { name: '정상 정지', pts: 8, setup: { state: { level: 50 } }, steps: [...press(0.2, 'pb_start'), ...press(2.0, 'pb_stop'), ex(2.4, OFF('P00040'), 'STOP 시 정지'), ex(2.4, OFF('P00041'), '정상 정지 시 경보 없음')] },
      { name: '비상정지 우선', pts: 14, setup: { state: { level: 50 } }, steps: [...press(0.2, 'pb_start'), at(2.0, { ctl: { esd: 1 } }), ex(2.05, OFF('P00040'), '비상정지 시 즉시 정지'), at(2.2, { ctl: { pb_start: 1 } }), ex(2.4, OFF('P00040'), '비상정지 중에는 START가 무시되어야 합니다'), at(2.5, { ctl: { pb_start: 0, esd: 0 } }), ex(3.5, OFF('P00040'), '비상정지 해제 후 자동 재기동 금지')] },
      { name: '과부하 트립', pts: 14, setup: { state: { level: 50 } }, steps: [...press(0.2, 'pb_start'), at(2.0, { fault: { ol_trip: true } }), ex(2.2, OFF('P00040'), '과부하 시 정지'), ex(2.2, ON('P00041'), '과부하 시 ALARM'), at(3.0, { fault: { ol_trip: false } }), ...press(3.0, 'ol_reset'), ...press(3.5, 'pb_start'), ex(4.0, OFF('P00040'), '리셋 전에는 재기동 불가'), ...press(4.5, 'pb_reset'), ex(5.0, OFF('P00041'), 'RESET 후 경보 해제'), ...press(5.5, 'pb_start'), ex(6.5, ON('P00040'), '리셋 후 재기동 가능')] },
      { name: '피드백 미수신 트립', pts: 18, setup: { state: { level: 50 }, fault: { fb_fail: true } }, steps: [...press(0.2, 'pb_start'), ex(4.5, ON('P00040'), '5초가 지나기 전에는 운전 유지'), ex(5.8, OFF('P00040'), '5초 내 FB 미수신 → 출력 차단'), ex(5.8, ON('P00041'), 'FB 미수신 → ALARM'), ...press(6.5, 'pb_start'), ex(7.0, OFF('P00040'), '트립 중 재기동 불가')] },
      { name: '피드백 지연 (3초, 정상 범위)', pts: 10, setup: { state: { level: 50 }, fault: { fb_slow: true } }, steps: [...press(0.2, 'pb_start'), ex(8.0, s => s.b('P00040') && !s.b('P00041'), 'FB가 3초 후 들어오면 트립하면 안 됩니다')] },
      { name: '자동 운전 (LSL 기동 / LSH 정지)', pts: 14, setup: { state: { level: 15, outValve: 0 }, ctl: { sel_auto: 1 } }, steps: [ex(1.0, ON('P00040'), '자동: 저수위 기동'), ex(12, ON('P00040'), '자동 운전 유지'), ex(26, OFF('P00040'), '자동: 고수위 정지')] },
      { name: '트립 해제 후 정상 운전', pts: 10, setup: { state: { level: 50 }, fault: { fb_fail: true } }, steps: [...press(0.2, 'pb_start'), at(6.0, { fault: { fb_fail: false } }), ...press(6.5, 'pb_reset'), ...press(7.0, 'pb_start'), ex(14, s => s.b('P00040') && !s.b('P00041'), '원인 해소·리셋 후 정상 운전')] }
    ]
  },
  {
    id: 'L4-2', level: 4, plant: 'pump1', title: '고장 진단 훈련 · 펌프 P-101',
    brief: 'MVP 모범 프로그램이 적재된 설비에 <b>숨겨진 고장</b>이 1건 주입됩니다. 설비를 운전하면서 I/O 테이블, 래더 모니터, 트렌드, 알람을 추적해 원인을 찾아 선택하세요. (기획안 LEVEL 4: "펌프 기동 명령 후 RUN Feedback 미수신 원인 찾기")',
    reqs: ['운전 → 증상 관찰 → I/O 확인 → 원인 판단', '5라운드, 정답 1개당 20점', '고장 주입 패널은 진단 중 비활성화됩니다'],
    hints: ['출력 LED는 ON인데 입력 피드백이 OFF라면? 현장 기기 vs 배선 vs 접점', '모터 전류와 수위 변화는 실제로 펌프가 일을 하는지 알려 줍니다.', 'HMI 하트비트가 멈췄는지 확인하세요.'],
    preload: ANS.mvp,
    diag: { faults: ['fb_fail', 'ol_trip', 'impeller', 'lsl_stuck_off', 'lsh_stuck_off', 'esd_open', 'hmi_comm'], rounds: 5 },
    init: { state: { level: 50 } }
  },
  {
    id: 'L4-3', level: 4, plant: 'analog', title: '고장 진단 훈련 · 레벨 제어 루프',
    brief: 'PID 모범 프로그램이 적재된 레벨 제어 루프에 <b>숨겨진 계기 고장</b>이 주입됩니다. mA 값, U02.08/U02.09 플래그, 지령 대비 개도, 트렌드를 분석하세요.',
    reqs: ['자동 모드로 SV를 바꾸어 응답을 관찰', '5라운드, 정답 1개당 20점'],
    hints: ['지령(MV)과 개도(ZT) 피드백을 비교하세요.', 'PV가 전혀 움직이지 않는다면? mA 값도 확인', '단선과 범위 초과는 플래그 워드로 구분됩니다.'],
    preload: ANS.pid,
    diag: { faults: ['lt_open', 'lt_over', 'lt_stuck', 'valve_stuck', 'valve_mismatch', 'hmi_comm'], rounds: 5 },
    init: { state: { level: 40, hv: 40 }, ctl: { ss_auto: 1 }, write: { D00200: 500, D00110: 300 } }
  },
  /* ============ LEVEL 5 ============ */
  {
    id: 'L5-1', level: 5, plant: 'duty', title: '펌프 2대 Duty/Standby 자동 교번',
    brief: '석유화학 현장의 기본 패턴인 <b>Duty/Standby</b> 운전입니다. 매 운전 사이클마다 Duty 펌프를 교번하고, Duty 펌프 고장(과부하 또는 5초 내 FB 미수신) 시 Standby 펌프가 자동 기동합니다.',
    reqs: ['운전 요구: 자동(SS_AUTO)·ESD 정상에서 LSL 기동, LSH 정지', '첫 사이클 Duty=A, 운전 요구 종료 시마다 교번', 'Duty 고장 → Standby 기동 + ALARM(P00042)', '두 펌프 동시 운전 금지', 'PB_RESET으로 고장 래치 해제'],
    require: ['TON'],
    watch: ['M00000', 'M00010', 'M00020', 'M00021', 'T0010', 'T0011'],
    hints: ['운전 요구 M00000 은 MVP와 같은 자기유지 구조', '교번: 하강 에지 접점(LOADN M00000)으로 M00010 을 토글 (SET/RST)', 'A 운전 = 요구 · /A고장 · (/Duty_B + B고장)', 'B 운전 = 요구 · /B고장 · (Duty_B + A고장)'],
    answer: ANS.duty.replace('AND NOT  M00030\n', ''),
    init: { state: { level: 50 }, ctl: { ss_auto: 1 } },
    tests: (() => {
      const never = [{ fn: s => !(s.b('P00040') && s.b('P00041')), msg: 'A/B 펌프가 동시에 운전되었습니다' }];
      const base = { state: { level: 50, dValve: 80, demand: 50 }, ctl: { ss_auto: 1 } };
      const S = (o) => ({ state: Object.assign({}, base.state, o.state || {}), ctl: Object.assign({}, base.ctl, o.ctl || {}), fault: o.fault });
      return [
        { name: '저수위 시 Duty A 기동', pts: 15, always: never, setup: S({ state: { level: 15 } }), steps: [ex(1.0, s => s.b('P00040') && !s.b('P00041'), '첫 사이클은 A 펌프가 기동해야 합니다')] },
        { name: '고수위 정지 후 교번 (B 기동)', pts: 25, always: never, setup: S({ state: { level: 15, demand: 0 } }), steps: [ex(30, ON('P00040'), 'A 운전 유지'), ex(42, s => !s.b('P00040') && !s.b('P00041'), '고수위에서 정지'), at(44, { state: { level: 15 } }), ex(45, s => s.b('P00041') && !s.b('P00040'), '다음 사이클은 B 펌프가 기동해야 합니다 (교번)')] },
        { name: 'A 과부하 → B 자동 기동', pts: 20, always: never, setup: S({ state: { level: 15 } }), steps: [at(3.0, { fault: { pa_ol: true } }), ex(4.0, s => s.b('P00041') && !s.b('P00040'), 'A 과부하 시 B가 기동해야 합니다'), ex(4.0, ON('P00042'), '고장 경보 ALARM ON')] },
        { name: 'A 피드백 불량 → 5초 후 B', pts: 20, always: never, setup: S({ state: { level: 15 }, fault: { pa_fb: true } }), steps: [ex(3.0, ON('P00040'), '5초 전에는 A 운전 유지'), ex(6.5, s => s.b('P00041') && !s.b('P00040'), 'A FB 미수신 5초 → B 기동'), ex(6.5, ON('P00042'), '고장 경보 ON')] },
        { name: '고장 리셋', pts: 10, always: never, setup: S({ state: { level: 15 } }), steps: [at(3.0, { fault: { pa_ol: true } }), at(5.0, { fault: { pa_ol: false } }), ...press(5.2, 'ol_reset'), ...press(6.0, 'pb_reset'), ex(6.5, OFF('P00042'), 'RESET 후 경보 해제')] },
        { name: '비상정지 / 자동 해제', pts: 10, always: never, setup: S({ state: { level: 15 } }), steps: [ex(1.0, ON('P00040'), '기동'), at(2.0, { ctl: { esd: 1 } }), ex(2.1, s => !s.b('P00040') && !s.b('P00041'), '비상정지 시 모두 정지'), at(3.0, { ctl: { esd: 0, ss_auto: 0 } }), ex(4.0, s => !s.b('P00040') && !s.b('P00041'), '자동 해제 시 정지 유지')] }
      ];
    })()
  },
  {
    id: 'L5-2', level: 5, plant: 'duty', title: '2oo3 Voting 고압 트립',
    brief: '압력 스위치 3개 중 <b>2개 이상</b>이 동작하면 트립하는 2oo3(Two-out-of-Three) 보팅 로직입니다. 1개 고장으로 인한 오트립(spurious trip)을 막으면서 안전성을 확보합니다. 스위치 간 불일치는 별도 경보로 알립니다.',
    reqs: ['PSH1~3(P00009~P0000B) 중 2개 이상 ON → TRIP(P00043) 래치', '트립은 조건 해소 후 PB_RESET(P00001)으로만 해제', '3개 스위치 상태가 불일치(일부만 ON)한 채 3초 → DISC_ALM(P00044)'],
    require: ['TON'],
    watch: ['M00030', 'T0020'],
    hints: ['2oo3 = A·B + A·C + B·C', '래치: (보팅) + (M00030 · /RESET) — 보팅 조건이 리셋보다 우선', '불일치 = (A+B+C) · (/A+/B+/C)'],
    answer: ANS.vote,
    tests: [
      { name: '정상: 트립 없음', pts: 10, steps: [ex(2.0, s => !s.b('P00043') && !s.b('P00044'), '정상 상태에서 TRIP/DISC 없음')] },
      { name: '1개 ON: 트립 없음 + 불일치 경보', pts: 25, setup: { fault: { psh1_on: true } }, steps: [ex(1.0, OFF('P00043'), '스위치 1개만으로 트립하면 안 됩니다 (오트립)'), ex(2.5, OFF('P00044'), '불일치 경보는 3초 후'), ex(3.6, ON('P00044'), '불일치 3초 → DISC_ALM')] },
      { name: '2개 ON: 트립', pts: 25, setup: { fault: { psh1_on: true, psh2_on: true } }, steps: [ex(0.3, ON('P00043'), '2개 ON → 트립')] },
      { name: '트립 래치 & 리셋', pts: 25, setup: { fault: { psh1_on: true, psh3_on: true } }, steps: [at(1.0, { fault: { psh1_on: false, psh3_on: false } }), ex(2.0, ON('P00043'), '조건 해소 후에도 트립 유지 (래치)'), ...press(2.5, 'pb_reset'), ex(3.0, OFF('P00043'), 'RESET 시 해제')] },
      { name: '조건 지속 중 리셋 불가', pts: 15, setup: { fault: { psh2_on: true, psh3_on: true } }, steps: [at(1.0, { ctl: { pb_reset: 1 } }), ex(1.2, ON('P00043'), '보팅 조건이 남아 있으면 리셋되면 안 됩니다'), at(1.4, { ctl: { pb_reset: 0 } })] }
    ]
  },
  {
    id: 'L5-3', level: 5, plant: 'duty', title: '펌프 패키지 종합 (Duty/Standby + 2oo3 Trip)',
    brief: '기획안 LEVEL 5 실습 과제 "펌프 패키지 제어 프로그램 완성"입니다. L5-1의 Duty/Standby 와 L5-2의 2oo3 트립을 통합하고, <b>트립 시 모든 펌프를 정지</b>시키며 리셋 전까지 재기동을 막습니다.',
    reqs: ['L5-1 의 모든 요구사항', 'L5-2 의 모든 요구사항', 'TRIP 래치(M00030) 중 운전 요구 차단 → 두 펌프 정지', '트립 리셋 후 정상 자동 운전 복귀'],
    require: ['TON'],
    watch: ['M00000', 'M00010', 'M00020', 'M00021', 'M00030'],
    hints: ['운전 요구 렁에 AND NOT M00030 추가', '보팅 렁을 운전 요구 렁보다 위에 두면 같은 스캔에서 정지합니다.'],
    answer: ANS.pkg,
    init: { state: { level: 50 }, ctl: { ss_auto: 1 } },
    tests: (() => {
      const never = [{ fn: s => !(s.b('P00040') && s.b('P00041')), msg: 'A/B 펌프 동시 운전' }];
      const S = (o) => ({ state: Object.assign({ level: 15, dValve: 80, demand: 50 }, o.state || {}), ctl: Object.assign({ ss_auto: 1 }, o.ctl || {}), fault: o.fault });
      return [
        { name: 'Duty A 기동', pts: 10, always: never, setup: S({}), steps: [ex(1.0, s => s.b('P00040') && !s.b('P00041'), 'A 기동')] },
        { name: '교번', pts: 15, always: never, setup: S({ state: { demand: 0 } }), steps: [ex(42, OFF('P00040'), '고수위 정지'), at(44, { state: { level: 15 } }), ex(45, ON('P00041'), '교번 후 B 기동')] },
        { name: 'A 고장 → B', pts: 15, always: never, setup: S({}), steps: [at(3, { fault: { pa_ol: true } }), ex(4, s => s.b('P00041') && s.b('P00042'), 'B 기동 + 경보')] },
        { name: '2oo3 트립 → 전 펌프 정지', pts: 25, always: never, setup: S({}), steps: [ex(1.0, ON('P00040'), '기동'), at(2.0, { fault: { psh1_on: true, psh2_on: true } }), ex(2.2, s => s.b('P00043') && !s.b('P00040') && !s.b('P00041'), '트립 시 모든 펌프 정지')] },
        { name: '1개 스위치 고장: 운전 지속', pts: 15, always: never, setup: S({ fault: { psh3_on: true } }), steps: [ex(5.0, s => s.b('P00040') && !s.b('P00043'), '스위치 1개 고장으로 트립하면 안 됩니다'), ex(5.0, ON('P00044'), '불일치 경보')] },
        { name: '트립 리셋 후 복귀', pts: 20, always: never, setup: S({}), steps: [at(1.0, { fault: { psh1_on: true, psh2_on: true } }), at(2.0, { fault: { psh1_on: false, psh2_on: false } }), ex(3.0, s => s.b('P00043') && !s.b('P00040'), '조건 해소 후에도 트립 유지'), ...press(3.5, 'pb_reset'), ex(4.5, s => !s.b('P00043') && (s.b('P00040') || s.b('P00041')), '리셋 후 자동 운전 복귀')] }
      ];
    })()
  },
  /* ============ 자유 실습 ============ */
  { id: 'F-panel', level: 0, plant: 'panel', title: '자유 실습 · 기초 조작반', brief: '푸시버튼·램프·센서로 자유롭게 회로를 작성해 보세요.', reqs: [], hints: [] },
  { id: 'F-pump1', level: 0, plant: 'pump1', title: '자유 실습 · 펌프 P-101', brief: '펌프·탱크 공정으로 자유롭게 실습합니다. 고장 주입도 자유롭게 사용할 수 있습니다.', reqs: [], hints: [] },
  { id: 'F-analog', level: 0, plant: 'analog', title: '자유 실습 · 레벨 제어 루프', brief: '아날로그 입출력과 PID를 자유롭게 실습합니다.', reqs: [], hints: [], init: { write: { D00200: 500 } } },
  { id: 'F-duty', level: 0, plant: 'duty', title: '자유 실습 · 펌프 패키지', brief: 'Duty/Standby, 2oo3 등 현장 응용 로직을 자유롭게 실습합니다.', reqs: [], hints: [] }
];

/* 렁 설명이 없는 모범 답안에 설명 추가 */
MISSIONS.forEach(m => { if (m.answer && m.answer.indexOf(';') < 0) m.answer = '; ' + m.title + ' — 모범 답안\n' + m.answer; });

/* =====================================================================
 * 자동 평가 엔진
 * ===================================================================== */
function makeApi(sim) {
  const cache = new Map();
  const op = a => { let o = cache.get(a); if (!o) { o = parseOperand(a, sim.plc.vars); cache.set(a, o); } return o; };
  return {
    b: a => sim.plc.mem.getBit(op(a)), w: a => sim.plc.mem.getWord(op(a)),
    get st() { return sim.st; }, get t() { return sim.t; }
  };
}
function applyAct(sim, a) {
  if (!a) return;
  if (a.state) Object.assign(sim.st, a.state);
  if (a.ctl) Object.assign(sim.st.ctl, a.ctl);
  if (a.fault) for (const k in a.fault) sim.setFault(k, a.fault[k]);
  if (a.write) for (const k in a.write) sim.hmiWrite(k, a.write[k]);
  if (a.act && sim.plant.action) sim.plant.action(sim.st, a.act, sim);
}
function runScenario(mission, prog, vars, sc) {
  const sim = new Sim(mission.plant, cloneProgram(prog), vars);
  sim.headless = true; sim.plc.mode = 'RUN';
  applyAct(sim, mission.init && { write: mission.init.write });
  applyAct(sim, sc.setup);
  const api = makeApi(sim);
  const steps = sc.steps.slice().sort((a, b) => a.t - b.t);
  const dt = 0.01; let i = 0;
  while (true) {
    while (i < steps.length && steps[i].t <= sim.t + 1e-6) {
      const s = steps[i];
      if (s.expect) for (const [fn, msg] of s.expect) if (!fn(api)) return { pass: false, msg, t: s.t };
      applyAct(sim, s);
      i++;
    }
    if (i >= steps.length) break;
    sim.scan(dt);
    if (sc.always) for (const a of sc.always) {
      if (sim.t >= (a.from || 0) && sim.t <= (a.to == null ? 1e9 : a.to) && !a.fn(api)) return { pass: false, msg: a.msg, t: +sim.t.toFixed(2) };
    }
  }
  return { pass: true };
}
function usedInstructions(prog) {
  const s = new Set();
  for (const r of prog.rungs) for (const row of r.cells) for (const c of row) if (c) {
    if (c.type === 'fn') { s.add(c.op); s.add(c.op.replace(/P$/, '')); }
    else if (c.type === 'coil') s.add(c.op);
    else if (c.type === 'cmp') s.add('CMP');
  }
  return s;
}
function gradeMission(mission, prog, vars) {
  const plc = new PLC(); plc.load(cloneProgram(prog), vars);
  const errs = plc.errors.filter(e => e.level === 'error');
  const warns = plc.errors.filter(e => e.level === 'warn');
  const res = { scenarios: [], quality: [], score: 0, max: 100, compileErrors: errs, warnings: warns };
  if (errs.length) {
    res.quality.push({ name: '컴파일 오류 없음', pass: false, pts: 0, max: 0, msg: `오류 ${errs.length}건 — 먼저 프로그램 오류를 수정하세요` });
    return res;
  }
  let scen = 0, scenMax = 0;
  for (const sc of mission.tests) {
    let r;
    try { r = runScenario(mission, prog, vars, sc); } catch (e) { r = { pass: false, msg: '실행 오류: ' + e.message }; }
    scenMax += sc.pts;
    if (r.pass) scen += sc.pts;
    res.scenarios.push(Object.assign({ name: sc.name, pts: sc.pts }, r));
  }
  const scenScore = Math.round(scen / scenMax * 85);
  const used = usedInstructions(prog);
  const q = [];
  const dbl = warns.filter(w => w.msg.startsWith('이중 코일'));
  q.push({ name: '이중 코일 없음', pass: dbl.length === 0, max: 5, msg: dbl.length ? dbl[0].msg : '' });
  if (mission.require && mission.require.length) {
    const miss = mission.require.filter(x => !used.has(x));
    q.push({ name: `권장 명령 사용 (${mission.require.join(', ')})`, pass: miss.length === 0, max: 5, msg: miss.length ? '미사용: ' + miss.join(', ') : '' });
  } else q.push({ name: '경고 없는 프로그램', pass: warns.length === 0, max: 5, msg: warns.length ? warns[0].msg : '' });
  const commented = prog.rungs.filter(r => r.comment && r.comment.trim()).length;
  q.push({ name: '렁 설명(주석) 작성', pass: commented > 0, max: 5, msg: commented ? '' : '렁 설명을 1개 이상 작성하면 유지보수가 쉬워집니다' });
  q.forEach(x => { x.pts = x.pass ? x.max : 0; });
  res.quality = q;
  res.score = scenScore + q.reduce((s, x) => s + x.pts, 0);
  return res;
}

if (typeof module !== 'undefined') module.exports = { MISSIONS, LEVEL_INFO, gradeMission, runScenario };
