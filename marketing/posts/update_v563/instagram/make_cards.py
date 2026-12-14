# 업데이트 노트 v563 인스타 캐러셀 1080x1350 (보라 배너 색). 캡처 카드(2)는 captures/ 에 파일이 있을 때만 만든다.
import os
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
CAP = os.path.join(HERE, '..', 'captures'); ROOT = os.path.join(HERE, '..', '..', '..', '..')
W, H = 1080, 1350
BG, INK, ACC, SUB, BOX = (36, 26, 58), (248, 245, 255), (255, 200, 90), (190, 180, 215), (58, 44, 88)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 5
def center(d, y, t, font, fill):
    w = d.textlength(t, font=font); d.text(((W - w) / 2, y), t, font=font, fill=fill)
def footer(d, n): center(d, 1270, f'해빛스쿨 업데이트 v563  ·  {n}/{TOTAL}', f(R, 32), SUB)
def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    o = Image.new('RGBA', img.size); o.paste(img, (0, 0), m); return o
def card1():
    im = Image.new('RGB', (W, H)); d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / H; d.line([(0, y), (W, y)], fill=(int(30 + 16 * t), int(22 + 10 * t), int(52 + 14 * t)))
    ic = Image.open(os.path.join(ROOT, 'icons', 'app-icon-512.png')).convert('RGBA').resize((260, 260))
    im.paste(ic, ((W - 260) // 2, 220), ic)
    center(d, 600, '기록한 날이', f(B, 90), INK)
    center(d, 715, '배지가 돼요', f(B, 90), ACC)
    center(d, 880, '해빛스쿨 업데이트 v563', f(R, 50), SUB)
    footer(d, 1); return im
def textcard(n, l1, l2, lines):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 230, l1, f(B, 72), INK); center(d, 330, l2, f(B, 72), ACC)
    for i, t in enumerate(lines):
        y = 560 + i * 120
        d.rounded_rectangle([140, y, 940, y + 92], 46, fill=BOX)
        center(d, y + 18, t, f(R, 44), INK)
    footer(d, n); return im
def capcard(n, title, sub, path):
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 90, title, f(B, 62), INK); center(d, 190, sub, f(R, 40), ACC)
    cap = Image.open(path).convert('RGB'); maxw, maxh = 960, 940
    s = min(maxw / cap.width, maxh / cap.height); cap = cap.resize((int(cap.width * s), int(cap.height * s)), Image.LANCZOS)
    x, y = (W - cap.width) // 2, 280 + (maxh - cap.height) // 2
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc); footer(d, n); return im
card1().save(os.path.join(HERE, '1.jpg'), quality=92)
p = os.path.join(CAP, '건강관리앱_해빛배지_해빛스쿨.jpg')
if os.path.exists(p): capcard(2, '자산 탭 → 해빛 배지', '기록이 조건을 넘으면 포인트로', p).save(os.path.join(HERE, '2.jpg'), quality=92)
else: print('캡처 없음 — 나중에 다시 실행')
textcard(3, '공유한 사진은', 'AI가 맞는 칸에', ['로그인 화면 없이 바로 들어와요', '식단·운동·수면·체성분 중', '확실할 때만 넣고 알려 드려요', '저장은 확인하고 직접']).save(os.path.join(HERE, '3.jpg'), quality=92)
textcard(4, '탈퇴할 때', '30일 보관을 고를 수 있어요', ['지금 바로 모두 삭제', '또는 30일 보관 후 삭제', '그 안에 다시 로그인하면', '기록이 그대로 돌아와요']).save(os.path.join(HERE, '4.jpg'), quality=92)
textcard(5, '그 밖에', '바뀐 것', ['해외 회원 글은 한국어로 번역', '플레이 앱 챌린지 다시 시작', '친구 연속 기록 알림 다시', '프로필 링크에서 가입하면 200P']).save(os.path.join(HERE, '5.jpg'), quality=92)
