# 3편 인스타 캐러셀 1080x1350. 캡처 카드(3·4·5)는 captures/ 에 cap3.jpg·cap4.jpg·cap5.jpg 가 있을 때만 만든다.
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
W, H = 1080, 1350
BG, INK, ORANGE, SUB = (255, 246, 230), (60, 40, 25), (232, 110, 10), (110, 95, 85)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 6

def center(d, y, text, font, fill):
    w = d.textlength(text, font=font); d.text(((W - w) / 2, y), text, font=font, fill=fill)

def footer(d, n):
    center(d, 1270, f'해빛스쿨 사용법 4편  ·  {n}/{TOTAL}', f(R, 32), SUB)

def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    out = Image.new('RGBA', img.size); out.paste(img, (0, 0), m); return out

def card1():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    ph = Image.open(os.path.join(ROOT, 'assets/guest-demo/mind.webp')).convert('RGB').resize((760, 760))
    im.paste(rounded(ph, 40), (160, 110), rounded(ph, 40))
    center(d, 930, '어젯밤,', f(B, 76), INK)
    center(d, 1025, '몇 시간 주무셨어요?', f(B, 76), ORANGE)
    center(d, 1140, '수면 앱 캡처 한 장이면 돼요', f(R, 44), SUB)
    footer(d, 1); return im

def card2():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 150, '적정 수면시간', f(B, 64), INK)
    center(d, 250, '7~9시간', f(B, 120), ORANGE)
    center(d, 410, '건강습관 점수의 수면 항목', f(R, 44), SUB)
    rows = [('7~9시간', '100점'), ('9~10시간', '90점'), ('6~7시간', '70점'), ('5~6시간 · 10시간 이상', '40점'), ('4~5시간', '20점')]
    y = 520
    for a_, b_ in rows:
        d.rounded_rectangle([110, y, 970, y + 100], 24, fill=(255, 255, 255), outline=(240, 200, 150), width=3)
        d.text((160, y + 26), a_, font=f(B, 42), fill=INK)
        w = d.textlength(b_, font=f(B, 42)); d.text((920 - w, y + 26), b_, font=f(B, 42), fill=ORANGE)
        y += 118
    center(d, 1130, '최근 7일 평균 · 이틀 이상 기록해야 매겨요', f(R, 38), SUB)
    footer(d, 2); return im

def card6():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 330, '잠은 재지 않고', f(B, 80), INK)
    center(d, 430, '읽습니다', f(B, 80), ORANGE)
    for i, t in enumerate(['워치와 수면 앱이', '이미 매일 재고 있으니까요.', '', '아침에 요약 화면 한 장이면', 'A~F 등급과 팁 하나.']):
        center(d, 600 + i * 66, t, f(R, 44), SUB)
    center(d, 1060, '프로필 링크에서 시작하세요', f(B, 48), INK)
    footer(d, 6); return im

def capcard(n, title, sub, path):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 90, title, f(B, 70), INK); center(d, 190, sub, f(R, 42), SUB)
    cap = Image.open(path).convert('RGB')
    maxw, maxh = 960, 940
    s = min(maxw / cap.width, maxh / cap.height); cap = cap.resize((int(cap.width * s), int(cap.height * s)), Image.LANCZOS)
    x, y = (W - cap.width) // 2, 280 + (maxh - cap.height) // 2
    sh = Image.new('RGBA', (cap.width + 60, cap.height + 60), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([30, 30, cap.width + 30, cap.height + 30], 32, fill=(0, 0, 0, 60))
    sh = sh.filter(ImageFilter.GaussianBlur(14)); im.paste(sh, (x - 30, y - 22), sh)
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc)
    footer(d, n); return im

card1().save(os.path.join(HERE, '1.jpg'), quality=92)
card2().save(os.path.join(HERE, '2.jpg'), quality=92)
card6().save(os.path.join(HERE, '6.jpg'), quality=92)
caps = {3: ('아침에 캡처 한 장', '마음 탭 → 수면 캡처'),
        4: ('A~F 한 글자와 팁 하나', 'AI가 읽은 어젯밤'),
        5: ('읽은 시간은 칸에 저절로', '직접 적은 값은 그대로')}
for n, (t, s) in caps.items():
    p = os.path.join(HERE, 'captures', f'cap{n}.jpg')
    if os.path.exists(p): capcard(n, t, s, p).save(os.path.join(HERE, f'{n}.jpg'), quality=92)
print(sorted(x for x in os.listdir(HERE) if x.endswith('.jpg')))
