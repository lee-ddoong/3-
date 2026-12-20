// dist/win-unpacked 를 설치형 Setup.exe 로 묶습니다.
// electron-builder 의 nsis 대상은 언인스톨러 생성에 wine 이 필요하므로, makensis 를 직접 호출해
// Windows·Linux·macOS 어디서나 같은 설치 파일을 만듭니다.
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const root = __dirname;
const pkg = require('./package.json');
const appDir = path.join(root, 'dist', 'win-unpacked');
if (!fs.existsSync(path.join(appDir, 'PLC-Simulator.exe'))) {
  console.error('dist/win-unpacked 가 없습니다. 먼저 `npm run dist:dir` 를 실행하세요.'); process.exit(1);
}
function findNsis() {
  const cache = process.env.ELECTRON_BUILDER_CACHE || (process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache')
    : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Caches', 'electron-builder')
    : path.join(os.homedir(), '.cache', 'electron-builder'));
  const bin = process.platform === 'win32' ? 'makensis.exe' : path.join(process.platform === 'darwin' ? 'mac' : 'linux', 'makensis');
  const found = [];
  const walk = (d, depth) => {
    if (depth > 3 || !fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const p = path.join(d, e.name);
      if (/^nsis-\d/.test(e.name) && fs.existsSync(path.join(p, bin))) found.push(p); else walk(p, depth + 1);
    }
  };
  walk(cache, 0);
  if (!found.length) throw new Error('electron-builder NSIS 도구를 찾지 못했습니다. `npm run dist:portable` 를 한 번 실행하면 내려받습니다.');
  const dir = found.sort().pop();
  return { dir, exe: path.join(dir, bin) };
}
const nsis = findNsis();
const out = path.join(root, 'dist', `PLC-Simulator-${pkg.version}-Setup.exe`);
const def = (k, v) => `-D${k}=${v}`;
execFileSync(nsis.exe, [
  '-V2', '-INPUTCHARSET', 'UTF8',
  def('VERSION', pkg.version), def('APPDIR', appDir), def('OUTFILE', out),
  def('ICON', path.join(root, 'build', 'icon.ico')), def('LICENSE', path.join(root, 'installer', 'license-ko.txt')),
  path.join(root, 'installer', 'installer.nsi')
], { stdio: 'inherit', env: { ...process.env, NSISDIR: nsis.dir } });
console.log('  • setup:', path.relative(root, out), (fs.statSync(out).size / 1048576).toFixed(1) + 'MB');
