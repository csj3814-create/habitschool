# Health Connect 권한 선언 · 데이터 보안 (1.0.21)

> **2026-12-20 통과.** 프로덕션 24(1.0.21)가 게시됐다(2026-12-23 콘솔에서 확인). 해빛 정원을 여는 날 바꿀 세 칸: `tasks/2026-12-23_해빛정원_Play_Console_문구.md`.

> **2026-12-17 제출 완료.** 프로덕션 1.0.21(24, 100%) + 건강 앱 신고 + 로그인 세부정보 「Health Connect demo」 를 한 번에 냈다.
> 콘솔 15칸을 아래 상자와 해시로 대조했다 — 바꾼 칸은 기초 대사율·체중·체지방·운동·심박수 5개, 나머지 10칸은 12-09 그대로. 심사자 안내는 499/500자.
> 「앱 설명」 상자를 넣는 칸은 지금 양식에 없다(1단계는 기능 고르기뿐). 시연 영상은 1.0.19 것이라 명상·수면 심박 화면이 없다 —
> 심박을 못 찾았다고 하면 그 장면을 찍어 안내에 넣는다.
> 「저장」은 게시 개요에 담기만 하고, 게시 개요의 「검토를 위해 변경사항 제출」을 눌러야 나간다(아래 "저장하면 곧바로 검토로 간다" 는 옛 화면 기준).

> **2026-12-17 1.0.21 로 묶음.** 회원에게는 1.0.20 을 건너뛰고 1.0.21 하나로 낸다(새 권한 없음). 1.0.20 에서 바뀌는 **심박수** 칸에 더해,
> 체성분이 앱을 열 때 저절로 저장되므로 **기초 대사율·체중·체지방** 칸과 **운동** 칸(어제 운동), 앱 설명도 아래 상자로 함께 바꾼다.

> **2026-12-17 1.0.20 준비 — 콘솔에는 아직 저장하지 않았다.** 새 권한은 없고 심박 쓰임만 둘 늘었다(명상 심박 변화, 자는 동안 평균·최저 심박).
> 고칠 칸은 **심박수** 하나(아래 상자)와 로그인 세부정보의 짧은 안내다. 건강 앱 양식에는 임시저장이 없고 관리형 게시가 꺼져 있어
> 「저장」하면 곧바로 검토로 간다. 운영 번들(1.0.19)에는 이 기능이 없으므로 **프로덕션 1.0.20 제출과 같은 때** 저장한다(12-04 제출 34 거부와 같은 일을 피한다).
> 그 전에 개인정보처리방침(1-라)을 먼저 운영에 올린다.

처음 작성 2026-10-13(1.0.10). **2026-12-03 1.0.17, 2026-12-04 1.0.18 → 같은 날 1.0.19 로 고침.** Play Console → 앱 콘텐츠 → **건강 앱**(Health Connect 권한 질문이 이 양식 안에 있다), **데이터 보안**에 넣을 문구.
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

### 2026-12-04 — 운동 경로도 뺐다 (1.0.18)

- 1.0.17 내부 테스트로 시험 운동(Nothing X 워치, 3분 실외 달리기)을 했더니 심박은 나오고 경로는 안 나왔다.
  - READ_EXERCISE_ROUTES 는 **앱의 권한 창으로 줄 수 없다**. 안드로이드가 요청을 무시하고, Health Connect 설정
    (앱 권한 → 해빛스쿨 → 추가 액세스 → 운동 경로)이나 운동마다 뜨는 경로 동의 창(ExerciseRouteRequestContract)으로만
    받는다. 앱은 그 창을 띄우지 않았다. https://developer.android.com/reference/android/health/connect/HealthPermissions
  - **삼성 헬스는 경로를 Health Connect 에 쓰지 않는다**(삼성 개발자 블로그의 대응표에 경로가 없고, 구글 도움말도 갤럭시 워치의
    "운동 지도·경로" 는 공유되지 않는다고 적는다). 속도는 쓴다(1분보다 촘촘한지는 확인 못 했다).
    https://developer.samsung.com/health/blog/en/accessing-samsung-health-data-through-health-connect ·
    https://support.google.com/fitbit/answer/14236613
  - 심사자도 회원도 볼 수 없는 권한이라 1.0.15 와 같은 거부 사유가 된다.
- 대표 결정(2026-12-04): **경로만 뺀다. 속도는 남긴다.** 페이스 그래프는 1분 칸 두 개 이상에 값이 있어야 그려진다 —
  3분짜리 시험 운동은 칸이 둘뿐이고 하나가 비어 그래프가 없었다. 영상은 5분 넘는 운동으로 찍는다.
- 1.0.18(버전 코드 21)에서 바꾼 것
  - 매니페스트·네이티브: READ_EXERCISE_ROUTES 와 경로 읽기 삭제(웹으로 가는 `route` 자리는 비워 둔다).
  - 권한 안내 문구(한국어·영어): 운동 괄호에서 "경로 모양" 삭제.
  - 웹 운동 카드 단추: 「🗺️ 동선·심박도 가져오기」 → 「💓 심박·페이스도 가져오기」(영어 'Show my heart rate & pace'). 운영 웹 배포가 따로 필요하다.

### 2026-12-04 — 속도도 뺐다 (1.0.19)

- 1.0.18 내부 테스트로 13분(12:42~12:55) 실외 달리기를 Nothing X 워치로 기록했는데도 페이스 그래프가 나오지 않았다.
  - 저장된 1분 칸 페이스: `[563, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]`. 같은 워치의 심박은 12칸 중 11칸이 찼다 — 앱이 읽는 시간·출처 거르기는 맞다.
  - Nothing X 로 뛴 네 번(11-27 59분, 11-28 4분, 12-04 3분·13분)이 모두 **첫 칸 하나에만** 속도가 있었다. 13분·3분 달리기의 그 값은
    거리÷시간(운동 평균)과 맞는다. **Nothing X 는 운동마다 속도를 평균 하나만 Health Connect 에 쓴다**고 본다(공개 문서는 없다).
  - 페이스 그래프는 값이 있는 1분 칸이 둘 이상 이어져 있어야 선이 보인다(`js/health-cards.js` `buildSeriesSvg`). 몇 분을 뛰어도 안 된다.
  - 속도는 페이스 그래프에만 쓴다. 카드의 「페이스 N'NN"/km」 숫자는 거리·시간으로 계산한다(`formatPace`) — 속도 권한이 아니다.
  - 영상에서 쓰이는 곳을 보여 줄 수 없는 권한은 1.0.15 와 같은 거부 사유가 된다. 운영(1.0.14)은 속도를 읽은 적이 없어 회원이 잃는 것은 없다.
- 대표 결정(2026-12-04): **속도도 빼고 1.0.19 로 간다.** 심박은 남긴다(심박 그래프·평균 심박이 영상에 나온다).
- 1.0.19(버전 코드 22)에서 바꾼 것
  - 매니페스트·네이티브: READ_SPEED 와 속도 읽기 삭제(웹으로 가는 `pace` 자리는 비워 둔다. `paceSeries` 는 남겨 두었다 — 쓰지 않아 R8 이 뺀다).
  - 권한 안내 문구(한국어·영어): 운동 괄호에서 "속도" 삭제 → 「운동(칼로리·거리·심박)」.
  - 웹 운동 카드 단추: 「💓 심박·페이스도 가져오기」 → 「💓 심박도 가져오기」(영어 'Show my heart rate'). **운영 웹 배포가 따로 필요하다** —
    2026-12-04 운영(v634)은 아직 「심박·페이스도 가져오기」다. 아래 Play Console 순서 0번.
  - 페이스 그래프 그리기 코드는 남긴다 — 내부 시험판(1.0.16~1.0.18)이 저장한 기록에만 있다.
- 속도를 다시 넣으려면: 1분보다 촘촘한 속도를 실제로 쓰는 워치 앱을 Health Connect 앱(데이터 및 액세스 → 속도)에서 먼저 확인하고,
  그 워치로 그래프를 영상에 찍을 수 있을 때 넣는다.

## 공통 사실 (어느 칸이든 이와 어긋나게 쓰지 않는다)

- **읽기만** 한다. 쓰기·삭제 권한 없음. 백그라운드 읽기(`READ_HEALTH_DATA_IN_BACKGROUND`) 없음
- 읽는 때: 앱을 열 때, 운동 탭 「Health Connect에서 가져오기」, 마음 탭 「Health Connect에서 수면 가져오기」, 운동 카드 「💓 심박도 가져오기」, 「📊 내 기록」 탭 「🔗 헬스커넥트」 — 모두 앱이 앞에 있을 때
- **걸음수·수면·운동은 앱을 열 때 그날 기록에 저장**된다(2026-10-14 부터). 어제 시작한 운동은 어제 기록에 더한다(1.0.21). 회원이 직접 넣은 값은 덮지 않는다
- **체성분**: 「헬스커넥트」 단추를 누르면 칸만 채우고 회원이 저장한다. 그 단추를 한 번 쓴 폰에서는(1.0.21) 앱을 열 때 최근 30일의 가장 최근 값을 읽어 **잰 날짜로 저절로 저장**한다. 직접 넣은 날의 값은 덮지 않고, 건강정보 동의가 없으면 저장하지 않는다
- **키는 저절로 저장하지 않는다** — 단추를 누를 때만 읽는다
- 운동 경로는 읽지 않는다(1.0.18 부터), 운동 속도도 읽지 않는다(1.0.19 부터) — 위 2026-12-04 참고
- 걸음수 요약만 위젯 표시용으로 기기에 캐시
- 광고·마케팅 사용 없음, 판매 없음, 제3자 제공 없음
- 체중·체성분은 별도 민감정보(건강정보) 동의가 있어야 가져오기 버튼이 동작
- 권한 창은 두 번이다: ① 운동 탭에서 걸음수·수면·운동·칼로리·거리·심박 6개 ② 「📊 내 기록」 탭에서 체성분 4개(체중·체지방률·기초대사량·키). 하나를 거절해도 나머지는 동작
- 개인정보처리방침: https://habitschool.web.app/privacy (1-라), 영문 /en/privacy (1-d)

## 앱 설명 (선언 첫 칸 — "앱이 건강 데이터를 어떻게 쓰는지")

**한국어**
해빛스쿨은 식단·운동·수면·마음 습관을 매일 기록하고 건강습관 점수(미국심장협회 Life's Essential 8 기반)와
대사건강 점수로 변화를 보여 주는 습관 관리 앱입니다. Health Connect 에서 걸음수·수면·운동(칼로리·거리·심박)을
읽어 「운동」 탭과 「마음」 탭의 그날 기록에 보여 주고 저장합니다. 체중·체지방률·기초대사량·키는 「내 기록」 탭의
「헬스커넥트」 버튼으로 가져오며, 그 뒤로는 새로 잰 체중·체지방률·기초대사량이 앱을 열 때 잰 날짜로 저장됩니다. 해빛스쿨은 Health Connect 에 쓰거나 지우지 않으며,
받은 데이터를 광고에 쓰거나 판매·제3자 제공하지 않습니다.

**English**
Habit School is a habit-tracking app where members log their diet, exercise, sleep and mental-wellbeing habits every
day and see their progress through a health habit score (based on the American Heart Association's Life's Essential 8)
and a metabolic health score. It reads steps, sleep and exercise (calories, distance and heart rate)
from Health Connect and shows and saves them in that day's log on the 'Exercise' and 'Mind' tabs. Weight, body fat,
basal metabolic rate and height are imported with the 'Health Connect' button on the 'My records' tab; after that, new weight,
body fat and basal metabolic rate measurements are saved under the date they were taken when the app opens. Habit School never writes to or deletes from Health Connect, and does not use the data for advertising,
sell it, or share it with third parties.

## 콘솔 칸별 문구 — 「건강 앱」 2단계 「건강 데이터 권한」 (1.0.21)

2026-12-23 해빛 정원을 열며 걸음 수·운동·수면 세 칸에 정원 단락을 더해 제출했다(검토 중).
2026-12-04 정리. Play Console → 앱 콘텐츠 → 건강 앱 → 2단계 칸마다 아래 상자를 통째로 붙여 넣는다(영어 다음 한국어).
화면 이름은 앱 글자 그대로다(한국어 `index.html`, 영어 `en/index.html`·`js/i18n-en.js`·`js/health-cards.js`).
**아이콘(이모지)은 넣지 않는다.** 예전에 통과한 문구에도 없었고, 같은 칸이라도 언어마다 아이콘이 달라(예: 걸음 카드) 헷갈리게 만든다. 심사자는 글자로 찾는다.
예전 문구는 위치를 "profile" 이라고 적었다 — 실제로는 「내 기록」 탭이다. 이번 거부가 '쓰이는 곳을 확인하지 못함' 이라 칸마다 누르는 순서를 적는다.

### 신체 측정

**기초 대사율 (READ_BASAL_METABOLIC_RATE)**
```
Habit School fills the 'Basal metabolic rate' field of the 'My body composition' card with the latest value from Health Connect.

Where to see it: 'My records' tab → tap the score strip at the top ('Healthy habits …') → (first time) 'Health features need your consent …' → 'Agree and use' → 'My body composition' card → 'Health Connect' button → allow.

The button fills the fields and the member taps Save. After that first import, a new measurement is saved under the date it was taken when the app opens, without overwriting values the member entered. Read only while the app is open; never written or deleted. Not used for advertising, sold, or shared with third parties.

「내 기록」 탭 「나의 체성분」 카드의 「기초대사량」 칸을 Health Connect 최신 값으로 채웁니다.
보는 곳: 「내 기록」 탭 → 맨 위 점수 띠(「건강습관 …」) → (처음이면) 「건강정보 기능은 동의가 필요해요 …」 → 「동의하고 사용하기」 → 「나의 체성분」 카드 → 「헬스커넥트」 버튼 → 허용.
버튼을 누르면 칸을 채우고 회원이 저장합니다. 그렇게 한 번 가져온 뒤에는 새로 잰 값을 앱을 열 때 잰 날짜로 저장하며, 회원이 직접 넣은 값은 덮지 않습니다. 앱을 쓰는 동안에만 읽고 쓰거나 지우지 않습니다. 광고에 쓰거나 판매·제3자 제공하지 않습니다.
```

**체중 (READ_WEIGHT)**
```
Habit School fills the 'Weight' field of the 'My body composition' card and today's weight on the 'Food' tab with the latest value from Health Connect, and uses it for BMI and the health habit score.

Where to see it: 'My records' tab → tap the score strip at the top ('Healthy habits …') → (first time) 'Health features need your consent …' → 'Agree and use' → 'My body composition' card → 'Health Connect' button → allow.

The button fills the fields and the member taps Save. After that first import, a new measurement is saved under the date it was taken when the app opens, without overwriting values the member entered. Read only while the app is open; never written or deleted. Not used for advertising, sold, or shared with third parties.

「나의 체성분」 카드의 「체중」 칸과 「식단」 탭의 오늘 체중 칸을 Health Connect 최신 값으로 채워 BMI·건강습관 점수에 씁니다.
보는 곳: 「내 기록」 탭 → 맨 위 점수 띠(「건강습관 …」) → (처음이면) 「건강정보 기능은 동의가 필요해요 …」 → 「동의하고 사용하기」 → 「나의 체성분」 카드 → 「헬스커넥트」 버튼 → 허용.
버튼을 누르면 칸을 채우고 회원이 저장합니다. 그렇게 한 번 가져온 뒤에는 새로 잰 값을 앱을 열 때 잰 날짜로 저장하며, 회원이 직접 넣은 값은 덮지 않습니다. 앱을 쓰는 동안에만 읽고 쓰거나 지우지 않습니다. 광고에 쓰거나 판매·제3자 제공하지 않습니다.
```

**체지방 (READ_BODY_FAT)**
```
Habit School fills the 'Body fat (%)' field of the 'My body composition' card with the latest value from Health Connect and, with weight, calculates 'Body fat mass' for the metabolic health score.

Where to see it: 'My records' tab → tap the score strip at the top ('Healthy habits …') → (first time) 'Health features need your consent …' → 'Agree and use' → 'My body composition' card → 'Health Connect' button → allow.

The button fills the fields and the member taps Save. After that first import, a new measurement is saved under the date it was taken when the app opens, without overwriting values the member entered. Read only while the app is open; never written or deleted. Not used for advertising, sold, or shared with third parties.

「나의 체성분」 카드의 「체지방률」 칸을 Health Connect 최신 값으로 채우고, 체중과 함께 「체지방량」을 계산해 대사건강 점수에 씁니다.
보는 곳: 「내 기록」 탭 → 맨 위 점수 띠(「건강습관 …」) → (처음이면) 「건강정보 기능은 동의가 필요해요 …」 → 「동의하고 사용하기」 → 「나의 체성분」 카드 → 「헬스커넥트」 버튼 → 허용.
버튼을 누르면 칸을 채우고 회원이 저장합니다. 그렇게 한 번 가져온 뒤에는 새로 잰 값을 앱을 열 때 잰 날짜로 저장하며, 회원이 직접 넣은 값은 덮지 않습니다. 앱을 쓰는 동안에만 읽고 쓰거나 지우지 않습니다. 광고에 쓰거나 판매·제3자 제공하지 않습니다.
```

**키 (READ_HEIGHT)**
```
Habit School reads the latest height from Health Connect and uses it for the BMI in the health habit score. If 'Height' in the 'Basic info' card on the 'My records' tab is empty, it fills it in; if a height is already entered, it keeps it and shows the Health Connect height, and if the two differ, it offers a button to switch to it.

Where to see it: 'My records' tab → tap the score strip at the top ('Healthy habits …') → (first time) 'Health features need your consent …' → 'Agree and use' → 'My body composition' card → 'Health Connect' button → allow. The last paragraph of the green result box states the height read from Health Connect (demo video linked in the App access instructions, 1:20 to 1:30, Korean screen 'Health Connect 에서 키 …'; on an English device it starts 'Height read from Health Connect' or 'Health Connect height').

Values only fill the fields; they are saved to the member's account only when the member taps Save. Read only while the app is open; never written or deleted. Not used for advertising, sold, or shared with third parties.

Health Connect 최신 키를 읽어 건강습관 점수의 BMI 계산에 씁니다. 「기본 정보」 카드의 「키」 칸이 비어 있으면 채우고, 이미 넣은 키가 있으면 그대로 두고 Health Connect 키를 보여 주며, 다르면 그 키로 바꾸는 단추를 둡니다.
보는 곳: 「내 기록」 탭 → 맨 위 점수 띠(「건강습관 …」) → (처음이면) 「건강정보 기능은 동의가 필요해요 …」 → 「동의하고 사용하기」 → 「나의 체성분」 카드 → 「헬스커넥트」 버튼 → 허용. 초록 결과 상자의 마지막 단락이 Health Connect 에서 읽은 키를 알려 줍니다(로그인 세부정보(App access) 안내에 넣은 시연 영상 1:20~1:30).
칸만 채우고, 회원이 저장을 누를 때만 계정에 저장합니다. 앱을 쓰는 동안에만 읽고 쓰거나 지우지 않습니다. 광고에 쓰거나 판매·제3자 제공하지 않습니다.
```

**제지방량 · 골량 · 체수분 (READ_LEAN_BODY_MASS · READ_BONE_MASS · READ_BODY_WATER_MASS)** — 세 칸 모두 같은 문구.
거부된 1.0.15(18)가 프로덕션 트랙에 남아 있어 목록에 보인다. 1.0.19 로 프로덕션 새 버전을 만들면 빠진다.
```
Removed in version 1.0.17 (versionCode 20). Only the older versions that this release replaces still request it; the app no longer reads this data type.

1.0.17(버전 코드 20)에서 뺀 권한입니다. 이번 출시로 대체되는 옛 버전만 요청하며, 앱은 더 이상 이 데이터를 읽지 않습니다.
```

### 작업 · 심박

**걸음 수 (READ_STEPS)**
```
Habit School shows today's step count as the large number in the 'Today's steps' card on the 'Exercise' tab, and uses it for the physical-activity part of the health habit score and the home-screen widget. Steps are saved to that day's log when the app opens, without overwriting a value the member typed.

Where to see it: 'Exercise' tab → 'Today's steps' card → 'Import from Health Connect' (after the first import it reads 'Refresh from Health Connect') → allow.

Optional game: if the member agrees on a separate consent screen to connect 'Haebit Garden' (a habit game run by the same operator at game.habitschool.kr), a day with 8,000 steps or more counts as a day the exercise habit was done, and only that yes/no for each date is sent to the game, where the member's garden grows as a reward for keeping healthy habits. The step count is not sent, nor is the fact that it came from Health Connect. Classmates in the game see group totals only. The member can disconnect at any time on the same card.
Where to see it (Korean screens only): tap your name at the top left → '친구·초대' → '해빛 정원' card → '해빛 정원 가기' → consent screen.

Read only while the app is open; never written or deleted. Not used for advertising, sold, or shared with third parties.

「운동」 탭 「오늘의 걸음수」 카드의 큰 숫자로 오늘 걸음 수를 보여 주고, 건강습관 점수의 신체활동 항목과 홈 화면 위젯에 씁니다. 앱을 열 때 그날 기록에 저장하며, 회원이 직접 넣은 값은 덮지 않습니다.
보는 곳: 「운동」 탭 → 「오늘의 걸음수」 카드 → 「Health Connect에서 가져오기」(한 번 가져온 뒤에는 「Health Connect 다시 가져오기」) → 허용.
선택 게임: 회원이 따로 뜨는 동의 화면에서 「해빛 정원」(같은 운영자가 game.habitschool.kr 에서 운영하는 습관 게임) 연결에 동의하면, 하루 8,000보 이상인 날은 운동 습관을 한 날로 치고 날짜별로 했는지 안 했는지만 게임에 알려 건강 습관을 이어 간 만큼 정원이 자라게 합니다. 걸음 수는 보내지 않고, Health Connect 에서 왔다는 것도 알리지 않습니다. 게임 속 반 친구에게는 합계만 보입니다. 연결은 같은 카드에서 언제든 끊을 수 있습니다.
보는 곳(한국어 화면에만 있음): 맨 위 왼쪽 이름 → 「친구·초대」 → 「해빛 정원」 카드 → 「해빛 정원 가기」 → 동의 화면.
앱을 쓰는 동안에만 읽고 쓰거나 지우지 않습니다. 광고에 쓰거나 판매·제3자 제공하지 않습니다.
```

**운동 (READ_EXERCISE)**
```
Habit School shows each workout recorded today as a workout card (a workout done yesterday is added to yesterday's log) (type, duration, start time) at the bottom of the 'Today's steps' card on the 'Exercise' tab, and counts active minutes for the physical-activity part of the health habit score. For members of a running group, a run read from Health Connect (e.g. recorded with a watch; distance and time) can also count as that day's group check-in (1 km or more, at 12 min/km or faster) and is added to the member's weekly running mileage.

Where to see it: 'Exercise' tab → 'Today's steps' card → 'Import from Health Connect' (after the first import it reads 'Refresh from Health Connect') → allow.

Optional game: if the member agrees on a separate consent screen to connect 'Haebit Garden' (a habit game run by the same operator at game.habitschool.kr), a day with a workout of 10 minutes or more counts as a day the exercise habit was done, and only that yes/no for each date is sent to the game, where the member's garden grows as a reward for keeping healthy habits. The workout type, duration, distance and other figures are not sent, nor is the fact that it came from Health Connect. Classmates in the game see group totals only. The member can disconnect at any time on the same card.
Where to see it (Korean screens only): tap your name at the top left → '친구·초대' → '해빛 정원' card → '해빛 정원 가기' → consent screen.

Read only while the app is open; never written or deleted. Not used for advertising, sold, or shared with third parties.

오늘 한 운동을 「운동」 탭 「오늘의 걸음수」 카드 맨 아래 운동 카드(종류·운동 시간·시작 시각)로 보여 주고(어제 한 운동은 어제 기록에 더함), 건강습관 점수의 신체활동 시간을 계산합니다. 달리기 모임 회원은 Health Connect 에서 읽은 달리기(예: 워치 기록, 거리·시간)가 그날 모임 인증(1km 이상, 1km에 12분 안)에도 쓰이고 이번 주 러닝 마일리지에도 더해집니다.
보는 곳: 「운동」 탭 → 「오늘의 걸음수」 카드 → 「Health Connect에서 가져오기」(한 번 가져온 뒤에는 「Health Connect 다시 가져오기」) → 허용.
선택 게임: 회원이 따로 뜨는 동의 화면에서 「해빛 정원」(같은 운영자가 game.habitschool.kr 에서 운영하는 습관 게임) 연결에 동의하면, 10분 이상 운동한 날은 운동 습관을 한 날로 치고 날짜별로 했는지 안 했는지만 게임에 알려 건강 습관을 이어 간 만큼 정원이 자라게 합니다. 운동 종류·시간·거리 같은 내용은 보내지 않고, Health Connect 에서 왔다는 것도 알리지 않습니다. 게임 속 반 친구에게는 합계만 보입니다. 연결은 같은 카드에서 언제든 끊을 수 있습니다.
보는 곳(한국어 화면에만 있음): 맨 위 왼쪽 이름 → 「친구·초대」 → 「해빛 정원」 카드 → 「해빛 정원 가기」 → 동의 화면.
앱을 쓰는 동안에만 읽고 쓰거나 지우지 않습니다. 광고에 쓰거나 판매·제3자 제공하지 않습니다.
```

**활동 칼로리 (READ_ACTIVE_CALORIES_BURNED)**
```
Habit School shows the calories burned in each workout as the 'Calories N kcal' item on its workout card on the 'Exercise' tab.

Where to see it: 'Exercise' tab → 'Today's steps' card → 'Import from Health Connect' (after the first import it reads 'Refresh from Health Connect') → allow → the workout card below. It appears when the app that recorded the workout (e.g. Garmin Connect or Nothing X with a watch) saved active calories to Health Connect.

Read only while the app is open; never written or deleted. Not used for advertising, sold, or shared with third parties.

「운동」 탭 운동 카드의 「칼로리 N kcal」 칸에 그 운동의 소모 칼로리를 보여 줍니다.
보는 곳: 「운동」 탭 → 「오늘의 걸음수」 카드 → 「Health Connect에서 가져오기」(한 번 가져온 뒤에는 「Health Connect 다시 가져오기」) → 허용 → 아래 운동 카드. 운동을 기록한 앱(예: 워치와 Garmin Connect·Nothing X)이 활동 칼로리를 Health Connect에 넣었을 때 보입니다.
앱을 쓰는 동안에만 읽고 쓰거나 지우지 않습니다. 광고에 쓰거나 판매·제3자 제공하지 않습니다.
```

**거리 (READ_DISTANCE)**
```
Habit School shows the distance of each workout as the large km figure (e.g. '1 km') on its workout card on the 'Exercise' tab, and calculates 'Pace' from distance and time for walking, running, treadmill and hiking. Also used for the distance on the member's share card, and, for members of a running group, for that day's group check-in and the weekly running mileage.

Where to see it: 'Exercise' tab → 'Today's steps' card → 'Import from Health Connect' (after the first import it reads 'Refresh from Health Connect') → allow → the workout card below. It appears when the app that recorded the workout (e.g. Nothing X or Samsung Health with a watch) saved distance to Health Connect.

Read only while the app is open; never written or deleted. Not used for advertising, sold, or shared with third parties.

「운동」 탭 운동 카드의 큰 km 숫자(예: 「1 km」)로 이동 거리를 보여 주고, 걷기·달리기·러닝머신·등산은 거리와 시간으로 「페이스」를 계산합니다. 공유 카드의 거리에도 쓰고, 달리기 모임 회원은 그날 모임 인증과 이번 주 러닝 마일리지에도 씁니다.
보는 곳: 「운동」 탭 → 「오늘의 걸음수」 카드 → 「Health Connect에서 가져오기」(한 번 가져온 뒤에는 「Health Connect 다시 가져오기」) → 허용 → 아래 운동 카드. 운동을 기록한 앱(예: 워치와 Nothing X·삼성 헬스)이 거리를 Health Connect에 넣었을 때 보입니다.
앱을 쓰는 동안에만 읽고 쓰거나 지우지 않습니다. 광고에 쓰거나 판매·제3자 제공하지 않습니다.
```

**운동 경로 (READ_EXERCISE_ROUTES)** — 1.0.18 에서 뺐다. 1.0.16·1.0.17 내부 테스트 빌드만 요청했다(프로덕션 1.0.15 에는 없다). 내부에서 1.0.18 이 1.0.17 을 대체했으면 칸은 이미 없을 수 있다 — 보이면 이 문구.
```
Removed in version 1.0.18 (versionCode 21). Only internal-test builds (1.0.16 and 1.0.17) requested it, never a production version; the app no longer reads exercise routes.

1.0.18(버전 코드 21)에서 뺀 권한입니다. 내부 테스트 빌드(1.0.16·1.0.17)만 요청했고 프로덕션 버전은 요청한 적이 없으며, 앱은 더 이상 운동 경로를 읽지 않습니다.
```

**속도 (READ_SPEED)** — 1.0.19 에서 뺐다. 1.0.16~1.0.18 내부 테스트 빌드만 요청했고 지금은 내부의 1.0.18(21)만 요청한다(프로덕션 1.0.15 에는 없다). 내부 테스트를 1.0.19 로 바꾸면 칸이 사라진다 — 그 전에 칸이 보이면 이 문구.
```
Removed in version 1.0.19 (versionCode 22). Only internal-test builds (1.0.16 to 1.0.18) requested it, never a production version; the app no longer reads speed. The pace on the workout card is calculated from distance and time (see Distance).

1.0.19(버전 코드 22)에서 뺀 권한입니다. 내부 테스트 빌드(1.0.16~1.0.18)만 요청했고 프로덕션 버전은 요청한 적이 없으며, 앱은 더 이상 속도를 읽지 않습니다. 운동 카드의 페이스는 거리와 시간으로 계산합니다(거리 참고).
```

**심박수 (READ_HEART_RATE)**
```
Habit School shows heart rate during a walk, run, hike or ride, averaged per minute, as the 'Avg HR N bpm' item and the 'Heart rate' graph on its workout card on the 'Exercise' tab. It also shows two more readings on the 'Mind' tab, to the member only: (1) average and lowest heart rate during last night's sleep on the sleep card, and (2) how heart rate changed from the start to the end of a meditation the member did in the app. This is read the next time the member opens the app, or when the member taps 'See watch heart rate change' after finishing. Heart rate is read only for the time of that workout, that sleep, or that meditation (from 2 minutes before it to 1 minute after).

Where to see it: 'Exercise' tab → 'Today's steps' card → 'Import from Health Connect' (after the first import it reads 'Refresh from Health Connect') → allow → the card of a workout recorded with a watch. Sleep: 'Mind' tab → 'Sleep analysis' card → 'Avg HR asleep' and 'Lowest HR' at the bottom of the sleep card (shown when the watch recorded heart rate during that sleep). Meditation: 'Mind' tab → 'Today's meditation' card → finish a session → 'See watch heart rate change' (or reopen the app after the watch has synced).

These readings describe the member's own record; the app gives no diagnosis or medical judgement and awards no points for them. Sleep and meditation heart rate are never shown to other members.

Read only while the app is open; never written or deleted. Not used for advertising, sold, or shared with third parties.

「운동」 탭 걷기·달리기·등산·자전거 운동 카드에 운동하는 동안의 심박을 1분 단위로 줄여 「평균 심박 N bpm」 칸과 「심박」 그래프로 보여 줍니다. 「마음」 탭에서는 본인에게만 두 가지를 더 보여 줍니다. (1) 어젯밤 자는 동안의 평균·가장 낮은 심박(수면 카드), (2) 앱에서 한 명상의 처음과 끝 심박 변화. 명상한 뒤 앱을 다시 열 때, 또는 명상을 마치고 「워치 심박 변화 보기」를 누를 때 읽습니다. 그 운동·그 수면·그 명상(앞 2분부터 뒤 1분까지) 시간의 심박만 읽습니다.
보는 곳: 「운동」 탭 → 「오늘의 걸음수」 카드 → 「Health Connect에서 가져오기」(한 번 가져온 뒤에는 「Health Connect 다시 가져오기」) → 허용 → 워치로 기록한 운동 카드. 수면은 「마음」 탭 → 「수면 분석」 카드의 수면 카드 맨 아래 「자는 동안 평균 심박」·「가장 낮은 심박」(그 수면 동안 워치가 심박을 쟀을 때 보입니다). 명상은 「마음」 탭 → 「오늘의 명상」 카드 → 명상을 마친 뒤 「워치 심박 변화 보기」(또는 워치가 동기화된 뒤 앱을 다시 열기).
본인의 기록을 보여 줄 뿐 진단이나 의학적 판단을 하지 않고, 포인트를 주지도 않습니다. 수면·명상 심박은 다른 회원에게 보이지 않습니다.
앱을 쓰는 동안에만 읽고 쓰거나 지우지 않습니다. 광고에 쓰거나 판매·제3자 제공하지 않습니다.
```

### 수면

**수면 (READ_SLEEP)**
```
Habit School shows last night's sleep duration, bedtime and wake time, plus the sleep-stage graph (Awake / REM / Light / Deep) when the sleep app saved stages to Health Connect, in the 'Sleep analysis' card on the 'Mind' tab, and fills the 'Last night's sleep' field and the sleep part of the health habit score. Naps are excluded and a value the member typed is never overwritten.

Where to see it: Sleep is one of the six permissions in the Health Connect dialog of the 'Exercise' tab. Then 'Mind' tab → 'Sleep analysis' card. 'Import sleep from Health Connect' reads it again (and opens the same dialog if Health Connect is not connected yet).

Optional game: if the member agrees on a separate consent screen to connect 'Haebit Garden' (a habit game run by the same operator at game.habitschool.kr), a day with a night's sleep record counts as a day the mind habit was done, and only that yes/no for each date is sent to the game, where the member's garden grows as a reward for keeping healthy habits. Sleep times, duration and stages are not sent, nor is the fact that it came from Health Connect. Classmates in the game see group totals only. The member can disconnect at any time on the same card.
Where to see it (Korean screens only): tap your name at the top left → '친구·초대' → '해빛 정원' card → '해빛 정원 가기' → consent screen.

Read only while the app is open; never written or deleted. Not used for advertising, sold, or shared with third parties.

「마음」 탭 「수면 분석」 카드에 어젯밤 수면 시간·잠든 시각·깬 시각을, 수면 앱이 Health Connect 에 단계를 남겼으면 수면 단계 그래프(깸·렘·얕은 잠·깊은 잠)도 보여 주고, 「어젯밤 수면 시간」 칸과 건강습관 점수의 수면 항목에 씁니다. 낮잠은 빼고, 회원이 직접 적은 값은 덮지 않습니다.
보는 곳: 수면은 「운동」 탭 Health Connect 권한 창의 6개 중 하나입니다. 허용한 뒤 「마음」 탭 → 「수면 분석」 카드. 「Health Connect에서 수면 가져오기」는 다시 읽어 옵니다(Health Connect를 아직 연결하지 않았으면 같은 권한 창이 뜹니다).
선택 게임: 회원이 따로 뜨는 동의 화면에서 「해빛 정원」(같은 운영자가 game.habitschool.kr 에서 운영하는 습관 게임) 연결에 동의하면, 밤잠 기록이 있는 날은 마음 습관을 한 날로 치고 날짜별로 했는지 안 했는지만 게임에 알려 건강 습관을 이어 간 만큼 정원이 자라게 합니다. 잠든 시각·수면 시간·수면 단계는 보내지 않고, Health Connect 에서 왔다는 것도 알리지 않습니다. 게임 속 반 친구에게는 합계만 보입니다. 연결은 같은 카드에서 언제든 끊을 수 있습니다.
보는 곳(한국어 화면에만 있음): 맨 위 왼쪽 이름 → 「친구·초대」 → 「해빛 정원」 카드 → 「해빛 정원 가기」 → 동의 화면.
앱을 쓰는 동안에만 읽고 쓰거나 지우지 않습니다. 광고에 쓰거나 판매·제3자 제공하지 않습니다.
```

## 심사자 안내 (로그인 세부정보 = App access)

아래 긴 판은 참고용 원문이다 — 붙이지 않는다(약 1,900자라 500자 칸에 들어가지 않는다). 붙이는 것은 그 아래 짧은 판이다.

```
To see every Health Connect data type in use:
1. 'Exercise' tab → 'Today's steps' card → 'Import from Health Connect' (after the first import it reads 'Refresh from Health Connect') → allow. Steps appear as the large number; each workout recorded today appears as a workout card showing distance (km), pace (calculated from distance and time), calories (kcal), average heart rate and the heart-rate graph. Calories, distance and heart rate appear only when the app that recorded the workout (e.g. a watch's companion app) wrote them to Health Connect. Heart rate is read only for walking, running, hiking and cycling workouts, so please check with a walk or run of a few minutes recorded with a watch.
2. 'Mind' tab → 'Sleep analysis' card shows last night's sleep from Health Connect (Sleep is allowed in the dialog of step 1); the sleep-stage graph appears when the sleep app saved stages. 'Import sleep from Health Connect' reads it again.
3. 'My records' tab → tap the score strip at the top ('Healthy habits …') → (first time only) tap 'Health features need your consent …' → 'Agree and use' → 'My body composition' card → 'Health Connect' button → allow. Weight, body fat and basal metabolic rate fill the card; the last paragraph of the green result box states the height read from Health Connect (it fills 'Height' in 'Basic info' if empty; otherwise it states the Health Connect height and, if different, offers a button to switch). This needs a height record and a weight (or body fat or BMR) record in Health Connect. If a notice says the data is older than the saved record, tap 'Fill in these values anyway'.
"Today" follows the member's time zone, which starts as Korea (KST). On a device in another time zone, tap the KST badge next to the date to switch, or sleep and workouts from your morning may count as the previous day.
A demo video is attached: https://youtu.be/QTPXzYrnFIc
```

넣는 곳: 정책 및 프로그램 → 앱 콘텐츠 → 「로그인 세부정보」(영문 콘솔 App access) → 관리.
기존 로그인 안내는 그대로 둔다 — 그 「기타 정보」 칸은 500자 제한이고 로그인 도움말로 이미 약 450자가 차 있어 더 넣을 수 없다
(tasks/2026-08-26_play_store_listing_and_reviewer_access.md 「기타 정보 입력란은 500자 제한」). 같은 화면에서 안내를 하나 더 추가해
(영문 콘솔 「Add instructions」, 이름 예: Health Connect demo — 계정 칸을 꼭 채워야 하면 기존 안내와 같은 심사 계정)
그 「기타 정보」 칸에 아래 짧은 판을 붙인다(youtu.be 링크를 넣어 약 443자, 500자 안). 위 긴 판은 참고용이라 붙이지 않는다.
영상 링크는 youtu.be 짧은 주소로 넣고, 링크 끝에 붙는 꼬리는 지운다 — YouTube 공유 링크의 「?si=…」,
Google Drive 링크의 「/view」 뒤 「?usp=…」(Drive …/view 로 끝내면 약 485자).

```
1) Exercise tab > Today's steps > Import (or Refresh) from Health Connect: steps; workout cards: km, pace, kcal, avg HR and HR graph (watch-recorded walk or run).
2) Mind tab > Sleep analysis: sleep, avg/lowest HR. Today's meditation > finish > See watch heart rate change.
3) My records tab > score strip > (first time) tap the consent note > Agree and use > My body composition > Health Connect: weight, body fat, BMR; height in the result box's last paragraph.
Video: https://youtu.be/QTPXzYrnFIc
```

관리형 게시가 꺼져 있어(2026-12-04 확인) 저장한 변경은 빠른 검사 뒤 곧바로 검토로 넘어간다. 로그인 세부정보(App access)의 새 안내는 영상 링크가 생긴 뒤, 프로덕션 1.0.19 와 같은 때 저장한다.

## 시연 영상 — 촬영 순서 (대표)

준비: 1.0.19 를 내부 테스트로 폰에 설치. 한국 시간대 폰. **그날** 워치로 달리기나 걷기를 **3분 넘게** 기록
(칼로리·거리·심박이 Health Connect 에 들어가야 한다. 심박 그래프는 값 있는 1분 칸이 둘 이상 이어져 있어야 선이 보인다). 앱은 오늘 0시 이후 운동만 읽으니,
같은 날 이미 뛴 기록이 있으면 다시 뛰지 않아도 된다.
2026-12-04 영상 세 개(1.0.17·1.0.18·3차 8uJIPtlRTN0)는 권한 창에 「속도」가 보여(7개) 1.0.19 로 다시 찍는다. 1.0.19 운동 창은 6개다.
찍기 전에 폰 설정 → 애플리케이션 → 해빛스쿨에서 버전이 1.0.19 인지 본다. 3차 영상의 순서·장면은 아래 두 가지만 빼고 그대로 쓰면 된다.
갤러리 「이번 주 열심 학생」 처럼 다른 회원 이름이 보이는 장면은 찍지 않는다.
운동 탭의 「운동 인증샷」(삼성 헬스 지도 캡처)·「운동 영상」 칸까지 내려가지 않는다 — 지도 위 경로선이 1.0.18 에서 뺀 운동 경로 권한을 쓰는 것처럼 보인다.
**자정 가까이 찍지 않는다.** 2026-12-05 0시 직후 촬영(1.0.19, 6개 창은 맞았다)은 허용하자 날이 바뀌어 0보·운동 없음으로 읽혀,
칼로리·거리 카드가 허용 전 화면에만 남았다. 합친 편집본은 marketing/video/play_review/healthconnect_demo_1.0.19.mp4(검토 의견: 다시 찍는 편이 낫다).
2026-12-08 4차(youtube.com/shorts/QcYY3XunNjo, 123초, 21:59 촬영, v634)는 쓸 만하다: 운동 권한 창 6개(속도 없음) → 허용 뒤 3,333보·
달리기 1km·칼로리 73kcal·평균 심박 125bpm·심박 그래프, 수면 10시간 20분(Samsung Health), 체성분 권한 창 4개 → 체중·체지방률·체지방량·
기초대사량이 Health Connect 값(Fitdays 12-01)으로 채워짐. 아쉬운 점 둘: ① 허용 직후 27~31초 「Health Connect 동기화에 실패했어요」 창
(HealthConnectPermissionActivity.performSync 의 첫 syncTodaySteps 가 예외 — 「다시 동기화」로 바로 성공했다. 새 권한이 필요 없으니 다음 앱 업데이트 때 한 번 더 시도하게 고칠 것),
② 키 칸에 184cm 가 있어 키를 읽는 장면이 없다. 운동 인증샷 칸은 비어 있어 지도는 나오지 않았다.
**촬영 전에 권한을 비운다**: 이 폰은 1.0.17 에서 이미 허용해 권한 창이 다시 뜨지 않는다. Health Connect 설정 → 앱 권한 → 해빛스쿨 →
「모두 삭제」(「해빛스쿨 데이터도 삭제」 체크는 하지 않아도 된다 — 해빛스쿨은 쓰지 않아 지울 데이터가 없다. 또는 앱을 지웠다 다시 설치).
그래야 운동 탭의 6개 창과 내 기록 탭의 4개 창이 영상에 나온다.
오늘 걸음을 이미 가져왔으면 단추가 「Health Connect 다시 가져오기」로 보인다 — 같은 단추다.
체성분은 키 장면 때문에 꼭 찍는다(2026-12-08 — 키 읽기 권한이 쓰이는 것을 영상으로 보여야 한다). 키 문장은 Health Connect 에
키 기록과 체중(또는 체지방률·기초대사량) 기록이 **둘 다** 있어야 나온다 — 체중이 없으면 「최근 180일 체성분 기록이 없어요」만 뜬다.
체성분 체중계가 없으면 삼성 헬스에서 체중을 직접 입력해 둔다.
화면 녹화는 1~2분이면 된다. 소리 없어도 된다.

1. 앱을 연다 → 「🏃 운동」 탭 → 「Health Connect에서 가져오기」 → 권한 창에서 허용(창에 나오는 항목이 보이게 잠깐 멈춘다).
2. 걸음 숫자를 보여 준다 → 아래 운동 카드로 내려가 **하나씩 손가락으로 짚는다**: 큰 「km」(거리) → 「페이스」 → 「칼로리 N kcal」
   → 「평균 심박」 → 「심박」 그래프. 칼로리·km 는 거부 사유라 특히 천천히.
   카드 전체(칼로리 줄·심박 그래프)가 아래 주황 저장 띠 위로 올라오게 내려서 2~3초 멈춘다 — 12-05 영상은 칼로리 줄이 띠에 반쯤 가렸다.
3. 「🌙 마음」 탭 → 「💤 수면 분석」 카드와 수면 단계 그래프(「깸·렘·얕은·깊은」).
4. 「📊 내 기록」 → 맨 위 점수 띠(「💚 건강습관 …」) → (처음이면) 「🔒 건강정보 기능은 동의가 필요해요 …」 → 「동의하고 사용하기」
   → 「🧬 나의 체성분」 → 「🔗 헬스커넥트」 → 허용
   → 체중·체지방률·체지방량·기초대사량 칸 → 위로 올려 「📏 키」 칸.
   키는 칸이 비어 있을 때만 채운다(js/app-core.js applyPendingBodyCompositionImport). 3차·4차 영상은 184cm 가 이미 있어
   결과 문구에 「키」가 없었다. **키 칸을 지우는 방법은 통하지 않는다**(2026-12-08 5차 mobizen_20261208_223249 로 확인):
   비운 채 저장해도 저장된 키는 지워지지 않고(app-core.js 18370 「비워둔 채 저장했다고 해서 이미 넣은 값을 지우지는 않는다」),
   「🔗 헬스커넥트」를 누르면 앱이 다시 열리며 저장된 키 184cm 가 칸을 먼저 채운 뒤 Health Connect 값을 넣는다(19126 주석).
   그래서 키가 한 번 저장된 회원은 Health Connect 키를 읽는 장면을 찍을 수 없다. 네이티브는 키 기록을 10년 안에서 읽어
   hcHeight 로 넘긴다(HealthConnectManager.kt 128·452) — 화면에 보이려면 웹을 고치거나(칸이 차 있어도 Health Connect 키를 문구에
   적기) 키가 저장되지 않은 계정으로 찍거나, READ_HEIGHT 를 빼야 한다.
   **2026-12-08 대표: 웹을 고친다.** 초록 결과 상자 끝에 늘 키 문장을 단다(js/health-connect-body.js compareHealthConnectHeight) —
   비었으면 「Health Connect 에서 키 Xcm 를 읽어 기본 정보에 채웠어요. 저장하면 건강습관 점수의 BMI 에 써요.」,
   같으면 「Health Connect 에서 키 184cm 를 읽었어요. 넣어 둔 키와 같아 그 키 그대로 건강습관 점수의 BMI 에 써요.」,
   다르면 「Health Connect 의 키는 Xcm 예요. 넣어 둔 184cm 를 그대로 뒀어요. 바꾸면 BMI 도 새 키로 계산해요.」와
   「Health Connect 키 Xcm 로 바꾸기」 단추(누르면 「키를 Health Connect 의 Xcm 로 바꿨어요. 저장하면 BMI 에 이 키를 써요.」).
   **찍기 전에 Health Connect 에 키·체중 기록이 있는지 본다**: Health Connect → 데이터 및 액세스 → 신체 측정 → 키, 체중.
   없거나 오래됐으면(30일 넘게 — 해빛스쿨은 과거 기록 권한이 없어 그보다 앞선 기록은 못 읽을 수 있다) 삼성 헬스나 체중계 앱에서
   키를 새로 넣고 Health Connect 에 넘어왔는지 다시 본다. 권한은 앞의 「모두 삭제」로 비운다.
   운영에 올린 뒤 체성분 부분만 다시 찍는다: 「🔗 헬스커넥트」 → (예전 기록 안내가 뜨면 「그래도 이 값으로 채우기」)
   → 초록 상자 끝의 키 문장에서 2~3초 멈춤 → 다르면 바꾸기 단추를 눌러 바뀐 문장까지(저장은 안 해도 된다).
   키 문장이 안 나오면 Health Connect 에 읽을 수 있는 키 기록이 없는 것이다(체중 기록이 없으면 「최근 180일 체성분 기록이 없어요」가 뜬다).
   넣어 둔 키와 0.5cm 안쪽으로 같으면 단추 없이 「…넣어 둔 키와 같아…」 문장만 나온다 — 그것도 키를 읽은 장면이다. 다시 찍으면 선언 키 칸의 시연 영상 시각을 그 장면 시각으로 바꾼다.
   Health Connect 체성분이 저장된 기록보다 예전 것이면 「…채우지 않았어요」 안내만 뜬다. 그때는 「그래도 이 값으로 채우기」를 눌러
   칸이 채워지는 것을 보여 준다(저장은 하지 않아도 된다).
   **2026-12-09 v12 편집본**(marketing/video/play_review/healthconnect_demo_1.0.19_v12.mp4, 97초): 4차(21:59, v634)와
   6차(mobizen_20261208_235620, 23:56, v635)를 이었다 — 주황 안내에서 「그래도 이 값으로 채우기」를 누르는 순간 6차의 초록 상자
   (75.2kg·14.7%·1756kcal + 키 문장 「…키 184cm 를 읽었어요. 넣어 둔 키와 같아…」, 1:20~1:30)로 넘어간다. 이음매에서 「나의 체성분」의
   마지막 측정 날짜(2026-12-07→12-08)와 웹 버전 표시(v634→v635)가 바뀐다. 동기화 실패 창과 그 앞의 973보 네이티브 화면,
   운동 영상(얼굴)으로 내려간 장면, 혈액검사의 키 182.7 장면, 두 번째 권한 창 뒤의 앱 여는 화면(로고)은 뺐다. 허용 전 운동 탭의
   973보(앞선 동기화 값, 자막 1이 설명)와 빈 운동 인증샷 칸(지도 없음), 멈춘 주황 안내 위의 걸음 알림(3,335보)은 남아 있다.
   수면 분석 카드 위쪽의 대표 본인이 올린 수면 캡처는 6초 멈춰 두고 자막 4가 Health Connect 데이터가 아니라고 말한 뒤,
   아래로 내려가 Health Connect 수면 상자를 보여 준다(자막 5: 상자의 「Samsung Health」는 Health Connect 가 알려 준 기록 앱, 위 캡처와 같은 밤).
   「기본 정보」의 키 184cm 가 보이는 화면에서 3초 멈춘다(자막 6→7). 자막은 1~11 차례 번호, 화면 속 이름 대부분에 한글 병기.
   두 권한 창은 「모두 허용」을 켠 화면에서 멈춘 뒤, 「허용」이 눌린 순간(원본에서는 2프레임, 0.05초)을 0.6초 멈춰 보여 준다.
   녹화 단추(Mobizen, 50% 반투명)는 녹화마다 단추 무늬와 투명도를 화소별로
   구해 걷어내고 그 밑의 원래 화면을 되살렸다 — 단추 안에서 바뀌는 시계 숫자(그림자 포함) 자리와 단추 테두리·로고 가장자리의 가는
   자국은 양쪽 값이 맞고 선이 뻗은 방향을 따라 주변 화면으로 이어 메우고(카드 테두리가 끊기지 않게), 걷어낼 때 두 배가 되는 압축 잡음은 단추 자리에서만
   색 위주로 골랐다. 화면이 바뀌는 0.1~0.5초, 흰 권한 창, 단추 자리를 지나는 옅은 카드 테두리 몇 군데(잠깐 더 옅어진다)에는
   확대하면 보이는 자국이 남는다(보통 크기로는 안 보인다). 「그래도 이 값으로 채우기」는 원본에 눌린 모습이 없어 누르는 순간이 보이지 않는다.
   상태바·워터마크·엣지 패널 손잡이를 지우고,
   자막은 초당 3단어 안쪽으로 읽히게 정지 화면을 늘려 달았다. 독립 검토(사생활·권한 표시·자막, v7~v11 재검토) 반영본.
   수면은 단계가 없는 밤이라 단계 그래프가 영상에 없다 — 선언 문구를 「단계를 남겼으면」으로 맞췄다.
5. 영상은 YouTube 「일부 공개」 나 Google Drive 「링크가 있는 모든 사용자」 로 올려 링크를 심사자 안내에 넣는다.
   세로 3분 이하라 YouTube 는 쇼츠로 분류한다(2024-10-15 이후 업로드 기준). 쇼츠 화면에는 재생 시각이 없어 심사자가 키 칸의 시각을 찾기 어렵다 —
   링크는 /shorts/ 주소가 아니라 youtu.be/<영상 ID> 로 넣고, 로그아웃한 데스크톱 브라우저에서 그 링크가 시각 막대가 있는
   일반 재생 화면으로 열리는지 본다. 쇼츠 화면으로만 열리면 Google Drive 링크를 쓴다.
   **2026-12-09 확인: 세로 영상은 youtu.be 링크도 쇼츠 화면으로 열린다.** 세로 v12 를 일부 공개로 올린 youtu.be/cT7cQk2EpUo 는
   데스크톱 크롬에서 /shorts/ 로 바뀌었고 페이지의 canonical 도 /shorts/ 였다 — 쓰지 않는다. 그래서 같은 영상의 좌우를 어둡게 채운
   16:9 판(marketing/video/play_review/healthconnect_demo_1.0.19_v12_16x9.mp4, 2784x1566, 화면·자막은 그대로)을 올린다.
   가로 영상은 쇼츠가 아니라 시각이 보이는 일반 재생 화면으로 열린다.
   **올린 링크: https://youtu.be/QTPXzYrnFIc** (16:9 판, 일부 공개, 97초, 2026-12-09) — 로그아웃 상태에서도 /watch 일반 재생 화면
   (canonical 도 /watch), 데스크톱 크롬에서 재생 시각 1:36 표시, 1:25 에 초록 상자의 키 문장이 보이는 것을 확인했다.

## Play Console 순서 (대표)

0. **운영 웹을 먼저 올린다**(촬영·제출 전): 운동 카드 단추가 「💓 심박도 가져오기」('Show my heart rate')로 보여야 한다.
   스테이징 → 대표 확인 → 운영 순서. 작은 글자 수정이라 버전(?v)은 그대로 둬도 된다 — 심사자는 새로 설치해 서버의 최신 파일을 받는다.
   **2026-12-08 완료**: 단추 글자(86ce548d)는 v634 때, Health Connect 키 문장(67de5135·051c7df5)은 운영 v635 로 올렸다
   (v635 는 다른 세션이 23:3x 에 올렸고, 검증 반영분 051c7df5 는 같은 버전으로 Hosting 만 다시 올림 — 함수는 바뀐 것이 없다).
   촬영 폰은 앱을 한 번 열었다 닫고 다시 열어 최신 문구를 받은 뒤 찍는다(서비스 워커가 같은 버전 파일은 다음 열기에 바꾼다).
1. **트랙 확인**: 1.0.16(19)~1.0.18(21)이 내부·비공개 테스트 트랙에 활성으로 남아 있으면 1.0.19(22)로 바꾼다(1.0.15(18)는 4번에서 대체)
   (남아 있으면 뺀 권한을 아직 요청하는 셈이 된다). 내부 테스트에 1.0.19 를 올리면 1.0.18 을 대체한다.
2. 1.0.19 AAB 를 내부 테스트에 올려 폰에 설치 → 위 영상 촬영.
3. 앱 콘텐츠 → 건강 앱 → 2단계 「건강 데이터 권한」: 위 「콘솔 칸별 문구」를 칸마다 붙여 넣는다(뺀 권한 칸은 삭제 안내 문구).
   2026-12-04 1.0.17 기준으로 한 번 제출했다 — 운동 경로·속도 칸은 삭제 안내 문구로, 활동 칼로리 칸은 위 문구로 다시 고친다.
   2026-12-04 확인: 민감 권한 번들은 18(1.0.15, 프로덕션)·12(1.0.9, 알파 — 걸음만)·20(1.0.17, 내부). 그 뒤 21(1.0.18)을 내부에 올렸다.
4. 프로덕션 새 버전 1.0.19 → 출시 노트(아래) → 심사 제출(거부된 1.0.15 를 대체). 이의신청은 필요 없다.
5. **2026-12-09 19:20 제출(제출 ID 35, 검토 중)**: 프로덕션 1.0.19(22, 100%, 모든 대상 국가 — 번들 18 은 「포함되지 않음」),
   건강 앱 선언, 로그인 세부정보 새 안내 「Health Connect demo」(계정 칸 비움, 위 짧은 판 443자)를 한 번에 냈다.
   - 그 전 12-04 08:14 제출(34)은 선언만 냈다가 12-05 두 건으로 거부됐다. 두 건 모두 프로덕션에 남은 **번들 18(1.0.15)** 을 두고 났다 —
     「선언 정보 부족」: BodyWaterMass·BoneMass·LeanBodyMass, 「과도한 데이터 액세스(최소 범위)」: ActiveCaloriesBurned 와 같은 셋.
     **뺀 권한은 그 권한을 요청하는 번들이 프로덕션에서 빠져야 사라진다** — 선언만 다시 내면 같은 번들로 다시 검토된다.
   - 제출 전에 콘솔의 선언 15칸을 이 문서의 상자와 해시로 대조해 모두 같게 맞췄다(활동 칼로리·거리·운동·운동 경로·걸음·속도·키·수면·심박
     9칸이 12-04 의 1.0.17 문구였다). 1단계는 활동·영양·수면·스트레스 4개, 3단계는 요구사항 없음. 데이터 보안은 이미
     「건강 정보 및 피트니스 정보」가 있어 고치지 않았다.
   - 로그인 세부정보에 안내를 추가할 때 이름만 필수이고 계정 칸은 비워도 되지만, 맨 아래 「이 선언의 로그인 세부정보는 … 전체 액세스
     권한을 제공합니다」 체크는 필수다(안 하면 「변경사항을 저장할 수 없습니다」).
   - 관리형 게시가 꺼져 있어 승인되면 1.0.19 가 곧바로 출시된다.

## 출시 노트 (1.0.19 — 운영 1.0.14 이후 바뀐 것)

```
<ko-KR>
- 수면 분석에서 밤사이 깸·렘·얕은 잠·깊은 잠이 어떻게 이어졌는지 그래프로 보여 줍니다.
- 워치로 기록한 달리기·걷기에 심박 그래프와 평균 심박이 함께 나옵니다.
- Health Connect 연결 안내를 실제로 가져오는 기록에 맞게 다듬었습니다.
</ko-KR>
<en-US>
- Sleep analysis now shows how you moved through Awake, REM, Light and Deep sleep during the night.
- Runs and walks recorded with a watch now show a heart rate graph and average heart rate.
- The Health Connect setup screens now describe exactly what the app reads.
</en-US>
```

## 데이터 보안 양식

**건강 및 피트니스** 카테고리
- **건강 정보**: 수집 ✅ (수면, 체성분)
- **피트니스 정보**: 수집 ✅ (걸음수, 운동 세션·칼로리·거리·심박) — 속도는 1.0.19 부터 읽지 않는다
- **위치**: 수집 안 함 — 1.0.18 부터 운동 경로를 읽지 않는다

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
- 개인정보처리방침(`privacy.html` 31·64·71행, `en/privacy.html` 35·68·75행)에 운동 경로 모양과 속도(페이스 그래프)가 남아 있다. 공개 업데이트 노트(`changelog.html` 228행, `CHANGELOG.md` 28행)도 「달린 길 모양」과 「구간 페이스 그래프」를 1.0.16 부터 보여 준다고 적는다(1.0.16 은 운영에 나간 적이 없고 1.0.19 는 둘 다 읽지 않는다). 더 적게 읽는 쪽이라 급하지 않다 —
  다음 방침 개정 때 뺀다.
- 경로를 다시 넣으려면: 경로 동의 창(ExerciseRouteRequestContract)이나 설정 안내를 먼저 붙이고, 경로를 실제로 쓰는 워치 앱
  (구글 헬스·픽셀 워치, 폴라, Zepp, 미 피트니스 등)으로 영상까지 찍을 수 있을 때 넣는다. 삼성 헬스 회원에게는 나오지 않는다.
- 속도를 다시 넣으려면: 위 2026-12-04(1.0.19) 끝 문단.
- 삼성 헬스 운동에는 칼로리가 나오지 않는다(2026-11-05~12-04 삼성 헬스 운동 167건, 회원 18명, kcal 0건). 삼성은 운동 칼로리를
  TotalCaloriesBurned 로 쓰는데 앱은 ActiveCaloriesBurned 만 읽는다. 2026-12-10 대표 결정으로 **하지 않는다** —
  까닭과 조사 기록: `tasks/2026-12-04_삼성헬스_운동칼로리_계획.md`.
