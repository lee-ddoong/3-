'use strict';
/* 캐럴 연주기: 저작권이 끝난 캐럴을 오르골 소리로 직접 연주합니다. */
const MUSIC = (() => {
  const SONGS = {
    jingle: {
      label: '징글벨', bpm: 190, sleigh: true,
      mel: 'E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 E5:1 D5:1 D5:1 E5:1 D5:2 G5:2 E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4 F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 G5:1 G5:1 F5:1 D5:1 C5:4',
      bass: 'C3:2 G3:2 C3:2 G3:2 C3:2 G3:2 C3:2 G3:2 F2:2 C3:2 C3:2 G3:2 G2:2 D3:2 G2:2 D3:2 C3:2 G3:2 C3:2 G3:2 C3:2 G3:2 C3:2 G3:2 F2:2 C3:2 C3:2 G3:2 G2:2 D3:2 C3:4'
    },
    wish: {
      label: '우리 모두 즐거운 성탄', bpm: 168,
      mel: 'D5:1 G5:1 G5:.5 A5:.5 G5:.5 F#5:.5 E5:1 E5:1 E5:1 A5:1 A5:.5 B5:.5 A5:.5 G5:.5 F#5:1 D5:1 D5:1 B5:1 B5:.5 C6:.5 B5:.5 A5:.5 G5:1 E5:1 D5:.5 D5:.5 E5:1 A5:1 F#5:1 G5:2 D5:1 G5:1 G5:1 G5:1 F#5:2 F#5:1 G5:1 F#5:1 E5:1 D5:2 A5:1 B5:1 A5:1 G5:1 D6:1 D5:1 D5:.5 D5:.5 E5:1 A5:1 F#5:1 G5:2 R:1',
      bass: 'R:1 G2:3 C3:3 A2:3 D3:3 B2:3 E3:3 C3:1.5 D3:1.5 G2:3 G2:3 D3:3 C3:3 D3:3 G2:3 B2:3 C3:1.5 D3:1.5 G2:2 R:1'
    },
    joy: {
      label: '기쁘다 구주 오셨네', bpm: 112,
      mel: 'D5:1 C#5:.75 B4:.25 A4:1.5 G4:.5 F#4:1 E4:1 D4:1.5 A4:.5 B4:1.5 B4:.5 C#5:1.5 C#5:.5 D5:3 R:1 D5:.5 D5:.5 C#5:.5 B4:.5 A4:.5 A4:.75 G4:.25 F#4:.5 D5:.5 D5:.5 C#5:.5 B4:.5 A4:.5 A4:.75 G4:.25 F#4:.5 F#4:.5 F#4:.5 F#4:.5 F#4:.5 F#4:.25 G4:.25 A4:1.5 G4:.5 F#4:.5 E4:.5 E4:.5 E4:.25 F#4:.25 G4:1.5 F#4:.5 D5:1 B4:.5 A4:.75 G4:.25 F#4:.5 G4:.5 F#4:1 E4:1 D4:2',
      bass: 'D3:4 D3:2 A2:2 G2:2 A2:2 D3:4 D3:2 A2:2 D3:2 A2:2 D3:4 A2:4 D3:2 G2:2 A2:2 D3:2'
    },
    deck: {
      label: '주님의 궁전으로', bpm: 150,
      mel: 'D5:1.5 C5:.5 B4:1 A4:1 G4:1 A4:1 B4:1 G4:1 A4:.5 B4:.5 C5:.5 A4:.5 B4:1.5 A4:.5 G4:1 F#4:1 G4:2 D5:1.5 C5:.5 B4:1 A4:1 G4:1 A4:1 B4:1 G4:1 A4:.5 B4:.5 C5:.5 A4:.5 B4:1.5 A4:.5 G4:1 F#4:1 G4:2 A4:1.5 B4:.5 C5:1 A4:1 B4:1.5 C5:.5 D5:1 A4:1 B4:.5 C#5:.5 D5:1 E5:.5 F#5:.5 G5:1 F#5:1 E5:1 D5:2 D5:1.5 C5:.5 B4:1 A4:1 G4:1 A4:1 B4:1 G4:1 E5:.5 E5:.5 E5:.5 E5:.5 D5:1.5 C5:.5 B4:1 A4:1 G4:2',
      bass: 'G2:4 G2:4 D3:2 G2:2 D3:2 G2:2 G2:4 G2:4 D3:2 G2:2 D3:2 G2:2 D3:4 G2:2 D3:2 A2:2 D3:2 D3:4 G2:4 G2:4 C3:2 D3:2 D3:2 G2:2'
    },
    silent: {
      label: '고요한 밤', bpm: 96,
      mel: 'G4:1.5 A4:.5 G4:1 E4:3 G4:1.5 A4:.5 G4:1 E4:3 D5:2 D5:1 B4:3 C5:2 C5:1 G4:3 A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3',
      bass: 'C3:6 C3:6 G2:6 C3:6 F2:6 C3:6'
    },
    none: { label: '음악 없음' }
  };
  const SEMI = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
  const freq = n => { const m = /^([A-G]#?)(\d)$/.exec(n); return 440 * Math.pow(2, (SEMI[m[1]] + (m[2] - 4) * 12 - 9) / 12); };
  const parse = s => s.split(' ').map(x => { const [n, b] = x.split(':'); return [n, +b]; });

  let ctx = null, dest = null, noise = null, current = null;
  function init() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      dest = ctx.createMediaStreamDestination ? ctx.createMediaStreamDestination() : null;
      const len = ctx.sampleRate * .3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      noise = buf;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function bell(out, f, t0, dur, vol) {
    const g = ctx.createGain(), end = t0 + Math.max(.6, dur * 1.7);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + .008); g.gain.exponentialRampToValueAtTime(.0005, end);
    g.connect(out);
    for (const [m, v, type] of [[1, 1, 'sine'], [2, .32, 'sine'], [3, .1, 'triangle'], [4.2, .05, 'sine']]) {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = type; o.frequency.value = f * m; og.gain.value = v;
      o.connect(og); og.connect(g); o.start(t0); o.stop(end + .05);
    }
  }
  function bassNote(out, f, t0, dur) {
    const g = ctx.createGain(), o = ctx.createOscillator(), end = t0 + dur * .95;
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(.2, t0 + .02); g.gain.exponentialRampToValueAtTime(.001, end);
    o.connect(g); g.connect(out); o.start(t0); o.stop(end + .05);
  }
  function sleigh(out, t0) {
    const s = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; bp.type = 'bandpass'; bp.frequency.value = 7500; bp.Q.value = 1.2;
    g.gain.setValueAtTime(.0001, t0); g.gain.linearRampToValueAtTime(.09, t0 + .01); g.gain.exponentialRampToValueAtTime(.0005, t0 + .16);
    s.connect(bp); bp.connect(g); g.connect(out); s.start(t0); s.stop(t0 + .2);
  }
  function schedule(out, list, t0, beat, until, fn) {
    const total = list.reduce((a, [, b]) => a + b, 0);
    let t = t0;
    while (t < until) {
      for (const [n, b] of list) {
        if (t >= until) break;
        if (n !== 'R') fn(out, freq(n), t, b * beat);
        t += b * beat;
      }
      if (total <= 0) break;
    }
  }
  /* 노래를 duration초 동안 연주합니다. 녹화용 출력(dest)에도 같은 소리가 갑니다. */
  function play(id, duration = 10) {
    stop();
    const S = SONGS[id];
    if (!S || !S.mel || !init()) return;
    const master = ctx.createGain(), t0 = ctx.currentTime + .06, until = t0 + duration;
    master.gain.setValueAtTime(.55, t0);
    master.gain.setValueAtTime(.55, until - .9); master.gain.linearRampToValueAtTime(0, until);
    master.connect(ctx.destination); if (dest) master.connect(dest);
    const beat = 60 / S.bpm;
    schedule(master, parse(S.mel), t0, beat, until - .3, (o, f, t, d) => bell(o, f, t, d, .28));
    schedule(master, parse(S.bass), t0, beat, until - .3, bassNote);
    if (S.sleigh) for (let t = t0; t < until - .3; t += beat) sleigh(master, t);
    current = master;
    const me = master;
    setTimeout(() => { if (current === me) current = null; try { me.disconnect(); } catch (e) {} }, duration * 1000 + 600);
  }
  function stop() {
    if (!current) return;
    try { current.gain.cancelScheduledValues(ctx.currentTime); current.gain.setValueAtTime(0, ctx.currentTime); current.disconnect(); } catch (e) {}
    current = null;
  }
  const playing = () => !!current;
  const stream = () => (init(), dest ? dest.stream : null);
  return { SONGS, play, stop, playing, init, stream };
})();
