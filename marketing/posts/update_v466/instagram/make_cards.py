# 업데이트 v466 인스타 캐러셀 1080x1350 (v450·사용법 편과 같은 스타일)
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
    center(d, 1270, f'해빛스쿨 업데이트 v466  ·  {n}/{TOTAL}', f(R, 32), SUB)

def rounded(img, r):
    m = Image.new('L', img.size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, *img.size], r, fill=255)
    out = Image.new('RGBA', img.size); out.paste(img, (0, 0), m); return out

def card1():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    ic = Image.open(os.path.join(ROOT, 'icons/icon-512.png')).convert('RGBA').resize((360, 360))
    im.paste(ic, (360, 200), ic)
    center(d, 700, '건강검진 결과,', f(B, 88), INK)
    center(d, 815, '파일 그대로', f(B, 88), ORANGE)
    center(d, 965, 'PDF·엑셀을 올리면 AI가 수치를 읽어요', f(R, 46), SUB)
    footer(d, 1); return im

def card2():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 110, 'PDF·엑셀, 여기서 바로', f(B, 70), INK)
    center(d, 210, '프로필 탭 → 혈액검사 결과지 분석', f(R, 42), SUB)
    cap = Image.open(os.path.join(HERE, '..', 'captures', 'c1_blood_pdf_excel.png')).convert('RGB')
    s = 960 / cap.width; cap = cap.resize((960, int(cap.height * s)), Image.LANCZOS)
    x, y = 60, 330
    sh = Image.new('RGBA', (cap.width + 60, cap.height + 60), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle([30, 30, cap.width + 30, cap.height + 30], 32, fill=(0, 0, 0, 60))
    sh = sh.filter(ImageFilter.GaussianBlur(14)); im.paste(sh, (x - 30, y - 22), sh)
    rc = rounded(cap, 32); im.paste(rc, (x, y), rc)
    center(d, 330 + cap.height + 70, 'PDF 15MB까지 · 엑셀 xlsx·xls·csv', f(B, 44), INK)
    center(d, 330 + cap.height + 140, '화면을 다시 찍지 않아도 돼요', f(R, 42), SUB)
    footer(d, 2); return im

def card3():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 150, 'AI가 읽는 수치', f(B, 72), INK)
    center(d, 250, '사진일 때와 똑같이', f(R, 44), SUB)
    rows = ['공복혈당 · 당화혈색소', '총·HDL·LDL 콜레스테롤 · 중성지방', 'AST · ALT · 감마GT (간수치)', '크레아티닌 · eGFR · 요산', '헤모글로빈 · 비타민D · TSH']
    y = 380
    for t in rows:
        d.rounded_rectangle([110, y, 970, y + 100], 24, fill=(255, 255, 255), outline=(240, 200, 150), width=3)
        w = d.textlength(t, font=f(B, 40)); d.text(((W - w) / 2, y + 26), t, font=f(B, 40), fill=INK)
        y += 118
    center(d, 1010, '읽은 결과는', f(R, 44), SUB)
    center(d, 1075, '대사건강 점수에도 들어가요', f(B, 50), ORANGE)
    footer(d, 3); return im

def card4():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 150, '인터넷이 느려도', f(B, 80), INK)
    center(d, 255, '사라진 게 아니에요', f(B, 80), ORANGE)
    # 앱의 실제 안내 문구 (js/app-core.js getDailyLogSyncNoticeText 'stale')
    d.rounded_rectangle([90, 470, 990, 800], 28, fill=(255, 255, 255), outline=(240, 200, 150), width=3)
    for i, t in enumerate(['인터넷이 느려 휴대폰에 남아 있던 기록을', '먼저 보여 드려요. 빠진 사진이 있어도', '서버에는 안전하게 있어요.']):
        d.text((140, 510 + i * 62), t, font=f(R, 40), fill=INK)
    d.rounded_rectangle([140, 700, 440, 770], 35, fill=ORANGE)
    bw = d.textlength('다시 불러오기', font=f(B, 36)); d.text((290 - bw / 2, 712), '다시 불러오기', font=f(B, 36), fill=(255, 255, 255))
    center(d, 900, '식단·운동·마음 탭 위에 이렇게 알려 드려요', f(R, 42), SUB)
    center(d, 970, '서버에서 받아오면 저절로 사라져요', f(R, 42), SUB)
    footer(d, 4); return im

def card5():
    im = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(im)
    center(d, 250, '안드로이드 앱', f(B, 64), SUB)
    center(d, 350, 'Health Connect', f(B, 84), INK)
    center(d, 460, '다시 가져오기 버튼이', f(B, 72), INK)
    center(d, 560, '돌아왔어요', f(B, 72), ORANGE)
    center(d, 700, '운동 탭에서 언제든 눌러', f(R, 42), SUB)
    center(d, 765, '최신 걸음수를 가져와요', f(R, 42), SUB)
    center(d, 830, '앱 업데이트 없이, 다시 열면 적용돼요', f(R, 42), SUB)
    center(d, 1000, '프로필 링크에서 시작하세요', f(B, 50), INK)
    center(d, 1075, '가입하면 200P', f(B, 50), ORANGE)
    footer(d, 5); return im

for n, fn in enumerate([card1, card2, card3, card4, card5], 1):
    fn().save(os.path.join(HERE, f'{n}.jpg'), quality=92)
print(sorted(x for x in os.listdir(HERE) if x.endswith('.jpg')))
