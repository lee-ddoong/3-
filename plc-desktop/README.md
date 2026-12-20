# PLC 가상 실습 시뮬레이터 — Windows 데스크톱판

`../plc-simulator/index.html`(웹 버전)을 Electron으로 감싸 **설치 없이 실행되는 Windows 실행 파일**로 만듭니다.
인터넷 연결 없이 동작하며, 작성한 프로그램(자동 저장)은 `%APPDATA%\PLC 가상 실습 시뮬레이터`에 보관됩니다.

## 결과물

| 파일 | 설명 |
|---|---|
| `dist/PLC-Simulator-1.0.0-portable.exe` | 단일 실행 파일(약 90MB). 더블클릭하면 바로 실행 |
| `dist/PLC-Simulator-1.0.0-win-x64.zip` | 압축 해제형. 압축을 풀고 `PLC-Simulator.exe` 실행 (시작이 더 빠름) |

- 대상: Windows 10/11 64비트
- 코드 서명이 없어 처음 실행할 때 SmartScreen 경고가 뜰 수 있습니다 → **추가 정보 → 실행**
- 앱 단축키: `F11` 전체 화면, `Ctrl +/-/0` 확대·축소 (래더 편집 단축키 F3~F10, Ctrl+Z/Y/S는 웹 버전과 동일)

## 빌드

```bash
cd plc-desktop
npm ci
npm run dist:win     # 웹 버전 재빌드 → dist/ 에 exe·zip 생성
npm start            # 개발용 실행
```

Linux/macOS에서도 크로스 빌드됩니다(wine 불필요). 아이콘·버전 정보는 `afterPack.js`가 순수 JS(resedit)로 exe에 넣습니다.
GitHub Actions의 **PLC 시뮬레이터 Windows 빌드** 워크플로를 실행하면 Windows 러너에서 빌드한 exe·zip을 아티팩트로 받을 수 있습니다.

## 구성

- `main.js` — 창 생성(메뉴 막대 없음, 단일 인스턴스, 외부 이동 차단, 샌드박스)
- `prepare.js` — `plc-simulator/build.py` 실행 후 `app/index.html`로 복사
- `afterPack.js` — exe 아이콘·버전 리소스 기록
- `build/icon.ico` — 앱 아이콘
