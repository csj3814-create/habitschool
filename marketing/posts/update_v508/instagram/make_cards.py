# 업데이트 v508 인스타 캐러셀 1080x1350 (v500 과 같은 스타일)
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
    center(d, 1270, f'해빛스쿨 업데이트 v508  ·  {n}/{TOTAL}', f(R, 32), SUB)

def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    out = Image.new('RGBA', img.size); out.paste(img, (0, 0), m); return out

def paste_capture(im, name, y, width=960):
    cap = Image.open(os.path.join(HERE, '..', 'captures', name)).convert('RGB')
    s = width / cap.width; cap = cap.resize((width, int(cap.height * s)), Image.LANCZOS)
    x = (W - width) // 2
    sh = Image.new('RGBA', (cap.width + 60, cap.height + 60), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([30, 30, cap.width + 30, cap.height + 30], 32, fill=(0, 0, 0, 60))
    sh = sh.filter(ImageFilter.GaussianBlur(14)); im.paste(sh, (x - 30, y - 22), sh)
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc)
    return cap.height

def card1():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    ic = Image.open(os.path.join(ROOT, 'icons/icon-512.png')).convert('RGBA').resize((360, 360))
    im.paste(ic, (360, 200), ic)
    center(d, 700, 'AI가 틀리면', f(B, 88), INK)
    center(d, 815, '다시 분석', f(B, 88), ORANGE)
    center(d, 965, '식단 사진은 여러 장을 한 번에', f(R, 46), SUB)
    footer(d, 1); return im

def card2():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 200, '식단 사진,', f(B, 72), INK)
    center(d, 300, '이제 여러 장을 한 번에', f(B, 72), ORANGE)
    rows = ['① 사진 선택에서 여러 장 고르기', '② 찍은 시간 순서대로', '③ 빈 식사 칸에 차례로 쏙']
    y = 500
    for t in rows:
        d.rounded_rectangle([110, y, 970, y + 110], 24, fill=(255, 255, 255), outline=(240, 200, 150), width=3)
        w = d.textlength(t, font=f(B, 44)); d.text(((W - w) / 2, y + 28), t, font=f(B, 44), fill=INK)
        y += 135
    center(d, 960, '다른 날 찍은 사진은 빼 드리고', f(R, 42), SUB)
    center(d, 1020, '칸이 모자라면 몇 장 남았는지 알려 드려요', f(R, 42), SUB)
    footer(d, 2); return im

def card3():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 90, '틀린 점을 적으면', f(B, 66), INK)
    center(d, 185, 'AI가 참고해서 다시 분석해요', f(B, 66), ORANGE)
    h = paste_capture(im, 'C2_reanalyze.png', 320, 800)
    center(d, 320 + h + 60, '식단 · 운동 사진 · 운동 영상 · 수면 모두 돼요', f(R, 40), SUB)
    footer(d, 3); return im

def card4():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 230, '음식을 알아보는 비율', f(B, 66), INK)
    center(d, 420, '약 80%  →  89%', f(B, 120), ORANGE)
    center(d, 640, '사진을 더 선명하게 올려서', f(R, 46), SUB)
    center(d, 710, 'AI가 자세히 볼 수 있게 했어요', f(R, 46), SUB)
    center(d, 860, '실제 식단 사진 50장으로 재 봤어요', f(B, 48), INK)
    center(d, 935, '콩나물을 숙주로 읽는 실수도 줄었고요', f(R, 42), SUB)
    footer(d, 4); return im

def card5():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 200, '그 밖에 바뀐 것', f(B, 72), INK)
    rows = ['앱을 열면 걸음수가 바로 기록돼요', '수면·운동도 (Play 스토어 앱 업데이트)', '보상 카드와 마켓의 남은 날을 하나로']
    y = 360
    for t in rows:
        d.rounded_rectangle([90, y, 990, y + 100], 24, fill=(255, 255, 255), outline=(240, 200, 150), width=3)
        w = d.textlength(t, font=f(B, 40)); d.text(((W - w) / 2, y + 26), t, font=f(B, 40), fill=INK)
        y += 118
    center(d, 820, '나머지는 앱을 다시 열면 적용돼요', f(R, 42), SUB)
    center(d, 960, '프로필 링크에서 시작하세요', f(B, 50), INK)
    center(d, 1035, '가입하면 200P', f(B, 50), ORANGE)
    footer(d, 5); return im

for n, fn in enumerate([card1, card2, card3, card4, card5], 1):
    fn().save(os.path.join(HERE, f'{n}.jpg'), quality=92)
print(sorted(x for x in os.listdir(HERE) if x.endswith('.jpg')))
