# 업데이트 노트 v596 인스타 캐러셀 1080x1350 (가을 배너와 어울리는 짙은 밤색 + 주황). 배지 칸은 기존 회원 계정에 안 떠서 글자 카드.
import os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
CAP = os.path.join(HERE, '..', 'captures'); ROOT = os.path.join(HERE, '..', '..', '..', '..')
W, H = 1080, 1350
BG, INK, ACC, SUB, BOX = (58, 36, 24), (250, 245, 236), (255, 167, 64), (214, 190, 168), (88, 58, 40)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 5
def fit(d, t, p, s, maxw):
    while d.textlength(t, font=f(p, s)) > maxw: s -= 2
    return f(p, s)
def center(d, y, t, font, fill):
    w = d.textlength(t, font=font); d.text(((W - w) / 2, y), t, font=font, fill=fill)
def footer(d, n): center(d, 1270, f'해빛스쿨 업데이트 v596  ·  {n}/{TOTAL}', f(R, 32), SUB)
def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    o = Image.new('RGBA', img.size); o.paste(img, (0, 0), m); return o
def card1():
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=(int(50 + 22 * t), int(30 + 14 * t), int(20 + 8 * t)))
    ic = Image.open(os.path.join(ROOT, 'icons', 'app-icon-512.png')).convert('RGBA').resize((260, 260))
    im.paste(ic, ((W - 260) // 2, 200), ic)
    center(d, 570, '소모임은 이제', f(B, 80), INK)
    center(d, 680, '4주에 14번이면 1,000P', f(B, 80), ACC)
    center(d, 850, '해빛스쿨 업데이트 v596', f(R, 50), SUB)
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
    center(d, 150, title, fit(d, title, B, 62, 980), INK); center(d, 250, sub, f(R, 40), ACC)
    cap = Image.open(path).convert('RGB'); maxw, maxh = 980, 860
    s = min(maxw / cap.width, maxh / cap.height); cap = cap.resize((int(cap.width * s), int(cap.height * s)), Image.LANCZOS)
    x, y = (W - cap.width) // 2, 360 + (maxh - cap.height) // 2
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc); footer(d, n); return im
card1().save(os.path.join(HERE, '1.jpg'), quality=92)
capcard(2, '120일에 100번 → 4주에 14번', '참가비 200P, 채우면 1,000P', os.path.join(CAP, 'C1_habit_group_directory.png')).save(os.path.join(HERE, '2.jpg'), quality=92)
textcard(3, '인증하면', '바로 승인돼요', ['걷기: 10,000보가 확인되면', '다른 모임: AI가 운동으로 본 사진·영상', '러닝: 1km 이상, 1km당 12분 이내', '손으로 넣은 걸음수만 사람이 확인']).save(os.path.join(HERE, '3.jpg'), quality=92)
textcard(4, '새로 오신 분은', '기록한 날만큼 열려요', ['3일 무료 — 건강 점수·소모임', '7일 100P — 주간 미션·챌린지', '14일 200P — 30일 결과지', '이미 쓰시는 분은 달라지지 않아요']).save(os.path.join(HERE, '4.jpg'), quality=92)
textcard(5, '그 밖에', '바뀐 것', ['알림은 최근에 연 기기 한 곳에만', '플레이 앱 1.0.14에서 알림 허락', '체성분 체중이 그날 기록에도', '프로필 링크에서 가입하면 200P']).save(os.path.join(HERE, '5.jpg'), quality=92)
