// 웹 버전(plc-simulator/index.html)을 다시 빌드한 뒤 데스크톱 앱 폴더로 복사합니다.
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const web = path.join(__dirname, '..', 'plc-simulator');
const py = process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'];
let built = false;
for (const exe of py) {
  try { execFileSync(exe, [path.join(web, 'build.py')], { stdio: 'inherit' }); built = true; break; } catch (e) { if (e.code !== 'ENOENT') throw e; }
}
if (!built) console.warn('Python을 찾지 못해 기존 plc-simulator/index.html을 그대로 사용합니다.');
fs.mkdirSync(path.join(__dirname, 'app'), { recursive: true });
fs.copyFileSync(path.join(web, 'index.html'), path.join(__dirname, 'app', 'index.html'));
console.log('app/index.html 준비 완료');
