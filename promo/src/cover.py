# 쇼츠 표지(1080x1920): 큰 훅 문구 + 실제 화면
import render as R
from PIL import Image
bg = R.make_bg(); base = bg.convert('RGBA')
R.paste(base, R.BRAND, (R.W - R.BRAND.width) / 2, 90)
for i, (t, sz, y) in enumerate([('장비 없이', 120, 170), ('**PLC 실습**', 150, 320)]):
    im = R.text_img(t, R.F('Black', sz * R.SS), stroke=6 * R.SS, stroke_fill=(2, 6, 23), hl=R.C['cyan'], maxw=1000)
    R.paste(base, im, (R.W - im.width) / 2, y)
img = R.footage('pump', 9.5, (1150, 52, 450), 1000, 824); R.draw_panel(base, img, 40, 580)
for j, t in enumerate(['무료 · 설치 없이 · 브라우저', '래더 작성 → RUN → 자동 채점']):
    c = R.chip(t, 40, border=R.C['yellow'] if j == 0 else R.C['cyan'], padx=30, pady=14); R.paste(base, c, (R.W - c.width) / 2, 1470 + j * 110)
base.convert('RGB').save('cover.png'); print('cover ok')
