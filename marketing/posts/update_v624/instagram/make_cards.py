# 업데이트 노트 v624 인스타 캐러셀 1080x1350 (밤하늘 남보라 + 연보라). 캡처는 11-30 웹 갤러리 운영자 본인 게시물.
import os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
CAP = os.path.join(HERE, '..', 'captures'); ROOT = os.path.join(HERE, '..', '..', '..', '..')
W, H = 1080, 1350
BG, INK, ACC, SUB, BOX = (28, 26, 60), (246, 246, 252), (190, 170, 255), (170, 170, 210), (48, 44, 96)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 5
def fit(d, t, p, s, maxw):
    while d.textlength(t, font=f(p, s)) > maxw: s -= 2
    return f(p, s)
def center(d, y, t, font, fill):
    w = d.textlength(t, font=font); d.text(((W - w) / 2, y), t, font=font, fill=fill)
def footer(d, n): center(d, 1270, f'해빛스쿨 업데이트 v624  ·  {n}/{TOTAL}', f(R, 32), SUB)
def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    o = Image.new('RGBA', img.size); o.paste(img, (0, 0), m); return o
def card1():
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=(int(20 + 16 * t), int(18 + 14 * t), int(48 + 30 * t)))
    ic = Image.open(os.path.join(ROOT, 'icons', 'app-icon-512.png')).convert('RGBA').resize((240, 240))
    im.paste(ic, ((W - 240) // 2, 190), ic)
    center(d, 540, '깊은 잠 25%면', f(B, 88), INK)
    center(d, 660, '부족한 걸까요?', f(B, 88), ACC)
    center(d, 840, '성인 기준은 대략 13~23%예요', f(R, 46), SUB)
    center(d, 910, '해빛스쿨 수면 분석도 이 기준으로 고쳤어요', f(R, 40), SUB)
    footer(d, 1); return im
def textcard(n, l1, l2, lines):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 230, l1, fit(d, l1, B, 72, 980), INK); center(d, 330, l2, fit(d, l2, B, 72, 980), ACC)
    for i, t in enumerate(lines):
        y = 560 + i * 120
        d.rounded_rectangle([90, y, 990, y + 92], 46, fill=BOX)
        fo = fit(d, t, R, 44, 840); center(d, y + 18 + (44 - fo.size) // 2, t, fo, INK)
    footer(d, n); return im
def capcard(n, title, sub, path):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 150, title, fit(d, title, B, 62, 980), INK); center(d, 250, sub, fit(d, sub, R, 40, 980), ACC)
    cap = Image.open(path).convert('RGB'); maxw, maxh = 980, 860
    s = min(maxw / cap.width, maxh / cap.height); cap = cap.resize((int(cap.width * s), int(cap.height * s)), Image.LANCZOS)
    x, y = (W - cap.width) // 2, 360 + (maxh - cap.height) // 2
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc); footer(d, n); return im
card1().save(os.path.join(HERE, '1.jpg'), quality=92)
capcard(2, '워치가 잰 잠, 캡처 없이 들어와요', '깊은 잠·렘·얕은 잠이 밤사이 오르내리는 선으로', os.path.join(CAP, 'C3_sleep_tile.png')).save(os.path.join(HERE, '2.jpg'), quality=92)
capcard(3, 'AI 수면 분석도 붙어요', '기준 범위 안이면 부족하다고 하지 않아요', os.path.join(CAP, 'C2_sleep_ai.png')).save(os.path.join(HERE, '3.jpg'), quality=92)
capcard(4, '달리기도 한 칸으로', '거리·페이스·심박, 지도 없이 모양만', os.path.join(CAP, 'C1_run_tile.png')).save(os.path.join(HERE, '4.jpg'), quality=92)
textcard(5, '그 밖에', '바뀐 것', ['식단 분석 체크 5개, 다 통과하면 S', '식단 사진 하루 여섯 장까지', '갤러리 댓글에 답글·알림', '워치 그래프는 안드로이드 앱 1.0.16부터']).save(os.path.join(HERE, '5.jpg'), quality=92)
