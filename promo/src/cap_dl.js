const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const CURSOR = fs.readFileSync('capture.js', 'utf8').match(/const CURSOR = `([\s\S]*?)`;/)[1];
(async () => {
  const b = await chromium.launch({ args: ['--force-device-scale-factor=2'] });
  const ctx = await b.newContext({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 2 }); await ctx.addInitScript(CURSOR);
  const p = await ctx.newPage(); await p.goto('file:///home/user/3-/plc-simulator/index.html'); await p.waitForTimeout(600); await p.keyboard.press('Escape');
  await p.evaluate(() => { loadMission('L4-1'); setProgram(ilToProgram(App.mission.answer).prog); setMode('RUN'); App.sim.st.level = 40; });
  await p.mouse.move(900, 600);
  const cdp = await ctx.newCDPSession(p); const dir = 'cap/dl'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const frames = []; cdp.on('Page.screencastFrame', async f => { const fn = String(frames.length).padStart(5, '0') + '.jpg'; fs.writeFileSync(path.join(dir, fn), Buffer.from(f.data, 'base64')); frames.push([f.metadata.timestamp, fn]); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 93, maxWidth: 3200, maxHeight: 1900 }); const t0 = Date.now() / 1000;
  await p.waitForTimeout(400);
  const bb = await p.locator('#btnDownload').boundingBox(); await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2, { steps: 30 });
  await p.waitForTimeout(250); const tc = Date.now() / 1000 - t0; await p.mouse.down(); await p.waitForTimeout(120); await p.mouse.up(); await p.waitForTimeout(900);
  await cdp.send('Page.stopScreencast');
  const btn = await p.evaluate(() => { const r = document.querySelector('#btnDownload').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ t0, frames, boxes: { btn }, marks: { click: tc } }));
  console.log('dl', frames.length, tc, btn); await b.close();
})();
