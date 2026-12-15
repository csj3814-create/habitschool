# 업데이트 v500 인스타 캐러셀 1080x1350 (v492 와 같은 스타일)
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
    center(d, 1270, f'해빛스쿨 업데이트 v500  ·  {n}/{TOTAL}', f(R, 32), SUB)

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
    center(d, 700, '새로고침 없이', f(B, 88), INK)
    center(d, 815, '이어서', f(B, 88), ORANGE)
    center(d, 965, '연결이 멈춰도 쓰던 화면 그대로', f(R, 46), SUB)
    footer(d, 1); return im

def card2():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    d.rounded_rectangle([110, 180, 970, 420], 32, fill=(62, 39, 35))
    center(d, 230, '연결이 멈췄어요.', f(B, 52), (255, 255, 255))
    center(d, 315, '새로고침하면 기록이 다시 보여요.', f(R, 40), (255, 230, 210))
    center(d, 470, '이 안내가 뜨면 새로고침하는 순간', f(R, 42), SUB)
    center(d, 530, '골라 둔 사진과 적던 글이 사라졌거든요', f(R, 42), SUB)
    center(d, 700, '이제는 앱이 그 자리에서', f(B, 64), INK)
    center(d, 795, '연결을 새로 이어요', f(B, 64), ORANGE)
    center(d, 950, '보던 화면 · 고른 사진 그대로', f(R, 46), SUB)
    center(d, 1020, '저장만 한 번 더 눌러 주세요', f(B, 48), INK)
    footer(d, 2); return im

def card3():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 100, '기능 옆 작은 ? 를 누르면', f(B, 66), INK)
    center(d, 195, '사용법을 보여 드려요', f(B, 66), ORANGE)
    h = paste_capture(im, 'C1_guide_help.png', 340)
    center(d, 340 + h + 60, '"자세히"를 누르면 브런치 사용법 글이 열려요', f(R, 40), SUB)
    center(d, 340 + h + 120, '저절로 뜨는 안내는 일부러 안 만들었어요', f(R, 40), SUB)
    footer(d, 3); return im

def card4():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 150, '대사건강 점수 인슐린 칸이', f(B, 66), INK)
    center(d, 245, '비어 있던 문제를 고쳤어요', f(B, 66), ORANGE)
    h = paste_capture(im, 'C2_metabolic.png', 420)
    center(d, 420 + h + 80, '어제 공복 혈당을 적었거나', f(R, 42), SUB)
    center(d, 420 + h + 140, '혈액검사만 올렸어도 점수가 나와요', f(R, 42), SUB)
    center(d, 420 + h + 230, '최근 7일 기록 → 혈액검사 순서로 읽어요', f(B, 44), INK)
    footer(d, 4); return im

def card5():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 200, '그 밖에 바뀐 것', f(B, 72), INK)
    rows = ["식단 사진 공유 '가져오지 못했어요' 고침", '아침에 앱을 열면 오늘 날짜로', '운동 영상 분석이 늦으면 알려 드려요']
    y = 360
    for t in rows:
        d.rounded_rectangle([90, y, 990, y + 100], 24, fill=(255, 255, 255), outline=(240, 200, 150), width=3)
        w = d.textlength(t, font=f(B, 40)); d.text(((W - w) / 2, y + 26), t, font=f(B, 40), fill=INK)
        y += 118
    center(d, 820, '앱 업데이트 없이, 다시 열면 적용돼요', f(R, 42), SUB)
    center(d, 960, '프로필 링크에서 시작하세요', f(B, 50), INK)
    center(d, 1035, '가입하면 200P', f(B, 50), ORANGE)
    footer(d, 5); return im

for n, fn in enumerate([card1, card2, card3, card4, card5], 1):
    fn().save(os.path.join(HERE, f'{n}.jpg'), quality=92)
print(sorted(x for x in os.listdir(HERE) if x.endswith('.jpg')))
