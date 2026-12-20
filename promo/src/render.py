# PLC 가상 실습 시뮬레이터 홍보 쇼츠 렌더러 (1080x1920, 30fps)
# 오버레이·목업 그래픽은 2배 해상도로 그린 뒤 LANCZOS 축소(슈퍼샘플링), 실제 화면은 2배 녹화본을 축소해 사용
import json, os, sys, math, bisect, subprocess, wave, functools, re
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__)); os.chdir(HERE)
W, H, FPS, SS = 1080, 1920, 30, 2
FD = 'node_modules/pretendard/dist/public/static/'
URL_WEB = 'lee-ddoong.github.io/plc-simulator'
URL_REL = 'github.com/lee-ddoong/plc-simulator/releases'

C = dict(bg0=(6, 11, 24), bg1=(15, 23, 42), cyan=(56, 189, 248), green=(34, 197, 94), yellow=(250, 204, 21),
         white=(241, 245, 249), mute=(148, 163, 184), red=(239, 68, 68), orange=(251, 146, 60), line=(51, 65, 85))

@functools.lru_cache(None)
def F(w, size): return ImageFont.truetype(FD + f'Pretendard-{w}.otf', int(size))

def down(im, size=None):
    """2배로 그린 이미지를 LANCZOS로 축소"""
    size = size or (im.width // SS, im.height // SS)
    return im.resize(size, Image.LANCZOS)

def ease(x): x = min(1, max(0, x)); return x * x * (3 - 2 * x)
def lerp(a, b, t): return a + (b - a) * t

# ───────────── 배경
def make_bg():
    im = Image.new('RGB', (W * SS, H * SS), C['bg0']); d = ImageDraw.Draw(im)
    for y in range(0, H * SS, 4):
        t = y / (H * SS); col = tuple(int(lerp(C['bg0'][i], C['bg1'][i], math.sin(t * math.pi) * .9)) for i in range(3))
        d.rectangle([0, y, W * SS, y + 4], fill=col)
    g = Image.new('RGBA', im.size, (0, 0, 0, 0)); gd = ImageDraw.Draw(g)
    for x in range(0, W * SS, 80): gd.line([x, 0, x, H * SS], fill=(56, 189, 248, 10), width=2)
    for y in range(0, H * SS, 80): gd.line([0, y, W * SS, y], fill=(56, 189, 248, 10), width=2)
    glow = Image.new('RGBA', im.size, (0, 0, 0, 0)); ImageDraw.Draw(glow).ellipse([-400, 300, W * SS + 400, 2900], fill=(56, 189, 248, 26))
    glow = glow.filter(ImageFilter.GaussianBlur(220))
    im = Image.alpha_composite(Image.alpha_composite(im.convert('RGBA'), g), glow)
    return down(im).convert('RGB')

# ───────────── 텍스트 (강조: **단어**)
def rich_parts(s):
    out = []; hi = False
    for i, p in enumerate(re.split(r'\*\*', s)):
        if p: out.append((p, hi))
        hi = not hi
    return out

def text_img(s, font, color=C['white'], hl=C['yellow'], stroke=0, stroke_fill=(0, 0, 0), maxw=None, shadow=True):
    """한 줄 리치 텍스트를 2배로 그려 RGBA 반환(1x)"""
    parts = rich_parts(s)
    f = font
    def width(f): return sum(f.getlength(p) for p, _ in parts)
    if maxw:
        while width(f) > maxw * SS and f.size > 20: f = ImageFont.truetype(f.path, f.size - 4)
    asc, desc = f.getmetrics(); pad = 30 + stroke
    w = int(width(f)) + pad * 2; h = asc + desc + pad * 2
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    if shadow:
        sh = Image.new('RGBA', (w, h), (0, 0, 0, 0)); sd = ImageDraw.Draw(sh); x = pad
        for p, _ in parts: sd.text((x, pad + 8), p, font=f, fill=(0, 0, 0, 200), stroke_width=stroke, stroke_fill=(0, 0, 0, 200)); x += f.getlength(p)
        im = Image.alpha_composite(im, sh.filter(ImageFilter.GaussianBlur(10)))
    d = ImageDraw.Draw(im); x = pad
    for p, h_ in parts:
        d.text((x, pad), p, font=f, fill=hl if h_ else color, stroke_width=stroke, stroke_fill=stroke_fill); x += f.getlength(p)
    return down(im)

def rrect(d, box, r, **kw): d.rounded_rectangle(box, r, **kw)

def chip(s, size=30, fg=C['white'], bg=(15, 23, 42, 235), border=C['cyan'], weight='Bold', padx=26, pady=12):
    f = F(weight, size * SS); tw = f.getlength(s); asc, desc = f.getmetrics()
    w = int(tw + padx * 2 * SS); h = int(asc + desc + pady * 2 * SS)
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    rrect(d, [0, 0, w - 1, h - 1], h // 2, fill=bg, outline=border, width=3 * SS)
    d.text((padx * SS, pady * SS - 2), s, font=f, fill=fg)
    return down(im)

def paste(base, im, x, y, alpha=1.0):
    if alpha <= 0: return
    if alpha < 1:
        im = im.copy(); a = im.getchannel('A').point(lambda v: int(v * alpha)); im.putalpha(a)
    base.alpha_composite(im, (int(x), int(y)))

# ───────────── 녹화 클립
class Clip:
    def __init__(s, name):
        m = json.load(open(f'cap/{name}/meta.json')); s.name = name
        s.ts = [f[0] - m['t0'] for f in m['frames']]; s.fn = [f[1] for f in m['frames']]; s.marks = m['marks']
    @functools.lru_cache(48)
    def img(s, i): return Image.open(f'cap/{s.name}/{s.fn[i]}').convert('RGB')
    def at(s, t):
        i = max(0, min(len(s.ts) - 1, bisect.bisect_right(s.ts, t) - 1)); return s.img(i)
CLIPS = {n: Clip(n) for n in ['pump', 'draw', 'grade', 'missions', 'pid', 'fault', 'full', 'dl']}

@functools.lru_cache(None)
def panel_frame(w, h, r=26, border=C['cyan']):
    """둥근 모서리 마스크 + 테두리/글로우 오버레이 (2배로 그려 축소)"""
    m = Image.new('L', (w * SS, h * SS), 0); rrect(ImageDraw.Draw(m), [0, 0, w * SS - 1, h * SS - 1], r * SS, fill=255)
    mask = m.resize((w, h), Image.LANCZOS)
    pad = 40; o = Image.new('RGBA', ((w + pad * 2) * SS, (h + pad * 2) * SS), (0, 0, 0, 0))
    g = Image.new('RGBA', o.size, (0, 0, 0, 0)); rrect(ImageDraw.Draw(g), [pad * SS, pad * SS, (pad + w) * SS, (pad + h) * SS], r * SS, outline=border + (150,), width=10 * SS)
    o = Image.alpha_composite(o, g.filter(ImageFilter.GaussianBlur(18 * SS)))
    rrect(ImageDraw.Draw(o), [pad * SS, pad * SS, (pad + w) * SS, (pad + h) * SS], r * SS, outline=border + (255,), width=3 * SS)
    return mask, down(o), pad

def footage(clip, src_t, crop, w, h):
    x, y, cw = crop; ch = cw * h / w
    im = CLIPS[clip].at(src_t)
    box = [int(x * 2), int(y * 2), int((x + cw) * 2), int((y + ch) * 2)]
    return im.crop(box).resize((w, h), Image.LANCZOS)

def draw_panel(base, img, x, y, alpha=1.0, border=C['cyan']):
    w, h = img.size; mask, over, pad = panel_frame(w, h, border=border)
    m = mask if alpha >= 1 else mask.point(lambda v: int(v * alpha))
    paste(base, over, x - pad, y - pad, alpha)
    base.paste(img, (int(x), int(y)), m)

# ───────────── 커서·클릭
@functools.lru_cache(None)
def cursor_img(scale=1.0):
    s = int(56 * scale) * SS; im = Image.new('RGBA', (s, s), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    k = s / 24; pts = [(3 * k, 2 * k), (10 * k, 21 * k), (12.6 * k, 13.4 * k), (20 * k, 11 * k)]
    sh = Image.new('RGBA', im.size, (0, 0, 0, 0)); ImageDraw.Draw(sh).polygon([(px + 2 * k, py + 2 * k) for px, py in pts], fill=(0, 0, 0, 160))
    im = Image.alpha_composite(im, sh.filter(ImageFilter.GaussianBlur(4 * SS))); d = ImageDraw.Draw(im)
    d.polygon(pts, fill=(255, 255, 255), outline=(15, 15, 15)); d.line(pts + [pts[0]], fill=(15, 15, 15), width=int(1.4 * k), joint='curve')
    return down(im)

def draw_click(base, x, y, t):
    """t: 클릭 후 경과(초) → 노란 링 확산"""
    if t < 0 or t > .6: return
    p = t / .6; r = int(14 + 60 * p); a = int(255 * (1 - p))
    ov = Image.new('RGBA', ((r + 8) * 2 * SS, (r + 8) * 2 * SS), (0, 0, 0, 0)); c = (r + 8) * SS
    ImageDraw.Draw(ov).ellipse([c - r * SS, c - r * SS, c + r * SS, c + r * SS], outline=C['yellow'] + (a,), width=6 * SS)
    paste(base, down(ov), x - r - 8, y - r - 8)

def draw_cursor(base, path, t, clicks=()):
    """path: [(t, x, y)...] 보간 이동, clicks: 클릭 시각 목록"""
    if not path or t < path[0][0]: return
    for i in range(len(path) - 1):
        if path[i][0] <= t <= path[i + 1][0]:
            q = ease((t - path[i][0]) / max(1e-6, path[i + 1][0] - path[i][0]))
            x, y = lerp(path[i][1], path[i + 1][1], q), lerp(path[i][2], path[i + 1][2], q); break
    else: x, y = path[-1][1], path[-1][2]
    for ct in clicks: draw_click(base, x, y, t - ct)
    pressed = any(0 <= t - ct < .15 for ct in clicks)
    paste(base, cursor_img(.9 if pressed else 1.0), x - 4, y - 3)

# ───────────── 목업 그래픽 (예시 화면)
def mock_card(w, h, title=None, light=False):
    im = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    sh = Image.new('RGBA', im.size, (0, 0, 0, 0)); rrect(ImageDraw.Draw(sh), [20, 30, w * SS - 20, h * SS - 6], 28 * SS, fill=(0, 0, 0, 150))
    im = Image.alpha_composite(im, sh.filter(ImageFilter.GaussianBlur(16))); d = ImageDraw.Draw(im)
    rrect(d, [0, 0, w * SS - 1, h * SS - 20], 26 * SS, fill=(248, 250, 252) if light else (17, 24, 39), outline=(71, 85, 105), width=2 * SS)
    return im, d

def desc_card(hi):
    """접속 방법 카드 — hi: 강조할 항목(1: 프로필 링크, 2: 주소 입력) 또는 0"""
    w, h = 960, 560; im, d = mock_card(w, h); S = SS
    d.text((44 * S, 34 * S), '접속 방법  ·  설치 없이 무료', font=F('Bold', 30 * S), fill=C['mute'])
    d.line([44 * S, 92 * S, (w - 44) * S, 92 * S], fill=(51, 65, 85), width=2 * S)
    rows = [('1', '채널 프로필의 링크 누르기', '고정 댓글에도 같은 주소', C['green'], False),
            ('2', '브라우저에 주소 입력', URL_WEB, C['cyan'], True)]
    y = 118
    for i, (n, label, sub, col, url) in enumerate(rows):
        if hi == i + 1: rrect(d, [26 * S, (y - 12) * S, (w - 26) * S, (y + 190) * S], 20 * S, fill=(30, 41, 59), outline=C['yellow'], width=4 * S)
        rrect(d, [48 * S, y * S, 100 * S, (y + 52) * S], 14 * S, fill=col)
        d.text((74 * S, (y + 26) * S), n, font=F('ExtraBold', 34 * S), fill=(10, 15, 30), anchor='mm')
        d.text((122 * S, (y + 2) * S), label, font=F('Bold', 38 * S), fill=C['white'])
        if url:
            rrect(d, [122 * S, (y + 66) * S, (w - 48) * S, (y + 140) * S], 37 * S, fill=(15, 23, 42), outline=C['cyan'], width=3 * S)
            d.text((156 * S, (y + 103) * S), sub, font=F('Bold', 37 * S), fill=(147, 197, 253), anchor='lm')
        else:
            d.text((122 * S, (y + 74) * S), sub, font=F('Medium', 30 * S), fill=C['mute'])
        y += 216
    return down(im)

def browser(content, url):
    """브라우저 창 프레임 + 내용(1000x594)"""
    cw, chh = content.size; bar = 74; w, h = cw, chh + bar
    im = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0)); d = ImageDraw.Draw(im); S = SS
    rrect(d, [0, 0, w * S - 1, h * S - 1], 22 * S, fill=(30, 41, 59))
    for i, col in enumerate([(239, 68, 68), (250, 204, 21), (34, 197, 94)]):
        d.ellipse([(26 + i * 30) * S, 26 * S, (44 + i * 30) * S, 44 * S], fill=col)
    rrect(d, [130 * S, 14 * S, (w - 30) * S, 58 * S], 22 * S, fill=(15, 23, 42), outline=(71, 85, 105), width=2 * S)
    # 자물쇠 아이콘
    d.rounded_rectangle([152 * S, 33 * S, 168 * S, 47 * S], 3 * S, fill=C['green'])
    d.arc([154 * S, 24 * S, 166 * S, 40 * S], 180, 360, fill=C['green'], width=3 * S)
    d.text((182 * S, 36 * S), url, font=F('SemiBold', 25 * S), fill=C['white'], anchor='lm')
    frame = down(im)
    m = Image.new('L', (w * S, h * S), 0); rrect(ImageDraw.Draw(m), [0, 0, w * S - 1, h * S - 1], 22 * S, fill=255)
    frame.paste(content, (0, bar), m.resize((w, h), Image.LANCZOS).crop((0, bar, w, h)))
    return frame

def releases_card(hi):
    w, h = 960, 640; im, d = mock_card(w, h); S = SS
    d.text((44 * S, 34 * S), 'plc-simulator  ·  Releases', font=F('Bold', 34 * S), fill=C['white'])
    d.text((44 * S, 100 * S), 'PLC 가상 실습 시뮬레이터 v1.0.0', font=F('ExtraBold', 40 * S), fill=C['white'])
    rrect(d, [(w - 190) * S, 100 * S, (w - 44) * S, 148 * S], 24 * S, outline=C['green'], width=3 * S)
    d.text(((w - 117) * S, 124 * S), 'Latest', font=F('Bold', 28 * S), fill=C['green'], anchor='mm')
    d.text((44 * S, 186 * S), 'Assets', font=F('Bold', 30 * S), fill=C['mute'])
    rows = [('PLC-Simulator-1.0.0-Setup.exe', '94 MB', '설치형'), ('PLC-Simulator-1.0.0-portable.exe', '89 MB', '설치 없이'), ('PLC-Simulator-1.0.0-win-x64.zip', '126 MB', '압축 해제')]
    y = 236
    for i, (n, sz, tag) in enumerate(rows):
        on = hi and i == 0
        rrect(d, [30 * S, y * S, (w - 30) * S, (y + 112) * S], 16 * S, fill=(30, 41, 59) if on else (24, 33, 50), outline=C['yellow'] if on else (51, 65, 85), width=(4 if on else 2) * S)
        # 다운로드 아이콘(박스+화살표)
        cx, cy = 74, y + 56
        d.line([cx * S, (cy - 20) * S, cx * S, (cy + 8) * S], fill=C['cyan'], width=5 * S)
        d.polygon([((cx - 13) * S, (cy - 2) * S), ((cx + 13) * S, (cy - 2) * S), (cx * S, (cy + 14) * S)], fill=C['cyan'])
        d.line([(cx - 18) * S, (cy + 20) * S, (cx + 18) * S, (cy + 20) * S], fill=C['cyan'], width=5 * S)
        d.text((112 * S, (y + 22) * S), n, font=F('Bold', 31 * S), fill=(147, 197, 253) if on else (191, 219, 254))
        d.text((112 * S, (y + 66) * S), f'{tag} · {sz}', font=F('Medium', 25 * S), fill=C['mute'])
        y += 128
    return down(im)

def smartscreen(stage):
    """Windows SmartScreen 경고 예시 — stage 0: 추가 정보 전, 1: 실행 버튼 노출"""
    w, h = 960, 640; S = SS
    im = Image.new('RGBA', (w * S, h * S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    rrect(d, [0, 0, w * S - 1, h * S - 1], 14 * S, fill=(0, 90, 158))
    d.text((52 * S, 54 * S), 'Windows의 PC 보호', font=F('Bold', 50 * S), fill=(255, 255, 255))
    body = ['Microsoft Defender SmartScreen에서 인식할 수 없는', '앱의 시작을 차단했습니다.']
    for i, s in enumerate(body): d.text((52 * S, (150 + i * 44) * S), s, font=F('Regular', 30 * S), fill=(230, 240, 250))
    if stage == 0:
        d.text((52 * S, 262 * S), '추가 정보', font=F('Bold', 32 * S), fill=(255, 255, 255))
        d.line([52 * S, 304 * S, 186 * S, 304 * S], fill=(255, 255, 255), width=2 * S)
    else:
        d.text((52 * S, 262 * S), '앱:  PLC-Simulator-1.0.0-Setup.exe', font=F('Regular', 28 * S), fill=(230, 240, 250))
        d.text((52 * S, 306 * S), '게시자:  알 수 없는 게시자', font=F('Regular', 28 * S), fill=(230, 240, 250))
    by = h - 130
    if stage == 1:
        rrect(d, [(w - 470) * S, by * S, (w - 270) * S, (by + 70) * S], 4 * S, outline=(255, 255, 255), width=3 * S)
        d.text(((w - 370) * S, (by + 35) * S), '실행', font=F('Bold', 32 * S), fill=(255, 255, 255), anchor='mm')
    rrect(d, [(w - 250) * S, by * S, (w - 50) * S, (by + 70) * S], 4 * S, fill=(225, 230, 235))
    d.text(((w - 150) * S, (by + 35) * S), '실행 안 함', font=F('Bold', 30 * S), fill=(20, 20, 20), anchor='mm')
    return down(im)

def wizard():
    w, h = 960, 620; im, d = mock_card(w, h, light=True); S = SS
    rrect(d, [0, 0, w * S - 1, 120 * S], 26 * S, fill=(15, 23, 42)); d.rectangle([0, 80 * S, w * S, 120 * S], fill=(15, 23, 42))
    d.text((44 * S, 60 * S), 'PLC 가상 실습 시뮬레이터 설치', font=F('Bold', 36 * S), fill=C['white'], anchor='lm')
    d.text((44 * S, 170 * S), '설치가 완료되었습니다', font=F('ExtraBold', 46 * S), fill=(15, 23, 42))
    for i, s in enumerate(['시작 메뉴·바탕 화면 바로 가기 생성', '관리자 권한 없이 현재 사용자에 설치']):
        y = 258 + i * 56; d.ellipse([46 * S, (y + 4) * S, 78 * S, (y + 36) * S], fill=C['green'])
        d.line([(54) * S, (y + 21) * S, 60 * S, (y + 28) * S, 71 * S, (y + 12) * S], fill=(255, 255, 255), width=4 * S)
        d.text((96 * S, y * S), s, font=F('SemiBold', 32 * S), fill=(30, 41, 59))
    rrect(d, [46 * S, 400 * S, (w - 46) * S, 430 * S], 15 * S, fill=(226, 232, 240)); rrect(d, [46 * S, 400 * S, (w - 46) * S, 430 * S], 15 * S, fill=C['green'])
    rrect(d, [(w - 250) * S, (h - 140) * S, (w - 46) * S, (h - 66) * S], 12 * S, fill=(14, 116, 144))
    d.text(((w - 148) * S, (h - 103) * S), '마침', font=F('Bold', 34 * S), fill=(255, 255, 255), anchor='mm')
    d.rectangle([48 * S, (h - 124) * S, 82 * S, (h - 90) * S], outline=(14, 116, 144), width=3 * S, fill=(14, 116, 144))
    d.line([54 * S, (h - 108) * S, 63 * S, (h - 98) * S, 77 * S, (h - 118) * S], fill=(255, 255, 255), width=4 * S)
    d.text((98 * S, (h - 108) * S), '시뮬레이터 실행', font=F('SemiBold', 30 * S), fill=(30, 41, 59), anchor='lm')
    return down(im)

# ───────────── 대본·타임라인
SCRIPT = {s['id']: s for s in json.load(open('script.json'))}
def words(sid):
    """SRT 단어 경계 (앞 무음 제거만큼 보정)"""
    blocks = open(f'vo/{sid}.srt').read().strip().split('\n\n'); out = []
    def ts(x): h, m, r = x.split(':'); s, ms = r.split(','); return int(h) * 3600 + int(m) * 60 + int(s) + int(ms) / 1000
    for b in blocks:
        l = b.split('\n'); a, z = l[1].split(' --> '); out.append([l[2], ts(a), ts(z)])
    off = out[0][1]
    for w_ in out: w_[1] -= off; w_[2] -= off
    return out
def wt(sid, word, k=0, end=False):
    ws = [w_ for w_ in words(sid) if w_[0].startswith(word)]
    return ws[k][2 if end else 1]

LEAD, GAP = 0.15, 0.30
EXTRA = {'s5': .7, 's10': 1.1, 's11': .9}
HEAD = {
    's1': '장비 없이 **PLC 실습?**', 's2': '**브라우저**만 있으면 OK', 's3': '① 래더 **작성**', 's4': '② **RUN** → 실시간 공정',
    's5': '③ **자동 채점**', 's6': '④ **PID** 제어 트렌드', 's7': '⑤ **고장 진단** 훈련', 's8': '미션 **19개** · 5단계',
    's9': '사용법 ① **브라우저**', 's10': '사용법 ② **설치판**', 's11': '주소는 **프로필·고정 댓글**'}
KEY = {'s1': ['장비', 'PLC'], 's2': ['브라우저', '무료', '끝에'], 's3': ['XGK', '래더', '단축키로'], 's4': ['RUN', '실시간으로'],
       's5': ['자동으로', '채점돼요'], 's6': ['PID', '트렌드로'], 's7': ['고장을', '트립과', '알람을'], 's8': ['단계별', '열아홉'],
       's9': ['프로필', '주소로', '미션', '래더', 'RUN', '자동'], 's10': ['설치판', 'Setup', '추가', '정보', '실행을'], 's11': ['프로필과', '고정', '장비', 'PLC']}
SEG = []; t = LEAD
for sid in [f's{i}' for i in range(1, 12)]:
    d = SCRIPT[sid]['dur'] + GAP + EXTRA.get(sid, 0)
    SEG.append(dict(id=sid, t0=t, dur=d, vo=t)); t += d
TOTAL = t + 0.1

def captions(sid):
    """단어를 묶어 자막 조각 생성: (시작, 끝, 텍스트)"""
    ws = words(sid); toks = SCRIPT[sid]['n'].split(); chunks = []; cur = []; L = 0
    if len(toks) == len(ws):
        for w_, tk in zip(ws, toks): w_[0] = tk.rstrip('.')
    for w_, tk in zip(ws, toks if len(toks) == len(ws) else [w_[0] for w_ in ws]):
        cur.append(w_); L += len(w_[0])
        if L >= 11 or tk[-1] in '.?!' or (tk[-1] == ',' and L >= 6) or w_ is ws[-1]: chunks.append(cur); cur = []; L = 0
    out = []
    for i, ch in enumerate(chunks):
        a = ch[0][1]; z = chunks[i + 1][0][1] if i + 1 < len(chunks) else 99
        out.append((a, z, ' '.join(f'**{w_[0]}**' if any(w_[0].startswith(k) for k in KEY.get(sid, [])) else w_[0] for w_ in ch)))
    return out

@functools.lru_cache(None)
def cap_img(s): return text_img(s, F('ExtraBold', 64 * SS), stroke=7 * SS, stroke_fill=(2, 6, 23), maxw=840)
@functools.lru_cache(None)
def head_img(s): return text_img(s, F('Black', 86 * SS), stroke=4 * SS, stroke_fill=(2, 6, 23), hl=C['cyan'], maxw=1010)
BRAND = chip('PLC 가상 실습 시뮬레이터  ·  무료 · 설치 없이', 27, border=C['green'])
NOTE = chip('비공식 교육용 · XGK 스타일 · LS ELECTRIC과 무관', 23, fg=C['mute'], border=(71, 85, 105), weight='SemiBold')
EXAMPLE = chip('예시 화면', 22, fg=C['mute'], border=(71, 85, 105), weight='SemiBold', padx=18, pady=8)

def ff_chip(x):
    """빨리감기 배속 칩 (삼각형 2개 + 배속)"""
    im = chip(f'      {x}배속', 26, border=C['yellow']); im = im.copy(); d = ImageDraw.Draw(im)
    cy = im.height / 2
    for k in (0, 1):
        x0 = 22 + k * 16; d.polygon([(x0, cy - 10), (x0, cy + 10), (x0 + 15, cy)], fill=C['yellow'])
    return im
FF = {k: ff_chip(k) for k in (2, 3, 4)}

PX, PY, PW = 40, 330, 1000   # 실제 화면 패널 기본 위치

# 세그먼트별 화면 정의: 패널 목록 [clip, src0, src1, crop0, crop1, (x,y,w,h)]
def seg_panels(sid):
    P = []
    if sid == 's1': P = [('pump', 5.0, 8.6, (1150, 52, 450), (1180, 80, 400), (PX, PY, PW, 960))]
    if sid == 's3': P = [('draw', 1.3, 10.7, (300, 150, 470), (300, 150, 440), (PX, PY + 120, PW, 520))]
    if sid == 's4': P = [('pump', 1.6, 12.2, (1158, 52, 440), (1170, 60, 420), (PX, PY + 290, PW, 680)),
                         ('pump', 1.6, 12.2, (296, 462, 800), (296, 462, 800), (PX, PY + 20, PW, 208))]
    if sid == 's5': P = [('grade', 6.5, 9.9, (252, 276, 560), (252, 276, 470), (PX, PY, PW, 640))]
    if sid == 's6': P = [('pid', 2.2, 14.1, (1160, 92, 430), (1160, 92, 430), (PX, PY, PW, 500)),
                         ('pid', 2.2, 14.1, (290, 676, 600), (690, 676, 600), (PX, PY + 530, PW, 440))]
    if sid == 's7': P = [('fault', 3.2, 7.1, (1158, 52, 440), (1158, 52, 440), (PX, PY, PW, 520)),
                         ('fault', 3.2, 7.1, (288, 636, 620), (288, 636, 620), (PX, PY + 550, PW, 420))]
    if sid == 's8': P = [('missions', 1.2, 8.1, (250, 44, 1100), (250, 44, 1100), (PX, PY, PW, 780))]
    return P

def render_frame(T, bg):
    base = bg.convert('RGBA'); seg = None
    for s in SEG:
        if s['t0'] <= T < s['t0'] + s['dur']: seg = s
    if seg is None: seg = SEG[0] if T < SEG[0]['t0'] else SEG[-1]
    sid = seg['id']; lt = max(0.0, T - seg['t0']); D = seg['dur']; p = lt / D
    fade = 1.0 if sid == 's1' else ease(lt / 0.18)
    # 상단 브랜드 + 헤드라인
    paste(base, BRAND, (W - BRAND.width) / 2, 70)
    hi = head_img(HEAD[sid]); paste(base, hi, (W - hi.width) / 2, 150 + (1 - fade) * 24, fade)
    # 패널
    for i, (cl, a, b, c0, c1, (x, y, w, h)) in enumerate(seg_panels(sid)):
        q = ease(p); crop = tuple(lerp(c0[k], c1[k], q) for k in range(3))
        img = footage(cl, lerp(a, b, p), crop, w, h)
        draw_panel(base, img, x, y + (1 - fade) * 30, fade)
        speed = (b - a) / D
        if i == 0 and speed > 1.6: fc = FF[min(4, round(speed))]; paste(base, fc, x + w - fc.width - 16, y + 16, fade)
    if sid == 's2':
        full = footage('pump', lerp(9.0, 12.9, p), (0, 0, 1600), 1000, 594)
        bw = browser(full, URL_WEB); s_ = lerp(1.08, 1.0, ease(p * 1.6))
        bw2 = bw.resize((int(bw.width * s_), int(bw.height * s_)), Image.LANCZOS)
        paste(base, bw2, (W - bw2.width) / 2, 520 - (bw2.height - bw.height) / 2, fade)
    if sid == 's9': render_s9(base, lt)
    if sid == 's10': render_s10(base, lt)
    if sid == 's11': render_s11(base, lt, D)
    if sid == 's5' and lt > 0.9:
        q = ease((lt - .9) / .35); st = stamp_img(); s_ = lerp(1.6, 1.0, q)
        st2 = st.resize((int(st.width * s_), int(st.height * s_)), Image.LANCZOS)
        paste(base, st2, 690 - st2.width / 2, 1060 - st2.height / 2, q)
    # 자막
    for a, z, s in captions(sid):
        if a <= lt < z:
            ci = cap_img(s); paste(base, ci, 520 - ci.width / 2, 1400, min(1, (lt - a) / .08 + .4))
    return base.convert('RGB')

@functools.lru_cache(None)
def stamp_img():
    s = 300 * SS; im = Image.new('RGBA', (s, s), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.ellipse([10 * SS, 10 * SS, s - 10 * SS, s - 10 * SS], outline=C['red'], width=12 * SS)
    d.ellipse([34 * SS, 34 * SS, s - 34 * SS, s - 34 * SS], outline=C['red'], width=4 * SS)
    d.text((s / 2, s / 2 - 16 * SS), '100', font=F('Black', 110 * SS), fill=C['red'], anchor='mm')
    d.text((s / 2, s / 2 + 66 * SS), '점', font=F('Black', 46 * SS), fill=C['red'], anchor='mm')
    return down(im.rotate(-12, resample=Image.BICUBIC))

# ── s9: 설명란 첫 링크 → 브라우저 → 4단계
S9_STEPS = [('미션 선택', 'missions', 2.0, 5.0), ('래더 작성', 'draw', 3.0, 9.5), ('RUN', 'pump', 4.6, 10.0), ('자동 평가', 'grade', 6.5, 9.9)]
def render_s9(base, lt):
    tl = wt('s9', '프로필'); t2 = wt('s9', '화면의'); t_open = wt('s9', '열려요')
    st = [wt('s9', '미션'), wt('s9', '래더'), wt('s9', 'RUN'), wt('s9', '자동')]
    if lt < t_open:
        card = desc_card(2 if lt > t2 - .1 else 1 if lt > tl - .2 else 0); a = ease(lt / .25)
        paste(base, card, (W - card.width) / 2, 470 + (1 - a) * 30, a)
        draw_cursor(base, [(0.4, 760, 1120), (tl + .1, 420, 470 + 140), (t2, 420, 470 + 140), (t2 + .4, 600, 470 + 118 + 216 + 103)], lt, clicks=[tl + .3])
        return
    lt2 = lt - t_open; idx = max([i for i in range(4) if lt >= st[i]] or [-1])
    name, cl, a, b = S9_STEPS[max(0, idx)]
    seg_t = lt - (st[idx] if idx >= 0 else t_open); dur = ((st[idx + 1] if idx + 1 < 4 else 99) - (st[idx] if idx >= 0 else t_open))
    src = lerp(a, b, min(1, seg_t / max(.5, min(dur, 2.4)))) if idx >= 0 else 1.0
    clip = cl if idx >= 0 else 'full'
    full = footage(clip, src, (0, 0, 1600), 1000, 594)
    bw = browser(full, URL_WEB); s_ = lerp(.92, 1, ease(lt2 / .3))
    bw2 = bw.resize((int(bw.width * s_), int(bw.height * s_)), Image.LANCZOS)
    paste(base, bw2, (W - bw2.width) / 2, 420 + (bw.height - bw2.height) / 2, ease(lt2 / .2))
    # 단계 칩 4개 (2x2)
    for i, (n, *_r) in enumerate(S9_STEPS):
        on = lt >= st[i]; cur = i == idx
        c = step_chip(i + 1, n, on, cur); x = 60 + (i % 2) * 490; y = 1130 + (i // 2) * 118
        paste(base, c, x, y, 1 if on else .45)

@functools.lru_cache(None)
def step_chip(n, label, on, cur):
    w, h = 470, 100; S = SS; im = Image.new('RGBA', (w * S, h * S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    rrect(d, [0, 0, w * S - 1, h * S - 1], 24 * S, fill=(30, 41, 59, 240) if on else (15, 23, 42, 220), outline=C['yellow'] if cur else (C['cyan'] if on else (71, 85, 105)), width=(5 if cur else 3) * S)
    d.ellipse([18 * S, 18 * S, 82 * S, 82 * S], fill=C['cyan'] if on else (51, 65, 85))
    d.text((50 * S, 50 * S), str(n), font=F('Black', 38 * S), fill=(8, 15, 30), anchor='mm')
    d.text((104 * S, 50 * S), label, font=F('ExtraBold', 42 * S), fill=C['white'] if on else C['mute'], anchor='lm')
    return down(im)

# ── s10: 두 번째 링크 → Releases(Setup.exe) → SmartScreen(추가 정보 → 실행) → 설치 완료
def render_s10(base, lt):
    tb = wt('s10', '설치판'); tset = wt('s10', 'Setup'); twarn = wt('s10', '경고'); tmore = wt('s10', '추가'); trun = wt('s10', '실행을'); tend = SCRIPT['s10']['dur'] + .05
    cx = (W - 960) / 2; y0 = 470
    if lt < tset - .1:
        # 실제 녹화: 커서가 상단 [설치판] 버튼을 누르는 장면 (클릭 시점을 '설치판' 단어에 맞춤)
        ck = CLIPS['dl'].marks['click']; src = ck + (lt - (tb + .25))
        img = footage('dl', max(0, src), (980, 0, 620), 1000, 560)
        draw_panel(base, img, PX, y0 - 40, ease(lt / .2))
    elif lt < twarn - .1:
        a = ease((lt - tset + .1) / .25); card = releases_card(lt > tset + .3); paste(base, card, cx, y0 + (1 - a) * 30, a)
        paste(base, EXAMPLE, cx + 960 - EXAMPLE.width - 10, y0 - 56, a)
        draw_cursor(base, [(tset, 800, 1100), (tset + .7, 420, y0 + 236 + 40)], lt, clicks=[tset + .85])
    elif lt < tend:
        a = ease((lt - twarn + .1) / .25); stage = 1 if lt > tmore + .55 else 0
        card = smartscreen(stage); paste(base, card, cx, y0 + (1 - a) * 30, a)
        paste(base, EXAMPLE, cx + 960 - EXAMPLE.width - 10, y0 - 56, a)
        draw_cursor(base, [(twarn, 700, 1150), (tmore + .15, cx + 120, y0 + 290), (trun - .05, cx + 120, y0 + 290), (trun + .35, cx + 590, y0 + 545)], lt, clicks=[tmore + .3, trun + .5])
    else:
        a = ease((lt - tend) / .25); card = wizard(); paste(base, card, cx, y0 + (1 - a) * 30, a)
        paste(base, EXAMPLE, cx + 960 - EXAMPLE.width - 10, y0 - 56, a)
    st = 0 if lt < tset - .1 else 1 if lt < twarn - .1 else 2 if lt < tend else 3
    labels = ['설치판 버튼', 'Setup.exe', '추가 정보→실행', '설치 완료']
    x = 60
    for i, l in enumerate(labels):
        c = chip(l, 24, fg=C['white'] if i <= st else C['mute'], border=C['yellow'] if i == st else ((C['cyan']) if i < st else (71, 85, 105)), weight='Bold', padx=16, pady=9)
        paste(base, c, x, 1200, 1 if i <= st else .5); x += c.width + 14

# ── s11: 마무리 (루프 엔딩 → 첫 장면 '장비 없이 PLC 실습?')
def render_s11(base, lt, D):
    img = footage('pump', lerp(5.5, 9.0, lt / D), (1150, 52, 450), 1000, 520)
    draw_panel(base, img, PX, PY, ease(lt / .2))
    card = desc_card(0); s_ = .82; c2 = card.resize((int(card.width * s_), int(card.height * s_)), Image.LANCZOS)
    paste(base, c2, (W - c2.width) / 2, 890, ease((lt - .3) / .3))
    paste(base, NOTE, (W - NOTE.width) / 2, 1560, ease((lt - .5) / .3))

# ───────────── 오디오
def build_audio(path):
    sr = 48000; n = int(TOTAL * sr); buf = np.zeros(n, np.float32)
    for s in SEG:
        with wave.open(f"vo/{s['id']}.wav") as w_:
            a = np.frombuffer(w_.readframes(w_.getnframes()), np.int16).astype(np.float32) / 32768
        i = int(s['vo'] * sr); buf[i:i + len(a)] += a[:n - i]
    # 클릭 효과음 (짧은 틱)
    def tick(t, f=2400):
        i = int(t * sr); L = int(.04 * sr); env = np.exp(-np.linspace(0, 9, L)); x = np.sin(2 * np.pi * f * np.arange(L) / sr) * env * .18
        buf[i:i + L] += x[:max(0, n - i)]
    st = {s['id']: s['t0'] for s in SEG}
    tick(st['s9'] + wt('s9', '프로필') + .3); tick(st['s10'] + wt('s10', '설치판') + .25); tick(st['s10'] + wt('s10', 'Setup') + .85)
    tick(st['s10'] + wt('s10', '추가') + .3); tick(st['s10'] + wt('s10', '실행을') + .5)
    pk = np.max(np.abs(buf)); buf = buf / pk * .89
    with wave.open(path, 'wb') as w_:
        w_.setnchannels(1); w_.setsampwidth(2); w_.setframerate(sr); w_.writeframes((buf * 32767).astype(np.int16).tobytes())

if __name__ == '__main__':
    bg = make_bg()
    if len(sys.argv) > 1 and sys.argv[1] == 'stills':
        os.makedirs('stills', exist_ok=True)
        for s in SEG:
            for k, f in enumerate(json.loads(sys.argv[2]) if len(sys.argv) > 2 else [.55]):
                render_frame(s['t0'] + s['dur'] * f, bg).save(f"stills/{s['id']}_{k}.png")
        print('total', round(TOTAL, 2)); sys.exit()
    build_audio('audio.wav')
    out = sys.argv[1] if len(sys.argv) > 1 else 'shorts.mp4'
    N = int(TOTAL * FPS)
    ff = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                           '-i', 'audio.wav', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
                           '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest', '-movflags', '+faststart', out], stdin=subprocess.PIPE)
    for i in range(N):
        ff.stdin.write(render_frame(i / FPS, bg).tobytes())
        if i % 150 == 0: print(f'{i}/{N}', flush=True)
    ff.stdin.close(); ff.wait(); print('done', out, round(TOTAL, 2))
