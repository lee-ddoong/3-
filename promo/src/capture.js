// 시뮬레이터 실제 사용 장면을 CDP screencast(2배 해상도)로 클립별 녹화
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, 'cap');
const CURSOR = `
(() => { const st = document.createElement('style'); st.textContent = '#__cur{position:fixed;left:0;top:0;width:26px;height:26px;z-index:2147483647;pointer-events:none;transform:translate(-3px,-2px);filter:drop-shadow(0 2px 3px rgba(0,0,0,.6))} .__rip{position:fixed;z-index:2147483646;pointer-events:none;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;border:3px solid #facc15;animation:__r .55s ease-out forwards}@keyframes __r{to{transform:scale(4);opacity:0}}';
  const c = document.createElement('div'); c.id='__cur'; c.innerHTML='<svg viewBox="0 0 24 24" width="26" height="26"><path d="M3 2l7 19 2.6-7.6L20 11z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  const add = () => { document.documentElement.appendChild(st); document.documentElement.appendChild(c); };
  if (document.documentElement) add(); else document.addEventListener('DOMContentLoaded', add);
  addEventListener('mousemove', e => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
  addEventListener('mousedown', e => { const r = document.createElement('div'); r.className='__rip'; r.style.left=e.clientX+'px'; r.style.top=e.clientY+'px'; document.documentElement.appendChild(r); setTimeout(()=>r.remove(),700); }, true);
})();`;
(async () => {
  const b = await chromium.launch({ args: ['--force-device-scale-factor=2'] });
  const ctx = await b.newContext({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(CURSOR);
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.goto('file:///home/user/3-/plc-simulator/index.html'); await p.waitForTimeout(600);
  await p.keyboard.press('Escape'); await p.mouse.move(800, 900);
  const cdp = await ctx.newCDPSession(p);
  let cur = null;
  cdp.on('Page.screencastFrame', async f => {
    if (cur) { const i = cur.frames.length; const fn = `${String(i).padStart(5, '0')}.jpg`; fs.writeFileSync(path.join(cur.dir, fn), Buffer.from(f.data, 'base64')); cur.frames.push([f.metadata.timestamp, fn]); }
    try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (e) {}
  });
  const boxes = async () => p.evaluate(() => Object.fromEntries(['#hw', '#lad', '#proc', '#mon', '#top', '#mBox', '.modal', '#modal'].map(s => { const e = document.querySelector(s); if (!e) return [s, null]; const r = e.getBoundingClientRect(); return [s, [r.x, r.y, r.width, r.height]]; })));
  async function rec(name, fn) {
    const dir = path.join(OUT, name); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    cur = { dir, frames: [] };
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 93, maxWidth: 3200, maxHeight: 1900, everyNthFrame: 1 });
    const t0 = Date.now() / 1000; const marks = {};
    await fn((k) => marks[k] = Date.now() / 1000 - t0);
    await p.waitForTimeout(200);
    await cdp.send('Page.stopScreencast');
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ t0, frames: cur.frames, boxes: await boxes(), marks }, null, 1));
    console.log(name, cur.frames.length, 'frames', JSON.stringify(marks)); cur = null;
  }
  const glide = async (sel, dx = 0.5, dy = 0.5, steps = 22) => { const bb = await p.locator(sel).first().boundingBox(); const x = bb.x + bb.width * dx, y = bb.y + bb.height * dy; await p.mouse.move(x, y, { steps }); return [x, y]; };
  const click = async (sel, dx, dy) => { await glide(sel, dx, dy); await p.waitForTimeout(120); await p.mouse.down(); await p.waitForTimeout(90); await p.mouse.up(); };

  // 1) 펌프 MVP: 래더 로드 → RUN → START → 탱크 채움
  await p.evaluate(() => { loadMission('L4-1'); setProgram(ilToProgram(App.mission.answer).prog); setMode('STOP'); App.sim.st.level = 18; setTab('mission'); });
  await p.waitForTimeout(400);
  await rec('pump', async m => {
    await p.waitForTimeout(500); await click('#btnRun'); m('run'); await p.waitForTimeout(900);
    await glide('[data-ctl="pb_start"]'); await p.waitForTimeout(200); m('start'); await p.mouse.down(); await p.waitForTimeout(450); await p.mouse.up();
    await p.waitForTimeout(7500); m('end');
  });

  // 2) 래더 직접 그리기 (키보드 단축키)
  await p.evaluate(() => { setMode('STOP'); loadMission('L1-3', { fresh: true }); App.prog.rungs[0].comment = '[렁1] 기동/정지 자기유지 (정지 우선)'; renderLadder(); setTab('mission'); });
  await p.waitForTimeout(400);
  await rec('draw', async m => {
    const typ = async (k, s) => { await p.keyboard.press(k); await p.waitForTimeout(250); await p.keyboard.type(s, { delay: 85 }); await p.waitForTimeout(200); await p.keyboard.press('Enter'); await p.waitForTimeout(250); };
    await click('#ladView .cell[data-k="0,0,0"]'); m('c1');
    await typ('F3', 'P00000'); m('c2');
    await typ('F4', 'P00001'); m('c3');
    await typ('F9', 'P00040'); m('coil');
    await click('#ladView .cell[data-k="0,0,0"]'); await p.keyboard.press('F6'); await p.waitForTimeout(250); m('vline');
    await click('#ladView .cell[data-k="0,1,0"]'); await typ('F3', 'P00040'); m('self');
    await p.waitForTimeout(600); m('end');
  });

  // 3) RUN + 버튼 조작 + 자동 평가 100점
  await rec('grade', async m => {
    await click('#btnRun'); await p.waitForTimeout(500);
    await glide('[data-ctl="pb0"]'); await p.mouse.down(); await p.waitForTimeout(350); await p.mouse.up(); m('pb'); await p.waitForTimeout(900);
    await p.evaluate(() => setTab('mission')); await p.waitForTimeout(200);
    await click('[data-act="grade"]'); m('grade'); await p.waitForTimeout(3200); m('end');
  });
  await p.keyboard.press('Escape');

  // 4) 미션 목록
  await rec('missions', async m => {
    await click('#btnMission'); m('open'); await p.waitForTimeout(1200);
    await glide('[data-mid="L3-3"]', .5, .5, 30); await p.waitForTimeout(500);
    await glide('[data-mid="L5-3"]', .5, .5, 30); await p.waitForTimeout(800); m('end');
  });
  await p.keyboard.press('Escape');

  // 5) PID 레벨 제어: SV 50% → 80% 변경 후 추종 (5배속)
  await p.evaluate(() => { loadMission('L3-3'); setProgram(ilToProgram(App.mission.answer).prog); setMode('RUN'); App.sim.st.ctl.ss_auto = 1; document.querySelector('#selSpeed').value = '5'; App.speed = 5; setTab('trend'); });
  await p.waitForTimeout(6000);
  await rec('pid', async m => {
    await p.waitForTimeout(1500);
    const bb = await p.locator('input[data-ctl="hmi_sv"]').boundingBox(); const y = bb.y + bb.height / 2;
    const x0 = bb.x + 8 + (bb.width - 16) * 0.5, x1 = bb.x + 8 + (bb.width - 16) * 0.8;
    await p.mouse.move(x0, y, { steps: 20 }); await p.waitForTimeout(150); m('sv'); await p.mouse.down(); await p.mouse.move(x1, y, { steps: 18 }); await p.mouse.up();
    await p.waitForTimeout(10000); m('end');
  });

  // 6) 고장 주입 → 트립·알람 (펌프)
  await p.evaluate(() => { document.querySelector('#selSpeed').value = '1'; App.speed = 1; setMode('STOP'); loadMission('L4-1'); setProgram(ilToProgram(App.mission.answer).prog); setMode('RUN'); App.sim.st.level = 30; setTab('alarm'); });
  await p.waitForTimeout(300);
  const sb = await p.locator('[data-ctl="pb_start"]').boundingBox(); await p.mouse.move(sb.x + 30, sb.y + 20); await p.mouse.down(); await p.waitForTimeout(300); await p.mouse.up();
  await p.waitForTimeout(2500);
  await rec('fault', async m => {
    const sum = p.locator('#proc summary, #proc .fhead, #proc details > summary').first();
    if (await sum.count()) { await click('#proc details > summary'); await p.waitForTimeout(500); }
    await click('[data-fault="ol_trip"]', .5, .5); m('inject'); await p.waitForTimeout(3500); m('end');
  });

  // 7) 전체 화면 (브라우저 장면용)
  await p.evaluate(() => { setMode('STOP'); loadMission('L1-1'); setTab('mission'); });
  await p.mouse.move(1500, 900);
  await rec('full', async m => { await p.waitForTimeout(800); });
  await b.close();
})();
