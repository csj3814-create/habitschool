# 업데이트 노트 v634 인스타 캐러셀 1080x1350 (밤하늘 남색 + 하늘색). 캡처는 12-08 PC 크롬, 운영자 본인 계정 명상 화면.
import os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
CAP = os.path.join(HERE, '..', 'captures'); ROOT = os.path.join(HERE, '..', '..', '..', '..')
W, H = 1080, 1350
BG, INK, ACC, SUB, BOX = (14, 20, 30), (244, 247, 252), (140, 196, 235), (160, 178, 200), (30, 42, 58)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 4
def fit(d, t, p, s, maxw):
    while d.textlength(t, font=f(p, s)) > maxw: s -= 2
    return f(p, s)
def center(d, y, t, font, fill):
    w = d.textlength(t, font=font); d.text(((W - w) / 2, y), t, font=font, fill=fill)
def footer(d, n): center(d, 1270, f'해빛스쿨 업데이트 v634  ·  {n}/{TOTAL}', f(R, 32), SUB)
def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    o = Image.new('RGBA', img.size); o.paste(img, (0, 0), m); return o
def card1():
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=(int(10 + 14 * t), int(14 + 20 * t), int(24 + 30 * t)))
    ic = Image.open(os.path.join(ROOT, 'icons', 'app-icon-512.png')).convert('RGBA').resize((220, 220))
    im.paste(ic, ((W - 220) // 2, 170), ic)
    center(d, 500, '눈 감고 명상할 때,', f(B, 80), INK)
    center(d, 610, '들이쉴 차례인지', f(B, 80), ACC)
    center(d, 720, '어떻게 알까요?', f(B, 80), ACC)
    center(d, 900, '안드로이드에서는 진동이 알려 드려요', f(R, 44), SUB)
    center(d, 970, '들이쉼에 한 번, 내쉼에 두 번', f(R, 44), SUB)
    footer(d, 1); return im
def textcard(n, l1, l2, lines):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 230, l1, fit(d, l1, B, 72, 980), INK); center(d, 330, l2, fit(d, l2, B, 72, 980), ACC)
    for i, t in enumerate(lines):
        y = 540 + i * 140
        d.rounded_rectangle([90, y, 990, y + 108], 54, fill=BOX)
        fo = fit(d, t, R, 44, 840); center(d, y + 26 + (44 - fo.size) // 2, t, fo, INK)
    footer(d, n); return im
def capcard(n, title, sub, path, crop=None):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 130, title, fit(d, title, B, 62, 980), INK); center(d, 230, sub, fit(d, sub, R, 40, 980), ACC)
    cap = Image.open(path).convert('RGB')
    if crop: cap = cap.crop(crop)
    maxw, maxh = 940, 900
    s = min(maxw / cap.width, maxh / cap.height); cap = cap.resize((int(cap.width * s), int(cap.height * s)), Image.LANCZOS)
    x, y = (W - cap.width) // 2, 330 + (maxh - cap.height) // 2
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc); footer(d, n); return im
card1().save(os.path.join(HERE, '1.jpg'), quality=92)
capcard(2, '시작하면 5초 동안 자리를 잡아요', '편하게 앉아 어깨 힘을 빼고 나서 첫 들이쉼', os.path.join(CAP, 'C2_prep.png'), (180, 50, 762, 905)).save(os.path.join(HERE, '2.jpg'), quality=92)
capcard(3, '원 하나만 따라 숨 쉬세요', '들이쉴 때 커지고 내쉴 때 작아져요', os.path.join(CAP, 'C3_breath_circle.png'), (180, 50, 762, 905)).save(os.path.join(HERE, '3.jpg'), quality=92)
textcard(4, '고를 수 있는', '명상 네 가지, 모두 5분', ['복식호흡 · 4초 들이쉼, 6초 내쉼', '4-7-8 호흡 · 4초, 7초 멈춤, 8초', '박스호흡 · 4초씩 네 단계', '짧은 마음챙김 · 영상과 함께']).save(os.path.join(HERE, '4.jpg'), quality=92)
