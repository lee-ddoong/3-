// Linux에서 크로스 빌드할 때 wine 없이 exe에 아이콘·버전 정보를 넣습니다 (순수 JS resedit 사용).
const fs = require('fs'), path = require('path');
exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit');
  const R = ResEdit.default || ResEdit;
  const exeName = ctx.packager.appInfo.productFilename + '.exe';
  const exePath = path.join(ctx.appOutDir, exeName);
  const exe = R.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = R.NtExecutableResource.from(exe);
  const ico = R.Data.IconFile.from(fs.readFileSync(path.join(__dirname, 'build', 'icon.ico')));
  const groups = R.Resource.IconGroupEntry.fromEntries(res.entries);
  const gid = groups.length ? groups[0].id : 1, lang = groups.length ? groups[0].lang : 1033;
  R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, lang, ico.icons.map(i => i.data));
  const vi = R.Resource.VersionInfo.fromEntries(res.entries)[0];
  if (vi) {
    const v = ctx.packager.appInfo.version.split('.').map(Number);
    vi.setFileVersion(v[0], v[1], v[2], 0); vi.setProductVersion(v[0], v[1], v[2], 0);
    const l = vi.getAllLanguagesForStringValues()[0] || { lang: 1033, codepage: 1200 };
    vi.setStringValues(l, {
      FileDescription: 'PLC 가상 실습 시뮬레이터', ProductName: 'PLC 가상 실습 시뮬레이터',
      CompanyName: 'PLC Simulator (교육용)', LegalCopyright: '교육용 비공식 시뮬레이터',
      OriginalFilename: exeName, InternalName: 'PLC-Simulator'
    });
    vi.outputToResourceEntries(res.entries);
  }
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  console.log('  • resedit: 아이콘/버전 정보 적용', exeName);
};
