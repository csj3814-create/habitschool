# 7편 앱 ⓘ 요약 — 브런치 게시 뒤 켠다

## GUIDE_CATALOG 항목 (js/guide-help.js)
```js
'guide-07': {
    no: 7,
    title: '30일 결과지 보는 법',
    summary: [
        '내 기록 탭 맨 아래 "30일 종합 결과지"를 누르시면 최근 기록 30일치로 결과지를 만들어 드려요. 기록이 이틀 이상 있으면 만들어져요.',
        '걸음·수면·주 평균 운동 시간을 세계보건기구 권장(주 150~300분)과 나란히 보여 드리고, AI가 본 운동 강도·수면 등급·식단 영양도 한 달치로 모아요.',
        '날짜별 기록은 요일이 맞는 달력이라 쉰 날도 빈칸으로 남아요. 기록이 없는 칸은 0 대신 "—"로 비워 둬요.'
    ],
    brunchUrl: '',          // 브런치 게시 뒤 주소
    published: false        // 게시 뒤 true
},
```
요약 문장 출처: brunch.md "결과지 여는 법" 첫 문단, "안 적은 칸은 0으로 쓰지 않아요"·"AI가 하루씩 본 걸" 문단, "달력처럼 보이는데" 문단.

## ⓘ 자리 (tasks/todo_2026-10-07_guide_in_app.md 편별 표: "30일 결과지 버튼 옆")
- index.html:1379 `<button class="pdf-btn pdf-btn-compact" onclick="generate30DayReport()">📄 30일 종합 결과지</button>` (내 기록 탭 맨 아래)
- 버튼 안에 넣으면 ⓘ 를 눌렀을 때 결과지가 열릴 수 있으므로 **버튼 바로 옆**에 둔다. 버튼 폭·모양은 그대로 두고, 버튼과 ⓘ 를 inline-flex 줄로 감싼다:
  `<span class="guide-help-btn" role="button" tabindex="0" data-guide-id="guide-07" aria-label="사용법 7편 요약 보기">?</span>`
- 확인: ⓘ 를 눌러도 결과지가 열리지 않는지, 버튼 폭이 줄지 않는지, 영어 앱에서 숨는지.
