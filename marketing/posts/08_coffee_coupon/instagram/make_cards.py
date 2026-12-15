# 8편 인스타 캐러셀 1080x1350 (기본 주황). 캡처 카드(2·3)는 captures/ 에 파일이 있을 때만 만든다.
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
CAP = os.path.join(HERE, '..', 'captures'); ROOT = os.path.join(HERE, '..', '..', '..', '..')
W, H = 1080, 1350
BG, INK, ACC, SUB = (255, 246, 232), (70, 30, 5), (225, 95, 10), (120, 80, 50)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 6
def center(d, y, t, font, fill):
    w = d.textlength(t, font=font); d.text(((W - w) / 2, y), t, font=font, fill=fill)
def footer(d, n, fill=SUB): center(d, 1270, f'해빛스쿨 사용법 8편  ·  {n}/{TOTAL}', f(R, 32), fill)
def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    o = Image.new('RGBA', img.size); o.paste(img, (0, 0), m); return o
def grad():
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=(int(255 - 20 * t), int(170 - 85 * t), int(25 - 20 * t)))
    return im
def card1():
    im = grad(); d = ImageDraw.Draw(im)
    ic = Image.open(os.path.join(ROOT, 'icons', 'app-icon-512.png')).convert('RGBA').resize((260, 260))
    im.paste(ic, ((W - 260) // 2, 220), ic)
    center(d, 600, '기록하면', f(B, 90), (255, 255, 255))
    center(d, 715, '커피가 돼요', f(B, 90), (90, 35, 0))
    center(d, 880, '포인트로 커피 쿠폰 받기', f(R, 50), (255, 240, 220))
    footer(d, 1, (255, 225, 195)); return im
def card4():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 250, '하루 최대', f(B, 76), INK)
    center(d, 355, '80P', f(B, 120), ACC)
    for i, (k, v) in enumerate([('식단', '30P'), ('운동', '30P'), ('마음', '20P')]):
        y = 580 + i * 110
        d.rounded_rectangle([240, y, 840, y + 86], 43, fill=(255, 226, 190))
        d.text((300, y + 14), k, font=f(B, 48), fill=INK)
        tw = d.textlength(v, font=f(B, 48)); d.text((780 - tw, y + 14), v, font=f(B, 48), fill=ACC)
    center(d, 960, '초대 링크로 가입하면 200P', f(R, 44), SUB)
    footer(d, 4); return im
def card5():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 240, '첫 커피까지 한 달은', f(B, 72), INK)
    center(d, 340, '너무 멀었어요', f(B, 72), ACC)
    for i, t in enumerate(['그래서 첫 잔만', '1,400P로 내렸어요. (원래 2,000P)', '', '포인트가 모자라면', '"매일 다 채우면 며칠"인지', '알려 드려요.']):
        center(d, 520 + i * 66, t, f(R, 44), SUB)
    footer(d, 5); return im
def card6():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    inv = Image.open(os.path.join(ROOT, 'icons', 'og-invite.png')).convert('RGB').resize((960, 504))
    rc = rounded(inv, 32); im.paste(rc, (60, 250), rc)
    center(d, 850, '쿠폰은 앱 안 쿠폰 보관함에', f(B, 56), INK)
    center(d, 935, '바코드·PIN을 매장에서 그대로', f(B, 48), ACC)
    center(d, 1080, '프로필 링크에서 시작하세요 · 가입하면 200P', f(R, 42), SUB)
    footer(d, 6); return im
def capcard(n, title, sub, path):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 90, title, f(B, 62), INK); center(d, 190, sub, f(R, 40), SUB)
    cap = Image.open(path).convert('RGB'); maxw, maxh = 960, 940
    s = min(maxw / cap.width, maxh / cap.height); cap = cap.resize((int(cap.width * s), int(cap.height * s)), Image.LANCZOS)
    x, y = (W - cap.width) // 2, 280 + (maxh - cap.height) // 2
    sh = Image.new('RGBA', (cap.width + 60, cap.height + 60), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([30, 30, cap.width + 30, cap.height + 30], 32, fill=(0, 0, 0, 60))
    sh = sh.filter(ImageFilter.GaussianBlur(14)); im.paste(sh, (x - 30, y - 22), sh)
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc); footer(d, n); return im
card1().save(os.path.join(HERE, '1.jpg'), quality=92)
for n, title, sub, name in [
    (2, '자산 탭 → 해빛 마켓', '첫 교환은 1,400P (원래 2,000P)', '01_커피쿠폰_해빛마켓_첫교환할인.jpg'),
    (3, '내 기록 탭 → 나의 마일스톤', "보너스는 '받기'를 눌러야 들어와요", '02_포인트적립_마일스톤_보너스.jpg')]:
    p = os.path.join(CAP, name)
    if os.path.exists(p): capcard(n, title, sub, p).save(os.path.join(HERE, f'{n}.jpg'), quality=92)
    else: print('캡처 없음 — 나중에 다시 실행:', name)
card4().save(os.path.join(HERE, '4.jpg'), quality=92)
card5().save(os.path.join(HERE, '5.jpg'), quality=92)
card6().save(os.path.join(HERE, '6.jpg'), quality=92)
