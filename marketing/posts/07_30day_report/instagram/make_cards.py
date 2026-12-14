# 7편 인스타 캐러셀 1080x1350 (네온). 캡처 카드(2·3·4)는 captures/ 에 파일이 있을 때만 만든다.
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
CAP = os.path.join(HERE, '..', 'captures'); ROOT = os.path.join(HERE, '..', '..', '..', '..')
W, H = 1080, 1350
BG, INK, ACC, SUB = (236, 250, 242), (12, 40, 30), (20, 150, 90), (70, 100, 88)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 6
def center(d, y, t, font, fill):
    w = d.textlength(t, font=font); d.text(((W - w) / 2, y), t, font=font, fill=fill)
def footer(d, n, fill=SUB): center(d, 1270, f'해빛스쿨 사용법 7편  ·  {n}/{TOTAL}', f(R, 32), fill)
def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    o = Image.new('RGBA', img.size); o.paste(img, (0, 0), m); return o
def grad():
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=(int(4 + 6 * t), int(14 + 40 * t), int(22 + 18 * t)))
    return im
def card1():
    im = grad(); d = ImageDraw.Draw(im)
    ic = Image.open(os.path.join(ROOT, 'icons', 'icon-512.png')).convert('RGBA').resize((260, 260))
    im.paste(ic, ((W - 260) // 2, 220), ic)
    center(d, 600, '한 달 기록을', f(B, 90), (255, 255, 255))
    center(d, 715, '한 장으로', f(B, 90), (60, 230, 140))
    center(d, 880, '30일 종합 결과지', f(R, 50), (200, 235, 215))
    footer(d, 1, (150, 200, 175)); return im
def card5():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 260, '안 적은 칸은', f(B, 76), INK)
    center(d, 365, '0으로 쓰지 않아요', f(B, 76), ACC)
    for i, t in enumerate(['걸음수를 연동 안 하셨으면', '"하루 평균 0보" 대신', '"—"로 비워 둬요.', '', '안 걸은 거랑', '안 적은 건 다르니까요.']):
        center(d, 540 + i * 66, t, f(R, 44), SUB)
    footer(d, 5); return im
def card6():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    inv = Image.open(os.path.join(ROOT, 'icons', 'og-invite.png')).convert('RGB').resize((960, 504))
    rc = rounded(inv, 32); im.paste(rc, (60, 250), rc)
    center(d, 850, '내 기록 탭 맨 아래', f(B, 60), INK)
    center(d, 935, '이틀만 기록해도 열려요', f(B, 52), ACC)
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
    (2, '내 기록 탭 맨 아래, 30일 결과지', '최근 기록 30일치를 한 장으로 모아 드려요', '01_30일결과지_종합요약_카테고리.jpg'),
    (3, '걸음·수면·운동 시간 한 달 평균', '세계보건기구 권장 주 150~300분과 나란히', '02_30일결과지_걸음수_수면_운동시간.jpg'),
    (4, '요일이 맞는 진짜 달력', '쉰 날도 빈칸으로 남아요', '05_습관기록_날짜별_달력.jpg')]:
    p = os.path.join(CAP, name)
    if os.path.exists(p): capcard(n, title, sub, p).save(os.path.join(HERE, f'{n}.jpg'), quality=92)
    else: print('캡처 없음 — 나중에 다시 실행:', name)
card5().save(os.path.join(HERE, '5.jpg'), quality=92)
card6().save(os.path.join(HERE, '6.jpg'), quality=92)
