# 업데이트 v492 인스타 캐러셀 1080x1350 (v466 과 같은 스타일)
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
W, H = 1080, 1350
BG, INK, ORANGE, SUB = (255, 246, 230), (60, 40, 25), (232, 110, 10), (110, 95, 85)
B = 'C:/Windows/Fonts/malgunbd.ttf'; R = 'C:/Windows/Fonts/malgun.ttf'
f = lambda p, s: ImageFont.truetype(p, s)
TOTAL = 5

def center(d, y, text, font, fill):
    w = d.textlength(text, font=font); d.text(((W - w) / 2, y), text, font=font, fill=fill)

def footer(d, n):
    center(d, 1270, f'해빛스쿨 업데이트 v492  ·  {n}/{TOTAL}', f(R, 32), SUB)

def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    out = Image.new('RGBA', img.size); out.paste(img, (0, 0), m); return out

def paste_capture(im, name, y):
    cap = Image.open(os.path.join(HERE, '..', 'captures', name)).convert('RGB')
    s = 960 / cap.width; cap = cap.resize((960, int(cap.height * s)), Image.LANCZOS)
    x = 60
    sh = Image.new('RGBA', (cap.width + 60, cap.height + 60), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([30, 30, cap.width + 30, cap.height + 30], 32, fill=(0, 0, 0, 60))
    sh = sh.filter(ImageFilter.GaussianBlur(14)); im.paste(sh, (x - 30, y - 22), sh)
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc)
    return cap.height

def card1():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    ic = Image.open(os.path.join(ROOT, 'icons/icon-512.png')).convert('RGBA').resize((360, 360))
    im.paste(ic, (360, 200), ic)
    center(d, 700, '100일을 채운', f(B, 88), INK)
    center(d, 815, '다음 날', f(B, 88), ORANGE)
    center(d, 965, '소모임을 마무리하고 새로 시작해요', f(R, 46), SUB)
    footer(d, 1); return im

def card2():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 100, '120일 안에 100일', f(B, 70), INK)
    center(d, 200, '내 소모임에서 남은 날까지 보여요', f(R, 42), SUB)
    h = paste_capture(im, '100일챌린지_소모임_해빛스쿨.jpg', 310)
    center(d, 310 + h + 60, "기간이 끝나거나 100일을 채우면", f(R, 42), SUB)
    center(d, 310 + h + 125, "'마무리하기' 버튼이 나와요", f(B, 50), ORANGE)
    footer(d, 2); return im

def card3():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 250, '마무리하면 자리가 비어요', f(B, 70), INK)
    center(d, 360, '같은 모임도, 다른 모임도', f(R, 46), SUB)
    center(d, 430, '새로 시작 (참가 200P)', f(R, 46), SUB)
    d.rounded_rectangle([110, 600, 970, 860], 32, fill=(255, 255, 255), outline=(240, 200, 150), width=3)
    center(d, 650, '두 번째 바퀴도', f(B, 56), INK)
    center(d, 740, '100일 채우면 3,000P', f(B, 64), ORANGE)
    center(d, 960, '100일을 못 채웠어도', f(R, 42), SUB)
    center(d, 1020, '마무리하고 다음 바퀴를 시작할 수 있어요', f(R, 42), SUB)
    footer(d, 3); return im

def card4():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 110, '운동 시간을 비우면', f(B, 70), INK)
    center(d, 210, '이제 5분으로 잡아요', f(B, 70), ORANGE)
    h = paste_capture(im, '운동시간기록_주150분_해빛스쿨.jpg', 360)
    center(d, 360 + h + 70, '전에는 30분으로 쳐서', f(R, 42), SUB)
    center(d, 360 + h + 130, '주 150분 막대가 너무 빨리 찼거든요', f(R, 42), SUB)
    center(d, 360 + h + 210, '실제 시간을 눌러 주세요', f(B, 50), INK)
    footer(d, 4); return im

def card5():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 200, '그 밖에 바뀐 것', f(B, 72), INK)
    rows = ['날짜를 옮겨도 전날 사진이 안 남아요', '운동 영상 100MB까지 AI 분석', '걸음 수 없는 운동 화면도 공유돼요', '이번 달 MVP 보상이 포인트 기록에']
    y = 350
    for t in rows:
        d.rounded_rectangle([90, y, 990, y + 100], 24, fill=(255, 255, 255), outline=(240, 200, 150), width=3)
        w = d.textlength(t, font=f(B, 40)); d.text(((W - w) / 2, y + 26), t, font=f(B, 40), fill=INK)
        y += 118
    center(d, 880, '앱 업데이트 없이, 다시 열면 적용돼요', f(R, 42), SUB)
    center(d, 1000, '프로필 링크에서 시작하세요', f(B, 50), INK)
    center(d, 1075, '가입하면 200P', f(B, 50), ORANGE)
    footer(d, 5); return im

for n, fn in enumerate([card1, card2, card3, card4, card5], 1):
    fn().save(os.path.join(HERE, f'{n}.jpg'), quality=92)
print(sorted(x for x in os.listdir(HERE) if x.endswith('.jpg')))
