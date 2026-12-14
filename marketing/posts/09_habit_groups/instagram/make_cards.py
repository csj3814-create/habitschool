# 9편 인스타 캐러셀 1080x1350 (다크 배너 색). 캡처 카드(2·3)는 captures/ 에 파일이 있을 때만 만든다.
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
CAP = os.path.join(HERE, '..', 'captures'); ROOT = os.path.join(HERE, '..', '..', '..', '..')
W, H = 1080, 1350
BG, INK, ACC, SUB = (28, 28, 38), (245, 245, 250), (255, 205, 70), (175, 175, 190)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 6
def center(d, y, t, font, fill):
    w = d.textlength(t, font=font); d.text(((W - w) / 2, y), t, font=font, fill=fill)
def footer(d, n, fill=SUB): center(d, 1270, f'해빛스쿨 사용법 9편  ·  {n}/{TOTAL}', f(R, 32), fill)
def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    o = Image.new('RGBA', img.size); o.paste(img, (0, 0), m); return o
def grad():
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=(int(20 + 14 * t), int(20 + 10 * t), int(30 + 10 * t)))
    return im
def card1():
    im = grad(); d = ImageDraw.Draw(im)
    ic = Image.open(os.path.join(ROOT, 'icons', 'app-icon-512.png')).convert('RGBA').resize((260, 260))
    im.paste(ic, ((W - 260) // 2, 220), ic)
    center(d, 600, '혼자서는', f(B, 90), INK)
    center(d, 715, '잘 안 되더라고요', f(B, 90), ACC)
    center(d, 880, '운동 소모임과 100일 도전', f(R, 50), SUB)
    footer(d, 1); return im
def card4():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 230, '120일 안에', f(B, 76), INK)
    center(d, 335, '100일', f(B, 130), ACC)
    for i, (k, v) in enumerate([('참여할 때', '200P'), ('100일 채우면', '3,000P'), ('쉬어 가도 되는 날', '20일')]):
        y = 580 + i * 110
        d.rounded_rectangle([200, y, 880, y + 86], 43, fill=(48, 48, 64))
        d.text((250, y + 14), k, font=f(B, 46), fill=INK)
        tw = d.textlength(v, font=f(B, 46)); d.text((830 - tw, y + 14), v, font=f(B, 46), fill=ACC)
    center(d, 960, '모임장이 승인한 날이 100일이 되면', f(R, 42), SUB)
    center(d, 1020, '포인트는 저절로 들어와요', f(R, 42), SUB)
    footer(d, 4); return im
def card5():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 240, '100일은', f(B, 76), INK)
    center(d, 345, '푸시업에서 왔어요', f(B, 76), ACC)
    for i, t in enumerate(['100일 동안 매일 푸시업 100개를', '인증해 봤는데,', '', '같이 기록하는 사람들이 있으니까', '덜 빼먹게 되더라고요.']):
        center(d, 540 + i * 66, t, f(R, 44), SUB)
    footer(d, 5); return im
def card6():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    inv = Image.open(os.path.join(ROOT, 'icons', 'og-invite.png')).convert('RGB').resize((960, 504))
    rc = rounded(inv, 32); im.paste(rc, (60, 250), rc)
    center(d, 850, '만보 걷기부터 시작해 보세요', f(B, 56), INK)
    center(d, 935, '계단만 걸어도 걸음수가 올라가요', f(B, 46), ACC)
    center(d, 1080, '프로필 링크에서 시작하세요 · 가입하면 200P', f(R, 42), SUB)
    footer(d, 6); return im
def capcard(n, title, sub, path):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 90, title, f(B, 62), INK); center(d, 190, sub, f(R, 40), ACC)
    cap = Image.open(path).convert('RGB'); maxw, maxh = 960, 940
    s = min(maxw / cap.width, maxh / cap.height); cap = cap.resize((int(cap.width * s), int(cap.height * s)), Image.LANCZOS)
    x, y = (W - cap.width) // 2, 280 + (maxh - cap.height) // 2
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc); footer(d, n); return im
card1().save(os.path.join(HERE, '1.jpg'), quality=92)
for n, title, sub, name in [
    (2, '내 기록 탭 → 소모임 찾기', '모임 네 개 중 두 개까지', '02_운동인증_소모임찾기_모임4개.jpg'),
    (3, '운동 탭에 저장하면 그날 인증', '모임장이 승인한 날이 쌓여요', '01_운동인증_100일진행_승인대기.jpg')]:
    p = os.path.join(CAP, name)
    if os.path.exists(p): capcard(n, title, sub, p).save(os.path.join(HERE, f'{n}.jpg'), quality=92)
    else: print('캡처 없음 — 나중에 다시 실행:', name)
card4().save(os.path.join(HERE, '4.jpg'), quality=92)
card5().save(os.path.join(HERE, '5.jpg'), quality=92)
card6().save(os.path.join(HERE, '6.jpg'), quality=92)
