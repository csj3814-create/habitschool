# 6편 인스타 캐러셀 1080x1350 (코랄)
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
CAP = os.path.join(HERE, '..', 'captures'); ROOT = os.path.join(HERE, '..', '..', '..', '..')
W, H = 1080, 1350
BG, INK, ACC, SUB = (255, 243, 238), (70, 30, 25), (214, 80, 60), (120, 90, 85)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 6
def center(d, y, t, font, fill):
    w = d.textlength(t, font=font); d.text(((W - w) / 2, y), t, font=font, fill=fill)
def footer(d, n, fill=SUB): center(d, 1270, f'해빛스쿨 사용법 6편  ·  {n}/{TOTAL}', f(R, 32), fill)
def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    o = Image.new('RGBA', img.size); o.paste(img, (0, 0), m); return o
def grad():
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=(255, int(110 + 70 * t), int(95 + 50 * t)))
    return im
def card1():
    im = grad(); d = ImageDraw.Draw(im)
    ic = Image.open(os.path.join(ROOT, 'icons', 'icon-512.png')).convert('RGBA').resize((260, 260))
    im.paste(ic, ((W - 260) // 2, 220), ic)
    center(d, 600, '건강 점수,', f(B, 90), (90, 20, 15))
    center(d, 715, '이렇게 봐요', f(B, 90), (255, 255, 255))
    center(d, 880, '건강습관 점수 · 대사건강 점수', f(R, 48), (90, 30, 25))
    footer(d, 1, (110, 40, 30)); return im
def card5():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 260, '고혈압약을 드시면', f(B, 76), INK)
    center(d, 365, '혈압 점수에서 20점을 빼요', f(B, 76), ACC)
    for i, t in enumerate(['혈압이 120/80으로 잘 나와도요.', '', '약은 꼭 드셔야 돼요.', '다만 약으로 내려간 숫자를', '몸이 나은 걸로 보지는 않아요.', '', '미국심장협회 LE8도 그렇게 계산해요.']):
        center(d, 540 + i * 66, t, f(R, 44), SUB)
    footer(d, 5); return im
def card6():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    inv = Image.open(os.path.join(ROOT, 'icons', 'og-invite.png')).convert('RGB').resize((960, 504))
    rc = rounded(inv, 32); im.paste(rc, (60, 250), rc)
    center(d, 850, '내 기록 탭 맨 위', f(B, 60), INK)
    center(d, 935, '"다음에 채우면 좋아요" 하나부터', f(B, 52), ACC)
    center(d, 1080, '프로필 링크에서 시작하세요 · 가입하면 200P', f(R, 42), SUB)
    footer(d, 6); return im
def capcard(n, title, sub, path):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 90, title, f(B, 66), INK); center(d, 190, sub, f(R, 40), SUB)
    cap = Image.open(path).convert('RGB'); maxw, maxh = 960, 940
    s = min(maxw / cap.width, maxh / cap.height); cap = cap.resize((int(cap.width * s), int(cap.height * s)), Image.LANCZOS)
    x, y = (W - cap.width) // 2, 280 + (maxh - cap.height) // 2
    sh = Image.new('RGBA', (cap.width + 60, cap.height + 60), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([30, 30, cap.width + 30, cap.height + 30], 32, fill=(0, 0, 0, 60))
    sh = sh.filter(ImageFilter.GaussianBlur(14)); im.paste(sh, (x - 30, y - 22), sh)
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc); footer(d, n); return im
card1().save(os.path.join(HERE, '1.jpg'), quality=92)
capcard(2, '매일 여는 곳에 점수 두 개', '빈 항목이 있으면 다음에 채울 것 하나를 알려 드려요', os.path.join(CAP, '01_건강습관점수_대사건강점수_요약.jpg')).save(os.path.join(HERE, '2.jpg'), quality=92)
capcard(3, '건강습관 점수 = LE8 방식', '생활습관 4개 + 대사지표 4개, 100점씩 평균', os.path.join(CAP, '02_LE8_건강습관점수_카드.jpg')).save(os.path.join(HERE, '3.jpg'), quality=92)
capcard(4, '대사건강 점수 = 인슐린 저항성', '공복혈당과 중성지방으로 TyG 지수를 봐요', os.path.join(CAP, '04_인슐린저항성_대사건강점수_카드.jpg')).save(os.path.join(HERE, '4.jpg'), quality=92)
card5().save(os.path.join(HERE, '5.jpg'), quality=92)
card6().save(os.path.join(HERE, '6.jpg'), quality=92)
print('ok')
