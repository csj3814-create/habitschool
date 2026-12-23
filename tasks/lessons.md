# 개선 교훈 (Lessons Learned)

## 2026-11-18 (Clinic Pilot Production Check)

### 운영 확인용 링크를 대표 브라우저에서 열지 않는다 — 운영 firebaseapp.com 은 web.app 으로 넘어간다
- 증상: 운영 배포 뒤 병원 QR 로그인 화면을 보려고 `habitschool-8497b.firebaseapp.com/app?clinic=joseph` 를 대표 Chrome 에서 열었다.
  스테이징에서는 firebaseapp.com 이 로그인 안 된 별도 주소였는데, 운영은 `habitschool.web.app` 으로 넘겨 대표의 **실제 운영 계정**이
  요셉의원에 연결됐다(clinicId 저장). 바로 지우고(clinicId·clinicLinkedAt 삭제, 브라우저의 병원 색 기억 삭제) 정상 화면을 확인했다.
- 원인: 스테이징에서 통한 "로그인 없는 주소" 요령을 운영에 그대로 썼다. 운영 호스팅의 넘김 설정을 확인하지 않았다.
- 교훈: 회원 문서에 쓰는 링크(병원 QR·초대 링크)는 운영에서 대표 브라우저로 열지 않는다. 운영 확인은 curl 로 내려받은 HTML·JS,
  관리자 REST 조회로 한다. 화면이 꼭 필요하면 로그인하지 않은 별도 브라우저 프로필에서, 주소가 넘어가지 않는지 먼저 본다.

## 2026-11-01 (Partner Collaboration Structure)

### 제휴 구조를 짜기 전에 상대가 무엇을 운영하는지부터 확인한다
- 증상: 제휴 커뮤니티가 "해빛 앱으로 기록하고 각자 보상을 준다" 는 협력안을 가져왔는데, 상대가 자기 서비스로
  회원 기록을 받아 가야 하는 것처럼 짐작하고 "해빛 → 상대 기록 전달" 을 동의·항목 설계가 필요한 쟁점으로 적었다.
  대표가 "상대는 앱이 없고 해빛 앱을 쓰는 방안이라 기록이 갈 일이 없다" 고 바로잡았다.
- 원인: 예전 제안서에 있던 "상대 웹앱 → 해빛 기록 API" 3단계를 지금도 유효한 전제로 들고 왔다. 이번 협력안에서 상대가
  어떤 시스템을 운영하는지는 묻지 않았다.
- 교훈: 제휴의 데이터 흐름을 적기 전에 **상대가 운영하는 앱·서버·인증 경로**를 먼저 확인한다. 예전 문서의 구조는
  그때의 전제다 — 새 협력안과 맞는지 대조하고, 모르면 쟁점으로 만들지 말고 질문으로 남긴다.

## 2026-10-20 (Shared Photo Auto-Routing Design)

### 칸의 뜻은 코드 안 이름이 아니라 화면에 쓰인 이름으로 읽는다
- 증상: 설계안에 "공유한 식단 사진은 찍은 시간으로 아침·점심·저녁 칸을 고른다" 를 넣었고 대표가 승인했다.
  구현하다 보니 식단 칸의 화면 이름은 `① 첫 번째 식사 ~ ④ 네 번째 식사`(2026-03 부터)였다. 낮 12시에 첫 끼를
  먹은 회원 사진이 ② 칸에 들어가 오히려 틀리게 된다. 지금의 "찍은 시간순으로 다음 빈 칸" 이 이미 맞았다.
- 원인: 코드 안 이름(`breakfast`·`lunch`·`dinner`·`snack`)만 보고 칸의 뜻을 짐작했다. index.html 의 칸 제목을 열어 보지 않았다.
- 교훈: 화면 요소의 의미를 바꾸는 설계는 **사용자에게 보이는 제목·문구를 먼저 확인**한다(index.html, i18n). 변수 이름은
  예전 뜻이 남은 화석일 수 있다. 승인받은 설계라도 전제가 틀린 것을 알면 구현하지 말고 되돌린 뒤 보고한다.

### 이미 있는 기능이 "안 된다" 고 느껴지면 조건이 실제로 맞는 일이 있는지부터 잰다
- 공유 사진 자동 넣기는 4월부터 있었다. 조건이 "1.8초 안에 AI 답" 이라 사진을 줄여 올리고 모델이 답하는 시간으로는 거의 맞지 않았고,
  체성분은 화면 쪽 정규화가 `body` 를 `unknown` 으로 바꿔 9/23 이후 한 번도 걸리지 않았다. 버그 제보가 없었던 것은
  "자동이 안 되면 시트에서 고르면 되는" 흐름이라 실패가 조용했기 때문이다.
- 교훈: 대체 경로가 있는 자동 기능은 실패해도 아무도 모른다. 판단과 걸린 시간을 로그로 남기고(`[shared-import] 분류`),
  서버 값 목록과 화면 쪽 허용 목록이 같은지 테스트로 묶는다.

## 2026-10-19 (Morning Date Stuck After Page Restore)

### 브라우저가 되살리는 입력값은 "새로고침" 한 길로만 오지 않는다
- 증상: 안드로이드 앱 회원이 이틀 아침 연속 "날짜가 안 바뀐다 / 사진이 이전 날짜라고 나온다" 를 보냈다(v521).
  캡처의 날짜 칸이 오전 7:25 인데 어제였다.
- 원인: 날짜 칸을 어제로 둔 채 다른 페이지로 갔다가 뒤로 오면(back_forward) 앱은 오늘로 맞추지만 브라우저가 그 뒤에
  칸의 지난 값을 되살렸다. 앱은 "오늘을 이미 확인했다" 고 기억해서 그 뒤로 다시 열어도 넘기지 않았다. 휴대폰이 밤새
  내려 둔 페이지를 아침에 되살리는 것도 이 길이다. 2026-05-22 수정은 `reload` 만 다뤘다.
- 교훈: 상태를 브라우저가 되살리는 입력(날짜 칸처럼 앱이 직접 정하는 값)은 `autocomplete="off"` 로 되살리기를 끊는 것이
  근본 처방이다. 내비게이션 종류로 막을 때는 `reload` 와 `back_forward` 를 함께 본다. 그리고 추측하기 전에 실제 브라우저에서
  "값을 바꾸고 → 다른 페이지 → 뒤로" 로 재현한다 — 로그인 없이도 몇 분이면 된다.

## 2026-10-16 (Overseas Rewards Staging)

### 259. 긴 작업 중에도 보고 언어를 바꾸지 않는다 — 이 대표에게는 항상 한국어
- 증상: 스테이징 배포·브라우저 확인을 이어 가다가 진행 안내와 최종 보고를 영어로 썼다. 대표가 "한글로!" 라고 교정했다.
- 원인: 영어 도구 출력·영어 문서(업체 도움말)를 오래 읽은 뒤 그 언어를 따라갔다. 지시("답변과 보고는 쉬운 한국어로")는 세션 첫 메시지에 있었다.
- 교훈: 보고·진행 안내·다음 단계 상자까지 전부 한국어로 쓴다. 명령어·경로·함수 이름만 원문 그대로 둔다.
- 2026-11-18 재발: 병원 시범 작업 중 도구 호출 사이의 짧은 진행 안내("Checking…", "Deployed…")를 영어로 썼다. 대표: "한글로!"
  최종 보고만 한국어로 쓰고 중간 안내는 영어 도구 출력을 따라갔다. **도구 호출 앞뒤 한 줄짜리 안내도 보고다** — 한국어로.

## 2026-10-16 (Member Time Zones)

### 258. 지시가 가리키는 문서를 읽기 전에는 작업 폴더를 바꾸지 않는다
- 증상: "먼저 인수인계 문서를 읽어" 라는 지시를 받고, 문서가 로컬 main 에 없자 메인 작업 폴더에서
  `git switch -c feature/... origin/main` 을 먼저 했다. 그 문서에는 "메인 작업 폴더에서 stash·reset·checkout
  하지 않는다. 다른 세션이 쓰고 있을 수 있다" 가 적혀 있었다. 손대기 전이라 main 으로 되돌리고 워크트리로 옮겼다.
- 원인: 문서를 읽으려고 문서가 금지한 일을 했다. 읽기만 하면 되는 일을 "작업 준비" 와 한 번에 처리했다.
- 교훈: 원격에만 있는 파일은 `git show origin/main:<경로>` 로 읽는다. 브랜치 작업은 **처음부터 워크트리**에서 한다.
  새 브랜치를 만들라는 지시는 "메인 폴더를 그 브랜치로 바꾸라" 는 뜻이 아니다.
- 덧(도구): 윈도우에서 Python `open(p, 'w')` 는 LF 파일을 CRLF 로 바꿔 쓴다(`newline=''` 필요). Bash heredoc 을 거친
  Python 문자열의 `\\n` 은 `\n` 이 되어 JS 문자열 안에 실제 줄바꿈이 들어간다. 고친 뒤에는 `git ls-files --eol` 과
  문법 검사로 확인한다.

## 2026-10-15 (Promo Video Captions)

### 257. 홍보 영상 자막은 장점만 말한다 — 설계상 뺀 기능을 부각하지 않는다
- 증상: 식단 쇼츠 자막 "칼로리는 일부러 뺐어요 / 사진으로는 양을 알 수 없거든요", 수면 "저희는 읽기만 해요",
  30일 결과지 "안 적은 날은 빈칸으로 둬요"를 사용자가 반려했다. 단점으로 받아들여질 수 있는 내용을 일부러 드러냈다.
  "사진 한 장이면 음식마다 나눠 줘요"도 어색하다고 반려 → "음식 종류를 분석해 줘요".
- 원인: 사용법 블로그 글(설계 이유를 설명하는 글)의 문장을 15초 홍보 영상에 그대로 옮겼다. 글에서는 신뢰를 주는
  "왜 뺐는지"가, 몇 초짜리 영상에서는 "이 앱은 칼로리를 못 잰다"로만 읽힌다.
- 교훈: 홍보 영상·광고 문구는 사용자가 얻는 것(분석해 준다, 알려 준다, 바로 반영된다)만 쓴다. 한계·뺀 기능·주의사항은
  블로그 본문에 둔다. 동사는 기능을 구체적으로("분석해 줘요"), "나눠 줘요" 같은 모호한 말은 쓰지 않는다.

## 2026-09-10 (Diagnosing a Build That Was Never Installed)

### 256. 기기에서 동작을 진단하기 전에 설치된 빌드의 버전부터 확인한다
- 증상: versionCode 7 에 넣은 "앱 열 때 걸음수 자동 읽기" 가 폰에서 전혀 동작하지
  않았다. 콜드 런치도, 복귀도 안 됐다. 원인을 찾겠다고 웹의 URL 파싱, 런처의
  태스크 복귀 동작, 삼성 헬스 동기화 지연까지 네 번에 걸쳐 가설을 세우고 사용자에게
  확인을 요청했다. **전부 헛다리였다. 폰에 깔린 것은 1.0.3(versionCode 6) 이었고,
  진단하려던 코드가 애초에 기기에 없었다.**
- 원인: "앱이 열린다"를 "새 빌드가 깔렸다"로 읽었다. 내부 테스트에 올렸다는 사실만
  보고 그것이 기기에 반영됐다고 가정했다. Play 는 트랙에 올렸다고 바로 주지 않는다 —
  출시가 완료돼야 하고, 계정이 그 트랙의 테스터여야 한다.
- 교훈: 네이티브 동작을 진단할 때 **첫 질문은 "설치된 버전이 무엇인가"** 다.
  `설정 → 애플리케이션 → 앱 → 버전` 한 줄이면 끝나고, USB 도 필요 없다.
  그 확인 없이 세운 가설은 전부 무효다. 웹 배포는 즉시 반영되지만 **APK 는 그렇지
  않다** — 같은 세션에서 웹과 앱을 함께 고칠 때 이 비대칭이 사람을 속인다.
- 덧: 이번 실패의 비용은 사용자의 시간이었다. 헬스커넥트 권한 화면, 위젯, 완전 종료,
  10분 대기까지 시켜 놓고 답은 버전 한 줄에 있었다. **사용자에게 확인을 요청하기
  전에, 내가 확인할 수 있는 것과 한 줄로 끝나는 것을 먼저 배치한다.**

## 2026-09-10 (Dormant Flag vs. Store Review Calendar)

### 255. 꺼져 있는 기능을 되살릴 때는 코드보다 스토어 달력을 먼저 읽는다
- 증상: "기기 연동을 넓히자"는 요청에 Health Connect 권한 10개를 추가하는 계획을
  냈다. 사용자가 "이거 진행하면 플레이스토어 등록에 문제 생긴다고 했던 것 같은데"
  라고 되물어 다시 확인하니, **8/29 프로덕션 액세스 반려 · 9/12 재신청 대기** 상태였다.
  이틀 뒤 재신청을 앞두고 데이터 보안 선언과 건강 권한 선언을 새로 쓰게 만드는
  계획이었다.
- 원인: 저장소 코드만 읽고 `tasks/` 의 운영 기록을 읽지 않았다. 코드는 "이 기능을
  켤 수 있다"까지만 말하고, **켜도 되는 때인지는 말하지 않는다.** 그 답은
  `tasks/2026-08-*_play_*.md` 에 전부 적혀 있었다.
- 교훈: 배포 대상이 앱 스토어를 거치는 변경은 **`tasks/` 의 최신 운영 문서부터
  읽는다** — 심사 상태, 반려 이력, 재신청 날짜. 그리고 계획을 스토어 마일스톤
  기준으로 자른다. 이번에는 그렇게 자르고 나니 **걸음 수 되살리기는 새 권한이
  0개**라는 것이 드러났다(`READ_STEPS` 는 f9d0d81 이후 모든 AAB 에 있었다).
  위험한 절반과 안전한 절반을 나누면, 기다리지 않아도 되는 쪽이 남는다.
- 덧: 서브에이전트가 보고한 릴리스 버전(`v=377`)이 실제(`v=380`)와 달랐다.
  **에이전트 보고의 숫자는 쓰기 직전에 원본에서 다시 확인한다.**

## 2026-08-31 (LE8 Blank Item Leads Nowhere)

### 254. 빈 칸으로 데려가는 안내는 그 칸이 화면에 있을 때만 안내다
- 증상: 건강습관 점수의 "흡연 상태 입력 필요 / 체중(BMI) / 콜레스테롤 수치 필요" 줄을 눌러도 아무 일도 일어나지 않는다는 제보(v348, prod).
- 원인: 그 칸들은 건강정보 동의 전에는 `#sensitive-consent-cards` 채로 `hidden` 이다. `getElementById` 는 감춰진 요소도 찾아내므로 코드는 성공한 것처럼 보이지만, `scrollIntoView()` 도 `focus()` 도 감춰진 요소에는 아무 일을 하지 않는다. 화면이 그대로라 사용자에게는 "눌러도 입력이 안 되는 앱"이 된다.
- 교훈: 특정 입력칸으로 데려가는 동선은 대상이 **화면에 있는지**(`offsetParent`/`checkVisibility`)까지 확인하고, 없으면 감춘 쪽이 왜 막혔는지 말하게 넘긴다. 그리고 무언가를 잠갔으면 **잠금 문구에 그 안에 무엇이 있는지 전부 적는다** — "체성분·약물·혈액검사"만 적힌 자물쇠 뒤에 흡연 칸이 들어가면 아무도 그 자물쇠를 열어 보지 않는다. 새 카드를 동의 묶음 안에 넣을 때는 그 카드를 가리키는 다른 동선이 있는지 함께 본다.

## 2026-07-19 (Samsung Video Thumbnail Validation)

### 253. 캔버스 출력 성공과 실제 썸네일 성공은 다르다
- 증상: 운동 영상을 저장해도 삼성 휴대폰에서 검은 화면이 썸네일로 남았고, 미리보기 유지 수정만으로는 해결되지 않았다.
- 원인: 첫 디코딩 프레임의 `data:image/...` 생성 여부만 검사해 거의 균일한 검은 프레임도 정상 썸네일로 채택하고 업로드했다.
- 교훈: 모바일 영상 썸네일은 여러 재생 시점에서 디코딩을 기다린 뒤 픽셀 밝기·분산으로 빈 검은 프레임을 거르고, 실제 화면 정보가 있는 프레임만 저장해야 한다. 소스 문자열 테스트만으로 완료 판단하지 말고 검은 프레임 거부와 후속 프레임 선택을 테스트한다.

## 2026-07-18 (HabitSchool Brand Role)

### 252. 해빛스쿨은 최석재 브랜드의 부가 경력이 아니라 행동 변화의 핵심 제품이다
- 증상: 브랜드 계획에서 해빛스쿨을 생활습관 앱 운영 경험을 보여주는 보조 증거로만 배치했다.
- 원인: 대외 인지도와 강의 전환에 집중하면서, 건강 정보를 접한 사람이 목표를 세우고 반복 행동을 통해 삶을 바꾸는 제품의 본래 역할을 축소했다.
- 교훈: 최석재의 콘텐츠와 강의는 인식·판단을 만들고, 해빛스쿨은 목표 설정·기록·지속·공동체·변화 확인을 담당하는 핵심 실행축으로 설계한다. 제품과 브랜드의 성과는 노출량뿐 아니라 첫 기록 전환, 4주·8주 지속, 참여자가 직접 기록한 변화로 측정한다.

## 2026-07-13 (Sequential Multi-Media Uploads)

### 251. One mobile media FIFO must cover originals, thumbnails, and retries
- Symptom: selecting two exercise photos together could finish with `일부 업로드 실패`, even when each file worked when selected alone. Videos and mixed media had the same risk.
- Root cause: normal Storage uploads, thumbnail uploads, and background retry jobs used independent concurrent paths; recoverable pre-upload misses were also rendered as terminal red failures.
- Lesson: fan a multi-select into stable one-file card per file, then serialize every Storage write through one FIFO queue in selection order. Keep recoverable misses in retry state and reserve terminal failure UI for jobs that cannot be saved or durably deferred.

## 2026-07-08 (Gallery Missing Breakfast Photos)

### 250. Media credit requires displayable, non-empty storage objects, not just URLs
- Symptom: gallery diet cards could show a broken breakfast image while still showing points and an analysis button.
- Root cause: the save path accepted any Storage download URL as media evidence. Production data included an HEIC original without a JPEG thumbnail and a zero-byte JPEG object, both of which produced valid-looking URLs but no renderable gallery image.
- Lesson: validate media before awarding/rendering by rejecting empty files, avoiding gallery-incompatible originals such as unconverted HEIC/HEIF, and verifying Storage metadata size before saving a download URL.

## 2026-07-07 (Challenge Progress After Background Media Save)

### 249. Post-save challenge updates must use the latest committed daily log
- Symptom: after completing all three habits for a challenge day, the asset tab could stay at `2/3` until the user backgrounded and foregrounded the app.
- Root cause: background media uploads patched the final Storage URLs into `daily_logs`, but the post-save challenge recompute still used the initial pre-patch `saveData` payload.
- Lesson: any post-save follow-up that decides challenge/milestone/social state must receive the latest committed daily log from background media settlement, with cache fallback, instead of closing over the initial save payload.

## 2026-07-06 (Mobile Multi-Photo Upload Retry)

### 248. Mobile media retry jobs must keep their own File and distinguish deferred recovery from terminal failure
- Symptom: after a v223 upload resilience fix, uploading multiple diet photos on mobile could still end at `일부 업로드 실패` even though previews remained visible.
- Root cause: Samsung Internet simple uploads could still contend with each other on the same mobile uplink, timeout before the Storage object was observable, and later retries depended on `input.files` still containing the selected file. When the offline outbox had a recoverable copy, the progress UI still presented the state as terminal failure.
- Lesson: serialize fragile browser-specific simple uploads, poll Storage for a late URL after client-side timeout, attach the selected `File` directly to background retry jobs/outbox backups, and show recoverable outbox-backed failures as deferred retry rather than terminal failure.

## 2026-07-05 (Media Upload Resilience)

### 246. Background media uploads should parallelize transfers but serialize document patches
- Symptom: saving multiple photos or photos plus video could feel slower after updates, and transient failures surfaced as "일부 업로드 실패" after all work completed.
- Root cause: independent background media jobs were handled one-by-one, while Samsung Internet simple uploads had no internal retry before the slower background retry path.
- Lesson: let independent Storage transfers resolve concurrently and retry transient simple-upload failures, but serialize writes back into the same `daily_logs` document so later patches do not overwrite earlier media fields or local cache state.

### 247. Version bumps must use UTF-8-safe tooling
- Symptom: a mechanical PWA version bump attempted through PowerShell text writes could corrupt Korean source strings.
- Root cause: the shell decoded/wrote files with the wrong text encoding during a broad replacement.
- Lesson: for Korean source files, perform mechanical version rewrites with UTF-8-safe tooling and immediately run Korean text integrity tests plus a focused diff check before continuing.

## 2026-07-04 (Weekly Challenge Start And Bonus Settlement)

### 242. Challenge starts must render from the mutation response before server refresh
- Symptom: after staking HBT for a 7-day weekly challenge, the asset tab could still show the start card until the user refreshed.
- Root cause: the client waited for a post-mutation `users` document refresh to pick up `activeChallenges`, and delayed Firestore reads could fall back to stale cache.
- Lesson: challenge start callables should return a client-safe active challenge payload, and the client should optimistically seed the asset cache/render from that payload before awaiting the authoritative refresh.

### 243. Paid challenge settlement needs principal/bonus accounting, not one blended amount
- Symptom: a 100% weekly challenge showed only a 5,000 HBT settlement even though the UI promised 5,000 principal plus a 2,500 HBT bonus.
- Root cause: older paid challenge records can carry a nonpositive stored bonus rate, and settlement history only stored a blended `amount`, hiding whether principal or bonus was actually paid.
- Lesson: for paid challenge tiers, treat missing or nonpositive stored bonus rates as legacy/default policy unless the tier is intentionally free. Store principal, paid bonus, target bonus, and actual received HBT separately so underpayment is visible and auditable.

### 244. Claim paths must recompute challenge completion from daily logs at payout time
- Symptom: a weekly challenge with seven qualifying daily logs could settle as 6/7 and return only principal when the last daily log had not yet been copied into the active challenge cache.
- Root cause: `settleChallengeFailure` reconciled against `daily_logs`, but `claimChallengeReward` calculated payout from cached `completedDates` only.
- Lesson: any path that calculates challenge payout must fetch the challenge date range daily logs and reconcile completion immediately before money moves. Cached progress is display state, not settlement state.

### 245. Backfill scripts must exclude their own compensation transactions
- Symptom: after a successful bonus backfill, a dry-run could treat the new compensation transaction as another underpaid settlement because it reused `challenge_settlement`.
- Root cause: the scanner excluded no generated compensation documents, so its own audit trail matched the business query.
- Lesson: idempotent compensation scripts need two guards: a stable compensation lock keyed to the source transaction, and a source scanner that excludes transactions created by the same backfill reason/doc id prefix.

---

## 2026-06-27 (Exercise Video Thumbnail Preview)

### 241. Deferred video thumbnail backfill must update the live exercise preview too
- Symptom: after an exercise video upload completed, the exercise tab could keep showing the placeholder instead of the generated thumbnail.
- Root cause: large exercise videos deferred thumbnail extraction until after the original upload, but the later `thumbPromise` result only updated pending upload metadata and persisted data paths. It did not push the resolved local/remote thumbnail back into the current `.preview-strength-img`.
- Lesson: when a media pipeline defers thumbnail work for performance, treat the live preview as a first-class consumer of the resolved thumbnail, not only Firestore/backfill state. Also clear stale saved media URL attributes when a replacement upload starts.

---

## 2026-06-22 (Challenge Stake Isolation)

### 240. Per-tier app records cannot share an aggregate on-chain settlement slot
- Symptom: settling a 5,000 HBT weekly challenge returned 12,000 HBT because the same wallet also had a 7,000 HBT master stake, creating a visible 9,500 HBT liquid increase after the weekly bonus and re-stake.
- Root cause: Firestore tracked weekly and master stakes separately, while the deployed contract stored only `challengeStakes[user]` and cleared the entire aggregate balance on any settlement.
- Lesson: do not remove valid simultaneous participation to work around an accounting defect. Use the deployed contract's tier-keyed `activeChallenges[user][tier]` path so weekly and master stakes are deposited and settled independently, while keeping the aggregate path only for older records.

---

## 2026-06-15 (Exercise Multi Media Upload Fallback)

### 239. Persist video thumbnails before the first refreshable save when possible
- Symptom: an exercise video thumbnail appeared immediately after selection, but disappeared after refresh because the persisted `strengthList` item only had `videoUrl`.
- Root cause: the save/background paths wrote the video URL first and relied on a later thumbnail backfill. If the user refreshed before that patch landed, reload had no reliable `videoThumbUrl`.
- Lesson: UI-only local thumbnails are not enough for refresh-safe video records. Wait briefly for the remote thumbnail URL before the first save or background patch, then keep the async backfill only as a fallback.

---

### 238. Offline media replay for dynamic exercise lists must insert missing items
- Symptom: uploading two exercise videos, or an exercise video plus photo, could show an upload failure and leave no saved exercise media, while two fixed-slot diet photos worked.
- Root cause: exercise media with a pending Storage URL was normalized out of `cardioList`/`strengthList`, and the offline outbox replay only patched an existing `mediaId` target instead of creating the missing list item.
- Lesson: retry/replay paths for dynamic media collections must upsert the collection item and then recalculate derived state such as points. Fixed-slot media can be patched by field name, but list media needs an insert path.

---

## 2026-06-12 (Habit Group Approved Checkin Updates)

### 237. Never demote an approved moderation record during member-owned content updates
- Symptom: a group leader had to approve the same member again whenever the member updated exercise media or summaries for an already approved checkin.
- Root cause: the member save path rewrote the checkin with `reviewStatus: 'pending'` and deleted review metadata on every qualifying exercise save.
- Lesson: split content ownership from moderation state. Member writes may update evidence fields, but once a reviewer approves a checkin, only reviewer/admin paths should change that approval state.

---

## 2026-06-05 (Daily Log Save Acknowledgement)

### 236. Never convert a primary Firestore save timeout into a successful acknowledgement
- Symptom: exercise and mind records appeared complete locally, but after refresh the dashboard returned to the server state and the records disappeared.
- Root cause: the primary daily log `setDoc()` used a timeout helper that resolved `null`, then the caller set `primarySaveAcknowledged = true` without proving Firestore had acknowledged the write.
- Lesson: primary persistence writes must either receive a real ACK or fail into a durable retry path. Only optional/background refreshes may use non-rejecting timeout fallbacks.

---

## 2026-06-05 (Habit Group Review Media Layout)

### 235. Full-width media in flex rows must reserve its own row on mobile
- Symptom: in the group leader confirmation queue, a second exercise video thumbnail overflowed outside the card instead of moving below the large playing media.
- Root cause: the mobile review media item could become `width: 100%`, but its parent strip did not wrap flex items. The following thumbnail tried to stay on the same row.
- Lesson: when a moderation card mixes expandable media and thumbnails, set the media strip to wrap, cap it to the card width, and make expanded media claim a full flex row on narrow screens.

---

## 2026-06-04 (Gallery Community Entry)

### 234. Korean integrity tests must catch plain question-mark replacement text
- Symptom: the public changelog rendered Korean copy as question-mark placeholder text, but the existing mojibake test did not fail.
- Root cause: the test caught replacement characters and some mojibake CJK ranges, but it did not check for plain repeated `?` runs in user-facing HTML.
- Lesson: for Korean-facing static pages, test both mojibake glyphs and repeated question-mark replacement text. A file can be broken even when it contains no Unicode replacement character.

---

### 233. Do not put account-linking before community entry
- Symptom: users were not completing Kakao registration when the community-entry path required opening a 1:1 chat and finishing account linking first.
- Root cause: the product goal was lightweight group participation, but the proposed flow treated identity linking as a prerequisite.
- Lesson: community entry should be direct and low-friction. Keep account linking optional and ask for it only when a user tries account-specific chatbot or reward features.

---

## 2026-06-04 (Habit Group Review Media)

### 232. Never treat a thumbnail URL as a playable video URL
- Symptom: the review queue rendered a video player, but Chrome logged `NotSupportedError: Failed to load because no supported source was found`.
- Root cause: older pending checkins had `videoThumbUrl` without `videoUrl`, and the review media fallback passed the thumbnail image URL into the video source.
- Lesson: media fallback must preserve type semantics. A thumbnail can be a preview image, but only a validated original video URL should become a `<video>` source.

### 231. Moderation queues need the same media affordances as the source feed
- Symptom: the group leader review queue showed a small media thumbnail, but videos were not playable and photos could not be enlarged.
- Root cause: the queue rendered only `mediaThumbUrl` and did not reuse the gallery lightbox/media model.
- Lesson: when moderation depends on uploaded proof, preserve both thumbnail and original media URLs in the review payload and expose the same image/video viewing affordances used in the gallery.

---

## 2026-06-03 (Habit Group Leader Review UI)

### 229. Pending moderation needs an owner-facing queue, not only member-facing status
- Symptom: members could submit exercise group checkins and see a pending state, but the group leader had no visible place to confirm them.
- Root cause: the backend review callable existed, yet the dashboard only rendered member progress and did not expose the moderation queue.
- Lesson: whenever a feature introduces a `pending` state that requires human confirmation, ship the confirmer's workflow in the same surface. A pending label is not enough unless the responsible role has an actionable queue.

### 230. Do not repeat transient pending copy across compact cards
- Symptom: a joined group card showed both a pending progress line and an extra `오늘 제출 · 확인 대기` status line.
- Root cause: daily status copy was layered on top of reward progress copy without checking for duplicate meaning.
- Lesson: compact dashboard rows should show pending state once. Prefer the persistent progress summary and action button, and reserve extra status text for exceptions such as approval or rejection.

---
## 2026-06-03 (Habit Group Full Membership UI)

### 228. Full membership recommendations should collapse by default
- Symptom: when a user had already joined two exercise groups, the dashboard still showed other groups with repeated disabled `2개 참여 중` labels.
- Root cause: the recommendation renderer treated "cannot join more" as a per-card status instead of a section-level state.
- Lesson: when a limit applies to an entire recommendation section, show the limit once and collapse unavailable choices by default. Let users expand for browsing, but avoid repeating the same disabled reason on every row.

---
## 2026-06-03 (Samsung Internet Exercise Video Upload)

### 226. Samsung upload transport workarounds must include exercise videos, not only images
- Symptom: after image upload stalls were handled, exercise video uploads could still sit at 1% with the delayed-upload UI on Samsung/Android.
- Root cause: the simple `uploadBytes` workaround was scoped to images while exercise videos still used Firebase Storage `uploadBytesResumable`, the same progress transport that can stall on Samsung Internet.
- Lesson: when a browser-specific Storage transport is proven unreliable, apply the workaround by media surface and browser, not just by MIME family. For Samsung Internet exercise videos, prefer simple `uploadBytes` with video metadata and video-sized timeout.

### 227. Simple-upload progress must be scheduled after pending upload tracking exists
- Symptom: video simple upload can start without an image-compression await, so an immediate first progress callback may fire before `_pendingUploads` has an entry.
- Root cause: the pre-upload promise starts as soon as it is created, while `beginTrackedPendingUpload()` registers the entry afterward.
- Lesson: for no-progress/simple upload paths, schedule the initial UI progress state on the next microtask so the pending tracker receives it. Otherwise the UI can still show the delayed/stalled message even when the alternate transport is active.

---
## 2026-05-26 (Challenge Same-Day Restart)

### 224. Same-day challenge restarts must not inherit the completed day
- Symptom: after claiming a completed weekly challenge and starting it again on the same KST day, the new challenge was already counted as 1/7 because today's daily log qualified.
- Root cause: `startChallenge` always used today as `startDate` and immediately checked today's log, without distinguishing a normal first start from a same-tier restart after settlement.
- Lesson: when a time-boxed challenge is completed and restarted on the same day, treat the claim day as a waiting day and set the new challenge's actual `startDate` to the next KST date. Client-side progress projection must also refuse to add dates outside the challenge range.

### 225. Post-mutation asset screens need authoritative refresh before the next action
- Symptom: after challenge reward claiming, the asset tab could keep stale active challenge state long enough for the next start flow to feel broken or blocked.
- Root cause: the UI kicked off an async refresh without awaiting it, and forced asset refreshes could still read cached user documents.
- Lesson: after challenge claim/start mutations, await an asset refresh that tries the server user document first. Cache fallback is useful for display continuity, but it should not be the first source after a successful mutation.

---
## 2026-05-17 (Samsung Internet Media Picker Kinds)

### 223. If the fallback is the only Samsung image picker path that works, make it primary
- Symptom: on staging v186, tapping `사진 선택` in Samsung Internet showed the retry/fallback panel, while `일반 선택창 열기` immediately allowed selecting and uploading photos.
- Root cause: the app still tried `showOpenFilePicker()` first for Samsung image uploads even though the observed reliable path was the native file input fallback.
- Lesson: prefer the path proven on-device over the theoretically nicer picker. For Samsung Internet image uploads, open the native image file input directly from the original tap; keep camera capture separate and leave standards picker APIs for surfaces where they are actually reliable.

### 221. Samsung upload fixes must cover transfer behavior, not only picker shape
- Symptom: after correcting Samsung Internet picker surfaces, users still saw selected exercise images stuck around 1% with a delayed-upload message.
- Root cause: picker success does not prove the upload transport is healthy. `uploadBytesResumable` can still appear stalled on Samsung Internet even after the file reaches the app.
- Lesson: for Samsung Internet image uploads, choose the simpler and more reliable upload transport when progress reporting itself becomes the failure surface. Keep the local preview and background/offline queue as the source of truth until a real Storage URL exists.

### 222. Treat Samsung picker AbortError as recoverable ambiguity
- Symptom: Samsung Internet users saw "사진이 선택되지 않았어요" after tapping photo selection, even when the picker/permission flow itself may have failed rather than the user intentionally cancelling.
- Root cause: Android picker failures, denied provider permission, and true user cancellation can all surface as a generic abort-like result.
- Lesson: on Samsung Internet media pickers, do not end the flow with only a no-file toast. Offer an immediate retry/fallback action path and keep the next fallback click inside a fresh user gesture.

### 216. Samsung picker workarounds must include the media kind
- Symptom: the desired Samsung Internet picker surface differs for image uploads and video uploads: images should open the image recent screen, while exercise videos should open the video recent screen.
- Root cause: previous picker logic treated "library upload" as one behavior and only split by browser, not by media kind and feature surface.
- Lesson: when using browser-specific picker APIs, split by both browser and media kind. Keep Chrome on its native input path, and for Samsung Internet use explicit image-only or video-only `showOpenFilePicker()` filters per upload entry point.

### 217. CTA wrappers that call `input.click()` can bypass fixed label handlers
- Symptom: the upload area label uses the Samsung system picker, but the visible add-media CTA still opens Android's generic "Camera / My Files / Files" action sheet.
- Root cause: the CTA creates or reuses a block and directly calls the hidden file input, so the corrected label `onclick` never runs.
- Lesson: when fixing mobile file picker behavior, trace from the visible CTA all the way to the final input activation. Shared picker helpers should be used by both inner labels and outer add buttons before any fallback `input.click()`.

### 218. Samsung `showOpenFilePicker()` may not honor media filters as the initial tab
- Symptom: an exercise video picker configured with video filters can still open Samsung Files on an image-heavy recent list.
- Root cause: browser file picker options are only hints to the OS picker; Samsung Files may ignore them for the initial chip/tab or list mode.
- Lesson: do not rely on `showOpenFilePicker()` for Samsung Internet exercise videos. Do not promise control over grid/list layout; the web API exposes type hints, not picker view mode.

### 219. If a Samsung picker hint throws on-device, stop using that API for the failing surface
- Symptom: adding `id`/`startIn` to improve the video picker caused Samsung Internet to show "영상 선택창을 열지 못했어요" instead of opening any picker.
- Root cause: `showOpenFilePicker()` support is not uniform across Samsung Internet versions and option sets; passing newer hints can synchronously fail.
- Lesson: do not layer more hints onto a failing native picker API. For Samsung exercise videos, use the stable `input[type=file]` path with `accept=video/*` inside the user's tap, and reserve `showOpenFilePicker()` only for the image surfaces where it has been observed to help.

### 220. Samsung native file inputs can open an action chooser instead of a useful file list
- Symptom: switching exercise videos to `input[type=file][accept=video/*]` avoided the `showOpenFilePicker()` error but opened Samsung Internet's "Camera / My Files / Files" action sheet.
- Root cause: Android/Samsung browser input pickers may route through an app chooser even with a video accept hint.
- Lesson: for Samsung exercise videos, prefer `showOpenFilePicker()` without risky `id`/`startIn` options to open the Files recent list directly. Keep native input only as a fallback, and never reintroduce the failing `startIn` picker hints.

---
## 2026-05-15 (Samsung Internet Photo Picker)

### 215. Do not make `showOpenFilePicker()` the global Android image path
- Symptom: v179 improved Samsung Internet by opening the Files recent screen, but Chrome Android regressed from the image picker grid to the Files recent list.
- Root cause: the runtime switched every browser with `window.showOpenFilePicker` to the system picker, ignoring that Chrome's plain image file input already opens a better native photo grid.
- Lesson: choose the picker by observed browser behavior, not only API availability. Keep Samsung Internet on `showOpenFilePicker()` when that is the least bad route, and keep Chrome Android on the plain image file input path.

### 214. Permission-denied pickers need user-retap fallbacks, not async auto fallback
- Symptom: Samsung Internet's library button still opened Android's generic "작업 선택" sheet instead of the useful recent-images screen, and users who denied the first permission prompt could be left with a broken-feeling flow.
- Root cause: v178 skipped `showOpenFilePicker()` on Android/Samsung to avoid the permission prompt, but the useful path on that browser is exactly the system file picker reached by `showOpenFilePicker()`. The risky part is auto-clicking a fallback file input after a denial, because that can lose user activation.
- Lesson: when a picker API needs permission, use it when it opens the better native surface, but on denial/failure render explicit retry choices that the user taps. Keep fallback input clicks inside a fresh user gesture.

### 210. Separate camera capture failures from Android gallery/provider picker failures
- Symptom: after a Samsung Internet upload fix, the first report said camera upload was broken, but direct testing showed camera capture worked while the library button opened a generic action sheet without Gallery.
- Root cause: the web file input path can be interpreted by Samsung Internet/Android as a generic file provider chooser even when `accept="image/*"` is present; this is a different failure mode from camera/auth return.
- Lesson: for mobile photo bugs, verify camera capture and library selection as separate flows. Keep the working camera `capture` path stable, and make the library path explicitly image-only with a standards picker fallback, no stale `capture`, and PWA version rotation.

### 211. Do not lead Samsung Internet photo uploads with a permission-first picker API
- Symptom: Samsung Internet may show an OS permission prompt the first time a user taps photo selection; users who choose deny can experience upload as broken.
- Root cause: starting with `showOpenFilePicker()` can create a permission-denial trap, and async fallback file input clicks may no longer have the original user activation.
- Lesson: on Android/Samsung Internet, start with the plain image file input path and keep standards picker APIs for less risky browser contexts. If users already denied permission, explain the browser permission reset path instead of assuming another click will re-prompt.

### 212. Camera return auth grace must cover slow Samsung Internet restores
- Symptom: a Samsung Internet user still saw the Google login screen after taking a photo on v177.
- Root cause: a 45-second returned-camera grace may be too tight when Samsung Internet restores the page, service worker assets, and Firebase Auth state slowly or in a partial reload.
- Lesson: keep the pre-camera marker long enough to survive the external app handoff, and keep returned-camera auth suppression comfortably longer than the expected Firebase restore window. Do not shorten the camera recovery window on early focus events.

### 213. Auth must be able to read camera recovery markers before app-core is ready
- Symptom: after pressing OK in the Samsung camera, the app could immediately show the Google login screen rather than merely waiting for a recovery timer.
- Root cause: `app-core.js` owned the media picker recovery reader, but `auth.js` decides whether to render the logged-out shell. On a camera return reload, auth can run before app-core exposes its helper, or the HTML shell can briefly show the login modal before modules settle.
- Lesson: any guard that suppresses the logged-out shell must be owned or duplicated in the auth/bootstrap layer. Persisted recovery markers should be readable directly by auth and by a tiny HTML bootstrap class before the app's large runtime finishes loading.

---
## 2026-05-12 (PWA Asset Rotation After Runtime Fixes)

### 209. Runtime fixes must rotate the PWA asset version before mobile retesting
- Symptom: a Samsung Internet camera/auth fix reached production, but the affected phone still reproduced the old login-return behavior.
- Root cause: the changed `app-core.js` and `auth.js` kept the same `?v=176` URLs and `habitschool-v176` service worker cache, so Samsung Internet/PWA clients could continue using stale module/cache entries.
- Lesson: whenever runtime JS changes are meant to fix a real-device mobile issue, bump the aligned release version across `index.html`, local module imports, `styles.css`, and `sw.js` cache/precache entries before staging or production validation.

## 2026-05-10 (Samsung Internet Camera Auth Return)

### 208. Camera recovery markers must survive Samsung Internet page restoration
- Symptom: after the first Samsung Internet camera fix, gallery uploads worked but taking a new photo could still return to the Google login screen.
- Root cause: the recovery flag lived only in memory and the login modal is visible by default. If Samsung Internet restored or reloaded the page after the camera app, Firebase Auth could briefly emit `null` before the in-memory marker existed.
- Lesson: for Android camera handoffs, persist a short recovery marker before opening the camera and hide the default logged-out shell while that marker is active. Convert long "camera open" grace into a shorter "returned and auth is settling" grace once the app resumes.

## 2026-05-08 (Samsung Internet Camera Recovery)

### 207. Do not clear media inputs while Android camera/file picker recovery is still settling
- Symptom: on Samsung Internet Android, a user could return from camera capture and see meal photos disappear or briefly land on the login screen.
- Root cause: camera/file picker handoff can trigger visibility/focus/auth and daily-log reload events while selected files and pending uploads are still local-only.
- Lesson: treat file picker recovery as a short protected state. During that window, preserve local previews and pending uploads, and delay logged-out shell rendering until Firebase Auth has had a chance to recover.

## 2026-05-03 (Asset Challenge Settlement Timing)

### 206. Treat repeated audio balance feedback as a clear calibration signal
- Symptom: after raising meditation tone volume once, the user still heard the voice as too dominant and asked to lower voice while increasing alert tones.
- Root cause: the first correction was too conservative for phone speaker perception; short oscillator cues still did not compete with browser TTS.
- Lesson: when the user gives repeated sensory feedback, make a decisive calibration step instead of tiny incremental changes. Keep constants explicit so the next adjustment is obvious.

### 205. Balance meditation TTS and tones by perceived device loudness, not raw API volume
- Symptom: after adding browser TTS for breathing guidance, the follow-up tone cues sounded much smaller than the spoken voice on mobile.
- Root cause: `SpeechSynthesisUtterance.volume = 1` uses the browser/system speech path, while WebAudio oscillator tones were capped at a conservative `0.16` peak with much lower phase volumes.
- Lesson: when mixing TTS and generated tones, set explicit balance constants and verify the relative perceived loudness. Short tones often need a higher peak than their numeric value suggests, especially on phone speakers.

### 202. Challenge cards must separate full success from next-day partial settlement
- Symptom: on the 7th day of a weekly challenge, a 6/7 partial completion could still render as `7일 위클리 성공!` with a reward-claim CTA, and the HBT history filled with repeated `0 HBT 실패` settlement rows.
- Root cause: the client treated final-day partial progress as a settleable terminal state too early, and the asset tab had two challenge renderers: the newer fast path and an older server-log-waiting path that could redraw stale state later.
- Lesson: for time-boxed challenges, use three explicit states: in-progress, full-completion claimable, and next-day partial settlement. Do not write HBT transaction rows when no HBT moved, and keep a single owner for the user-facing challenge renderer.

### 203. Replacement photo previews must clear prior deletion markers before any save snapshot is built
- Symptom: after deleting the first diet photo, choosing another image, and saving, the app could show an offline-backup toast and the refreshed record lost the first meal photo.
- Root cause: `removeStaticImage()` marked the preview with `data-user-removed`, but `previewStaticImage()` did not clear that marker when a replacement file was accepted, so save code still treated the visible new photo as an intentional deletion.
- Lesson: every replacement-upload path must clear deletion markers and stale saved-url metadata before starting a new pending upload. A visible preview is not enough if hidden DOM state still says the slot was removed.

### 204. Connectivity fallback toasts should distinguish true offline from delayed save confirmation
- Symptom: a mind-record save could show `오프라인 보관함` even though refresh later showed the record was saved correctly.
- Root cause: transient Firestore/WebChannel failures and delayed acknowledgements were grouped under the same offline outbox message as real offline saves.
- Lesson: keep the offline outbox safety net, but message delayed online saves as a backup/retry state rather than literal offline mode. Users need to know whether the app is disconnected or just waiting for confirmation.

## 2026-04-20 (Diet Method Reminder Consent)

### 177. When a user asks for a simple yes/no consent flow, keep both the copy and the state transition just as direct
- Symptom: the diet-method consent modal kept longer explanatory button labels and delayed the actual `remindersEnabled` save until after browser-level push permission succeeded, which felt indirect and did not match the requested `네 / 아니오` behavior.
- Root cause: I treated notification transport setup and product preference saving as the same state change, and I also left explanatory UI text too verbose for a binary decision step.
- Lesson: for preference consent modals, separate the app preference from device permission wiring. If the user says "yes", save the app-side setting immediately, then continue with device/browser setup as a follow-up step. Keep the modal copy and buttons as short as the decision itself.

### 178. Never ship `index.html` changes without an explicit integrity check for UTF-8 Korean copy and critical tags
- Symptom: staging deployed as a blank white page because `index.html` had been saved with broken Korean text and malformed tag fragments, even though the JavaScript bundle itself was fine.
- Root cause: I focused on module/test/build verification and missed that a shell-based edit had corrupted the HTML document encoding and markup before deploy.
- Lesson: if `index.html` changes, add and run a regression check that looks for a few exact Korean strings plus critical modal button markup, and do a quick fetch of the deployed HTML after hosting deploy. HTML integrity is a separate deploy gate, not something build success can prove.

### 179. In this repo, a user saying `스테이징` means deploy to the staging server, not just git staging
- Symptom: I treated `스테이징` as a request to stage files with Git, while the user expected an actual deploy to the Firebase staging environment.
- Root cause: I followed the English Git meaning instead of the project-specific shorthand the user was using repeatedly.
- Lesson: in this workspace, interpret `스테이징` as `commit if needed, push, and deploy to the staging server` unless the user explicitly says `git add` or `stage files`.

### 180. When third-party admin scripts only create CSP source-map noise, prefer a pinned local asset over widening production policy
- Symptom: `/admin.html` showed red CSP errors in DevTools because a CDN-hosted `Chart.js` file triggered a blocked `.map` fetch, even though the chart itself was loading and rendering.
- Root cause: the page depended on an external script whose debugging sidecar request did not match the app's intentionally narrow `connect-src`, and the tempting fix was to broaden CSP just to silence DevTools.
- Lesson: for admin-only libraries that do not need a live CDN dependency, self-host a pinned vendor file and strip the `sourceMappingURL` trailer if needed. Keep CSP focused on real runtime requirements, not DevTools convenience fetches.

### 181. Mobile helper copy should say only the changed behavior, not re-explain the whole feature
- Symptom: the diet-method helper text still felt long on mobile because it explained both the mechanism and the reassurance in full sentences.
- Root cause: I optimized for completeness instead of the phone-sized reading path, so the copy repeated context the surrounding UI already provided.
- Lesson: for compact mobile helper areas, reduce copy to the one changed behavior and one reassurance. Prefer phrases like `바뀌어요`, `그대로예요`, `골라보세요` over full explanatory sentences when the UI already names the feature.

### 182. If a dashboard CTA detours through profile for configuration, the save action should return to the originating surface
- Symptom: tapping `프로필에서 바꾸기` from the dashboard opened the profile selector flow, but after choosing a diet method the user stayed in profile instead of returning to the dashboard context they started from.
- Root cause: I treated the selector as a standalone profile action and did not preserve the entry context for completion.
- Lesson: when a dashboard action opens a settings flow in another tab, carry a lightweight return target through the modal flow and route the user back after a successful save. Only keep the user in the settings tab when they opened the selector there directly.

### 183. For mobile method cards, never concatenate two advisory sentences when one short line can carry the point
- Symptom: diet-method surfaces such as `고단백 식단` still rendered as bulky two-line explanations even after earlier shortening, and narrow badges like `식전 알림 11:30, 17:30` pushed cards into awkward wraps.
- Root cause: I shortened individual sentences but still combined multiple guidance sources and left verbose badge labels in a space-constrained mobile layout.
- Lesson: for mobile selection cards and guide panels, use one short meal cue, one short support line, and a compact badge label like `11:30·17:30`. Avoid stacking multiple advisory sentences unless the user explicitly asks for more detail.

### 185. After splitting a large stylesheet, inspect the first and last lines before shipping
- Symptom: the assets tab lost its orange summary card styling and showed the default white `.card` surface instead.
- Root cause: the stylesheet split left `styles-features.css` with a broken opening comment, which made the first wallet asset rules at the top of the file parse unreliably in the browser.
- Lesson: after moving CSS into a new file, explicitly inspect the first and last lines for broken comment markers or truncated blocks. A one-line parse issue at the file boundary can create a visual regression that looks unrelated to the refactor.

### 186. When a feature adds a new Firestore field, production deploy must include `firestore:rules`, not just hosting/functions
- Symptom: on `2026-04-21`, production users saw `식단 방법 저장 중 문제가 생겼어요.` when selecting a diet method, even though the code and staging environment were already correct.
- Root cause: the diet-program feature started writing `users/{uid}.programPreferences.diet`, but production Firestore rules were still on the `2026-04-07` release that did not allow `programPreferences`. Staging had the newer `2026-04-20` rules, so the bug only survived on production.
- Lesson: when a change depends on a new Firestore field or a rules whitelist update, treat `firestore:rules` as part of the production release contract. After deploy, verify the live Firestore rules release timestamp or contents instead of assuming hosting/function deploys are enough.

### 187. Redirect-based mobile Google login must survive the auth-restore gap without repainting the logged-out shell
- Symptom: Galaxy users could complete Google account selection and then land back on the first login screen as if sign-in had failed.
- Root cause: the Samsung Internet redirect flow cleared its pending-login marker too early, and the logged-out `onAuthStateChanged` branch was allowed to redraw the login modal before redirect auth restoration had fully settled.
- Lesson: for mobile redirect auth, keep a short recovery grace window after return from the provider, suppress the logged-out shell during that window, and only clear the pending-login marker after either auth is restored or the grace window expires.

### 188. When a user gives exact replacement copy for a compact guide slot, remove adaptive progress wording from that slot instead of blending both
- Symptom: the diet method guide in `내 기록` kept adding phrases like `사진 2장 준비됨` even after the user explicitly wanted fixed one-line method descriptions.
- Root cause: I treated the method copy and save-progress feedback as compatible layers inside the same small UI slot, which made the result noisy and ignored the user's requested wording.
- Lesson: if a compact guide area gets exact user-provided copy, keep that slot stable and move any dynamic progress feedback to badges or other supporting UI. Do not prepend `준비됨`, counts, or other adaptive phrases onto the requested sentence.

### 184. Compact diet summaries should show the method name only once and spend the second line on the actual cue
- Symptom: the compact diet summary rendered as `스위치온 다이어트` on the chip and then repeated `스위치온 다이어트 · 초기 저탄수, 이후 균형` on the next line, which wasted space and pushed the meaningful cue down.
- Root cause: I kept the generic `method name + guide` pattern in the status line even after the method label had already moved into the top chip.
- Lesson: when a compact card already has a visible method label, the next line should contain only the actionable cue. If difficulty still matters, fold it into the chip label rather than repeating the method name in the body.

### 189. Redirect-login grace timers must not clear the pending marker just because auth is still restoring
- Symptom: Galaxy users could tap Google login, see the button switch to `로그인 확인 중...`, and still get dropped back to the first screen before sign-in finished.
- Root cause: the earlier fix added a grace concept, but the recovery timer still cleared pending login state after 4 seconds whenever `auth.currentUser` was still null. On mobile redirect flows, that condition is normal during restoration, so the timer was tearing down the protection too early. The marker was also stored only in `sessionStorage`, which is fragile across Samsung/mobile redirect round-trips.
- Lesson: for mobile redirect auth, keep the pending marker in a storage tier that survives browser/app handoff, and only clear it when auth is restored or the full recovery window actually expires. Never treat `auth.currentUser` still being null during the grace window as proof that recovery failed.

### 190. If the user asks to simplify a compact method card, delete the secondary line and promote the whole card as the action
- Symptom: the selected diet-method card still used a second support line such as `가볍게 걷기부터 이어가요.` and a separate `프로필에서 바꾸기` button, which made the small mobile box feel busy.
- Root cause: I kept layering extra reassurance copy and a nested CTA inside a surface whose job had already narrowed to "show the chosen method and let the user change it."
- Lesson: for compact mobile selector summaries, keep one main line of meaning and let the whole card open the selector. If an option is removed from the catalog, map legacy saved values to the nearest surviving option instead of silently dropping users back to `미선택`.

### 191. When a mobile install CTA used to be one-tap, do not fall back to manual instructions until after a short native-prompt wait
- Symptom: tapping `홈 화면에 추가` on mobile sometimes opened install instructions instead of the native PWA install prompt, even on browsers where one-tap install had previously worked.
- Root cause: the CTA checked only whether `beforeinstallprompt` had already been captured at click time. On some Android flows the event arrives slightly later, so the code fell through to manual instructions too aggressively.
- Lesson: for supported Android install surfaces, bridge a short wait for `beforeinstallprompt` before showing manual guidance. Manual instructions are the fallback after native prompt capture has had a fair chance, not the first response to a missing prompt object.

### 192. Push notification routing must target the app shell and the app must understand every focus value it emits
- Symptom: tapping `지금 기록` from meal-time push notifications could appear to do nothing, even though the notification itself arrived correctly.
- Root cause: the service worker picked the first same-origin window, which could be a non-app page like `admin.html`, and the app-side deeplink handler only had a special case for `focus=upload` while reminder notifications were emitting values like `lunch` and `dinner`.
- Lesson: for PWA notifications, prefer an existing app-shell window over arbitrary same-origin clients and pass the destination URL into the running app explicitly. Also keep the app-side deeplink parser in lockstep with every `focus` value emitted by backend notifications.

### 193. When Samsung Internet keeps failing on redirect auth in real use, pivot normal browser tabs back to popup instead of extending the same recovery path again
- Symptom: even after adding persistent pending markers and longer redirect recovery windows, some Galaxy users still looped between Google account selection and the first login screen while `로그인 확인 중...` briefly appeared.
- Root cause: the remaining failures were no longer caused by UI repaint timing alone. On some Samsung Internet browser sessions, the forced redirect path never restored a Firebase user via `getRedirectResult()`, so the app kept re-entering the same dead-end recovery flow.
- Lesson: do not keep reinforcing the same redirect path after repeated real-device failures. For Samsung Internet, use popup login in normal browser tabs and reserve redirect only for narrower contexts that truly need it, such as standalone mode. If redirect ever times out or errors, persist a popup override so the next attempt cannot repeat the same loop.

### 194. In large date-loading functions, normalize the effective selected date once at the top before passing it through new UI helpers
- Symptom: the meditation guide rollout made the sleep/mind tab show `데이터를 불러오는 중 오류가 발생했습니다.` because `loadDataForSelectedDate(...)` called `applyMeditationLogToUi(..., { selectedDateStr })` even though `selectedDateStr` was never declared in that function.
- Root cause: I threaded a new helper call into an existing loader and reused a variable name that existed elsewhere in the file, but I did not create a local normalized date alias inside the function itself.
- Lesson: when a loader receives `dateStr` and multiple downstream calls want a normalized selected date, define `const selectedDateStr = ...` once near the top and use that consistently for doc ids, UI restores, and save helpers. In large shared modules, never assume a similarly named variable already exists in local scope.

### 195. Admin-only reward operations should live in the control tower, not inside member-facing asset flows
- Symptom: the reward-market rollout initially left admin-only recovery actions mixed into the user asset tab and user snapshot payload, even though operators already had a dedicated admin surface.
- Root cause: I optimized for shipping the redeem flow quickly and let operational affordances stay close to the user UI instead of drawing a hard boundary between member actions and operator controls.
- Lesson: when a feature introduces manual review, retries, or ops refresh controls, default those actions to `admin.html` (the control tower) and keep user-facing tabs focused on end-user tasks like redeeming and viewing coupons. If a snapshot or stylesheet exists only to support admin actions, strip it back out of the member flow once the control surface is available.

### 196. Once a UI moves to a new renderer, every event handler must move with it or user input can resurrect the old screen
- Symptom: typing into `쿠폰 수령 연락처` made the reward-market cards lose their product imagery and revert to the earlier plain-card layout.
- Root cause: the main snapshot path had already moved to `renderRewardMarketSnapshot()` / `renderRewardMarketCatalogView()`, but the phone input and save handlers were still calling the older `renderRewardRecipientPhonePanel()` and `renderRewardMarketCatalog()` pair.
- Lesson: after introducing a replacement renderer, grep every interaction handler that mutates the same state and migrate them in the same change. Do not leave mixed old/new render paths wired to the same UI surface.

### 197. Mock reward flows must not consume real balances or live issuance quotas
- Symptom: the reward-market point flow was subtracting points and reducing exchange limits even in `mock` mode, which makes staging coupon tests look like real economic events.
- Root cause: the point-settlement transaction precharged points unconditionally before provider issuance, and the issuance-usage rollup counted every active redemption status regardless of mode or whether the charge was later refunded.
- Lesson: for reward systems with `mock` and `live` modes, charge balances only in `live`, refund any precharge that falls into manual review, and count issuance quotas only from live charged redemptions.

### 198. When duplicate issuance paths share the same ledger write, create the doc ref through one helper instead of re-declaring it ad hoc
- Symptom: tapping `테스트 발급` on staging immediately failed with `쿠폰 교환 처리 중 오류가 발생했습니다.` because the callable crashed on `ReferenceError: reserveLedgerRef is not defined`.
- Root cause: the legacy HBT redemption path still declared `reserveLedgerRef`, but the newer point-settlement path reused the batch write without recreating that ref after a refactor.
- Lesson: when a ledger/doc reference is written in more than one redemption path, create it through a shared helper and add a smoke test for the cheaper path (`mock` in this case). Shared batch writes are easy to break when one branch keeps a local variable and the other silently loses it.

### 199. Do not re-force Samsung Internet Google login back to redirect after real-device redirect failures
- Symptom: after switching Samsung Internet back to redirect login, Google account selection returned to the first login screen with no signed-in state.
- Root cause: I let the earlier "popup opens a separate tab" symptom override the later stronger evidence that Samsung redirect restoration can fail completely in normal browser tabs.
- Lesson: for Samsung Internet, keep normal browser tabs on popup login and reserve redirect only for installed/standalone contexts that truly require it. Also clear any stale redirect pending marker when the current browser context now resolves to popup, so an old failed redirect cannot keep the login shell stuck.

### 200. Firestore reconnect delays must never be treated as empty user data
- Symptom: when Firestore reported `client is offline` or optional asset checks timed out, the header point badge could fall back to `0`, HBT would not load, and daily-log photos/gallery media could disappear until several refreshes.
- Root cause: several loaders used timeout fallbacks that looked like real empty snapshots. That allowed delayed Firestore reads to skip independent HBT loading, overwrite media caches with empty daily logs, or replace gallery results with an empty SDK cache.
- Lesson: distinguish deferred connectivity from authoritative empty data. Keep the last good local snapshot visible, start non-Firestore sources such as onchain/REST independently, and only clear UI/cache when a real server result proves there is no data.

### 201. User-facing notification toasts need per-document consumption, not only a timestamp checkpoint
- Symptom: the same `공감케어님과 연결됐어요.` friend connection toast could appear again on each login, making it look like the friend request was being re-accepted.
- Root cause: dashboard notification polling treated `friend_connected` as new based only on a localStorage timestamp checkpoint. If that checkpoint was missing, stale, or read concurrently before being written, the same notification document was toasted again.
- Lesson: for user-facing notifications, persist consumed notification document IDs and keep an in-memory seen set for the current session. Mark notifications consumed before showing toasts so repeated renders cannot replay the same event.

---
## 2026-04-16 (Admin Email Audit Visibility)

### 170. Cold-start Android shells must not rely on a transparent Custom Tab/TWA handoff as the only visible launch path
- Symptom: the installable APK could appear to do nothing when tapped, and on some devices it became awkward to uninstall until the user closed stuck processes.
- Root cause: the launcher stayed visually transparent while it waited for Chrome/TWA handoff, and cold-start browser surfaces could stall or ANR before any visible app UI appeared. That made the shell feel dead even when the process was technically working.
- Lesson: for installable Android shells, give the launcher an immediate visible surface and choose the most reliable browser handoff for the entry point. If share-target or other advanced flows still need TWA, scope TWA to those paths instead of making every cold start depend on a fragile custom-tab bootstrap.

### 171. The app-icon launcher flow should not share the same TWA path as advanced share or verified-link entry points
- Symptom: even after loading-screen and fallback fixes, the installed APK could still feel dead when opened from the home-screen icon or the package installer's `열기` button.
- Root cause: the normal `ACTION_MAIN` / `CATEGORY_LAUNCHER` path was still routed through the same Chrome TWA/custom-tab bootstrap used for trusted share flows, so any browser-side stall in that stack made the whole installed app look broken.
- Lesson: treat the app icon as the simplest and most reliable entry point. Open it through a plain external browser surface, and reserve TWA/custom-tabs for the flows that truly need them, such as share-target handling or trusted deep-link behavior.

### 172. A native-import success toast is not proof that the visible exercise UI kept the imported step count
- Symptom: Health Connect could say `Samsung Health에서 8,765보를 가져왔어요` while the exercise input and ring still showed the older saved value like `6,244`.
- Root cause: the deep-link handler applied the imported steps and showed the toast, but a later `loadStepData()` restore wrote stale Firestore `steps` back into the visible UI during the same session.
- Lesson: for native-to-web handoffs, verify the full render order, not just the event handler that shows success feedback. If saved state can reload after an import, the code needs an explicit precedence rule so the newest in-memory import survives the restore pass.

### 173. Firestore backend timeouts should trigger a shared reconnect backoff, not just a wall of offline warnings
- Symptom: when Cloud Firestore briefly failed to reach the backend, the console filled with follow-on warnings from friendships, onboarding, assets, and token checks, but the app itself had no proactive reconnect behavior beyond the SDK's passive fallback.
- Root cause: retryable connectivity failures were caught piecemeal in feature code and only logged. There was no shared app-level scheduler to retry after short delays or when the tab became visible/online again.
- Lesson: when multiple features can fail from the same Firestore connectivity hiccup, centralize recovery. Add a shared reconnect helper with short backoff steps (for this app, `1s` and `3s`), hook it into the main offline/error catch paths, and keep the feature catches lightweight.

### 174. Asset links readiness checks should treat extra fingerprints as non-blocking unless an exact match is explicitly requested
- Symptom: the Android release-readiness flow reported `assetlinks.json` as failed even though the expected debug fingerprint was present, because the file also contained another valid fingerprint for the same package.
- Root cause: the check treated any additional fingerprint as a blocking mismatch instead of distinguishing between "expected fingerprint missing" and "expected fingerprint present plus extras".
- Lesson: for multi-cert/internal-testing Android setups, readiness checks should require the expected fingerprint set to be present by default and only fail on extra fingerprints in an explicit exact-match mode.

### 175. Hosted APK automation must not silently prefer a stale release artifact without current signing context
- Symptom: the repo could contain an old `app-release.apk` from an earlier environment, which made it possible for hosting prep to serve that artifact even when the current machine had no active release-signing configuration.
- Root cause: artifact selection looked only at file presence, not whether the current environment still had release-signing hints that made the release output trustworthy for this run.
- Lesson: when release and debug artifacts can coexist, prefer the release APK only if current signing hints are present. Otherwise treat stray release files as stale and fall back to the actively reproducible debug artifact.

### 176. Android release-signing docs and Gradle path resolution must agree on the same base directory
- Symptom: release signing looked configured and the keystore file existed under `android/signing/`, but `:app:bundleRelease` still failed with `Keystore file ... android\\app\\signing\\... not found`.
- Root cause: the sample docs and properties used `storeFile=signing/...` as if paths were relative to the Android root, while `android/app/build.gradle.kts` resolved that relative path from the `app` module directory.
- Lesson: if signing examples tell operators to place the keystore under `android/signing/`, the Gradle script must resolve relative `storeFile` values with `rootProject.file(...)`. Do not rely on module-local `file(...)` unless the docs and examples also point to module-local paths.

### 169. Android Browser Helper WebView fallback is not safe unless the fallback activity is declared and exercised
- Symptom: the hybrid app could launch fine when Chrome handled the TWA path, but still died on devices where no compatible TWA browser was available.
- Root cause: I enabled `WEBVIEW_FALLBACK_STRATEGY` in the launcher but did not declare `com.google.androidbrowserhelper.trusted.WebViewFallbackActivity` in `AndroidManifest.xml`. That meant the fallback path itself threw `ActivityNotFoundException` at runtime.
- Lesson: whenever I rely on Android Browser Helper's WebView fallback, I must add the fallback activity to the manifest and verify the path explicitly by disabling the browser/TWA provider during emulator or device QA.

### 168. If the user asks to keep the original app icon, scale or wire the existing asset instead of redesigning it
- Symptom: I responded to an icon sizing complaint by introducing a brand-new launcher illustration, which created a second mismatch: the app no longer looked like Habitschool to the user.
- Root cause: I optimized for visual cleanup instead of respecting the product constraint that the existing icon artwork itself was not up for redesign.
- Lesson: when the request is about icon size, padding, or crop, preserve the original asset and only adjust the adaptive-icon wiring or insets. Do not introduce new launcher art unless the user explicitly asks for a rebrand.

### 167. Never ship an Android install link without launching the built shell at least once on an emulator or device
- Symptom: I published an APK link that installed successfully, but tapping the app immediately failed because the launcher activity crashed before Chrome/TWA could open.
- Root cause: I verified the APK build artifact and signing/assetlinks assumptions, but I did not execute the actual Android launch path. A `LauncherActivity` subclass was calling browser-helper metadata too early and crashed only at runtime.
- Lesson: any time I share an installable Android build, I must complete one real launch on an emulator or device and verify the top activity stays alive. Build success and signature checks are not enough for install-link validation.

### 166. Native surface work must be verified on both footprint and round-trip behavior, not just successful builds
- Symptom: the Android widget shipped with a wider-than-expected footprint, and the in-app `Health Connect에서 가져오기` flow could return without importing steps in the user's actual shell flow.
- Root cause: I treated Android build success and code-path review as sufficient proof, but native UX depends on resource sizing and full deep-link round trips across web -> native -> web.
- Lesson: for Android shell features, verify two separate contracts before calling the work done: the rendered footprint on the launcher/widget grid, and the end-to-end return path from web CTA to native activity back into the web app with the expected payload intact.

### 163. Do not claim an admin UI is visible until the exact surface and entry point are verified in code or the running app
- Symptom: I reported that inactivity email audit details were available, but the user still could not find them from the member-management list.
- Root cause: I confirmed the data plumbing and modal implementation, then overgeneralized that into "the feature is visible" without checking the exact surface the user expected: direct visibility from the list itself rather than only inside a detail modal.
- Lesson: For admin tooling, verify the exact entry point the user named. If the request says "from the members tab," confirm whether the information is visible in the list, in a modal, or behind another click, and describe it precisely before saying the feature is available.

### 164. Sparse audit data should not render empty placeholder cards for every row in an admin list
- Symptom: once inactivity email history was surfaced directly in the member list, every user row showed bulky 3-day / 7-day empty cards even when no email had ever been sent.
- Root cause: I optimized for consistency of structure instead of density of useful information, so absent data got the same visual weight as real audit events.
- Lesson: In admin tables, sparse operational data should default to silence. Show compact summaries only when an event actually exists, and avoid repeating "not sent" placeholders across every row unless the user explicitly needs absence-state auditing.

### 165. Contract-based daily limits must be keyed to the contract's reset window, not the app's local calendar day
- Symptom: before 오전 9시 KST, the assets screen could show the full HBT conversion quota as available, but the onchain mint reverted with `ExceedsUserDailyCap`.
- Root cause: the UI and server pre-check summed successful conversions by KST `date` string, while the contract enforces daily caps by UTC day (`block.timestamp / 86400`), which resets at 오전 9시 KST.
- Lesson: whenever the product surfaces an onchain quota, derive usage from the same timestamp window the contract uses. For UTC-day limits, aggregate by timestamp range, not a local date label, and explicitly show the reset time in the UI.

---
## 2026-04-14 (Dashboard Selected Date Sync)

### 94. Upload-speed improvements must not remove the short synchronous wait that makes saved video thumbnails feel immediate
- Symptom: after the upload-speed refactor, exercise video saves finished faster overall but reopened records and gallery cards often lost their thumbnail for a few seconds.
- Root cause: the new flow stopped waiting for `thumbPromise` during save and pushed thumbnail completion entirely into a later background patch. That improved save latency but regressed the "saved video already has a thumbnail" expectation that the previous flow provided.
- Lesson: when optimizing media-save latency, identify which post-upload artifacts are part of the user's immediate success criteria. For exercise videos, keep a bounded wait for the thumbnail during save, then fall back to background patching only if that short wait still misses.

### 93. Client-generated video thumbnails must be rebound to the final uploaded URL as soon as that URL resolves
- Symptom: even with a persistent local thumbnail cache, saved exercise videos could still reopen with a delayed live-frame fallback when the user saved before local thumbnail extraction finished.
- Root cause: the extracted thumbnail existed, but it was not immediately re-keyed to the final storage URL once the upload resolved. If save happened before `persistSavedExerciseBlock()` saw the local thumb, refresh paths still missed the cache.
- Lesson: when media uploads and client-side thumbnail extraction race each other, store the thumbnail under the final uploaded URL at both rendezvous points: when the thumbnail finishes and when the upload URL finishes. That way either completion order still leaves a refresh-safe cache entry.

### 92. A video thumbnail cache that only lives for the current session is too weak for refresh and gallery recovery
- Symptom: saved exercise videos could still show a placeholder for a few seconds after refresh, then suddenly show a live frame, even though the client had already extracted a usable thumbnail earlier.
- Root cause: the local extracted thumbnail cache only used `sessionStorage`, so refresh and gallery paths could miss it and fall back to slower live-video frame loading whenever `videoThumbUrl` had not been patched yet.
- Lesson: when a client-generated media preview must survive refreshes until the server-side thumb is ready, keep a bounded persistent cache keyed by the final media URL and make every consumer path consult that cache before using a live video fallback.

### 91. When a secondary processing UI keeps destabilizing the core media flow, remove it cleanly if the user prefers the pre-feature behavior
- Symptom: `썸네일 제작중` kept causing repeated regressions across exercise preview, refresh, and gallery/share surfaces even after several condition tweaks.
- Root cause: I continued tuning a non-essential intermediate state instead of recognizing that the safest path was to remove the feature once the user explicitly preferred the old behavior.
- Lesson: when an optional status UI introduces cascading regressions in a core flow and the user asks for rollback, stop layering more guards. Remove the feature end to end, preserve only the underlying persistence fixes that still matter, and return the product to a known-good baseline first.

### 85. When a processing badge lives on a generic upload container, the setter must verify committed media before rendering it
- Symptom: `썸네일 제작중` could still show inside a blank upload box even after the obvious pre-upload toggle was removed.
- Root cause: the pending-state host for static images was the whole `.upload-area`, and `setThumbPendingState()` trusted the incoming `visible` flag without checking whether the slot actually had a committed media URL and visible preview.
- Lesson: for any state mounted on a broad container instead of the media node itself, add a final render-time guard inside the setter. Refuse to show the processing state unless committed media is present and visibly rendered.

### 86. For image-based pending overlays, "visible preview" must mean computed visibility plus actual rendered dimensions
- Symptom: the thumbnail-pending badge could still appear on what looked like an empty slot because the image element technically existed and had saved metadata, but it had not rendered a visible box yet.
- Root cause: checking only saved-url state and a simple `display !== 'none'` test was too weak. An image can still be visually absent while those conditions pass.
- Lesson: when gating UI on whether an image preview is "showing", verify the rendered state with `getComputedStyle(...)`, `offsetWidth`, and `offsetHeight`, not only the presence of the DOM node or saved metadata.

### 87. Do not generalize intermediate media-processing UI across photos and videos when the product need is video-specific
- Symptom: `썸네일 제작중` kept leaking into diet and sleep photo slots even though users already see the original image immediately and only the video path actually benefits from an intermediate poster-generation state.
- Root cause: I treated thumbnail-pending as a generic media concern instead of checking whether the product actually needed that state for each media type.
- Lesson: if the UX problem exists only for video poster generation, scope the state to strength-video uploads only. For photos, show the original image directly and skip extra processing UI altogether.

### 88. When a UI policy is strict, enforce it inside the shared helper instead of relying only on call sites
- Symptom: photo slots could still show the shared thumbnail-pending badge even after several caller-side fixes removed the obvious `visible: true` paths.
- Root cause: the shared helper still allowed any host type, so a missed caller path or stale state could reintroduce the badge outside the intended video-only scope.
- Lesson: when the rule is absolute, put the guard in the shared helper itself. In this case, `setThumbPendingState()` must refuse every non-strength host and clear any leftover badge before returning.

### 89. Replacement uploads must not clear an in-flight pending entry just because the UI is still carrying the previous saved URL
- Symptom: replacing an existing media item and saving while the new upload was still in flight could end with `일부 업로드 실패`, even though the UI preview looked fine.
- Root cause: `persistSavedPreview()` / `persistSavedExerciseBlock()` used the presence of a fallback saved URL as a signal that it was safe to delete `_pendingUploads`. In replacement flows, that fallback URL could belong to the old media while the new upload still had not finished.
- Lesson: when a screen temporarily preserves the old committed URL during replacement upload, only clear the pending entry after the in-flight upload has a matching resolved URL. If the pending upload is unfinished or its resolved URL differs from the currently persisted one, keep the pending entry alive.

### 90. If a local video frame is already visible, treat it as a usable thumbnail and hide "thumbnail pending" UI
- Symptom: the exercise video card could show a clear frame preview while still overlaying `썸네일 제작중`, which felt contradictory and noisy.
- Root cause: the pending logic only looked for a remote `videoThumbUrl` and ignored locally extracted poster frames stored in `data-local-thumb` or already rendered in the preview image.
- Lesson: for video uploads, base the pending UI on user-visible state, not only final remote metadata. If a meaningful local poster frame is already visible, suppress the pending badge and let the remote thumb upload finish silently.

### 84. Secondary processing states should appear only after the user-facing item actually exists, and their styling should stay subordinate
- Symptom: the new `썸네일 제작중` indicator could appear too early, during the pre-upload phase before the saved media was visibly committed, and the badge styling pulled too much attention for what is only an intermediate processing step.
- Root cause: I tied the indicator to the file-transfer lifecycle instead of the committed media lifecycle, and I styled the text like a primary status chip rather than a soft, in-context overlay.
- Lesson: when adding an intermediate processing state, anchor it to the moment the user-facing artifact truly exists in the UI or database. For secondary states like thumbnail generation, prefer subtle blur/overlay treatment over loud badges so the main content remains the focal point.

### 83. Any dashboard summary next to a selected-date control must derive its state from the selected date, not a hidden `todayStr`
- Symptom: the `하나씩 기록` / dashboard hero at the top of `내 기록` kept showing today's score and completion state even after the user changed the date picker to another day.
- Root cause: `loadDataForSelectedDate()` updated the selected document and form state, but the dashboard hero still computed from `getDatesInfo().todayStr` and never re-rendered against the selected day's cached log.
- Lesson: whenever a screen has a selected-date control, audit every adjacent headline and summary card to ensure it reads from the same selected date source. If the form and summary can diverge, re-render the summary after the selected-date load completes and use the selected document cache instead of silently falling back to `today`.

---
## 2026-04-12 (Mainnet Cutover Regression)

### 82. Gallery caches must not replace a previously visible feed item with an incomplete background-upload draft
- Symptom: after saving a new exercise video or sleep image, switching to the gallery could show gray placeholders or even an empty-state message because the app replaced the visible cached item with a document version that still lacked finalized media and thumbnails.
- Root cause: the save flow eagerly upserted `galleryHydrationData` into `cachedGalleryLogs` and also triggered a forced `loadGalleryData(true)` even when media uploads were still finishing in background jobs. That let an incomplete Firestore document override the older, usable gallery state.
- Lesson: when media uploads continue after the main form save, update the record-tab cache immediately but defer gallery-cache replacement until background media reconciliation finishes. Never force-refresh gallery data from Firestore while the current save still depends on unfinished upload/thumbnail patches.

### 76. Dashboard hero summaries should concentrate the main metric near the headline instead of repeating it in lower stat cards
- Symptom: the `오늘의 루틴` card kept feeling busy even after the action rows were improved, because the daily score lived in a separate lower stat box while the top copy still lacked a clear headline-side progress summary.
- Root cause: I treated the hero as "headline plus extra cards" instead of deciding which single metric belongs in the first eye path. That left the top area visually weak and the lower area redundant.
- Lesson: when a dashboard hero has one dominant daily metric like `0/80`, place it directly in the headline summary cluster and remove any duplicate stat boxes beneath it. For mobile product UI, the first scan should answer `what should I do next?` and `how far along am I?` without making the user inspect a second row of cards.

### 77. Adjacent summary panels should be removed once the upstream panel absorbs their job
- Symptom: after the routine hero absorbed action status and daily point progress, the separate `오늘의 인증 현황` card immediately felt unnecessary and made the page look repetitive.
- Root cause: I improved the primary card but left the downstream summary card in place, so the page still repeated the same state in two different visual blocks.
- Lesson: when a top-level dashboard card gains enough clarity to cover a status summary, audit the very next panel and remove it if it no longer introduces new information. Better hierarchy often comes from deleting the second explanation, not decorating it.

### 78. Daily completion UI should use a realistic success threshold, not only the theoretical point maximum
- Symptom: the dashboard still felt discouraging because the routine hero implied users must hit the full 80 points to look "done", even though the real behavior standard is that 65+ points already counts as a successful day.
- Root cause: I tied the hero's visual completion state to the raw category maxima (`30 + 30 + 20`) instead of the product's practical success threshold.
- Lesson: when a habit system has both a theoretical max score and a lower "good enough" completion line, the dashboard should use the practical line for green-complete state, progress percentage, and headline summaries. Keep the per-category raw points visible, but let the success threshold drive the emotional feedback.

### 79. Collapsed dashboard heroes must keep the primary headline and daily score in the always-visible row
- Symptom: even after simplifying the routine hero, the card still felt noisy because the main title lived in the expandable body while the top row showed a small kicker plus a status pill. When the card was collapsed, the most important context disappeared.
- Root cause: I treated the collapsed row as metadata instead of the main summary surface, so the design duplicated information across a kicker, subtitle, points card, and lower copy.
- Lesson: for mobile dashboard heroes with a collapse affordance, the always-visible row should contain the real headline and the single most important metric or status. Supporting copy that does not survive collapse should be removable first.

### 80. Mobile dashboard headlines should fit a strict character budget before visual polish
- Symptom: even after the hero hierarchy improved, the starting headline `식단부터 기록해요` still felt a bit long and visually heavy for the compact top row.
- Root cause: I optimized the structure first but did not re-check whether the actual Korean copy still fit the tighter mobile headline slot.
- Lesson: once a mobile summary row is compressed to a single headline plus one badge, re-evaluate the headline copy with a very short character budget. If the user asks for a tighter phrase, shorten the source label and the fallback/default text together so the UI stays consistent.

### 81. On very small mobile widths, shrink badge chrome before letting a dashboard hero row wrap
- Symptom: the top dashboard row still broke into two lines on mobile because the title, completion badge, and `접기` button competed for space.
- Root cause: I had improved the content hierarchy but left the mobile badge/button padding and min-widths too generous, so the layout wrapped before the typography or chrome adapted.
- Lesson: when a mobile summary row must keep title + status + toggle on one line, first tighten the badge/button padding, font size, and min-widths under small breakpoints. Treat wrapping as the last resort, not the default.

### 75. Compact mobile action chips should be re-composed before adding more badges or metrics
- Symptom: after adding score badges to the dashboard `오늘의 루틴` actions, the three-column mobile chips became cramped and one label wrapped vertically, which made the whole panel feel broken instead of improved.
- Root cause: I preserved the old narrow 3-up chip layout and layered extra numbers onto it without first reconsidering how the content should scan on a phone-width card.
- Lesson: when adding new information to a compact mobile dashboard control, step back and redesign the composition first. Prefer fewer, clearer rows with stable hierarchy over squeezing more badges into an already-tight 3-column strip.

### 74. Integration success UI must not depend on an immediate fresh round-trip if the action itself already succeeded
- Symptom: after a successful Haebit Coach `!연결`, the modal closed and success feedback appeared, but the profile card still said there was no recent connect history until a later reload caught up.
- Root cause: the client wrote `chatbotConnectLastLinkedAt`, then immediately reloaded the user document and trusted that read as authoritative even when it lagged behind the just-completed write. The optimistic success state never got rendered first, so stale data could visually erase the success.
- Lesson: when a user action already succeeded and the client has the new state locally, render that optimistic success immediately and treat the next read as reconciliation. If the follow-up read is older or missing the new timestamp, merge the fresher local state instead of overwriting it.

### 69. Slow onchain wallet history must never block the first render or reuse a false empty state
- Symptom: the wallet `HBT 거래 기록` box could sit empty for ~20 seconds and then suddenly populate, which made users think the feature was broken even though the onchain data eventually arrived.
- Root cause: the client waited for the slow `getHbtTransferHistory` callable before rendering any transaction history, and the static HTML placeholder said "아직 거래 기록이 없습니다" before JavaScript had a chance to reconcile cached or Firestore-backed history.
- Lesson: when a wallet screen combines fast local/app history with slow onchain reconciliation, render in stages. Show cached history immediately, render fast Firestore history first, label the panel as syncing while onchain rows load, and only show a true empty state after every source has completed.

### 70. Pending integration state must not hijack the app's normal first tab
- Symptom: the app could open on `프로필` instead of `내 기록` because a leftover Haebit Coach connect token overrode the normal first-tab selection after sign-in.
- Root cause: the signed-in bootstrap treated any pending chatbot-connect token as a reason to force the `profile` tab, even though the actual connect confirmation can be handled with a modal from any tab.
- Lesson: when an integration has pending state, surface it with a modal, banner, or lightweight prompt first. Do not let unrelated pending flow state replace the product's primary landing tab unless the user explicitly deep-linked there.

### 71. Browser handoff flows need automatic recovery after the first transient failure, not just a passive pending banner
- Symptom: the Haebit Coach `!연결` flow could still feel broken because a Kakao in-app to browser handoff failed once, showed a pending warning, and then stopped progressing unless the user tapped `다시 확인`.
- Root cause: the pending token was preserved, but the recovery path only performed one automatic fetch and then entered a long cooldown on transient errors. That left the user in limbo during exactly the unstable few seconds after browser handoff.
- Lesson: for token handoff flows, keep the pending token and add a few automatic follow-up retries after transient failures. A pending banner is useful, but it should be backup UI, not the only recovery mechanism.

### 72. External integration domains must be added to CSP `connect-src` before relying on browser-side fetch
- Symptom: the Haebit Coach `!연결` flow kept sitting in a pending state even after retry improvements because the browser could not successfully fetch the chatbot API.
- Root cause: hosting CSP allowed Google, Firebase, BSC, and Kakao domains, but it did not include `https://habitchatbot.onrender.com`, so browser fetches to the chatbot server could be blocked at the policy layer.
- Lesson: every time a browser feature talks directly to a new external API, update `firebase.json` CSP `connect-src` in the same change and verify the actual domain is present before debugging retries, tokens, or auth state.

### 73. `!연결` UX must distinguish magic-link completions from fallback registration-code history
- Symptom: after a successful Haebit Coach `!연결`, the profile card could still say `최근 연결 이력은 아직 없어요`, and the modal could show a vague Kakao label like `사용자`.
- Root cause: the app only displayed `chatbotLinkCodeLastUsedAt`, which belongs to the fallback registration-code path, and it trusted the chatbot token display name even when Kakao did not provide a real nickname.
- Lesson: when a product supports both magic-link connect and fallback code connect, store and render separate history for each path. Also treat generic placeholder names like `사용자` as unnamed labels in the UI instead of presenting them as trusted account identity.

### 68. Wallet HBT history must be designed from actual token movement, not only from app-authored Firestore events
- Symptom: the wallet `HBT 거래 기록` box could show challenge stake and conversion rows but still miss direct HBT inflow/outflow that happened onchain, which made the history feel incomplete.
- Root cause: the first pass treated `blockchain_transactions` as the full source of truth even though that collection only logs selected product events and not every ERC-20 transfer affecting the user's wallet.
- Lesson: for wallet asset history, start by enumerating every real balance-changing path. If the product can receive or send HBT outside a narrow app flow, merge app-authored semantic events with onchain token transfer history and dedupe by tx hash instead of assuming Firestore alone is enough.

### 66. App fixes must go to staging first, then only go to prod after explicit user confirmation
- Symptom: some recent fixes were pushed straight to production even though the intended release flow was staging validation first.
- Root cause: I treated a small UI/runtime fix as safe enough for direct production deploy and did not consistently enforce the repo's deployment rule at the release step.
- Lesson: for every hosting/functions change, deploy to staging first, report the staging URL/status, wait for the user's go-ahead, and only then deploy to production. Do not skip the staging hop just because the patch looks small.

### 67. Stable invite codes must be issued server-side once, never regenerated opportunistically on the client
- Symptom: a user's invite link could appear to change because several client-side wallet/auth flows silently generated a fresh `referralCode` whenever the field looked missing or stale.
- Root cause: referral code issuance lived in multiple browser paths instead of a single authoritative server path, and Firestore rules still allowed the client to write `referralCode` directly.
- Lesson: any user-facing identifier that must stay stable should be owned by one server-side ensure/claim path. Clients may request or display it, but they should not mint or overwrite it. When tightening this kind of ownership, remove the field from client-write rules in the same change and verify cache/version bumps so old browser code stops trying legacy writes.

### 65. Transient wallet/challenge toasts need explicit UTF-8 verification before deploy
- Symptom: the challenge application flow briefly showed mojibake during the HBT approval wait state even though most permanent wallet UI text looked correct.
- Root cause: a copied toast string in `js/blockchain-manager.js` contained broken Korean text, and because it only appears during a short-lived approval state it was easy to miss in normal smoke checks.
- Lesson: when changing wallet or challenge flows, verify not only the steady-state screen but also transient toasts, loading messages, approval prompts, and retry warnings in the actual interaction sequence. If any user-facing copy changes, bump the cache/app version in the same fix so stale PWA assets do not preserve the broken text.

### 64. Any flow that stakes onchain before writing Firestore must persist a recovery handle and detect stake drift before allowing retries
- Symptom: a `5000 HBT` weekly challenge start could shrink the wallet by `10000 HBT` when the callable failed after the first successful onchain stake and the user retried the same challenge.
- Root cause: the client submitted `stakeForChallenge()` before the `startChallenge` callable created the Firestore record. When the callable threw a 500, there was no persisted `stakeTxHash` recovery path and no client-side check for unreconciled onchain stake, so a retry could send a second identical stake.
- Lesson: for every challenge-start or similar two-phase flow, 1) persist the successful onchain tx hash locally before the post-tx callable, 2) retry the callable idempotently using that tx hash, 3) compare onchain aggregate stake vs recorded active challenge stake before allowing a new deposit, and 4) do not treat a same-tx retry as a duplicate active challenge on the backend.

### 60. Mainnet cutover must include Functions env, service-worker cache bump, and stale chain-state cleanup together
- Symptom: production wallet copy looked partly updated, but halving progress still showed testnet totals (`49,200`), weekly/master challenge state from testnet kept rendering, and users could keep seeing stale chain-era data after hosting deploys.
- Root cause: hosting switched to mainnet copy, but production callable Functions were still falling back to testnet env defaults, the PWA service worker version lagged behind the app asset version, and legacy `activeChallenges` documents had no chain metadata so they survived the cutover untouched.
- Lesson: for every future chain cutover, treat the release as a 3-part migration: 1) bump app + service-worker cache version together, 2) pin project-specific Functions env files so prod/staging resolve to the intended chain at deploy time, 3) add chain metadata plus cleanup logic for existing Firestore challenge state before calling the rollout complete.

### 61. Wallet asset history and explorer links must resolve through the active chain, not generic contract pages
- Symptom: after the mainnet launch, the wallet tab could still show mixed-chain HBT history, plain contract-address links, and stale `currentRate` wording that made the source of truth harder to verify.
- Root cause: the HBT transaction feed was querying user history without an active-chain filter, the wallet links pointed to generic address pages instead of token-holder views, and cache-busted asset versions were not bumped alongside the wallet UI refresh.
- Lesson: whenever wallet copy or explorer links change, verify 1) HBT history is filtered to the active chain, 2) holder-facing links use the token page with the relevant address parameter, 3) visible wording matches product language (`비율`), and 4) app + service worker versions are bumped together so users actually receive the fix.

### 62. Point history UI must be designed from the real earning sources, not just the most obvious collection
- Symptom: the wallet showed only diet/exercise/mind entries even though users also earn or spend points through reactions, challenge results, admin adjustments, referrals, and bonuses.
- Root cause: the first pass built point history only from `daily_logs.awardedPoints` plus a small subset of blockchain transactions, while several other point flows either live in different collections or are not logged as history at all.
- Lesson: before shipping any wallet history UI, enumerate every `coins` mutation path first. Then separate them into: 1) directly renderable from existing collections, 2) derivable with acceptable queries, 3) impossible to reconstruct because no history is stored. If category 3 exists, call it out and plan a dedicated point-history write path instead of pretending the history is complete.

### 63. Keep helper Cloud Functions narrowly scoped; do not copy challenge-policy logic into unrelated wallet funding flows
- Symptom: wallet gas prefunding failed with a 500 and the client showed `현재 챌린지 보상 정책을 불러오지 못했습니다` even though the user was only trying to get BNB gas.
- Root cause: `prefundWallet` accidentally contained a copied challenge-bonus policy block and referenced `def.tier`, which does not exist in that function. A simple gas top-up path was therefore blocked by unrelated business logic.
- Lesson: for operational helpers like gas prefund, wallet export, or balance checks, keep dependencies minimal and audit for pasted logic before deploy. If a function does not need challenge state or tokenomics policy to do its job, it should not fetch them.

## 2026-04-03

### 59. Cloud Functions?占쎌꽌??`admin.firestore.FieldValue.*`??湲곤옙?吏 留먭퀬 `firebase-admin/firestore`??`FieldValue`占?吏곸젒 ?占쎌빞 ?占쎈떎
- **利앹긽**: `daily_logs`???占?占쎈릺?占쎈뜲 `awardPoints` ?占쎈━嫄곤옙? `Cannot read properties of undefined (reading 'increment')`占?源⑥졇 `users.coins`媛 ?占쎈Ⅴ吏 ?占쎌븯??
- **洹쇰낯 ?占쎌씤**: ???占쎈줈?占쏀듃??emulator/runtime 議고빀?占쎌꽌??`admin.firestore.FieldValue`媛 ??占쏙옙 ?占쎌쟾?占쎄쾶 蹂댁옣?占쏙옙? ?占쎌븯占? ?占쏀엳 Firestore ?占쎈━占??占쏀뻾 ??`increment`, `serverTimestamp`, `delete` ?占쎌텧??以묎컙???占쎌죱??
- **援먰썕**: Cloud Functions?占쎌꽌 Firestore sentinel 媛믪쓣 ???占쎈뒗 `const { FieldValue } = require("firebase-admin/firestore")`占?import?占쎄퀬, 肄붾뱶 ?占쎈컲?占쎌꽌 `FieldValue.increment()`, `FieldValue.serverTimestamp()`, `FieldValue.delete()`泥섎읆 吏곸젒 ?占쎌슜?占쎌빞 ?占쎈떎. ?占쎌씤??蹂댁긽泥섎읆 ?占쎈━占?湲곕컲 ?占쎌쟻 濡쒖쭅?占?emulator 濡쒓렇源뚳옙? 諛섎뱶???占쎌씤???占쎌젣 諛섏쁺??利앸챸?占쎌빞 ?占쎈떎.

## 2026-04-03 (?占쎄퇋 怨꾩젙 濡쒖뺄 ?占??寃占?

### 57. 湲곗〈 怨꾩젙占??占쎌씤?占쎄퀬 ?占쎈궡吏 留먭퀬 ?占쎄퇋 媛??怨꾩젙?占쎈줈???占???占쎈쫫??寃利앺빐???占쎈떎
- **利앹긽**: 湲곗〈 怨꾩젙?占쎌꽌??濡쒖뺄 ?占?占쎌씠 ?占쎈뒗 寃껋쿂??蹂댐옙?吏占? ??怨꾩젙?占쎌꽌??濡쒓렇??吏곹썑 吏占?珥덇린?占쏙옙? `PERMISSION_DENIED`占??占쏀뙣?占쎈떎.
- **洹쇰낯 ?占쎌씤**: `users/{uid}` 洹쒖튃 ?占쎌씠?占쎈━?占쏀듃???占쎌젣 ?占쎄퇋 ?占쎌슜??珥덇린???占쎈뱶(`walletCreatedAt`, `encryptedKey`, `walletIv`, `walletVersion`, `createdAt`)媛 鍮좎졇 ?占쎌뿀??
- **援먰썕**: Auth/?占쎈낫??吏占??占쎌꽦泥섎읆 ?占쎌쿂????踰덈쭔???占??寃쎈줈??湲곗〈 怨꾩젙 ?占쏙옙?留뚯쑝濡쒕뒗 ?占쎌튇?? 濡쒖뺄 寃占?泥댄겕由ъ뒪?占쎌뿉 **?占쎄퇋 媛??怨꾩젙 1???占??*??諛섎뱶???占쏀븿?占쎈떎.

### 58. 濡쒖뺄 emulator占????占쎈뒗 Storage URL 寃利앹씠 ?占쎌쁺 URL占??占쎄낵?占쏀궎吏 ?占쎈뒗吏 ?占쎌씤?占쎌빞 ?占쎈떎
- **利앹긽**: Storage Emulator ?占쎈줈?占쎈뒗 ?占쎄났?占쏙옙?占? ?占?占쎈맂 ?占쎌쭊 URL??`http://127.0.0.1:9199/...` ?占쏀깭??UI媛 ?占쎌쑀?占쏀븯吏 ?占쏙옙? URL?占쎈줈 ?占쎈떒???占쎌쭊??蹂듭썝?占쏙옙? 紐삵뻽??
- **洹쇰낯 ?占쎌씤**: `isValidStorageUrl`?占??占쏙옙? ?占??遺꾩꽍 濡쒖쭅??`firebasestorage.googleapis.com`占??占쎌슜?占쎈룄占??占쎈뱶肄붾뵫???占쎌뿀??
- **援먰썕**: staging/local 寃占??占쎄꼍???占쎌엯?占쎈㈃ URL/?占쎈찓??寃利앸룄 ?占쎄퍡 ?占쎄꼍 ?占쏙옙??占쎌쑝占?諛붽퓭???占쎈떎. Storage/Hosting/Auth URL 寃利앾옙? ?占쎌쁺 ?占쎈찓?占쎈쭔 ?占쎌젣?占쏙옙? 占?占?


## 2026-03-26 (紐⑤컮??踰꾧렇 ?占쎌젙 + ?占쎈뒫 媛쒖꽑 ?占쎌뀡)

### 43. UI 濡쒕뵫 ?占쏀깭??紐⑤뱺 醫낅즺 寃쎈줈(?占쎄났/?占쏀뙣/占??占쎌씠???占쎌꽌 諛섎뱶???占쎌젣?占쎌빞 ?占쎈떎
- **利앹긽**: ??吏占????占쎌펷?占쏀넠??媛???占쎄뎄???占쎌떆?? ?占쎈갑占????占쎌긽(30占?罹먯떆 ?占쏀듃 寃쎈줈 ?占쎌슜).
- **洹쇰낯 ?占쎌씤**: `updateAssetDisplay`??catch 釉붾줉占?`userSnap.exists() === false` 遺꾧린??`hideWalletSkeleton()` ?占쎌텧 ?占쎌쓬.
- **援먰썕**: ?占쎌펷?占쏀넠/濡쒕뵫 UI占?蹂댁뿬二쇰㈃ 諛섎뱶??紐⑤뱺 醫낅즺 寃쎈줈?占쎌꽌 ?占쎌젣??占?
  ?占쎄났 寃쎈줈 ?占쎌뿉 **?占쎈윭 寃쎈줈, 占??占쎌씠??寃쎈줈** 紐⑤몢 ?占쏙옙?. `finally` 釉붾줉 ?占쎌슜 沅뚯옣.

### 44. 釉붾줉泥댁씤/?占쏙옙? 紐⑤뱢 濡쒕뱶?占?Firestore UI ?占쎌씠??濡쒕뱶???占쎌쟾??遺꾨━?占쎌빞 ?占쎈떎
- **利앹긽**: ??吏占???占?濡쒕뵫??20占?嫄몃┝. ethers.js CDN + blockchain-manager + ?占쎌껜???占쎌텧???占쎈즺?占쎌뼱??Firestore 荑쇰━媛 ?占쎌옉?占쎈뒗 援ъ“.
- **援먰썕**: ?占쏙옙? ?占쎌〈??CDN, 釉붾줉泥댁씤 RPC)???占쎌슂???占쎌뾽占??占쎈┰?占쎌씤 ?占쎌뾽(Firestore)???占쎌꽌??臾띰옙? 占?占?
  1. Firestore ?占쎌씠??利됱떆 ?占쎌떆 ???占쎌슜??泥닿컧 濡쒕뵫 1~2占?
  2. 釉붾줉泥댁씤 紐⑤뱢?占?諛깃렇?占쎌슫?占쎌뿉??蹂꾨룄 濡쒕뱶 ???占쎈즺 ???占쎌껜???占쎌씠?占쎈쭔 ?占쎈뜲?占쏀듃

### 45. 媛ㅻ윭占??占쏀꽣???占쎌쭊/?占쎌뒪???占쎈뒗 湲곕줉???占쏀븿?占쎌빞 ?占쎈떎
- **利앹긽**: 媛ㅻ윭占???占쏙옙??"?占쎌쭅 湲곕줉???占쎌뼱?? ?占쎌떆. ?占쎌젣濡쒕뒗 steps(留뚮낫占?, meditationDone(紐낆긽 泥댄겕) 湲곕줉???占쎌쓬.
- **洹쇰낯 ?占쎌씤**: `hasMediaForFilter`媛 ?占쎌쭊 URL, ?占쎌뒪?占쎈쭔 泥댄겕?占쎄퀬 steps.count, meditationDone?占?臾댁떆.
- **援먰썕**: 媛ㅻ윭由ъ뿉 ?占쎌떆??"?占쏙옙? ?占쎈뒗 湲곕줉" ?占쎌쓽占?紐낇솗????占? ?占쎌쭊/?占쎌긽/?占쎌뒪???占쎌뼱???占쎈룞 湲곕줉(嫄몄쓬?? 紐낆긽 泥댄겕)???占쎌쑝占??占쎌떆.

### 46. fetchOnchainBalance ?占쏀뙣 ??0???占쎌떆?占쎈㈃ ???占쎈떎
- **利앹긽**: ??吏占?占?濡쒕뵫 ??HBT媛 "0 HBT"占??占쎄퉸 ?占쎌떆?占쎈떎媛 ?占쏀솗??媛믪쑝占?諛뷂옙?
- **洹쇰낯 ?占쎌씤**: `fetchOnchainBalance` null 諛섑솚 ?占쎈뒗 ?占쎈윭 ??媛뺤젣占?"0 HBT" innerHTML ?占쎌젙.
- **援먰썕**: ?占쏙옙? API ?占쎌텧 ?占쏀뙣/null ?占쎈떟 ??"誘명솗???占쏀깭(議고쉶 占?..)"占??占쏙옙???占? ?占쎌젣 0?占쏙옙? 議고쉶 ?占쏀뙣?占쏙옙? 援щ텇 遺덌옙??占쏀븷 ??0???占쎌떆?占쎈㈃ ?占쎌슜?占쏙옙? ?占쎈룄.

### 47. 鍮꾨룞占?archive ?占쎌닔媛 ?占쏙옙? ?占?占쎌쓣 race condition?占쎈줈 ??占쏙옙?????占쎈떎
- **利앹긽**: 二쇨컙 誘몄뀡???占쎌젙?占쎈룄 ?占쎄씀 ?占쎌젣?? ?占쎈윭 占??占쎌젙?占쎈룄 諛섎났 諛쒖깮.
- **洹쇰낯 ?占쎌씤**: ??占?占?諛⑸Ц ??LS 罹먯떆??吏?占쎌＜ ?占쎌씠?占쎈줈 `archiveWeekAndReset`??鍮꾨룞占??占쏀뻾 ?占쎌옉. ?占쏙옙?媛 誘몄뀡 ?占??`saveWeeklyMissions`)???占쎈즺???占쎌뿉 archive??Firestore `setDoc`???占쎈즺?占쎈ŉ ??誘몄뀡??null占???占쏙옙?占?
  - ?占쎌씠???占쎈룄?? archive ?占쎌옉(?占쎈뜑) ???占쏙옙? ?占????archive Firestore ?占쎄린 ?占쎈즺(null)
- **?占쎌젙**:
  1. `archiveWeekAndReset`: setDoc ??`getDoc`?占쎈줈 ?占쎌옱 weekId ?占쎌씤 ???占쏙옙? ??二쇱감 誘몄뀡?占쎈㈃ null ??占쏙옙?占쎄린 ?占쎈왂
  2. `_archivedWeekIds` Set?占쎈줈 媛숋옙? weekId???占??archive 以묐났 ?占쎌텧 李⑤떒
- **援먰썕**: 鍮꾨룞湲곕줈 諛깃렇?占쎌슫???占쏀뻾?占쎈뒗 "?占쎈━ ?占쎌닔"??諛섎뱶??議곌굔遺 ?占쎄린(read-then-write)占?援ы쁽??占? ?占쏙옙? ?占쎌뀡??癒쇽옙? ?占쎈즺?占쎌쓣 媛?占쎌꽦????占쏙옙 怨좊젮?占쎌빞 ?占쎈떎.

### 48. PIL?占쎌꽌 ?占쎄뎅???占쏀듃 ?占쎈뜑占???malgun.ttf(?占쎈컲占????占쎌젙 湲?占쏙옙? 源⑤쑉由곕떎
- **利앹긽**: feature-graphic ?占쏙옙?吏?占쎌꽌 "占? 湲?占쏙옙? ?占쎌긽?占쎄쾶 ?占쎈뜑留곷맖.
- **洹쇰낯 ?占쎌씤**: `malgun.ttf`(?占쎈컲占????占쎌젙 ?占쎄린(22~26px)?占쎌꽌 "占? ???占쏙옙? ?占쎄뎅??湲?占쏙옙? ?占쎈せ ?占쎈뜑占? `malgunbd.ttf`(援듸옙?占????占쎌씪 ?占쎄린?占쎌꽌 ?占쎌긽 ?占쎈뜑占?
- **援먰썕**: Windows PIL ?占쏙옙?吏 ?占쎌꽦?占쎌꽌 ?占쎄뎅???占쎌뒪?占쎈뒗 `malgunbd.ttf`(援듸옙?占?占?湲곕낯?占쎈줈 ?占쎌슜??占? ?占쎈컲占??占쎌슜 ???占쎌씠利덈퀎占?湲??源⑥쭚 ?占쏙옙? 諛섎뱶???占쎌씤.

---

## 2026-03-25 (紐⑤컮??媛ㅻ윭占?踰꾧렇 ?占쎌젙 ?占쎌뀡 #2)

### 37. async ?占쎌닔 ??try/catch 諛붽묑??await???占쎌펷?占쏀넠 怨좎갑???占쎈컻?占쎈떎
- **利앹긽**: 媛ㅻ윭占???占쏙옙 媛???占쎌펷?占쏀넠(?占쎌깋 ?占쎈젅?占쎌뒪?占?? ?占쏀깭?占쎌꽌 硫덉떠 ?占쎌씠?占쏙옙? ?占쎌떆?占쏙옙? ?占쎌쓬.
- **洹쇰낯 ?占쎌씤**: `_loadGalleryDataInner()`?占쎌꽌 ?占쎌펷?占쏀넠??蹂댁뿬以 吏곹썑 `getDoc()` ?占쎌텧??try/catch 諛붽묑???占쎌튂.
  Firestore ?占쎄껐 遺덉븞?????占쎈떦 `await`?占쎌꽌 throw ???占쎌닔 醫낅즺 ???占쎌펷?占쏀넠??DOM???占쎄뎄 ?占쎈쪟.
- **援먰썕**:
  1. ?占쎌펷?占쏀넠/濡쒕뵫 UI占?蹂댁뿬以 ?占쏀썑??紐⑤뱺 async ?占쎌뾽?占??占쎌쇅 ?占쎌씠 try/catch占?蹂댄샇.
  2. 以묒슂??鍮꾨룞占??占쎌닔 ?占쎌껜占?理쒖긽??try/catch占??占쏀븨???占쎌쟾占?援ъ텞. ?占쎈뼡 ?占쎌쇅??濡쒕뵫 ?占쏀깭占?怨좎갑?占쏀궎占?????
  3. "蹂댁“ ?占쎌씠??(移쒓뎄 紐⑸줉 ?? ?占쏀뙣??臾댁떆?占쎄퀬 硫붿씤 ?占쎌씠???占쎈뜑留곻옙? 怨꾩냽 吏꾪뻾.

### 38. 媛숋옙? 湲곕뒫??????占쏙옙 ?占쎌쑝占??占쎌옄?占쎌쓣 諛섎뱶???占쎌튂?占쎌폒???占쎈떎
- **利앹긽**: ?占쎌궛 ??移쒓뎄 珥덌옙? 諛뺤뒪媛 ?占쎈줈????占쏙옙 ?占쎈Ⅸ ?占쎌옄??踰꾪듉 ?占쏙옙??? 珥덌옙? 肄붾뱶 ?占쎌떆 ?占쎌쓬).
- **援먰썕**: ?占쎌씪??湲곕뒫 而댄룷?占쏀듃媛 ??占??占쎌긽???占쎌쓣 ??
  1. ??怨녹쓣 ?占쎌젙?占쎈㈃ ?占쎈㉧吏??諛섎뱶???占쎄린??
  2. 媛?占쏀븯占?怨듯넻 ?占쎌닔/HTML ?占쏀뵆由우쑝占?異붿텧???占쎌씪 ?占쎌뒪 ?占쏙옙?.
  3. ?占쎄퇋 湲곕뒫(珥덌옙? 肄붾뱶 ?占쎌떆 ?? 異뷂옙? ??紐⑤뱺 吏꾩엯?占쎌뿉 ?占쎌떆 諛섏쁺.

---

## 2026-03-25 (而ㅿ옙??占쏀떚 ?占쎌꽦??+ 珥덌옙? ?占쎌뒪???占쎌뀡)

### 35. Firestore rules 蹂寃쏙옙? git commit留뚯쑝濡쒕뒗 ???占쎈떎 ??firebase deploy ?占쎌닔
- **利앹긽**: `isAllowedUserField()`??`referralCode` 異뷂옙? ??commit/push ?占쏙옙?占??占쎌젣 Firestore???占쎌쟾??沅뚰븳 嫄곤옙?.
- **援먰썕**: Firestore rules, Storage rules 蹂寃쏙옙? 諛섎뱶??`firebase deploy --only firestore:rules` (?占쎈뒗 `storage`) 蹂꾨룄 ?占쏀뻾 ?占쎌슂.
  git commit?占?肄붾뱶 ?占?占쎌씪 占? 洹쒖튃 諛섏쁺?占?firebase deploy媛 ?占쎌빞 ??
- **泥댄겕由ъ뒪??異뷂옙?**: ??Firestore ?占쎈뱶 異뷂옙? ??rules ?占쎌씠?占쎈━?占쏀듃 異뷂옙? ??**firebase deploy --only firestore:rules** ?占쏀븿?占쎌꽌 諛고룷

### 36. try/catch 踰붿쐞占?理쒖냼?占쏀븷 占???愿???占쎈뒗 肄붾뱶占?媛숋옙? catch??臾띰옙? 占?占?
- **利앹긽**: 蹂듯샇???占쎄났 ??`updateDoc(referralCode)` ?占쏀뙣媛 "v2 吏占?蹂듯샇???占쏀뙣"占??占쎈せ 濡쒓퉭??
  ?占쎌슜?占쎌뿉寃뚮뒗 蹂듯샇???占쎈윭占??占쏀빐?????占쎄퀬, referralCode ?占???占쏀뙣??議곗슜??臾삵옒.
- **援먰썕**: try/catch 釉붾줉?占?紐⑹쟻蹂꾨줈 遺꾨━??占?
  蹂듯샇??濡쒖쭅 ??蹂듯샇???占쎌슜 catch. ?占??濡쒖쭅 ???占???占쎌슜 catch.
  ?占쎈줈 ?占쎈Ⅸ ?占쏀뙣 耳?占쎌뒪占?媛숋옙? catch??臾띠쑝占??占쎈윭 吏꾨떒??遺덌옙??占쏀빐占?

---

## 2026-03-22 (嫄몄쓬??湲곕뒫 異뷂옙? & 媛ㅻ윭占?吏???占쎌젙 ?占쎌뀡)

### 29. Gemini 紐⑤뜽: gemini-2.0-flash ?占쎌슜 湲덌옙? ??諛섎뱶??gemini-2.5-flash占??占쎌슜
- **利앹긽**: `gemini-2.0-flash` 紐⑤뜽??deprecated?占쎌뼱 Cloud Function?占쎌꽌 404 ?占쎈윭 諛쒖깮.
- **援먰썕**: **gemini-2.0-flash???占쏙옙? ?占쎌슜?占쏙옙? 占?占?** 紐⑤뱺 Gemini API ?占쎌텧?占?`gemini-2.5-flash`占??占쎌슜.
  ?占쎌닚 OCR ??thinking??遺덊븘?占쏀븳 ?占쎌뾽?占?`thinkingConfig: { thinkingBudget: 0 }`?占쎈줈 thinking 鍮꾪솢?占쏀솕.

### 30. 諛고룷 ?占쎌꽌: 諛섎뱶??git commit ??push ???占쎌슜???占쎌씤 ??firebase deploy
- **利앹긽**: 肄붾뱶 蹂占???諛붾줈 `firebase deploy`?占쎌뿬 寃利앸릺吏 ?占쏙옙? 肄붾뱶媛 ?占쎈줈?占쎌뀡??諛고룷??
  Storage 洹쒖튃 ?占쎈씫, SDK 踰꾩쟾 遺덉씪占? 紐⑤뜽 deprecated ???占쎌뇙 ?占쎈윭 諛쒖깮.
- **援먰썕**: ?占쎈쾭 諛고룷 ?占쎌꽌占?諛섎뱶??吏??占?
  1. `git add` + `git commit`
  2. `git push origin main`
  3. **?占쎌슜?占쎌뿉占??占쎌씤 ?占쎌껌**
  4. ?占쎌씤 諛쏉옙? ?占쎌뿉占?`firebase deploy --only hosting,functions`
- **?占쏙옙? 湲덌옙?**: ?占쎌슜???占쎌씤 ?占쎌씠 `firebase deploy` ?占쏀뻾.

### 31. Firebase Storage 蹂댁븞 洹쒖튃????寃쎈줈 異뷂옙?占??占쏙옙? 占?占?
- **利앹긽**: `step_screenshots/` 寃쎈줈媛 `storage.rules`???占쎌뼱???占쎈줈????403 Forbidden ?占쎈윭.
- **援먰썕**: ?占쎈줈??Storage 寃쎈줈占?肄붾뱶??異뷂옙?????諛섎뱶??`storage.rules`?占쎈룄 ?占쎈떦 寃쎈줈 洹쒖튃 異뷂옙?.
  `firestore.rules` (Lesson #6)占??占쎌씪???占쏀꽩. **泥댄겕由ъ뒪?占쎌뿉 異뷂옙?.**

### 32. Firebase SDK 踰꾩쟾?占??占쎈줈?占쏀듃 ?占쎌껜?占쎌꽌 諛섎뱶???占쎌씪
- **利앹긽**: ???占쎌껜??`firebase 10.8.0`?占쎈뜲 嫄몄쓬??肄붾뱶?占쎌꽌 `11.6.0`???占쎌쟻 import.
  ?占쎈줈 ?占쎈Ⅸ 踰꾩쟾??SDK??Firebase ???占쎌뒪?占쎌뒪占?怨듭쑀?占쏙옙? 紐삵빐 ?占쎈줈?占쏙옙? 臾댄븳 ?占쏙옙?hang).
- **援먰썕**: ?占쎌쟻 import占?Firebase SDK占??占쎈줈 濡쒕뱶?占쏙옙? 占?占?
  ?占쏙옙? top-level?占쎌꽌 import??紐⑤뱢(`ref`, `uploadBytes`, `getDownloadURL` ????吏곸젒 ?占쎌슜.
  ??Firebase 紐⑤뱢???占쎌슂?占쎈㈃ 湲곗〈 import 釉붾줉??異뷂옙?.

### 33. canvas.toBlob()?占?null??諛섑솚?????占쎈떎 ??諛섎뱶??null 泥댄겕
- **利앹긽**: `compressImage`?占쎌꽌 `canvas.toBlob()` 肄쒕갚??`blob`??null?占쎌뿀占?
  `blob.size` ?占쎄렐 ??TypeError 諛쒖깮. Promise媛 resolve??reject?????占쎌뼱 ?占쎌껜 hang.
- **援먰썕**: `canvas.toBlob()` 肄쒕갚?占쎌꽌 `blob`??null??寃쎌슦 ?占쎈낯 ?占쎌씪占?fallback.
  Promise ?占쏙옙??占쎌꽌??紐⑤뱺 寃쎈줈媛 resolve ?占쎈뒗 reject???占쎈떖?占쎈뒗吏 諛섎뱶???占쎌씤.

### 84. 날짜 기반 보상 제한은 클라이언트 문구와 서버 지급을 함께 잠글 것
- **증상**: 오래된 날짜에 대한 무포인트 정책을 UI helper만 바꾸면, 저장 데이터나 Cloud Function 지급 경로를 통해 여전히 포인트가 올라갈 수 있다.
- **교훈**: 날짜 cutoff 규칙은
  1. 저장 버튼 문구/CTA,
  2. 클라이언트 저장 시 `awardedPoints` 증가분 차단,
  3. 서버 `awardPoints` 지급 차단
  를 같은 기준으로 함께 반영해야 한다.
- **규칙**: “특정 날짜엔 보상 제외” 정책은 항상 client + backend 이중 적용으로 넣고, 이미 받은 과거 포인트는 유지하되 새 증가만 막는다.

### 85. 미디어 날짜 검증은 메타데이터 신뢰도에 따라 다르게 다뤄야 한다
- **증상**: 사진/영상 날짜 검증을 모두 같은 강도로 막으면, EXIF가 없는 캡처나 메신저/편집 앱을 거친 파일까지 정상 업로드가 막힐 수 있다.
- **교훈**: 날짜 메타데이터가 있는 사진(EXIF)은 신뢰도가 높으므로 불일치 시 엄격하게 차단하고, EXIF가 없는 사진이나 영상처럼 파일 시각만 남는 경우는 경고 후 예외 허용이 더 현실적이다.
- **규칙**: 사진 날짜 정책을 손볼 때는 `EXIF 있음 = 차단`, `EXIF 없음/영상 = 확인 후 허용` 순서로 설계하고, 수동 업로드와 여러 장 자동 가져오기 흐름을 같은 기준으로 맞춘다.

### 86. 세션 마감 전에는 코드뿐 아니라 작업 문서도 working tree 기준으로 정리할 것
- **증상**: staging이나 배포는 끝났는데 `tasks/` 아래 로컬 메모가 untracked로 남아 있으면, 사용자는 아직 안 올라간 파일이 있다고 느끼고 마감 상태가 흐려진다.
- **교훈**: 이 저장소에서는 task note도 작업 산출물의 일부다. 마감 전에 `git status`를 보고 남아 있는 문서가 의도된 미추적인지, 정리해야 할 기록인지 구분해야 한다.
- **규칙**: “오늘 작업 여기까지”나 “문서까지 깔끔하게 정리” 요청이 오면, 마지막 단계에서 반드시 `git status --short`로 문서 흔적까지 확인하고 필요한 task note를 commit 범위에 포함한다.

### 34. ?占쎌뾽 ?占쎈즺 ??諛섎뱶???占쎈윭 寃占???硫댐옙???遺꾩꽍 ??諛고룷
- **利앹긽**: 湲곕뒫 援ы쁽 ???占쎌뒪???占쎌씠 "?占쎈즺"占?蹂닿퀬. Storage 洹쒖튃 ?占쎈씫, SDK 踰꾩쟾 遺덉씪占?
  紐⑤뜽 deprecated ??3占??占쎌뇙 ?占쎈윭媛 ?占쎌슜?占쎌뿉占?洹몌옙?占??占쎌텧??
- **援먰썕**: ?占쎌뾽 ?占쎈즺 ??諛섎뱶??
  1. 肄붾뱶 蹂寃쎌씠 ?占쎌〈?占쎈뒗 紐⑤뱺 ?占쏀봽??Storage rules, Firestore rules, CF 諛고룷) ?占쏙옙?
  2. ??import/寃쎈줈 異뷂옙? ??湲곗〈 踰꾩쟾/洹쒖튃占?異⑸룎 ?占쎈뒗吏 ?占쎌씤
  3. ?占쎌닚?占쎄쾶 ?占쎄컖?占쏙옙? 留먭퀬 硫댐옙??占쎄쾶 遺꾩꽍 ??諛고룷
  4. ?占쎈윭 諛쒖깮 ??洹쇰낯 ?占쎌씤源뚳옙? ?占쎈꼍???占쎄껐

---

## 2026-03-20 (肄붾뱶 由щ럭 & ?占쏀봽???占쎈━ ?占쎌뀡)

### 20. ?占쎌껜 肄붾뱶 由щ럭???占쎄꺼占?踰꾧렇占??占쎄볼踰덉뿉 ?占쎈윭?占쎈떎
- `/octo:review`占????占쎌껜占?泥닿퀎?占쎌쑝占??占쎌깋?占쎈땲 ?占쎈컻???占쎌뾽 占??占쎌낀??踰꾧렇 7媛쒙옙? ???占쎌뀡??諛쒓껄??
- **援먰썕**: 湲곕뒫 媛쒕컻???占쎈뒓 ?占쎈룄 ?占쎌젙?占쎈㈃ 二쇨린?占쎌쑝占??占쎌껜 肄붾뱶 由щ럭占??占쏀뻾??占? ?占쎌씪 ?占쎌쐞 寃?占쎈낫???占쏀궎?占쎌쿂 ?占쏙옙? ?占쎄컖?占쎌꽌 蹂대㈃ ?占쎈Ⅸ 踰꾧렇媛 蹂댁씤??

### 21. UI??鍮꾩쑉???占쎈뱶肄붾뵫?占쎈㈃ Phase 蹂占????占쎌슜?占쏙옙? 湲곕쭔?占쎈떎
- `main.js`?占쎌꽌 HBT 蹂??誘몃━蹂닿린媛 `const hbt = amount; // Era A: 1:1`占?怨좎젙?占쎌뼱 ?占쎌뿀??
- Phase 2(35M HBT ?占쎌쟻) 吏꾩엯 ???占쎌슜?占쎈뒗 "100P ??100 HBT"占?蹂댐옙?占??占쎌젣濡쒕뒗 50 HBT占??占쎈졊
- **援먰썕**: ?占쎌껜???占쎈쾭?占쎌꽌 寃곗젙?占쎈뒗 占?鍮꾩쑉, ?占쎈룄, ?占쏙옙?)??UI???占쏙옙? ?占쎈뱶肄붾뵫?占쏙옙? 占?占?
  濡쒕뱶 ??API占?媛?占쏙옙? 罹먯떆?占쎄퀬(`window._currentConversionRate`), UI??罹먯떆??媛믪쓣 ?占쎌슜.

### 22. ?占쏀깭 ?占쎌궛占?accumulator)??諛섎뱶??由ъ뀑 ?占쎌젏??紐낇솗???占쎌쓽?占쎌빞 ?占쎈떎
- `_stakePctAccum`??梨뚮┛吏 ?占쎈꼸 ?占쎄린/?占쎄린 ?占쎌씠??由ъ뀑?占쏙옙? ?占쎌븘 ?占쎌쟾 ?占쎈룄??% 媛믪씠 ?占쎈쪟
- **援먰썕**: ?占쎌궛 ?占쏀깭??珥덇린???占쎈━嫄곤옙? 紐낆떆?占쎌쑝占??占쎄퀎??占? "?占쎌젣 由ъ뀑?占쎈뒗媛?"占?肄붾뱶 二쇱꽍?占쎈줈 臾몄꽌??

### 23. CDN ?占쎌쟻 濡쒕뱶??SRI(Subresource Integrity) ?占쎌쑝占?怨듦툒占?怨듦꺽??臾대갑占?
- `_loadScript(url)` ?占쏀꽩?占쎈줈 exif-js, html2canvas, ethers.js占?濡쒕뱶????`integrity` ?占쎌꽦 ?占쎌쓬
- CDN ?占쎈쾭 移⑦빐 ???占쎌꽦 JS媛 ?占쎌슜??釉뚮씪?占쏙옙??占쎌꽌 ?占쏀뻾 媛??
- **援먰썕**: CDN ?占쏀겕由쏀듃 ?占쎌쟻 濡쒕뱶 ??`integrity` + `crossOrigin = 'anonymous'` ?占쎌닔.
  `_loadScript(url, integrity, crossOrigin)` ?占쎄렇?占쎌쿂占??占쎌옣?占쎌뿬 媛뺤젣??
  SRI ?占쎌떆??cdnjs API ?占쎈뒗 `curl <url> | openssl dgst -sha512 -binary | openssl base64 -A`占?怨꾩궛.

### 24. 踰꾩쟾 誘멸퀬??CDN URL?占?議곗슜???占쏀븳??占쏙옙
- `https://cdn.jsdelivr.net/npm/exif-js`泥섎읆 踰꾩쟾 ?占쎌씠 濡쒕뱶?占쎈㈃ CDN??理쒖떊 踰꾩쟾???占쎌쓽占??占쎈튃
- ?占쎌씠釉뚮윭占?硫붿씠?占??占쎈뜲?占쏀듃 ??API 蹂寃쎌쑝占??占쎌씠 議곗슜??源⑥쭏 ???占쎌쓬
- **援먰썕**: CDN URL?占쎈뒗 諛섎뱶??踰꾩쟾 怨좎젙 (`@2.3.0`). SRI ?占쎌떆?占??占쎄퍡 ?占쎌슜?占쎈㈃ ?占쎌쨷 蹂댄샇.

### 25. dist/ ?占쎈뜑??諛고룷 ?占쎈왂???占쎌젙?占쎈㈃ 怨쇨컧???占쎄굅?占쎈씪
- ?占쎌뒪???占쎈쾭 = GitHub, 蹂몄꽌占?= Firebase 吏곸젒 諛고룷 援ъ“?占쎌꽌 dist/??遺덊븘?占쏀븳 蹂듭궗占?
- dist/ ?占쏙옙? ????占쏙옙 ?占쎈룞 ?占쎄린?占쏙옙? ?占쎌슂??Lessons #5, #8 媛숋옙? ?占쎌닔媛 諛섎났??
- **援먰썕**: 諛고룷 援ъ“ ?占쎌젙 ??以묎컙 ?占쎌텧占?dist/)?占?git?占쎌꽌 ?占쎄굅?占쎄퀬 `.gitignore`??異뷂옙?.
  `git rm --cached -r dist/`占?異붿쟻占??占쎄굅 (?占쎌씪 ??占쏙옙 ?占쎌쓬), ?占쏀썑 `git pull`??臾쇰━ ?占쎌씪???占쎈━.

### 26. .firebaserc ?占쎌쑝占?諛고룷???占쎈쭏??--project ?占쎈옒洹몌옙? ?占쎈젰?占쎌빞 ?占쎈떎
- 占?`firebase deploy` 留덈떎 `--project habitschool-8497b`占?遺숈뿬???占쎌쓬 (Lesson #4 ?占쎌젣 ?占쎄껐)
- **援먰썕**: ?占쎈줈?占쏀듃 猷⑦듃??`.firebaserc` ?占쎌씪 ?占쎌꽦 ??湲곕낯 ?占쎈줈?占쏀듃 ?占쎈줉. 而ㅻ컠?占쎌꽌 ?占?怨듭쑀.
  ```json
  { "projects": { "default": "habitschool-8497b" } }
  ```

### 27. git worktree ?占쎌슜 ??硫붿씤 ?占쎈뜑???占쎈룞 ?占쎄린?占쎈릺吏 ?占쎈뒗??
- ?占쏀겕?占쎈━(`worktrees/frosty-mclean/`)?占쎌꽌 `main`??push?占쎈룄 `habitschool/`?占?洹몌옙?占?
- **援먰썕**: `main` push ?占쎈즺 ??諛섎뱶??硫붿씤 ?占쎈뜑?占쎌꽌 pull:
  ```
  cd D:\antigravity\habitschool && git pull origin main
  ```

### 28. deprecated API??諛쒓껄 利됱떆 ?占쎄굅?占쎈떎 ???占쎌쨷?占??占쎈떎
- `document.execCommand('copy')`媛 copyWalletAddress fallback???占쎌븘 ?占쎌뿀??(?占쏙옙? deprecated)
- **援먰썕**: deprecated 寃쎄퀬媛 諛쒖깮?占쎈뒗 API??占??占쎌뀡??諛붾줈 ?占쎄굅. fallback???占쎌쑝占?toast/alert占??占쎌슜?占쎌뿉占??占쎈궡.

---

## 2026-03-16 (?占쎈뒫 理쒖쟻??& ?占쎌젙???占쎌뀡)

### 13. Service Worker Cache First ??Network First ?占쏀솚???占쎌닔?占쎌씤 寃쎌슦
- **利앹긽**: ?占쏀겕占???占쏙옙??3占? ?占쎈컲 ?占쎈＼?占쎌꽌 33占? 肄붾뱶占??占쎈Т占??占쎌젙?占쎈룄 ?占쎈컲 ?占쎈＼?占쎌꽌 ?占쎈룄 媛쒖꽑 ?占쎌쓬.
- **洹쇰낯 ?占쎌씤**: 占?Service Worker媛 Cache First ?占쎈왂?占쎈줈 ?占쎈옒??JS ?占쎌씪??罹먯떆?占쎌꽌 ?占쎈튃.
- **?占쎄껐**: SW占?Network First ?占쎈왂?占쎈줈 蹂占?+ `skipWaiting()` + `clients.claim()` 利됱떆 ?占쎌꽦??
- **?占쎈컻 諛⑼옙?**:
  1. SW??諛섎뱶??**Network First** ?占쎈왂 ?占쏙옙?. Cache First占??占쏙옙? ?占쎈룎由э옙? 占?占?
  2. JS/CSS ?占쎌젙 ??`CACHE_NAME` 踰꾩쟾 踰덊샇 利앾옙? ?占쎌닔.
  3. `install`?占쎌꽌 `self.skipWaiting()`, `activate`?占쎌꽌 `self.clients.claim()` 諛섎뱶???占쏀븿.
  4. 諛고룷 ??"?占쏀겕占???vs ?占쎈컲 ?? ?占쎈룄 鍮꾧탳占?SW 臾몄젣 媛먮퀎.

### 14. CDN ?占쏀겕由쏀듃??珥덇린 濡쒕뵫??二쎌씤??
- **利앹긽**: index.html??ethers(800KB), exif, html2canvas, kakao ??CDN ?占쏀겕由쏀듃媛 `defer`占?濡쒕뱶?占쏙옙?占?紐⑤컮?占쎌뿉????占??占쎈え.
- **?占쎄껐**: 紐⑤뱺 CDN ?占쏀겕由쏀듃占??占쎄굅?占쎄퀬 **?占쎌슜 ?占쎌젏???占쎌쟻 濡쒕뱶** (`_loadScript` ?占쏀꽩).
- **?占쎈컻 諛⑼옙?**:
  1. index.html?????占쏙옙? ?占쏀겕由쏀듃 異뷂옙? 湲덌옙?. 諛섎뱶???占쎌쟻 import ?占쎈뒗 `_loadScript()` ?占쎌슜.
  2. ???占쎌씠釉뚮윭占?異뷂옙? ?? "?占?占쎈낫??占??占쎈뜑???占쎌슂?占쏙옙??" ??No占?lazy load.

### 15. ?占쎌쟻 ?占쏀겕由쏀듃 濡쒕뱶 ?占쎌꽌: ?占쎌〈??泥댁씤 以??
- **利앹긽**: `ethers is not defined` ?占쎈윭.
- **?占쎄껐**: `_loadBlockchainModule()`?占쎌꽌 ethers.js CDN 癒쇽옙? 濡쒕뱶 ??`blockchain-manager.js` import.
- **?占쎈컻 諛⑼옙?**: `loadA().then(() => import(B))` ?占쏀꽩?占쎈줈 ?占쎌〈???占쎌꽌 紐낆떆??愿占?

### 16. 紐⑤컮??濡쒓렇????window.location.reload()???占쎌닔
- **利앹긽**: reload() ?占쎄굅 ??Firestore 荑쇰━媛 30占??占쎌긽 ?占쏙옙? ?占쎌씠??誘명몴??
- **援먰썕**: `window.location.reload()`占??占쎈뒫 ?占쎌쑀占??占쎄굅?占쏙옙? 占?占? auth.js??`_isPopupLogin` + reload ?占쏀꽩?占?嫄대뱶由э옙? 占?占?

### 17. onAuthStateChanged?占쎌꽌 loadDataForSelectedDate ?占쎌텧 ?占쎌닔
- **援먰썕**: `onAuthStateChanged` 濡쒓렇??泥섎━?占쎌꽌 `loadDataForSelectedDate` ?占쎌텧???占쎄굅?占쏙옙? 占?占?

### 18. Cloud Function Cold Start ?占?? ?占?占쎌븘??+ ?占쎈갚
- **?占쎄껐**: CF ?占쎌텧??5占??占?占쎌븘???占쎌슜. ?占?占쎌븘????吏곸젒 Firestore 荑쇰━占??占쎈갚.
- **?占쏀꽩**: `Promise.race([cfPromise, timeoutPromise]).catch(() => directFirestore())`

### 19. "?占쏀겕占???vs ?占쎈컲 ?? 鍮꾧탳??理쒓컯 ?占쎈쾭占??占쎄뎄
- ?占쏀겕占??占쎌긽, ?占쎈컲=鍮꾩젙????**Service Worker ?占쎈뒗 釉뚮씪?占쏙옙? 罹먯떆 臾몄젣 ?占쎌젙**.
- DevTools ??Application ??Service Workers?占쎌꽌 ?占쎌꽦 SW 踰꾩쟾 ?占쎌씤.

### 12. ?占?占쎈낫??罹먯떆 臾댄슚?????占쎈㈃ 誘몄뀡 ?占쎌꽕?占쎌씠 諛섏쁺 ????
- **援먰썕**: Firestore ?占쎌씠??蹂占???`renderDashboard()` ?占쎌텧 ??`_dashboardCache` 珥덇린???占쎌닔.

### 11. authDomain?占??占쏙옙? hosting ?占쎈찓?占쎌쑝占?諛붽씀占?????
- **援먰썕**: authDomain?占???占쏙옙 `habitschool-8497b.firebaseapp.com` ?占쏙옙?. `habitschool.web.app`?占쎈줈 諛붽씀占?Android PWA 濡쒓렇??瑗ъ엫.

### 10. 濡쒓렇?占쏙옙? 諛섎뱶??signInWithPopup ??signInWithRedirect 湲덌옙?
- **援먰썕**: `signInWithRedirect`?????占쎈줈?占쏀듃?占쎌꽌 ?占쎈룞?占쏙옙? ?占쎌쓬. `popup-closed-by-user` ?占쎈윭??議곗슜??臾댁떆.

### 9. JS/CSS ?占쎌젙 ??sw.js CACHE_NAME 踰꾩쟾 踰덊샇 利앾옙? ?占쎌닔
- **援먰썕**: SW `CACHE_NAME` 踰꾩쟾??媛숈쑝占??占쎌슜??釉뚮씪?占쏙옙?????罹먯떆媛 怨꾩냽 ?占쎌쓬.

### 8. ~~dist ?占쎈뜑 ?占쎄린??~ ?????占쎄껐??(2026-03-20 dist/ ?占쎌쟾 ?占쎄굅)
- dist/ ?占쎈뜑 ?占쎌껜占?git?占쎌꽌 ?占쎄굅?占쎄퀬 .gitignore??異뷂옙??占쎌뿬 洹쇰낯 ?占쎄껐.

### 7. Firestore ?占쎄린 ?占쏀뙣媛 ?占쎈뜑留곸쓣 二쎌씠占?????
- **援먰썕**: Firestore ?占쎄린 ?占쏀뙣媛 UI ?占쎌껜占?以묐떒?占쏀궎吏 ?占쎈룄占?媛쒕퀎 try-catch ?占쎈뒗 `.catch(() => {})` ?占쎌슜.

### 6. Firestore 蹂댁븞 洹쒖튃 ?占쎌씠?占쎈━?占쏀듃 ?占쎈씫 ??湲곕뒫 ?占쎌껜 癒뱁넻
- **援먰썕**: ???占쎌슜???占쎈뱶 異뷂옙? ??`firestore.rules`??`isAllowedUserField()` ?占쎌씠?占쎈━?占쏀듃??諛섎뱶??異뷂옙?.

---

## 2026-03-15 (珥덇린 媛쒕컻 ?占쎌뀡)

### 5. ~~dist ?占쎈뜑 ?占쎄린??~ ?????占쎄껐??(2026-03-20)

### 4. ~~.firebaserc ?占쎌쓬~~ ?????占쎄껐??(2026-03-20 .firebaserc 異뷂옙?)

### 3. 諛고룷 ??git status占?誘몄빱占??占쎌씪 ?占쎌씤
- **援먰썕**: `git status`占?誘몄빱占??占쎌씪 ?占쎈뒗吏 ?占쎌씤 ??諛고룷.

### 2. ?占쎌감 await???占쎈뒫 ?占쎈윭
- **援먰썕**: ?占쎈┰?占쎌씤 Firestore 荑쇰━??`Promise.all`占?蹂묐젹 ?占쏀뻾.

### 1. Promise 泥댁씤??.catch() ?占쎈씫 ???占쎌껜 湲곕뒫 癒뱁넻
- **援먰썕**: `.then()` 泥댁씤 ?占쎌뿉 諛섎뱶??`.catch()` ?占쎈뒗 ?占쎈┰ ?占쏀뻾?占쎈줈 遺꾨━.

---

## 2026-03-27 (?占쎈떒 ?占쎌쭊 ?占??踰꾧렇 ?占쎈━占?

### 45. 占?img.src???占쎌씠吏 URL??諛섑솚?占쎈떎 ??Firebase URL 諛섎뱶??寃占?
- **利앹긽**: ?占쎈떒 ?占쎌쭊 ?占쎈뒗 ?占쎈’(lunch/dinner/snack)??`https://habitschool.web.app/`???占?占쎈맖.
- **洹쇰낯 ?占쎌씤**: `<img src="">` ?占쎄렇??`.src` ?占쎌꽦?占?鍮꾩뼱?占쎌쓣 ??釉뚮씪?占쏙옙?媛 ?占쎌옱 ?占쎌씠吏 URL??諛섑솚. `url.startsWith('https://')` 泥댄겕留뚯쑝濡쒕뒗 ?占쎌젣 Firebase URL占?援щ텇 遺덌옙?.
- **援먰썕**: Firebase Storage URL 寃利앾옙? 諛섎뱶??`url.includes('firebasestorage.googleapis.com')`?占쎈줈 ??占? `startsWith('https://')` 留뚯쑝濡쒕뒗 遺占?

### 46. clearInputs()媛 data-saved-url??珥덇린?占쏀븯吏 ?占쎌쑝占??占쎌쭨 占??占쎌씠???占쎌뿼
- **利앹긽**: ?占쎈궇 ?占쎌씠?占쏙옙? 蹂닿퀬 ?占쎈뒛占??占쎌븘?占??占?占쏀븯占??占쎈궇 ?占쎌쭊 URL???占쎈뒛 占??占쎈’???占?占쎈맖.
- **洹쇰낯 ?占쎌씤**: ?占쎌쭨 蹂占???`clearInputs()`媛 `preview.src`?占?`display`??珥덇린?占쏀븯吏占?`data-saved-url` 而ㅼ뒪?占??占쎌꽦?占??占쏙옙?. ???占쎌쭨???占쎈떦 ?占쎈’???占쎌쭊???占쎌쑝占?`data-saved-url`???占쎌쟾 ?占쎌쭨 URL???占쎌븘?占쎌쓬.
- **援먰썕**: DOM??而ㅼ뒪?占??占쎌씠?占쏙옙? 罹먯떆???占쎈뒗 諛섎뱶??珥덇린???占쎌닔?占쎌꽌???占쎄퍡 ?占쎄굅??占? `clearInputs()`??`removeAttribute('data-saved-url')` 異뷂옙?.

### 47. ?占????loadDataForSelectedDate ?占쏀샇異쒙옙? ?占쎈㈃??留앹튇??
- **利앹긽**: ?占??3占????占쎌쭊???占쎈씪議뚮떎 ?占쎌떆 ?占쏙옙??占쎈뒗 ?占쎌긽. ?占쏙옙? ?占쎈’ ?占쎌쭊 ?占쎌떎.
- **洹쇰낯 ?占쎌씤**: ?占??吏곹썑 諛깃렇?占쎌슫??`loadDataForSelectedDate` ?占쎌텧 ??`getDoc`??stale ?占쎌씠??諛섑솚 ??`clearInputs()`占??占쎈㈃ 珥덇린?????占쎌쭊 蹂듭썝 ?占쏀뙣.
- **援먰썕**: ?占???占쎄났 ??UI???占쏙옙? ?占쎈컮占??占쏀깭. `loadDataForSelectedDate`占??占쏀샇異쒗븷 ?占쎌슂 ?占쎌쓬. ?占쎌슂??UI ?占쎈뜲?占쏀듃(?占쎌뒪??泥댄겕 ??占??占?占쎈맂 ?占쎌씠?占쎈줈 吏곸젒 媛깆떊??占?

### 48. Firestore rules ?占쎌씠?占쎈━?占쏀듃?????占쎈뱶 異뷂옙?占?鍮좊쑉由э옙? 占?占?
- **利앹긽**: `checkMilestones`?占쎌꽌 `currentStreak` ?占쎈뱶 ?占????Missing permissions ?占쎈윭.
- **洹쇰낯 ?占쎌씤**: `isAllowedUserField()` ?占쎌씠?占쎈━?占쏀듃??`currentStreak` ?占쎈씫.
- **援먰썕**: ???占쎈뱶占?users 而щ젆?占쎌뿉 ????諛섎뱶??`firestore.rules`??`hasOnly([...])` 紐⑸줉??異뷂옙?. 諛고룷 ??泥댄겕由ъ뒪????占쏙옙.

### 49. Firestore getDoc ?占?占쎌븘??fallback?占?oldData媛 鍮꾩뼱?占쎈떎??????湲곗〈 URL?占?DOM?占쎌꽌 ?占쎌뼱??
- **利앹긽**: 紐⑤컮?占쎌뿉???占?????占쎌쭊??吏?占쎌쭚. Firestore getDoc 2占??占?占쎌븘?占쎌쑝占?oldData媛 占?梨꾨줈 吏꾪뻾.
- **洹쇰낯 ?占쎌씤**: `getUrlWithThumb`媛 `oldUrl`(from oldData)占?蹂닿퀬 湲곗〈 URL???占쎈떒. ?占?占쎌븘????oldData 占?占???url: null ???占쎌쭊 ??占쏙옙.
- **援먰썕**: Firestore ?占?占쎌븘??fallback ?占쏀꽩 ?占쎌슜 ?? 湲곗〈 URL?占?諛섎뱶??DOM(`data-saved-url`)?占쎌꽌???占쎌뼱???? ?占쎌꽑?占쎌쐞: oldData ??data-saved-url ??previewImg.src (Firebase URL占?.

---

## 2026-03-27 (媛ㅻ윭占??占쎌씠吏?占쎌씠??& 臾댄븳 ?占쏀겕占?踰꾧렇 ?占쎈━占?

### 50. 媛ㅻ윭占?Firestore 而ㅼ꽌 ?占쎌씠吏?占쎌씠????MAX_CACHE_SIZE?占?珥덇린 fetch占?遺꾨━?占쎌빞 ?占쎈떎
- **利앹긽**: MAX_CACHE_SIZE=30, 而ㅽ듃?占쏀봽 7?????占쎌슜??留롮쑝占?2~3?占쎌튂占?蹂댁엫.
- **洹쇰낯 ?占쎌씤**: 珥덇린 fetch limit占?占?罹먯떆 ?占쎈룄占?媛숋옙? ?占쎌닔占?臾띠뼱 ?? limit???占쎈━占?珥덇린 濡쒕뵫???占쎈젮吏???占쎈젅?占쎈뱶?占쏀봽 諛쒖깮.
- **?占쎄껐**: `FIRESTORE_PAGE_SIZE=30` (鍮좊Ⅸ 珥덇린 fetch) + `MAX_CACHE_SIZE=300` (占??占쎈룄) 遺꾨━. `startAfter` 而ㅼ꽌占??占쏀겕占??占쎈쭏???占쎌쓬 30占?fetch.
- **援먰썕**: "珥덇린 濡쒕뵫 ?占쎈룄"?占?"理쒙옙? ?占쎌떆 踰붿쐞"???占쎈줈 ?占쎈Ⅸ ?占쎄뎄. ???占쎌닔占????占쎄뎄占??占쎌떆??異⑹”?????占쎌쓬. 諛섎뱶??遺꾨━.

### 51. IntersectionObserver.disconnect() ??null 泥섎━占????占쎈㈃ ?占쎌뿰寃곗씠 ?占쎄뎄 李⑤떒?占쎈떎
- **利앹긽**: 媛ㅻ윭占??占쏙옙? ?占쏀꽣 ?占쎌젣 ???占쏀겕濡ㅽ빐??異뷂옙? 湲곕줉??濡쒕뱶 ????
- **洹쇰낯 ?占쎌씤**: `galleryIntersectionObserver.disconnect()`???占쎌텧?占쏙옙?占?蹂?占쏙옙? `null`占???留뚮벀. `renderFeedOnly()`??`if (!galleryIntersectionObserver) setupInfiniteScroll()` 議곌굔????占쏙옙 false ??observer ?占쎌뿰占?遺덌옙?.
- **?占쎄껐**: `_disconnectGalleryObserver()` ?占쏀띁占?留뚮뱾??disconnect + null 泥섎━占???占쏙옙 ?占쎄퍡 ?占쏀뻾. `_reconnectGalleryObserver()`????占쏙옙 ???占쎌뒪?占쎌뒪占?援먯껜.
- **援먰썕**: Observer/Timer/Listener占??占쎌젣????蹂?占쏙옙? 諛섎뱶??null占?珥덇린?占쏀븷 占? "?占쎌젣?占쏙옙?占?null???占쎈땶" ?占쏀깭???占쎌뿰占?肄붾뱶占?紐⑤몢 臾대젰?占쎌떆?占쎈떎.

### 52. ?占쏙옙? ?占쏀꽣 + Firestore ?占쎌씠吏?占쎌씠?? ???占쎌씠吏???占쏀꽣 寃곌낵媛 ?占쎌뼱??怨꾩냽 fetch?占쎌빞 ?占쎈떎
- **利앹긽**: ?占쎌젙 ?占쏙옙? ?占쏀꽣 ?占쎌슜 ??2~3占?湲곕줉占?蹂댁씠占????占쎌긽 濡쒕뱶 ????
- **洹쇰낯 ?占쎌씤**: `loadMoreGalleryItems()`?占쎌꽌 Firestore ?占쎌씠吏 fetch ???占쏀꽣??寃곌낵媛 ?占쎌쟾???占쎌쑝占?"?占쎌씠???占쎌쓬"?占쎈줈 ?占쎈떒??sentinel ?占쎄린占?observer 醫낅즺.
  - Firestore???占쎌껜 ?占쎌슜??湲곕줉???占쎌쭨 ?占쎌쑝占?諛섑솚 ???占쎌젙 ?占쏙옙? 湲곕줉???占쎈Ц 寃쎌슦 ???占쎌씠吏(30占???0媛쒙옙? ?????占쎌쓬.
- **?占쎄껐**: fetch ?占쎌뿉??`galleryDisplayCount >= sortedFilteredCache.length`?占쎄퀬 `galleryHasMore`?占쎈㈃ ?占쎌쓬 ?占쎌씠吏 怨꾩냽 fetch (?占쏙옙?).
- **援먰썕**: ?占쎈씪?占쎌뼵???占쏀꽣 + ?占쎈쾭 ?占쎌씠吏?占쎌씠???占쏀빀 ?? ???占쎈쾭 ?占쎌씠吏媛 ?占쏀꽣 寃곌낵 0嫄댁쓣 諛섑솚?????占쎌쓬. "0占?= ???占쎈줈 泥섎━?占쎈㈃ ???占쎄퀬 `hasMore` ?占쎈옒洹몌옙? ??占쏙옙 湲곤옙??占쎈줈 ?占쎌븘????

### 53. 而ㅼ꽌 ?占쏀깭(galleryLastDoc, galleryHasMore)??罹먯떆 珥덇린?????占쎄퍡 由ъ뀑?占쎌빞 ?占쎈떎
- **洹쇰낯 ?占쎌씤**: `cachedGalleryLogs = []` ?占쎈뒗 占?濡쒓렇?占쎌썐, ?占???? 移쒓뎄 蹂占????占쎌꽌 而ㅼ꽌 蹂?占쏙옙? 由ъ뀑 ???占쎈㈃ ?占쎌쓬 fetch媛 ?占쎈せ???占쎌튂?占쎌꽌 ?占쎌옉.
- **援먰썕**: 而ㅼ꽌 湲곕컲 ?占쎌씠吏?占쎌씠???占쏀깭??諛섎뱶??罹먯떆 珥덇린?占쏙옙? 臾띠뼱??由ъ뀑??占? `cachedGalleryLogs = []; galleryLastDoc = null; galleryHasMore = false;`占???占쏙옙 ?占쏀듃占?

---

## 2026-03-27 (admin.html 由щ돱??+ ?占쎈찓??諛쒖넚 ?占쎌뀡)

### 54. Cloud Function ?占???占쎈찓??諛쒖넚 ??for 猷⑦봽??Deadline Exceeded占??占쎈컻?占쎈떎
- **利앹긽**: ?占쎌썝 30占??占쎌긽?占쎄쾶 ?占쎈찓??諛쒖넚 ??`DEADLINE_EXCEEDED` ?占쎈윭 諛쒖깮. ?占쎌젣濡쒕뒗 ?占쎈찓?占쎌씠 紐⑤몢 諛쒖넚?占쏙옙?占??占쎈씪?占쎌뼵?占쎌뿉???占쎈윭占?諛섑솚??
- **洹쇰낯 ?占쎌씤**: `for...of` 猷⑦봽占?1嫄댁뵫 ?占쎌감 諛쒖넚 ??1嫄대떦 ??2占?횞 30占?= 60占?. 湲곕낯 ?占?占쎌븘??120珥덌옙? ?占쎄쾶 珥덇낵.
- **?占쎄껐**: `Promise.allSettled(targets.map(async (t) => { ... }))` ?占쎈줈 ?占쎌껜 蹂묐젹 諛쒖넚. ?占쎌슂 ?占쎄컙 2~3珥덈줈 ?占쎌텞. `timeoutSeconds: 300` ?占쎈줈 ?占쎌쟾占?異뷂옙?.
- **援먰썕**: CF?占쎌꽌 ?占쎌닔 ?占?占쎌뿉占??占쏙옙? API(?占쎈찓?? ?占쎌떆 ?? ?占쎌텧 ??諛섎뱶??蹂묐젹(`Promise.allSettled`)占?泥섎━??占? ?占쏀뙣??嫄댐옙? 媛쒕퀎 異붿쟻?占쎄퀬 ?占쎌껜占?留됵옙? ?占쎈룄占?

### 55. ?占쎈찓??諛쒖넚 ?占쎈젰?占?諛쒖넚占??占쎌떆??Firestore??湲곕줉?占쎌빞 ?占쎈떎
- **利앹긽**: ?占쎈찓??諛쒖넚 ??admin.html?占쎌꽌 "硫곗튌 ??諛쒖넚?占쎈뒗吏" ?????占쎌쓬. 湲곕뒫 異뷂옙? ??諛쒖넚遺꾬옙? ?占쎄툒 遺덌옙?.
- **援먰썕**: 諛쒖넚 ?占쎈젰 異붿쟻???占쎌슂??湲곕뒫?占?泥섏쓬遺??Firestore 湲곕줉 ?占쏀븿?占쎌꽌 援ы쁽??占? ?占쎌쨷??異뷂옙??占쎈㈃ 怨쇨굅 ?占쎌씠???占쎌쓬.
  - ?占쏀꽩: 諛쒖넚 ?占쎄났 ??`db.collection('emailLogs').doc(uid).set({ lastSentAt, sentCount: increment(1) }, { merge: true })`

### 56. Firebase Secrets??梨꾪똿/肄붾뱶???占쏙옙? ?占쎌텧?占쎈㈃ ???占쎈떎
- **利앹긽**: ?占쎌슜?占쏙옙? Gmail ??鍮꾬옙?踰덊샇占?梨꾪똿李쎌뿉 ?占쎈젰?占쎈젮 ?占쎌쓬.
- **援먰썕**: API ?? 鍮꾬옙?踰덊샇, Secrets??諛섎뱶???占쏙옙??占쎌뿉??`firebase functions:secrets:set SECRET_NAME` ?占쎈줈 ?占쎈젰. 梨꾪똿, 肄붾뱶, git???占쏙옙? ?占쎌텧 湲덌옙?.

---

## 諛고룷 ???占쎌닔 泥댄겕由ъ뒪??

- [ ] `sw.js` CACHE_NAME 踰꾩쟾 踰덊샇媛 ?占쎈씪媛붾뒗媛?
- [ ] sw.js ?占쎈왂??Network First?占쏙옙?? (Cache First 湲덌옙?)
- [ ] index.html????CDN `<script>` ?占쎄렇占?異뷂옙??占쏙옙? ?占쎌븯?占쏙옙??
- [ ] ??CDN ?占쏀겕由쏀듃??`integrity` + `crossOrigin` ?占쎌꽦???占쎈뒗媛?
- [ ] auth.js??`window.location.reload()` ?占쏀꽩???占쏙옙??占쎄퀬 ?占쎈뒗媛?
- [ ] onAuthStateChanged?占쎌꽌 `loadDataForSelectedDate` ?占쎌텧???占쎈뒗媛?
- [ ] Cloud Function ?占쎌텧???占?占쎌븘??+ ?占쎈갚???占쎈뒗媛?
- [ ] main push ??`cd D:\antigravity\habitschool && git pull origin main` ?占쏀뻾?占쎈뒗媛?
- [ ] ??Storage 寃쎈줈 異뷂옙? ??`storage.rules`??洹쒖튃??異뷂옙??占쎈뒗媛?
- [ ] ??Firestore ?占쎈뱶 異뷂옙? ??`firestore.rules`???占쎌씠?占쎈━?占쏀듃??異뷂옙??占쎈뒗媛?
- [ ] Firebase SDK import 踰꾩쟾???占쎈줈?占쏀듃 ?占쎌껜?占??占쎌씪?占쏙옙?? (?占쎌옱 10.8.0)
- [ ] Gemini 紐⑤뜽??`gemini-2.5-flash`?占쏙옙?? (gemini-2.0-flash ?占쎌슜 湲덌옙?)
- [ ] **git commit + push ???占쎌슜???占쎌씤??諛쏆븯?占쏙옙??** (?占쎌씤 ??firebase deploy 湲덌옙?)
## 2026-04-03 (濡쒖뺄 ?占쏙옙??占쎌씠???占쎌떆??遺占??占쎌븷 ?占쎈퀎)

### 59. 濡쒖뺄 ?占쏀봽??helper script??"臾댁뼵媛 ?占쏀듃媛 ???占쎌쓬"占?"?占쎈퉬?占쏙옙? ?占쎌긽 援щ룞 占???媛숋옙? ?占쎌쑝占?痍④툒?占쎈㈃ ???占쎈떎
- **利앹긽**: Firestore ?占쏙옙? ?占쏀듃占??占쎌븘 ?占쎄퀬 Hosting/UI媛 二쏙옙? ?占쏀깭?占쎈뜲 `start-firebase-emulators.ps1`媛 "already running"?占쎈줈 ?占쎈궡??釉뚮씪?占쏙옙??占쎌꽌??`ERR_CONNECTION_REFUSED`媛 ?占쎈떎.
- **洹쇰낯 ?占쎌씤**: helper script媛 ?占쏙옙??占쎌씠??愿???占쏀듃 占??占쎈굹?占쎈룄 LISTEN?占쎈㈃ ?占쎌긽 ?占쏀뻾?占쎈줈 媛꾩＜?占쎄퀬, ?占쎌떖 ?占쏀듃 ?占쏀듃媛 ?占쎌쟾?占쏙옙? ?占쎌씤?占쏙옙? ?占쎌븯??
- **援먰썕**: 濡쒖뺄 ?占쏀봽???占쎌옉 ?占쏀겕由쏀듃??諛섎뱶???占쎌떖 ?占쏀듃 吏묓빀???占쎌쟾?占쎄퉴吏 寃?占쏀빐???占쎈떎. 遺占??占쎌븷 ?占쏀깭??蹂꾨룄 ?占쎈윭占?痍④툒?占쎄퀬, ?占쎈룞 蹂듦뎄??紐낆떆???占쎌떆???占쎈궡???占쎌쓬 ?占쎈룞???占쏀솗???占쎌떆?占쎌빞 ?占쎈떎.
## 2026-04-03 (愿由ъ옄 沅뚰븳 ?占쎌젙 ?占쎌튂)

### 60. 愿由ъ옄 ?占쎈㈃???占쎈윴??沅뚰븳 ?占쎌젙占?Firestore / Cloud Functions???占쎈쾭 沅뚰븳 ?占쎌젙?占?諛섎뱶??媛숋옙? 湲곤옙??占쎌뼱???占쎈떎
- **利앹긽**: 愿由ъ옄 ?占쎈찓?占쏙옙? ?占쎈윴?占쎌뿉???占쎄낵?占쏙옙?占?`users` 而щ젆??list 荑쇰━?占?愿由ъ옄 callable??紐⑤몢 `permission-denied`占?留됵옙? ?占?占쎈낫?占쏙옙? 鍮꾩뼱 ?占쎌뿀??
- **洹쇰낯 ?占쎌씤**: `admin.html`?占??占쎈찓???占쎌씠?占쎈━?占쏀듃留뚯쑝占?愿由ъ옄 吏꾩엯???占쎌슜?占쎄퀬, Firestore 洹쒖튃占??占쎈쾭 ?占쎌닔??`admins/{uid}` 臾몄꽌 議댁옱占?愿由ъ옄 湲곤옙??占쎈줈 遊ㅻ떎.
- **援먰썕**: 愿由ъ옄 媛숋옙? 怨좉텒???占쎈㈃?占?"UI ?占쏀쉶 ?占쎌슜 + ?占쎈쾭???占쎈Ⅸ 湲곤옙?" 援ъ“占?留뚮뱾占?諛붾줈 源⑥쭊?? ?占쎈윴?占쏙옙? 癒쇽옙? ?占쎈쾭 湲곤옙? 沅뚰븳??蹂댁옣?占쎄굅?? 理쒖냼??媛숋옙? ?占쎌씪 吏꾩떎 ?占쎌쿇?占쎈줈 ?占쎌젙???占쎌씪?占쎌빞 ?占쎈떎.
## 2026-04-03 (Firebase Admin SDK timestamp ?占쎌슜)

### 61. Firebase Admin SDK?占쎌꽌 ?占쎈씪?占쎌뼵???占쎌쟾 ?占쎌엫?占쏀럹?占쎌뒪 諛⑹떇??`admin.firestore.FieldValue`占??占쎌뿰?占쎄쾶 ?占쎈㈃ ?占쏙옙??占쎌뿉??諛붾줈 ?占쎌쭏 ???占쎈떎
- **利앹긽**: `ensureAdminAccess` callable??`500 INTERNAL`占??占쏀뙣?占쎄퀬, 釉뚮씪?占쏙옙??占쎌꽌??愿由ъ옄 沅뚰븳 ?占쎌쓬泥섎읆 蹂댐옙???
- **洹쇰낯 ?占쎌씤**: `admin.firestore.FieldValue.serverTimestamp()`占??占쎌슜?占쎈뒗?? ?占쎌옱 ?占쏀뻾 ?占쎄꼍?占쎌꽌??占?寃쎈줈媛 `undefined`?占??
- **援먰썕**: Admin SDK 媛믪쓣 ?占쎈줈 ???占쎈뒗 濡쒖뺄 ?占쎌닔 ?占쏙옙??占쎌뿉???占쎌젣占???占??占쎌텧??蹂대ŉ 寃利앺빐???占쎈떎. ?占쎌닚 import ?占쎄났?占쎈굹 ?占쎌쟻 ?占쎄린留뚯쑝濡쒕뒗 異⑸텇?占쏙옙? ?占쎈떎. 硫뷂옙? 湲곕줉???占쎄컖?占??占쎌슂 ?占쎌긽?占쎈줈 `FieldValue`???占쎌〈?占쏙옙? 留먭퀬 `Date` ?占쎈뒗 寃利앸맂 ?占쎈쾭 SDK 寃쎈줈占??占쎌슜?占쎈떎.
### 62. ?占쎌슜?占쏙옙? ?占쏙옙? 紐낆떆?占쎌쑝占?諛고룷 沅뚰븳??以щ떎占?媛숋옙? 踰붿쐞??staging 諛고룷???占쎌떆 ?占쎌씤 ?占쎌감占?諛섎났?占쏙옙? ?占쎈뒗??
- **利앹긽**: `main` ?占쎌떆 ??staging 諛고룷 吏곸쟾, ?占쎌슜?占쏙옙? ?占쏙옙? ?占퐏taging?占??占쎌씤 ?占쎌씠 吏꾪뻾?占쎈룄 ?占쎈떎?占쎄퀬 留먰뻽?占쎈뜲??異뷂옙? ?占쎌씤???占쎌떆 ?占쎌껌?????占쎈떎.
- **洹쇰낯 ?占쎌씤**: ?占?占쎌냼 洹쒖튃???占쎈같?????占쎌씤?占쎌쓣 湲곌퀎?占쎌쑝占??占쎌슜?占쎈㈃?? 媛숋옙? ?占???占쎌뿉???占쎌슜?占쏙옙? 以 紐낆떆???占쎌쇅 ?占쎌슜???占쎌옱 ?占쎌뾽 踰붿쐞??諛섏쁺?占쏙옙? 紐삵뻽??
- **援먰썕**: 湲곕낯 洹쒖튃?占?吏?占쎈릺, ?占쎌슜?占쏙옙? ?占쎌옱 踰붿쐞???占????援ъ껜?占쎌씤 ?占쎌쇅 沅뚰븳??二쇰㈃ 占?沅뚰븳???占쎌꽑?占쎈떎. ?占쏀엳 `staging` 媛숋옙? 鍮꾨낯?占쎈쾭 諛고룷???占쎌슜?占쎌쓽 理쒖떊 紐낆떆 ?占쏙옙?占?洹몌옙?占??占쏀뻾?占쎈줈 ?占쎄껐?占쎌빞 ?占쎈떎.

## 2026-04-04 (怨듭쑀 湲곕낯 ?占쎌냽 議곗젙)
### 61. 湲곕낯 怨듭쑀 ?占쎌콉?占?洹몌옙?占??占쎄퀬??占??占쎈㈃ ?占쎌텧 諛?占쎈뒗 ??以꾩씪 ???占쎌뼱???占쎈떎
- **援먰썕**: 怨듦컻 ?占쎌콉??諛붽씔 ?占쎌뿉??`臾댁뾿??湲곕낯?占쎈줈 蹂댁뿬以꾬옙?`占??占쎈줈 ??占????占쎈벉?占쎌빞 ?占쎈떎. 怨듦컻 ?占쏙옙??占??占쎈낫 諛?占쎈뒗 媛숋옙? 臾몄젣媛 ?占쎈땲誘占? 湲곕낯 怨듭쑀?占쎈룄 占?以꾩뿉??遺?占쎈릺???占쎌냼??以꾩씠占?媛由ш린 ?占쎌뀡?占???鍮좊Ⅴ占??占쏀빐?占쎄쾶 留뚮뱺??
- 2026-04-04: 紐⑤컮???占쎈궡 諛뺤뒪??踰꾪듉??媛숋옙? ?占쎄낸???占쎌뿉 ?占쏙옙?占??占쏙옙? 占?占? ?占쎈궡?占??占쎌뀡 踰꾪듉?占?遺꾨━?占쎄퀬, ?占쏀옒 ?占쎈꼸?占??占쎈━占?諛붾줈 ?占쎈옒??遺숈뿬???占쎌묠占??占쎌틪 ?占쏙옙???以꾩씤??

## 2026-04-04 (?占?占쎈낫??CTA ?占쎌텞)

### 60. 媛숋옙? 紐⑹쟻??CTA?????占쎈㈃????踰덈쭔 ?占쎈떎
- 利앹긽: `??湲곕줉` ?占쎈㈃?占쎌꽌 移쒓뎄 珥덌옙?, ?占??李몄뿬, 怨듭쑀 ?占쎌젙 媛숋옙? 踰꾪듉???占쎈윭 諛뺤뒪??諛섎났???占쎌슜?占쏙옙? 臾댁뾿??癒쇽옙? ?占쎌빞 ?占쏙옙? ?占쎈떒?占쎄린 ?占쎈젮?占쎈떎.
- 援먰썕: ?占?占쎈낫??媛쒗렪 ?占쎌뿉??`???占쎌뀡????紐⑹쟻`, `媛숋옙? 紐⑹쟻 CTA????踰덈쭔` ?占쎌튃??吏?占쎈떎. 媛ㅻ윭占??占쎌슜 ?占쎌젙?占?媛ㅻ윭由ъ뿉 ?占쎄린占? ?占?占쎈낫?占쎈뒗 ?占쎈뒛 ?占쎌빞 ???占쎈룞占??占쎌옱 吏꾪뻾 以묒씤 誘몄뀡占?癒쇽옙? 蹂댁뿬以??

## 2026-04-04 (二쇨컙 誘몄뀡 ?占쎌꽕??利됱떆 諛섏쁺)

### 60. ?占쎌꽕??由ъ뀑 ?占쎌뀡?占??占쎈쾭 ?占?占쎈쭔 ?占쏙옙? 留먭퀬 ?占쎈㈃ 罹먯떆源뚳옙? 媛숋옙? ?占쎌뿉 鍮꾩썙???占쎈떎
- **利앹긽**: `?占쎈쾲 占?誘몄뀡 ?占쎌떆 ?占쏀븯占? ?占쎌씤 ??`誘몄뀡??珥덇린?占쎈릺?占쎌뒿?占쎈떎` ?占쎌뒪?占쏙옙? ?占쎈룄 ?占?占쎈낫?占쏙옙? ?占쎌쟾 吏꾪뻾 ?占쏀깭占??占쎌떆 洹몃젮???占쎌꽕???占쎌씤李쎌씠 ?占쎌냽?占쎈줈 ?占쎈떎.
- **洹쇰낯 ?占쎌씤**: `resetWeeklyMissions()`媛 Firestore?占쎈뒗 `weeklyMissionData: null`???占?占쏀뻽吏占? `renderDashboard()`媛 吏곹썑 硫붾え占?罹먯떆?占?localStorage 罹먯떆???占쎌쟾 `weeklyMissionData`占??占쎌떆 ?占쎌슜?占쎈떎.
- **援먰썕**: ?占?占쎈낫?占쎌쿂??罹먯떆占??占쎈뒗 ?占쎈㈃?占쎌꽌 由ъ뀑/?占쎌꽕???占쎌뀡??留뚮뱾占??占쎈쾭 write ?占쎌뿉 ?占쎈궡吏 留먭퀬, 媛숋옙? ?占쎌닔?占쎌꽌 濡쒖뺄 罹먯떆?占??占쎈㈃ 湲곤옙? ?占쎌씠?占쎈룄 利됱떆 媛숋옙? ?占쏀깭占??占쎌튂????fresh fetch占?諛깃렇?占쎌슫?占쎈줈 ?占쎌썙???占쎈떎.

## 2026-04-05 (?占?占쎈낫???占쎌닚??泥닿컧)

### 61. ?占?占쎈낫???占쎌닚?占쎈뒗 ?占쎈떒 CTA占?以꾩씠吏 留먭퀬 ?占쎌쐞 紐⑤뱢 移대뱶?占?蹂댁“ ?占쎄뎄源뚳옙? 媛숈씠 ?占쎈━?占쎌빞 ?占쎌슜?占쏙옙? 蹂?占쏙옙? ?占쏙옙???
- **利앹긽**: ??湲곕줉 ??占쏙옙 ?占쎌닚?占쏀뻽?占쎄퀬 諛섏쁺?占쏙옙?占??占쎌슜?占쎈뒗 ?占쎌쟾??踰꾪듉??寃뱀튂占?湲몄씠媛 湲몄뼱??"蹂??占??占쎈떎"占??占쎄펷??
- **洹쇰낯 ?占쎌씤**: ?占쎈떒 ?占쎌빟 移댄뵾?占??占쏙옙? 踰꾪듉占?以꾬옙?占? ?占쎌젣 湲몄씠占?留뚮뱶??`移쒓뎄 泥댄겕 / 移쒓뎄 梨뚮┛吏 / 而ㅿ옙??占쏀떚 / 留덉씪?占쏀넠 / 寃곌낵吏` ?占쎌쐞 釉붾줉?占?洹몌옙?占??占쎌븘 ?占쎌뿀??
- **援먰썕**: 紐⑤컮??而댄뙥??媛쒗렪?占쎌꽌??移댄뵾蹂대떎 癒쇽옙? DOM ?占쎈꺼?占쎌꽌 以묐났 紐⑤뱢???占쎄굅?占쎌빞 ?占쎈떎. ??諛뺤뒪?占쎈뒗 ???占쎈룞占??占쎄린占? 蹂댁“ ?占쎈낫???占쎄린??蹂꾨룄 ?占쎈㈃?占쎈줈 鍮쇱빞 泥닿컧???占쎄릿??

## 2026-04-05 (??湲곕줉 ??以묐났 ?占쎈━ 2占?

### 60. ?占?占쎈낫???占쎌닚?占쎈뒗 移대뱶 ?占쎈쭔 以꾩씠吏 留먭퀬 ?占쎌젣 CTA 以묐났占??占쎈┃ 寃쎈줈源뚳옙? ?占쎄퍡 寃利앺빐???占쎈떎
- **利앹긽**: `?占쎈뒛??猷⑦떞`占?`?占쎈뒛 ?占쏙옙? ?占쎈룞`??媛숋옙? ??占쏙옙???占쎄퀬, `?占쎄퍡?占쎄린`???占쎈ぉ/蹂몃Ц/踰꾪듉??以묐났?占쎌뼱 ?占쎌슜?占쏙옙? 臾댁뾿???占쎈윭???占쎈뒗吏 ?占쎌떆 ?占쎌꽍?占쎌빞 ?占쎈떎. 移쒓뎄 珥덌옙? 踰꾪듉??議댁옱?占쏙옙?占??占쎌젣濡쒕뒗 QR ?占쎌〈 寃쎈줈???占쎌슜?占쏙옙? 泥닿컧??"???占쎈뒗 踰꾪듉"泥섎읆 蹂댐옙???
- **援먰썕**: ?占?占쎈낫???占쎌닚???占쎌뾽?占쎌꽌??1) 媛숋옙? 寃곗젙???占쎄뎄?占쎈뒗 移대뱶媛 ??占??占쎌븘 ?占쏙옙? ?占쏙옙?吏, 2) CTA媛 ?占쎌젣占?媛???占쎌젙?占쎌씤 紐⑹쟻吏占??占쎄껐?占쎈뒗吏, 3) 紐⑤컮??占????占쎈㈃ ?占쎌뿉???占쎌떖 ?占쎈룞占?二쇨컙 誘몄뀡 ?占쎌젙???占쎈굹?占쏙옙?占?staging?占쎌꽌 ?占쎌젣 ?占쎈윭???占쎌씤?占쎌빞 ?占쎈떎.

## 2026-04-05 (staging 泥닿컧 寃利앷낵 罹먯떆)

### 61. 援ъ“ 媛쒗렪?占?肄붾뱶 diff蹂대떎 staging?占쎌꽌 ?占쎌젣 蹂댁씠??諛뺤뒪 湲곤옙??占쎈줈 寃利앺빐???占쎈떎
- **利앹긽**: 濡쒖뺄 肄붾뱶?占쎌꽌??以묐났 移대뱶占?類먮뒗?占쎈룄 staging/PWA 罹먯떆 ?占쎈㈃?占쎌꽌???占쎌쟾 諛뺤뒪?占?寃뱀튂??踰꾪듉??洹몌옙?占?蹂댁뿬 ?占쎌슜?占쏙옙? "蹂??占??占쎈떎"占??占쎄펷??
- **援먰썕**: ?占?占쎈낫??援ъ“ 蹂寃쎌뿉?占쎈뒗 1) service worker 罹먯떆 踰꾩쟾???占쎄퍡 ?占쎈━占? 2) staging?占쎌꽌 ?占쎌젣 占??占쎈㈃ 湲곤옙??占쎈줈 ?占쎌븘 ?占쎈뒗 諛뺤뒪占??占쎌떆 ?占쎄퀬, 3) ?占쎄굅 ?占?占쎌씠 ?占쎈뜑 ?占쎌닔占??占쎈땲??DOM 諛곗튂?占쎈룄 ?占쎌븘 ?占쏙옙? ?占쏙옙?吏 ?占쎌씤?占쎌빞 ?占쎈떎.

### 62. 紐⑤컮??踰꾪듉?占???占쏙옙 100%占??占쎌슦吏 留먭퀬 而⑦뀒?占쎈꼫 諛⑺뼢源뚳옙? 媛숈씠 諛붽퓭???占쎈떎
- **利앹긽**: 二쇨컙 誘몄뀡 諛뺤뒪?占쎌꽌 `?占쎈떒 湲곕줉` 踰꾪듉??媛濡쒗룺????李⑨옙??占쎈㈃???占쎌そ ?占쎈챸 ?占쎌뿭???占쎈줈 湲?占쎌쿂??李뚭렇?占쎌죱??
- **援먰썕**: 紐⑤컮?占쎌뿉??CTA占??占쏀엳?占쎈㈃ 踰꾪듉 ?占쎌껜占?議곗젙?占쏙옙? 留먭퀬 遺占?flex 而⑦뀒?占쎈꼫占??占쎈줈 諛곗튂占?諛붽씀占? ?占쎈챸 ?占쎌뿭??異⑸텇????占쏙옙 ?占쎄린?占쏙옙? ?占쎌젣 ?占쎈㈃?占쎈줈 ?占쎌씤?占쎌빞 ?占쎈떎.

### 63. ?占쏀깮吏媛 3媛쒖쿂???占쎄퀬 怨좎젙???占쎈뒗 ?占쎈∼?占쎌슫蹂대떎 踰꾪듉?占쎌씠 ??鍮좊Ⅴ??
- **利앹긽**: 二쇨컙 誘몄뀡 ?占쎌씠?占쏙옙? ?占쎈∼?占쎌슫?占쎈줈 諛붽씀???占쎈㈃?占?吏㏃븘議뚳옙?占? ?占쎌슜?占쎈뒗 `?占쏙옙? / 蹂댄넻 / ?占쎌쟾`???占쎈늿??鍮꾧탳?占쎄퀬 諛붾줈 ?占쎈Ⅴ占??占쎈젮?占쎌죱??
- **援먰썕**: 紐⑤컮??而댄뙥?占쏀솕?占쎌꽌???占쏀깮吏媛 ?占쎄퀬 ?占쏙옙? 鍮꾧탳媛 以묒슂??寃쎌슦?占쎈뒗 ?占쎄린湲곕낫??踰꾪듉???占쎄렇癒쇳듃媛 ?占쎈떎. ?占쎌씠 異뺤냼?占??占쏀깮 ?占쎈룄 占?異⑸룎???占쎈㈃, 癒쇽옙? ?占쎌젣 ?占쏀깮 ?占쎈룄占?吏?占쎄퀬 洹몃떎???占쎈뵫占?占??占쏙옙? 以꾩씤??
## 2026-04-05 (移쒓뎄 珥덌옙? 肄붾뱶?占?移댁뭅???占쎄껐 肄붾뱶 ?占쎌꽑)

### 60. 移쒓뎄 珥덌옙? 肄붾뱶?占?怨꾩젙 ?占쎄껐 肄붾뱶??UI?占쎌꽌 媛숋옙? 醫낅쪟泥섎읆 蹂댁씠占????占쎈떎
- **利앹긽**: ?占쎈줈?占쎌뿉 `?占쎄껐 肄붾뱶` 移대뱶?占?`??珥덌옙? 肄붾뱶` 移대뱶媛 媛숈씠 蹂댁뿬?? ?占쎌슜?占쏙옙? 移쒓뎄 ?占쎄껐??肄붾뱶占????占쎈줈 留뚮뱶??寃껋쑝占??占쏀빐?占쎈떎.
- **洹쇰낯 ?占쎌씤**: ?占쎌젣濡쒕뒗 `referralCode`媛 移쒓뎄 ?占쎌껌?? `chatbotLinkCode`媛 移댁뭅???占쎈튆肄붿튂 怨꾩젙 ?占쎄껐??1?占쎌꽦 肄붾뱶?占쎈뜲, UI 臾멸뎄媛 ?占쏙옙? 異⑸텇??援щ텇?占쏙옙? 紐삵뻽??
- **援먰썕**: 移쒓뎄 珥덌옙?, 怨꾩젙 ?占쎄껐, ?占쎌쬆 媛숈씠 肄붾뱶??湲곕뒫???占쎈윭 占??占쎌쓣 ?占쎈뒗 紐⑹쟻???占쎈쫫??吏곸젒 ?占쎌빞 ?占쎈떎. `?占쎄껐 肄붾뱶` 媛숋옙? ?占쎄큵 ?占쏀쁽 ?占??`移댁뭅???占쎈줉 肄붾뱶`, `移쒓뎄 珥덌옙? 肄붾뱶`泥섎읆 ?占쎈룄占?諛붾줈 蹂댁뿬二쇨퀬, ?占쎈줈 ?占쎈Ⅸ 肄붾뱶 ?占쎈쫫??媛숋옙? ?占쎌쿂???占쏀엳吏 ?占쎄쾶 ?占쎄퀎??占?

### 61. ?占쎌떖 ?占쎌빟 吏?占쎈뒗 ?占쏙옙? ?占쎈㈃?占쎌꽌???占쏙옙? 援ъ“占??占쏙옙??占쎌빞 ?占쎈떎
- **利앹긽**: `?占쎌냽 湲곕줉 / ?占쎈뒛 ?占쎈즺 / ?占쎈쾲 占??占쎌쬆 / ?占쎌쓬 蹂댁긽` 移대뱶媛 紐⑤컮?占쎌뿉??1?占쎈줈 湲멸쾶 ?占쎌뿬 ?占쎈㈃??遺덊븘?占쏀븯占??占쎈졇??
- **洹쇰낯 ?占쎌씤**: `max-width: 360px` ?占쎌쇅?占쎌꽌 ?占쎌빟 移대뱶占?1?占쎈줈 諛붽씀??CSS媛 ?占쎌븘 ?占쎌뿀占? ??吏??臾띠쓬?????占쏀듃?占쎈뒗 ?占쎈낫 援ъ“占?源⑤쑉?占쎈떎.
- **援먰썕**: ?占쎌떖 KPI 4媛쒖쿂??臾띠쓬?占쎈줈 ?占쏙옙????占쎈뒗 ?占쎌빟 移대뱶??珥덉냼???占쎈㈃?占쎌꽌??媛?占쏀븳 ??`2x2` 援ъ“占??占쏙옙??占쎌빞 ?占쎈떎. ?占쎈Т 醫곸쓣 ?占쎈뒗 ???占쏙옙? 以꾩씠湲곕낫???占쎈뵫占?湲???占쎄린占?癒쇽옙? 以꾩씪 占?

### 62. ??湲곕줉 ?占쎌떖 諛뺤뒪???占쎄린蹂대떎 蹂몃Ц?占쎌꽌 諛붾줈 蹂댁뿬二쇰뒗 ?占쎌씠 ?占쎈떎
- **利앹긽**: `?占쎈쾲 占??占쎈쫫`占?`?占쎌쓽 留덉씪?占쏀넠`??`湲곕줉 ?占쎈낫占? ?占쎌쑝占??占쎌뼱媛硫댁꽌, ?占쎌슜?占쏙옙? ??湲곕줉 ??占쏙옙??諛붾줈 遊먯빞 ???占쎈낫占??占쎌떆 ??占??占쎌뼱???占쎈떎.
- **洹쇰낯 ?占쎌씤**: ?占쎈㈃ 湲몄씠占?以꾩씠?占쎈뒗 怨쇱젙?占쎌꽌 2占??占쎈낫?占??占쎌떖 ?占쎄퀬 ?占쎈낫占?媛숋옙? ?占쏀옒 ?占쎌뿭?占쎈줈 臾띠뼱 踰꾨졇??
- **援먰썕**: ??湲곕줉 ??占쏙옙?占쎈뒗 ?占쎌옱 吏꾪뻾占??占쎄퀬??吏곸젒 ?占쎄껐?占쎈뒗 諛뺤뒪??湲곕낯 ?占쎌텧占??占쎄퀬, ?占쎈쭚 蹂댁“?占쎌씤 ?占쎄뎄占??占쎌쓣 占? 湲몄씠占?以꾩씪 ?占쎈뒗 癒쇽옙? 以묐났 CTA?占?臾멸뎄占?以꾩씠占? ?占쎌떖 移대뱶 visibility??留덌옙?留됱뿉 嫄대뱶占?占?
## 2026-04-05 (怨듭쑀 移대뱶 罹≪쿂 ?占쎌젙??

### 64. html2canvas占?怨듭쑀 移대뱶占?留뚮뱾 ?占쎈뒗 罹≪쿂 ?占쎌뿉 ?占쏙옙?吏媛 ?占쎌젣占?decode???占쏀깭?占쏙옙? 癒쇽옙? 蹂댁옣?占쎌빞 ?占쎈떎
- **利앹긽**: 怨듭쑀 移대뱶?占쎌꽌 ?占쎈떒/?占쎈룞 ?占쏙옙?吏媛 ?占쎈㈃?占쎈뒗 蹂댁씠?占쎈뜲, ?占쎌젣 怨듭쑀??PNG?占쎈뒗 占?諛뺤뒪泥섎읆 鍮좎졇 蹂댐옙???
- **洹쇰낯 ?占쎌씤**: 移대뱶 DOM??洹몃┛ 吏곹썑 `html2canvas`占??占쎌텧?占쎈㈃?? ?占쏙옙? `img`媛 ?占쎌쭅 ?占쎌쟾??以鍮꾨릺吏 ?占쎌븯嫄곕굹 ?占쎄꺽 URL??洹몌옙?占??占쎌븘 罹≪쿂 ?占쎌젏???占쎈씫?占쎈떎.
- **援먰썕**: 怨듭쑀??移대뱶 罹≪쿂?占쎌꽌??1) ?占쎌옱 DOM ?占쎌쓽 `img`占?癒쇽옙? 湲곕떎由ш퀬, 2) 媛?占쏀븯占?data URL占?怨좎젙???? 3) 占??占쎌쓬??`html2canvas`占??占쎌텧?占쎌빞 ?占쎈떎. ?占쎄꺽 fetch媛 ?占쏀뙣?占쎈룄 占?諛뺤뒪媛 ?占쎈땲???占쎌꽦???占쎈젅?占쎌뒪?占?占쏙옙? 蹂댁씠?占쎈줉 留덌옙?占??占쎈갚源뚳옙? ?占쎄꺼???占쎈떎.
## 2026-04-05 (怨듭쑀 移대뱶 誘몃━蹂닿린/罹≪쿂 ?占쎌젙??

### 60. 怨듭쑀 誘몃━蹂닿린?占??占쎌젣 罹≪쿂??媛숋옙? 以鍮꾨맂 ?占쏙옙?吏 ?占쎌뒪占??占쎌빞 ?占쎈떎
- **利앹긽**: 怨듭쑀 移대뱶 諛뺤뒪?占쎌꽌???占쏙옙?吏媛 源⑨옙?占? `怨듭쑀?占쎄린`占??占쎈Ⅴ占?`?占쏙옙?吏 ?占쎌꽦 占?..`?占쎌꽌 硫덉톬??
- **洹쇰낯 ?占쎌씤**: ?占쎌씠吏 誘몃━蹂닿린???占쎄꺽 Storage URL??洹몌옙?占?洹몃━占? 罹≪쿂 ?占쎌젏?占쎈뒗 ?占쎌떆 蹂꾨룄 fetch/base64 蹂?占쎌쓣 ?占쎈㈃???占쎈┛ ?占쎈떟 ?占쎈굹媛 ?占쎌껜 ?占쎈쫫??遺숈옟占??占쎌뿀??
- **援먰썕**: 怨듭쑀 湲곕뒫?占?`誘몃━蹂닿린???占쎌쟾 ?占쎈꽕??以占?-> 占?寃곌낵占?罹≪쿂` ??占??占쎈쫫?占쎈줈 怨좎젙?占쎌빞 ?占쎈떎. ?占쎄꺽 URL??諛붾줈 洹몃━吏 留먭퀬, ?占?占쎌븘?占쎌씠 ?占쎈뒗 以占??占쎄퀎?占쎌꽌 data URL ?占쎈뒗 ?占쎈젅?占쎌뒪?占?占쎈줈 癒쇽옙? ?占쎌젙????誘몃━蹂닿린?占?理쒖쥌 ?占쏙옙?吏媛 媛숋옙? ?占쎌뒪占??占쎄쾶 留뚮뱾?占쎌빞 ?占쎈떎.

### 61. 怨듭쑀 誘몃━蹂닿린?占?罹≪쿂??媛숋옙? DOM??諛붾줈 ?占쎌궗?占쏀븯吏 留먭퀬 ??占쏙옙??遺꾨━?占쎌빞 ?占쎈떎
- **利앹긽**: 源⑥쭊 ?占쏙옙?吏占?留됱쑝?占쎄퀬 ?占쎌쟾???占쎈젅?占쎌뒪?占???占쎌＜占?諛붽씀?? ?占쎈쾲?占쎈뒗 誘몃━蹂닿린 移대뱶?占쎌꽌???占쎌젣 ?占쎌쭊???占쎈씪議뚮떎.
- **洹쇰낯 ?占쎌씤**: ?占쎈㈃??蹂댁뿬二쇰뒗 移대뱶?占?怨듭쑀 ?占쎄컙?占쎈쭔 ?占쎌슂??罹≪쿂 ?占쎌젙??濡쒖쭅????寃쎈줈占?臾띠뼱?? 罹≪쿂???占쎈갚??誘몃━蹂닿린 UX源뚳옙? ??占쏙옙?占쎈떎.
- **援먰썕**: ?占쎌슜?占쏙옙? 蹂대뒗 誘몃━蹂닿린???占쎌젣 ?占쏙옙?吏 ?占쎌꽑, 怨듭쑀 ?占쎄컙?占쎈뒗 罹≪쿂 ?占쎌젙???占쎌꽑?占쎈줈 ?占쎄퀎?占쎌빞 ?占쎈떎. 占?`蹂댁씠??移대뱶`?占?`罹≪쿂??以占??占쎄퀎`??遺꾨━?占쎄퀬, 怨듭쑀 ?占쎌뿉???占쎈㈃ 移대뱶占??占쎈옒 ?占쏀깭占?蹂듭썝?占쎈뒗 ?占쎈쫫??湲곕낯媛믪쑝占??占쎈뒗??

### 62. 紐⑤컮??諛섏쓳 踰꾪듉?占??占쎌뒪??湲몄씠占?湲곤옙??占쎈줈 媛뺤젣占???占?怨좎젙?占쎌빞 ?占쎈떎
- **利앹긽**: 媛ㅻ윭占?移대뱶??`醫뗭븘?? 踰꾪듉??紐⑤컮?占쎌뿉????以꾨줈 爰얠뿬 蹂댁뿬??踰꾪듉 ?占쎌씠?占?由щ벉??源⑥죱??
- **洹쇰낯 ?占쎌씤**: ?占쎌씠占? ?占쎈꺼, ?占쎌옄 諛곤옙?占?媛숋옙? inline ?占쎈쫫?占쎈쭔 ?占쎄퀬 以꾨컮占??占쎌빟??紐낆떆?占쏙옙? ?占쎌븘 ??占쏙옙 議곌툑占?遺議깊빐???占쎈꺼???占쎈옒 以꾨줈 諛?占쎈떎.
- **援먰썕**: 4占?諛섏쓳 踰꾪듉泥섎읆 ??占쏙옙 醫곻옙? UI??`?占쎌씠占?/ ?占쎈꺼 / 諛곤옙?`占?紐낆떆?占쎌씤 ?占쎈’?占쎈줈 ?占쎈늻占? `white-space: nowrap`, ?占쏙옙? ?占쏀듃, 怨좎젙 shrink 洹쒖튃??媛숈씠 以섏꽌 ??占?諛곗튂占?媛뺤젣?占쎌빞 ?占쎈떎.

## 2026-04-05 (怨듭쑀 移대뱶 誘몃━蹂닿린/?占쎌젣 ?占쎌씪 遺덉씪占??占쎌젙)

### 怨듭쑀 誘몃━蹂닿린?占??占쎌젣 怨듭쑀 ?占쎌씪?占?媛숋옙? ?占쎈뜑?占쏙옙? ?占쎌빞 ?占쎈떎
- 利앹긽: ?占쎈㈃?占쎌꽌??移대뱶媛 蹂댁씠?占쎈뜲 怨듭쑀 ?占쎌씪?占?源⑨옙?嫄곕굹, 諛섓옙?占?怨듭쑀 諛뺤뒪??placeholder?占쎈뜲 ?占쎌젣 ?占쎌씪 ?占쎌꽦?占?硫덉톬??
- 洹쇰낯 ?占쎌씤: DOM 誘몃━蹂닿린?占?html2canvas 罹≪쿂媛 ?占쎈줈 ?占쎈Ⅸ 寃쎈줈占??占쎈㈃???占쏙옙? ?占쏙옙?吏 濡쒕뵫/CORS ?占쏀뙣 ?占쎌긽???占쎈옄??
- 援먰썕: 怨듭쑀 湲곕뒫?占?誘몃━蹂닿린?占??占쎌젣 ?占쎌씪 ?占쎌꽦??媛숋옙? 罹붾쾭???占쎈뜑?占쎈줈 ?占쎌씪?占쎄퀬, preview ?占쎌슜 <img>?占쎈뒗 遺덊븘?占쏀븳 crossorigin 媛뺤젣占??占쏙옙? ?占쎈뒗??
### 65. Firebase Storage 占싱뱄옙占쏙옙占쏙옙 占쏙옙占쏙옙 카占쏙옙 캔占쏙옙占쏙옙占쏙옙 占쏙옙 占쏙옙占쏙옙 占쏙옙占쏙옙占쏙옙占쏙옙 占쏙옙占쏙옙 fetch占쏙옙占쏙옙 占십는댐옙
- 占쏙옙占쏙옙: staging 占쏙옙占쏙옙占쏙옙占쏙옙 占쏙옙占쏙옙 카占썲가 `firebasestorage.googleapis.com` CORS 占쏙옙占쏙옙占쏙옙 占쏙옙占쏙옙 占싱몌옙占쏙옙占썩가 占쏙옙킬占?占쏙옙占쏙옙占쏙옙.
- 占쌕븝옙 占쏙옙占쏙옙: 占쏙옙占쏙옙占쏙옙占쏙옙占쏙옙 Storage 占쌕울옙琯占?URL占쏙옙 base64/canvas 占쎈도占쏙옙 占쌕쏙옙 占쏙옙占쏙옙占쏙옙 占쌩곤옙, `<img>` 표占시울옙 占쌨몌옙 fetch/canvas 占쏙옙灌占?CORS 占쏙옙占쏙옙占쏙옙 占쌓댐옙占?占쌨았댐옙.
- 占쏙옙占쏙옙: 占쏙옙占쏙옙 카占쏙옙처占쏙옙 캔占쏙옙占쏙옙占쏙옙 占쌌쇽옙占싹댐옙 占쏙옙占쏙옙占?Storage 占싱듸옙低?callable 占실댐옙 占쏙옙占쏙옙 占쏙옙占쏙옙占쏙옙 占쏙옙占쏙옙 占쌔븝옙占싹곤옙, 占쏙옙占쏙옙占쏙옙占쏙옙 占쏙옙 占쏙옙占쏙옙占?占쏙옙占쏙옙占쌔억옙 占싼댐옙. 占쏙옙占쏙옙 fetch fallback占쏙옙 占쌕쏙옙 占쏙옙占쏙옙 占십는댐옙.

### 66. 占쏙옙占쏙옙 占싱몌옙占쏙옙占쏙옙占쏙옙 占싸듸옙 占쏙옙占승울옙 占싹쇽옙 占쏙옙占승댐옙 hidden占쏙옙 占쏙옙占쏙옙 占쏙옙占쏙옙 display占쏙옙占쏙옙 占쏙옙占쏙옙 占쏙옙占쏙옙占싼댐옙
- 占쏙옙占쏙옙: 占쏙옙占쏙옙 카占쏙옙 占싱몌옙占쏙옙占쏙옙 占싱뱄옙占쏙옙占쏙옙 占쏙옙占쏙옙占쏙옙 占쏙옙 占쏙옙 占쏙옙占쏙옙 占쏙옙占쏙옙占쏙옙 占싱뱄옙占쏙옙 占쏙옙占쏙옙占쏙옙 占쏙옙占쏙옙 占쏙옙占쏙옙占쏙옙.
- 占쌕븝옙 占쏙옙占쏙옙: 占쏟동깍옙 占쏙옙占쏙옙 占쏙옙占쏙옙占쏙옙占쏙옙 preview/empty 占쏙옙柰占?占쏙옙占쏙옙占쏙옙 占쏙옙占신되몌옙 占쏙옙占승곤옙 占쏙옙參占쏙옙占? 占쏙옙占쏙옙 占쏙옙 占쏙옙占쏙옙 占쏙옙琯占?占쏙옙占쌩댐옙.
- 占쏙옙占쏙옙: 占싱몌옙占쏙옙占쏙옙 UI占쏙옙 `preview 표占쏙옙`, `placeholder 표占쏙옙`占쏙옙 占싹놂옙占쏙옙 占쌉쇽옙占쏙옙占쏙옙 `hidden + display`占쏙옙 占쏙옙占쏙옙 占쏙옙占쏙옙占싹곤옙, preview onerror占쏙옙占쏙옙占쏙옙 占쏙옙占?占쏙옙 占쏙옙占승뤄옙 占쏙옙占싶쏙옙킨占쏙옙.

### 67. 카카占쏙옙/占싱몌옙占쏙옙 占쏙옙占쏙옙占쏙옙크처占쏙옙 占싸깍옙占쏙옙 占쏙옙占쏙옙 占싱억옙占쏙옙占쏙옙 占싹댐옙 占쏙옙큰占쏙옙 URL占쏙옙 占쏙옙占쏙옙 占쏙옙占쏙옙 localStorage占쏙옙占쏙옙 占쏙옙占쏙옙占싼댐옙
- 占쏙옙占쏙옙: 占싸깍옙占쏙옙 占쏙옙占쏙옙 占쏙옙占싸드가 占쏙옙占쏙옙 search 占식띰옙占쏙옙拷占?占쏙옙占쏙옙占쏙옙 占쏙옙占쏙옙 占썲름占쏙옙 占쏙옙占쏙옙 占쏙옙占쏙옙占?
- 占쏙옙占쏙옙: `pendingReferralCode`처占쏙옙 `pendingChatbotConnectToken`占쏙옙 占쏙옙占시울옙 占쏙옙占쏙옙占싹곤옙, auth listener占쏙옙占쏙옙 占쎌선 占쏙옙占쏙옙占쏙옙 占쏙옙占쏙옙占쏙옙 占쏙옙占쏙옙 占쏙옙 占쏙옙 占쏙옙占쏙옙 占쌀븝옙占쌔억옙 占싼댐옙.

### 68. 占쏙옙占쏙옙 fallback 占쌘듸옙占?占썩본 占썲름占쏙옙占쏙옙 占싣뤄옙占쏙옙 占쏙옙占쏙옙占쏙옙 占쏙옙占쏙옙微占?占쏙옙占쏙옙 1占쏙옙占쏙옙 占썅동占쏙옙 占쏠갈몌옙占쏙옙 占십는댐옙
- 占쏙옙占쏙옙: `!占쏙옙占쏙옙`占쏙옙 占썩본占싸듸옙占쏙옙 占쏙옙占?占쌘듸옙 占쏙옙占쏙옙 占쏙옙튼占쏙옙 占쏙옙占쏙옙 占쏙옙占싱몌옙 占쏙옙占쏙옙微占?占쏙옙 占쌕몌옙 占쌘드를 占쏙옙占쏙옙占쏙옙 占싼다곤옙 占쏙옙占쏙옙占싼댐옙.
- 占쏙옙占쏙옙: 占쏙옙占쏙옙占쏙옙크/占쏙옙튼 占쏙옙占쏙옙占쏙옙 占썩본占쏙옙 占쏙옙占쏙옙占?占쌤곤옙 占쏙옙占쏙옙占쏙옙 占쏙옙占쏙옙 占싸곤옙, fallback 占쌘듸옙占?占쏙옙占쏙옙 占싻놂옙 占쏙옙占쏙옙占쏙옙 占쏙옙占쏙옙 2占쏙옙 占쏙옙管罐占?占쏙옙占쏙옙占싼댐옙.

## 2026-04-05 (媛?占쎈뱶 ?占쎌텧 洹쒖튃/?占쎌씠?占쎌썐 ?占쏙옙???

### 60. 媛?占쎈뱶??諛뺤뒪??湲곕낯 ?占쎌텧 ?占쎌젏占??占쏀옒 吏??洹쒖튃??癒쇽옙? ?占쏀븯占?遺숈뿬???占쎈떎
- 泥ル궇?占쎈쭔 蹂댁뿬以섏빞 ?占쎈뒗 ?占쏙옙?留먲옙? 臾댁“占??占?占쎈맂 ?占쎌슜???占쏀깮 > 泥ル궇 ?占쏙옙? > 湲곕낯 ?占쏀옒 ?占쎌꽌占?怨꾩궛?占쎈떎.
- ??占??占쏙옙? 媛?占쎈뱶???占쎌슜?占쎈퀎 localStorage ?占쎈줈 ?占쏙옙??占쎌꽌 ?占쎌떆 ?占쎌퀜吏吏 ?占쎄쾶 ?占쎈떎.
- 媛ㅻ윭占??占쎈궡, ?占쎈떒/?占쎈룞/留덉쓬 鍮좊Ⅸ 湲곕줉泥섎읆 媛숋옙? ?占쎄꺽??諛뺤뒪??媛숋옙? ?占쏀옒 洹쒖튃???占쎌궗?占쏀븳??

### 61. 紐⑤컮???占쎌꽑 移대뱶 ?占쎌씠?占쎌썐???占쎌뒪?占쏀넲?占쎌꽌 ?占쎌떆 踰뚮━吏 留먭퀬 媛숋옙? 洹몃━???占쎈쫫???占쏙옙??占쎈떎
- ?占쎌슜?占쏙옙? 紐⑤컮??援ъ“占??占쏀샇?占쎈떎占?紐낆떆?占쎈㈃ ?占쎌뒪?占쏀넲??媛숋옙? 占?援ъ“(?? 3/2/2)占??占쏙옙??占쎈떎.
- ?占쎌뒪?占쏀넲 ?占쎌슜 2???占쎌씠??諛곗튂占?異뷂옙??占쎄린 ?占쎌뿉 ?占쎌젣 ??而⑦뀒?占쎈꼫 ??占쏙옙?????占쎌걶吏 癒쇽옙? 寃利앺븳??
- ?占쎌빟 移대뱶 ?占쎌씠??height/ min-height/ aspect-ratio占???踰덉뿉 ?占쎌씤?占쎌꽌 占?怨듦컙???占쎄린吏 ?占쎄쾶 ?占쎈떎.

### 62. ?占?占쎈낫???占쎈낫 援ъ“??湲곗〈???占쎌닕???占쎌꽌占??占쏙옙??占쎈㈃?????占쎌빟 移대뱶占??占쎌썙 ?占쎌뼱???占쎈떎
- ?占쎈떒 ?占쎌빟??諛뷂옙? ?占쎈룄 ?占쎌슜?占쏙옙? 諛섎났?占쎌꽌 蹂대뒗 ?占쎈뒛???占쎌쬆 ?占쏀솴, ?占쎈쾲 占??占쎈쫫, 二쇨컙 誘몄뀡, 留덉씪?占쏀넠 媛숋옙? ?占쎌떖 諛뺤뒪 ?占쎌꽌???占쏙옙?占??占쎄굅?占쏙옙? ?占쎈뒗??
- ??移대뱶媛 異뷂옙??占쎈㈃ 湲곗〈 ?占쎌떖 諛뺤뒪????占쏙옙蹂대떎 ?占쎈같移섓옙? ?占쎄린 泥섎━占??占쎄껐?占쎈떎.

### 69. 吏꾪뻾 ?占쎌빟 移대뱶??媛숋옙? ?占쎈낫占???占?留먰븯吏 留먭퀬, ?占쎄린 踰꾪듉?占?占?移대뱶 ?占쎈Ⅸ履쎌뿉占?遺숈뿬 濡쒖뺄?占쎄쾶 ?占쎌옉?占쏀궓??
- 利앹긽: 二쇨컙 誘몄뀡 移대뱶 ?占쎌뿉??`?占쎈쾲 占?誘몄뀡`, `2/3 ?占쎈즺`, ?占쎌꽭 吏꾪뻾瑜좎씠 ?占쎈줈 ?占쎈Ⅸ 諛뺤뒪?占쎌꽌 諛섎났???占쎈㈃???占쎈떟?占쎌죱??
- 援먰썕: 紐⑤컮???占쎌빟 ?占쎈㈃?占쎌꽌??`?占쏀깭 1占?+ ?占쎈룞 1占?占??占쎄린占? ?占쎄린 踰꾪듉?占??占쎌껜 ?占쎌뀡 ?占쎈뜑 ?占쎈Ⅸ履쎌뿉 ?占쏙옙? ?占쎌씪 踰꾪듉?占쎈줈 ?占쎈떎. ?占쎌쐞 移대뱶 ?占쎌뿉 媛숋옙? ?占쎌빟???占쎌떆 ?占쏙옙? ?占쎈뒗??

## 2026-04-06 (?? ?? ??)

### 71. ????? ?? ??? ?? ?? ?? plain text ??? ??? ?? ??? ???? markdown ??? ??
- ??: `C:\...` ??? plain text ??? ????? ?? ??? ?? ???? ??? ?? ?? ??.
- ??: ?? ??? ?? ??? ?? ?? `[??](C:/absolute/path.md)` ??? ???? markdown ??? ???.

### 72. Windows ?? ?? ??? `C:/...`? ??? `/C:/...` ????? ??? ??? ??
- ??: markdown ??? ??? `C:/...` ???? ??? ?? ??? ?? ???.
- ??: ? ???? ?? ?? ??? ??? `[??](/C:/path/to/file.md)` ???? ???.

### 73. ?? markdown ?? ??? ??? ???? ???? raw ????(`/C:/.../file.md`)? ?? ??
- ??: ???? `.md` ??? ??? ? ???? ???? ??? ?? ??? ???.
- ??: ?? ?? ??? ?? ?? ?? ?? ???? ????? ?? raw ???? markdown ??? ?? ????.

- ?? .md ??? ???? ? ??? ?? ??? ?? ASCII ?? ??? ?? ??? /C:/... raw ????? ????.

### 74. Keep destructive actions in one clear place per card flow
- When a summary row and a detail row describe the same pending item, place cancel in only one location.
- For social challenge cards, the summary row can show status, and the lower detail row can own the cancel action.

### 75. Mirror UI concurrency rules on the server
- If the modal disables a challenge type or filters out a busy friend, the callable must enforce the same rules.
- This prevents stale tabs or race conditions from creating invalid challenge combinations.

### 76. Save flows must read the current analysis state, not stale loaded data
- If AI analysis can be generated after the page loads, the save payload must be built from the current UI or refreshed cache.
- Reusing the originally loaded document can silently overwrite freshly saved analysis and break restore or gallery badges.

### 77. Mobile layout changes need screenshot-level checks, not just desktop logic
- If a new CTA uses a custom mobile media query, verify the stacked result on a narrow viewport before calling the layout done.
- Do not switch a compact two-row card to a single-column mobile layout unless the screenshot clearly proves that wrapping is better.

### 78. Event-gated install prompts need manual fallbacks on mobile
- If a first-screen install CTA depends only on beforeinstallprompt, iOS and many mobile browser contexts will never show it.
- Pair the native prompt path with manual install guidance, dismissal expiry, and a compact fallback state so the CTA remains discoverable.

### 79. Critical install CTAs should use persistent contextual surfaces
- If installation is a key action, place it in a stable CTA slot instead of a transient floating banner.
- Auto-dismissing or event-gated install banners are too easy to miss on mobile and too dependent on browser prompt timing.

### 80. Shared CTA helpers must not clobber special tab modes
- If a bottom CTA slot is reused across tabs, the shared update helper must explicitly skip tab-specific modes like install or community chat.
- Otherwise background guide refreshes can keep the old label while resetting the style and behavior underneath it.

### 81. Web push permission must be explicit and platform-aware
- Do not auto-call `Notification.requestPermission()` after login or page load.
- Keep web push opt-in behind a clear user action, and on iPhone require the installed home screen app path before asking for permission.

### 82. After editing browser entry modules, run the real browser bundle check
- A syntax error in `js/auth.js` can break login even if the rest of the app looks mostly unchanged.
- After touching auth or other top-level browser modules, run the esbuild bundle check immediately before reporting success.

### 83. Preserve UTF-8 when touching user-facing Korean strings
- If a JS file contains Korean UI copy, avoid shell rewrite patterns that can silently corrupt encoding into mojibake.
- After editing user-facing text, verify the actual rendered copy on staging or with a bundle check before calling it done.

### 84. Browser permission state and app push state are different UX problems
- A granted browser notification permission does not mean the app should always be actively subscribed to push.
- For simpler UX, keep browser permission as a prerequisite and offer a separate app-level one-tap push on/off toggle once permission is granted.

### 85. When browser settings block recovery, replace text walls with guided visuals
- If a web permission cannot be re-enabled in-app, do not leave users with a long paragraph or alert.
- Provide a browser-aware guide modal with a mocked visual path so users can map the instructions to what they see on screen.

### 86. Do not duplicate modal dismiss actions without distinct value
- If a modal already has one clear confirmation/dismiss CTA, avoid adding a second footer button that performs the same close action.
- Redundant close controls make simple guidance modals feel more complex than they are.

### 87. Install CTA visibility should track installed state, not just standalone mode
- If an install CTA is shown in a persistent bottom bar, hiding it only in standalone mode is not enough.
- On supported browsers, combine `appinstalled` memory with installed-app detection so browser tabs stop showing install guidance after installation, and let the CTA return only when the browser reports installation is available again.

### 88. Installed PWA copy must not keep saying "browser" when the user is in the app shell
- Android installed PWAs can still inherit blocked web notification permissions, but the UX should describe that state in app language first.
- If recovery still requires browser/site settings, explain that clearly in the helper or guide instead of showing a browser-only phrase on the main card.

### 89. Do not clear installed CTA state from install-available events alone
- `beforeinstallprompt` means the browser may offer installation, but it is not strong enough by itself to prove the app is no longer installed.
- Keep installed CTA suppression tied to actual installed-app detection or shared install state so browser tabs do not resurrect the install bar after installation.

## 2026-04-08 (share target import bug)

### 60. Non-picker image imports must not hard-fail on optional EXIF helpers
- Symptom: Android share-target opened the diet tab but showed `占싱뱄옙占쏙옙 占싻쇽옙 占쏙옙占쏙옙占?占쏙옙占쏙옙占싹댐옙.` and saved nothing.
- Root cause: shared files were routed through `smartUpload()`, which blocked the entire import when `EXIF` had not loaded yet.
- Lesson: share-target and other non-picker upload paths should accept raw `File` arrays directly and fall back to `lastModified` metadata when EXIF is unavailable. Optional analysis helpers must never block the basic save flow.

### 90. Native shell branding must reuse the real app icon from day one
- If the repo already has a production PWA/app icon, do not ship the Android shell with a placeholder launcher icon.
- Before sharing a test APK, verify launcher icon, app label, and other visible branding assets match the existing product brand to avoid duplicate-looking installs.

### 91. Adaptive launcher icons need inset-safe foregrounds
- Reusing the real product icon is not enough for Android launcher icons; adaptive icons crop the foreground inside a mask on many launchers.
- Before shipping a test APK, verify the launcher icon on a real Samsung/One UI device and keep text or logos away from the mask edges by using an inset foreground asset.


## 2026-04-08 (Android shell follow-up)

### 92. Android-only actions must live in always-visible task surfaces
- **Symptom**: The user could not find the Health Connect action because it was placed inside a collapsible guide row, and launcher entry did not always preserve the explicit Android-shell marker.
- **Lesson**: If an Android-specific action supports a primary workflow like step entry, place it inside the relevant working card near the input controls. Also stamp launcher entry with an explicit `native=android-shell` marker instead of depending on later deep-link flows.


## 2026-04-08 (mobile helper copy)

### 93. Bottom-bar helper copy should be written for one-line mobile fit first
- **Symptom**: The mind-tab save helper wrapped into two lines on Android because it tried to explain both readiness count and motivational guidance in the fixed bottom bar.
- **Lesson**: For the bottom save bar, prefer one compact sentence that communicates only the next action or readiness state. Treat longer motivational copy as optional and keep helper strings short enough for narrow mobile screens first.


## 2026-04-08 (Health Connect step alignment)

### 94. Generic Health Connect aggregates do not necessarily match a specific source app's visible total
- **Symptom**: The imported step count was much lower than the Samsung Health number shown on the same device.
- **Lesson**: For Activity data like steps, Health Connect aggregate reads can be deduped across apps and reflect sync timing rather than a single provider's UI total. If the product promise is "match Samsung Health," prefer Samsung Health's `DataOrigin` when available and label the imported source explicitly.


## 2026-04-08 (diet helper copy)

### 95. Fasting helper copy should describe the metric group, not the raw field count
- **Symptom**: The diet-tab save helper said things like `?? 4?`, which sounded unnatural and product-hostile even though it was technically counting filled fields.
- **Lesson**: For user-facing health copy, prefer the domain term such as `?? ??` over raw input counts unless the count itself is meaningful to the user.

## 2026-04-08 (Android share sheet)

### 96. A PWA share target does not make the Android shell appear in the native share sheet
- **Symptom**: The user could share images into the installed PWA earlier, but the debug APK itself did not appear in Samsung's app share list and looked like a regression.
- **Lesson**: Treat the PWA and the Android shell as separate share surfaces. If the Android APK must appear in the native share sheet, add the full TWA share-target contract on the Android side: share-target metadata, `SEND` and `SEND_MULTIPLE` intent filters, the Trusted Web Activity delegation service, and a matching asset links fingerprint set for the build being tested.

## 2026-04-08 (Android repeat regressions)

### 97. Source filtering alone is not enough to match Samsung Health step totals
- **Symptom**: After switching from generic Health Connect totals to Samsung Health-only aggregation, the Android shell still showed a lower step count than the Samsung Health app.
- **Lesson**: For Health Connect step sync, do not assume one aggregate query is the whole truth. Compare multiple views of the same day, including source-filtered aggregates and raw `StepsRecord` sums, and choose the best available value before labeling it as a Samsung Health import.

### 98. Do not re-tune a launcher icon that already passed on-device validation without rechecking the device result
- **Symptom**: The launcher icon looked correct in one verified APK, then regressed back to a face-only crop after a later inset tweak.
- **Lesson**: Once a launcher icon has been explicitly approved on the target device family, treat that asset/layout as locked. Any later icon adjustment must be justified by a new issue and followed by fresh device validation before shipping another APK.

## 2026-04-08 (onboarding and gallery engagement)

### 99. Signup onboarding must be gated by the actual signup event, not by a missing profile flag alone
- **Symptom**: An existing user saw the signup welcome modal again after installing the Android APK because `onboardingComplete` was missing in Firestore.
- **Lesson**: Treat onboarding as a one-time signup event, not a generic app-entry state. Show signup onboarding only when the current auth flow explicitly reports a fresh signup, and never re-trigger it just because a legacy profile field is absent.

### 100. Gallery engagement scores must count unique users per post, not raw interaction volume
- **Symptom**: Multiple comments on the same post and switching between reaction types could inflate gallery/community scores and reaction coin awards.
- **Lesson**: For anti-abuse scoring, count at most one qualifying comment and one qualifying reaction per user per post. Apply the same rule consistently in client rankings, backend community stats, and any point-award function.
## 2026-04-09 (?묒뾽 由ъ뒪???쒗쁽 援먯젙)

### 101. ?ъ슜?먯슜 ?묒뾽 由ъ뒪?몄뿉??湲곗닠 寃利??⑹뼱瑜?萸됰슧洹몃━吏 留먭퀬 ?ㅼ젣 ?뺤씤 ?됰룞?쇰줈 ??댁꽌 ?곷뒗??
- **利앹긽**: "share-sheet target, launcher icon inset, CTA behavior" 媛숈? ?쒗쁽? 援ы쁽?먮뒗 ?댄빐?대룄 ?ъ슜?먮뒗 臾댁뾿???ㅼ젣濡??뺤씤?댁빞 ?섎뒗吏 諛붾줈 ?뚭린 ?대졄??
- **援먰썕**: ?ъ슜?먯뿉寃?蹂댁뿬二쇰뒗 ?묒뾽 由ъ뒪?몄? 寃利??붿껌? "怨듭쑀 紐⑸줉???대튆?ㅼ엥???⑤뒗吏", "?깆씠 ?먰븯????쑝濡?諛붾줈 ?대━?붿?", "?쇱꽦 ?꾩씠肄섏씠 ?섎━吏 ?딅뒗吏"泥섎읆 愿李?媛?ν븳 臾몄옣?쇰줈 ?곷뒗?? 湲곗닠 臾띠쓬 ?쒗쁽? ?대? 硫붾え?먮쭔 ?④린怨? ?ъ슜??facing ??ぉ? plain language濡??ㅼ떆 ??댁벖??

---## 2026-04-09 (milestone hierarchy normalization)

### 102. Higher claimed milestones must implicitly close lower steps in the same category
- Symptom: Legacy users could see diet1, exercise1, or mind1 reappear as fresh +5P start rewards even though higher milestones in the same category were already completed or claimed.
- Lesson: Milestone rendering and reconciliation must treat each category as an ordered ladder. If a higher step is already achieved or claimed, all lower steps should be marked achieved too, and any lower step beneath a claimed milestone should be treated as already closed to avoid replaying starter rewards or events.

---
## 2026-04-09 (simple-mode copy length)

### 103. Simple-mode guidance copy must fit the actual card width, not just read well in isolation
- Symptom: The default mind guidance sentence in simple mode was understandable but long enough to clip on the larger accessibility-first card layout.
- Lesson: In simple or senior-facing surfaces, prefer short action copy that fits in one stable line block on common mobile widths. If two versions say the same thing, ship the shorter verb-first phrasing.
## 2026-04-09 (simple-mode chrome and guide density)

### 104. In simple mode, prefer one small escape hatch over a full explainer banner and keep guide cards action-only
- Symptom: The large simple-mode banner and guide-card status copy made the accessibility-first layout feel heavier than necessary even after shortening individual sentences.
- Lesson: For senior-facing or simple-mode screens, default to a small top-level escape hatch such as a single 湲곕낯 button in the header. Inside action cards, remove explanatory copy when the next action is already obvious from the button labels.
## 2026-04-09 (simple-mode action hierarchy)

### 105. In simple mode, button labels and color roles should carry the guidance instead of extra sentences
- Symptom: Even after removing guide copy, the action order and labels still felt less obvious until the primary actions were renamed and color-coded by intent.
- Lesson: For accessibility-first mobile flows, make the button stack self-explanatory. Put the most direct action first, use stable color roles such as green for immediate capture/input and orange for the secondary nudge, and normalize repeated wording like 媛먯궗 ?쇨린 everywhere users see it.
## 2026-04-09 (simple-mode header emphasis)

### 106. In simple mode, the brand header should stay more prominent than the escape button, and CTA copy should drop redundant category words
- Symptom: After simplifying the header, the top-right escape button label and the smaller brand text made the simple-mode entry feel less anchored, and the mind save CTA still read longer than necessary.
- Lesson: In accessibility-first headers, enlarge the brand icon/name and keep the mode-switch button secondary even when it remains visible. For save CTAs, remove redundant words like `record` when the current tab already provides that context.
## 2026-04-09 (simple-profile QR-first cleanup)

### 107. In simple profile surfaces, remove explanatory filler and prefer QR-first cards with the install action in the footer CTA
- Symptom: The first simple-profile version still had extra helper sentences, a link/copy row for invites, and the install action inside a content card, which made the screen feel busier than the user wanted.
- Lesson: For senior-facing simple profile screens, keep points prominent, collapse invite/community actions to large QR cards with a single short camera prompt, and move the install action to the bottom CTA instead of keeping it as another profile card.

## 2026-04-09 (simple-profile footer CTA state)

### 108. When reusing a shared footer CTA, keep the visible label and the internal action mode in the same tab-specific branch
- Symptom: The simple-profile footer still showed the install label, but a later generic submit-bar refresh reset `saveDataBtn.dataset.mode` back to `save`, so tapping the install CTA actually ran the save flow and surfaced unrelated errors.
- Lesson: If a shared footer button changes meaning by tab, handle that tab explicitly inside the common updater instead of only during the initial tab open. The text, classes, and `dataset.mode` must always be set together so a secondary refresh cannot leave the UI saying `install` while the click handler behaves like `save`.

## 2026-04-09 (simple-mode heading directness)

### 109. In simple mode, lead with the user task for that tab and remove redundant mode labels
- Symptom: The simple profile still opened with a `媛꾪렪 ?꾨줈?? chip, and the record tabs did not start with the clearest possible instruction even though the mode was already visually obvious.
- Lesson: For senior-facing simple mode, the first line of each screen should name the immediate action, like `?ㅻ뒛 ?앸떒 湲곕줉?섏꽭??, `?ㅻ뒛 ?대룞 湲곕줉?섏꽭??, or `?ㅻ뒛 留덉쓬 湲곕줉?섏꽭??. Do not spend the strongest visual slot repeating the mode name when the real job can be stated directly.

## 2026-04-09 (simple-mode critical actions)

### 110. Do not strip out core feature actions like AI analysis just because the layout is simplified
- Symptom: Simple mode hid the existing diet and sleep AI analysis buttons through a blanket CSS rule, so a core value feature disappeared even though the underlying analysis flow still existed.
- Lesson: When simplifying a senior-facing flow, remove clutter first but keep high-value primary actions visible. If an action is central to the product promise, preserve it in simple mode and restyle it to be clearer rather than hiding it with broad layout rules.

## 2026-04-09 (profile hydration after mode switches)

### 111. Do not trust the first user-doc read alone when profile UI depends on points or referral state
- Symptom: After switching between `/simple` and the default mode, profile surfaces could show `0P` and empty invite QR blocks until the user manually refreshed because the first auth-time user document read sometimes arrived without the latest profile fields.
- Lesson: For auth bootstrap and mode-switch entry, if the visible UI depends on fields like `coins` or `referralCode`, re-check the user document against fresh server state before treating the account as new or finalizing the profile UI. After that fetch, explicitly rehydrate the currently visible profile surfaces instead of assuming a later refresh will fix them.

## 2026-04-09 (localhost emulator restarts and data loss)

### 112. Before restarting localhost Firebase emulators, warn that local Firestore state may reset unless an import/export flow is configured
- Symptom: Restarting the local Firebase stack to recover `127.0.0.1:5000` also restarted Firestore, and localhost then showed `0P` because this project's emulator startup does not import persisted user data by default.
- Lesson: When the user is validating localhost behavior, do not restart the full emulator set casually. First check whether only Hosting is down. If Firestore is already serving the expected local state, keep it alive and recover only the missing piece. If a full restart is necessary, tell the user up front that localhost uses emulator data and may lose the current local points/profile state unless a seed or export is restored.

## 2026-04-10 (challenge rules copy)

### 113. User-facing challenge rules should describe the user outcome first, not the internal policy shorthand
- Symptom: A compact wallet challenge note using phrases like `65P+ ?몄젙`, `phase 蹂대꼫??, and `50% 諛섑솚/50% ?뚭컖` was technically accurate but too dense for a user to understand at a glance.
- Lesson: For challenge rewards and staking copy, avoid operator shorthand in the primary UI. Lead with the simple flow users care about, such as `?섎（ 65???댁긽?대㈃ 1???몄젙`, `80% ?댁긽?대㈃ ?덉튂湲덇낵 ?ъ씤?몃? ?뚮젮諛쏆븘??, and `?꾨? ?ъ꽦?섎㈃ HBT 蹂대꼫?ㅺ? ??遺숈뼱??.
## 2026-04-10 (challenge card copy deduplication)

### 114. When neighboring challenge cards share the same rule, keep the shared part minimal and let only the reward difference stand out
- Symptom: The weekly and master card subtitles repeated the same long qualifier about new starts and daily minimum points, so the two cards looked wordy even though the practical difference the user needed was just `100P` versus `500P`.
- Lesson: For side-by-side challenge summaries, compress the common rule into the shortest understandable phrase, such as `?섎（ 65???댁긽 쨌 80%+ ?섍툒`, and use the remaining space to emphasize the distinct reward value instead of repeating the same condition twice.

## 2026-04-10 (tokenomics page encoding safety)

### 115. After bulk documentation edits, verify the actual served HTML page instead of trusting only the markdown source or git diff
- Symptom: `HBT_TOKENOMICS.md` stayed readable, but `tokenomics.html` was committed with broken Korean text and the staging page visibly rendered garbled copy.
- Lesson: When a public document exists in both markdown and HTML, validate the HTML bytes and the served page before closing the task. If one source is corrupted, restore from the last known-good revision and then reapply only the intended textual changes in small, reviewable edits.

## 2026-04-10 (wallet and tokenomics copy alignment)

### 116. When a policy number changes, update the wallet fallback text and tokenomics docs together so the user never sees mixed limits
- Symptom: Runtime code already used a `12,000 HBT` daily cap, but the wallet's initial HTML and tokenomics docs still showed `5,000 HBT`, which made the product look inconsistent.
- Lesson: Any change to a user-facing policy number like an HBT cap must be reflected in the runtime constant, wallet fallback HTML, and tokenomics pages/docs in the same pass. If the product wants the current rule shown plainly, do not keep legacy qualifiers like `?좉퇋` in the primary UI copy.
## 2026-04-10 (tokenomics update stamp)

### 117. When public tokenomics content changes, update the visible "理쒖쥌 ?낅뜲?댄듃" stamp in both the HTML page and the source docs in the same pass
- Symptom: The tokenomics content had been revised, but the visible update stamp still showed `2026??3??31??, making the page look stale even after recent policy changes.
- Lesson: Treat the tokenomics update date as part of the shipped content. When copy or policy changes on the page, update the visible stamp in `tokenomics.html` and the mirrored source documents together before closing the task.
## 2026-04-10 (external dashboard certainty)

### 118. Do not state third-party dashboard security options as facts unless they are confirmed in current docs or UI
- Symptom: I advised setting a MetaMask Developer domain allowlist as if it were definitely available, but the current official docs and visible dashboard state did not clearly confirm a separate origin allowlist control.
- Lesson: For third-party developer consoles, verify the exact current UI or official docs before giving step-by-step security instructions. If a control is not confirmed, say so explicitly and only recommend settings that are actually visible or documented.

## 2026-04-10 (mobile wallet return flows)

### 119. When a mobile wallet handoff leaves the browser and returns later, do not rely on a single immediate recovery check
- Symptom: After approving MetaMask from the app, the browser returned to HaBit but the wallet UI stayed unchanged because recovery checked `eth_accounts` only once, before the SDK finished restoring the session.
- Lesson: For mobile wallet deeplink or WalletConnect returns, combine a short retry window with provider event listeners like `connect`, `accountsChanged`, and `chainChanged`. Restored sessions can arrive slightly after focus returns, so the UI must react to late events instead of assuming recovery is synchronous.

### 120. Do not delay wallet bootstrap so long that a post-approval browser return looks like a no-op
- Symptom: Mobile wallet approval could reload the browser tab, but wallet initialization still waited 10 seconds after login, so the user came back to an apparently unchanged wallet card.
- Lesson: If an external wallet handoff is pending, initialize wallet recovery almost immediately after auth resumes. Heavy blockchain tasks can stay delayed, but the visible wallet state must rehydrate quickly enough that the user sees the connection take effect.

### 121. Do not ship mobile wallet popup bridges that surface raw `about:blank` tabs to users
- Symptom: A workaround that pre-opened a blank browser tab kept the wallet launch tied to the original click, but on real devices it visibly showed an `about:blank` page and looked more broken than the original issue.
- Lesson: For mobile wallet handoffs, prefer same-tab deeplinks or clearly branded helper pages. Never expose a raw blank bridge tab in production UX, even if it improves popup reliability in theory.

### 122. Treat wallet in-app browsers as a fallback, not a default, until session continuity is proven
- Symptom: External-browser return flows were flaky enough that an in-app browser pivot looked attractive, but in a login-gated app that pivot introduced a larger product bug by dropping the authenticated session.
- Lesson: When mobile wallet return flows fail, do not jump straight to the wallet's in-app browser. First ask whether the app can preserve login continuity there. Only use the in-app browser as a primary path if authentication and state handoff are intentionally supported.

### 123. Do not pivot a login-gated app into wallet in-app browsers unless an auth handoff is explicitly designed
- Symptom: Sending HaBit into the MetaMask or Trust Wallet in-app browser broke the product model itself, because the user would lose the existing Firebase-authenticated session and land in an unauthenticated copy of the app.
- Lesson: Before adopting an in-app browser wallet flow, check whether the product depends on an existing login session. If the answer is yes, keep the wallet connection in the original browser unless you have implemented a deliberate auth handoff mechanism.

### 124. When adding a new wallet connection path, verify the actual button handler invokes that path
- Symptom: MetaMask Connect and Trust WalletConnect logic had been implemented, but the exported button handlers still called the generic injected-wallet function, so the new code never ran on real devices.
- Lesson: After adding alternative connection code, verify the public entrypoints used by the UI buttons call it in the intended environments. Do not assume helper functions are live just because they exist in the file.

### 125. For Trust Wallet mobile browser handoff, prefer the proven `link.trustwallet.com/wc?uri=` pattern over custom schemes
- Symptom: A custom `trust://` deeplink produced `ERR_UNKNOWN_URL_SCHEME`, while a working production site used `https://link.trustwallet.com/wc?uri=...` and recovered correctly after wallet approval.
- Lesson: When a live production reference and wallet docs converge on a specific deeplink pattern, copy that pattern instead of inventing a custom scheme. Validate mobile wallet handoff against a known-good implementation before shipping.

### 126. When debugging a PWA on staging, ship runtime cache-busting with behavior fixes or users may keep seeing the old bug
- Symptom: The wallet connection code changed repeatedly, but the user still experienced the same behavior because `app.js` and `main.js` version strings stayed unchanged, dynamic `blockchain-manager.js` imports had no version query, and the service-worker cache name was not bumped.
- Lesson: For staging fixes that depend on updated browser code, bump the visible script version, version any dynamic imports involved in the flow, and rotate the service-worker cache name in the same patch. Otherwise a user can truthfully report ?쐍othing changed??even when the repository diff is correct.

### 127. Do not force a full-page reload after popup auth success unless the product truly depends on it
- Symptom: On staging mobile browsers, Google popup login completed account selection but the app stayed on the landing screen because the code forced `window.location.reload()` both after `signInWithPopup()` resolved and again inside `onAuthStateChanged()`.
- Lesson: For popup-based Firebase login, let `onAuthStateChanged()` finish the signed-in UI transition naturally. A forced reload can race persistence in mobile browsers and erase the visible login success. If duplicate clicks are the concern, disable the login button while the popup is in flight instead of reloading the page.

### 128. Do not override a wallet SDK's browser deeplink handler with a React Native-style hook unless web behavior is proven
- Symptom: MetaMask mobile connection still felt inert because the app replaced the SDK's own browser deeplink/universal-link opening logic with a custom `preferredOpenLink` callback that was intended more for React Native environments than for Samsung Internet or Chrome.
- Lesson: On the web, prefer the wallet SDK's built-in browser deeplink flow first. Only override the open-link handler if the official web path is known to be broken and the replacement is verified on a real device.

### 129. For mobile WalletConnect retries, prefer a fresh provider per tap over reusing a warmed singleton
- Symptom: Trust Wallet taps could still feel like no-ops because a reused provider instance could carry a stale half-open WalletConnect state from an earlier failed attempt.
- Lesson: When a mobile WalletConnect flow is click-driven and user-facing, create a fresh provider for a fresh tap unless you are explicitly recovering an existing pending session. Reusing a warmed singleton is fine for reconnect recovery, but it is risky as the default for first-time connection attempts.

### 130. Do not spend the first mobile wallet tap loading SDK bundles or forcing custom URI schemes unless the official web defaults are proven wrong
- Symptom: MetaMask and Trust Wallet buttons still felt inert on Samsung Internet because the click path was paying for module/client setup before reaching the actual connect call, MetaMask was still forced onto the `metamask://` scheme, and Trust Wallet had drifted from the provider's documented `optionalChains` init path.
- Lesson: For mobile wallet launch flows, preload SDK bundles before the user taps, stay close to the wallet SDK's documented web defaults, and only force custom schemes or non-default init options after they are proven necessary on a real device.

### 131. After repeated real-device reports of ?쐍o improvement,??stop claiming progress and explicitly pivot or pause
- Symptom: Several staging redeploys changed wallet connection internals, but the user still experienced the same no-op behavior on the phone. My responses focused too much on what changed in code, not on the fact that the user-facing result had not improved.
- Lesson: For device-specific UX bugs, the only meaningful progress is observable behavior on the user?셲 device. If two or more rounds still produce ?쐍othing changed,??stop iterating on the same implementation path, say clearly that the current approach has not been solved, and propose a new architecture or a pause instead of implying the latest patch should fix it.

### 132. When a high-friction advanced feature is failing, do not keep presenting it as the default path in the main product UI
- Symptom: External wallet connection was unreliable on the target mobile browsers, but the wallet card still framed MetaMask and Trust Wallet as the primary next step, which made the product feel broken even though the app wallet flow itself worked.
- Lesson: If an advanced flow is not reliable enough for the core audience, move it out of the primary path. Update the main UI copy so the working default is unmistakable, and keep advanced actions secondary until the experience is proven on real devices.

### 133. For popup auth on mobile browsers, do not make the first visible signed-in transition depend entirely on `onAuthStateChanged()`
- Symptom: Google popup login technically succeeded, but Samsung Internet could still sit on the landing screen after account selection because the opener tab waited for the auth-state event before hiding the login modal and revealing the signed-in shell.
- Lesson: When popup auth resolves successfully, bridge the opener tab into a lightweight signed-in shell state immediately, then let `onAuthStateChanged()` finish the full hydration. This preserves correctness while removing the ?쏧 chose an account and nothing happened??feeling on slower mobile browsers.

### 134. When an experimental integration is removed from the product path, delete its heavy browser assets too
- Symptom: External wallet connection had already been de-prioritized in the UI, but the large MetaMask/WalletConnect browser bundles were still shipped and cached, which pushed Android site data to roughly 4.6MB even though users could no longer benefit from those assets.
- Lesson: After a feature pivot, remove the dead runtime imports, vendor bundles, package scripts, and cache references in the same pass. Otherwise the product keeps paying the storage and cache cost of an abandoned experiment.

### 135. Background uploads must not hijack the save CTA before the user actually presses save
- Symptom: Selecting an exercise video immediately changed the main save button to a `saving... XX%` state, which made it feel like the record was already being saved before the user pressed `?대룞 ??ν븯怨??ъ씤??諛쏄린`.
- Lesson: Background media uploads can start early for performance, but their progress should stay internal until the user presses the save CTA. Only after save begins should upload progress be reflected in the visible button text or save-state UI.

### 136. User-facing update notes should use plain language first, not internal engineering terms
- Symptom: The changelog wording used terms like `fail-fast`, `mainnet readiness`, and other internal phrases that make sense to engineers but feel hard to scan for regular users.
- Lesson: For release notes, prefer short user outcomes over implementation terms. Write what changed in everyday language, and keep technical details for internal docs rather than the public update page.

### 137. When changing an admin ranking metric, update every related admin view and summary card to the same source of truth
- Symptom: The economy tab TOP 20 was changed to a combined `points + HBT` ranking, but the dashboard TOP 5 and headline stats still used older per-field shortcuts, so operators saw inconsistent ordering and misleading totals.
- Lesson: For admin/ops surfaces, treat ranking logic and KPI cards as one package. If the ranking formula or source data changes, update the dashboard summary, detail table, and supporting stat cards together so the control tower never shows mixed definitions.

### 138. After patching `admin.html`, verify the extracted module script directly before assuming the control tower login still works
- Symptom: The control tower Google popup could complete, but the page stayed on the login screen because `admin.html` had stray braces and a broken inline module block around the admin auth helpers.
- Lesson: `admin.html` does not go through the main app bundle, so `app.js` and `main.js` build checks are not enough. After any manual edit to the control tower page, extract the module script from the raw file bytes and run `node --check` on it before deploying. Avoid `Get-Content`-based extraction when the file contains Korean text, because PowerShell encoding can create false negatives during syntax verification.

### 139. On BSC mainnet, wallet transfer history must not depend on the default dataseed RPC for `eth_getLogs`
- Symptom: The HBT wallet history UI shipped a merge path for real onchain inflow/outflow, but prod still showed only challenge staking rows because `getHbtTransferHistory` kept failing with `method eth_getLogs in batch triggered rate limit` / `limit exceeded`.
- Lesson: For BSC mainnet history features, prove the chosen RPC can serve `eth_getLogs` before shipping. Do not assume the default `bsc-dataseed.binance.org` endpoint is suitable for transfer-history scans. Use a history-safe fallback provider order, keep `eth_getLogs` sequential/non-batched, and verify with a real wallet address that recent transfers are returned before deploying.

### 140. Wallet asset cards must preserve the last known balances and retry in the background instead of blanking on transient reads
- Symptom: The points/HBT cards would occasionally show missing data until the user refreshed several times.
- Root cause: `updateAssetDisplay()` treated a timed-out Firestore read like an empty user doc, replaced visible HBT with a loading placeholder, and gave up after a single failed onchain read.
- Lesson: For balance surfaces, never clear good values just because one live read is slow or transiently fails. Cache the last known points/HBT values, render them immediately, and retry failed Firestore/onchain balance reads in the background before asking the user to refresh.

### 141. Mainnet HBT history RPC fallbacks must treat provider block-range limits like retryable scan shrink signals
- Symptom: The live wallet stayed stuck on only challenge staking rows even after the onchain history merge shipped.
- Root cause: `getHbtTransferHistory` only recognized classic rate-limit messages, but providers such as `1rpc.io/bnb` fail large `eth_getLogs` scans with messages like `limited to 0 - 10000 blocks range`. That bypassed the chunk-shrink path and left the wallet with empty onchain transfer results.
- Lesson: In HBT transfer history scans, classify provider block-range-limit errors as retryable alongside rate limits. Read `error.error.message` as well as top-level messages, then shrink the scan chunk instead of falling through to an empty history.

### 142. Post-save gallery refreshes must preserve cached feed items until Firestore catches up
- Symptom: Right after uploading a photo or video, moving to the gallery tab could show an empty feed even though the save had succeeded.
- Root cause: the save flow cleared `cachedGalleryLogs` immediately and relied on an asynchronous gallery reload to repopulate it. Users who switched tabs before that fetch completed landed on a blank cache.
- Lesson: For save -> gallery flows, never wipe the feed cache before the replacement data arrives. Optimistically upsert the saved record into the gallery cache, render from the last known cache first, and treat background refresh failures as non-destructive when cached content already exists.

### 143. Browser handoff flows must not treat one transient chatbot API failure like a lost connect token
- Symptom: Entering the app from the KakaoTalk Haebit Coach `!연결` button could land on a connect warning even though the URL token handoff itself was intact.
- Root cause: the app already preserved the full URL during the in-app-browser -> external-browser transition, but the client made a one-shot request to the chatbot server. If the Render service was still waking up or the handoff network was briefly unstable, the UI looked like a lost-connection problem.
- Lesson: For cross-browser handoff flows, distinguish “token lost” from “token lookup temporarily failed.” Keep the handoff token in the URL, add timeout/retry behavior around token lookup/completion calls, and only surface terminal errors when the server has actually rejected the token.

### 144. When a fix lives only in `functions`, a hosting-only deploy does not change the live behavior
- Symptom: the HBT 거래 기록 UI stayed unchanged even after later prod deploys, because it still showed only challenge staking rows.
- Root cause: the actual fix (`c35c990`) was server-only in `functions/index.js`, but subsequent deploys were `hosting` only. We mentally bundled the feature with the UI and overlooked that the live callable never changed.
- Lesson: For mixed client/server features, explicitly record whether the fix is `hosting`, `functions`, or both. Before telling the user a live bug should be fixed, confirm that the changed surface was actually deployed to the right Firebase target.

### 145. Daily media saves must preserve existing items and decouple document save from long-running uploads
- Symptom: uploading a new photo or short video could take too long, and in some cases previously saved media for the same day disappeared after saving.
- Root cause: the save flow awaited pending uploads end-to-end before writing the daily log, and exercise media lists were rewritten from the current DOM snapshot without a stable item identity or a preserve-unless-deleted merge.
- Lesson: For media-heavy diary flows, treat upload and document save as separate stages. Save the log immediately with the latest known persisted media, continue unresolved uploads in the background, and merge media arrays by stable item ids so existing content stays until the user explicitly removes it.

### 146. Long-running media uploads must expose per-file progress instead of generic warnings or invisible background state
- Symptom: asking users not to refresh or just telling them an upload is running still left too much uncertainty, especially for short videos that can take noticeably longer than photos.
- Root cause: the app already tracked per-input upload progress internally, but that state only fed the save CTA and a generic background chip. The actual photo/video slot gave no immediate feedback about how far each file had progressed.
- Lesson: When client-side uploads can take more than a moment, surface progress on the exact media slot the user just selected. Show percent + complete/error state per file, and start the upload only after validation passes so users never pay for an upload they cancelled.

### 147. Save reconciliation must not clear unresolved background uploads before their Firestore patch finishes
- Symptom: a sleep photo could show `일부 업로드 실패`, then a second save would look successful, but the media still disappeared after refresh.
- Root cause: the immediate post-save reconciliation path called `persistSavedPreview` / `persistSavedExerciseBlock` even when the Storage upload was still pending. Those helpers cleared `_pendingUploads` and the file input before `runBackgroundMediaSyncJobs()` could resolve the upload result and patch Firestore.
- Lesson: When save and upload are decoupled, reconciliation helpers must preserve unresolved pending uploads. Only clear the pending entry and file input after a real Storage URL exists or the upload has conclusively failed.

### 148. Background media pipelines need an explicit in-slot intermediate state once the original file exists but the final thumbnail does not
- Symptom: even after the overall upload flow was improved, the user still had to ask why a photo/video slot could look unfinished after upload because the UI did not clearly distinguish `original uploaded, thumbnail still preparing`.
- Root cause: I focused on the floating/global upload status and backend timing, but the media slot itself did not explain the remaining step. For videos especially, a placeholder frame alone does not communicate whether the upload is still running or just the thumbnail is pending.
- Lesson: Whenever media saving has a post-upload thumbnail/finalization phase, show that phase directly inside the affected slot with a clear label like `썸네일 제작중`. Do not rely only on a global progress card or generic placeholder imagery to explain that intermediate state.

### 149. Do not rely on canvas extraction from persisted Firebase Storage videos for core preview UI
- Symptom: a saved strength video could suddenly fall back to the generic placeholder, and the console showed CORS errors against `firebasestorage.googleapis.com`.
- Root cause: I treated "saved video with no thumb URL yet" as something the client could always recover by drawing the remote video into a canvas. Firebase download URLs do not reliably allow that CORS path, so the fallback was not dependable.
- Lesson: For persisted video preview UI, never make cross-origin canvas extraction the primary recovery path. Prefer a stored thumb URL, a local extracted frame, or an actual `<video>` element fallback that can show the frame without requiring canvas access.

### 150. Multi-mode media previews must be overlaid in one frame, not appended as separate blocks
- Symptom: after adding a `<video>` fallback for saved exercise cards, the preview could render as two stacked surfaces instead of one media frame.
- Root cause: I added both `<img>` and `<video>` elements into the preview shell but left them in normal document flow. When visibility toggles were not enough to guarantee exclusive layout, the elements could stack vertically.
- Lesson: For previews that can switch between image and video renderers, define the shell as a fixed-ratio positioned frame and absolutely overlay each renderer inside it. Never rely on sequential block layout for mutually exclusive preview surfaces.

### 151. If a just-extracted media thumbnail matters after save, persist a client cache keyed by the final media URL
- Symptom: after removing the cross-origin canvas fallback, a saved exercise video could still lose its visible thumbnail and fall back to a black or generic preview even though the client had already extracted a usable local frame earlier in the session.
- Root cause: I treated `data-local-thumb` as purely DOM-local state. Once the card was rebuilt from saved data, that state was gone unless a remote `videoThumbUrl` had already arrived.
- Lesson: When an upload flow extracts a valuable local thumbnail before the remote thumb is finalized, cache it client-side against the eventual persisted media URL and consult that cache during later rehydration. Do not throw away user-visible preview assets just because the DOM was recreated.

### 152. “Original URL exists” is not the same as “media upload is fully settled”
- Symptom: a saved exercise video kept reopening without a thumbnail even after multiple UI fallback tweaks, because `videoThumbUrl` was never written back to Firestore.
- Root cause: the save flow treated `_pendingUploads.result.url` as if the whole media pipeline was complete. When the original upload had finished but `thumbPromise` was still running, we skipped background patch scheduling and cleared the pending entry too early.
- Lesson: In split upload pipelines, model “original done / thumbnail pending” as its own live state. Keep the pending entry, schedule the background patch, and only mark the media fully settled after the thumbnail promise has either produced a persisted thumb URL or definitively failed.

### 153. When old data is already missing a thumbnail, the UI should degrade gracefully instead of advertising work it is not doing
- Symptom: on refresh, an old exercise video with no persisted `videoThumbUrl` showed `썸네일 제작중`, then a live frame appeared seconds later, while the gallery share card rendered an ugly placeholder tile.
- Root cause: I mixed “actively generating a new thumb” with “showing a live video fallback because a thumb is absent.” Those are not the same user state, especially for records already saved in broken form.
- Lesson: If the app is merely falling back to a live video frame for an old thumb-less record, hide processing copy once the frame is visible and omit that media from thumbnail-first surfaces like share cards until a real preview asset exists.

### 154. Share-card media caches must be invalidated when late thumbnails arrive
- Symptom: the exercise tab or gallery feed could recover a strength-video thumbnail, but the gallery's “해빛 루틴” share card kept showing an older placeholder tile.
- Root cause: the share card prepared its own media payload and cached that result separately from the normal gallery media render path. Later local-thumb binding or background thumb patching updated the preview surfaces, but never invalidated the share-card cache.
- Lesson: When a late thumbnail changes the visual media set, invalidate every downstream cache that depends on it, not just the obvious on-screen preview. For Habitschool, that includes the prepared share-card media cache as well as the gallery feed item.

### 155. Share-card collectors must not drop videos before async thumbnail recovery gets a chance
- Symptom: the gallery feed could still show or recover a strength-video preview, but the “해빛 루틴” share card omitted or placeholdered the same video because it never attempted the later local-thumb recovery path.
- Root cause: `collectShareCardMedia()` only added strength videos when a synchronous thumb source (`localThumb` or `videoThumbUrl`) already existed. If the thumb lived only in slower persistent client cache, the share-card preparation stage never saw the video item at all.
- Lesson: For media that can recover thumbnails asynchronously, collect the media item from its stable original URL first, then resolve the preview asset in the async preparation phase. Do not require a synchronous preview source at collection time.

### 156. Browser-local thumbnail caches do not solve cross-device share-card previews
- Symptom: a strength-video tile could still show a placeholder in the desktop gallery share card even after we cached local thumbnails successfully on the uploading device.
- Root cause: the local thumbnail cache lived only in that specific browser profile. When the user uploaded on mobile and later inspected the share card on desktop, there was no local cached frame to reuse, and missing `videoThumbUrl` left the server callable with nothing image-like to return.
- Lesson: For share surfaces that must work across devices, client-only thumbnail caches are just an optimization. Always provide a server-visible fallback, either by persisting `videoThumbUrl` reliably or by generating a thumbnail from the stored video object when the share asset is requested.

### 157. List-first exercise restore paths must inherit matching legacy thumbnail fields during schema transition
- Symptom: the exercise tab and the gallery share-card preview could render a black video frame or placeholder even though the daily log still contained a valid legacy `strengthVideoThumbUrl`.
- Root cause: newer UI paths preferred `exercise.strengthList` and ignored the older `exercise.strengthVideoThumbUrl`. When save flows wrote a list item without `videoThumbUrl` but preserved the legacy fields, the renderers threw away an already saved thumbnail.
- Lesson: When a media schema evolves from single-item fields to list items, any list-first restore path must reconcile missing per-item thumbnails against matching legacy fields before falling back to live video rendering or placeholder assets.

### 158. Samsung Internet should use redirect auth when Google popup login behaves like a stranded extra tab
- Symptom: on first login in Samsung Internet, choosing a Google account could leave the user on the Google/Firebase auth surface or require a back action / second tap before the app felt signed in.
- Root cause: `signInWithPopup()` behaves more like a separate tab on Samsung Internet, so even with opener-side shell bridging the login can feel incomplete or require manual return. The app also lacked a persistent pending-login recovery path for when auth completed while the browser was switching focus.
- Lesson: For Samsung Internet, prefer `signInWithRedirect()` over popup auth. Pair it with redirect-result recovery and a short-lived pending-login marker so the app can resume the signed-in shell immediately when the browser returns.

### 159. Simple-mode guidance copy should keep only the action, not scaffolding around it
- Symptom: the first simple-profile guidance version still carried extra framing text like `여기서 시작하세요` and category labels, which made the top of the screen feel busier than the user wanted.
- Root cause: I optimized for explicit explanation instead of preserving the minimum action cue that the user actually asked for.
- Lesson: In simple-mode guidance, default to the shortest actionable phrase and use visual affordances like arrows for context. If the action already points at the target tabs, remove redundant heading and category labels.

### 160. Persistent install CTAs should be gated by browser context, not by mobile-only assumptions
- Symptom: after restoring the missing `installState.visible` gate, the `해빛스쿨 앱 설치` footer disappeared entirely on a normal desktop browser that was not installed.
- Root cause: `shouldShowInstallCta()` still hard-blocked all non-mobile user agents and also depended on stored installed-state hints, which contradicted the user’s expectation of a persistent install CTA surface.
- Lesson: For Habitschool’s bottom-bar install CTA, treat “browser vs installed standalone app” as the primary distinction. If the app is running in a normal browser and not localhost, keep the install CTA visible and let the action branch into native prompt or manual guidance as needed.

### 161. When a simple-mode guide is reduced to one line, emphasize it with size and centering
- Symptom: after shortening the simple-profile guidance to a single phrase, the message still felt too quiet because it kept the same small left-aligned treatment as a longer paragraph.
- Root cause: I simplified the copy but left the visual hierarchy tuned for multi-line explanatory text.
- Lesson: If a simple-mode guide is only one short action line, increase the type size and center it so the message feels intentional rather than leftover body copy.

### 162. Optional onchain enrichment on a core asset screen should be removable when it becomes the unstable part
- Symptom: the asset tab mixed a stable Firestore-backed HBT history with a slow/failing onchain callable, which produced 504/CORS-looking console noise and made the screen feel like basic information was missing.
- Root cause: I kept treating the onchain transfer lookup as mandatory enrichment even after the user decided the extra scan was not worth the instability. That left a secondary feature in the critical rendering path.
- Lesson: When a screen already has a stable primary data source, keep optional onchain enrichment behind a clean boundary. If that enrichment becomes the unstable piece and the user prefers stability, remove it cleanly instead of continuing to tune around it.

### 163. Deferred-upload tabs must not consume the transfer before the floating tracker starts
- Symptom: the strength-video bottom upload bar appeared only near the end, even though the actual upload had been running for a while.
- Root cause: I still awaited the original video upload URL in the save path before I queued the “background” job, so by the time the floating tracker started there was almost no transfer left to show.
- Lesson: If a tab is meant to behave like the app’s deferred-upload flows, do not block the save path on the original media URL first. Queue the background job while the transfer is still in flight so the tracker reflects real upload progress from the start.

### 164. Video upload completion should include deferred thumbnail patching
- Symptom: the UI could say the background upload was complete while a strength-video thumbnail was still missing or still being patched.
- Root cause: I ended the floating tracker after the primary media patch and treated late thumbnail persistence as an invisible afterthought.
- Lesson: For video media, keep the completion state and progress tracker open until deferred thumbnail patching settles. Otherwise the app declares success before the preview surface is actually done.

### 165. Exercise-tab media restore must reuse the same thumbnail recovery path as post-save patches
- Symptom: the gallery could show a usable strength-video thumbnail, but the exercise tab still rendered a blank/placeholder preview for the same saved record.
- Root cause: I let the exercise-tab initial restore keep a separate lighter-weight preview branch, while the stronger thumbnail recovery logic lived in `persistSavedExerciseBlock(...)`. The two surfaces drifted apart.
- Lesson: When a media surface already has a battle-tested post-save restore function, reuse it for initial data hydration too. Do not maintain a second, simpler restore path for the same media type.

### 166. Live video fallbacks should not hide the placeholder before the first frame is ready
- Symptom: a saved strength-video without a persisted thumbnail could appear blank in the exercise tab even though the fallback video source was valid.
- Root cause: `showStrengthPreviewVideo(...)` hid the placeholder image immediately and only then waited for video events, so any delay or browser-specific frame behavior produced an empty preview.
- Lesson: For video-preview fallbacks, keep the placeholder or prior image visible until the first renderable video frame is confirmed. Only swap surfaces after `loadeddata`/equivalent readiness proves the frame exists.

### 171. Android installed-app cold starts must keep a branded loading state until the browser shell is actually visible
- Symptom: after fixing the hard launch failure, tapping the installed APK could still feel broken because Chrome/TWA cold start spent several seconds on a blank white surface before the web app appeared.
- Root cause: I treated “browser launch requested” as equivalent to “the user now sees meaningful app UI.” In reality, Chrome first-run prompts and slow custom-tab startup can leave a long white gap after the native handoff.
- Lesson: For Habitschool’s Android shell, never hand users directly from the launcher into an unstyled browser cold-start gap. Keep a visible branded loading screen until the trusted surface is ready enough to take over, and pre-warm the custom-tab provider before launching.

### 172. Browser fallbacks must exclude the app's own verified-link package or they can loop back into the launcher
- Symptom: even after adding a visible loading shell, the installed Android app could still appear frozen on white because the timeout fallback reopened `com.habitschool.app/.HabitschoolLauncherActivity` instead of a real browser.
- Root cause: I fired a plain `ACTION_VIEW` intent for `https://habitschool.web.app/...` while the app itself had a verified-link intent filter for the same host. Android resolved the fallback back into the app, creating a self-loop.
- Lesson: If an Android shell claims the same web origin via app links, any “open in browser” fallback must explicitly resolve an external browser package and exclude the app package. Never assume a bare `ACTION_VIEW` on your own domain will escape the app.

### 173. Hosted APK links must never depend on ephemeral build-output paths
- Symptom: the shared `/install/android.apk` URL could suddenly return `page not found` after a web-only staging deploy, even though the link itself had not changed.
- Root cause: Firebase Hosting redirected the install URL straight to `android/app/build/outputs/apk/debug/app-debug.apk`, but temp worktree deploys did not always contain that untracked build artifact.
- Lesson: Serve APK downloads from a stable hosted path such as `install/android.apk`, and make deploy-time automation prepare that file before Hosting uploads. Do not expose raw local build-output paths as public install URLs.

### 174. Do not “fix” TWA launcher issues by routing the primary app entry into a normal browser tab
- Symptom: the installed Android app finally opened, but the top chrome became thick and the address bar was visible, which broke the expected app-like shell.
- Root cause: I treated the white-screen launcher problem as a reason to send `ACTION_MAIN + CATEGORY_LAUNCHER` straight into a normal browser surface. That changed the product surface from TWA to regular Chrome. On top of that, the timeout budget started before warmup and could still auto-open browser fallback too early.
- Lesson: For Habitschool’s launcher, keep the primary entry on the TWA path. If cold-start timing is slow, adjust the timeout budget and make launcher fallback manual inside the native loading UI instead of automatically replacing the shell with a normal browser tab.

### 175. Android TWA verification must include post-launch ANR/timeout observation, not just the first resumed activity
- Symptom: I reported the launcher fix as good after seeing `CustomTabActivity` become top resumed, but the user still hit `Chrome isn't responding` shortly afterward.
- Root cause: my verification window ended too early. A TWA flow can look correct for the first few seconds and still fail later when timeout policy or Chrome process state kicks in.
- Lesson: For Habitschool’s Android shell, do not stop at “TWA opened.” Force-stop app + Chrome, cold-start the launcher, then watch at least 25-30 seconds and inspect logcat for `TWA launch timed out`, `Opened browser surface`, `ANR`, or `Input dispatching timed out` before declaring the launcher stable.

### 176. Primary Android launcher startup must not block on Health Connect IPC
- Symptom: the installed Android app could stay on the branded loading screen and even hit an ANR before any web surface appeared.
- Root cause: `HabitschoolLauncherActivity` synchronously called `HealthConnectManager.hasRequiredPermissions()` via `runBlocking` on the main thread during cold start, putting Health Connect binder latency directly on the launcher critical path.
- Lesson: On cold start, the primary launcher may reuse only cheap cached Health Connect snapshot data. Do not synchronously query Health Connect permissions or records before handing off to the web surface.

### 177. If TWA handoff stalls, the launcher must auto-open an in-app fallback instead of waiting on the loading screen
- Symptom: even after removing some browser-loop issues, the Android launcher could still leave the user parked on the branded loading UI when trusted-surface handoff did not complete promptly.
- Root cause: the launcher depended on manual escape hatches or external browser fallback instead of opening a guaranteed in-app surface.
- Lesson: For Habitschool’s primary Android launcher, if trusted-surface launch stalls or throws, automatically open an in-app WebView fallback. Do not leave the user trapped on the native loading screen waiting for manual recovery.

### 178. Gallery first paint must never wait on secondary social data
- Symptom: after first login or immediately after an upload, the gallery tab could show hero UI plus endless skeleton cards until the user refreshed, and sometimes the next retry still waited behind the same stuck state.
- Root cause: `_loadGalleryDataInner()` started friendship loading in parallel but still awaited it before the first feed render. At the same time, the gallery loader had no stale in-flight reset, so a wedged `_galleryLoadingPromise` could block later reload attempts too.
- Lesson: For gallery/feed surfaces, treat friendship and similar social enrichments as optional follow-up data. Render the feed from cached/fetched logs first, rerender when enrichment arrives, and give the load gate its own stale-timeout recovery so one hung request cannot poison the next reload.
# 2026-04-11 (Mainnet Migration Economics)

### 60. Mainnet migration must preserve the live source-chain economics instead of resetting to constructor defaults
- Symptom: it is easy to assume a fresh mainnet deployment can start from the constructor default rate (`1P = 1 HBT`) and then migrate balances afterward.
- Root cause: deploy-time defaults and migration-time economics are different concerns. Users already earned balances under the live source-chain rate and policy, so resetting the destination chain changes effective value.
- Lesson: when planning a chain cutover, snapshot the live source-chain rate/policy first and preserve that economics during migration. Do not design migration math around fresh deploy defaults if users have already accrued balances under another live rate.

### 61. Mainnet cutover copy must follow the active chain config and onchain rate, not stale defaults
- Symptom: wallet and tokenomics surfaces can keep showing strings like `BSC ?뚯뒪?몃꽬`, `1:1`, or `100P = 100 HBT` even after the live addresses and `currentRate` changed.
- Root cause: default UI placeholders and docs were written for an earlier rollout stage and were not tied back to the active chain config or live onchain stats.
- Lesson: during chain cutover work, make wallet copy, explorer links, network badges, and tokenomics notes derive from the active chain config and current onchain rate where possible. Avoid hardcoding launch-era or testnet-era values into wallet defaults.

- 2026-04-18: 일부 사용자만 "화면은 보이는데 버튼/알림 탭이 전부 무반응"이면 브라우저 탓부터 하지 말고 자산 버전 정합성을 먼저 확인한다. 엔트리 스크립트만 `?v=`를 붙이고 내부 로컬 module import는 queryless로 두면, 배포가 누적될수록 특정 사용자 브라우저가 오래된 helper와 최신 entrypoint를 섞어 받아 `app.js` 전체가 import 단계에서 죽을 수 있다.
- 2026-04-18: PWA/service worker 앱에서 알림 클릭은 `navigate().focus()`만 믿지 않는다. 브라우저별 실패나 reject가 있어도 `clients.openWindow(destination)` fallback이 반드시 있어야 "알림 눌렀는데 아무 반응 없음"을 막을 수 있다.
- 2026-04-20: 사용자가 배포 전략만 접으려는 경우에는 관련 기능 코드를 바로 삭제하지 않는다. 특히 Play/APK/Health Connect처럼 정책이나 채널 때문에 잠시 비활성화하는 기능은 `feature flag`나 호스팅 차단으로 사용자 노출만 접고, 전략이 바뀌면 되살릴 수 있게 dormant 상태로 남긴다.
- 2026-04-20: 챌린지 정산은 `completedDays` 숫자만 믿고 끝내면 안 된다. 실패/성공 판정 직전에는 항상 `completedDates`를 dedupe해서 `completedDays`와 reconcile하고, `today === endDate`인 마지막 날은 오늘 기록을 먼저 반영한 뒤 정산해야 "화면상 100%인데 실패 정산" 같은 엇갈림을 막을 수 있다.
- 2026-04-20: 사용자가 옵션 이름/순서/동의 조건을 구체적으로 교정한 기획은 구현 전에 설정값으로 먼저 굳힌다. 특히 선택형 기능은 카탈로그 순서, 내부 `methodId`, 알림 기본값, 예외 동작을 코드 상수와 테스트에 함께 박아 두어야 뒤늦은 재해석을 막을 수 있다.
- 2026-04-20: 전역 `let` 상태를 참조하는 UI refresh 훅은 해당 상태 선언보다 앞에서 실행되면 TDZ 런타임 크래시가 난다. 초기화 순서가 있는 전역 상태(`_stepData` 같은 값)는 파일 상단 공용 영역에 먼저 선언하고, `window.* = async function` 형태로 바인딩되는 함수는 같은 파일 안에서도 직접 이름으로 호출하지 말고 `window.fn?.()`로만 호출해 초기화 순서 회귀를 막는다.
- 2026-04-20: 거대한 브라우저 모듈에서는 일부 전역 상태를 앞당기는 것만으로 초기화 순서 회귀가 끝나지 않을 수 있다. 특히 `auth.js` 같은 외부 모듈이 평가 도중 `openTab()`이나 `window.applyDietProgramUserData()`를 먼저 호출할 수 있으면, 늦게 선언된 다른 `let/const` 상태(`_dashboardCache`, `galleryUserFilter` 등)가 연쇄 TDZ를 낸다. 이런 경우에는 부팅 큐(`_appBootReady`)를 두고 조기 호출을 모듈 평가 완료 후로 미뤄야 한다.
- 2026-04-20: 사용자가 "인라인 렌더링하기에 너무 큽니다"를 실제 문제로 보정하면 단순히 무시 가능한 뷰어 제한으로 넘기지 않는다. 진입 파일(`styles.css`, `js/app.js`, `functions/index.js`)은 얇게 유지하고, 코어 구현을 분리했다면 service worker 캐시와 소스 검사 테스트도 새 위임 구조를 따라가게 함께 고친다.
- 2026-04-21: 신규가입 일회성 보상은 `sessionStorage` 임시 플래그나 `result.additionalUserInfo` 같은 취약한 클라이언트 힌트 하나에만 기대지 않는다. 가입 판정은 Firestore의 최초 사용자 문서 생성 여부 같은 영속 상태로도 보강하고, 이미 `onboardingComplete`만 찍히고 보상이 비어 있는 최근 가입자는 다음 로그인 때 자동 복구 경로를 둬야 대량 누락을 막을 수 있다.
- 2026-04-21: 호흡/명상 UI의 단계 표현은 렌더 시 문자열 추론으로 맞추지 않는다. `들이쉼/멈춤/내쉼`, 단계 초, 시각 상태(`inhale/hold/exhale`) 같은 표시는 `js/meditation-guide.js` 메타데이터에 함께 정의하고, UI와 사운드는 그 구조를 그대로 읽게 해야 후속 카피 수정과 애니메이션 변경이 함께 맞물린다.
- 2026-04-21: 초 단위로 진행되는 애니메이션 UI는 `setInterval` 렌더마다 DOM을 통째로 다시 그리면 안 된다. 호흡 단계 같은 진행 UI는 단계 구조가 바뀔 때만 마크업을 만들고, 매초 렌더에서는 활성 상태만 갱신해야 `4초 들이쉼/6초 내쉼`처럼 긴 애니메이션이 매초 리셋되지 않는다.
- 2026-04-21: DOM 재사용만으로는 실제 시간 기반 호흡 애니메이션이 충분하지 않을 수 있다. `들이쉼/내쉼`처럼 단계 길이가 중요한 UI는 키프레임 모양으로 흉내내지 말고, 현재 단계 진행률을 계산해 `fill` 값을 직접 갱신하고 그 사이만 CSS transition으로 보간해야 사용자 체감이 단계 초와 맞는다.
- 2026-04-21: 같은 `멈춤`이라도 의미가 다르면 시각 상태를 나눠야 한다. 4-7-8의 멈춤, 박스호흡의 꽉 찬 멈춤/다 빠진 멈춤처럼 UX 차이가 있는 경우에는 라벨 하나로 뭉개지 말고 `hold-full`, `hold-empty` 같은 별도 메타 값으로 분기해 렌더링과 사운드가 정확히 따라가게 한다.
- 2026-04-21: 명상 보조 영상처럼 사용자 선택이 있는 임베드는 정적 `iframe` 하나로 끝내지 않는다. 선택칩, 현재 선택 링크, autoplay URL, fullscreen 종료 복구까지 한 세트로 묶고, 마음챙김이 아닐 때는 autoplay를 꺼서 다른 명상 흐름에 영상 상태가 새지 않게 해야 한다.
- 2026-04-21: 사용자에게 여러 영상 선택지를 준다면 재생목록 하나의 `index`만 바꾸는 방식으로 때우지 않는다. 브라우저/임베드 캐시에 따라 같은 영상처럼 보일 수 있으니, 선택지마다 서로 다른 고정 `videoId`를 두고 기본 iframe src와 열기 링크도 같은 소스를 가리키게 맞춘다.
- 2026-04-21: 영상 선택칩은 기술적으로만 서로 다른 소스를 연결해 두지 말고, 실제 영상 분위기와 사용자 노출 이름이 맞는지 마지막에 한 번 더 대조한다. 특히 명상/휴식 콘텐츠는 라벨이 분위기를 설명하는 역할을 하므로 소스 교체 뒤에는 칩 이름도 같이 재점검해야 한다.
- 2026-04-21: 카드 안 보조 미디어는 이미 본문 카드가 충분히 크면 별도 헤더 박스를 또 씌우지 않는다. 마음챙김처럼 카드 하나 안에서 끝나는 경험은 선택칩과 플레이어만 남기고, 중복 제목/외부 링크는 기본에서 빼서 흐름을 단순하게 유지한다.
- 2026-04-21: `hidden` 속성으로 토글하는 UI에 클래스 `display: grid/flex/block`를 주면 author CSS가 `hidden`을 덮을 수 있다. 마음챙김 영상처럼 조건부 섹션은 `[hidden] { display:none !important; }`를 같이 두거나 inline style로 제어해서 "조건은 맞는데 계속 보이는" 회귀를 막는다.
- 2026-04-21: CSS transition이 걸린 fill UI는 새 단계 시작값을 그대로 `setProperty`하면 이전 상태에서 새 시작값까지도 애니메이션돼 보일 수 있다. 호흡 단계처럼 `들이쉼/내쉼` 시작 모양이 중요한 UI는 단계 시작 시 transition을 잠깐 `0s`로 끄고 시작 fill을 먼저 적용한 뒤, 다음 프레임에만 실제 목표 fill로 보간해야 역방향 튐을 막을 수 있다.
- 2026-04-21: YouTube 임베드는 iframe만 허용해도 콘솔이 조용해지지 않을 수 있다. 플레이어/미리보기 이미지가 `i.ytimg.com`에서 내려오므로, 영상 UI를 넣을 때는 `frame-src`뿐 아니라 `img-src`에 `https://*.ytimg.com`까지 함께 넣어 CSP 잡음을 막는다.
- 2026-04-23: 한국 규제 리스크가 있는 보상 설계는 온체인 토큰과 기프티콘 교환을 초기에 바로 결합하지 않는다. 사용자가 포인트 기반 교환으로 방향을 교정하면 보상몰 결제 자산을 오프체인 포인트로 먼저 분리하고, 온체인 HBT는 별도 자산 흐름으로 유지하는 구조를 우선 적용한다.
- 2026-04-26: 사용자가 보상 교환 비율을 다시 교정하면 현재 출시 상품 가격만 바꾸고 끝내지 않는다. `pointCost`, seed JSON, env 안내문, 테스트 기대값, 미래 후보 상품의 placeholder 가격까지 같은 경제 정책 축에서 함께 갱신해야 다음 승인/배포 단계에서 숫자가 엇갈리지 않는다.
- 2026-04-27: 이 워크스페이스에서 사용자가 `스테이징`이라고만 말하면 추가 확인 질문으로 멈추지 말고, 현재 `main`을 기준으로 스테이징 푸시와 Firebase staging 배포까지 한 번에 진행한다. 별도 확인은 사용자가 배포를 보류하거나 범위를 제한할 때만 한다.
- 2026-04-27: 보상몰에서 `최소 교환 포인트`와 `일/주/월 교환 한도`는 절대 같은 fallback 축으로 묶지 않는다. 최소값을 500P로 낮출 때 한도도 함께 500P로 붕괴하면 2000P 상품이 전부 막히므로, 한도는 별도 launch default와 env 값을 기준으로 계산하고 테스트로 분리해 둔다.
- 2026-04-27: 사용자가 브랜드/상품 이미지를 "실제 원본으로" 교정하면 생성 SVG나 임의 일러스트로 타협하지 않는다. 제공사 상품 이미지나 공식 사이트 로고처럼 출처가 분명한 자산으로 바로 교체하고, 원격 자산을 쓰면 CSP 허용 도메인과 seed 데이터까지 함께 맞춘다.
- 2026-04-27: 사용자가 여러 공식 자산 중 특정 로고 파일을 직접 골라주면, 이전에 고른 "공식 로고 후보"를 유지하지 말고 그 정확한 파일을 앱 자산으로 반영한다. 특히 브랜드 마크는 URL 출처보다 사용자가 승인한 시각 버전을 우선한다.
- 2026-04-27: 보상몰처럼 모바일 밀도가 높은 화면은 마케팅성 가이드 문구를 계속 쌓지 않는다. 사용자가 "줄이고 한 줄로" 교정하면 상단 카피, 가격 정보, 보관함 안내를 핵심 상태만 남기는 방향으로 압축하고, 클릭 가능한 바코드/삭제 같은 실제 행동을 먼저 드러낸다.
- 2026-04-27: mock 쿠폰 만료일을 고정 30일로 두지 않는다. 현재 판매 중인 상품이 60일 등 다른 유효기간이면 카탈로그/상품 메타데이터에서 만료일을 계산해 mock, provider 응답 fallback, 화면 표기가 모두 같은 기준을 쓰게 한다.
- 2026-04-27: 쿠폰 보관함처럼 실제 사용 맥락이 강한 화면은 상품 식별 정보와 사용 행동을 분리하지 않는다. 사용자가 바코드만 보고 헷갈리면 상품 이미지도 함께 두고, mock 쿠폰은 `테스트` 표식과 `사용 완료` 같은 정리 액션을 바로 노출해 실쿠폰과 구분되게 한다.
- 2026-04-27: 관제탑 운영 버튼 이름은 내부 구현이 아니라 실제 운영 행동을 그대로 써야 한다. 공급사 재조회인데 `보관함 재확인`처럼 사용자 화면 기준으로 부르면 운영자가 오해하므로, admin 액션은 `쿠폰 재조회`, `공급사 재확인`처럼 외부 처리 의미가 드러나게 맞춘다.
- 2026-04-27: 관리자 도구에서는 자유 입력 사유 prompt를 기본으로 붙이지 않는다. 실제 분기 로직 없이 로그용 문자열만 남기는 경우에는 고정 reason key를 코드에서 넘기고, 운영자는 즉시 실행 가능한 버튼만 보게 해야 흐름이 덜 끊기고 실수도 줄어든다.
- 2026-04-27: 저장 후 거의 바뀌지 않는 사용자 정보는 입력창을 계속 펼쳐 두지 않는다. 연락처처럼 재사용되는 값은 기본을 접힌 보기 모드로 두고, 마스킹된 값과 `수정` 버튼만 보여줘야 모바일 화면 밀도가 유지된다.
- 2026-04-27: 모바일 쿠폰 보관함에서는 상품 이미지를 주인공처럼 크게 두지 않는다. 상품 썸네일은 바코드/PIN보다 한 단계 낮은 보조 식별 요소로 작게 제한하고, 바코드 확대는 카드형 팝업보다 넓은 가로형 전체화면으로 보여줘야 실제 스캔 맥락에 맞다.
- 2026-04-27: 모바일 스캔 UX에서 "가로모드로 보여달라"는 요청은 단순히 넓은 카드가 아니라 회전된 랜드스케이프 표현을 뜻할 수 있다. 바코드 확대는 필요한 경우 90도 회전한 가로형 프레임으로 보여주고, 상품 이미지는 줄이더라도 해빛 마켓 카드와 위계가 어긋나지 않게 같은 기준 크기를 유지한다.
- 2026-04-27: changelog는 구현자 설명보다 사용자 체감 변화가 먼저 드러나야 한다. 내부 용어, 운영 버튼 이름, 메타 정리 같은 내용은 줄이고 "무엇이 더 쉬워졌는지" 중심으로 짧게 쓴다.
- 2026-04-27: 이전에 우회했던 인증 전략을 다시 바꿀 때는 "같은 브라우저라도 일반 탭/설치 앱/인앱 브라우저" 맥락을 먼저 구분해 설명한다. 특히 삼성 인터넷 Google 로그인처럼 redirect와 popup 모두 이력이 있는 문제는 단순히 "다시 redirect"라고 말하지 말고, 어떤 실패 모드를 피하려는 변경인지와 예전 실패가 재발하지 않는 근거를 함께 제시해야 한다.
- 2026-04-27: 삼성 인터넷 PWA 설치처럼 브라우저가 `beforeinstallprompt`를 주지 않는 실기기 증상이 확인되면, 대기 시간을 늘리는 식으로 "원클릭 설치"를 약속하지 않는다. 네이티브 설치 프롬프트는 브라우저 이벤트가 있을 때만 호출 가능하므로, 지원되지 않는 브라우저는 메뉴 기반 안내나 Chrome 설치 경로처럼 실제 가능한 선택지를 명확히 제공해야 한다.
- 2026-04-27: Firestore 연결 불안정 상황에서 선택적 백그라운드 쿼리 timeout을 모두 `console.warn`으로 찍으면 실제 장애보다 콘솔이 더 심각해 보인다. 핵심 UI를 캐시/fallback으로 유지하는 의도된 timeout은 rate-limit된 `console.info`로 낮추고, Firestore WebChannel timeout은 long-polling 설정으로 먼저 완화한다.
- 2026-04-27: Firestore 재연결 중 SDK 내부 WebChannel 로그가 DevTools를 빨갛게 채우면 앱 로그 레벨만 낮추는 것으로 끝내지 않는다. production/staging에서는 Firestore SDK `setLogLevel('silent')`까지 적용하고, 선택적 지연 로그는 `info`로 내려 실제 기능 에러와 구분되게 한다.
- 2026-04-27: PC 2열 쿠폰 카드처럼 폭이 좁은 반복 카드에는 `교환 포인트`, `쿠폰 금액` 라벨을 값마다 다시 쓰지 않는다. 라벨은 접근성용 `aria-label`에 남기고 시각 UI는 `2,000P · 2,000원`처럼 짧게 표시해야 겹침을 막을 수 있다.
- 2026-04-27: FCM 푸시를 `/sw.js`로 명시 등록하더라도 Firebase Messaging 기본 경로인 `/firebase-messaging-sw.js` 404가 사용자 브라우저나 오래된 캐시에서 다시 보일 수 있다. 기본 경로 호환 wrapper를 배포하고 no-cache 헤더와 테스트에 포함해 DevTools script 404를 예방한다.
- 2026-04-27: 영상 업로드 실패를 사진 업로드 기준의 전체 시간 제한으로 판단하지 않는다. Firebase Storage resumable upload는 모바일 업링크에서 오래 걸릴 수 있으므로, 영상은 파일 크기 기반 hard timeout과 progress 기반 idle timeout을 분리하고, `{ url: null }` 결과를 완료 UI로 표시하지 않게 테스트로 막는다.
- 2026-04-27: 선택적 Firestore 쿼리에 timeout을 걸 때는 timeout 결과를 `0` 데이터처럼 렌더하지 않는다. 특히 자산 미니차트, 오늘 획득량, 채굴 구간 진행도처럼 숫자가 중요한 UI는 마지막 정상값을 유지하고 독립 retry/late refresh가 실제 응답으로 다시 그리게 해야 한다.
- 2026-04-28: Firestore 지연을 고칠 때는 한 화면의 timeout만 막고 끝내지 않는다. 헤더 포인트, 갤러리 첫 렌더, 챌린지 진행도처럼 같은 사용자 데이터에 의존하는 표면은 모두 "마지막 정상 캐시 먼저 표시 + 서버 응답 도착 후 보정" 원칙을 공유해야 한다. 특히 챌린지 진행도는 오늘 기록뿐 아니라 기간 내 모든 daily log를 기준으로 재계산해야 전날 65P 이상 달성분이 빠지지 않는다.
- 2026-04-28: 자산 탭에서 포인트/HBT 숫자만 캐시하고 지갑 주소, 미니차트, 거래기록을 후속 쿼리에 맡기면 모바일에서는 부분 로딩 화면이 오래 남는다. 자산 화면은 지갑 주소와 미니차트, 거래기록도 같은 캐시 우선 원칙을 적용하고, timeout 결과가 기존 거래기록 캐시를 빈 로딩 상태로 덮어쓰지 못하게 해야 한다.
- 2026-04-28: 버전 문자열처럼 단순 치환이라도 Korean UTF-8 파일에는 PowerShell `Set-Content` 기본값을 쓰지 않는다. 인코딩이 깨지면 테스트가 대량 실패하고 앱 코드도 파싱되지 않으므로, 버전 bump는 인코딩 보존 도구나 명시적 UTF-8 옵션으로 처리하고 즉시 HTML 무결성/번들 검증을 돌려야 한다.
- 2026-04-28: 친구 연결 완료처럼 한 번만 보여야 하는 토스트는 localStorage만 믿으면 캐시 삭제 뒤 다시 살아난다. `notifications` 문서 자체에 `clientSeenAt` 같은 서버 쪽 소비 마커를 남기고, 오래된 `friend_connected` 문서는 토스트 없이 소비 처리해야 같은 연결 안내가 로그인마다 반복되지 않는다.
- 2026-04-29: 사용자용 해빛 마켓은 공급사 카탈로그 전체가 아니라 운영자가 공개하기로 정한 상품 allowlist만 렌더링해야 한다. 비즈머니 잔액, 발급 한도, 운영 기준 미달 같은 관제 정보는 스냅샷에 있더라도 사용자 UI에 직접 노출하지 말고 관제탑 화면에서만 확인하게 한다.
- 2026-04-29: 실제 기프티쇼 쿠폰 발급 테스트는 PIN을 노트에 남기지 않더라도 `TR_ID`, 상품코드, 대상 환경, 연결할 사용자 문서 같은 복구 키는 보안 범위 안에서 반드시 저장해야 한다. 공급사 상세 조회가 `TR_ID` 필수인 경우 이 키를 잃으면 이미 발급된 실쿠폰을 앱 보관함에 안전하게 복원할 수 없다.
- 2026-04-29: 보상몰의 비즈머니 운영 하한선은 관제/충전 알림 기준이지 사용자 교환 차단 기준이 아니다. 사용자 교환은 실제 공급사 잔액이 해당 상품 매입가보다 부족한 경우에만 막아야 하며, 운영 하한선 미달 메시지를 사용자 버튼 상태에 섞지 않는다.
- 2026-04-29: 사용자 보상몰 발급 정책을 바꾸면 관제탑도 같은 기준으로 즉시 맞춘다. 관리자 화면에 남은 가스/운영 예산, 운영 하한선 차단 문구 같은 과거 HBT 설계 흔적이 실제 쿠폰 교환 판단을 흐리게 만들 수 있다.
- 2026-04-29: AI 분석처럼 업로드된 미디어 URL을 읽어서 후속 데이터를 만드는 흐름은 분석 결과만 저장하면 안 된다. 사용자가 별도 저장을 누르지 않아도 재방문 시 같은 사진이 보여야 하므로, 분석 성공 patch에 해당 미디어 URL을 함께 넣고 일반 저장에서도 빈 슬롯 값이 기존 URL을 덮어쓰지 못하게 한다.
- 2026-04-29: 관제탑 보상마켓 요약은 운영자가 지금 결정을 내리는 데 필요한 항목만 남긴다. 준비금, 실발급 상태, 공개 상품, 재확인 동선이면 충분하고, 피드 소스/정산 자산/HBT 연동/누적 마진 같은 배경 정보는 별도 운영 문서나 상세 로그로 분리해야 실발급 판단을 흐리지 않는다.
- 2026-04-29: 기프티쇼 쿠폰 만료일은 seeded 카탈로그의 `validityDays`보다 공급사 발급/상태조회 응답의 `validPrdEndDt`를 우선한다. 특히 `result[0].couponInfoList[0]`처럼 중첩된 응답을 놓치면 30일 실쿠폰이 60일 fallback으로 저장될 수 있으므로, `YYYYMMDDHHmmss`는 한국시간 만료시각으로 파싱해 저장한다.
- 2026-04-29: 쿠폰 보관함의 유효기간은 날짜만 보여주지 말고 한국시간 날짜 기준 남은 일수를 함께 보여준다. 실쿠폰은 만료일 오해가 곧 사용 실패로 이어질 수 있으므로 `까지` 같은 막연한 표현보다 `30일 남음`처럼 행동 판단에 바로 쓰이는 문구를 우선한다.
- 2026-04-29: 공급사 기준이 바뀐 쿠폰 유효기간은 보관함 만료일만 고치면 부족하다. 해빛 마켓 카드의 `stockLabel`, fallback catalog, seed JSON, Firestore `reward_catalog` 문서까지 같은 30일 기준으로 맞춰야 사용자가 교환 전/후에 서로 다른 기간을 보지 않는다.
- 2026-04-29: 기프티쇼 API 발급 상품은 웹 상세 페이지의 비슷한 상품명만 보고 60일/30일/15일을 추정하지 않는다. `goods` API 0101에서 실제 계정에 노출되는 `goodsCode`, `goodsNo`, `discountPrice`, `limitDay`, `goodsStateCd`를 확인한 뒤 allowlist와 매입가를 맞춘다. API 목록에 없는 15일 상품은 주문 코드로 쓰지 않는다.
- 2026-04-29: 사용자가 `본서버`라고만 말하면 별도 재확인 없이 본서버 배포 요청으로 처리한다. 이 프로젝트의 배포 shorthand는 `스테이징`과 `본서버` 모두 실행 명령이므로, 이미 검증/커밋/푸시가 준비된 상태라면 확인 질문으로 흐름을 끊지 않는다.
- 2026-04-30: Firebase Hosting `public`이 루트 `.`이면 `.git`, 로그, 테스트, 문서, 임시 산출물, 로컬 설정 파일을 명시적으로 ignore해야 한다. Hosting 배포 뒤에는 `.firebase/hosting..cache` 파일 수와 총 크기를 확인해 repo 내부 파일이 업로드되지 않았는지 검증하고, 과거 Hosting versions가 누적되어 무료 저장용량을 넘기지 않게 보관 정책에 따라 주기적으로 정리한다.
- 2026-05-01: 한글 깨짐을 고쳤다고 보고하기 전에는 브라우저에 보이는 문자열뿐 아니라 콘솔 로그와 CSS `content` 문자열까지 UTF-8 기준으로 스캔한다. PowerShell 출력은 자체 인코딩 때문에 거짓 양성/거짓 음성이 생길 수 있으므로 Node `readFileSync(..., 'utf8')` 기준 검사와 회귀 테스트를 함께 둔다.
- 2026-05-01: 친구/커뮤니티 보조 데이터처럼 없어도 핵심 UI가 돌아가는 Firestore 조회는 timeout fallback을 장애 경고처럼 반복 출력하지 않는다. 같은 화면에서 여러 카드가 같은 데이터를 필요로 하면 in-flight promise와 짧은 캐시로 묶고, 운영 환경에서는 선택 데이터 지연 로그를 숨겨 실제 에러와 구분한다.
- 2026-05-01: Firebase Auth popup 경고와 Firestore SDK 내부 assertion은 화면이 떠도 같은 급으로 취급하지 않는다. COOP `window.closed` 경고는 팝업 호환 헤더로 줄이고, Firestore `INTERNAL ASSERTION FAILED`는 transport 설정과 reconnect guard로 실제 데이터 갱신 불안정까지 함께 방어한다.
- 2026-05-01: Firestore 지연 루프는 로그만 숨기면 해결된 것이 아니다. 독립 백그라운드 조회(온체인 잔액, 토큰 통계)가 성공했다고 공용 자산 재시도 카운터를 지우면 사용자 문서 timeout 재시도가 계속 1회차로 되살아나므로, 재시도 해제는 핵심 사용자 문서가 실제로 도착했을 때만 한다. 타임아웃 UI도 무한 `잠시만 기다려주세요`가 아니라 캐시 유지/수동 재확인 상태로 빠져나오게 한다.
- 2026-05-01: 관제탑 기능이 새 컬렉션을 읽기 시작하면 Hosting 배포만으로는 부족하다. `reward_redemptions`처럼 보안 규칙이 필요한 운영 화면은 본서버 배포 때 `firestore:rules` 반영 여부를 함께 확인해야 하며, 화면에 `Missing or insufficient permissions`가 뜨면 코드보다 live rules 누락을 먼저 의심한다.
- 2026-05-01: 친구 챌린지 준비도처럼 월초와 직전 월 기록이 함께 필요한 기준은 캘린더 월 단위 쿼리나 timeout fallback에 기대지 않는다. 기준 날짜 목록을 직접 만들고 월 경계를 넘는 기록을 테스트로 고정하며, Firestore 확인이 지연된 상태를 `5일 부족` 같은 확정 실패로 캐시하지 않는다.
- 2026-05-01: 월초 자동 정산 보조 트리거는 암묵적인 전역 `Date` 변수에 기대지 않는다. KST 날짜 문자열에서 대상 월과 실행 가능일을 계산하는 작은 helper로 분리하고, `today.getUTCDate()`처럼 정의되지 않은 변수를 참조하지 않는 회귀 테스트를 둔다.
- 2026-05-02: 영상/사진 저장은 원본 저장, daily log patch, 갤러리 재조회, 썸네일 보강을 한 성공/실패 단위로 묶지 않는다. 원본과 daily log 본문이 저장됐으면 사용자에게 저장 실패를 띄우지 말고, 후속 갤러리/썸네일 반영은 캐시 업데이트와 재시도 큐로 분리해야 한다.
- 2026-05-02: 갤러리의 로그인 직후 Firestore 결과가 `metadata.fromCache`이면 내용이 있어도 전체 피드가 아니다. 내 문서만 들어 있는 캐시 스냅샷을 권위 결과로 저장하지 말고, 우선 보여준 뒤 서버/REST 재조회로 자동 보정해야 한다.
- 2026-05-18: Samsung Internet/Android video pickers can return a real video as a generic blob with empty or `application/octet-stream` MIME metadata. Do not treat that as "no file selected"; validate by picker context, extension, and known non-video exclusions, and make the upload path use video limits/timeouts/content type when the destination folder is `exercise_videos`.
- 2026-05-18: After a staging deploy, do not stop at checking version strings if the user still sees the same toast. Search the deployed source for the exact user-facing message and remove every active path. For Samsung Internet picker files, also account for `input.files` assignment failure by preserving the returned File separately.
- 2026-05-18: When repeated Samsung Internet picker fixes keep failing, stop adding more browser-specific picker branches. If the native file input path is the one users confirm works, make photos and videos share that path and remove `showOpenFilePicker()` from runtime media selection.
- 2026-05-21: 호흡 알림음 보정에서 사용자가 `peak limit`과 phase volume을 함께 지정하면 둘을 같은 값으로 뭉개지 않는다. soft 톤은 음성 안내 보조음으로 유지하고, non-soft phase volume은 요청값을 그대로 반영하되 최종 gain은 별도 peak cap으로 제한한다.
- 2026-05-21: 호흡 TTS 문구가 된소리처럼 들린다는 피드백이 오면 같은 짧은 명령형을 반복하지 말고 `숨을 ... 주세요`처럼 문장을 풀어 발음 안정성을 먼저 보정한다.
- 2026-05-22: 날짜 입력은 초기 렌더에서 오늘로 세팅해도 브라우저 새로고침/복원 과정에서 이전 값이 되살아날 수 있다. 오래 열린 PWA의 reload 흐름을 고칠 때는 `DOMContentLoaded`/`pageshow` 이후 한 번 더 KST 오늘 날짜로 보정하고, 필요하면 오늘 기록을 다시 로드한다.
- 2026-06-02: 사용자가 여러 소모임 참여를 허용하자고 한 경우, 중복 악용 방지는 가입 개수/승인 흐름으로 제어하고 보상 진행도는 사용자가 가입한 각 소모임 단위로 따로 오른다고 먼저 가정한다. “같은 날짜 최대 1회” 같은 전역 제한은 참여 선택지를 무의미하게 만들 수 있으므로 제품 의미를 확인한 뒤 적용한다.
- 2026-06-02: 대시보드 반복 카드에는 “탭 한 번으로”나 “기록을 남기면” 같은 사용법 설명을 기본 노출하지 않는다. 사용자가 이미 기능을 이해하는 운영형 화면에서는 진행도와 상태 숫자를 한 줄로 압축하고, 추천 정렬처럼 실제 선택 판단에 도움이 되는 신호를 우선한다.
- 2026-06-17: 챌린지 진행도는 저장을 실행한 현재 시간이 아니라 `daily_logs` 문서의 대상 날짜를 기준으로 반영해야 한다. 저장 UI가 이전 날짜를 선택할 수 있으면 후속 집계 함수에도 `selectedDateStr`와 방금 저장한 log 데이터를 넘겨, 다음날 올린 전날 기록이 포인트만 받고 챌린지에서는 빠지는 일을 막는다.
- 2026-06-17: 챌린지 시작/복구 서버 기록이 성공한 뒤 화면 새로고침이 실패해도 전체 시작을 실패로 뒤집지 않는다. `updateAssetDisplay(true)`는 별도 helper에서 catch하고 지연 재조회까지 예약해, 사용자가 앱을 닫았다 열어야만 챌린지가 보이는 상태를 만들지 않는다.
- 2026-06-17: 모바일/삼성 인터넷에서 여러 운동 영상을 고를 때 `input.files`만 믿으면 두 번째 picker 이후 첫 번째 파일 참조가 비거나, URL 없는 업로드 대기 항목이 새로고침 후 사라질 수 있다. 검증을 통과한 File은 별도 fallback에 보관하고, 서버에는 URL 없는 운동 항목을 쓰지 않더라도 오프라인 outbox merge 단계에서 pending 카드와 로컬 썸네일을 복원해야 한다.
- 2026-06-20: 백그라운드 미디어 저장은 Storage URL과 `daily_logs` 반영이 끝났다면 로컬 캐시·미리보기·공유카드 후처리 실패를 사용자용 업로드 실패로 승격하지 않는다. 예외가 발생하면 해당 URL이 서버 문서에 실제 존재하는지 재확인한 뒤 성공으로 정정해야 한다.
- 2026-06-20: 기프티쇼 같은 공급사 API는 HTTP 200 안에 `ERR0401` 같은 업무 오류를 담을 수 있으므로 응답 코드와 PIN/이미지를 함께 검증한다. 정적 `goodsCode`는 상품 개편 때 폐기될 수 있으니 발급 전에 0101 최신 카탈로그를 브랜드·상품명·금액으로 대조하고, 확인 실패 시 포인트 차감보다 상품 비활성화를 우선한다.
- 2026-06-22: 주간 스케줄 함수가 “변동 없음”을 저장하는 코드만 갖고 있어도 그 전에 Firestore 인덱스 오류가 나면 운영 이력은 통째로 비게 된다. 외부 조회 전에 `evaluating` 기록을 만들고 최상위 실패도 같은 주차 문서에 `error`로 남기며, 필요한 복합 인덱스와 인덱스 준비 중 fallback을 함께 둔다.
- 2026-06-22: 월요일 00:00 KST에 실행되는 주간 작업의 주차 키를 UTC 일요일 기준으로 계산하면 주차가 틀어진다. KST 달력 날짜를 먼저 만든 뒤 표준 ISO week-year 알고리즘으로 주차를 계산하고 연말 경계까지 테스트한다.
- 2026-06-22: 관제탑의 같은 탭에 여러 운영 테이블이 있으면 검색·직접 페이지 이동을 한 표에만 붙여 끝내지 않는다. 동일한 데이터 탐색 요구가 있는 회원 자산, HBT 거래, 포인트 지급 내역에 공통 필터·페이지 계산을 적용해 운영 동선을 일관되게 만든다.
- 2026-06-25: 해빛스쿨/Doctors0 영어 콘텐츠에서 의사 영문 표기는 사용자가 확인한 `CHOI SUKJAE`를 기준으로 한다. 기존 산출물에 `CHOI SEOKJAE` 같은 다른 로마자 표기가 보이면 새 카피나 페이지에 재사용하기 전에 `CHOI SUKJAE`로 정규화 대상으로 표시한다.
- 2026-06-25: 영어 `/en` 화면은 정적 DOM만 번역해서 끝내지 않는다. MutationObserver 이후에도 동적 렌더링 함수가 버튼, 상태, 완료 라벨, 시간 단위를 한글로 다시 쓰는지 확인하고, 스크린샷 기준 visible text와 aria-label까지 함께 검증한다.
- 2026-06-28: 챌린지 보상 수령처럼 서버 mutation이 성공한 뒤 `users` 문서 재조회가 늦어질 수 있는 화면은 제목/설명만 남은 빈 카드로 두지 않는다. 완료/수령 후에는 공용 서버 우선 refresh와 지연 재확인을 쓰고, 사용자 문서가 timeout되면 안전한 "확인 중" 상태를 렌더해 캐시 숫자와 챌린지 본문이 서로 어긋나 보이지 않게 한다.
- 2026-07-12: 개인정보 경계를 강화할 때 앱의 핵심 콘텐츠까지 통째로 제거하지 않는다. 식단 AI 분석처럼 사용자가 공유하기로 한 미디어에 붙는 핵심 결과는 서버가 표시용 필드만 allowlist로 재구성하고, 공유 사진이 있는 슬롯에만 연결해 원문·해시·알 수 없는 필드는 계속 차단한다.
- 2026-07-12: 전체 루틴 목표와 카테고리 최대점수는 다른 완료 기준이다. 합계 65P로 풀 루틴을 달성했다면 각 카드의 실제 점수 배지는 유지하되 모든 루틴 카드를 완료 색으로 보여 주고, 64P 경계를 회귀 테스트로 함께 고정한다.
- 2026-07-12: 첫 저장 결과처럼 한 번만 뜨는 화면에도 가입 선물이나 알림 권한 제안을 자동으로 쌓지 않는다. 기존 회원 노출 여부와 1회 마커를 먼저 확인하고, 사용자가 다음 행동을 고르는 핵심 CTA만 남겨 staging 실기기에서 문구와 밀도를 검증한다.
- 2026-07-12: 자산 탭을 단기 쿠폰 전환 중심으로 단순화할 때 HBT 잔액과 전환까지 `고급 기능`으로 접지 않는다. 포인트 쿠폰과 HBT 보유는 서로 다른 핵심 가치이므로 두 잔액·활성 체인·전환 동선은 상단에 유지하고, 챌린지·채굴 정보·지갑 기술 세부만 점진적으로 공개한다.
- 2026-07-12: HBT 전환을 눈에 띄게 복구할 때는 화면만 열어 두지 말고 지갑이 없는 신규 회원의 실제 전환 경로도 함께 검증한다. 기존/외부 지갑을 먼저 복원하고, 신뢰할 수 있는 서버 문서에서 지갑 부재를 재확인한 뒤 Firestore transaction의 compare-and-set으로 한 지갑만 생성해야 한다. 단일 탭 Promise만으로는 여러 탭·기기의 동시 생성을 막을 수 없으며, 전환 callable 전에도 최종 지갑 준비 완료를 확인한다.
- 2026-07-12: 클라이언트와 Cloud Function 사이의 쓰기 계약을 바꾼 릴리스는 Hosting만 먼저 본서버에 배포하지 않는다. `awardedPoints`처럼 클라이언트 쓰기를 제거하고 서버 원장으로 넘기는 변경은 Functions·Firestore/Storage rules까지 하나의 호환 단위로 배포하고, 배포 직후 실제 트리거 로그와 서버 확정값을 확인해야 한다. 낙관 계산값은 서버 ACK·정산 전에는 확정 포인트나 완료 상태로 영구 캐시하지 않는다.

## 2026-07-13 점수 낙관 UI와 관제탑 조회 교훈

- 클라이언트와 서버는 같은 포인트 규칙을 사용하되, 보안 강화를 이유로 확인되지 않은 제품 규칙을 임의로 축소하지 않는다. 해빛스쿨에서는 사용자가 입력한 8,000보 자체가 유산소 1회이며 캡처는 필수 조건이 아니다. 사진 1장과 8,000보가 함께 있으면 15P가 되어야 한다.
- 로컬 미디어 미리보기 보존과 서버 확정 점수 hydration은 분리한다. 미디어 DOM을 건너뛰더라도 확정 `awardedPoints`는 항상 화면을 덮어써야 한다.
- 관리자 첫 화면에서 큰 Firestore 컬렉션을 브라우저가 여러 차례 직접 스캔하지 않는다. 관리자 권한을 확인하는 서버 집계 호출로 최소 결과만 반환하고, fallback 조회가 필요하면 모든 독립 쿼리를 동시에 시작해 timeout 워터폴을 막는다.
- 포인트 정책을 변경하면 새 코드만 맞추고 끝내지 않는다. 정산 정책 버전을 올려 기존 완료 문서가 다음 쓰기에서 재평가되게 하고, 이미 누적된 불변 원장에는 차액만 추가되는 경로를 경계값과 함께 검증한다.

## 2026-07-14 관제탑 서버 스냅샷 크기 교훈

- 선택적 숫자 override에서 `Number(null)`은 `0`이 되므로, nullish 기본값을 유효한 숫자처럼 검사하면 실제 행이 있어도 집계 크기가 0으로 보인다. 숫자 변환 전에 `null`/`undefined` 존재 여부를 분리하고, override가 없으면 실제 배열 길이를 사용한다.
- 서버가 반환한 관리자 요약을 Firestore 스냅샷 모양으로 어댑트할 때는 `forEach()` 데이터뿐 아니라 `size`도 같은 원본을 가리키는지 회귀 테스트한다. TOP 목록과 총계 카드가 서로 다른 값을 보여도 서버 데이터 손실로 단정하지 않는다.

## 2026-07-16 풀 루틴 배지 교훈

- 달성 기준과 표시 점수는 분리한다. 풀 루틴 완료 기준은 65P로 유지하되, 기준을 넘겨 75P를 얻었다면 완료 배지에도 실제 합계 75P를 표시해야 추가 기록의 성취감이 사라지지 않는다.
- 완료 색상만 실제 합계에 맞추고 숫자를 기준값으로 고정하지 않는다. 64P, 65P, 기준 초과 점수를 함께 테스트해 판정과 표시가 각각 올바른지 확인한다.

## 2026-07-17 공급사 성공 후 쿠폰 저장 실패 교훈

- 공급사 날짜 필드는 ISO 문자열만 온다고 가정하지 않는다. 10자리 epoch seconds, 13자리 epoch milliseconds, 공급사 전용 8/14자리 날짜를 먼저 정규화하고 Firestore의 1~9999년 범위를 검증한 값만 Timestamp로 쓴다.
- 쿠폰 주문은 공급사 성공과 앱 저장 성공을 한 결과로 취급하지 않는다. 최종 저장이 실패해도 같은 거래 ID 상태조회로 복구하고, 미해결 같은 상품 주문이 새 거래 ID로 다시 발급되지 않게 막는다.
- 재발송은 신규 주문의 대체물이 아니다. 기존 거래 ID와 저장된 연락처만 사용하고 본인 확인, 서버 트랜잭션 선점, 쿨다운·일일 제한, 감사 원장을 함께 적용한다.
- 관제 화면의 발급 이력은 전체 회원·기록 스캔에 종속시키지 않는다. 발급 문서에 저장된 사용자 라벨로 핵심 표를 먼저 렌더하고 준비금·가격·카탈로그는 독립 timeout으로 보강한다.

## 2026-07-18 쿠폰 표시와 재발송 상태 교훈

- 공급사 재발송 API의 성공 코드는 요청 접수 성공이지 단말 도달 완료가 아니다. `requestedAt`과 실제 `deliveredAt`을 분리하고, 배달 상태를 확인하지 못한 화면에서는 “발송 완료”라고 안내하지 않는다.
- HTTPS 앱에서 공급사가 HTTP 쿠폰 이미지 URL을 반환할 수 있다. PIN이 있으면 혼합 콘텐츠나 이미지 로드 실패를 깨진 이미지로 노출하지 말고 앱 내부 바코드로 즉시 대체한다.
- 공급사 유효기간 필드는 누락되거나 형식이 달라질 수 있다. 상품 카탈로그의 유효기간을 저장 시 fallback으로 쓰고, 기존 누락 기록은 발급일 기준으로 복원하되 화면에 상품 기준 추정값임을 표시한다.

## 2026-07-18 운동 영상 미리보기와 기존 쿠폰 복구 교훈

- 선택 직후 운동 영상은 업로드·썸네일 추출 완료를 기다리지 않는다. 대용량·다중 선택에서는 FIFO 순서 때문에 검은 플레이스홀더가 오래 남으므로 로컬 object URL의 실제 영상 프레임을 먼저 보여 주고, 카드 삭제·교체 시 URL을 반드시 revoke한다.
- 공급사 응답 파싱을 고친 것만으로 이미 공급사 성공·Firestore 미완료 상태에 남은 쿠폰은 회복되지 않는다. 외부 거래 ID가 있는 `pending_issue` 문서는 재주문이나 재차감 없이 상태 조회만 수행하는 소유자 전용 복구 경로를 함께 제공한다.
- 쿠폰 보관함의 기본 스냅샷을 공급사 조회에 묶지 않는다. 기존 보관함은 먼저 렌더하고 미해결 쿠폰만 백그라운드에서 순차 확인해, 공급사 지연이 전체 자산 탭 로딩 지연으로 번지지 않게 한다.

## 2026-07-18 저장 완료 후 운동 영상 썸네일 교훈

- 선택 직후 실제 영상이 보이는 것만으로 운동 영상 미리보기가 해결됐다고 판단하지 않는다. 저장 완료 렌더, 썸네일 지연 완료, 새로고침 복원까지 같은 영상 카드의 전체 생애주기를 검증한다.
- 브라우저가 이미 화면에 디코딩한 로컬 영상 프레임은 별도 숨은 video 디코더보다 신뢰도가 높다. 그 프레임을 축소 JPEG로 캡처해 썸네일 업로드에 재사용하고, 영구 썸네일이 준비되기 전에는 정상 로컬 프레임을 검은 fallback으로 교체하지 않는다.
- 상태의 정확성을 설명하는 보조 문구라도 모바일 한 줄 정보를 깨뜨리면 핵심값 인지가 나빠질 수 있다. 쿠폰 유효기간처럼 값 자체가 충분한 경우 추정 근거 문구는 화면 제목에서 빼고 운영 데이터에만 유지한다.

## 2026-07-19 기존 주간 미션 중심 건강 실천 연결 교훈

- 목표 실행 흐름을 개선할 때는 별도 목표 모델보다 현재 저장 기준을 먼저 정한다. 해빛스쿨에서는 `weeklyMissionData`를 기준으로 두고 `primaryHabit`은 첫 분류 선호, `selectedMissions`는 호환 읽기로만 제한해야 중복 기능을 만들지 않는다.
- 리포트 안내는 실제 조회·계산 범위보다 넓게 단정하지 않는다. 최신 30개 기록만 읽는 결과지에는 “지난 30일 선택 미션” 대신 “최근 기록의 실천”처럼 현재 데이터가 증명하는 범위만 표현한다.
- 제품 이벤트는 정의 여부보다 실제 의미가 발생한 성공 지점과 중복 방지가 중요하다. 기록 저장 뒤에만 판정하고, 허용된 버킷만 전송하며, 전송 성공 뒤에만 로컬 마커를 남겨 실패 시 재시도를 보존한다.

## 2026-07-19 Firebase Storage 영상 CORS 교훈

- Storage 보안 규칙과 버킷 CORS는 별도 설정이다. `firebase deploy --only storage`가 성공해도 Canvas로 원격 영상 프레임을 읽는 경로에는 버킷의 정확한 웹 출처 CORS가 필요하다.
- 동영상의 `206 Partial Content`는 정상 Range 응답일 수 있다. 상태 코드만 실패로 보지 말고 `Access-Control-Allow-Origin`, `Content-Range`, `Accept-Ranges`와 브라우저 콘솔을 함께 확인한다.
- 개발·staging 버킷에 와일드카드를 쓰지 않는다. 환경별 정확한 Hosting 출처와 읽기 메서드만 허용하고, 재현 가능한 JSON과 회귀 테스트를 저장소에 남긴다.

## 2026-07-19 CORS 복구 후 data URL CSP 교훈

- CORS 오류 하나를 해소한 뒤에는 원격 영상 로드만 보지 말고 프레임 추출, 로컬 캐시, 썸네일 업로드, 새로고침 복원까지 후속 파이프라인 전체를 확인한다.
- 브라우저가 이미 가진 data URL을 Blob으로 바꿀 때 `fetch(data:)`를 사용하면 CSP `connect-src`에 막힐 수 있다. Base64나 퍼센트 인코딩을 로컬에서 직접 해제해 Blob을 만든다.
- 이 오류를 숨기려고 `connect-src`에 `data:`를 추가하지 않는다. 보안 정책을 넓히기 전에 로컬 데이터에 불필요한 네트워크 API를 사용한 경로가 중복돼 있는지 모두 검색한다.

## 2026-07-20 분리 CSS와 관리자 기록 재사용 교훈

- CSS 파일을 분리할 때는 선택자뿐 아니라 파일 경계에 걸린 `@media` 시작·종료 괄호도 함께 옮긴다. 브라우저가 구문 오류를 조용히 복구하면 다음 정상 규칙까지 버릴 수 있으므로, 화면 증상만 보고 레이아웃을 재설계하지 말고 계산 스타일과 CSS 규칙 파싱 여부를 먼저 확인한다.
- 관리자 상세의 AI 결과는 새 분석을 호출하지 않고 개인 기록에 이미 저장된 결과의 허용 필드만 이스케이프해 보여 준다. 원문 JSON, 프롬프트, 해시, 알 수 없는 필드는 운영 화면에도 그대로 노출하지 않는다.
- 특정 회원의 최근 기록은 전체 최신 N건 캐시를 다시 필터링하지 않는다. 기존 인덱스를 사용한 회원·날짜 범위 쿼리로 읽어야 전체 사용량이 커져도 해당 회원 기록과 저장된 미디어가 누락되지 않는다.
- 관리자 미디어 확대는 표시할 때와 클릭할 때 Storage URL을 각각 검증하고, 영상까지 지원하면 허용 출처를 좁힌 `media-src` CSP를 함께 확인한다.

## 2026-07-22 주간 미션 기본값·삼성 선택기·A4 2-up 교훈

- 선택 화면의 기본값을 바꿀 때는 저장된 상태를 다시 렌더하는 분기와 신규 선택 상태를 분리한다. 이번 주 활성 `weeklyMissionData`는 그대로 두고 비활성 선택기의 체크 속성만 바꿔야 기존 미션과 난이도를 덮어쓰지 않는다.
- 웹/PWA의 `<input type="file">`는 Android 작업 선택에서 특정 앱이나 `파일` provider를 자동 선택할 수 없다. `accept`는 파일 형식, `capture`는 카메라 방향 힌트일 뿐이므로 네이티브 선택 경로를 우회하지 말고 선택 전에 보이는 기기별 안내를 제공한다.
- 화면 DOM을 그대로 인쇄하면 `body` flex 같은 화면 레이아웃과 긴 canvas가 페이지 분할에 개입한다. 인쇄 전용 DOM으로 격리하고 canvas는 이미지 스냅샷으로 복제하며, 실제 PDF의 페이지 수와 렌더 이미지를 함께 확인한다.
- 2-up 인쇄에서 콘텐츠 폭을 역비례로 넓혀 축소할 때 종횡비 기반 그래프와 히트맵은 물리적 높이가 줄지 않을 수 있다. 인쇄 전용 차트·셀 높이를 먼저 고정해야 실측 scale이 잘림을 실제로 해소한다.

## 2026-07-23 Android 30일 결과지 인쇄 수명주기 교훈

- Android/Samsung의 `afterprint`는 네이티브 인쇄 미리보기가 실제 DOM을 캡처한 뒤라는 보장이 없다. 이벤트에서 인쇄 전용 DOM과 상태 클래스를 즉시 제거하면 미리보기가 스크롤 중인 화면 모달을 뒤늦게 캡처해 상단 누락, 중복, 페이지 증가가 발생할 수 있다.
- 인쇄 전용 DOM은 화면에서는 숨긴 채 결과지 닫기 또는 다음 인쇄 준비처럼 사용자가 통제하는 시점에 정리한다. 인쇄 미리보기에 화면용 버튼이 보이면 축소 CSS보다 먼저 전용 DOM 수명주기가 끊겼는지 확인한다.
- 정적 인쇄 시트만 PDF로 검증해서는 화면 DOM으로 되돌아가는 회귀를 잡지 못한다. 화면용 원본 모달을 같은 문서에 함께 둔 검증 fixture로 A4 1페이지, 첫 면 헤더, 두 면의 단일 노출, 화면용 액션 미출력을 함께 확인한다.

## 2026-07-23 Staging 배포 승인 교훈

- 사용자가 `스테이징` 또는 `staging`이라고 명시하면 staging Hosting 및 Functions 배포의 최종 승인이다. 커밋·푸시가 필요하면 먼저 완료하되, 푸시 뒤 같은 승인을 반복해서 요청하지 말고 두 대상의 배포와 검증까지 이어서 완료한다.
- 이 단축 승인을 운영 서버나 Firestore·Storage 규칙·인덱스 배포로 확대하지 않는다.

## 2026-07-23 관제탑 권한·갤러리·쿠폰 증빙 교훈

- 관제탑 화면에서 다른 회원 문서를 직접 쓰기 전에 Firestore 규칙과 반드시 대조한다. 교차 사용자 쓰기는 관리자 callable에서 권한·입력 검증과 감사 기록을 함께 처리하고, 클라이언트 권한을 넓히지 않는다.
- 공급사 API 요청 접수, 문자 발송 확인, PIN 발행, 앱 PIN·이미지 보관은 서로 다른 증빙이다. 하나만 성공했다고 전체를 `발급 완료`로 표시하지 말고 상태와 안내 문구를 증빙별로 분리한다.
- 공급사 응답 필드는 이름만 보고 주문번호로 추정하지 않는다. 실제 운영 응답에서 `sendRstCd` 같은 결과 코드와 식별자를 구분하고, 경계 응답을 fixture로 고정한다.
- 모달을 닫을 때는 내부 포커스를 원래 트리거로 먼저 돌린 뒤 부모를 숨기거나 `aria-hidden`으로 전환한다. 보이는 기능이 정상이어도 접근성 경고는 포커스 순서 회귀의 신호다.
- 현재 저장소에 복구 코드가 있어도 운영 Functions revision에 배포됐다는 뜻은 아니다. 쿠폰 같은 외부 거래 흐름은 배포 함수 목록·revision·실패 로그까지 확인한 뒤 정상이라고 판단한다.

## 2026-07-23 운영 초기 데이터 재시도 교훈

- 여러 하위 조회가 하나의 화면을 채울 때 재시도 횟수는 누락 신호 개수가 아니라 실제 재요청 실행 횟수로 계산한다. 같은 로드에서 여러 누락이 발생하면 기존 2초 타이머를 유지하고 하나의 재요청으로 합쳐야 한다.
- 캐시 화면 렌더 성공과 권위 데이터 갱신 성공은 다르다. cache-only 화면을 표시한 뒤 예약한 최신 조회를 공통 렌더 완료 코드가 무조건 취소하면 앱 재진입 전까지 오래된 상태가 고착된다.
- 핵심 화면의 독립 데이터 소스는 하나의 캐시 조기 반환에 함께 묶지 않는다. 자산 기본값이 캐시에 있어도 마켓·쿠폰은 별도로 갱신하고, 실패한 소스만 2초 간격 최대 3회 재시도한다.

## 2026-07-31 안드로이드 아이콘 자산 교훈

- `<bitmap android:gravity="center">`는 비트맵 크기를 조정하지 않는다. 512px 아이콘을 108dp 어댑티브 전경으로 얹으면 캔버스를 넘쳐 가운데만 남고, `inset` 값을 아무리 바꿔도 표시 창만 좁아질 뿐 같은 증상이 반복된다. 스케일이 필요하면 `gravity="fill"`을 쓰고, 여백은 이미지 자체에 넣는다.
- 어댑티브 아이콘 전경은 108dp 중 바깥 18dp가 마스크에 잘릴 수 있다. 안전 영역 안에 있는지는 눈으로 보지 말고 PNG 알파의 바깥 띠가 비어 있는지 테스트로 고정한다.
- 앱 아이콘(배경·문구 포함 정사각형)과 런처 전경 레이어는 다른 자산이다. 하나를 돌려쓰지 말고 생성 스크립트(`icons/generate_app_icons.py`)로 각각 만든다.
- 웹푸시 `badge`(안드로이드 알림 작은 아이콘)는 알파 채널만 읽어 실루엣으로 그린다. 불투명 컬러 PNG를 주면 알림 줄에 흰 사각형만 보인다. 투명 배경 + 단색 실루엣 전용 이미지를 쓴다.
- 런처 아이콘 수정은 호스팅 배포로 반영되지 않는다. versionCode를 올린 새 AAB를 플레이 콘솔에 올려야 설치된 앱에 적용된다.

## 2026-08-06 공급사 유효기간 필드 오독 교훈

- 공급사가 `limitDay` 같은 "일수" 필드에 종료일(YYYYMMDD)을 넣어 보낼 수 있다. 8자리 값을 일수로 믿으면 만료일이 서기 5만 년으로 튀고 Firestore Timestamp 범위를 넘겨 발급 기록 커밋이 통째로 실패한다. 날짜 모양이면 잔여일로 환산하고, 일수 후보는 상식 범위로 클램프한다.
- 방어 함수가 fallback을 검증하지 않으면 방어가 아니다. `toSafeFirestoreDate`가 값만 검사하고 fallback을 그대로 통과시켜, 같은 오염값이 fallback 자리로 우회해 commit까지 내려갔다.
- 외부 발급이 성공한 뒤의 저장 실패는 사용자에게 "교환 오류"로 보이지만 실제로는 쿠폰이 이미 발급·발송된 상태다. 발급 호출 이후 코드는 어떤 예외도 기록을 잃지 않도록 취급하고, 갇힌 문서를 되살릴 경로를 함께 확보한다.
- 표시 기능이 안 보인다고 UI가 지워졌다고 단정하지 않는다. 이번 건은 렌더러가 멀쩡했고 저장된 데이터가 비어 있었다. 화면 문구가 어느 분기에서 나오는지부터 역추적하면 서버/클라이언트를 빨리 가른다.
- 공급사 상태조회(0201)가 성공 코드를 주면서도 PIN·이미지를 안 줄 수 있다. 값 없이 필드 이름만 로그로 남겨 두면 "공급사가 안 준 것"과 "우리가 못 읽은 것"을 다음 조회에서 바로 구분할 수 있다.
- mixed content 방어로 공급사 이미지를 차단할 때는 대체 경로를 함께 준비한다. PIN까지 비어 있으면 방어가 곧 기능 소실이 된다. 발급 시점에 Storage로 미러링해 HTTPS 사본을 쓰면 방어를 유지하면서 화면도 살릴 수 있다.

## 2026-08-06 느린 발급과 클라이언트 timeout 교훈

- Firebase callable의 클라이언트 기본 timeout은 70초다. 함수에 `timeoutSeconds: 180`을 줘도 클라이언트가 먼저 끊으면 `deadline-exceeded`가 뜨고, 실제로는 성공 중인 작업이 실패로 보인다. 서버 timeout을 늘릴 때는 `httpsCallable(fn, name, { timeout })`도 같이 맞춘다.
- 외부 API가 낀 흐름에서 준비 조회를 직렬 `await`로 늘어놓지 않는다. 서로 의존하지 않는 조회는 `Promise.all`로 묶는다. 이번 건은 가격·준비금·비즈머니·한도·공급사 카탈로그(최대 3000건) 5개가 직렬이라 콜드 스타트에서 75초가 나왔다.
- 모듈 레벨 캐시는 콜드 스타트마다 비어 있다. 15분 캐시가 있어도 첫 호출은 항상 전체 왕복을 낸다는 전제로 지연을 계산한다.
- 몇십 초 걸리는 작업은 진행 상태를 보여 주지 않으면 사용자가 실패로 읽고 같은 버튼을 반복해 누른다. 남은 시간을 표시하고 진행 중 버튼을 잠근다. 멱등 키가 있어 이중 결제는 막혔지만, 그건 방어지 UX가 아니다.

## 2026-08-20 스테이징 확인 없이 본서버에 올린 건

- **스테이징에 올린 것과 스테이징에서 확인받은 것은 다르다.** 스테이징 v326을 올리며 라이트 챌린지와 친구 알림 확인을 요청해 놓고, 확인 답이 오기 전에 "본서버"라는 말만 보고 배포했다. 확인 요청을 한 쪽이 나였으므로, 그 답이 오기 전까지는 배포 조건이 성립하지 않는다.
- 사용자가 "본서버"라고 말해도, **내가 아직 확인을 기다리고 있는 항목이 있으면 그건 확인 완료 신호가 아니다.** 무엇을 확인받았는지 먼저 되짚고, 안 받았으면 그 사실을 말한 뒤 기다린다.
- **본서버와 스테이징의 버전은 벌어진 채로 두지 않는다.** 스테이징이 앞서는 것은 검증 대기 중일 때뿐이고, 검증이 끝나면 곧바로 본서버를 같은 버전으로 맞춘다. 검증도 안 됐는데 벌어져 있으면 어느 쪽이 기준인지 알 수 없어진다.
- 배포 후에는 두 환경의 스탬프를 나란히 찍어 확인한다. 한쪽만 보면 `hosting,functions` 묶음에서 hosting이 빠지는 것 같은 누락을 놓친다(이번에 실제로 발생).

## 2026-08-21 쓰기 경로를 옮기고 집계를 안 옮긴 건

- **데이터의 쓰기 경로를 바꿀 때는 그 데이터를 읽는 곳을 전부 같이 옮긴다.** 리액션 UID 위조 취약점을 막으려고 쓰기를 `daily_logs.reactions` → `gallery_posts` 로 옮겼는데, 집계 세 곳은 계속 `daily_logs` 를 읽었다. 한 달 내내 화면의 리액션이 0으로 표시됐고(실제 494개) MVP 점수가 `days×10` 하나로 붕괴했다. 보안 수정은 성공했고 그 옆의 집계가 조용히 죽었다.
- **같은 식이 세 벌 복사돼 있으면 언젠가 갈라진다.** 점수 식이 지급·시간별 집계·아카이브에 각각 있었다. 셋을 한 모듈로 모으고, 다시 복사되는 것을 테스트로 막았다. 화면과 실제 지급이 다른 순위를 쓰는 건 버그가 아니라 사고다.
- **정렬 키가 하나면 동점은 무작위다.** `sort((a,b) => b.score - a.score)` 뿐이면 동점자 순서가 Firestore 스캔 순서를 따른다. 8월엔 210점 동점자가 6명이었고 5,000P가 그 순서로 나갈 뻔했다. 돈이 걸린 정렬에는 uid까지 내려가는 결정적 tie-break를 반드시 넣는다.
- **0은 "값이 없다"가 아니라 "읽는 곳이 틀렸다"의 신호일 수 있다.** 커뮤니티 통계의 댓글·리액션이 0으로 굳어 있었는데 아무도 이상하게 보지 않았다. 집계 지표가 정확히 0으로 오래 머물면 데이터가 아니라 쿼리를 의심한다.
- **지표가 포화됐다는 신고를 받으면 지표를 바꾸기 전에 그 값이 맞는지부터 잰다.** 이번엔 "1·2·3위 변별력이 없다"는 신고였고 기준 변경만 했으면 버그를 안은 채 새 식을 얹을 뻔했다.
- **설계를 바꾸자는 제안은 표본부터 잰다.** 주간 리스트를 공유·초대 기준으로 바꾸자는 안은 합리적이었지만, 회원 579명 중 초대 유입이 17명(2.9%)이고 8월 초대 성공이 0건이었다. 순위를 만들 사람이 없으면 가중치 논의는 의미가 없다. 랭킹 설계 문제가 아니라 유입 설계 문제였다.

## 2026-08-21 쿼터 429가 hosting 을 통째로 떨어뜨린 건

- **`--only hosting,functions` 는 원자적이지 않다.** 함수가 40개를 넘으면 `Per project mutation requests per minute per region` 쿼터(429)에 걸리고, 재시도로 함수는 결국 다 올라가지만 **hosting 은 배포되지 않은 채 명령이 끝난다.** 이번에 프로덕션이 v330 에 그대로 남아 있었다. 2026-08-20 에 같은 누락을 겪고 "스탬프를 나란히 찍어 확인한다"고 적어둔 덕에 잡았다.
- **배포 로그의 성공 줄을 세지 말고 결과를 직접 조회한다.** `+ Successful update operation` 이 수십 줄 흘러도 hosting 은 그 목록에 없다. `curl -s <url>/sw.js | grep habitschool-v` 로 프로덕션과 스테이징 스탬프를 나란히 찍는 게 유일하게 믿을 수 있는 확인이다.
- **함수가 많은 프로젝트는 `--only functions` 와 `--only hosting` 을 나눠 올리는 편이 낫다.** 묶으면 쿼터에 걸린 쪽이 안 걸린 쪽까지 끌고 내려간다.
- **`functions:list` 는 새 코드가 올라갔는지 알려주지 않는다.** 함수 이름과 런타임만 나온다. 배포 확인은 그 코드가 실제로 만들어내는 값으로 한다 — 이번엔 집계를 한 번 돌려 `totalReactions` 가 0에서 494로 바뀌는 것을 봤다.

## 2026-08-26 고친 것과 나간 것 — 네이티브 리소스 편

- **AAB를 올렸는지는 커밋 로그로 확인되지 않는다.** 7/31 에 런처 아이콘 crop 을 고치고
  versionCode 5 까지 올려 AAB 까지 빌드해 놓고 **업로드를 안 했다.** 트랙은 8/26 까지
  버전 4 에 머물렀고, "이 출시 버전을 설치한 사용자 비율 100%" 였으니 테스터 전원이
  한 달간 아이콘 깨진 빌드를 썼다. 8/5 리마인드 메일에는 이미 "다음 업데이트에
  반영됩니다"라고 적어 보낸 뒤였다.
- **호스팅 배포로 나가는 수정과 AAB 로만 나가는 수정을 섞어 세지 않는다.** 같은 기간의
  로그인·챌린지·업로드·갤러리 수정은 웹이라 이미 테스터에게 갔다. TWA 셸 안의
  리소스(런처 아이콘, 모노크롬 레이어)만 안 갔다. "다 고쳤다"가 "다 나갔다"로 읽히는
  지점이 정확히 여기다. `firestore.rules` 를 파일에만 고쳐 두었던 2026-08-15 건과 같은
  모양이다.
- **빌드 산출물 폴더에 오래된 파일이 남아 있으면 사고 자재가 된다.**
  `apk/release/app-release.apk` 는 4월 빌드(versionCode 2 / targetSdk 35)인데 최신
  AAB 옆에 그대로 놓여 있었다. 업로드 직전에 손에 잡히는 파일을 집으면 그대로 거부된다.
  올릴 파일은 매니페스트를 열어 versionCode·targetSdk 를 확인하고 집는다.
- **Play Console 경고 배너는 오류와 같은 모양으로 뜬다.** "버전에 문제가 있습니다"를
  펼치면 난독화 매핑 파일 없음(경고 1개)뿐이었다. `isMinifyEnabled = false` 인 프로젝트에
  없는 파일을 안 올렸다는 안내다. 배너 문구가 아니라 펼친 내용의 등급을 본다.
- **콘솔 알림은 해결돼도 지워지지 않는다.** 7/30 자 targetSdk 경고가 남아 있었지만
  트랙의 버전 4·5 는 이미 타겟 SDK 36 이었고, 개발자 인증도 3/13 에 등록 완료였다.
  알림을 보고 움직이기 전에 해당 화면에서 현재 값을 직접 확인한다.

## 2026-08-27 제보가 원인을 못 담아 온 건

- **에러 코드를 삼키면 제보는 "실패했대요"가 전부가 된다.** 식단 AI 분석이 "껐다 켜야
  된다"는 제보를 받았는데, 화면 문구가 고정된 한 문장이라 **토큰 만료·콜드스타트
  타임아웃·방금 올린 이미지를 서버가 못 읽음** 셋 중 무엇인지 가릴 수가 없었다. 셋 다
  "재시작하면 된다"와 맞는다. 코드를 토스트에 실어 보내면 다음 제보 한 건으로 갈린다.
  CLAUDE.md 에 이미 적어둔 원칙인데 같은 파일에서 네 번 반복되고 있었다.
- **증상 설명과 화면 문구가 다르면 문구부터 따라간다.** "저장 전에 눌러서 그런 것
  아니냐"는 그럴듯한 가설이었지만, 저장 전 경로에는 이미 별도 가드와 **다른 메시지**가
  있었다(`사진을 먼저 저장한 후 분석해주세요`). 제보 화면의 문구는 서버 호출까지 갔다가
  실패한 경로에서만 나온다. 가설대로 버튼을 비활성화했으면 엉뚱한 곳을 고칠 뻔했다.
- **`?v=` 버전을 올릴 때 `styles.css` 를 빼먹기 쉽다.** `*.js`/`*.html` 만 훑으면
  안 걸린다. CSS 안에 `@import url('./styles-base.css?v=336')` 가 일곱 줄 들어 있다.
  `tests/pwa-versioning.test.js` 가 잡아줬다 — 이런 테스트가 있는 이유다.
- **배포 직후 curl 확인은 자기 캐시에 속는다.** `--only hosting` 이 성공했는데 스탬프가
  옛 버전으로 찍혔다. 쿼리스트링(`?cb=$RANDOM`)을 붙이자 새 버전이 나왔다. 2026-08-21 에
  적어둔 "스탬프를 나란히 찍는다"에 **캐시 버스터를 붙인다**를 더한다.
- **소스 텍스트 테스트는 실행을 보장하지 않는다.** 새 테스트 9건이 통과했지만 그건
  문자열 검사였다. ESM 문법 오류였다면 앱 전체가 안 떴을 것이다. 스테이징에서 모듈을
  실제로 import 해 보고, 새 i18n 키가 키 이름 그대로 나오지 않는지까지 확인해야 끝이다.

## 2026-08-30 LE8 건강습관 점수 — 도구가 조용히 부순 것

- **Python `io.open(p,'w')` 는 윈도우에서 파일 전체의 줄바꿈을 LF→CRLF 로 바꾼다.**
  `styles-reports.css` 에 28줄을 더했을 뿐인데 `report-print-layout.test.js` 가 깨졌다.
  그 테스트는 `'@page {\n    size: A4 portrait;'` 처럼 **`\n` 을 박아 비교**하는데,
  내가 손대지 않은 줄까지 전부 `\r\n` 이 되어 있었다. `git diff` 는 CRLF 를 정규화해
  **"28줄 추가, 0줄 삭제"** 로만 보여줘서 진단이 늦어졌다. 텍스트 파일을 통째로 다시 쓸
  땐 바이너리 모드(`'rb'`/`'wb'`)로 읽고 쓰거나 `newline=''` 을 준다.
- **`git diff --numstat` 이 깨끗하다고 파일이 멀쩡한 건 아니다.** 줄바꿈·BOM 변화는
  git 정규화에 가려진다. 의심되면 `file -b <경로>` 로 실제 바이트를 본다.
- **`cat > 파일` 은 이미 있는 파일을 묻지 않고 지운다.** 미리보기 서버를 띄우려고
  `.claude/launch.json` 을 새로 썼는데, 거기엔 이미 Firebase Hosting·에뮬레이터·Vitest·
  Hardhat 설정 5개가 들어 있었다. 게다가 내가 필요했던 로컬 정적 서버는 그중
  `Firebase Hosting (로컬 서버)` 로 **이미 있었다**. 추적되는 설정 파일에 쓰기 전에
  먼저 읽는다. `git status` 에 `M`(수정)으로 뜨면 새로 만든 게 아니라 덮어쓴 것이다.
- **새 JS 모듈은 `sw.js` 프리캐시 목록에도 넣어야 한다.** 안 넣으면 오프라인에서만
  깨진다. `tests/pwa-offline-assets.test.js` 가 import 그래프를 따라가며 잡아줬다.
- **규칙 파일을 고치기 전에 정말 고쳐야 하는지 확인한다.** 계획서에는 `firestore.rules`
  화이트리스트에 `heightCm`·`smokingStatus` 를 추가하고 배포하라고 적었지만, 실제로는
  `healthProfile` 이 맵 통째로 허용돼 있고 하위 키 검증이 없었다(`sleepAnalysis` 도
  `is map` 뿐). **규칙 변경도 배포도 불필요했다.** CLAUDE.md 의 `consents` 사고 때문에
  규칙을 의심하는 건 옳지만, 의심의 결론은 "고친다"가 아니라 "읽어서 확인한다"이다.

## 2026-08-31 functions 배포가 hosting 을 삼킨다

- **`--only hosting,functions` 에서 functions 가 429(할당량)로 재시도에 들어가면
  hosting 이 통째로 누락된다.** 스테이징과 운영에서 각각 한 번씩, 두 번 다 재현됐다.
  배포 로그 끝은 `Successful update operation.` 으로 도배되고 `Deploy complete!` 도
  뜨는데, 정작 hosting 은 올라가지 않았다. **함수 성공 메시지가 hosting 성공을
  뜻하지 않는다.**
- **증상:** 배포 직후 `curl` 로 보면 스탬프가 이전 버전(v338)이고 새 JS 파일은 404.
  404 인데 본문이 21KB 로 돌아온다 — SPA 폴백 페이지다. HTTP 코드를 봐야 안다.
- **대응:** functions 가 들어가는 배포는 **hosting 을 따로 한 번 더 올린다.**
  `--only hosting` 단독 실행은 429 와 무관하게 잘 붙었다. 그리고 배포 뒤에는 항상
  캐시 버스터를 붙여 스탬프와 신규 파일 HTTP 코드를 확인한다.
- **로그를 `tail` 로만 보면 놓친다.** functions 가 수십 줄을 쏟아내 hosting 줄이
  밀려난다. `grep -E "hosting|cloud.firestore|Deploy complete"` 로 뽑아 본다.
- 2026-08-21 자 "스탬프를 나란히 찍는다", 2026-08-27 자 "캐시 버스터를 붙인다"에
  이어 같은 자리에서 세 번째다. 이제는 **배포 성공 여부를 로그가 아니라 curl 로
  판정한다**를 기본값으로 둔다.

## 2026-08-30 배포하고 스탬프를 안 맞춘 건

- **본서버만 올리고 스테이징을 두고 오면, 다음 검증이 낡은 코드를 상대로 이뤄진다.**
  v342 를 운영에만 배포하고 스테이징을 341 로 남겼다. 둘 다 각자는 정상으로 보이므로
  드러나지 않는다. 2026-08-20 에 "벌어진 채로 두지 않는다"고 적어둔 것은 스테이징이
  앞설 때 이야기였는데, **운영이 앞서는 쪽이 더 나쁘다** — 스테이징이 운영을 대변하지
  못하게 된다. 배포는 한쪽만 끝내고 손을 떼지 않는다.
- **버전 스탬프는 바이트가 바뀔 때 같이 바뀌어야만 믿을 수 있다.** 소모임 캐시 수정은
  `app-core.js` 만 건드렸고 그 사이 다른 작업이 버전을 341 로 올려둔 상태였다. 그대로
  배포했으면 운영과 스테이징이 **둘 다 "v341" 이라고 말하면서 다른 코드를 서빙**하고,
  `app-core.js?v=341` 을 이미 캐시한 클라이언트는 옛 파일을 계속 썼을 것이다.
  파일 하나만 고쳤어도 버전은 올린다.
- **저장소가 다른 세션과 동시에 움직일 수 있다.** 내가 338→339 로 올린 것이 341 로
  바뀌어 있었고, 만들지 않은 커밋과 문서가 들어와 있었다. `git add -A` 로 남의 변경을
  쓸어 담지 않았는지 커밋 직후 `git show --stat` 으로 파일 목록을 확인한다.

## 2026-09-02 배포한 코드가 브라우저에 도착하지 않은 건

- **`cleanUrls: true` 는 헤더 규칙을 무력화한다.** `admin.html` 은 `/admin` 으로
  서빙되는데, 헤더 `source` 는 **요청 경로**에 맞춰지므로 `**/*.html` 이 걸리지 않는다.
  규칙에 안 걸린 경로는 Hosting 기본값 `max-age=3600` 이 붙어 **한 시간 동안 낡은
  파일이 돈다.** `/admin` `/changelog` `/privacy` `/terms` `/tokenomics`
  `/community-history` `/en/privacy` `/en/terms` 여덟 곳이 그랬다.
- **증상이 코드가 아니라 배송 문제일 수 있다.** "관제탑 열면 계속 에러나" 를 코드에서
  찾았고 실제로 고칠 것도 있었지만, 배포 후에도 브라우저는 **한 시간 전 파일**을 돌리고
  있었다. `window.reloadMemberList` 가 방금 배포한 함수인데 `undefined` 였다.
  고친 것이 화면에 없으면 **먼저 서버 파일과 브라우저 파일이 같은지 본다**:
  `fetch(url).then(r=>r.text())` 로 받은 내용에 새 코드가 있는데 `window.<새함수>` 가
  없으면 캐시다.
- **캐시 헤더는 로그가 아니라 `curl -I` 로 판정한다.** 2026-08-2x 의 "배포 성공은
  curl 로 판정한다" 와 같은 자리다. 배포 후:
  `curl -sI https://habitschool.web.app/admin | grep -i cache-control`
- **비어 있는 화면은 이유를 말해야 한다.** 회원 607명인데 "총 0명" 이라고 적혀 있었다.
  불러오는 중 · 실패 · 진짜 0건은 서로 다른 상태인데 한 문장을 공유하면, 평범한 콜드
  스타트가 고장으로 읽힌다. 목록·표·카드를 그리는 코드는 **loading / ready / error 를
  구분해서 말한다.**
- **타임아웃은 읽기 방식을 바꾸면 같이 다시 잰다.** `ADMIN_DASHBOARD_CORE_TIMEOUT_MS`
  9초는 Firestore 직접 읽기 시절 값인데, 목록을 콜러블로 옮긴 뒤에도 그대로였다.
  콜드 스타트가 9초를 넘기면 빈 배열이 렌더링됐다. **읽는 경로를 바꾸면 그 경로에
  걸린 제한시간도 근거를 다시 확인한다.**
- **`firebase deploy` 는 활성 별칭으로 간다.** 운영 배포하려다 `--project` 없이 실행해
  staging 으로 나갔다. 운영은 항상 `--project prod` 를 명시한다.

## 2026-09-02 20초의 원인은 조회가 아니라 연결이었다

- **한 탭이 느리면 그 탭을 보고, 여러 탭이 느리면 공통 경로를 본다.** "회원 목록이
  20초" 로 시작해 회원 목록 코드를 팠지만, 보상마켓 콘솔이 답을 갖고 있었다 —
  Firestore 읽기 **4개가 동시에** 타임아웃했다. 한 쿼리가 느린 게 아니라 **그 페이지의
  첫 Firestore 연결**이 모든 타임아웃 예산보다 비쌌다. 증상이 여러 화면에 퍼져 있으면
  화면이 아니라 그 아래 공통 계층을 의심한다.
- **`experimentalAutoDetectLongPolling` 은 공짜가 아니다.** 연결마다 "WebChannel
  스트리밍이 되는가"를 알아보는 왕복을 한 번 더 쓴다. 같은 브라우저 실측:
  auto-detect 555·568ms / force long-polling 44·57ms / 옵션 없음 305·366ms.
  **이 앱은 `onSnapshot` 이 하나도 없다** — 전부 한 번짜리 읽기라 그 답이 아무 이득도
  주지 않는다. 콘솔의 Listen 채널 404 도 이 프로브가 남기던 것이다.
- **전송 설정을 바꾸기 전에 `onSnapshot` 사용처를 센다.** 리스너가 생기면 롱폴링
  고정은 반대로 비싸진다. 이 전제를 테스트로 못박아 뒀다(tests/firestore-transport).
- **이전 결정을 뒤집을 때는 그때의 이유를 찾아 읽는다.** `git log -S <옵션이름>` 으로
  8d59e89 를 찾아보니 되돌린 이유가 **콘솔 노이즈**였고 성능이 아니었다. 그 노이즈를
  막는 가드는 같은 커밋에서 들어와 지금도 있다. 이유를 모르고 뒤집으면 남이 이미
  치른 값을 다시 치른다. 코드 주석에 그 이력을 남겨 뒀다.
- **화면이 기다리는 것과 화면이 쓰는 것을 맞춰 본다.** 회원 목록은 `daily_logs` 500건
  조회를 기다렸는데, 그건 **공복혈당·혈압 두 칸에만** 쓰였다. 나머지는 전부 콜러블
  payload 에 있었다. 늦게 와도 되는 것 때문에 다 기다리게 하지 않는다 — 먼저 그리고
  나중에 채운다.
- **관문을 낮출지는 표본으로 정한다.** 운동 영상 500개: 중앙값 17.14MB · 6초 ·
  23.1Mbps, 4-8MB 구간 47개(9.4%). 8MB 관문이 그 47개를 판단조차 안 하고 버리고
  있었다. **막는 관문과 고르는 관문을 구분한다** — 앞 관문은 "열어 볼 값이 있는가"만
  보고, 판단은 길이를 아는 뒤 관문에 넘긴다.

## 2026-09-02 내가 만든 병목 — 측정을 잘못 골랐다

- **한 건씩 잰 지연으로 동시성 문제를 판단하지 않는다.** `experimentalForceLongPolling`
  을 고른 근거는 `auto-detect 555ms 대 force 44ms` 였다. 그 숫자는 맞았지만 **순차
  조회 한 건**을 잰 값이라, 실제로 벌어진 일(유휴 롱폴링 채널 7개가 동시에 24~30초씩
  매달려 브라우저의 호스트당 연결 수를 다 먹는 것)을 보여주지 못했다. 그 뒤에 나가는
  조회가 전부 줄을 섰고, 보상마켓 읽기 4개가 7초 타임아웃에 걸렸다.
  **동시에 열리는 것의 개수와 지속 시간**을 봐야 했다.
- **DevTools Network 를 Time 과 Size 두 번 정렬해 본다.** 콘솔은 "timed out" 이라고만
  말하지 무엇이 자리를 차지했는지 말하지 않는다. Time 정렬이 25초짜리 0.1kB 채널
  7개를 보여줬고, Size 정렬이 `getAdminMembers 432kB × 2` 를 보여줬다. 각각 다른
  버그였고 둘 다 콘솔에는 흔적이 없었다.
- **내 환경에서 빠르면 해결됐다고 보고하지 않는다.** 같은 PC에서도 자동화 탭과 사용자
  탭이 달랐다. "빠르게 나온다"를 네 번 보고했고 네 번 다 틀렸다. 두 번째로 어긋났을
  때 코드가 아니라 **환경 차이부터 좁혔어야** 했다. 좁히는 가장 빠른 수단은 사용자
  화면의 Network 기록이었고, 그건 내가 먼저 요청했어야 할 것이다.
- **실패가 화면에 안 보이면 진단이 시작되지 않는다.** `loadTab` 이 오류를 `console.error`
  로만 남겨서, 사용자는 "로딩 중..." 만 30초 보고 나는 원인을 못 봤다. 화면에 이유를
  적게 만든 그 배포 직후 `기록 데이터를(를) 9초 안에 받지 못했습니다` 한 줄이 나왔고
  거기서 진짜 원인이 풀렸다. **관측 가능성을 먼저 고치는 것이 지름길이다.**
- **되돌린 결정을 다시 뒤집을 때는 근거의 종류가 달라야 한다.** 5월(8d59e89)의 선택을
  뒤집으면서 나는 그때보다 나은 근거를 갖고 있다고 믿었지만, 실은 더 좁은 근거였다.
  이력을 읽는 것(`git log -S`)만으로는 부족하다 — **그 결정이 답하던 질문에 내 측정이
  답하는지**를 확인해야 한다.

## 2026-09-04 상태를 말하는 화면은 그 상태를 벗어날 길도 갖고 있어야 한다

이번 주에 같은 모양의 버그를 세 번 고쳤다. 증상은 다 달랐지만 구조가 하나였다.

| 화면이 말한 것 | 실제로 빠져 있던 것 |
|---|---|
| `총 0명` | 불러오는 중과 아무도 없음이 같은 문장이었다 |
| `로딩 중...` 30초 | 실패했는데 `console.error` 로만 남기고 화면은 그대로였다 |
| `정산 확인 중…` | 기다린다고 적어 두고, 그 확인을 **아무도 요청하지 않았다** |

- **문구를 쓸 때 "이게 사라지려면 무엇이 일어나야 하고, 그걸 누가 하는가"를 같이 적는다.**
  셋 다 화면은 상태를 정확히 표시했다. 거짓말이 아니라 **막다른 길**이었다.
  답이 "다른 어딘가에서 언젠가"면 그건 없는 것이다 — 챌린지 정산은 실제로
  `js/auth.js` 의 로그인 10초 뒤 타이머가 유일한 탈출구였고, 그래서 회원들은
  앱을 껐다 켜야 했다.
- **"한 번만 참인 조건"으로 요청을 걸지 않는다.** 챌린지 재계산은
  `if (!projection.changed) return;` 안에서만 나갔다. 로컬 추정이 **바뀌는 순간**에만
  참이므로 기회는 평생 한 번이고, 그 한 번을 놓치면(모듈 로드 전, 콜러블 실패,
  지연 중 탭 이동) 영원히 다시 시도하지 않는다. **변화가 아니라 불일치를 조건으로
  삼는다** — "추정과 저장된 상태가 어긋나 있으면 요청한다" 로 바꾸면 스스로 낫는다.
  중복은 이미 있던 60초 dedupe 가 막고, 서버가 상태를 넘기면 조건이 거짓이 되어
  저절로 멈춘다.
- **서버만 고치고 화면을 두고 오지 않는다.** `settleExpiredChallenges` 머리말에 이미
  같은 실패가 적혀 있었는데(2026-08), 다른 호출 지점에서 똑같이 반복했다.
  **한 곳에서 이런 실수를 고치면 같은 패턴을 다른 호출부에서도 찾아본다.**
  이번 주 `getData()` 건도 회원 목록에서 한 번 고치고 세 군데를 놓쳐 세 번에 나눠
  고쳤다.
- **관측 가능성을 먼저 고치면 나머지가 빨라진다.** 탭 실패를 화면에 적게 만든 배포
  직후 `기록 데이터를(를) 9초 안에 받지 못했습니다` 한 줄이 나왔고, 이틀 걸리던
  진단이 거기서 끝났다.

## 2026-09-07 새는 곳을 통 바닥에서 찾고 있던 건

- **"활성 8%"는 잔존 문제로 읽히지만, 어디서 새는지 말해 주지 않는다.** 8/31 외부
  홍보 전략은 "579명을 모아 48명이 남았다 … 새는 통을 먼저 막지 않으면 붓는 만큼
  손해"라고 적고 잔존 개선을 다음 순서로 뒀다. 실제로 재 보니 **608명 중 431명
  (70.9%)이 단 하루도 기록하지 않았다.** 통은 바닥이 아니라 **입구**에서 샜다.
- **분모를 갈라 보기 전까지는 유지력을 판단할 수 없다.** 한 번이라도 기록한 사람
  중에서는 29%(51/177)가, 3일까지 간 사람 중에서는 **62%(51/82)가 지금도 활성**이다.
  전체 대비 8%라는 한 숫자가 "제품이 사람을 못 잡는다"로 읽혔지만, 잡는 힘은
  멀쩡했고 시작을 안 할 뿐이었다. **비율을 볼 때 분모가 '가입자'인지 '써 본
  사람'인지를 먼저 적는다.**
- **기계가 안 도는 것과 돌릴 사람이 없는 것은 다르다.** 초대·공유 기계는 4~9월에
  걸쳐 완성돼 있는데 초대 유입이 2.8%였다. 원인을 기계에서 찾고 있었지만,
  공유 유도 시트가 열릴 수 있는(65P 달성) 회원이 최근 30일에 **6명**이었다.
  분모가 없는 전환율을 손보는 것은 일이 아니다. 2026-08-21 의 "순위를 만들 사람이
  없으면 가중치 논의는 의미가 없다"와 같은 실수를 다른 화면에서 반복할 뻔했다.
- **건수만 보면 편중이 안 보인다.** 9월 리액션 325개가 **4명**에게서 나왔다.
  8월에도 494개 중 356개가 한 사람이었다. **커뮤니티 지표는 건수와 고유 인원을
  항상 같이 적는다** — 건수만 보면 활발해 보인다.
- **교차 검증은 창을 맞춰서 본다.** 이 측정의 활성 51명과 관제탑의 29명은
  어긋난 것이 아니라 최근 30일 vs 달력 월이었다. 창이 같은 항목(9월 댓글 2개)은
  정확히 일치했다. **창이 같은 항목을 하나 이상 넣어 두면 스크립트가 틀렸는지
  창이 다른지를 즉시 가를 수 있다.**

## 2026-09-07 원인을 고치고 그 원인 때문에 좁혀둔 조건은 안 넓힌 건

- **회피책은 원인이 사라져도 저절로 풀리지 않는다.** 삼성 인터넷 일반 탭은
  2026-04-27 저녁부터 팝업 로그인을 썼다. 그날 아침 redirect 로 바꿨다가
  "구글에서 돌아오면 로그인 화면으로 튕긴다"는 회귀 때문에 `&& isStandalone` 을
  붙여 되돌린 것이다. 그 튕김의 진짜 원인(리디렉트 중간 상태를 서드파티
  authDomain 저장소에 맡기던 것)은 **2026-08-12 에 고쳤다**(94aebe9). 그런데
  그것 때문에 좁혀 둔 조건은 아무도 다시 넓히지 않았고, 그 뒤로도 설치하지 않은
  삼성 인터넷 사용자는 계속 팝업을 타고 구글 계정 화면이 Gmail 앱으로 넘어가
  메일함에서 로그인이 끝났다. **원인을 고치는 커밋에는 "이 때문에 우회했던
  곳"을 같이 찾아 되돌리는 일이 포함된다.**
- **되돌린 이력이 있는 조건은 그냥 다시 뒤집지 않는다.** 이 조건은 하루 만에
  popup → redirect → popup 으로 왕복했다. 양쪽 다 실제 실패가 있었기 때문이다.
  세 번째로 건드리기 전에 *되돌린 쪽의 이유가 아직 살아 있는지*부터 확인해야
  한다. 이번엔 그 이유가 8월에 제거돼 있었고, 전제(`/__/auth/handler` 가 우리
  도메인에서 462바이트 진짜 핸들러로 서빙되는지)를 curl 로 직접 찍어 확인한 뒤에
  넓혔다.
- **가입 화면 앞에서 잃은 사람은 어떤 지표에도 안 잡힌다.** 로그인을 못 끝내면
  `users` 문서가 아예 안 생긴다. 그래서 이 손실은 회원 608명 기준의 퍼널
  어디에도 나타나지 않고, 코호트·잔존·활성 어느 표에서도 0으로조차 보이지
  않는다. **분모 밖에서 새는 것은 분모 안의 숫자를 아무리 봐도 안 보인다** —
  브라우저별로 나눠 보는 계측(GA 의 브라우저 차원 + `auth_result`)이 있어야 한다.
- **테스트가 회피책을 계약으로 굳혀 놓을 수 있다.** `keeps popup for Samsung
  Internet in normal browser tabs` 는 임시 회피를 정상 동작으로 못 박고 있었다.
  다만 같은 파일의 다른 테스트가 "여기가 바뀌면 authDomain 규칙도 같이 봐야
  한다"는 결합 가드를 남겨 둔 덕에, 조건을 넓힐 때 무엇을 확인해야 하는지
  바로 알 수 있었다. **회피책을 테스트로 굳힐 때는 왜 그렇게 두는지와 언제
  풀어야 하는지를 같이 적는다.**

## 2026-09-07 지표 이름만 보고 무엇을 재는지 확인하지 않은 건

- **이벤트 이름이 뜻을 보장하지 않는다.** 브라우저별 로그인 성공률을 보려고
  `auth_result` 를 쓰겠다고 계획서에 적고 사용자에게도 그렇게 안내했는데,
  이 이벤트의 유일한 발생 지점은 `js/guest-demo.js:1045` 였다. **게스트 데모를
  거친 로그인만** 잡히고, 로그인 화면에서 바로 구글 버튼을 누르는 다수 경로는
  이벤트가 없다. 7~9월 `auth_result` 34건 vs 같은 기간 신규 가입 197명이
  그 증거였는데, 숫자를 보기 전에는 눈치채지 못했다.
  **계측을 쓰기 전에 emit 지점을 grep 한다.** 이름과 스키마만 보면 안 된다.
- **가설을 세운 사람이 그 가설에 맞는 지표를 고르면 확증만 남는다.** "삼성
  인터넷 세션은 많은데 auth_result 가 0에 가까울 것" 이라고 예고까지 했다.
  실제로는 삼성 인터넷 222명이 675건을 기록하고 있었다 — 막혀 있지 않았다.
  실기기에서 Gmail 로 새는 것을 재현한 것은 사실이지만, **재현했다는 것과
  그것이 큰 손실이라는 것은 다른 주장이고 근거도 달라야 한다.**
- **로그인 이후에만 가능한 이벤트가 로그인 여부를 더 정확히 말해 준다.**
  `record_saved` 는 로그인 없이는 발생할 수 없으므로, 브라우저별 세션 대비
  `record_saved` 가 로그인 도달률의 하한이 된다. 직접 재는 지표가 없을 때는
  **그 뒤에만 일어날 수 있는 일**을 대신 센다.
- **분모 밖의 손실은 한 겹이 아닐 수 있다.** 회원 608명 퍼널에서 431명이
  기록 0이었고, 그 앞에 로그인 못 한 사람이 또 있고, 그 앞에 **Android
  Webview 282명 · 웨일 135명이 아무 이벤트도 남기지 않고** 사라져 있었다.
  가입 기준으로만 보면 이 417명은 존재 자체가 안 보인다.

## 2026-09-08 잠근 이유를 잠근 자리에서 말하지 않은 건

- **`disabled` 로 잠그면 왜 잠겼는지 말할 기회까지 잠긴다.** 동의 게이트가
  로그인 버튼에 `disabled` 를 걸고 안내는 `title` 에만 뒀다. disabled 인 버튼은
  **클릭 이벤트가 발생하지 않고**, 모바일에는 툴팁이 없다. 회색 버튼을 누른
  사람에게는 아무 일도 일어나지 않는다. 만든 사람조차 이것을 버그로 신고했다.
  **막을 때는 `aria-disabled` 로 모양만 잠그고 클릭은 받아서 이유를 말한다.**
- **막힌 사람은 그 앞 단계 지표에 안 잡힌다.** `auth_start` 는 로그인 버튼이
  실제로 동작했을 때 나간다. 동의에서 막힌 사람은 로그인을 시작조차 못 하므로
  auth_start 에도, auth_result 에도 없다. **관문을 만들 때 그 관문에서 돌아선
  사람을 세는 이벤트를 같이 만든다.** 안 그러면 그 이탈은 존재하지 않는 것이 된다.
- **`requestAnimationFrame` 은 탭이 숨겨지면 실행되지 않는다.** 애니메이션을
  다시 돌리려고 클래스를 뺐다 넣는 사이를 rAF 로 띄웠더니, 숨은 탭에서 빨간
  표시가 영영 안 붙었다(브라우저 확인에서 잡혔다). 화면에 반드시 나타나야 하는
  변화는 rAF 에 걸지 않는다 — 강제 리플로우(`void el.offsetWidth`)로 동기 처리한다.
- **가드 테스트는 의도를 잠그되 방식은 잠그지 않아야 한다.** `signup-consent`
  테스트가 `loginBtn.disabled = !ready` 라는 **구현**을 문자열로 고정하고 있어서,
  더 나은 방식으로 바꿀 때 같이 고쳐야 했다. 이번엔 단언을 "클릭 핸들러가
  필수 동의 없이는 로그인을 시작하지 않는다" 라는 **보장**으로 옮겼다.

## 2026-09-08 브라우저를 사람으로 착각한 건

- **기기에 남긴 표시는 "누가" 를 모른다.** 동의 화면을 "이미 동의한 브라우저"
  에게 감추는 기능이 있었다. 그 표시(`habitschool-consent-accepted`)는
  localStorage 에 **브라우저 단위**로 남고 로그아웃해도 지워지지 않았다.
  그래서 로그아웃한 기기에서 다른 사람이 가입하면 동의 화면을 아예 못 봤고,
  **앞사람의 선택으로 그 사람의 동의 기록이 만들어졌다.** 화면이 비는 것보다
  기록이 거짓인 쪽이 훨씬 큰 문제다 — 개인정보 보호법 제22조의 동의는 본인이
  한 것이어야 한다.
- **"다시 묻지 않기" 를 만들 때는 무엇을 근거로 같은 사람이라고 보는지 적는다.**
  로그인 화면은 정의상 아직 누구인지 모르는 화면이다. 거기서 사람을 특정하는
  근거는 존재할 수 없으므로, 그 화면의 "다시 묻지 않기" 는 성립하지 않는다.
- **미리 체크해 두는 것도 같은 잘못이다.** 상자를 보여 주더라도 필수 항목이
  미리 체크돼 있으면 본인이 한 동의가 아니다. 상자를 감추는 것과 미리 체크하는
  것은 한 몸이라 같이 걷어내야 한다.
- **삭제한 기능에 테스트가 있으면 계약을 다시 쓴다.** `someone who already
  agreed is not asked again` 이라는 describe 블록 전체가 이 동작을 지키고
  있었다. 지우고 끝내지 않고 **새 보장**(로그인 화면은 항상 묻는다 / 로그아웃이
  표시를 지운다 / 기록은 남긴다)으로 바꿔 적었다. 그래야 다음 사람이 "예전엔
  안 묻게 돼 있었는데" 하고 되돌리지 않는다.

## 2026-09-08 증상을 막고 순서는 그대로 뒀던 건

- **잘못된 자리에서 받은 것을 "잘 받게" 고치면 자리는 그대로 남는다.** 로그아웃한
  기기에서 다음 사람이 앞사람 동의를 물려받던 문제를, 처음에는 "로그아웃 때
  표시를 지우고 미리 체크하지 않는다"로 고쳤다(v369). 증상은 사라졌지만
  **동의가 여전히 브라우저에 붙어 있어서**, 같은 사람이 로그아웃했다 들어와도
  다시 물어야 했다. 사용자가 "그건 말이 안 되지" 라고 해서 순서를 봤다.
  **고치기 전에 "이 값은 무엇에 붙어야 하는가"를 먼저 묻는다** — 계정인가
  브라우저인가 기기인가. 답이 정해지면 어디서 받을지는 따라온다.
- **로그인 화면은 누구인지 모르는 화면이다.** 거기서 사람에 대해 아무것도
  기억할 수 없다. 동의처럼 사람에 붙어야 하는 것은 **로그인 뒤**로 가야 한다.
  옮기고 나니 리디렉트 왕복 중 체크박스를 잃는 문제(스냅샷 저장·복원 코드
  전부)가 통째로 사라졌다 — **자리를 바로잡으면 그 자리 때문에 있던 보조
  장치들도 같이 없어진다.**
- **이미 절반이 있었다.** 기존 회원 재동의용 `needsConsentRefresh` + 모달이
  정확히 "로그인했는데 동의가 없는 사람" 을 처리하는 장치였는데,
  `!isNewUser` 로 신규를 빼 놓아 두 경로가 갈라져 있었다. **새로 만들기 전에
  비슷한 일을 하는 코드가 이미 있는지 본다** — 조건 하나를 지우는 것이
  새 화면을 만드는 것보다 낫다.
- **삭제한 자리마다 테스트가 있었다.** 4개 파일 22건이 깨졌고, 전부 "동의를
  로그인 화면에서 받는다"는 **위치**를 고정하고 있었다. 지우지 않고 같은
  보장을 새 위치로 옮겨 적었다. `consent-survives-redirect` 는 전제가
  사라져 `consent-belongs-to-the-account` 로 이름까지 바꿨다 —
  **파일 이름이 낡은 설계를 가리키고 있으면 다음 사람이 그 설계를 믿는다.**

## 2026-09-08 두 창이 동시에 뜬 건, 그리고 줄바꿈이 테스트를 깨뜨린 건

- **로그인 직후에 뜨는 창이 둘이면 순서를 정해 줘야 한다.** 동의 창과 온보딩
  (습관 고르기)이 각자 `setTimeout` 으로 떠서, 동의 창이 잠깐 보였다가 온보딩이
  덮었다. 신규 회원은 동의 창을 보지도 못하고 지나쳤다.
  **막는 쪽 한 곳만 고치면 다른 경로로 또 덮인다** — 호출부가 아니라
  `checkOnboarding` 함수 자체가 관문이 열려 있으면 물러나게 했고,
  동의를 마치는 쪽이 다시 부르게 했다. 미루기만 하고 다시 부르지 않으면
  신규 회원이 습관 고르는 화면을 영영 못 본다.
- **없는 CSS 클래스를 쓰면 숨긴 줄 알았던 것이 화면에 찍힌다.** 스크린리더용
  제목에 `sr-only-title` 을 썼는데 그런 클래스가 없어서 「동의」가 상자 위에
  그대로 나왔다. 실기기 스크린샷으로 잡혔다. **클래스를 쓸 때는 그 클래스가
  실제 CSS 에 있는지 확인한다** — 이 저장소의 것은 `.sr-only`(styles-dashboard.css)다.
- **파일을 쓰는 도구가 줄바꿈을 바꿀 수 있다.** Windows 에서 python 의
  `open(path, 'w')` 는 `\n` 을 `\r\n` 으로 바꿔 저장한다. 그렇게 16개 파일이
  LF → CRLF 가 됐고, **소스를 문자열로 읽어 여러 줄을 비교하는 테스트 6건이
  한꺼번에 깨졌다.** 화면도 번들도 멀쩡해서 원인을 코드에서 찾느라 한참 걸렸다.
- **줄바꿈 때문에 깨진 단언을 "계약이 바뀐 것"으로 착각하면 진짜 계약이 잘못
  고쳐진다.** 이번에 `AUTH.split('\n}')` 류 단언이 여럿 빗나갔는데, 그중 일부는
  실제 코드 변경 때문이고 일부는 CRLF 때문이었다. 되돌려 놓고 다시 돌려 보기
  전까지는 둘을 구분할 수 없었다. **여러 단언이 동시에 깨지면 코드보다 먼저
  파일 자체(인코딩·줄바꿈)를 의심한다.**
- 재발 방지로 `tests/source-line-endings.test.js` 를 뒀다. 주요 소스에 CRLF 가
  섞이면 바로 잡힌다.

## 2026-09-08 잠근 함수가 풀지 않고 남에게 맡기고 있던 건

- **상태를 세운 함수가 거두지 않으면, 거두던 사람이 사라질 때 같이 사라진다.**
  `setGoogleLoginPendingUi(btn, true)` 는 `disabled` 를 걸었는데 `false` 분기는
  `aria-busy` 와 문구만 되돌렸다. 실제로 `disabled` 를 푸는 것은 그 아래에서
  부르던 `syncSignupConsentState()` 였고, 그건 **동의 상태를 보려고 있던 함수지
  대기 상태를 거두려고 있던 함수가 아니었다.** 동의를 로그인 뒤로 옮기며 그
  함수를 지우자 푸는 곳이 없어져, 로그아웃한 뒤 새로고침 전까지 시작 버튼이
  잠겼다. **세우는 쪽과 거두는 쪽을 한 함수 안에서 짝지어 둔다.**
- **우연히 그 일을 해 주던 코드는 지울 때 티가 안 난다.** 지운 함수의 이름은
  동의였고 사라진 효과는 버튼 잠금 해제였다. 이름만 보고 지우면 놓친다.
  **삭제 전에 "이 함수가 하는 일" 이 아니라 "이 호출 지점에서 기대되는 효과" 를
  적어 본다.**
- **같은 증상을 두 경로에서 보고받으면 합류 지점에서 막는다.** 로그아웃 버튼과
  동의 창의 '그만두기' 가 각각 보고됐고 둘 다 `logoutAndReset` 으로 모인다.
  비로그인 셸이 그려질 때도 거두지만 그건 `onAuthStateChanged` 가 돌아야 하는
  일이라, 로그아웃 자체가 먼저 거두게 했다.

## 2026-09-08 재현했다고 원인을 안다고 착각한 건

- **증상을 재현한 것과 원인을 찾은 것은 다른 일이다.** 삼성 인터넷에서 구글
  로그인이 Gmail 로 새는 것을 실기기로 재현했고, 마침 팝업/리다이렉트 조건이
  4월에 좁혀진 채 방치돼 있는 것을 발견해 **그것을 원인으로 단정했다.** 코드를
  고치고, "8월 이후 계속 새고 있었다"고 적고, 4개월치 신규 회원을 먹었을 수
  있다고까지 말했다. 리다이렉트로 바꾼 뒤 한 번 성공한 것을 확인의 근거로 삼았다.
- **진짜 원인은 기기 설정이었다.** 다음 날 같은 증상이 기본형·영문판 모두에서
  다시 났고, 그때 **탭 개수가 늘지 않았다** — 새 탭(팝업)이 아니라 같은 탭
  이동(리다이렉트)이었다. 코드는 의도대로 돌고 있었는데도 안드로이드가
  `accounts.google.com` 이동을 Gmail 앱에 넘긴 것이다. Gmail 의 「지원되는 링크
  열기」를 끄자 멈췄다.
- **한 번 성공한 것은 확인이 아니다.** 간헐적 증상에서 "고치고 나니 됐다"는
  증거로 너무 약하다. 두 번째 보고가 없었다면 틀린 인과를 그대로 문서에
  남겼을 것이다. **간헐적인 것은 재현 조건을 먼저 찾고, 그 조건에서 전후를 본다.**
- **구분 실험을 먼저 설계했어야 했다.** 팝업이면 새 탭이 열리고 리다이렉트면
  같은 탭이 바뀐다 — **1초짜리 관찰로 갈리는 문제**를 코드를 고치고 배포한 뒤
  이틀 만에야 물어봤다. 가설이 두 개면 그 둘을 가르는 관찰부터 찾는다.
- 리다이렉트 전환 자체는 되돌리지 않았다. 2026-08-12 의 authDomain 수정 혜택을
  일반 탭도 받게 되는 별개의 근거가 있다. **다만 그 변경을 이 증상의 해결책으로
  소개한 것은 취소했다** — 근거 없는 인과를 문서에 남기면 다음 사람이 그것을
  사실로 읽는다.

## 2026-09-08 화면에 로그인 버튼이 없는데 로그인 방식을 고치고 있던 건

- **웨일 회원 135명이 기록 0건이던 진짜 이유는 로그인 버튼이 아예 안 보인 것이었다.**
  `js/auth.js` 의 `isWebView()` 인앱 브라우저 목록에 `/Whale\//i` 가 들어 있었고,
  주석도 "네이버 웨일 또는 WebView" 로 둘을 뭉뚱그려 놨다. 이 함수가 참이면
  `loginBtn.style.display = 'none'` 이다 — **로그인할 방법이 없다.**
  네이버 웨일은 독립 브라우저이고 구글 로그인이 정상 동작한다.
- **나는 그 앞 단계를 확인하지 않고 로그인 '방식'을 고쳤다.** 9/7 에 웨일을
  리다이렉트로 돌리면서 "삼성과 같은 모양" 이라고 적었는데, 삼성과 달리 웨일은
  로그인을 **시작조차 못 하고 있었다.** 가입 클릭 19건은 게스트 데모의 버튼이었고,
  그 뒤에 로그인 화면이 없었다. 재현 없이 정황만으로 처방한 결과다.
  근거가 사라졌으므로 그 리다이렉트는 되돌렸다.
- **"전환이 0이다" 를 보면 전환 방식이 아니라 그 앞 관문부터 본다.** 19 → 0 은
  "누르는데 안 된다" 보다 "누를 것이 없다" 에 가까운 모양이었다. 화면을 한 번
  열어 봤으면 5초에 끝났을 일을 데이터로 추측했다. **사용자가 보는 화면을 먼저
  본다.**
- **같은 목록이 세 벌로 흩어져 있다.** 인앱 브라우저 판정이 `js/auth.js`
  (로그인 차단), `js/pwa-install.js`(설치 안내), `js/webview-detect.js`(외부
  브라우저 이동) 에 각각 있고 내용이 서로 다르다. 웨일은 앞의 둘에만 있었다.
  **판정이 여러 벌이면 언젠가 갈라지고, 갈라진 쪽이 사용자를 막는다.**

## 2026-09-08 목록에서 이름만 빼고 고쳤다고 했다

- **웨일을 `isWebView()` 목록에서 뺐는데 화면은 그대로였다.** 같은 판정이
  `js/auth.js`(로그인 차단)·`js/pwa-install.js`(설치 안내)·`js/webview-detect.js`
  (자동 이동) 세 곳에 복사돼 있었고 내용이 서로 달랐다. 게다가 웨일은 크로미움
  기반이라 UA 에 `; wv)` 같은 WebView 토큰을 함께 싣는 형태가 있어서, 이름을
  빼도 남은 패턴이 계속 잡았다.
- **한 곳을 고치고 "고쳤다"고 보고했다.** 배포까지 하고 사용자가 같은 화면을
  다시 보고서야 알았다. 판정이 여러 벌이라는 건 전날 lessons 에 내가 직접
  적어 놓고도, 정작 고칠 때는 한 벌만 봤다.
- **블록리스트로 "정상"을 정의하려 하지 말 것.** 목록은 계속 늘고, 언젠가
  멀쩡한 브라우저를 잡는다. 막히는 것이 로그인이면 그 사용자는 되돌아올
  방법이 없다. 그래서 물음을 뒤집었다 — "인앱처럼 보이나"가 아니라 "알려진
  독립 브라우저인가"를 먼저 묻고, 맞으면 어떤 규칙도 그 판단을 못 뒤집는다.
- **비대칭을 기본값으로 옮긴다.** 잘못 막으면 영영 못 들어오고, 잘못 통과시키면
  팝업이 한 번 실패할 뿐이다. 그래서 판정 모듈을 못 읽으면 `false`(통과)다.
  **되돌릴 수 없는 쪽으로 기울어진 기본값을 남겨 두지 않는다.**
- **사람을 막는 분기에는 계측을 붙인다.** 이 분기는 로그인을 통째로 없애는데
  이벤트가 하나도 없었다. 그래서 GA 에는 "가입 클릭은 있고 기록은 0" 으로만
  보였고, 나는 그 모양을 로그인 '방식' 문제로 두 번 오독했다.
  `auth_browser_blocked` 를 붙였다 — 다음엔 세어 보고 말한다.

## 2026-09-10 배포는 커밋이 아니라 작업 디렉터리를 올린다

- **운영 배포 직전에 작업 트리에서 남의 작업을 발견했다.** 같은 저장소에서 다른
  세션이 Health Connect 브리지를 작업 중이었고, 기능 플래그가 켜지고 버튼이
  추가되고 버전이 v381 로 올라간 상태였다. 전부 커밋 전이었다.
- **`firebase.json` 의 hosting 은 `"public": "."` 이다.** 그냥 `firebase deploy`
  했으면 검증한 적 없는 미완성 기능이 운영에 그대로 나갔다. 배포되는 것은 내가
  커밋한 것이 아니라 **그 순간 디스크에 있는 것 전부**다.
- **그래서 배포 전에 `git status` 를 본다.** 내가 만들지 않은 변경이 있으면
  거기서 멈춘다. 이번에는 `git worktree add --detach <임시경로> HEAD` 로 커밋된
  상태만 꺼내 그 디렉터리에서 배포했다. 확인은 배포 후 URL 로 다시 했다 —
  운영 첫 화면에 그 버튼이 없는지(`grep -c` 가 0), 버전이 v380 인지.
- **"내가 검증한 것"과 "배포되는 것"이 같다고 가정하지 않는다.** 스테이징에서
  확인한 것은 내 커밋이었지만, 배포 명령이 집어 올리는 것은 디렉터리였다.
  둘 사이가 벌어질 수 있다는 것을 배포 순간에야 알았다.
- 남의 작업 파일은 되도록 건드리지 않는다. 이번엔 en 동기화 테스트를 고치려고
  `en/index.html` 을 재생성했는데, 그게 상대 세션의 버전 번호를 함께 반영했다.
  결과적으로 어긋난 것을 맞춘 것이지만, **내 작업이 아닌 파일을 만졌다는 사실은
  말해야 한다.**

## 257. 침묵하는 원격 호출에는 마감선을 걸어 둔다 (2026-09-14)

운동 AI 분석이 '분석 중...' 에서 멈췄다는 제보. 함수 로그에는 요청 도착만 있고
59초 뒤 흔적이 끝날 뿐, 어디서 늦었는지 한 글자도 없었다. 추측으로 고칠 뻔했다.

**로그를 먼저 심었다.** 이미지 내려받기 0.7초, 모델 응답 3.6초 — 멀쩡했다. 즉
그때 60초를 먹은 곳은 모델 호출 쪽이고, 거기엔 마감선이 없어 함수 타임아웃까지
아무 말도 못 했다. 원인은 끝내 확인하지 못했다(재현되지 않음).

규칙:
- 함수 안의 모든 외부 호출(fetch, 모델, 체인)에 **함수 타임아웃보다 짧은 마감선**을
  건다. 우리가 먼저 끊어야 왜 실패했는지 말할 수 있다.
- 마감선은 `deadline-exceeded` 같은 **화면이 보여줄 수 있는 코드**로 바꾼다.
  침묵은 사용자에게 '고장'으로 읽히고, 다시 눌러볼 수조차 없게 만든다.
- 단계마다 시간·크기를 로그로 남긴다. 다음 실패는 읽을 수 있어야 한다.

**같은 날 함께 적용:** analyzeDiet · analyzeSleepMind · analyzeBloodTest ·
analyzeStepScreenshot · classifySharedHealthImage 도 같은 구조여서 한 번에 걸었다.
마감선은 함수마다 다르다 — classifySharedHealthImage 는 함수 타임아웃이 20초라
14초를 쓴다. tests/ai-analysis-deadlines.test.js 가 "마감선 < 함수 타임아웃 - 5초"
를 함수별로 검사한다.

## 258. 히어독 안의 백슬래시는 사라진다 (2026-09-14)

`node --input-type=module <<'EOF'` 로 코드를 쓰면 `\s` `\n` 같은 이스케이프가
한 겹 벗겨져 파일에 들어간다. 이번에 두 번 당했다.

- `/```(?:json)?\s*([\s\S]*?)```/` → `/```(?:json)?s*([sS]*?)```/`
  (JSON 응답에 코드펜스가 없어 드러나지 않던 잠복 버그)
- 테스트 파일의 `.join('\n')` 이 진짜 줄바꿈이 되어 문법 오류

규칙: **정규식이나 이스케이프가 들어가는 편집은 히어독으로 하지 말 것.**
Edit 도구를 쓰거나, `String.fromCharCode(92)` 처럼 백슬래시를 피해서 조립한다.
편집 후에는 `grep` 으로 그 줄을 눈으로 확인한다 — `node --check` 는 통과한다.

**2026-09-17 추가 — 세 번 더 당했다.** `python - <<'PY'` 도 마찬가지다. 셸이
무엇이든 히어독으로 들어가면 백슬래시가 한 겹 벗겨진다.

- 테스트의 `.split('\n    }')` 가 진짜 줄바꿈이 되어 앵커가 안 맞음 (2회)
- `.split('onboardingComplete: true\n            }, ...')` 가 파일을 깨뜨림

**앵커에 줄바꿈이 필요하면 소스에 쓰지 말고 조립한다:**

    const anchor = '첫 줄' + String.fromCharCode(10) + '            둘째 줄';

그리고 편집 스크립트 자체를 Write 도구로 파일에 쓴 뒤 `node` 로 돌린다.
이 방법은 백슬래시가 살아남고, 실패하면 앵커 개수로 바로 드러난다.

---

## 259. 함수 본문에서 '이름' 을 세는 시험은 주석에 그 이름을 쓰는 순간 깨진다 (2026-09-17)

하루에 세 번 같은 자리에서 걸렸다.

- `expect(fn.split('EXERCISE_VIDEO_MAX_BYTES').length - 1).toBe(2)`
  → 왜 그 상수를 올리는지 주석에 적자 3이 됐다
- `expect(milestoneBlock).not.toContain('updateChallengeProgress')`
  → 고친 이유를 주석에 적자 실패
- `expect(RUNTIME).not.toContain('buildAdminPrescriptionDrafts')`
  → "여기서 만들지 않는 이유" 주석이 걸렸다

주석은 코드가 아니다. 그런데 소스 텍스트 시험은 둘을 구분하지 않는다.

**규칙: 이름의 등장 횟수가 아니라 구조를 검사한다.**

- 비교문을 센다: `'> EXERCISE_VIDEO_MAX_BYTES'`
- 정의·호출을 본다: `/function foo/`, `/foo\s*\(/`
- 순서를 본다: `expect(a.indexOf(x)).toBeLessThan(a.indexOf(y))`

그래야 "왜 이렇게 했는지" 를 주석에 적는 일과 시험이 싸우지 않는다.

---

## 260. 스키마 번호를 올리기 전에 그 번호를 누가 찍는지 본다 (2026-09-18)

갤러리 게시물에 필드를 하나 늘리면서 클라이언트의
`GALLERY_PERSISTED_POST_SCHEMA_VERSION` 을 2 → 3 으로 올렸다. "기기에 남은 낡은
캐시를 버리게 하는" 흔한 수법이라고 생각했다.

그런데 그 번호는 클라이언트가 스스로 찍는 번호가 아니었다. 서버가
`functions/gallery-posts.js` 에서 게시물마다 `schemaVersion: GALLERY_POST_SCHEMA_VERSION`(2)
을 찍고, 클라이언트는 **읽은 게시물의 번호가 자기 상수와 같은지** 본다.

    Number(item.data.schemaVersion) !== GALLERY_PERSISTED_POST_SCHEMA_VERSION → 전부 버림

즉 한쪽만 3 으로 올리면 낡은 캐시만 버려지는 게 아니라 **모든 게시물이 걸러진다.**
새로 받아 저장해도 저장된 번호는 여전히 2 라 다음 읽기에서 또 버려진다 — 영구
캐시가 통째로, 조용히 죽는다. 화면은 멀쩡하고 매번 처음부터 받을 뿐이라 증상이
느림 하나뿐이다. 배포 전에 다른 이유로 그 코드를 다시 보다가 잡았다.

**규칙: 버전 상수를 올리기 전에 `grep` 으로 그 값을 쓰는 곳을 전부 본다.**

- 내가 찍고 내가 읽는 번호인가 → 혼자 올려도 된다
- 남이 찍고 내가 읽는 번호인가 → **양쪽을 같이 올리거나, 올리지 않는다**

그리고 짝이라면 짝이라는 사실을 시험으로 묶어 둔다. 양쪽에서 숫자를 읽어
같은지 보는 시험 하나면 된다(`tests/gallery-sleep-analysis.test.js`).

캐시를 무르게 하는 것이 목적이었다면 애초에 TTL 이 24 시간이었다. 하루만
기다리면 되는 일이었다.

---

## 261. 끝나지 않는 쓰기는 실패보다 조용하다 (2026-09-18)

"동의 화면이 왜 계속 뜨지?" 를 받고 서버를 읽었다. 그 계정에는 동의 기록이
없었다. 나는 "오늘 처음 저장됐다" 고 보고했다 — **타임스탬프를 잘못 읽은
것이다.** 동의를 누를 때마다 네 항목의 `at` 이 전부 지금 시각으로 덮어써지므로,
그 값은 "처음" 인지 "또" 인지 아무것도 말해 주지 않는다.

지적을 받고 다시 봤다. "매일 들어가는 계정인데 한 번도 안 했다니 말이 안 된다."
맞는 말이었다. 지우는 경로를 앱·서버·챗봇에서 전부 뒤졌지만 users 문서에
merge 없는 쓰기는 한 곳도 없었다. 지워진 것이 아니라 **닿은 적이 없었다.**

Firestore 쓰기는 **서버가 받았을 때** 약속이 풀린다. 연결이 끊긴 동안에는
로컬에만 적고 약속을 붙들고 있는다. 그래서 `await setDoc(...)` 은

- 거부되지 않는다 (catch 가 잡을 것이 없다)
- 끝나지도 않는다 (finally 도 오지 않는다)
- 로컬 읽기에는 성공한 것처럼 보인다

버튼은 잠긴 채, 토스트도 없이, 창만 떠 있었다. 사람은 새로고침으로 빠져나가고
기록은 남지 않는다. 다음 로그인에 같은 창이 또 뜬다.

**규칙 1: 사람이 기다리는 쓰기에는 시한을 건다.** `withAsyncTimeout` 으로
감싸고, 넘으면 저장된 척하지 않는다 — 버튼을 풀고, 창을 닫지 말고, 왜
안 됐는지 말한다.

**규칙 2: 읽기도 같다.** 같은 날 `getDocs` 가 빈 메모리 캐시를 오류 없이
빈 결과로 돌려주어 "이번 주 운동 0분" 을 만들었다. `getDoc` 은 오프라인이면
던지지만 `getDocs` 는 던지지 않는다. **모르는 것과 없는 것을 코드가 구분해야
한다** — `snapshot.metadata.fromCache` 가 그 답이다.

**규칙 3: 타임스탬프로 '처음' 을 주장하지 않는다.** 덮어쓰는 필드인지 먼저
본다. 데이터가 말하지 않는 것을 말했다가 사용자에게 정정당했다.

---

## 262. 서버에 없는 상태는 다시 그리기 한 번에 사라진다 (2026-09-21)

사흘 동안 같은 자리에서 세 번 걸렸다.

- 9/19 "운동 시간 누르면 AI분석 실패" → 저장이 분석을 안 기다렸다
- 9/20 "영상 올리는 사이에 저장하면 실패 · 식단 4장 중 3번째 실패"
  → **이미 시작된 분석**만 기다렸다. 업로드 중이면 기다릴 것이 없다.
  식단·수면은 대기 목록에 등록조차 안 돼 있었다
- 9/21 "분석 결과가 잠깐 나왔다가 새로고침처럼 깜빡이고 사라짐"
  → 일일 기록을 다시 읽으면 clearInputs 가 운동 블록을 다시 그린다

셋 다 원인이 하나다. **운동 분석 결과는 화면(data-ai-analysis)에만 있다.**
식단·수면은 persistAnalyzedDietPhotoAndResult 로 그 자리에서 서버에 들어가는데,
운동은 저장 버튼이 확정한다. 화면에만 있는 값은 화면을 다시 그리는 모든 경로가
지우개다 — 저장, 날짜 전환, 포커스 복귀, 연결 복구 무엇이든.

**규칙: 사용자가 만든 결과를 화면에만 두지 않는다.**

서버에 넣을 수 없는 사정이 있다면(배열 안 항목이라 읽고-고치고-쓰기가 필요하다
같은), 최소한 **다시 그리는 쪽이 그것을 알아야 한다.** 화면을 지우는 함수에
"지금 지우면 안 되는 상태" 를 묻는 자리를 만든다.

  shouldPreserveDailyLogMediaUi()
    - 분석이 도는 중인가
    - 업로드가 도는 중인가
    - 저장되지 않은 분석이 화면에 있는가

그리고 그 규칙이 새면 **콘솔이 말하게 한다.** 세 번 다 제보로만 알았다.

---

## 263. "이 기기에만 남긴다" 는 기기가 하나일 때의 셈이다 (2026-09-21)

제보: "폰에서 확인했던 배지 축하와 동의창이 새 컴퓨터로 로그인하니까 처음부터
다시 다 뜨네?"

축하를 확인한 사실은 localStorage 에만 있었다. 주석에 이유까지 적혀 있었다.

> 본 사실은 이 기기에만 남긴다. 서버에 쓰면 users 문서에 쓰기가 하나 더 늘고,
> 축하를 다른 기기에서 **한 번 더** 보는 것은 그만한 값이 아니다.

셈 자체는 틀리지 않았다. 틀린 것은 **"한 번 더"** 다. 기기를 바꾸면 한 번 더가
아니라 **전부 다시** 다. 배지는 몇 달에 걸쳐 쌓이므로, 새 기기의 첫 화면이 지난
축하로 뒤덮인다. 한 건의 비용으로 따져서 무시했는데 실제로는 N건이었다.

**규칙: 기기에 남길지 계정에 남길지는 "한 건의 값" 이 아니라 "기기를 바꾼 날
몇 건이 한꺼번에 오는가" 로 정한다.**

가르는 질문은 하나다. **이것은 이 브라우저의 형편인가, 그 사람의 사실인가.**

  브라우저의 형편 → localStorage
    마지막으로 보던 탭, 접어 둔 칸, 보내지 않은 초안, 사흘 미루기

  그 사람의 사실 → 계정
    확인한 축하, 받은 동의, 읽은 공지, 거절한 권유

옮길 때 두 가지를 같이 챙긴다.

- **모르는 상태와 없는 상태를 구분한다.** 빈 배열(본 적 없다)과 null(아직 안
  물어봤다)이 같으면, 계정 기록이 오기 전에 띄워 버려서 고치려던 그 장면이
  그대로 재현된다. 답을 듣기 전에는 쥐고 있는다 — 다만 **영영 기다리지는
  않는다.** 답이 없으면 기기 기록으로 간다. 축하를 삼키는 것보다 한 번 더 보는
  쪽이 낫다.
- **기기 기록을 지우지 않는다.** 연결이 끊긴 채 확인한 축하는 그쪽에만 있다.
  둘을 합쳐서 본다.

같은 제보의 동의창은 원인이 달랐다. 그쪽은 이미 계정 기준이다 — 기기 기록이
아니라 **쓰기가 닿지 않은 것**이 남아 있었다. 260·261 과 같은 줄기다.

---

## 264. 더하기만 하면 되는 배열을 읽어서 쓰지 않는다 (2026-09-21)

제보: "첫 미션, 나만의 미션 배지가 원래 본서버 내 계정에 있었는데 자물쇠가 되어
버렸네?"

남아 있던 여섯 개가 하필 **주간 마감이 매주 다시 계산하는 목록과 정확히 같았다.**

```
남은 것    weekComplete mStreak3 mStreak5 mStreak10 hardMode allCategories
사라진 것  firstMission customMaster   ← 마감이 다시 계산하지 않는 둘
```

이 일치가 범인을 가리킨다. 마감(`archiveWeeklyMission`)이 이렇게 썼다.

```js
const existingBadges = existingData.missionBadges || [];
const allBadges = [...new Set([...existingBadges, ...newBadges])];
updateData.missionBadges = allBadges;          // ← 배열째
```

읽고-합치고-**배열째** 쓰기는 **읽기가 답한 만큼만 남긴다.** 캐시가 답하든,
필드가 아직 없든, 짧게 답한 그 한 번에 답하지 않은 항목이 지워진다. 그리고
다시 계산되지 않는 배지는 영영 돌아오지 않는다. 620명 중 1명만 드러났는데,
99명이 배지가 하나뿐이라 잃을 것이 없었기 때문이다 — **드물게 보인 것이지
드물게 일어난 것이 아니다.**

**규칙: 더하기만 하는 배열은 `arrayUnion` 으로 쓴다. 읽지 않는다.**

읽지 않으면 지울 수가 없다. 덤으로 딸려 오는 것들이 많다.

- 경쟁 상태가 없어진다 — 두 기기가 같은 순간에 써도 서로를 지우지 않는다
- 읽기 실패를 다룰 갈래가 사라진다 (`saveWeeklyMissions` 의 8초 대기와
  "읽기 실패 시 배지 건너뛰기" 분기가 통째로 없어졌다)
- 느려서 생기는 버그가 없어진다

**읽기가 필요한 것과 아닌 것을 가른다.**

| 하려는 일 | 쓰는 법 |
|---|---|
| 항목 더하기 | `arrayUnion` — 읽지 않는다 |
| 항목 빼기 | `arrayRemove` — 읽지 않는다 |
| 특정 항목 고치기 | `runTransaction` (262 의 운동 분석) |
| 전체를 다시 쓰기 | 서버 읽기 + 트랜잭션. 정말 그래야 하는지 먼저 의심한다 |

**찾는 법:** `[...new Set([...existing`, `[...existing, '` 를 grep 한다.
읽은 배열에 더해서 통째로 쓰는 자리는 전부 같은 병을 앓는다.

**드러난 방식도 기록해 둔다.** 아무 로그도, 오류도 없었다. 회원이 자물쇠를 보고
말해 준 것이 유일한 신호였다. 260·261·262 와 같은 줄기다 —
**조용히 지워지는 것이 가장 늦게 발견된다.**

---

## 265. 캐시가 "모른다" 고 답한 것을 "아니다" 로 읽지 않는다 (2026-09-21)

제보: **"혹시 앱을 열자마자 약관 동의 상태를 못 받아와서 띄우는 건가?
스테이징에서 열자마자 또 약관 동의 떴는데 새로고침 하니까 안 떠."**

정확한 관찰이다. 같은 계정, 같은 기록인데 답하는 쪽이 다르다.

```
앱을 처음 열 때   연결이 아직 덜 섬  →  캐시가 답함  →  동의 창
새로고침          이미 선 연결       →  서버가 답함  →  안 뜸
```

**9/18 에 이미 절반은 막아 두었는데 나머지 절반으로 샜다.**

```js
if (firstTime && userDocFromCache) return;   // ← firstTime 일 때만
```

| 캐시의 답 | 뜻 | 9/18 판정 |
|---|---|---|
| 기록이 아예 없다 | 모른다 | 막힘 |
| 판본이 낡았다 | **모른다** | **통과** ← 여기로 샜다 |

둘 다 "모른다" 인데 하나만 막았다. 그때 시험에 이렇게 적어 두기까지 했다 —
*"개정 안내는 캐시로도 알 수 있으니 그 창까지 막으면 약관 개정을 알릴 길이
없어진다."* 걱정은 옳았고, 결론이 틀렸다.

**규칙: "서버가 답했는가" 는 한 갈래에만 묻는 조건이 아니다. 결정 전체의 전제다.**

가드를 `firstTime` 같은 **하위 조건에 붙이면 반드시 새는 갈래가 생긴다.**
결정 앞에 한 번 세운다.

```js
if (userDocFromCache) { scheduleConsentRecheck(user); return; }
```

**그리고 미루기가 봐주기가 되면 안 된다.** 이것이 9/18 의 진짜 실수였다.
막기만 하면 동의를 정말 받아야 하는 사람이 관문을 그냥 지나가고, 우리는 받지
않은 동의를 받은 것처럼 두게 된다. 막을 거면 **다시 물을 자리를 같이 만든다** —
연결을 세우고 서버에 한 번 더(`scheduleConsentRecheck`). 그것도 실패하면
다음 로그인에 다시 본다. 모르는 채로 묻지도, 모르는 채로 넘기지도 않는다.

**찾는 법:** `fromCache` 를 쓰는 자리를 전부 본다. 다른 조건과 `&&` 로 묶여
있으면 그 조건이 거짓인 갈래는 캐시 답을 그대로 믿고 있다.

260·261·262·264 와 같은 줄기다. 이번에는 **회원이 원인까지 짚어 주었다.**

---

## 266. 배포가 성공이라고 해도 서빙되는 버전을 눈으로 본다 (2026-09-21)

`firebase deploy --only hosting,functions` 가 "Deploy complete!" 를 찍었는데
운영이 **v428 을 서빙하고 있었다.** 새로 나간 것은 functions 뿐이었다.
hosting 만 다시 올리니 v430 이 나갔다.

오늘만 세 번째다. 앞선 두 번은 원인이 달랐다.

- 할당량 오류가 hosting 배포를 중간에 끊었다 (출력 끝에만 보였다)
- CDN 이 옛 응답을 물고 있었다 (`Cache-Control: no-cache` 로 확인됨)

원인은 매번 달라도 **드러나는 방식은 같다 — 성공이라고 적힌 화면과 실제로
서빙되는 파일이 다르다.** 그리고 우리는 "배포했으니 됐다" 고 넘어간다.

**규칙: 배포 뒤에는 서버가 내보내는 파일을 받아서 확인한다. 배포 로그를
읽는 것으로 대신하지 않는다.**

```bash
curl -s -H "Cache-Control: no-cache" https://habitschool.web.app/ | grep -o "app\.js?v=[0-9]*"
curl -s -H "Cache-Control: no-cache" https://habitschool.web.app/sw.js | grep -o "habitschool-v[0-9]*"
```

버전만으로는 모자랄 때가 있다. **이번에 바꾼 것이 실제로 그 파일 안에 있는지**
까지 본다 — 새 함수 이름, 새 문구, 지운 문구가 0 인지.

**묶어서 배포할 때 특히 위험하다.** `--only hosting,functions` 는 한쪽이
안 나가도 마지막 줄은 "Deploy complete!" 다. 출력의 끝만 보면 어느 쪽이
나갔는지 알 수 없다. 둘 다 확인할 것.

---

## 267. 탭으로 여는 오버레이는 그 탭에 닫힌다 (2026-09-22)

제보: "팝업에서 어떻게 하는지 보기 눌렀는데 반응 없고 배너에서 앱으로 열기
눌렀는데 반응이 없는데? **삼성인터넷에서 시험했어.**"

"반응 없음" 이라 코드가 안 돌았다고 생각하기 쉽다. 아니었다. **열렸다가 같은
손가락에 닫혔다.**

```
탭  →  touchstart → touchend → (버튼 click) → 안내가 화면에 붙음
                              → 그 탭의 click 이 이제 손가락 밑에 있는
                                 backdrop 으로 간다 → "바깥을 눌렀다" → 닫힘
```

브라우저에서 재 보니 탭 직후 그 자리의 요소가 정확히 `android-install-guide`
였고, 옛 방식은 그 click 한 번에 사라졌다.

**마우스로는 재현되지 않는다.** 그래서 데스크톱에서 열어 보고 "잘 되는데?" 하고
넘어가게 된다. 제보가 기기 이름을 알려 준 것이 단서였다.

**규칙: 바깥 클릭으로 닫는 오버레이를, 그 오버레이를 여는 이벤트 안에서 붙이지
않는다.**

두 겹으로 막는다. 하나만으로는 엔진마다 새는 자리가 다르다.

```js
const openedAt = Date.now();
setTimeout(() => element.addEventListener('click', onClick), 0);  // 이벤트가 끝난 뒤에 붙인다
if (Date.now() - openedAt < 400) return;                          // 그러고도 붙는 click 은 무시
```

**찾는 법:** `event.target === <자기 자신>` 으로 닫는 자리를 전부 grep 한다.
그중 **탭 핸들러 안에서 만들어지는 것**이 위험하다. 타이머로 뜨는 것(저장 뒤
공유 권유처럼)은 여는 이벤트가 없어서 안 걸린다 — 그래서 어떤 시트는 멀쩡하고
어떤 시트만 안 되는, 헷갈리는 모양으로 나타난다.

**증상을 말 그대로 믿지 않는다.** "반응 없음" 은 안 돌았다는 뜻이 아니라
"결과가 남지 않았다" 는 뜻이다. 둘은 아주 다른 곳을 보게 만든다.

---

## 268. 같은 문장이 네 군데 더 있었다 (2026-09-23)

복귀 메일의 발송 시점을 사흘째에서 이틀째로 옮기면서, 문구가 "최근 3일간" 이라고
박혀 있는 것을 고쳤다. **한 군데만.**

46~90일 캠페인을 보내기 직전에 회원이 물었다. "어떤 내용이 발송되게 되지?"
실제 메일을 뽑아 보니 67일 쉬신 분께 이렇게 나갈 참이었다.

> **7일 이상 기록이 없으셔서** 바쁘게 보내고 계신 것 같아요

템플릿이 두 말 × 두 단계 = **네 벌**이었고, 나는 한국어 3일 본문 하나만 고쳤다.
시험도 그 하나만 확인했다. 47명에게 나가기 직전이었다.

```
ko 3일 본문   고침      ← 내가 본 곳
ko 3일 요약   고침
ko 7일 본문   놓침      ← "7일 이상"
ko 7일 요약   놓침
en 3일 본문   놓침      ← "last 3 days"
en 7일 본문   놓침      ← "7+ days"
en 7일 요약   놓침      ← "7 days or more"
```

**규칙: 같은 문장이 몇 벌인지 먼저 세고 고친다.** 다국어 × 단계 × 제목/본문/요약은
곱셈이다. 하나를 고쳤으면 나머지가 몇 개인지 grep 으로 센다 — 눈으로 훑지 않는다.

**시험도 같이 곱해야 한다.** 한 조합만 보는 시험은 "고쳤다" 를 증명하지 못하고
"한 군데는 고쳤다" 만 증명한다. 조합을 배열로 돌린다.

```js
const EVERY_SHAPE = [
    { locale: 'ko', days: 3 }, { locale: 'ko', days: 7 },
    { locale: 'en', days: 3 }, { locale: 'en', days: 7 },
];
```

**그리고 보내기 전에 실물을 뽑아 본다.** 이번에 막은 것은 시험이 아니라 회원의
질문이었다. 나가는 것이 메일·알림·문자처럼 **되돌릴 수 없는 것**이면, 한 통을
렌더링해서 읽어 보는 일을 건너뛰지 않는다.

**덤으로 드러난 것:** 날짜가 맞았어도 "바쁘게 보내고 계신 것 같아요" 는 두 달 쉰
사람에게 할 말이 아니다. 사정을 지어내 붙이는 말이 된다. 짐작은 최근에 멀어진
분께만 어울린다(`describeWhy`, 14일 기준).

---

## 269. 한꺼번에 보내면 절반이 조용히 실패한다 (2026-09-23)

46~90일 복귀 캠페인을 눌렀다. 대상 47명, 실제로 나간 것 **22통.**

관제탑은 성공으로 보였다. 나간 통수를 세어 보고서야 알았다.

못 받은 25명이 누구인지가 원인을 알려 줬다.

```
보낸 쪽 공백: 46 48 48 56 57 60 62 62 66 66 67 68 69 70 71 71 72 72 75 82 86 88
안 간 쪽 공백: 46 46 47 48 49 55 56 61 62 62 63 63 64 66 67 67 69 70 70 73 78 80 81 84 89
```

**두 분포가 겹친다.** 조건으로 걸러진 것이면 한쪽으로 쏠렸을 텐데 그렇지 않다 —
무작위로 실패했다는 뜻이고, 그건 보내는 방식의 문제다.

```js
Promise.allSettled(targets.map(...))   // 47개 연결을 동시에 연다
```

Gmail 이 동시 연결을 끊는다. **자동 발송 경로는 처음부터 for 루프였고, 수동
경로만 병렬이었다.** 같은 일을 하는 두 경로가 다른 방식을 쓰고 있었다.

**규칙: 바깥 서비스로 나가는 N건은 한 줄로 세워 보낸다.** 메일·푸시·API 호출
전부. 병렬이 빠르지만, 빠른 대신 절반이 사라지면 그건 빠른 게 아니다.

**그리고 재시도가 가능해야 한다.** 22통이 나가고 25통이 실패했는데 다시 누르면
이미 받은 22명이 한 통 더 받는다. 그래서 **오늘 이미 보낸 사람은 건너뛴다.**
"예전에 받았으면 영영 제외" 가 아니라 **오늘만** 본다 — 캠페인은 자동 발송이
포기한 분들께 보내는 일이라, 과거 이력으로 막으면 캠페인 자체가 성립하지 않는다.

**드러난 방식도 적어 둔다.** 이번에도 화면은 아무 말이 없었다. 회원이
"잘 나갔는지 확인해 줘" 라고 해서 세어 봤고, 그래서 알았다. **보내는 일은
보낸 뒤에 센다.** 267·266 과 같은 줄기다 — 성공 화면과 실제 결과는 다른 것이다.

---

## 270. 시간이 지나면 틀려지는 값은 저장하지 않는다 (2026-09-23)

`users/{uid}.currentStreak` 은 **기록을 저장할 때만** 갱신됐다. 그만둔 사람에게는
갱신되는 순간이 오지 않으므로 값이 마지막 기록일에 멈춘 채 남았다.

```
currentStreak > 0 인 회원            121명
  어제·오늘 기록함 (연속이 살아 있음)  14명
  마지막 기록이 46일 넘게 지남         81명
  최악: 180일 전에 멈췄는데 값은 2일
```

**저장된 값의 뜻은 '오늘의 연속' 이 아니라 '`lastLogDate` 시점의 연속' 이었다.**
둘을 같은 것으로 읽는 자리가 여섯 곳 있었고, 그중 하나는 회원에게 그대로 나가는
처방 축하 카드였다 — 46일 쉰 분께 "30일 연속으로 기록하고 계십니다" 를 보낼 수
있었다.

### 리셋 자리를 찾다가 알게 된 것

처음에는 "어디서 0 으로 되돌려야 하나" 를 찾았다. 그런 자리가 없었다.

**값을 틀리게 만드는 것이 사건이 아니라 사건의 부재이기 때문이다.** 기록을 저장할
때 리셋하는 방법은 그만둔 사람에게 아무 일도 하지 않는다 — 그 사람은 저장을 안
한다. 매일 밤 전체를 쓸어도 다음 날이면 같은 문제로 돌아온다.

**규칙: 시간이 지나는 것만으로 틀려지는 값은, 저장된 사실이 아니라 읽을 때 구하는
파생값으로 다룬다.** 저장해야 한다면 **짝이 되는 시각을 반드시 함께 저장하고**,
읽을 때 둘을 같이 본다. 여기서는 `lastLogDate` 가 이미 있었다 —
`(currentStreak, lastLogDate)` 쌍은 스스로를 설명한다.

### 찾는 법

파생값을 담은 필드를 `grep` 한 다음, **쓰는 곳과 읽는 곳의 수를 센다.** 쓰는 곳이
하나뿐인데 읽는 곳이 여섯이면 거의 항상 이 모양이다. 이 필드는 쓰는 곳이
`refreshMilestones` 하나뿐이었다 — **앱이 불러 줘야 갱신되는 서버 파생값**이라는
뜻이었고, 앱을 안 여는 사람에게는 영영 갱신되지 않았다.

### 백필은 고치는 일이 아니다

낡은 107건을 0 으로 되돌리는 스크립트를 썼지만, **그건 치우는 일이지 고치는 일이
아니다.** 내일 또 누군가 쉬면 그 사람 값은 다시 낡는다. 고친 것은 읽는 쪽이다.
백필을 주기적으로 돌려서 문제를 덮지 않는다.

그래도 한 번은 돌린다 — 저장된 값이 사실처럼 남아 있는 한, 새로 생긴 읽기는 같은
실수를 처음부터 다시 한다.

### 방어를 덧댈 때 재료를 확인한다

축하 카드에 "연속이 살아 있나" 확인을 덧대면서 처음엔 `awardedPoints` 합으로
판단했다. **주간 처방 대기열은 문서를 줄여 실어 보내느라 `awardedPoints` 를 아예
싣지 않는다.** 그대로 뒀으면 그 경로에서 축하가 **통째로 사라지고도 아무 신호가
없었을 것이다** — 테스트가 잡아 줬다.

막아야 하는 것이 '간격' 인데 '점수' 로 판단하면, 재료가 점수를 안 실어 주는 경로
에서 조용히 전부 탈락한다. **확인을 덧댈 때는 그 확인이 보는 필드가 모든 호출
경로에 실제로 실리는지 본다.**

---

## 271. 배포의 성공은 종료 코드가 아니라 서빙되는 파일로 판단한다 (2026-09-23)

`currentStreak` 수정을 배포하면서 **성공처럼 보였는데 실패한 경우가 두 번** 있었다.
둘 다 종료 코드는 0 이었다.

**1. 파이프가 실패를 삼켰다.** 스테이징에 `firebase deploy ... | tail -60` 으로
돌렸다. 워크트리에 `functions/node_modules` 가 없어 CLI 가 소스를 못 읽고
`Error: An unexpected error has occurred.` 로 멈췄는데, 파이프라인의 종료 코드는
**마지막 명령인 `tail` 의 0** 이었다. 아무것도 안 올라갔다.

**2. 파이프가 없어도 0 이었다.** 운영 배포에서 함수 95개 중 몇 개가
`429 Quota exceeded — Per project mutation requests per minute per region` 에
걸렸다. CLI 가 재시도했지만 `cleanupExpiredRewardCoupons` 하나가 끝내 실패했고,
**그 때문에 hosting 은 파일 업로드만 되고 릴리스되지 않았다.** 출력에
`Deploy complete!` 도 `release complete` 도 없었는데 종료 코드는 0 이었다.
운영 화면은 여전히 옛 버전이었다.

```
hosting[habitschool]: file upload complete   ← 여기까지는 됐다
functions: failed to update function ...     ← 하나가 끝내 실패
(release complete 없음, Deploy complete! 없음)
[exited with code 0]                          ← 그런데 0
```

### 규칙

- **배포 명령 뒤에 파이프를 붙이지 않는다.** 출력이 길면 파일로 받아 따로 읽는다
  (백그라운드 실행이면 원래 파일로 떨어진다).
- **성공 판정은 세 가지를 다 본다:** 출력에 `release complete` 와 `Deploy complete!`
  가 있는가, `failed to update` 가 재시도 뒤에도 남았는가, 그리고
  **서빙되는 `sw.js` 의 `CACHE_NAME` 과 `index.html` 의 `?v=` 가 올린 버전인가.**
- **429 가 나면 전체를 다시 올리지 않는다.** 실패한 함수만 골라
  `--only hosting,functions:<이름>` 으로 올린다. 전체를 다시 올리면 같은 한도에
  또 걸린다.

### 주소를 맞게 본다

서빙 확인을 `habitschool-8497b.web.app` 에서 했더니 `v97` 이 나와 잠깐 헷갈렸다.
그건 **오래된 기본 사이트**다. 배포 대상은 hosting 타깃 `app` → 사이트
`habitschool` 이고, 운영 주소는 **`https://habitschool.web.app`** 이다
(`sitemap.xml` 에도 이 주소가 있다). 스테이징은 `https://habitschool-staging.web.app`.

### 워크트리에서 배포할 때

워크트리에는 소스만 오고 `functions/node_modules` 는 따라오지 않는다. 배포 전에
`functions/` 에서 `npm install` 을 한 번 한다. 운영 DB 스크립트도 같은 이유로
`firebase-admin` 을 못 찾는다 — 그때는 `NODE_PATH` 로 본 체크아웃의
`functions/node_modules` 를 가리키면 된다.

같은 줄기: 266(서빙되는 버전을 눈으로 본다), 2026-08-15 의 `.catch(() => {})`.
**성공 신호와 실제 결과는 다른 것이다.** 이번에는 성공 신호조차 없었는데 0 이 나왔다.

---

## 272. 같은 창이 또 뜨면, 고치기 전에 서버에 그 기록이 있는지부터 본다 (2026-09-23)

"약관 동의 창이 또 떴다" 가 운영 앱에서 세 번 왔다 (9/18 v415, 9/20 v419,
9/23 v433). 그사이 두 번 고쳤다 — 9/18 저장 시한, 9/21 "캐시가 답하면 묻지 않는다".
9/21 수정의 근거가 된 제보("새로고침하면 안 떠")는 **스테이징**이었고, 운영
계정에는 그 전제가 맞지 않았다.

9/23 에 서버를 직접 읽었다. 이 계정의 동의 기록은 네 항목 모두
`firstAgreedAt = 2026-09-23T04:56:08Z` — 제보 1분 전이었다. 동의 창은 서버가
답했을 때만 열리고(`resolveLatestUserDocData` · `scheduleConsentRecheck`),
consents 를 지우는 경로는 앱·함수·관제탑·스크립트 어디에도 없다. 그러니
**그 전까지 운영 서버에는 기록이 없었다.** 창은 매번 맞게 떴고, 9/18·9/20 의
동의는 이 기기에서 서버에 닿지 않았다 (261 과 같은 끝나지 않는 쓰기).
운영 Firestore 는 메모리 캐시라 앱을 닫으면 대기 중인 쓰기는 사라진다.

같은 날 활동 회원 22명의 첫 동의일이 9/22~23 에 14명 몰려 있었다. 지워진 것이
아니다 — 9/21 수정이 서버에 한 번 더 묻게 되면서 **기록 없이 지나가던 회원을
그제야 붙잡은 것**이다. 지금은 최근 30일 기록 회원 37명 전원이 유효한 동의를 갖고 있다.

**규칙: 같은 증상이 다시 오면 코드보다 서버의 그 문서를 먼저 읽는다.**
화면이 틀렸다고 가정하고 고친 것이 두 번이었다. 데이터가 "화면이 맞았다" 고
말하고 있었다.

**다음에 또 뜬다면** 이번에는 기록이 서버에 있다(9/23 확인). 그때 창이 뜨면
그것은 처음으로 **지워진** 경우이므로 원인이 다르다 — 그 문서의 consents 부터 본다.

## 2026-09-24 — 해빛스쿨은 최석재가 만든 것 (채널이 만든 것이 아님)
- 실수: 소개 문구를 "유튜브 채널 「최석재의 골든타임」에서 만든 서비스"로 씀. 채널은 만든 주체가 아니다.
- 규칙: 만든 사람은 **응급의학과 전문의 최석재 본인**. 유튜브 채널 「최석재의 골든타임」(@Doctors0)은 그를 찾는 곳으로만 언급한다.
- 앱 문구·SNS 원고 모두 같은 원칙.

## 2026-09-24 — 브런치 글에는 초대 링크 위에 "초대 이미지"를 넣는다
- 실수: 브런치 2편을 원고(.md)만 보고 올려서, 1편에 있던 초대 이미지(「초대장 도착 — 당신의 건강을 위해 초대합니다」)를 빠뜨림. 사용자가 발견.
- 원인: 1편 게시 때 원고 밖에서 추가한 요소였는데 원고·todo 어디에도 적혀 있지 않았다.
- 규칙: **새 편을 올리기 전에 직전 편의 게시된 글 구조(이미지·링크 카드 위치)를 읽어 보고 같은 틀을 맞춘다.** 원고가 게시물의 전부가 아니다.
- 초대 이미지 원본: t1.kakaocdn.net/brunch/service/user/2wi/image/ByEVfn4-6d3ny9nearsRsbLJEj8.png — 브런치 편집기에 `<img src=...>` 를 paste 하면 브런치가 다시 올려 들어간다. 배치: 본문 → 초대 이미지 → 빈 줄 → "→ 초대 링크" (링크 카드는 브런치가 자동으로 붙임).

## 2026-09-24 — 배포는 커밋된 것에서 한다 (작업 폴더에서 하지 않는다)
- 실수: 스테이징 hosting 을 작업 폴더에서 배포해, 다른 세션이 커밋하지 않은 `marketing/` 의 홍보 초안(.txt·.jpg)이 스테이징 주소에 공개됐다. hosting 은 저장소 루트를 통째로 올리고, 제외 목록에 없는 것은 전부 나간다.
- 원인: 같은 저장소를 여러 세션이 동시에 쓰는데, `git status` 의 `??` 를 "내 것 아님"으로만 읽고 "배포에 실린다"로 읽지 않았다.
- 규칙: **배포 전 `git status` 에 커밋 안 된 파일이 있으면 HEAD 의 깨끗한 사본(`git worktree add --detach`)에서 배포한다.** 새 최상위 폴더가 생기면 `firebase.json` hosting 제외 목록에 들어가야 하는지 본다(`marketing/**` 는 `59ac05d` 에서 넣었다).

## 2026-09-26 — 동의 기록의 firstAgreedAt 은 "원래 없었다"의 증거가 아니다
- 실수: 정명희 님 제보(동의창이 불안정)를 보고 서버 동의 기록의 firstAgreedAt 이 제보 3분 전이라 "그전엔 기록이 없었다 → 창이 뜬 건 정상"으로 판단해 사람에게 넘겼다. 같은 날 사장님 계정에서도 같은 제보가 왔다.
- 원인: firstAgreedAt 은 **창을 연 순간 앱이 본 기록**을 기준으로 정해진다. 앱이 기록을 잘못 읽어 "없음"이라고 보면, 그날 시각이 새로 찍힌다. 판단이 틀렸을 때와 기록이 정말 없었을 때가 똑같이 보인다.
- 규칙: **동의 기록이 원래 있었는지는 읽기 시점 조회(readTime, 1시간 안)로만 확인한다.** 그 시간이 지났으면 "모름"으로 두고, 같은 증상이 반복되면 앱 쪽 판단을 의심한다. 9/24 에는 readTime 으로 서버 기록이 멀쩡했다는 것까지 확인했었다.
- 고친 것: 동의창은 서버 함수 `getMyConsents`(관리자 권한으로 직접 읽음)가 "없다"고 할 때만 띄운다. 기기 SDK 의 fromCache·getDocFromServer 로 두 번 막았는데도 새어 나왔다.

## 2026-09-26 — Bash 도구로 넘긴 스크립트 안의 `\n` 이 실제 줄바꿈이 될 수 있다
- 실수: heredoc 으로 넘긴 python 코드 안 JS 문자열의 `\n` 이 파일에 실제 줄바꿈으로 들어가, functions/runtime.js 가 문법 오류가 됐다(로드 검사로 발견).
- 규칙: **코드에 `\n` 같은 이스케이프를 넣는 편집은 Edit/Write 도구로 하거나, 스크립트에서 `String.fromCharCode(92)` 로 만든다.** 편집 뒤에는 `node -e "require('./functions/runtime.js')"` 처럼 바로 로드해 본다.

## 2026-09-26 — 번역하기 전에 그 화면이 영어 앱에 나오는지부터 본다
- 실수: 혈액검사 카드를 영어로 바꿔 v456 으로 운영까지 올렸는데, 영어 앱 프로필은 별도 화면(`.english-profile-shell`)이고 나머지 프로필 카드는 `styles-en.css` 의 `html.locale-en #profile > :not(.english-profile-shell) { display:none }` 로 전부 숨겨져 있다. 사용자가 "영어 앱에는 그 카드가 없다"고 지적.
- 원인: 카드 DOM 을 JS 로 읽어 "한글 0개"를 확인했을 뿐, 화면에 보이는지(getComputedStyle / offsetParent)는 확인하지 않았다. 숨은 요소도 textContent 는 읽힌다.
- 규칙: **영어화 요청은 먼저 영어 앱에서 그 화면에 실제로 들어가 보이는지 확인한다.** 검증도 textContent 가 아니라 보이는 요소(offsetParent !== null)로 한다.

## 2026-09-27 — "문서가 없으면 새 회원" 은 다른 쓰기 하나에 무너진다
- 사고: 9/20 에 앱을 열자마자 회원 문서에 settings.lastWebOpenDate 를 merge 로 쓰는 기록(recordWebPlatform)을 넣었다. 이 쓰기가 로그인 처리보다 먼저 문서를 만들어, 9/21~9/26 가입자 11명 전원이 "기존 회원" 으로 처리됐다 — createdAt 없음, 초대 연결 없음, 첫 기록 축하 없음. 초대 링크 클릭은 늘었는데 초대 가입은 0명. 6일간 아무도 몰랐다.
- 규칙: **회원 문서(users/{uid})에 새로 쓰는 코드를 넣을 때, 그 쓰기가 가입 처리보다 먼저 돌 수 있는지 본다.** 새 회원 판단은 문서 유무가 아니라 createdAt 유무 + 계정 생성 시각(user.metadata.creationTime)으로 한다(v457).
- 감시: 가입 수와 createdAt 이 있는 새 문서 수는 같아야 한다. 초대 숫자가 며칠째 그대로면 의심한다.

## 2026-09-30 — 같은 주소에 새 파일을 덮어쓰면 휴대폰은 옛 파일을 튼다
- 사고: 로그인 화면 영상을 무음 판에서 음악 판으로 바꾸면서 파일 이름을 그대로 뒀다. 전에 영상을 받아 둔 휴대폰은 무음 판을 다시 틀어, 소리 단추를 눌러도 아무 소리가 나지 않았다. 점검용 브라우저에서는 새 파일을 받아 멀쩡해 보였다.
- 규칙: **영상·이미지처럼 ?v= 가 붙지 않는 정적 파일의 내용을 바꾸면 파일 이름을 바꾼다.** 점검은 한 번도 안 받아 본 브라우저가 아니라, 옛 판을 이미 받은 기기 기준으로 생각한다.

## 2026-10-01 — 폐지 예정이라는 신호를 먼저 지우면, 아직 그 신호로만 오는 경우가 멈춘다
- 사고: 구글 원탭의 "못 띄움" 신호(isNotDisplayed)가 FedCM 에서 폐지된다는 안내를 보고 v478 에서 읽기를 지웠다. 그런데 원탭을 한 번 닫아 쉬는 동안에는 구글이 바로 그 예전 신호만 보냈다. 아무 갈래로도 가지 않아 삼성 인터넷의 로그인 버튼이 "로그인 확인 중..." 으로 잠긴 채 멈췄고, 운영(v479)에도 나가 있었다.
- 규칙: **폐지 예정 신호는 대체 경로가 실제로 오는 것을 확인하기 전까지 지우지 않는다.** 경고를 없애는 것은 목표가 아니다.
- 규칙: **바깥(구글 창, 결제창, 권한 창)의 응답을 기다리는 곳에는 반드시 최대 대기 시간을 둔다.** 응답이 안 오는 경우를 "없다" 고 가정하지 않는다. 버튼을 잠갔으면 푸는 길이 시간으로도 있어야 한다.
- 확인: 원탭을 바꾸면 "창을 닫은 직후 다시 누르기" 까지 휴대폰에서 해 본다 — 쿨다운 상태는 그때만 재현된다.

## 2026-10-01 — AI 내레이션은 한 번에 이어서 만든다. 줄마다 따로 만들면 목소리가 줄마다 바뀐다
- 실수: 쇼츠 내레이션 타이밍을 맞추려고 Flova 에 9줄을 줄마다 별도 파일로 만들게 했다. 같은 목소리를 지정할 방법이 없어 줄마다 다른 사람 목소리가 됐고, 사용자가 "음성이 다 다르다"고 지적. "해빛스쿨" 은 세 버전 모두 "햇빛스쿨" 로 읽혔다.
- 규칙: **TTS 는 전체 대본을 한 번에, 줄 사이에 쉼을 두고 생성한 뒤 쉼을 기준으로 잘라 배치한다.** 줄별 재생성은 목소리 고정(voice id)이 확인될 때만.
- 규칙: **고유명사가 실제 단어와 닮았으면(해빛→햇빛) 대본에는 발음대로 적는다(해빗스쿨).** 자막·화면 글씨만 바른 표기로 둔다.
- 확인: 나는 소리를 들을 수 없다. 목소리·발음은 사람이 들어야 하는 항목이라, 배치 전에 들어 볼 파일을 먼저 건넨다.
- 2026-10-02 추가: 영어판을 "40대 남성"으로 요청했는데 여성 목소리가 왔고, 듣지 못하는 나는 그대로 넘겼다. 사용자가 지적.
- 규칙: **새 녹음은 넘기기 전에 음높이를 잰다** (`marketing/video/flova_shorts_v1/work/pitch.py`, 중앙 F0 — 남성 85~155Hz, 여성 165~255Hz). 요청한 성별과 다르면 넘기지 말고 다시 만든다.
- 2026-10-02 추가: 2편 딸 내레이션은 8줄 중 4줄이 빠진 채 왔다(길이 16.7초로 의심, 음성 인식으로 확인). 엄마 목소리는 347Hz로 아이처럼 높았다.
- 규칙: **녹음은 음높이 + 받아쓰기(`work/transcribe.py`, faster-whisper small)로 검사한다.** 줄이 다 있는지, 나이·성별이 맞는지(60대 여성은 대략 170~230Hz) 확인한 뒤에만 쓴다.

## 2026-10-06 — 날짜 칸만 보고는 화면이 어느 날의 것인지 알 수 없다
- 사고: 날짜를 바꾸면 전날 식단 사진이 새 날짜 화면에 남았고, 한 회원의 10/3 기록은 10/2 저장 4초 뒤에 10/2 사진으로 채워져 생겼다(제보 4건). 날짜 칸은 누르는 즉시 새 날짜가 되지만 화면은 새 날짜를 다 읽은 뒤에야 바뀐다. 느린 연결·업로드 중 "화면 보존" 이 그 틈을 늘렸고, 저장은 화면의 사진을 날짜 칸의 날짜로 적었다.
- 규칙: **화면을 그린 날짜를 따로 적어 두고(_dailyLogScreenDateStr), 다른 날의 화면은 보존하지도 저장하지도 않는다.** "보존" 조건을 새로 넣을 때는 날짜가 바뀌는 경우를 먼저 생각한다.
- 확인: 이런 제보는 화면이 아니라 서버 기록부터 읽는다 — 두 날짜 문서의 사진 경로가 같은지, 생긴 시각이 언제인지.

## 2026-10-06 — 바깥 서비스 탓으로 돌리기 전에 우리 앱부터 의심한다
- 실수: "삼성헬스 8107 인데 다시 가져와도 7962" 제보를 보고 "삼성헬스가 Health Connect 에 늦게 넘겨서" 라고 근거 없이 단정해 사람에게 넘겼다. 사용자: "삼성헬스와 헬스커넥트는 거의 같은 숫자를 보여주고 있었어."
- 규칙: **바깥 서비스(삼성헬스, 구글, SDK)의 지연·결함이라고 쓰려면 그 근거(값·로그·재현)를 함께 적는다.** 근거가 없으면 "모름" 이라 쓰고, 둘 중 어느 쪽인지 가를 기록부터 남긴다(v492 의 다시 가져오기 판정처럼).

## 2026-10-06 — 반쪽 회원 문서: merge 쓰기만 있는 문서는 캐시에서 반쪽으로 읽힌다
- 사고: 닉네임이 풀리고 식단 방법이 "선택 안 함" 으로 보였다. 서버에는 둘 다 있었다. 휴대폰 캐시의 회원 문서가 앱이 merge 로 쓴 몇 칸(알림 토큰·설정)뿐이었고, 서버 재조회가 실패하면 그 반쪽을 썼다. 같은 제보마다 "[consent] 기기가 본 동의 기록이 서버와 달라" 가 찍혀 있었다 — 그 경고가 반쪽 문서의 신호였다.
- 규칙: **캐시 답에 꼭 있어야 할 칸(coins 등)이 없으면 반쪽으로 보고, SDK 가 실패하면 REST 로 다시 읽는다.** 반복해서 찍히는 경고는 무시하지 말고 원인을 따라간다.

## 2026-10-07 — "아침 칸"이라고 줄여 말하지 않는다
- 사고: 체성분 사진을 넣는 곳을 "앱의 아침 칸"이라고 보고했더니, 사용자는 식단의 아침 식사 칸으로 알아들었다. 실제 위치는 식단 탭의 "⚖️ 아침 공복 지표 기록" 카드(체중·혈당·혈압) 안 "🧬 체성분 체중계를 쓰신다면" 줄이다(index.html #morning-body-composition-input, v450).
- 규칙: **화면 위치는 앱에 보이는 이름 그대로 쓴다** — 탭 → 카드 제목 → 버튼 이름. 식단 탭에는 아침 식사 칸과 아침 공복 지표 칸이 함께 있으니 "아침 칸"처럼 줄이지 않는다.

## 2026-10-07 — 쓰레드 사진은 첫 글에
- 사고: 5편 쓰레드에서 사진 읽은 결과 캡처를 내용이 맞는 3번 글에 붙였다. 피드에는 첫 글만 보이므로 사진이 노출되지 않는다(사용자 지적).
- 규칙: **쓰레드 연결글의 사진은 첫 번째 글에 붙인다.** 내용상 어울리는 위치보다 노출이 먼저다.

## 2026-10-07 — Windows 에서 Python 으로 파일을 고치면 줄바꿈이 CRLF 로 바뀐다
- 사고: `open(p,'w')` 텍스트 모드로 index.html·app-core.js 등을 다시 쓰자 LF 파일 전체가 CRLF 로 바뀌어 diff 가 수만 줄이 됐다.
- 규칙: **저장소 파일은 바이트로 읽고 쓰거나(`open(p,'rb')`/`'wb'`) `newline=''` 를 준다.** 고친 뒤 `git diff --stat` 줄 수가 고친 양과 맞는지 본다.

## 2026-10-07 — 본서버 배포 직전에 그 사이 들어온 커밋을 본다
- 사고: 사용자가 "본서버"라고 한 건 모아보기 페이지(정호 이야기 오프닝) 하나였는데, 스테이징 확인 뒤 다른 작업이 v496(대사건강 점수 혈당 읽기·체성분 "체중" 중복)을 커밋해 두었다. 배포 대상 diff 를 배포 명령과 한 줄에 묶어 돌려서, 목록을 보기 전에 v496 까지 본서버에 나갔다.
- 규칙: **본서버 배포 전에 `git log <사용자가 스테이징에서 본 커밋>..HEAD` 를 따로 돌리고, 내 변경 말고 다른 커밋이 있으면 배포하지 말고 사용자에게 먼저 묻는다.** 확인 명령과 배포 명령을 한 번에 실행하지 않는다.

## 2026-10-13 — 바꿔 끼운 옛 Firestore 인스턴스는 조용해지지 않는다
- 사고: SDK 가 무너지면 인스턴스를 새로 바꿔 끼우게 하고(v499), 바꾼 직후 10초만 같은 오류를 무시했다. 그런데 떼어 낸 옛 인스턴스는 정리도 깨진 큐에 막혀, 열린 연결이 20~30초마다 같은 targetId 로 몇 분씩 같은 오류를 냈다. 그걸 "새것도 무너졌다" 로 세어 세 번을 채우고 새로고침 안내가 다시 떴다(스테이징 제보, 수면 저장 뒤).
- 단서: 제보 콘솔의 **targetId 가 바뀌지 않았다.** 새 인스턴스라면 번호가 처음부터 다시 시작한다.
- 규칙: **오류의 주인을 시간으로 짐작하지 않는다.** 출처가 문장에 없으면 지금 것에게 직접 물어 확인한다(서버의 대답은 거절이라도 살아 있다는 증거). 회복 장치를 만들면 "떼어 낸 옛것이 계속 떠들 때" 를 테스트에 넣는다.

## 2026-10-29 — 정적 페이지 하나라도 배포 전에 전체 테스트를 돌린다
- 사고: 카톡 공유용 `play.html` 을 추가하면서 에뮬레이터로 주소·OG 태그만 확인하고 본서버까지 올렸다. `tests/clean-url-cache-headers.test.js` 는 루트 html 이 늘면 `firebase.json` 캐시 금지 목록에도 넣으라고 요구하는데, 전체 테스트를 안 돌려서 놓쳤다(같은 날 다른 작업의 전체 테스트에서 드러남).
- 규칙: **파일을 하나 더하는 것뿐이어도 커밋 전에 `npx vitest run` 전체를 돌린다.** 이 저장소의 테스트는 "새 파일이 생기면 목록에도 넣어라" 류가 많다.

## 2026-10-29 — 탈퇴 삭제 목록은 규칙 파일에서 뽑아 대조한다
- 사고: `functions/account-deletion.js` 의 컬렉션·Storage 목록을 손으로 고르는 동안 감사 일기(`daily_logs/*/private/mind`, 부모만 지워서 남음), 포인트 원장, 오류 제보, 체성분 사진 등 열 곳이 탈퇴 뒤에 남았다. 방침에는 "예외 없이 지체 없이 파기" 라고 적혀 있었다.
- 규칙: **새 컬렉션·Storage 경로를 만들면 탈퇴 때 지울지, 왜 안 지우는지를 같이 정한다.** `tests/account-deletion.test.js` 가 `firestore.rules`·`storage.rules` 의 모든 경로를 대조하므로, 거기서 깨지면 목록에 넣거나 안 지우는 이유를 적는다. 문서를 지워도 하위 컬렉션은 남는다는 것도 잊지 않는다.

## 2026-10-30 — 앱 셸을 거쳐 돌아오는 흐름은 휴대폰에서 실제로 돌려 보고 "고쳤다" 고 한다
- 사고: Health Connect 체성분 복귀 뒤 카드로 안 간다는 제보를 "동의 묶음이 아직 감춰져 있어 스크롤이 헛돈다" 로 짐작하고, 브라우저 창에서 주소를 손으로 만들어 확인한 뒤 v560 을 본서버에 올렸다. 대표가 다시 해 보니 그대로였다. 휴대폰에 개발자 도구를 붙여 보니, 셸이 복귀 주소에 걸음수 자동 동기화를 덧붙여 `focus=health-connect-body` 가 `health-connect-steps` 로 덮여 있었다 — 값도 안 채워지고 있었다. 셸의 `skipAutoHealthSync` 는 어디서도 읽히지 않는다.
- 방법: USB 디버깅 → `adb shell cat /proc/net/unix | grep devtools_remote` 로 크롬 소켓(`chrome_devtools_remote_<pid>`, TWA 페이지는 이쪽에 있다)을 찾아 `adb forward` → CDP 로 붙어 `Page.addScriptToEvaluateOnNewDocument` 로 스크롤 호출·화면 위치를 기록하고, `Runtime.evaluate` 로 버튼 함수를 불러 실제 흐름을 돌린다. 실제로 돌아온 주소(NAV)를 먼저 본다.
- 규칙: **셸이 만드는 주소는 짐작하지 말고 휴대폰에서 실제로 돌아온 주소를 본다.** 손으로 만든 주소로 한 확인은 "고쳤다" 의 근거가 아니다. 회원이 휴대폰을 쓰는 중이면 앱을 앞으로 끌어오지 않는다.

## 2026-10-30 — 플레이용 AAB 는 늘 쓰던 자리·이름에 둔다

워크트리에서 1.0.13 을 빌드해 `docs-out/android/habitschool-1.0.13-16.aab` 로 따로 두었더니, 대표가 늘 올리던
`android/app/build/outputs/bundle/release/app-release.aab` 가 아니라 헷갈렸다. 사람이 손으로 가져가는 결과물은
어디서 빌드했든 **늘 쓰던 경로·이름에 덮어 두고** 그 경로를 알려 준다. 새 자리를 만들려면 먼저 묻는다.

## 2026-11-02 — 보고는 단순하고 기억하기 쉽게

대표: "메세지가 너무 복잡하다. 단순하고 기억하기 쉽게 설명하는 걸 원칙으로." 표·여러 단계 목록·조건·예외를 한 번에
늘어놓으면 무엇을 기억하고 정해야 하는지가 흐려진다. **결론 한 줄을 먼저**, 목록은 3개 안쪽, 코드 이름은 물을 때만,
정할 것은 한 번에 하나.

## 2026-11-06 — 앱에 없는 기능을 코드만 보고 "빠졌다" 고 쓰지 않는다

공유 대기시간 계획에 "마음 사진은 시트·분류에 칸이 없어 회원이 수면을 찾아 눌러야 한다" 고 적고 고칠 방법까지 올렸다. 대표: "마음은 사진이 없어. 마음탭에서 사진을 공유받으면 그건 수면기록이야." 요청 문장의 "마음 사진" 을 그대로 받아 칸이 빠졌다고 짐작한 것이다.
**요청에 나온 말과 코드가 어긋나면 코드가 틀렸다고 단정하지 말고, 그 기능이 원래 있는지부터 확인한다.** 코드에 없는 것은 빠진 것일 수도, 없는 것이 맞을 수도 있다.

## 2026-11-06 — 함수를 혼자 띄우는 길은 로그인한 호출까지 진짜로 돌려 본다

공유 함수가 자기 코드만 읽고 뜨게 바꾸면서 저장소 준비를 `admin.apps.length` 로 판단했다. firebase-functions 가 로그인 확인용 앱을 자기 이름으로 만들어서, 로그인한 호출마다 기본 앱 없이 조건을 통과해 "default app does not exist" 로 죽었다. 전체 테스트 통과, 저장소 실시험 10/10, 코드 검토, 로그인 없는 호출 시험을 모두 지났다 — 모두 가짜 저장소를 쓰거나 로그인 전에 끝나는 길이었다. 스테이징에서 로그인한 채 공유를 끝까지 돌리자 바로 나왔다.
**배포 후 "응답이 온다" 는 함수가 산 것이지 일이 되는 것이 아니다. 로그인이 필요한 함수는 로그인한 호출로 확인한다. Firebase 기본 앱이 있는지는 이름(`[DEFAULT]`)으로 본다.**

## 2026-11-07 — "만들었나" 는 설계 커밋 설명이 아니라 그 뒤 커밋과 화면에서 확인한다

대표가 "그 전에 개발한 가이드가 작동을 안 하나?" 고 묻자 11/2 설계 커밋 설명("No code yet")만 보고 "가입 화면 첫 기록은 제안만 하고 안 만들었다",
그것도 대표가 이미 버린 감사 한 줄 안으로 답했다. 실제로는 같은 날 대표 결정(설계 문서 8절)대로 v567 에 "📸 오늘 먹은 사진 올리기" 로 만들어져 있었다.
대표: "감사 한줄은 우리 앱의 장점이 아니야." **기능이 있는지 답하기 전에 설계 문서의 결정 절과 그 뒤 커밋(`git log 설계커밋..origin/main`), index.html 을 본다.**
첫 기록은 식단 사진이다 — 감사 한 줄·명상을 쉬운 첫 기록으로 내세우지 않는다.

## 2026-11-12 — 문구 승인은 스테이징 확인이 아니다

오래 쉰 단골 편지: 함수만 스테이징에 올리고, 관제탑 버튼(admin.html = hosting)은 스테이징에 올리지 않은 채
대표가 운영 데이터 미리보기로 **편지 문구**를 승인하자 운영 배포로 넘어갔다. 대표: "스테이징을 먼저 올리고 확인받는 과정 빼먹었네?"
**운영을 묻기 전에, 바뀐 것의 배포 대상(hosting·functions) 전부가 스테이징에 올라가 있는지 확인하고, 스테이징 주소를 알려 대표가 거기서 본 뒤에 운영을 묻는다.**

## 2026-11-23 — 버전 그대로는 "정말 작은 수정" 일 때만

첫 기록 결과 창 선택 기록(새 저장 값)·관제탑 새 줄·알림 문구를 함께 바꾸고 "버전 612 그대로" 로 운영을 물었다.
11-22 "자꾸 올리지 말고 612로" 를 기본값으로 넓혀 읽은 것이다. 대표: "버전은 정말 작은 변경인 경우만 그대로. 작지 않은 변화인 경우엔 버전을 올려야지."
**운영에 나갈 묶음마다 "정말 작은가" 를 묻고, 새 기능·새로 저장하는 값·여러 파일에 걸친 변경이면 한 칸 올린다. 애매하면 올린다.**

## 2026-11-25 해빛 코칭 — 앞 주가 빈 회원에게 "3주차부터·한 달간"
- 증상: 11/13~18 입학 회원의 4주 중 앞 2주가 비어 있었고, AI 초안이 "3주차부터 기록 시작", "마지막 주에 급증", "지난 한 달간" 이라고 썼다. 대표는 모두 "해빛스쿨 입학 후 최근 N주 기록만 있네요." 로 고쳐 보냈다.
- 규칙: 기간을 통째로 AI 에 줄 때, **첫 기록 전의 빈 칸은 '안 함'이 아니라 '아직 오기 전'** 이다. 문장을 다듬지 말고 재료에서 뺀다(coachingPromptData). 가입일로 '입학 후' 와 '쉬었다 돌아온 분' 을 가른다.
- 대표가 고친 글에서 함께 배운 것: 숫자 하나(한 주 300~500분), 기준을 숫자로(수면 최소 7시간), 운동이 많으면 무릎·관절 한 마디.

## 2026-11-25 주간 처방 — "상위 94%"·"상위 0%" 가 칭찬으로 나감
- percentile 은 "나보다 못한 회원 비율" 이다. 100 - p 로 바꾸면 꼴찌 쪽이 "상위 94%", 1등이 "상위 0%" 가 된다. 회원 문장에는 상위 30% 안쪽만, 최소 1%. 수면은 순위를 쓰지 않는다(9시간 넘으면 나쁜 쪽).
- 상대 변화 2% 문턱만으로는 걸음수 175보도 칭찬이 된다. 날마다 크게 흔들리는 값은 절대 최소폭(걸음 500보·수면 30분)을 둔다.
- 늘었어도 기준 아래면 "확실히 도움이 됩니다" 가 아니라 다음 목표를 말한다.

## 2026-11-30 업데이트 노트 제목 — 기능 나열 제목은 "뭔 소린가" 한다
- 증상: v624 네이버 제목 "갤럭시워치 수면·달리기 기록, 캡처 없이 AI 분석까지 받아요" 를 대표가 반려. "앗 이건 꼭 읽어봐야겠다" 싶은 제목이어야 한다.
- 규칙: 제목은 독자가 궁금해할 질문·의외의 사실 하나로 연다(예: "깊은 잠 25%면 부족한 걸까요?"). 기능 이름을 늘어놓지 않는다. [해빛스쿨 업데이트] 꼬리표는 뒤로.
- 제목의 답은 본문 첫 단락에서 바로 준다. 재료는 CHANGELOG·커밋에 있는 사실만(과장·공포 금지). 페북·인스타·쓰레드의 첫 줄도 같은 훅으로 연다.

## 2026-12-01 칭찬·경고 기준 — 일괄 20% 는 수치마다 맞지 않았다
- 증상: 대표가 "20% 이상 변화일 때만" 이라고 하자 그대로 넣었다. 당화혈색소(6.0 → 4.8)·혈압은 한 달 새 20% 를 넘을 일이 없어 칭찬이 아예 사라졌고, 대표가 "검사마다 수치마다 기준이 다르다" 며 되돌렸다.
- 규칙: 서로 다른 수치에 숫자 하나를 일괄로 걸라는 지시를 받으면, 넣기 전에 **수치마다 그 숫자가 실제로 닿는지**(한 달 새 현실적인 변화, 재는 오차)를 표로 보고 안 맞는 줄을 먼저 말한다. 결론은 대표가 내리되, 결과가 사라지는 지표는 미리 짚는다.
- 기준은 재는 일 자체의 흔들림(RCV·기계 오차·날마다의 흔들림)보다 큰 변화로 잡는다. 표는 js/metric-change.js 와 functions/metric-change.js 두 벌이고 테스트가 같은지 본다.

## 2026-12-03 명상 계획 — 화면에서 뺀 기능을 "안 쓰인다" 로 읽음
- 증상: 사용 데이터에서 주간 미션을 최근 3주 동안 쓴 회원이 0명이었다. 그래서 "왜 안 쓰는지 보고 고치자" 를 개선 제안 7번에 넣었다. 대표: "업데이트하면서 내 기록 탭이 너무 길어져서 뺐어." 실제로 v601(b0b62dc0)에서 화면에서 뺀 기능이었다.
- 규칙: 사용량이 0이거나 갑자기 꺾인 기능을 문제로 적기 전에, **지금 화면에 그 기능이 보이는지**와 `git log --grep` 으로 최근에 빼거나 접은 커밋이 있는지 먼저 본다. 일부러 뺀 기능이면 개선 대상이 아니라 "하지 않을 것" 으로 적는다.

## 2026-12-04 명상 바로 저장 — 뒤따르는 정산 확인이 무엇을 하는지 보지 않음
- 증상: 저장 버튼 없이 쓰는 길(명상 바로 저장)을 내고 기존 `reconcileSettlementAfterBackgroundSave` 를 그대로 불렀다. 스테이징에서 대표: "저장 중... 상태로 엄청 오래 걸리고 연결이 멈췄다고 나와." 그 정산 확인은 방금 쓴 문서를 SDK 로 2.5초마다 다시 읽고, 끝나면 그 날 기록을 통째로 다시 불러왔다. 같은 문서를 SDK 로 거듭 읽는 것은 SDK 내부 오류(ca9/b815)가 나는 자리이고, 다시 불러오기는 입력 칸을 비워 저장하지 않은 감사 일기를 지운다.
- 규칙: 새 쓰기 길을 낼 때는 그 뒤에 부르는 함수(정산·캐시·다시 그리기)를 끝까지 읽는다. 저장 버튼 밖에서 쓰는 길이면 특히 "화면에 아직 저장 안 한 것이 있을 때" 를 따져 본다.
- 쓰기 앞뒤의 확인 읽기는 SDK 가 아니라 REST(js/firestore-rest.js)로 한다. 문서가 있을 때만 쓰려면 미리 읽지 말고 `updateDoc` 의 not-found 를 쓴다.

## 2026-12-08 네이버 폴더 사진에 번호 없음
- 증상: v634 네이버 폴더에 사진 6장을 키워드 파일명으로만 넣었다. 대표: "사진 넘버라도 넣어줘야지 어떤 사진이 어디 들어가야 하는지 모르겠어."
- 규칙: 네이버(사용자가 직접 올리는 채널) 폴더의 사진은 본문 사진 자리 순서대로 `1_`, `2_` … 번호를 앞에 붙인다. 본문의 "(사진 N — …)" 자리에도 그 파일 이름을 그대로 적는다.

## 2026-12-15 걸음 환산 — "겹쳐 센 것은 아니다" 에서 멈춤
- 증상: 대표가 "이렇게 빨리 126분이 채워질 리가" 고 했을 때, 두 번 세지 않았다는 것만 확인하고 기준은 그대로 두자고 권했다. 실제 문제는 걸음수로 어림한 걷기를 중강도 목표(주 150~300분)에 1:1 로 넣은 것이었다. 대표: "걷는걸 중강도로 계산해버리면 안되잖아?"
- 규칙: 숫자가 이상하다는 제보는 계산이 맞는지뿐 아니라 **단위가 목표와 같은 강도·같은 뜻인지**까지 본다. 기준 변경이 회원에게 미칠 영향은 추측하지 말고 최근 한 주 기록으로 재서 함께 말한다.

## 2026-12-15 공복 지표 그래프가 운영에서 비었다 — 그리는 함수를 한 번도 돌리지 않음
- 증상: v642 에서 기간 칩을 넣으며 축 계산(`points`)과 그리는 쪽(`data`)의 이름이 어긋나, 기록이 2개 이상인 회원의 그래프가 모두 비었다. 계산 함수 테스트와 "문자열이 있다" 는 테스트는 통과했고, 스테이징 확인에서도 로그인이 필요한 화면은 보지 못한 채 넘어갔다.
- 규칙: 계산을 따로 떼어 낸 변경은 **화면을 그리는 함수까지 실제로 실행하는 테스트**를 하나 넣는다(가짜 캔버스라도). 로그인이 필요해 못 본 화면은 이 테스트가 있어야 "됐다" 고 말한다.

## 2026-12-16 평점 요청 — "호출이 도착했다" 를 "정상" 으로 읽고 그 뒤 앱 화면을 보지 않음
- 증상: v647 에서 기록 저장 몇 초 뒤 안드로이드 앱이 꺼졌다(대표 폰에서 확인). 회원이 누르지 않은 때에 `habitschool://` 주소를 부르면 크롬이 앱 화면(CustomTabActivity)을 스스로 닫는다. 배포 전 에뮬레이터에서 평점 서비스까지 도달한 로그만 보고 "호출 정상" 이라 했고, 부른 뒤 앱이 살아 있는지는 보지 않았다.
- 규칙: 웹에서 앱 주소(`habitschool://`·`intent://`)로 이동하는 코드는 **손가락으로 누른 직후에만** 부른다(약 5초 안). 저절로 부르려면 부른 뒤 맨 앞 화면이 그대로인지(`dumpsys activity activities` 의 topResumed)까지 에뮬레이터에서 본다.
- 앱(TWA) 안에서만 생기는 동작을 바꿨으면 운영을 묻기 전에 에뮬레이터 앱으로 시작부터 끝까지 돌려 본다. 브라우저 시험과 단위 테스트로는 잡히지 않는다.

## 2026-12-17 평점 요청 — 사고 원인(부르는 때)이 아니라 기능(앱 안 별점 창)을 통째로 뺌
- 증상: v648 은 앱이 꺼지는 것을 막으려고 앱 안 별점 창을 없애고 스토어로 보내는 카드로 바꿨다. 대표: "이런식이면 평가를 얻기 힘들어." 앱을 떠나 스토어에서 별점을 찾아야 해서 단계가 늘었다.
- 규칙: 사고를 고칠 때 원인이 된 조건(여기서는 누르지 않은 때에 부름)만 막고, 회원이 쓰기 가장 쉬운 길은 남길 수 있는지 먼저 본다. 기능을 바꾸는 우회라면 무엇이 불편해지는지 배포를 묻는 말에 함께 적는다.
- 별점 창은 저장 직후, 마지막으로 누른 지 4초 안에만 부른다(js/play-review.js canOpenNativeUrl). 테스트에 참여 중인 계정은 공개 리뷰를 남길 수 없다(구글 안내).

## 2026-12-17 명상 심박 자동 — "앱을 열 때" 는 새로 켤 때만이었다
- 증상: 셸의 런처가 앱을 열 때마다 돈다고 보고 만들었다. 에뮬레이터에서 실제 서명 앱으로 보니, 앱이 뒤에 떠 있으면 아이콘을 눌러도 있던 화면만 앞으로 오고 런처는 돌지 않았다. 회원이 가장 자주 하는 길(명상 → 홈 → 나중에 다시 열기)에서 채워지지 않을 뻔했다. 걸음수·체성분 자동 저장도 같은 한계를 갖는다.
- 규칙: "앱을 열 때" 하는 일은 두 가지로 나눠 확인한다 — 완전히 닫았다 켤 때와 뒤에 있다 돌아올 때. 시험은 `am start -n` 이 아니라 아이콘과 같은 인텐트(MAIN + LAUNCHER)로 처음부터 한다. 다른 인텐트로 띄우면 결과가 다르다.
- 규칙: 웹으로 값을 넘긴 뒤 셸에서 바로 지우지 않는다. 크롬이 그 주소를 버려도 셸은 알 수 없다. 기한까지 두고 다시 보내고, 중복은 받는 쪽이 거른다.

## 2026-12-23 짝을 이루는 두 파일을 고치고 버전을 그대로 두었다
- 증상: `app-core.js` 가 `garden-link.js` 의 새 이름(`openGameWindow`)을 가져다 쓰게 고치고 v657 그대로 운영에 올렸다. 서비스 워커는 `?v=` 파일을 하나씩 뒤에서 새로 받으므로, 도중에 끊기면 새 app-core 와 옛 garden-link 가 섞여 앱이 한 번 열리지 않을 수 있다.
- 규칙: "작은 수정은 버전 그대로" 는 한 파일 안에서 끝나는 수정에만 쓴다. **다른 파일에서 새 export 를 가져오거나 함수의 약속이 바뀌면 버전을 올린다.** 배포를 묻기 전에 `git diff` 의 import 줄을 본다.
