'use strict';
/* 그림 라이브러리: 배경, 트리, 꼭대기 장식, 조명, 아이템을 캔버스에 직접 그립니다.
   무대 크기는 720 x 1280 (세로 9:16) 입니다. */
const ART = (() => {
  const TAU = Math.PI * 2;
  const SW = 720, SH = 1280, CX = 360, FLOOR = 1000, TOP_Y = 262;

  /* ---------- 도우미 ---------- */
  function rrect(g, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    g.beginPath(); g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function circ(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); }
  function ell(g, x, y, rx, ry, rot = 0) { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, TAU); }
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16), t = amt < 0 ? 0 : 255, p = Math.abs(amt);
    const f = v => Math.round(v + (t - v) * p);
    return `rgb(${f(n >> 16)},${f(n >> 8 & 255)},${f(n & 255)})`;
  }
  function ball(g, x, y, r, c) {
    const gr = g.createRadialGradient(x - r * .35, y - r * .4, r * .08, x, y, r);
    gr.addColorStop(0, shade(c, .6)); gr.addColorStop(.45, c); gr.addColorStop(1, shade(c, -.38));
    return gr;
  }
  function rnd(i) { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function eyes(g, x, y, s = 1, gap = 11) {
    g.fillStyle = '#2b1d16';
    circ(g, x - gap * s, y, 3.8 * s); g.fill(); circ(g, x + gap * s, y, 3.8 * s); g.fill();
    g.fillStyle = '#fff';
    circ(g, x - gap * s - 1.2 * s, y - 1.4 * s, 1.3 * s); g.fill(); circ(g, x + gap * s - 1.2 * s, y - 1.4 * s, 1.3 * s); g.fill();
  }
  function blush(g, x, y, s = 1, gap = 19) {
    g.fillStyle = 'rgba(255,105,120,.42)';
    ell(g, x - gap * s, y, 5.5 * s, 3.4 * s); g.fill(); ell(g, x + gap * s, y, 5.5 * s, 3.4 * s); g.fill();
  }
  function smile(g, x, y, s = 1, col = '#2b1d16') {
    g.strokeStyle = col; g.lineWidth = 2.4 * s; g.lineCap = 'round';
    g.beginPath(); g.arc(x, y, 5 * s, .15 * Math.PI, .85 * Math.PI); g.stroke();
  }
  function face(g, x, y, s = 1) { eyes(g, x, y, s); blush(g, x, y + 8 * s, s); smile(g, x, y + 4 * s, s); }
  function bow(g, x, y, s, c) {
    const d = shade(c, -.3);
    g.fillStyle = d;
    for (const sg of [-1, 1]) {
      g.beginPath(); g.moveTo(x, y + 2 * s); g.lineTo(x + sg * 18 * s, y + 27 * s);
      g.lineTo(x + sg * 10 * s, y + 24 * s); g.lineTo(x + sg * 6 * s, y + 31 * s); g.closePath(); g.fill();
    }
    for (const sg of [-1, 1]) {
      g.fillStyle = c;
      g.beginPath(); g.moveTo(x, y);
      g.bezierCurveTo(x + sg * 8 * s, y - 24 * s, x + sg * 36 * s, y - 20 * s, x + sg * 31 * s, y - 2 * s);
      g.bezierCurveTo(x + sg * 28 * s, y + 13 * s, x + sg * 10 * s, y + 8 * s, x, y); g.fill();
      g.fillStyle = d; ell(g, x + sg * 13 * s, y - 5 * s, 6 * s, 3.2 * s, sg * -.45); g.fill();
      g.fillStyle = 'rgba(255,255,255,.35)'; ell(g, x + sg * 20 * s, y - 12 * s, 6 * s, 2.4 * s, sg * .35); g.fill();
    }
    g.fillStyle = shade(c, .12); rrect(g, x - 7 * s, y - 7 * s, 14 * s, 14 * s, 5 * s); g.fill();
  }
  function star(g, x, y, R, inner, rot = 0) {
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + rot + i * Math.PI / 5, r = i % 2 ? R * inner : R;
      i ? g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r) : g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    g.closePath();
  }
  function twinkle(g, x, y, s) {
    g.beginPath(); g.moveTo(x, y - s); g.quadraticCurveTo(x, y, x + s, y); g.quadraticCurveTo(x, y, x, y + s);
    g.quadraticCurveTo(x, y, x - s, y); g.quadraticCurveTo(x, y, x, y - s); g.fill();
  }
  function snow(g, t, x0, y0, w, h, n = 110) {
    g.fillStyle = '#fff';
    for (let i = 0; i < n; i++) {
      const a = rnd(i), b = rnd(i + 500), c = rnd(i + 900);
      const sz = 1.6 + c * 4.6, v = 28 + c * 62;
      const y = y0 + ((b * (h + 20) + t * v) % (h + 20)) - 10;
      const x = x0 + a * w + Math.sin(t * .9 + i) * 10;
      g.globalAlpha = .45 + c * .55; circ(g, x, y, sz); g.fill();
    }
    g.globalAlpha = 1;
  }
  function woodFloor(g) {
    const gr = g.createLinearGradient(0, FLOOR, 0, SH);
    gr.addColorStop(0, '#b97a4c'); gr.addColorStop(1, '#8b5431');
    g.fillStyle = gr; g.fillRect(0, FLOOR, SW, SH - FLOOR);
    g.strokeStyle = 'rgba(60,30,10,.18)'; g.lineWidth = 2;
    for (let y = FLOOR + 40, r = 0; y < SH; y += 48 + r * 6, r++) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(SW, y); g.stroke();
      for (let x = (r % 2) * 120 + 60; x < SW; x += 240) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 48 + r * 6); g.stroke(); }
    }
    g.fillStyle = '#6b3e22'; g.fillRect(0, FLOOR - 14, SW, 16);
  }
  function archPath(g, x, y, w, h) {
    g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w, y + h); g.closePath();
  }
  function nightSky(g, x, y, w, h, t, stars = 50) {
    const gr = g.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, '#0b1a45'); gr.addColorStop(.65, '#22407e'); gr.addColorStop(1, '#5574b3');
    g.fillStyle = gr; g.fillRect(x, y, w, h);
    g.fillStyle = '#fff';
    for (let i = 0; i < stars; i++) {
      const sx = x + rnd(i + 40) * w, sy = y + rnd(i + 80) * h * .62;
      g.globalAlpha = .35 + .65 * Math.abs(Math.sin(t * (.8 + rnd(i) * 2) + i));
      if (i % 7 === 0) twinkle(g, sx, sy, 6); else { circ(g, sx, sy, 1.6); g.fill(); }
    }
    g.globalAlpha = 1;
  }
  function moon(g, x, y, r) {
    const gr = g.createRadialGradient(x, y, r * .6, x, y, r * 3);
    gr.addColorStop(0, 'rgba(255,248,215,.35)'); gr.addColorStop(1, 'rgba(255,248,215,0)');
    g.fillStyle = gr; circ(g, x, y, r * 3); g.fill();
    g.fillStyle = '#fff4cf'; circ(g, x, y, r); g.fill();
    g.fillStyle = 'rgba(230,214,160,.6)'; circ(g, x - r * .3, y - r * .2, r * .18); g.fill(); circ(g, x + r * .25, y + r * .3, r * .12); g.fill();
  }

  /* ---------- 배경 ---------- */
  const BGS = {
    night: {
      label: '눈 내리는 밤',
      draw(g, t) {
        nightSky(g, 0, 0, SW, FLOOR, t, 70);
        moon(g, 600, 160, 48);
        g.fillStyle = '#b9cbea';
        g.beginPath(); g.moveTo(0, 880); g.quadraticCurveTo(180, 800, 380, 870); g.quadraticCurveTo(560, 930, SW, 840); g.lineTo(SW, SH); g.lineTo(0, SH); g.fill();
        // 언덕 위 작은 집
        for (const [hx, hy, c] of [[70, 838, '#c94a4a'], [612, 838, '#3b6db3'], [668, 832, '#3f8f5a']]) {
          g.fillStyle = '#f3e6d0'; g.fillRect(hx - 22, hy - 30, 44, 34);
          g.fillStyle = c; g.beginPath(); g.moveTo(hx - 30, hy - 28); g.lineTo(hx, hy - 54); g.lineTo(hx + 30, hy - 28); g.fill();
          g.fillStyle = '#fff'; g.beginPath(); g.moveTo(hx - 30, hy - 28); g.lineTo(hx, hy - 54); g.lineTo(hx + 30, hy - 28); g.lineTo(hx + 24, hy - 26); g.lineTo(hx, hy - 46); g.lineTo(hx - 24, hy - 26); g.fill();
          g.fillStyle = `rgba(255,210,100,${.75 + .25 * Math.sin(t * 2 + hx)})`; g.fillRect(hx - 8, hy - 20, 16, 14);
        }
        const gr = g.createLinearGradient(0, FLOOR - 60, 0, SH);
        gr.addColorStop(0, '#f6f9ff'); gr.addColorStop(1, '#d3e0f3');
        g.fillStyle = gr;
        g.beginPath(); g.moveTo(0, FLOOR - 30); g.quadraticCurveTo(200, FLOOR - 70, 400, FLOOR - 40); g.quadraticCurveTo(600, FLOOR - 15, SW, FLOOR - 50); g.lineTo(SW, SH); g.lineTo(0, SH); g.fill();
      },
      front(g, t) { snow(g, t, 0, 0, SW, SH, 120); }
    },
    room: {
      label: '벽난로 방',
      draw(g, t) {
        g.fillStyle = '#f7e4c8'; g.fillRect(0, 0, SW, FLOOR);
        g.fillStyle = '#f0d3ab'; for (let x = 0; x < SW; x += 64) g.fillRect(x, 0, 26, FLOOR);
        g.fillStyle = '#a8443a'; g.fillRect(0, 780, SW, FLOOR - 780);
        g.fillStyle = '#7d2e27'; g.fillRect(0, 772, SW, 14);
        woodFloor(g);
        g.fillStyle = '#c73a4a'; ell(g, CX, 1150, 330, 74); g.fill();
        g.strokeStyle = '#f4d35e'; g.lineWidth = 6; g.setLineDash([16, 12]); ell(g, CX, 1150, 306, 60); g.stroke(); g.setLineDash([]);
        // 화환
        g.strokeStyle = '#2e8a4f'; g.lineWidth = 30; circ(g, 612, 300, 58); g.stroke();
        g.strokeStyle = '#3fae66'; g.lineWidth = 8; g.setLineDash([10, 14]); circ(g, 612, 300, 58); g.stroke(); g.setLineDash([]);
        g.fillStyle = '#e23a4f'; for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; circ(g, 612 + Math.cos(a) * 58, 300 + Math.sin(a) * 58, 6); g.fill(); }
        bow(g, 612, 360, 1.1, '#e23a4f');
        // 벽난로
        g.fillStyle = '#b65a46'; g.fillRect(0, 600, 200, FLOOR - 600);
        g.strokeStyle = '#8f4033'; g.lineWidth = 3;
        for (let y = 600, r = 0; y < FLOOR; y += 28, r++) {
          g.beginPath(); g.moveTo(0, y); g.lineTo(200, y); g.stroke();
          for (let x = (r % 2) * 30; x < 200; x += 60) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 28); g.stroke(); }
        }
        g.fillStyle = '#6b3e26'; rrect(g, -10, 578, 232, 30, 6); g.fill();
        g.fillStyle = '#2a1712'; archPath(g, 26, 760, 140, 240); g.fill();
        const glow = g.createRadialGradient(96, 940, 10, 96, 940, 220);
        glow.addColorStop(0, `rgba(255,150,50,${.42 + .08 * Math.sin(t * 9)})`); glow.addColorStop(1, 'rgba(255,150,50,0)');
        g.fillStyle = glow; g.fillRect(0, 700, 320, 300);
        g.fillStyle = '#6b3e22'; rrect(g, 40, 965, 112, 18, 9); g.fill(); rrect(g, 50, 950, 96, 18, 9); g.fill();
        const flame = (x, h, w, c) => {
          g.fillStyle = c; g.beginPath(); g.moveTo(x - w, 962);
          g.bezierCurveTo(x - w, 962 - h * .5, x - w * .2, 962 - h * .7, x + Math.sin(t * 7 + x) * 6, 962 - h);
          g.bezierCurveTo(x + w * .2, 962 - h * .7, x + w, 962 - h * .5, x + w, 962); g.fill();
        };
        for (const [x, s] of [[70, 0], [96, 1], [122, 2]]) {
          const h = 70 + 16 * Math.sin(t * 8 + s * 2);
          flame(x, h, 20, '#ff7b29'); flame(x, h * .7, 13, '#ffc23d'); flame(x, h * .38, 7, '#fff1a6');
        }
        // 양말
        for (const [x, c] of [[56, '#e23a4f'], [150, '#2e9e55']]) {
          g.fillStyle = c; rrect(g, x - 15, 608, 30, 56, 8); g.fill();
          ell(g, x + 6, 664, 24, 14); g.fill();
          g.fillStyle = '#fff'; rrect(g, x - 18, 600, 36, 16, 6); g.fill();
        }
      }
    },
    window: {
      label: '창가',
      draw(g, t) {
        g.fillStyle = '#f3e8d6'; g.fillRect(0, 0, SW, FLOOR);
        g.fillStyle = 'rgba(200,150,110,.18)';
        for (let y = 30; y < FLOOR; y += 60) for (let x = (y / 60 % 2) * 30 + 15; x < SW; x += 60) { circ(g, x, y, 4); g.fill(); }
        woodFloor(g);
        const wx = 150, wy = 150, ww = 420, wh = 660;
        g.fillStyle = '#ffffff'; archPath(g, wx - 18, wy - 18, ww + 36, wh + 30); g.fill();
        g.save(); archPath(g, wx, wy, ww, wh); g.clip();
        nightSky(g, wx, wy, ww, wh, t, 40);
        moon(g, wx + ww * .72, wy + 150, 34);
        g.fillStyle = '#c9d7ee'; g.beginPath(); g.moveTo(wx, wy + wh - 80); g.quadraticCurveTo(wx + ww / 2, wy + wh - 150, wx + ww, wy + wh - 70); g.lineTo(wx + ww, wy + wh); g.lineTo(wx, wy + wh); g.fill();
        snow(g, t, wx, wy, ww, wh, 70);
        g.restore();
        g.fillStyle = '#ffffff'; g.fillRect(wx + ww / 2 - 7, wy, 14, wh); g.fillRect(wx, wy + wh * .52, ww, 14);
        g.fillStyle = '#fbfbfb'; rrect(g, wx - 34, wy + wh, ww + 68, 26, 6); g.fill();
        g.fillStyle = 'rgba(0,0,0,.08)'; g.fillRect(wx - 30, wy + wh + 26, ww + 60, 8);
        g.fillStyle = '#5b3a24'; rrect(g, 40, 112, SW - 80, 14, 7); g.fill();
        for (const sg of [-1, 1]) {
          const x0 = sg < 0 ? 60 : SW - 60;
          const gr = g.createLinearGradient(x0 - 80, 0, x0 + 80, 0);
          gr.addColorStop(0, '#b02f3e'); gr.addColorStop(.5, '#d84a59'); gr.addColorStop(1, '#a52a38');
          g.fillStyle = gr; g.beginPath(); g.moveTo(x0 - sg * 70, 118); g.lineTo(x0 + sg * 110, 118);
          g.quadraticCurveTo(x0 + sg * 20, 520, x0 + sg * 40, 620);
          g.quadraticCurveTo(x0 + sg * 70, 800, x0 + sg * 50, FLOOR - 10); g.lineTo(x0 - sg * 70, FLOOR - 10); g.closePath(); g.fill();
          g.strokeStyle = 'rgba(0,0,0,.12)'; g.lineWidth = 4;
          for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x0 - sg * (50 - k * 30), 130); g.quadraticCurveTo(x0 - sg * (40 - k * 25), 600, x0 - sg * (55 - k * 30), FLOOR - 20); g.stroke(); }
          g.fillStyle = '#f2c14e'; rrect(g, x0 + sg * 10 - 30, 600, 60, 16, 8); g.fill();
        }
      }
    }
  };

  /* ---------- 트리 ---------- */
  const TREES = {
    classic: { label: '초록 전나무', c: ['#4fc777', '#2f9e55', '#1d7a40'] },
    snowy: { label: '눈 덮인 트리', c: ['#56b884', '#2f9662', '#1c6b45'], snow: true },
    pink: { label: '핑크 트리', c: ['#ffd0e2', '#f797bf', '#d9659a'] },
    white: { label: '하얀 트리', c: ['#ffffff', '#e9eff6', '#bdccdb'], sparkle: true },
    blue: { label: '파란 트리', c: ['#a6e0ff', '#5fb2ea', '#3a83c2'] },
  };
  const TIERS = [[650, 955, 300, 7], [525, 800, 240, 6], [405, 655, 180, 5], [290, 515, 118, 4]];
  function tierPath(g, yt, yb, w, n, dy = 0) {
    yt += dy; yb += dy;
    g.beginPath(); g.moveTo(CX, yt);
    g.quadraticCurveTo(CX + w * .32, yt + (yb - yt) * .45, CX + w, yb - 14);
    const seg = 2 * w / n;
    for (let k = 0; k < n; k++) { const x0 = CX + w - k * seg, x1 = x0 - seg; g.quadraticCurveTo((x0 + x1) / 2, yb + 22, x1, yb - 14); }
    g.quadraticCurveTo(CX - w * .32, yt + (yb - yt) * .45, CX, yt);
    g.closePath();
  }
  function drawTree(g, id) {
    const T = TREES[id] || TREES.classic;
    g.fillStyle = '#c62f43'; ell(g, CX, 1010, 250, 44); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 10; ell(g, CX, 1010, 244, 38); g.stroke();
    const tg = g.createLinearGradient(CX - 36, 0, CX + 36, 0);
    tg.addColorStop(0, '#9a6239'); tg.addColorStop(1, '#5e351b');
    g.fillStyle = tg; rrect(g, CX - 36, 920, 72, 96, 12); g.fill();
    TIERS.forEach(([yt, yb, w, n], i) => {
      if (i > 0) { g.fillStyle = 'rgba(0,30,10,.16)'; tierPath(g, yt, yb, w, n, 18); g.fill(); }
      const gr = g.createLinearGradient(CX - w, 0, CX + w, 0);
      gr.addColorStop(0, T.c[0]); gr.addColorStop(.55, T.c[1]); gr.addColorStop(1, T.c[2]);
      g.fillStyle = gr; tierPath(g, yt, yb, w, n); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 4; g.lineCap = 'round';
      for (let k = 0; k < n - 1; k++) {
        const x = CX - w + (k + 1) * (2 * w / n), y = yb - 32 - (k % 2) * 26;
        if (Math.abs(x - CX) > w * .8) continue;
        g.beginPath(); g.moveTo(x - 11, y - 8); g.quadraticCurveTo(x, y + 6, x + 11, y - 8); g.stroke();
      }
      if (T.snow) {
        g.save(); tierPath(g, yt, yb, w, n); g.clip();
        g.fillStyle = '#ffffff';
        const h = (yb - yt) * .3;
        g.beginPath(); g.moveTo(CX - w, yt - 10); g.lineTo(CX + w, yt - 10); g.lineTo(CX + w, yt + h);
        for (let k = 0; k <= 8; k++) { const x = CX + w - k * (w / 4); g.quadraticCurveTo(x - w / 8, yt + h + (k % 2 ? 26 : -4), x - w / 4, yt + h); }
        g.closePath(); g.fill(); g.restore();
        const seg = 2 * w / n;
        for (let k = 0; k < n; k++) { g.fillStyle = '#fff'; ell(g, CX + w - (k + .5) * seg, yb + 2, seg * .28, 7); g.fill(); }
      }
    });
    if (T.sparkle) {
      g.fillStyle = 'rgba(200,215,235,.9)';
      for (let i = 0; i < 40; i++) {
        const y = 320 + rnd(i + 7) * 620, hw = treeHalf(y) * .85, x = CX + (rnd(i + 70) * 2 - 1) * hw;
        twinkle(g, x, y, 3 + rnd(i) * 4);
      }
    }
  }
  function treeHalf(y) {
    if (y < 300 || y > 955) return 0;
    for (const [yt, yb, w] of TIERS) if (y >= yt + (yb - yt) * .45 && y <= yb) return w * (.6 + .4 * (y - yt) / (yb - yt));
    return 20 + (y - 300) / 655 * 250;
  }

  /* ---------- 조명 ---------- */
  const LIGHT_MODES = {
    multi: { label: '알록달록' },
    warm: { label: '따뜻한 노랑' },
    cool: { label: '파랑·하양' },
    rainbow: { label: '흐르는 무지개' },
    off: { label: '끄기' },
  };
  const GARLANDS = [], BULBS = [];
  TIERS.forEach(([yt, yb, w], i) => {
    const sg = i % 2 ? 1 : -1;
    const a = [CX - w * .8, yb - 60 + sg * 22], b = [CX + w * .8, yb - 60 - sg * 22], c = [CX, yb + 4];
    GARLANDS.push([a, c, b]);
    const n = Math.round(w / 26);
    for (let k = 0; k < n; k++) {
      const u = .05 + .9 * k / (n - 1), iu = 1 - u;
      BULBS.push({ x: iu * iu * a[0] + 2 * iu * u * c[0] + u * u * b[0], y: iu * iu * a[1] + 2 * iu * u * c[1] + u * u * b[1] });
    }
  });
  const MULTI = ['#ff4053', '#ffd23f', '#3d8bff', '#3fdc7c', '#ff6fcf'];
  function drawLights(g, mode, t) {
    g.strokeStyle = '#24402a'; g.lineWidth = 2.5;
    for (const [a, c, b] of GARLANDS) { g.beginPath(); g.moveTo(a[0], a[1]); g.quadraticCurveTo(c[0], c[1], b[0], b[1]); g.stroke(); }
    const glows = [];
    BULBS.forEach((p, j) => {
      let col, k;
      if (mode === 'warm') { col = '#ffcf5c'; k = .75 + .25 * Math.sin(t * 2 + j * 2.3); }
      else if (mode === 'cool') { col = j % 2 ? '#ffffff' : '#5fb6ff'; k = .5 + .5 * Math.sin(t * 2.5 + (j % 2) * Math.PI); }
      else if (mode === 'rainbow') { col = `hsl(${((j * 28 - t * 140) % 360 + 360) % 360},95%,62%)`; k = .55 + .45 * Math.max(0, Math.sin(j * .5 - t * 5)); }
      else if (mode === 'off') { col = '#cfd4d8'; k = 0; }
      else { col = MULTI[j % 5]; k = .6 + .4 * Math.sin(t * 3 + j * 1.7); }
      g.fillStyle = '#3a3a3a'; rrect(g, p.x - 3.5, p.y - 4, 7, 6, 2); g.fill();
      g.fillStyle = col; ell(g, p.x, p.y + 7, 6, 9); g.fill();
      g.fillStyle = 'rgba(255,255,255,.7)'; ell(g, p.x - 2, p.y + 4, 1.8, 3); g.fill();
      if (k > 0) glows.push([p.x, p.y + 7, col, k]);
    });
    g.globalCompositeOperation = 'lighter';
    for (const [x, y, col, k] of glows) {
      const r = 14 + 16 * k, gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,' + (.55 * k) + ')');
      gr.addColorStop(.25, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = .55 * k; g.fillStyle = gr; circ(g, x, y, r); g.fill();
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }

  /* ---------- 꼭대기 장식 ---------- */
  function starGlow(g, x, y, t, r) {
    g.globalCompositeOperation = 'lighter';
    const p = .8 + .2 * Math.sin(t * 2.4);
    const gr = g.createRadialGradient(x, y, 0, x, y, r * 2.4);
    gr.addColorStop(0, `rgba(255,230,140,${.55 * p})`); gr.addColorStop(1, 'rgba(255,230,140,0)');
    g.fillStyle = gr; circ(g, x, y, r * 2.4); g.fill();
    g.fillStyle = 'rgba(255,250,210,.9)';
    for (let i = 0; i < 4; i++) {
      const a = t * .6 + i * TAU / 4, d = r * 1.6, s = 6 + 4 * Math.sin(t * 3 + i * 2);
      twinkle(g, x + Math.cos(a) * d, y + Math.sin(a) * d, s);
    }
    g.globalCompositeOperation = 'source-over';
  }
  function goldStar(g, x, y, R) {
    const gr = g.createRadialGradient(x - R * .3, y - R * .4, 2, x, y, R * 1.1);
    gr.addColorStop(0, '#fff6b8'); gr.addColorStop(.5, '#ffcf33'); gr.addColorStop(1, '#e08f0c');
    g.fillStyle = gr; g.strokeStyle = '#ffc21f'; g.lineWidth = 14; g.lineJoin = 'round';
    star(g, x, y, R, .5); g.stroke(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.6)'; ell(g, x - R * .3, y - R * .3, R * .16, R * .09, -.6); g.fill();
  }
  const TOPPERS = {
    star: { label: '별', draw(g, t) { starGlow(g, CX, TOP_Y, t, 56); goldStar(g, CX, TOP_Y, 54); } },
    smile: { label: '웃는 별', draw(g, t) { starGlow(g, CX, TOP_Y, t, 56); goldStar(g, CX, TOP_Y, 56); eyes(g, CX, TOP_Y + 2, 1.1, 12); blush(g, CX, TOP_Y + 12, 1.1, 20); smile(g, CX, TOP_Y + 6, 1.1); } },
    angel: {
      label: '천사', draw(g, t) {
        const y = TOP_Y - 4, f = Math.sin(t * 3) * .12;
        g.globalCompositeOperation = 'lighter'; const gr = g.createRadialGradient(CX, y, 0, CX, y, 110);
        gr.addColorStop(0, 'rgba(255,240,180,.4)'); gr.addColorStop(1, 'rgba(255,240,180,0)'); g.fillStyle = gr; circ(g, CX, y, 110); g.fill();
        g.globalCompositeOperation = 'source-over';
        for (const sg of [-1, 1]) {
          g.save(); g.translate(CX + sg * 10, y + 10); g.rotate(sg * (.35 + f));
          g.fillStyle = '#ffffff'; ell(g, sg * 34, -6, 34, 20); g.fill();
          g.strokeStyle = '#d8e4f2'; g.lineWidth = 3; ell(g, sg * 34, -6, 34, 20); g.stroke(); g.restore();
        }
        g.fillStyle = '#fff8e6'; g.beginPath(); g.moveTo(CX, y - 6); g.lineTo(CX + 34, y + 58); g.quadraticCurveTo(CX, y + 66, CX - 34, y + 58); g.closePath(); g.fill();
        g.fillStyle = '#f2c14e'; g.fillRect(CX - 30, y + 50, 60, 6);
        g.fillStyle = '#ffdcc4'; circ(g, CX, y - 20, 22); g.fill();
        g.fillStyle = '#f7c948'; ell(g, CX, y - 34, 24, 13); g.fill();
        eyes(g, CX, y - 18, .8, 9); blush(g, CX, y - 11, .8, 14); smile(g, CX, y - 15, .8);
        g.strokeStyle = '#ffd23f'; g.lineWidth = 5; ell(g, CX, y - 54, 18, 6); g.stroke();
      }
    },
    bow: { label: '리본', draw(g) { bow(g, CX, TOP_Y + 22, 2.2, '#e23a4f'); } },
    none: { label: '없음', draw() {} },
  };

  /* ---------- 아이템 ---------- */
  const ORN_COLORS = ['#e8394a', '#f2b632', '#3d7be0', '#c9d3de', '#9b5de5', '#ff7eb6'];
  const ORN_NAMES = ['빨강', '금색', '파랑', '은색', '보라', '분홍'];
  const GIFT_COLORS = [['#e8394a', '#ffd25e'], ['#2e9e55', '#e8394a'], ['#3d7be0', '#ffffff'], ['#f2b632', '#c62f43'], ['#ff8fb8', '#ffffff'], ['#8a5cd6', '#ffd25e']];
  const TEXT_COLORS = ['#e23a4f', '#1f8a5b', '#e8a317', '#3d7be0', '#ffffff', '#ff6fae'];
  let photoImg = null;
  function shadow(g, w, y = 78) { g.fillStyle = 'rgba(0,0,0,.16)'; ell(g, 0, y, w, 9); g.fill(); }

  const KINDS = {
    ball: {
      cat: 'orn', label: '구슬', vars: 6, r: 30, draw(g, it) {
        const c = ORN_COLORS[it.v || 0];
        g.strokeStyle = '#b8862a'; g.lineWidth = 2.5; g.beginPath(); g.arc(0, -36, 5, Math.PI, 0); g.stroke();
        g.fillStyle = '#e0b44a'; rrect(g, -8, -35, 16, 10, 3); g.fill();
        g.fillStyle = ball(g, 0, 0, 26, c); circ(g, 0, 0, 26); g.fill();
        if ((it.v || 0) % 2) {
          g.save(); circ(g, 0, 0, 26); g.clip();
          g.fillStyle = 'rgba(255,255,255,.6)'; g.fillRect(-26, -4, 52, 8);
          for (let k = -2; k <= 2; k++) { circ(g, k * 10, -13, 2.4); g.fill(); circ(g, k * 10 + 5, 13, 2.4); g.fill(); }
          g.restore();
        }
        g.fillStyle = 'rgba(255,255,255,.85)'; ell(g, -9, -10, 7, 4.5, -.6); g.fill();
      }
    },
    cane: {
      cat: 'orn', label: '지팡이 사탕', r: 32, draw(g) {
        const path = () => { g.beginPath(); g.moveTo(8, 30); g.lineTo(8, -12); g.arc(-4, -12, 12, 0, Math.PI, true); g.lineTo(-16, -4); };
        g.lineCap = 'round'; g.lineWidth = 12; g.strokeStyle = '#ffffff'; path(); g.stroke();
        g.lineCap = 'butt'; g.strokeStyle = '#e23a4f'; g.setLineDash([7, 7]); path(); g.stroke(); g.setLineDash([]);
        g.lineCap = 'round'; g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,255,255,.7)';
        g.beginPath(); g.moveTo(5, 26); g.lineTo(5, -10); g.stroke();
      }
    },
    bell: {
      cat: 'orn', label: '종', r: 32, draw(g) {
        g.fillStyle = '#c79316'; circ(g, 0, 22, 6); g.fill();
        const gr = g.createLinearGradient(-26, 0, 26, 0);
        gr.addColorStop(0, '#ffe58a'); gr.addColorStop(.45, '#f4c02e'); gr.addColorStop(1, '#b37a0c');
        g.fillStyle = gr; g.beginPath(); g.moveTo(0, -24);
        g.bezierCurveTo(18, -24, 15, 0, 25, 14); g.lineTo(-25, 14); g.bezierCurveTo(-15, 0, -18, -24, 0, -24); g.fill();
        g.fillStyle = '#e8ad1f'; rrect(g, -28, 10, 56, 9, 4.5); g.fill();
        g.fillStyle = 'rgba(255,255,255,.55)'; ell(g, -8, -8, 4, 10, .3); g.fill();
        bow(g, 0, -26, .55, '#e23a4f');
      }
    },
    pine: {
      cat: 'orn', label: '솔방울', r: 30, draw(g) {
        g.fillStyle = '#8a5530'; ell(g, 0, 6, 18, 25); g.fill();
        g.save(); ell(g, 0, 6, 18, 25); g.clip();
        g.strokeStyle = '#c08a52'; g.lineWidth = 2.6;
        for (let r = 0; r < 6; r++) for (let k = -2; k <= 2; k++) {
          const x = k * 10 + (r % 2) * 5, y = -14 + r * 8.5;
          g.beginPath(); g.arc(x, y, 6, .1, Math.PI - .1); g.stroke();
        }
        g.restore();
        g.fillStyle = '#2e9e55'; ell(g, -9, -21, 11, 5, -.5); g.fill(); ell(g, 9, -21, 11, 5, .5); g.fill();
        g.fillStyle = '#e23a4f'; circ(g, -3, -23, 4.5); g.fill(); circ(g, 4, -25, 4.5); g.fill();
      }
    },
    bowo: { cat: 'orn', label: '리본', r: 32, draw(g) { bow(g, 0, -4, 1, '#e23a4f'); } },
    flake: {
      cat: 'orn', label: '눈꽃', r: 30, draw(g) {
        g.lineCap = 'round';
        for (const [w, c] of [[9, '#8fc7ff'], [4.5, '#ffffff']]) {
          g.strokeStyle = c; g.lineWidth = w;
          for (let k = 0; k < 6; k++) {
            g.save(); g.rotate(k * Math.PI / 3); g.beginPath();
            g.moveTo(0, 0); g.lineTo(0, -26); g.moveTo(0, -15); g.lineTo(-8, -22); g.moveTo(0, -15); g.lineTo(8, -22);
            g.stroke(); g.restore();
          }
        }
        g.fillStyle = '#fff'; circ(g, 0, 0, 5); g.fill();
      }
    },
    photo: {
      cat: 'orn', label: '사진 액자', r: 42, draw(g) {
        g.strokeStyle = '#b8862a'; g.lineWidth = 2.5; g.beginPath(); g.arc(0, -44, 6, Math.PI, 0); g.stroke();
        g.save(); circ(g, 0, 0, 32); g.clip();
        if (photoImg) {
          const s = Math.max(64 / photoImg.width, 64 / photoImg.height);
          g.drawImage(photoImg, -photoImg.width * s / 2, -photoImg.height * s / 2, photoImg.width * s, photoImg.height * s);
        } else { g.fillStyle = '#f1ece4'; g.fillRect(-32, -32, 64, 64); g.fillStyle = '#b5a89a'; g.font = '18px Jua, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('사진', 0, 0); }
        g.restore();
        const gr = g.createLinearGradient(-36, -36, 36, 36);
        gr.addColorStop(0, '#fff0a8'); gr.addColorStop(.5, '#e0a92c'); gr.addColorStop(1, '#a8740f');
        g.strokeStyle = gr; g.lineWidth = 9; circ(g, 0, 0, 34); g.stroke();
        bow(g, 0, -38, .55, '#e23a4f');
      }
    },
    santa: {
      cat: 'doll', label: '산타', r: 86, draw(g, it, t) {
        const wave = Math.sin(t * 4 + it.ph) * .55;
        shadow(g, 50);
        g.fillStyle = '#2b2b2b'; rrect(g, -32, 62, 26, 16, 7); g.fill(); rrect(g, 6, 62, 26, 16, 7); g.fill();
        g.fillStyle = '#d93448'; ell(g, -46, 18, 12, 22, .5); g.fill();
        g.fillStyle = '#2b2b2b'; circ(g, -54, 36, 10); g.fill();
        g.fillStyle = ball(g, 0, 32, 50, '#e23a4f'); ell(g, 0, 32, 46, 40); g.fill();
        g.fillStyle = '#fff'; rrect(g, -42, 54, 84, 14, 7); g.fill();
        g.fillStyle = '#2b2b2b'; rrect(g, -46, 24, 92, 11, 4); g.fill();
        g.fillStyle = '#f2c14e'; rrect(g, -10, 22, 20, 15, 3); g.fill();
        g.fillStyle = '#2b2b2b'; g.fillRect(-4, 26, 8, 7);
        g.save(); g.translate(38, 6); g.rotate(-.9 + wave);
        g.fillStyle = '#d93448'; rrect(g, -10, -46, 20, 50, 10); g.fill();
        g.fillStyle = '#fff'; rrect(g, -12, -50, 24, 9, 4); g.fill();
        g.fillStyle = '#2b2b2b'; circ(g, 0, -57, 10); g.fill(); g.restore();
        g.fillStyle = '#fff'; ell(g, 0, -10, 36, 30); g.fill();
        for (const [x, y] of [[-26, 2], [-12, 12], [6, 14], [22, 4]]) { circ(g, x, y, 12); g.fill(); }
        g.fillStyle = '#ffd9c2'; ell(g, 0, -34, 27, 22); g.fill();
        eyes(g, 0, -38, 1, 11); blush(g, 0, -29, 1, 19);
        g.fillStyle = '#fff'; ell(g, -10, -22, 11, 6, .2); g.fill(); ell(g, 10, -22, 11, 6, -.2); g.fill();
        g.fillStyle = '#ff9b8f'; circ(g, 0, -27, 5); g.fill();
        g.fillStyle = '#e23a4f'; g.beginPath(); g.moveTo(-32, -50); g.quadraticCurveTo(-8, -100, 36, -88); g.quadraticCurveTo(20, -70, 34, -50); g.closePath(); g.fill();
        g.fillStyle = '#fff'; rrect(g, -38, -60, 76, 18, 9); g.fill(); circ(g, 38, -86, 11); g.fill();
      }
    },
    deer: {
      cat: 'doll', label: '순록', r: 86, draw(g, it, t) {
        shadow(g, 46);
        g.save(); g.translate(0, Math.sin(t * 3 + it.ph) * 4);
        g.fillStyle = '#7a4a2b'; rrect(g, -30, 44, 15, 32, 7); g.fill(); rrect(g, 15, 44, 15, 32, 7); g.fill();
        g.fillStyle = '#3a2416'; rrect(g, -31, 70, 17, 9, 4); g.fill(); rrect(g, 14, 70, 17, 9, 4); g.fill();
        g.fillStyle = ball(g, 0, 34, 42, '#a8693d'); ell(g, 0, 34, 40, 32); g.fill();
        g.fillStyle = '#ecc89c'; ell(g, 0, 42, 22, 17); g.fill();
        g.fillStyle = '#2e9e55'; rrect(g, -28, 0, 56, 12, 6); g.fill(); rrect(g, 10, 4, 12, 30, 5); g.fill();
        g.strokeStyle = '#c99a62'; g.lineWidth = 7; g.lineCap = 'round';
        for (const sg of [-1, 1]) {
          g.beginPath(); g.moveTo(sg * 14, -52); g.lineTo(sg * 26, -86); g.moveTo(sg * 22, -74); g.lineTo(sg * 40, -82); g.moveTo(sg * 25, -82); g.lineTo(sg * 16, -96); g.stroke();
          g.fillStyle = '#a8693d'; ell(g, sg * 34, -40, 13, 7, sg * .5); g.fill();
          g.fillStyle = '#f2b8a8'; ell(g, sg * 34, -40, 7, 3.5, sg * .5); g.fill();
        }
        g.fillStyle = ball(g, 0, -30, 31, '#a8693d'); circ(g, 0, -30, 30); g.fill();
        g.fillStyle = '#ecc89c'; ell(g, 0, -14, 19, 14); g.fill();
        eyes(g, 0, -38, 1, 12); blush(g, 0, -28, 1, 21);
        smile(g, 0, -12, .9);
        const p = .5 + .5 * Math.sin(t * 4 + it.ph);
        g.fillStyle = '#ff3346'; circ(g, 0, -21, 8); g.fill();
        g.fillStyle = 'rgba(255,255,255,.7)'; circ(g, -2.5, -23.5, 2.2); g.fill();
        g.globalCompositeOperation = 'lighter';
        const gr = g.createRadialGradient(0, -21, 0, 0, -21, 26);
        gr.addColorStop(0, `rgba(255,60,70,${.6 * p})`); gr.addColorStop(1, 'rgba(255,60,70,0)');
        g.fillStyle = gr; circ(g, 0, -21, 26); g.fill();
        g.globalCompositeOperation = 'source-over';
        g.restore();
      }
    },
    snowman: {
      cat: 'doll', label: '눈사람', r: 92, draw(g, it, t) {
        shadow(g, 46);
        g.save(); g.translate(0, 78); g.rotate(Math.sin(t * 2 + it.ph) * .07); g.translate(0, -78);
        const wv = Math.sin(t * 3 + it.ph) * .25;
        g.strokeStyle = '#7a4a2b'; g.lineWidth = 5; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-36, 18); g.lineTo(-70, -2); g.moveTo(-60, 4); g.lineTo(-66, -12); g.stroke();
        g.save(); g.translate(36, 18); g.rotate(wv); g.beginPath(); g.moveTo(0, 0); g.lineTo(34, -26); g.moveTo(24, -18); g.lineTo(34, -8); g.stroke(); g.restore();
        const wb = (x, y, r) => { const gr = g.createRadialGradient(x - r * .3, y - r * .35, r * .1, x, y, r); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#c7d6ea'); g.fillStyle = gr; circ(g, x, y, r); g.fill(); };
        wb(0, 36, 42); wb(0, -26, 31);
        g.fillStyle = '#3a3a3a'; circ(g, 0, 22, 4.5); g.fill(); circ(g, 0, 40, 4.5); g.fill(); circ(g, 0, 58, 4.5); g.fill();
        g.fillStyle = '#e23a4f'; rrect(g, -30, -2, 60, 13, 6); g.fill();
        g.save(); g.translate(14, 4); g.rotate(.15); rrect(g, 0, 0, 14, 34, 5); g.fill(); g.restore();
        eyes(g, 0, -32, .95, 11); blush(g, 0, -22, .95, 19);
        g.fillStyle = '#ff8a2b'; g.beginPath(); g.moveTo(-2, -27); g.lineTo(24, -22); g.lineTo(-2, -19); g.closePath(); g.fill();
        g.fillStyle = '#3a3a3a'; for (let k = -2; k <= 2; k++) { circ(g, k * 5, -12 + Math.abs(k) * -1.5, 1.9); g.fill(); }
        g.fillStyle = '#2b2b2b'; rrect(g, -20, -98, 40, 42, 5); g.fill(); rrect(g, -32, -60, 64, 9, 4); g.fill();
        g.fillStyle = '#e23a4f'; g.fillRect(-20, -68, 40, 8);
        g.restore();
      }
    },
    bear: {
      cat: 'doll', label: '곰인형', r: 80, draw(g, it, t) {
        shadow(g, 44, 76);
        const c = '#b87a4b', lt = '#f0d2a8';
        g.fillStyle = c; ell(g, -24, 66, 17, 12); g.fill(); ell(g, 24, 66, 17, 12); g.fill();
        g.fillStyle = lt; ell(g, -24, 66, 9, 7); g.fill(); ell(g, 24, 66, 9, 7); g.fill();
        g.fillStyle = ball(g, 0, 34, 42, c); ell(g, 0, 34, 40, 38); g.fill();
        g.fillStyle = lt; ell(g, 0, 42, 24, 22); g.fill();
        g.fillStyle = c; ell(g, -40, 26, 12, 21, .45); g.fill(); ell(g, 40, 26, 12, 21, -.45); g.fill();
        bow(g, 0, 4, .7, '#e23a4f');
        g.save(); g.translate(0, -30); g.rotate(Math.sin(t * 2 + it.ph) * .13);
        g.fillStyle = c; circ(g, -25, -24, 13); g.fill(); circ(g, 25, -24, 13); g.fill();
        g.fillStyle = lt; circ(g, -25, -24, 7); g.fill(); circ(g, 25, -24, 7); g.fill();
        g.fillStyle = ball(g, 0, 0, 33, c); circ(g, 0, 0, 32); g.fill();
        g.fillStyle = lt; ell(g, 0, 11, 15, 11); g.fill();
        g.fillStyle = '#3a2416'; ell(g, 0, 6, 5.5, 4); g.fill();
        eyes(g, 0, -5, 1, 12); blush(g, 0, 6, 1, 21); smile(g, 0, 10, .8);
        g.restore();
      }
    },
    ginger: {
      cat: 'doll', label: '진저브레드맨', r: 82, draw(g, it, t) {
        const hop = -Math.abs(Math.sin(t * 3 + it.ph)) * 14;
        g.save(); g.scale(1 + hop / 80, 1); shadow(g, 36); g.restore();
        g.save(); g.translate(0, hop);
        const c = '#c98444';
        g.fillStyle = c;
        g.save(); g.translate(-14, 32); g.rotate(.18); rrect(g, -11, 0, 22, 46, 11); g.fill(); g.restore();
        g.save(); g.translate(14, 32); g.rotate(-.18); rrect(g, -11, 0, 22, 46, 11); g.fill(); g.restore();
        g.save(); g.translate(-22, -4); g.rotate(-.5); rrect(g, -40, -10, 44, 20, 10); g.fill(); g.restore();
        g.save(); g.translate(22, -4); g.rotate(.5); rrect(g, -4, -10, 44, 20, 10); g.fill(); g.restore();
        rrect(g, -26, -16, 52, 60, 22); g.fill();
        g.fillStyle = ball(g, 0, -40, 29, c); circ(g, 0, -40, 28); g.fill();
        g.strokeStyle = '#fff'; g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round';
        const zig = (x, y, w) => { g.beginPath(); g.moveTo(x - w, y); for (let k = 1; k <= 4; k++) g.lineTo(x - w + k * w / 2, y + (k % 2 ? -4 : 0)); g.stroke(); };
        zig(-54, -26, 6); zig(54, -26, 6); zig(-22, 74, 6); zig(22, 74, 6);
        g.fillStyle = '#e23a4f'; circ(g, 0, 2, 5); g.fill(); g.fillStyle = '#2e9e55'; circ(g, 0, 18, 5); g.fill(); g.fillStyle = '#ffd23f'; circ(g, 0, 34, 5); g.fill();
        eyes(g, 0, -44, 1, 10); blush(g, 0, -35, 1, 17); smile(g, 0, -39, 1, '#fff');
        g.restore();
      }
    },
    penguin: {
      cat: 'doll', label: '펭귄', r: 84, draw(g, it, t) {
        shadow(g, 42);
        g.save(); g.translate(0, 78); g.rotate(Math.sin(t * 3 + it.ph) * .08); g.translate(0, -78);
        const fl = Math.sin(t * 6 + it.ph) * .25;
        g.fillStyle = '#ff9a2b'; ell(g, -15, 74, 14, 7); g.fill(); ell(g, 15, 74, 14, 7); g.fill();
        g.fillStyle = '#2b3445';
        g.save(); g.translate(-36, 0); g.rotate(.3 + fl); ell(g, -4, 18, 11, 28); g.fill(); g.restore();
        g.save(); g.translate(36, 0); g.rotate(-.3 - fl); ell(g, 4, 18, 11, 28); g.fill(); g.restore();
        g.fillStyle = ball(g, 0, 8, 66, '#3a4660'); ell(g, 0, 10, 42, 64); g.fill();
        g.fillStyle = '#fff'; ell(g, 0, 28, 28, 44); g.fill(); ell(g, 0, -26, 27, 22); g.fill();
        eyes(g, 0, -30, .95, 10); blush(g, 0, -21, .95, 17);
        g.fillStyle = '#ff9a2b'; g.beginPath(); g.moveTo(-7, -22); g.lineTo(7, -22); g.lineTo(0, -12); g.closePath(); g.fill();
        g.fillStyle = '#3d7be0'; rrect(g, -32, -6, 64, 12, 6); g.fill(); rrect(g, -24, 0, 12, 30, 5); g.fill();
        g.fillStyle = '#e23a4f'; g.beginPath(); g.arc(0, -42, 30, Math.PI, 0); g.closePath(); g.fill();
        g.fillStyle = '#fff'; rrect(g, -32, -48, 64, 10, 5); g.fill(); circ(g, 0, -74, 9); g.fill();
        g.restore();
      }
    },
    gift: {
      cat: 'gift', label: '선물', vars: 6, r: 56, draw(g, it) {
        const [c, rb] = GIFT_COLORS[it.v || 0];
        g.fillStyle = 'rgba(0,0,0,.16)'; ell(g, 0, 37, 46, 8); g.fill();
        const gr = g.createLinearGradient(-40, 0, 40, 0);
        gr.addColorStop(0, shade(c, .15)); gr.addColorStop(1, shade(c, -.2));
        g.fillStyle = gr; rrect(g, -40, -22, 80, 58, 7); g.fill();
        if ((it.v || 0) % 2) {
          g.save(); rrect(g, -40, -22, 80, 58, 7); g.clip(); g.fillStyle = 'rgba(255,255,255,.32)';
          for (let y = -12; y < 36; y += 14) for (let x = -34 + ((y + 12) / 14 % 2) * 7; x < 40; x += 14) { circ(g, x, y, 3); g.fill(); }
          g.restore();
        }
        g.fillStyle = shade(c, .1); rrect(g, -46, -36, 92, 18, 6); g.fill();
        g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(-40, -18, 80, 4);
        g.fillStyle = rb; g.fillRect(-8, -36, 16, 72);
        g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(-8, -36, 5, 72);
        bow(g, 0, -38, 1, rb);
      }
    },
    text: {
      cat: 'text', label: '글', r: 60, draw(g, it) {
        const c = TEXT_COLORS[it.v || 0];
        g.font = '56px Jua, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
        const lines = (it.text || '').split('\n');
        lines.forEach((ln, i) => {
          const y = (i - (lines.length - 1) / 2) * 64;
          g.lineWidth = 12; g.strokeStyle = c === '#ffffff' ? '#c62f43' : '#ffffff'; g.strokeText(ln, 0, y);
          g.fillStyle = c; g.fillText(ln, 0, y);
        });
      }
    },
  };
  function bounds(g, it) {
    const K = KINDS[it.k];
    if (it.k === 'text') {
      g.font = '56px Jua, sans-serif';
      const lines = (it.text || '').split('\n');
      const w = Math.max(60, ...lines.map(l => g.measureText(l).width));
      return { hw: (w / 2 + 12) * it.s, hh: (lines.length * 32 + 8) * it.s };
    }
    return { hw: K.r * it.s, hh: K.r * it.s };
  }
  function drawItem(g, it, t) {
    const K = KINDS[it.k]; if (!K) return;
    g.save(); g.translate(it.x, it.y); g.scale(it.s, it.s);
    if (K.cat === 'orn') { g.translate(0, -K.r); g.rotate(Math.sin(t * 2 + (it.ph || 0)) * .12); g.translate(0, K.r); }
    K.draw(g, it, t);
    g.restore();
  }
  function setPhoto(img) { photoImg = img; }

  return { SW, SH, CX, FLOOR, BGS, TREES, TOPPERS, LIGHT_MODES, KINDS, ORN_COLORS, ORN_NAMES, GIFT_COLORS, TEXT_COLORS, drawTree, drawLights, drawItem, bounds, treeHalf, setPhoto, rrect, circ };
})();
