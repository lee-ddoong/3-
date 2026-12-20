#!/usr/bin/env python3
"""src/ 의 파일들을 하나의 index.html 로 묶습니다.  사용: python3 build.py"""
import re, pathlib
root = pathlib.Path(__file__).parent
src = root / 'src'
css = (src / 'style.css').read_text(encoding='utf-8')
js = '\n'.join(
    re.sub(r'^if \(typeof module !== .undefined.\).*$', '', (src / f).read_text(encoding='utf-8'), flags=re.M)
    for f in ['engine.js', 'plants.js', 'missions.js', 'ui.js'])
assert '</script' not in js.lower()
html = (src / 'template.html').read_text(encoding='utf-8')
html = html.replace('/*__CSS__*/', css).replace('/*__JS__*/', js)
(root / 'index.html').write_text(html, encoding='utf-8')
print('index.html', len(html), 'bytes')
