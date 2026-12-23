# 해빛 정원 — Play Console 에 적을 것

**2026-12-23 v657 로 정원을 운영에 연 뒤 세 칸을 바꿔 제출했다(대표 지시로 Claude 가 제출, 검토 중).** 넣은 글이 아래와 한 글자도 다르지 않은 것을 확인했다.

## 한 줄

**「건강 앱」 2단계의 걸음 수·운동·수면 세 칸만 바꾼다. 데이터 보안은 고칠 것이 없다.** 새 권한도, 새 앱 버전도 필요 없다.

## 언제

정원을 **운영에 연 그날** 바로 제출한다. 먼저 내면 심사자가 앱에서 정원을 찾지 못하고(12-04 제출이 그렇게 거부됐다),
늦게 내면 적지 않은 쓰임이 생긴다. 그 전에 끝나 있어야 하는 것:

- [x] 해빛스쿨 방침에 정원 내용이 운영에 나가 있다(여는 배포에 같이 들어 있다. 날짜를 여는 날로 고친다)
- [x] 게임 사이트의 연결 화면이 열려 있다(지금은 「페이지를 찾을 수 없어요」)
- [x] 게임 사이트 방침에 운영자 이름이 있다 — 아래 문구의 「같은 운영자」가 거기에 기대고 있다

## 순서

1. [Play Console](https://play.google.com/console/u/1/developers) → 해빛스쿨 → 정책 및 프로그램 → 앱 콘텐츠 → 「조치됨」 → **건강 앱** → 관리
2. 1단계는 그대로 두고 「다음」 (활동·영양·수면·스트레스 4개가 골라져 있다. 게임 칸은 없다)
3. 2단계에서 아래 세 칸을 **통째로** 바꿔 넣는다(한 칸 10,000자까지). 나머지 칸은 그대로
4. 「다음」 → 「저장」 → **게시 개요 → 「검토를 위해 변경사항 제출」** (저장만 하면 나가지 않는다)

지금 문구에 정원 단락만 더한 것이다.

### 걸음 수 (READ_STEPS)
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

### 운동 (READ_EXERCISE)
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

### 수면 (READ_SLEEP)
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

## 고치지 않는 것과 까닭

- **심박·거리·칼로리·체중·체지방·기초대사량·키**: 정원의 「했음」을 정하는 데 쓰지 않는다(`functions/points-utils.js` 로 확인).
- **데이터 보안**: 건강 정보·피트니스 정보·기타 사용자 제작 콘텐츠·사용자 ID 가 이미 「수집, 목적 앱 기능」으로 적혀 있다(2026-12-23 스토어 공개 화면).
  **공유도 「아니요」 그대로 둔다.** 구글은 다른 조직에 넘기는 것을 공유로 보고, 앱 안에서 알리고 동의받아 넘기는 것은 공유에서 뺀다.
  같은 운영자의 다른 사이트를 어떻게 보는지는 구글 도움말에 따로 적혀 있지 않다. 그래도 정원은 동의 화면을 거치므로 어느 쪽이든 답이 같다.
  ([데이터 보안 도움말](https://support.google.com/googleplay/android-developer/answer/10787469))
- **로그인 세부정보(심사자 안내)**: 499/500자라 자리가 없고, 가는 길은 위 세 칸에 적었다.
- **게임에 건강 기록을 쓰는 것 자체**: 구글 정책이 건강 권한을 쓰는 앱의 예로 활동 기록으로 진행하는 게임을 든다.
  ([건강 정책](https://support.google.com/googleplay/android-developer/answer/16679511)) 광고에 쓰거나 파는 것은 금지이고 우리는 하지 않는다.

## 사실 확인 (문구가 기대는 것)

| 적은 말 | 코드 |
|---|---|
| 8,000보 이상이면 운동 | `points-utils.js` getCardioCandidates |
| 10분 이상 운동이면 운동 | `HC_EXERCISE_MIN_MINUTES = 10` |
| 밤잠 기록이면 마음 | `isHealthConnectSleepEvidence` (잠자리에 2시간 이상) |
| 날짜별로 했는지만 | `garden-link.js` buildSnapshot |
| 영어 앱에는 카드가 없다 | `styles-en.css` — 그래서 「한국어 화면에만」 |

이 문구를 제출하면 원본 `tasks/2026-10-13_health_connect_declaration.md` 의 세 칸도 같은 글로 바꾼다.
해빛 식당 「먹은 음식이 재료」는 식단 기록만 쓰고 Health Connect 를 쓰지 않아 이 양식과 상관없다.
