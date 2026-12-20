# PLC 가상 실습 시뮬레이터 (XGK 스타일 · 교육용)

LS ELECTRIC PLC 가상 실습 시뮬레이터 기획안을 바탕으로 만든 **PC 웹 기반 MVP**입니다.
설치 없이 `index.html`을 브라우저(Chrome/Edge 권장)에서 열면 바로 실행됩니다.

> 이 프로그램은 XGK 계열 PLC 학습을 돕는 **비공식 교육용 독립 구현**입니다. XG5000 프로젝트와 호환되지 않으며,
> 실제 설비의 비상정지·SIS/ESD·안전 인터록을 대체하지 않습니다. 가상 출력만 사용합니다.

## 화면 구성 (기획안 3장 · 4분할)
| 영역 | 내용 |
|---|---|
| ① PLC 하드웨어 | 전원·CPU(RUN/STOP 키)·DI32·DO32·AI4·AO4 랙, LED 클릭으로 강제 입출력, CPU 상태, I/O 목록 |
| ② Ladder 편집기 | 마우스·단축키 격자 편집(접점/코일/세로선/비교/응용명령), 실시간 전원 흐름 모니터, 오류·이중 코일 검사, 실행 취소 |
| ③ 공정 시뮬레이터 | 조작반 / 펌프 P-101+탱크 / 레벨 제어 루프(4~20mA·PID) / 펌프 패키지(Duty·Standby·2oo3), HMI, 고장 주입 |
| ④ 모니터링·진단 | 미션, I/O 테이블(강제), 디바이스 모니터(쓰기), 변수/설명, 알람 이력, 트렌드, Scan Cycle, IL 편집, 평가 결과 |

## 커리큘럼 (기획안 4장)
- **LEVEL 1**: a/b 접점, AND·OR·XOR, 자기유지, 인터록, 비상정지(Fail-safe)
- **LEVEL 2**: TON, TOFF, CTU, 순차 기동, 탱크 급수펌프 수동/자동
- **LEVEL 3**: 4~20mA 스케일링, 레벨 경보·단선 감시, PID 레벨 제어
- **LEVEL 4**: MVP(기동 감시·트립·리셋), 고장 진단 퀴즈 2종(숨겨진 고장)
- **LEVEL 5**: Duty/Standby 교번, 2oo3 Voting, 펌프 패키지 종합
- **자유 실습**: 설비 4종 샌드박스

각 미션은 독립 시나리오로 자동 채점(시나리오 85점 + 로직 완성도 15점)하고, 단계별 힌트·모범 답안(IL)·개선점을 제공합니다.

## 기획안 대비 보완·개선한 점
- 부록 I/O 예시(X/Y)를 **XGK 주소 체계**(P/M/K/L/F/T/C/D/U)로 바꾸고, 자동 운전 선택(SEL_AUTO)·리셋(PB_RESET) 입력을 추가
- 래더 ↔ **IL(니모닉) 양방향 변환** (LOAD/AND/OR, ANDB/ORB, MPUSH/MLOAD/MPOP 지원)
- **Step Scan**: Input Scan → 렁별 실행 → Output Update 단계를 하이라이트하고, 현장 값과 PLC 이미지의 차이를 표시
- 아날로그 모듈 모델: 0~16000 디지털값, **단선(U02.08)·범위 초과(U02.09) 플래그**, 밸브 개도 피드백
- 고장 진단 단서: 모터 전류, HMI 하트비트, 지령 대비 개도 등 현장 판단 근거 제공
- 프로젝트 JSON / IL 파일 저장·불러오기, 미션별 브라우저 자동 저장

## 개발 구조 (기획안 8장)
`src/` 아래 엔진을 분리하고 `build.py`로 단일 HTML에 묶습니다.

| 파일 | 역할 |
|---|---|
| `src/engine.js` | I/O Engine(디바이스·메모리), Ladder Engine(스캔 실행), IL 변환, Sim(스캔 단계 제어) |
| `src/plants.js` | Process Engine — 설비 4종 물리 모델·SVG·고장·알람·트렌드 |
| `src/missions.js` | 미션, 자동 평가 시나리오, 모범 답안 |
| `src/ui.js` | 4분할 화면, 편집기, HMI/알람/트렌드 |
| `src/style.css`, `src/template.html` | 스타일, 기본 HTML 틀 |

```bash
python3 build.py   # src/ → index.html
```

## Windows 실행 파일

설치 없이 실행되는 Windows 버전은 [`../plc-desktop`](../plc-desktop/README.md)에서 빌드합니다 (`npm ci && npm run dist:win`).
