# 쇼츠 제작 소스

1. `node capture.js && node cap_dl.js` — 시뮬레이터 사용 장면을 2배 해상도로 녹화 (`cap/`)
2. `python3 tts.py ko-KR-SunHiNeural +10% "<문장>" vo/sN_raw.mp3 vo/sN.srt` — 구간별 나레이션 (edge-tts), 무음 제거 후 `vo/sN.wav`
3. `python3 render.py stills` — 구간별 정지 화면 검수 → `python3 render.py shorts.mp4` — 최종 렌더 (1080×1920 30fps)
4. `python3 cover.py` — 표지

필요: Playwright(Chromium), ffmpeg, Pillow, numpy, edge-tts, `npm i pretendard`(폰트)
