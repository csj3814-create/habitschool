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
    center(d, 1270, f'해빛스쿨 사용법 3편  ·  {n}/{TOTAL}', f(R, 32), SUB)

def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    out = Image.new('RGBA', img.size); out.paste(img, (0, 0), m); return out

def card1():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    ph = Image.open(os.path.join(ROOT, 'assets/guest-demo/exercise.webp')).convert('RGB').resize((760, 760))
    im.paste(rounded(ph, 40), (160, 110), rounded(ph, 40))
    center(d, 930, '이번 주에 운동,', f(B, 76), INK)
    center(d, 1025, '몇 분 하셨어요?', f(B, 76), ORANGE)
    center(d, 1140, '주 150분 막대로 보여 드려요', f(R, 44), SUB)
    footer(d, 1); return im

def card2():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 150, '세계보건기구 권장', f(B, 64), INK)
    center(d, 250, '주 150~300분', f(B, 120), ORANGE)
    center(d, 410, '중강도 운동 기준', f(R, 44), SUB)
    rows = [('하루로 나누면', '20분 남짓'), ('고강도 1분', '= 중강도 2분'), ('150분', '최소선'), ('300분', '여기까지는 할수록 이득')]
    y = 560
    for a, b in rows:
        d.rounded_rectangle([110, y, 970, y + 130], 28, fill=(255, 255, 255), outline=(240, 200, 150), width=3)
        d.text((160, y + 38), a, font=f(B, 46), fill=INK)
        w = d.textlength(b, font=f(R, 44)); d.text((920 - w, y + 40), b, font=f(R, 44), fill=SUB)
        y += 160
    footer(d, 2); return im

def card6():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 330, '반복 횟수는', f(B, 80), INK)
    center(d, 430, '일부러 안 셉니다', f(B, 80), ORANGE)
    for i, t in enumerate(['빨리 감긴 하이퍼랩스에서는', '70회가 3회로 보이니까요.', '', '운동 시간은 5·10·15·30·60분 중', '한 번만 눌러 주세요.']):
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
caps = {3: ('남은 양을 오늘치로', '이번 주 막대와 오늘의 걸음수'),
        4: ('하나만 있어도 기록', '걸음수 · 운동 사진 · 운동 영상'),
        5: ('영상은 AI가 봅니다', '종류 · 강도 · 자세 (1인칭도)')}
for n, (t, s) in caps.items():
    p = os.path.join(HERE, 'captures', f'cap{n}.jpg')
    if os.path.exists(p): capcard(n, t, s, p).save(os.path.join(HERE, f'{n}.jpg'), quality=92)
print(sorted(x for x in os.listdir(HERE) if x.endswith('.jpg')))
