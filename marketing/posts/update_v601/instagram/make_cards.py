# 업데이트 노트 v601 인스타 캐러셀 1080x1350 (짙은 남색 + 산호색). 혈액검사 칸은 운영자 계정에 건강정보 동의가 없어 캡처 못 해 글자 카드.
import os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
CAP = os.path.join(HERE, '..', 'captures'); ROOT = os.path.join(HERE, '..', '..', '..', '..')
W, H = 1080, 1350
BG, INK, ACC, SUB, BOX = (24, 36, 62), (246, 248, 252), (255, 138, 118), (176, 190, 214), (42, 60, 96)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 5
def fit(d, t, p, s, maxw):
    while d.textlength(t, font=f(p, s)) > maxw: s -= 2
    return f(p, s)
def center(d, y, t, font, fill):
    w = d.textlength(t, font=font); d.text(((W - w) / 2, y), t, font=font, fill=fill)
def footer(d, n): center(d, 1270, f'해빛스쿨 업데이트 v601  ·  {n}/{TOTAL}', f(R, 32), SUB)
def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    o = Image.new('RGBA', img.size); o.paste(img, (0, 0), m); return o
def card1():
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=(int(18 + 14 * t), int(28 + 18 * t), int(52 + 22 * t)))
    ic = Image.open(os.path.join(ROOT, 'icons', 'app-icon-512.png')).convert('RGBA').resize((260, 260))
    im.paste(ic, ((W - 260) // 2, 200), ic)
    center(d, 570, '검진 결과지', f(B, 80), INK)
    center(d, 680, '6장까지 한 번에 분석', f(B, 80), ACC)
    center(d, 850, '해빛스쿨 업데이트 v601', f(R, 50), SUB)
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
textcard(2, '결과지가 여러 장이어도', '한 번에 분석해요', ['사진을 6장까지 모아서 한 번에', '앞장 등급·소견이 덮이지 않아요', '콜레스테롤·키·허리둘레·체중은', '건강 정보에 바로 들어가요']).save(os.path.join(HERE, '2.jpg'), quality=92)
textcard(3, '비밀번호 걸린', '검진 PDF도 열려요', ['비밀번호는 기기 안에서만 써요', '저장하지 않아요', '풀어 낸 사본은 본인만 다시 봐요', '지난 검사와 나란히 추이도 봐요']).save(os.path.join(HERE, '3.jpg'), quality=92)
capcard(4, '건강습관 점수는 내 기록 맨 위에', '띠를 누르면 그 자리에서 펼쳐져요', os.path.join(CAP, 'C3_score_band.png')).save(os.path.join(HERE, '4.jpg'), quality=92)
textcard(5, '그 밖에', '바뀐 것', ['심플형은 기본 앱으로 합쳤어요', '기록과 포인트는 그대로예요', 'Play 앱 업데이트는 필요 없어요', '프로필 링크에서 가입하면 200P']).save(os.path.join(HERE, '5.jpg'), quality=92)
