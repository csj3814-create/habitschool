# CLAUDE.md

## Workflow Orchestration

### 1. Plan Mode Default
- Enter plan mode for ANY non-trivial task (3+ steps or architectural decisions)
- If something goes sideways, STOP and re-plan immediately — don't keep pushing
- Use plan mode for verification steps, not just building
- Write detailed specs upfront to reduce ambiguity

### 2. Subagent Strategy
- Use subagents liberally to keep main context window clean
- Offload research, exploration, and parallel analysis to subagents
- For complex problems, throw more compute at it via subagents
- One task per subagent for focused execution

### 3. Self-Improvement Loop
- After ANY correction from the user: update `tasks/lessons.md` with the pattern
- Write rules for yourself that prevent the same mistake
- Ruthlessly iterate on these lessons until mistake rate drops
- Review lessons at session start for relevant project

### 4. Verification Before Done
- Never mark a task complete without proving it works
- Diff behavior between main and your changes when relevant
- Ask yourself: "Would a staff engineer approve this?"
- Run tests, check logs, demonstrate correctness
- Verification commands for this project:
  - `[replace with actual test command]`
  - `[replace with actual build command]`

### 5. Demand Elegance (Balanced)
- For non-trivial changes: pause and ask "is there a more elegant way?"
- If a fix feels hacky: "Knowing everything I know now, implement the elegant solution"
- Skip this for simple, obvious fixes — don't over-engineer
- Challenge your own work before presenting it

### 6. Autonomous Bug Fixing
- When given a bug report: just fix it. Don't ask for hand-holding
- Point at logs, errors, failing tests — then resolve them
- Zero context switching required from the user
- Go fix failing CI tests without being told how

### 7. Context Management
- At 70%+ context: run /compact before continuing
- Start a fresh session for unrelated tasks — don't pile into one
- Long-running tasks: use subagents to keep main context clean

---

## Task Management

1. **Plan First**: Write plan to `tasks/todo.md` with checkable items
2. **Verify Plan**: Check in before starting implementation
3. **Track Progress**: Mark items complete as you go
4. **Explain Changes**: High-level summary at each step
5. **Document Results**: Add review section to `tasks/todo.md`
6. **Capture Lessons**: Update `tasks/lessons.md` after corrections

---

## Core Principles

- **Simplicity First**: Make every change as simple as possible. Impact minimal code.
- **No Laziness**: Find root causes. No temporary fixes. Senior developer standards.
- **Minimal Impact**: Changes should only touch what's necessary. Avoid introducing bugs.

---

## 배포 규칙 (절대 준수)

### 배포 순서
1. `git add` + `git commit`
2. `git push origin main`
3. **배포 대상 확인** — 아래 "무엇을 배포해야 하는가" 참조
4. **사용자에게 확인 요청** ← 이 단계 없이 firebase deploy 절대 금지
5. 확인 받은 후에만 `firebase deploy --only hosting,functions`

### 무엇을 배포해야 하는가 (배포 전 매번 확인)

지난 배포 이후 바뀐 파일로 대상을 정한다. 코드만 올리고 규칙을 두고 오면
새 필드 쓰기가 전부 `permission-denied` 로 조용히 거부된다.

```bash
git diff --name-only <마지막_배포_커밋>..HEAD -- functions/ firestore.rules storage.rules firestore.indexes.json
```

| 바뀐 파일 | 배포 대상 |
|---|---|
| `js/`, `*.html`, `*.css` | `--only hosting` |
| `functions/` | `--only functions` |
| **`firestore.rules`** | **`--only firestore:rules`** ← 별도 승인 필요 |
| `storage.rules` | `--only storage` ← 별도 승인 필요 |
| `firestore.indexes.json` | `--only firestore:indexes` ← 별도 승인 필요 |

**파일에 적는 것과 배포하는 것은 다른 일이다.** `firestore.rules` 에 필드를 추가한
커밋이 배포 범위에 들어 있으면, hosting/functions 만 올리고 끝내지 말고 규칙 배포
승인을 따로 받는다.

배포된 규칙이 파일과 같은지는 이렇게 확인한다 (Firebase CLI 로그인 사용, 읽기만):

```bash
node scripts/check-deployed-rules.mjs        # 스테이징과 운영. prod 만 보려면 뒤에 prod
```

규칙을 고쳤으면 `npm run test:emulator` 를 먼저 통과시킨다.

> 2026-08-15: `consents` 를 화이트리스트에 넣은 커밋(08-11)이 배포되지 않아,
> 그 뒤 나흘간 모든 동의 기록 쓰기가 `permission-denied` 로 거부됐다.
> 전체 회원 562명 중 동의 기록을 가진 사람이 0명이었다.
> 가입 경로의 쓰기가 `.catch(() => {})` 로 감싸여 있어 거부가 성공처럼 보였고,
> 재동의 화면이 실패를 보고하기 전까지 아무 신호도 없었다.
> **오류를 삼키는 catch 는 이런 종류의 침묵을 만든다. 최소한 로그는 남길 것.**

### 오류 체크 (관제탑 오류 제보)
- 사용자가 `오류 체크` (= `오류체크`, `error check`) 라고 하면 `.claude/skills/bug-inbox/SKILL.md` 절차를 따른다.
  하루 한 번 예약 작업(`bug-inbox-daily`)도 같은 절차로 돈다.
- 자동 점검은 **스테이징까지만** 올린다. 운영 배포·규칙 배포·제보 완료 처리는 사람이 한다.

### Staging 배포 단축 승인
- 사용자가 `스테이징` 또는 `staging`이라고 말하면 staging Hosting 및 Functions 배포의 최종 확인으로 간주한다.
- 필요한 변경을 커밋하고 `origin/main`에 푸시한 뒤 추가 확인 없이 `firebase deploy --project staging --only hosting,functions`까지 즉시 진행한다.
- 이 단축 승인은 staging Hosting 및 Functions에만 적용하며 운영 배포나 Firestore/Storage 규칙·인덱스 배포로 확대하지 않는다.

### Gemini API
- 모델 이름과 생각 끄기 설정은 **`functions/gemini-models.js` 에서만** 정한다. 호출하는 곳에 이름을 직접 적지 않는다(tests/gemini-models.test.js).
- 모든 분석·번역·코칭은 `gemini-3.5-flash-lite`, 혈액검사만 `gemini-3.6-flash` (2026-12-11 결정).
- `gemini-2.0-flash`·`gemini-2.5-flash` 사용 금지 — 2.5 는 2026-12-01 부터 구글이 3.5-flash-lite 로 돌려 답하고 있었다.
- **이름만 바꾸지 말 것.** 3.x 는 `thinkingBudget: 0` 을 400 오류로 거절한다. 생각 끄기는 `thinkingConfig: { thinkingLevel: 'minimal' }`. 모델을 바꾸면 실제로 불러 보고 배포한다.

### 지갑 비밀 WALLET_KEY_PEPPER (절대 준수)
- 회원 앱 지갑(v3)은 Secret Manager `WALLET_KEY_PEPPER` **버전 2** 없이는 열리지 않는다. 잃으면 복구할 수 없다(2026-12-15, 509개 전부 버전 2).
- 금지: `firebase functions:secrets:set WALLET_KEY_PEPPER`, `functions:secrets:prune`, `functions:secrets:destroy`, 콘솔의 버전 Destroy, 비밀 삭제. 배포나 명령이 예전 비밀 버전을 지울지 물으면 **No**.
- 새 값이 붙어 배포되면 `getWalletKeyPepper` 가 지문(`functions/wallet-key-fingerprint.js`)을 보고 멈춘다. 되돌리려면 SJ가 보관한 버전 2 값을 새 버전으로 넣고 다시 배포한다.
- 비밀 값은 채팅·로그·메모리·커밋에 적지 않는다. 지문은 `scripts/wallet-key-fingerprint.js` 로 계산한다.

### Firebase SDK
- 프로젝트 전체 버전: `12.19.0` — 다른 버전 동적 import 금지 (모든 `firebasejs/<버전>/` 이 같아야 한다. tests/firebase-sdk-version.test.js)
- 2026-10-01 10.8.0 → 12.19.0. 10.8.0 의 Firestore 는 연결이 멈추거나 "INTERNAL ASSERTION FAILED:
  Unexpected state" 로 무너져 새로고침 말고는 돌아오지 않았다(9/20·9/24·9/30 제보 4건). 쓰는 API 51개가
  12.19.0 에 모두 있는 것을 확인하고 올렸다. 버전을 바꿀 때는 이 확인을 다시 한다.
- 이미 top-level에서 import된 모듈을 재사용할 것

### 서버 부품 버전 (functions)
- 서버 부품 버전은 **`functions/package-lock.json` 에서 고정한다**(저장소에 들어 있다. tests/functions-lockfile.test.js).
- 부품을 더하거나 올리면 `functions/` 에서 `npm install` 하고 **`package-lock.json` 도 같이 커밋한다.** 빼먹으면 배포의 `npm ci` 가 실패한다.
- 지우고 새로 만들지 않는다. 범위 안의 최신이 한꺼번에 들어와 express 4 → 5 같은 큰 변화가 섞인다. 보안 경고는 `npm audit fix` 로 필요한 것만 올린다.
- 2026-12-16 이전에는 `.gitignore` 에 막혀 저장소에 없었고, 4월에 만든 파일이 여덟 달 동안 그대로 서버에 올라가 경고 26건이 쌓여 있었다.

### 새 기능 추가 시 인프라 체크
- 새 Storage 경로 → `storage.rules`에 규칙 추가 **+ 배포**
- 새 Firestore 필드 → `firestore.rules` 화이트리스트에 추가 **+ 배포**
- 새 Cloud Function → 배포 후 실행 로그 확인
- **규칙 파일 수정은 절반이다.** 배포해야 적용된다. 위 "무엇을 배포해야 하는가" 참조.
- 새 필드를 쓰는 코드는 **쓰기 성공 여부를 확인할 수 있어야 한다.** 첫 저장 뒤
  콘솔이나 Firestore에서 실제로 들어갔는지 한 번 본다 — 규칙이 막고 있어도
  화면은 멀쩡해 보인다.

### 작업 완료 검증
- 면밀하게 분석 후 배포 — 단순하게 생각해서 실수하지 말 것
- 에러 발생 시 근본 원인까지 완벽히 해결
- 해결했다고 보고하기 전에 실제 동작 확인

---

## Session Start Checklist

- [ ] Review `tasks/lessons.md` for patterns relevant to this project
- [ ] Write `tasks/todo.md` before starting any task
- [ ] Confirm verification method (test command, browser, etc.)
- [ ] Check if context is near limit — if so, start fresh or /compact

---

*Update this file whenever a correction happens.*
