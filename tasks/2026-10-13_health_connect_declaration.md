# Health Connect 권한 선언 · 데이터 보안 (1.0.17)

처음 작성 2026-10-13(1.0.10). **2026-12-03 1.0.17 로 고침.** Play Console → 앱 콘텐츠 → **Health Connect 권한**, **데이터 보안**에 넣을 문구.
코드와 맞춘 사실만 적었다 (`HealthConnectManager.kt`, `js/health-connect-*.js`, `js/health-cards.js`, `privacy.html` 1-라).

## 왜 고쳤나 (2026-11-30 거부)

- 플레이가 **1.0.15(버전 코드 18)** 업데이트를 "Android용 헬스 커넥트 권한 정책: 과도한 데이터 액세스(최소 범위 위반)" 로 거부했다.
  사유: "앱 안에서 다음 데이터 유형이 쓰이는 기능을 확인하지 못했다 — ActiveCaloriesBurned, BodyWaterMass, BoneMass, Distance, LeanBodyMass".
  - 다섯 개 모두 1.0.10 부터 쓰던 권한이고, 1.0.14 까지는 통과했다. 1.0.16 에 새로 넣은 경로·심박·속도와는 상관없다.
  - 다섯 개 모두 화면에 보이기는 한다. 다만 데이터가 있어야만 보이고(운동 카드의 칼로리·km, 체성분 기록 상세의 제지방량·골량·체수분),
    권한 창 바로 앞 앱 화면이 "오늘 걸음 수만 읽는 1차 PoC" 라고 적혀 있었다.
- 대표 결정(2026-12-03): **제지방량·골량·체수분은 뺀다. 칼로리·거리는 남기고, 보이는 곳을 선언에 적고 시연 영상을 붙여 다시 낸다.**
- 1.0.17(버전 코드 20)에서 바꾼 것
  - 매니페스트·네이티브: READ_LEAN_BODY_MASS · READ_BONE_MASS · READ_BODY_WATER_MASS 삭제.
  - 권한 창 앞 화면 문구: "걸음 수·수면·운동(칼로리·거리·경로 모양·심박·속도)을 읽어 운동 탭·마음 탭의 오늘 기록과 위젯에 보여 준다".
  - 권한 안내(개인정보) 화면 문구: 체성분 4개로 줄이고, "걸음·수면·운동은 앱을 열 때 그날 기록에 저장, 직접 넣은 값은 덮지 않음" 으로 실제 동작에 맞춤.
  - 웹은 바꾸지 않았다 — 옛 앱(1.0.16 이하)이 보내는 세 값을 계속 받는다.

## 공통 사실 (어느 칸이든 이와 어긋나게 쓰지 않는다)

- **읽기만** 한다. 쓰기·삭제 권한 없음. 백그라운드 읽기(`READ_HEALTH_DATA_IN_BACKGROUND`) 없음
- 읽는 때: 앱을 열 때, 운동 탭 "Health Connect에서 가져오기", 「📊 내 기록」 탭의 "🔗 헬스커넥트" 버튼 — 모두 앱이 앞에 있을 때
- **걸음수·수면·운동은 앱을 열 때 그날 기록에 저장**된다(2026-10-14 부터). 회원이 직접 넣은 값은 덮지 않는다
- **체성분은 칸만 채우고** 회원이 저장을 눌러야 계정(Firestore, 서울)에 저장된다
- 운동 경로는 기기 안에서 크기·위치를 알 수 없는 모양(0~1000 비율, 150점 이하)으로 바꿔 그 모양만 저장한다. 위도·경도는 기기 밖으로 나가지 않고 지도 서비스에도 보내지 않는다
- 걸음수 요약만 위젯 표시용으로 기기에 캐시
- 광고·마케팅 사용 없음, 판매 없음, 제3자 제공 없음
- 체중·체성분은 별도 민감정보(건강정보) 동의가 있어야 가져오기 버튼이 동작
- 권한 창은 두 번이다: ① 운동 탭에서 걸음수·수면·운동·칼로리·거리·경로·심박·속도 8개 ② 「📊 내 기록」 탭에서 체성분 4개(체중·체지방률·기초대사량·키). 하나를 거절해도 나머지는 동작
- 개인정보처리방침: https://habitschool.web.app/privacy (1-라), 영문 /en/privacy (1-d)

## 앱 설명 (선언 첫 칸 — "앱이 건강 데이터를 어떻게 쓰는지")

**한국어**
해빛스쿨은 식단·운동·수면·마음 습관을 매일 기록하고 건강습관 점수(미국심장협회 Life's Essential 8 기반)와
대사건강 점수로 변화를 보여 주는 습관 관리 앱입니다. Health Connect 에서 걸음수·수면·운동(칼로리·거리·경로 모양·심박·속도)을
읽어 「🏃 운동」 탭과 「🌙 마음」 탭의 그날 기록에 보여 주고 저장합니다. 체중·체지방률·기초대사량·키는 「📊 내 기록」 탭의
체성분 칸을 채우고, 회원이 저장을 눌렀을 때만 기록됩니다. 해빛스쿨은 Health Connect 에 쓰거나 지우지 않으며,
받은 데이터를 광고에 쓰거나 판매·제3자 제공하지 않습니다.

**English**
Habit School is a habit-tracking app where members log their diet, exercise, sleep and mental-wellbeing habits every
day and see their progress through a health habit score (based on the American Heart Association's Life's Essential 8)
and a metabolic health score. It reads steps, sleep and exercise (calories, distance, route shape, heart rate and speed)
from Health Connect and shows and saves them in that day's log on the '🏃 Exercise' and '🧘 Mind' tabs. Weight, body fat,
basal metabolic rate and height fill the body composition fields on the '📊 My records' tab and are saved only when the
member taps Save. Habit School never writes to or deletes from Health Connect, and does not use the data for advertising,
sell it, or share it with third parties.

## 권한별 사용 이유 — 선언 칸에 그대로 (1.0.17, 12개)

화면 이름은 앱 글자 그대로다(한국어 `index.html`·`i18n-ko.js`, 영어 `en/index.html`·`i18n-en.js`).

| 권한 | 한국어 | English |
|---|---|---|
| READ_STEPS | 「🏃 운동」 탭 「👟 오늘의 걸음수」 카드의 큰 숫자로 오늘 걸음수를 보여 주고, 건강습관 점수의 신체활동 항목과 홈 화면 위젯에 씁니다. | Shows today's step count as the large number in the '👣 Today’s steps' card on the '🏃 Exercise' tab, and uses it for the physical-activity part of the health habit score and the home-screen widget. |
| READ_EXERCISE | 오늘 한 운동을 「👟 오늘의 걸음수」 카드 아래 운동 카드(종류·운동 시간·시작 시각)로 보여 주고, 신체활동 시간을 계산합니다. | Shows today's workouts as workout cards (type, duration, start time) under the '👣 Today’s steps' card and counts active minutes for the physical-activity score. |
| READ_ACTIVE_CALORIES_BURNED | 운동 카드의 「칼로리 N kcal」 칸에 그 운동의 소모 칼로리를 보여 줍니다. | Shows the calories burned in each workout as the 'Calories N kcal' item of its workout card. |
| READ_DISTANCE | 운동 카드의 큰 「N.N km」 숫자로 이동 거리를 보여 주고, 거리와 시간으로 「페이스」를 계산합니다(거리는 걷기·달리기·자전거 등, 페이스는 걷기·달리기·러닝머신·등산). 공유 카드의 거리에도 씁니다. | Shows the distance of each workout as the large 'N.N km' figure on its workout card and calculates 'Pace' from distance and time (distance for walking, running, cycling; pace for walking, running, treadmill, hiking). Also used for the distance on the share card. |
| READ_EXERCISE_ROUTES | 걷기·달리기·자전거 운동 카드 오른쪽에 달린 길의 모양을 그립니다. 기기 안에서 크기·위치를 알 수 없는 모양으로 바꿔 그 모양만 저장하며, 위도·경도는 기기 밖으로 보내지 않고 지도 서비스에도 보내지 않습니다. | Draws the shape of a walk, run or ride on the right of its workout card. On the device the route becomes a scale-free shape and only that shape is saved; latitude and longitude never leave the device and are not sent to any map service. |
| READ_HEART_RATE | 운동하는 동안의 심박을 1분 단위로 줄여 운동 카드의 「평균 심박 N bpm」 칸과 「심박」 그래프로 보여 줍니다. | Shows heart rate during a workout, averaged per minute, as the 'Avg HR N bpm' item and the 'Heart rate' graph on the workout card. |
| READ_SPEED | 걷기·달리기·자전거의 1분 단위 속도로 운동 카드 아래 「페이스」 그래프(구간 페이스)를 그립니다. | Draws the 'Pace' graph (split pace) at the bottom of the workout card from per-minute speed for walks, runs and rides. |
| READ_SLEEP | 「🌙 마음」 탭 「💤 수면 분석」 카드에 어젯밤 수면 시간·잠든 시각·깬 시각과 수면 단계 그래프(「깸·렘·얕은·깊은」)를 보여 주고, 「어젯밤 수면 시간」 칸과 건강습관 점수의 수면 항목에 씁니다. 낮잠은 빼고, 회원이 직접 적은 값은 덮지 않습니다. | Shows last night's sleep duration, bedtime, wake time and the sleep-stage graph (Awake / REM / Light / Deep) in the '🌙 Sleep analysis' card on the '🧘 Mind' tab, and fills the 'Last night's sleep' field and the sleep part of the health habit score. Naps are excluded and a value the member typed is never overwritten. |
| READ_WEIGHT | 「📊 내 기록」 탭 「🧬 나의 체성분」 카드의 「⚖️ 체중」 칸과 「🥗 식단」 탭의 오늘 체중 칸을 채워 BMI·건강습관 점수에 씁니다. | Fills the '⚖️ Weight' field of the '🧬 My body composition' card on the '📊 My records' tab and today's weight on the '🥗 Food' tab, used for BMI and the health habit score. |
| READ_BODY_FAT | 같은 카드의 「🔥 체지방률」 칸을 채우고, 체중과 함께 「체지방량」을 계산해 대사건강 점수에 씁니다. | Fills the '🔥 Body fat (%)' field on the same card and, with weight, calculates 'Body fat mass' for the metabolic health score. |
| READ_BASAL_METABOLIC_RATE | 같은 카드의 「⚡ 기초대사량」 칸을 채웁니다. | Fills the '⚡ Basal metabolic rate' field on the same card. |
| READ_HEIGHT | 「📏 기본 정보」 카드의 「📏 키」 칸이 비어 있을 때만 채워 BMI 계산에 씁니다. | Fills '📏 Height' in the '📏 Basic info' card only when it is empty, for BMI. |

뺀 것(1.0.17): READ_LEAN_BODY_MASS · READ_BONE_MASS · READ_BODY_WATER_MASS — 선언에서도 지운다.

## 심사자 안내 (앱 액세스 / 선언의 설명 칸)

**English**
To see every Health Connect data type in use:
1. Exercise tab → '👣 Today’s steps' card → 'Import from Health Connect' → allow. Steps appear as the large number;
   each workout recorded today appears as a workout card showing distance (km), pace, calories (kcal), average heart rate,
   the route shape, and the heart-rate and pace graphs. Calories, distance, route, heart rate and speed appear only when
   the app that recorded the workout (e.g. Samsung Health with a watch) wrote them to Health Connect. Route, heart rate and
   speed are read only for walking, running, hiking and cycling workouts, and pace is shown for walking, running and hiking,
   so please check with an outdoor walk, run or ride recorded with GPS and a watch.
2. Mind tab → '🌙 Sleep analysis' card → 'Import sleep from Health Connect' shows last night's sleep and its stages.
3. My records tab → tap the score strip at the top ('💚 Healthy habits …') → tap '🔒 Health features need your consent …'
   → 'Agree and use' → '🧬 My body composition' → '🔗 Health Connect' → allow. Weight, body fat and BMR fill the card; height fills '📏 Height' in '📏 Basic info' above it.
"Today" follows the member's time zone, which starts as Korea (KST). On a device in another time zone, tap the KST badge
next to the date to switch, or sleep and workouts from your morning may count as the previous day.
A demo video is attached: <영상 링크>

## 시연 영상 — 촬영 순서 (대표)

준비: 1.0.17 을 내부 테스트로 폰에 설치. 한국 시간대 폰. 그날 워치 + 삼성 헬스로 **실외** 달리기나 걷기를 GPS 로 기록
(칼로리·거리·경로·심박·속도가 모두 Health Connect 에 들어가야 한다). 체성분 저울 앱으로 한 번 재 둔다.
화면 녹화는 1~2분이면 된다. 소리 없어도 된다.

1. 앱을 연다 → 「🏃 운동」 탭 → 「Health Connect에서 가져오기」 → 권한 창에서 허용(창에 나오는 항목이 보이게 잠깐 멈춘다).
2. 걸음 숫자를 보여 준다 → 아래 운동 카드로 내려가 **하나씩 손가락으로 짚는다**: 큰 「km」(거리) → 「페이스」 → 「칼로리 N kcal」
   → 「평균 심박」 → 오른쪽 경로 그림 → 「심박」 그래프 → 「페이스」 그래프(속도). 칼로리·km 는 거부 사유라 특히 천천히.
3. 「🌙 마음」 탭 → 「💤 수면 분석」 카드와 수면 단계 그래프(「깸·렘·얕은·깊은」).
4. 「📊 내 기록」 → 맨 위 점수 띠(「💚 건강습관 …」) → (처음이면) 「🔒 건강정보 기능은 동의가 필요해요 …」 → 「동의하고 사용하기」
   → 「🧬 나의 체성분」 → 「🔗 헬스커넥트」 → 허용
   → 체중·체지방률·체지방량·기초대사량 칸 → 위로 올려 「📏 키」 칸.
5. 영상은 YouTube 「일부 공개」 나 Google Drive 「링크가 있는 모든 사용자」 로 올려 링크를 심사자 안내에 넣는다.

## Play Console 순서 (대표)

1. **트랙 확인**: 1.0.15(18)·1.0.16(19)가 내부·비공개 테스트 트랙에 활성으로 남아 있으면 1.0.17(20)로 바꾼다
   (남아 있으면 뺀 세 권한을 아직 요청하는 셈이 된다).
2. 1.0.17 AAB 를 내부 테스트에 올려 폰에 설치 → 위 영상 촬영.
3. 앱 콘텐츠 → Health Connect 권한: 세 권한 줄 삭제, 나머지는 위 표 문구로, 경로·심박·속도 줄 추가(1.0.16 에서 안 했다면).
4. 프로덕션 새 버전 1.0.17 → 출시 노트 → 심사 제출(거부된 1.0.15 를 대체). 이의신청은 필요 없다.

## 데이터 보안 양식

**건강 및 피트니스** 카테고리
- **건강 정보**: 수집 ✅ (수면, 체성분)
- **피트니스 정보**: 수집 ✅ (걸음수, 운동 세션·칼로리·거리·심박·속도)
- **위치**: 수집 안 함 — 경로는 크기·위치를 알 수 없는 모양만 저장, 위도·경도는 기기 밖으로 나가지 않는다

두 항목 모두 같은 답:
- 공유: **아니요**
- 일시적 처리만?: **아니요** (계정에 저장)
- 필수/선택: **선택** (회원이 연동을 선택)
- 목적: **앱 기능**. **맞춤설정**은 체크하지 않는다 — 추천/개인화 광고가 아니다. 기존 걸음수 항목에 고른 목적과 맞춘다
- 전송 중 암호화: 예 / 삭제 요청 가능: 예 (기존 답 그대로)

## 남은 것

- 개인정보처리방침(`privacy.html` 66행, `en/privacy.html` 70행)에는 제지방량·골량·체수분이 남아 있다. 설치된 옛 앱(1.0.16 이하)이
  아직 이 값을 보내므로 지우지 않는다. 다음 방침 개정 때 "(Android 앱 1.0.16 이하)" 단서와 '최근 변경' 날짜를 함께 고친다.
- 세 값을 다시 읽고 싶으면, 먼저 체성분 카드에 보이는 칸을 만들고 영상으로 보여 줄 수 있게 한 뒤 넣는다.
