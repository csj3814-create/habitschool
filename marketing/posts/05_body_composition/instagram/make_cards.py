# 5편 인스타 캐러셀 1080x1350 (4편 스크립트를 바탕으로, 바다색)
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
CAP = os.path.join(HERE, '..', 'captures')
W, H = 1080, 1350
BG, INK, ACC, SUB = (234, 245, 250), (25, 50, 70), (0, 122, 160), (85, 105, 120)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 6
def center(d, y, t, font, fill):
    w = d.textlength(t, font=font); d.text(((W - w) / 2, y), t, font=font, fill=fill)
def footer(d, n): center(d, 1270, f'해빛스쿨 사용법 5편  ·  {n}/{TOTAL}', f(R, 32), SUB)
def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    o = Image.new('RGBA', img.size); o.paste(img, (0, 0), m); return o
def grad():
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=(int(20 + 20 * t), int(110 + 60 * t), int(170 + 40 * t)))
    return im
def card1():
    im = grad(); d = ImageDraw.Draw(im)
    ic = Image.open(os.path.join(HERE, '..', '..', '..', '..', 'icons', 'icon-512.png')).convert('RGBA').resize((260, 260))
    im.paste(ic, ((W - 260) // 2, 220), ic)
    center(d, 600, '인바디 결과지,', f(B, 84), (255, 255, 255))
    center(d, 710, '어디 두셨어요?', f(B, 84), (255, 240, 180))
    center(d, 870, '사진 한 장이면 기록돼요', f(R, 48), (230, 245, 255))
    center(d, 1270, f'해빛스쿨 사용법 5편  ·  1/{TOTAL}', f(R, 32), (220, 235, 245)); return im
def card4():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 150, '점수에 쓰는 값', f(B, 72), INK)
    center(d, 260, '어느 기계로 재도 단위가 같은 것만요', f(R, 42), SUB)
    y = 380
    for t in ['체중', '체지방률', '골격근량', '허리둘레 (줄자)']:
        d.rounded_rectangle([170, y, 910, y + 110], 28, fill=(255, 255, 255), outline=(150, 200, 225), width=3)
        center(d, y + 28, t, f(B, 48), ACC); y += 135
    for i, t in enumerate(['내장지방 레벨은 회사마다 기준이 달라서', '같은 날 재도 5~6, 3으로 갈리더라고요.', '그래서 점수에서는 뺐어요.']):
        center(d, 960 + i * 62, t, f(R, 40), SUB)
    footer(d, 4); return im
def card6():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 330, '같은 기기로,', f(B, 80), INK)
    center(d, 430, '같은 시간에 재 주세요', f(B, 80), ACC)
    for i, t in enumerate(['아침 공복에 화장실 다녀오고 나서가', '제일 좋아요.', '', '그래야 변화가 제대로 보이거든요.']):
        center(d, 600 + i * 66, t, f(R, 44), SUB)
    center(d, 1060, '프로필 링크에서 시작하세요 · 가입하면 200P', f(B, 44), INK)
    footer(d, 6); return im
def capcard(n, title, sub, path):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 90, title, f(B, 70), INK); center(d, 190, sub, f(R, 40), SUB)
    cap = Image.open(path).convert('RGB'); maxw, maxh = 960, 940
    s = min(maxw / cap.width, maxh / cap.height); cap = cap.resize((int(cap.width * s), int(cap.height * s)), Image.LANCZOS)
    x, y = (W - cap.width) // 2, 280 + (maxh - cap.height) // 2
    sh = Image.new('RGBA', (cap.width + 60, cap.height + 60), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([30, 30, cap.width + 30, cap.height + 30], 32, fill=(0, 0, 0, 60))
    sh = sh.filter(ImageFilter.GaussianBlur(14)); im.paste(sh, (x - 30, y - 22), sh)
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc); footer(d, n); return im
card1().save(os.path.join(HERE, '1.jpg'), quality=92)
capcard(2, '아침 공복 지표 칸에서', '체중 · 혈당 · 혈압 적는 김에 같이', os.path.join(CAP, '01_체성분체중계_아침기록칸.jpg')).save(os.path.join(HERE, '2.jpg'), quality=92)
capcard(3, 'AI는 읽고, 저장은 직접', '소수점 하나 놓치면 72.4kg이 724kg이 되거든요', os.path.join(CAP, '02_인바디결과지_사진인식.jpg')).save(os.path.join(HERE, '3.jpg'), quality=92)
card4().save(os.path.join(HERE, '4.jpg'), quality=92)
capcard(5, '날짜별로 쌓여요', '체중 · 골격근량 · 체지방률 · 허리둘레', os.path.join(CAP, '05_인바디_변화추이.jpg')).save(os.path.join(HERE, '5.jpg'), quality=92)
card6().save(os.path.join(HERE, '6.jpg'), quality=92)
print('ok')
