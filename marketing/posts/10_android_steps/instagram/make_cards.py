# 10편 인스타 캐러셀 1080x1350 (새벽 배너 색). 캡처 카드(2·3)는 captures/ 에 파일이 있을 때만 만든다.
import os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
CAP = os.path.join(HERE, '..', 'captures'); ROOT = os.path.join(HERE, '..', '..', '..', '..')
W, H = 1080, 1350
BG, INK, ACC, SUB = (38, 34, 72), (255, 244, 225), (255, 196, 90), (214, 200, 190)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 6
def center(d, y, t, font, fill):
    w = d.textlength(t, font=font); d.text(((W - w) / 2, y), t, font=font, fill=fill)
def footer(d, n, fill=SUB): center(d, 1270, f'해빛스쿨 사용법 10편  ·  {n}/{TOTAL}', f(R, 32), fill)
def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    o = Image.new('RGBA', img.size); o.paste(img, (0, 0), m); return o
def grad():
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    top, bot = (24, 32, 72), (178, 80, 24)
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip(top, bot)))
    return im
def card1():
    im = grad(); d = ImageDraw.Draw(im)
    ic = Image.open(os.path.join(ROOT, 'icons', 'app-icon-512.png')).convert('RGBA').resize((260, 260))
    im.paste(ic, ((W - 260) // 2, 200), ic)
    center(d, 560, '걸음수는 휴대폰이', f(B, 84), INK)
    center(d, 670, '이미 알고 있었어요', f(B, 84), ACC)
    center(d, 840, '안드로이드 앱 걸음수·수면 자동 기록', f(R, 46), INK)
    footer(d, 1, INK); return im
def card4():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 230, '앱을 열면', f(B, 76), INK)
    center(d, 335, '같이 들어와요', f(B, 76), ACC)
    for i, (k, v) in enumerate([('오늘', '걸음수'), ('지난밤', '수면 시간'), ('오늘 한', '운동')]):
        y = 540 + i * 110
        d.rounded_rectangle([200, y, 880, y + 86], 43, fill=(62, 54, 104))
        d.text((250, y + 14), k, font=f(B, 46), fill=INK)
        tw = d.textlength(v, font=f(B, 46)); d.text((830 - tw, y + 14), v, font=f(B, 46), fill=ACC)
    center(d, 920, '직접 적으신 걸음수와 수면 시간은', f(R, 42), SUB)
    center(d, 980, '그대로 둬요', f(R, 42), SUB)
    footer(d, 4); return im
def card5():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 240, '자기 전에', f(B, 76), INK)
    center(d, 345, '한 번 더 열어 주세요', f(B, 76), ACC)
    for i, t in enumerate(['앱은 열 때 읽어 오는 거라서', '그 뒤에 걸은 건', '다음에 열 때 들어와요.', '', '8,000보를 넘으면 운동 인증 1건, 10P']):
        center(d, 540 + i * 66, t, f(R, 44), SUB)
    footer(d, 5); return im
def card6():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    inv = Image.open(os.path.join(ROOT, 'icons', 'og-invite.png')).convert('RGB').resize((960, 504))
    rc = rounded(inv, 32); im.paste(rc, (60, 250), rc)
    center(d, 850, '플레이스토어에서 해빛스쿨', f(B, 56), INK)
    center(d, 935, '웹으로 쓰셔도 같은 기록으로 보여요', f(B, 44), ACC)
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
    (2, '앱을 열면 저장까지 끝나요', '저장 버튼을 안 눌러도 돼요', '01_만보기앱_삼성헬스_걸음수_자동.jpg'),
    (3, '처음 한 번만 연결해 주세요', '운동 탭 → Health Connect에서 가져오기', '02_헬스커넥트_권한_걸음수.jpg')]:
    p = os.path.join(CAP, name)
    if os.path.exists(p): capcard(n, title, sub, p).save(os.path.join(HERE, f'{n}.jpg'), quality=92)
    else: print('캡처 없음 — 나중에 다시 실행:', name)
card4().save(os.path.join(HERE, '4.jpg'), quality=92)
card5().save(os.path.join(HERE, '5.jpg'), quality=92)
card6().save(os.path.join(HERE, '6.jpg'), quality=92)
