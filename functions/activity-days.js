"use strict";

// 서버 쪽 '기록한 날' 기준. 대표 결정(2026-11-30): 기록한 날은 어디서나 '포인트 받은 날' 하나다.
// js/activity-days.js 의 isActiveAward 와 같은 식이어야 한다(tests/activity-days-shared.test.js 가 맞춰 본다).
// daily_logs 문서가 있는 것만으로는 세지 않는다 — 앱을 한 번 열거나 체중·혈압만 적거나 8,000보 미만 걸음만
// 동기화돼도 문서가 생긴다. 자동 동기화라도 포인트가 붙으면(밤잠·8,000보 이상) 기록한 날이다.

/** awardedPoints(또는 옛 awarded) 하나를 보고 그날 포인트를 받았는지. */
function isActiveAward(awarded = {}) {
    return Number(awarded?.dietPoints || 0) > 0
        || Number(awarded?.exercisePoints || 0) > 0
        || Number(awarded?.mindPoints || 0) > 0
        || awarded?.diet === true
        || awarded?.exercise === true
        || awarded?.mind === true;
}

/** daily_logs 행 하나가 기록한 날인지. */
function isActiveLog(log) {
    return isActiveAward(log?.awardedPoints || log?.awarded || {});
}

module.exports = { isActiveAward, isActiveLog };
