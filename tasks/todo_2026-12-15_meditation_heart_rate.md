# 명상 중 심박 변화 (워치 연동 1단계) — 2026-12-15

배경: 워치 연동 개선 계획(Claude Doc "해빛스쿨 워치 연동 개선 계획 (제미나이 안 재검토)") 1단계.
원장님 승인: "좋아 진행해" (2026-12-15 08:06 KST). 브랜치 `feat/meditation-heart-rate`. 배포·Play 업로드 안 함.

## 무엇을 하나
- 명상을 마친 뒤 명상 카드에 "⌚ 워치 심박 변화 보기" 단추가 생긴다 (Android 앱 1.0.20 이상, 오늘 마친 명상).
- 누르면 앱 셸이 Health Connect 에서 명상 구간(앞 2분, 뒤 1분 여유) 심박을 읽어 15초 칸 평균으로 돌려준다.
- 웹이 처음 1분과 마지막 1분 평균을 견주어 "심박 72 → 64회/분, 8회 내려갔어요" 한 줄을 보여 준다.
- 결과는 그날 기록 `sleepAndMind.meditationHr` 에 남는다. 포인트·갤러리에는 쓰이지 않는다.
- 좋다/나쁘다 평가, 스트레스 점수, 진단 표현은 하지 않는다. 숫자와 오르내림만.

## 체크리스트
- [x] 셸: `habitschool://health-connect/meditation-hr` → HealthConnectMeditationHrActivity (새 권한 없음, 1.0.16 의 심박 읽기 권한 재사용)
- [x] 셸: MeditationHeartRateCodec (출처 하나 고르기, 30–230 범위, 15초 칸)
- [x] 셸: versionCode 23 / 1.0.20
- [x] 웹: js/meditation-hr.js (해석·계산·기록·문장), app-core 연결, 명상 카드 줄·단추
- [x] 웹: i18n ko/en, en/index.html 재생성, sw.js precache
- [x] 규칙: sleepAndMind 화이트리스트에 meditationHr + isValidMeditationHr
- [x] 테스트: tests/meditation-hr.test.js (16개). 전체 실행 시 기존과 같은 24개 파일만 모듈 부족으로 실패
- [x] Android 빌드 확인 (2026-12-16, 대표 PC): debug·서명한 release 번들 모두 성공. 1.0.20(23), 권한은 1.0.19 와 같음
- [x] 규칙 확인: `npm run test:emulator` 44개 통과. 앱이 만드는 meditationHr 를 본인만 저장하고, 범위 밖 값·모르는 칸은 거부
- [ ] 원장님 폰에서 실제 측정 확인 (아래 0단계)
- [ ] 배포 (아래 승인 항목)

## 원장님 폰에서 먼저 볼 것 (0단계 측정)
1. 갤럭시 워치: Samsung Health → 설정 → 심박수 측정 → "연속 측정"(항상)으로 둔다. "10분마다"면 결과가 대부분 "sparse" 로 나온다.
2. 디버그 빌드 설치 후 명상 5분 → 마친 직후 단추를 누른다. 동기화 전이면 "아직 휴대폰에 오지 않았어요" 가 나온다. 1–2분 뒤 "다시 가져오기".
3. Health Connect 앱 → 데이터 → 심박에서 그 시간대 점이 몇 개 있는지 함께 본다 (15초 칸이 처음·끝 1분에 하나 이상 있어야 함).

## 알려진 한계
- 일시정지했다면 시작 시각을 "마친 시각 − 실제 명상 시간"으로 잡아 실제보다 늦게 잡힌다.
- 결과는 그날 문서에 같은 명상(같은 마친 시각)이 저장돼 있을 때만 남긴다.
- 규칙을 배포하기 전에는 저장이 permission-denied 로 실패한다. 화면 표시는 되고, 실패는 console.warn 과 연결 실패 기록으로 남는다.

## 배포 — 각각 원장님 승인 필요
1. Firestore 규칙: `firebase deploy --only firestore:rules` (별도 승인).
2. 웹 호스팅 (스테이징 → 운영).
3. Android 1.0.20 AAB 빌드·서명 → Play Console 업로드.
4. Play Console → 앱 콘텐츠 → Health Connect 권한 신고: 심박(READ_HEART_RATE) 사용 목적에 명상 항목 추가. 시연 영상 필요할 수 있음.

## Play 신고 문구 초안 (심박 읽기 — 추가 용도)
한국어:
> 사용자가 앱에서 명상을 마친 뒤 "워치 심박 변화 보기"를 직접 누르면, 그 명상 시간(앞 2분, 뒤 1분 포함)의 심박수 기록만 읽어 명상 처음과 끝의 평균 심박을 비교해 보여 줍니다. 결과(처음·끝·최저 심박)는 사용자 본인의 일일 기록에만 저장되며, 다른 사용자에게 공개되거나 광고·제3자 제공에 쓰이지 않습니다. 앱은 심박수를 쓰지 않으며 읽기만 합니다.

English:
> When the user taps "See watch heart rate change" after finishing a meditation in the app, the app reads heart-rate records only for that meditation window (plus 2 minutes before and 1 minute after) and shows the average heart rate at the start and end of the session. The result (start, end and lowest heart rate) is stored only in the user's own daily log; it is never shown to other users, used for advertising or shared with third parties. The app only reads heart rate and never writes it.

시연 영상 순서 제안: 명상 탭 → 5분 명상 완료 → "워치 심박 변화 보기" → (처음이면 Health Connect 권한 화면) → 결과 한 줄 표시.

## 결정 (2026-12-16)
- 같은 기능이 두 벌이었다(이 브랜치, 그리고 대표 PC 에서 12-14 에 만든 시안). 대표 결정으로 **이 브랜치(PR 12)로 정했다**.
  PC 시안은 화면에만 보여 주는 1분 칸 방식이라 옮길 코드가 없다. PC 의 로컬 브랜치 `worktree-meditation-heart-rate` 에만 보관한다.

## 1.0.20 에 같이 넣은 것 (2026-12-16, 대표 "다른 업데이트 먼저 진행하고 한번에 확인하자")
- [x] 운동 첫 1분 심박이 비는 일: Health Connect 가 기록을 시작 시각으로만 걸러, 운동보다 먼저 시작한 심박 기록이 빠졌다.
  운동은 10분, 명상은 60분 앞에서 시작한 기록까지 읽고 창 밖 표본은 버린다(`readHeartRateRecords`).
  워치가 첫 1분을 아예 재지 않은 경우는 그대로 빈다.
- [x] 권한 허용 직후 첫 동기화 실패 창: 0.7초·1.5초 쉬고 두 번까지 다시 읽는다(`HealthReadRetry`).
- 스테이징: 2026-12-16 웹·규칙 배포. 셸은 운영 주소로만 돌아오므로(`NativeEntryActivity` returnTo 검사) 워치 왕복은 운영 웹에서만 확인할 수 있다.
- 운영 배포·플레이 내부 테스트는 업데이트를 모은 뒤 한 번에.

## 자는 동안 심박 (2단계, 2026-12-17, 대표 "수면 중 심박도 넣고 한 번에 확인하자")
- [x] 셸: 잠마다 그 잠을 쓴 앱의 심박을 5분 칸으로 묶어 평균·최저(가장 낮은 5분 평균)·칸 수만 보낸다(`SleepHeartRateCodec`, `hrAvg`·`hrMin`·`hrN`). 새 권한 없음.
- [x] 앱을 열 때는 0.6초만 기다린다. 늦으면 심박만 빠지고 수면·운동은 그대로 온다.
- [x] 웹: 누워 있던 시간의 1/4 이상 쟀을 때만 `sleepSync.hrAvg·hrMin` 으로 남긴다. 규칙은 sleepSync 안쪽을 보지 않아 바꿀 것이 없다.
- [x] 같은 밤이 심박 없이 다시 오면 저장된 값을 지키고, 밤이 달라지면 지운다.
- [x] 본인 기록 카드에만 보인다. 갤러리·AI 분석에는 보내지 않는다.
- [ ] 폰 확인: 자고 일어나 앱을 열어 수면 카드 아래 두 숫자가 나오는지. 안 나오면 수면 탭의 Health Connect 단추로 다시 가져와 본다.

### Play 신고 문구에 더할 것 (심박 읽기)
> 수면 기록을 가져올 때, 그 수면 시간의 심박수만 읽어 평균과 가장 낮은 심박 두 숫자를 사용자 본인의 수면 카드에 보여 줍니다. 다른 사용자에게 공개되거나 광고·제3자 제공에 쓰이지 않습니다.

> When sleep is imported, the app reads heart-rate records only for that sleep period and shows two numbers, average and lowest heart rate, on the user's own sleep card. They are never shown to other users, used for advertising or shared with third parties.

## 운영 배포 기록 (2026-12-17, v650, 대표 승인)
- [x] PR 12 를 main(v649, 별점 창)과 합쳐 머지. 전체 테스트 4,807개·규칙 테스트 통과, 스테이징 확인 뒤 운영.
- [x] 운영 firestore.rules(`meditationHr`) → hosting 순서로 배포. 올라간 파일 98개가 저장소와 같음.
- [x] functions 는 바뀐 것이 없어 배포하지 않음.
- [x] Android 1.0.20(23) 플레이 내부 테스트 출시 (2026-12-17 08:13, `testers` 2명만).
- [x] 대표 폰에서 명상·수면·운동 심박 확인 — 세 가지 모두 정상 (2026-12-17 대표).
- [x] 신고 문구 원문 완성: `tasks/2026-10-13_health_connect_declaration.md` 심박수 칸(2,047/10,000자), 심사자 안내(499/500자).
- [ ] 개인정보처리방침 1-라에 수면·명상 심박 추가 — 초안은 브랜치 `draft/privacy-sleep-meditation-hr`. 날짜를 바꾸면 `CONSENT_DOC_VERSION` 도 올려야 해 전 회원 재동의가 뜬다. **2026-12-17 대표 결정: 지금 따로 받지 않고 다음 기능 업데이트 때 동의를 함께 받는다.** 1.0.20 회원 출시·신고 저장도 그때 같이.
- [ ] 콘솔 저장은 프로덕션 1.0.20 제출과 같은 때(임시저장 없음, 저장하면 바로 검토).
