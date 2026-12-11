/**
 * 심박 존 1~5 (2026-12-11 대표: "나이 입력 받아서 최대 심박수를 220-나이로 계산한 뒤에 존1-5 그래프에").
 *
 * 최대 심박수의 50·60·70·80·90% 에서 존 1·2·3·4·5 가 시작한다. 존 2~3(60~80%)이 다음 운동에 권하는 구간이고,
 * 평균이 존 4 이상이면 "조금 높았다" 고 말한다.
 *
 * 나이는 본인 기록 화면에서 존을 나누는 데만 쓴다. 갤러리(다른 회원이 보는 카드)와 AI 분석에는 넘기지 않는다.
 * 의존성이 없는 순수 모듈이다.
 */

export const AGE_MIN = 14; // 만 14세부터 가입할 수 있다
export const AGE_MAX = 110;
const ZONE_START_PERCENT = [50, 60, 70, 80, 90];

/** 칸에 적힌 나이. 범위를 벗어나거나 정수가 아니면 null. */
export function parseAge(value) {
    if (value === null || value === undefined || String(value).trim() === '') return null;
    const age = Number(value);
    return Number.isInteger(age) && age >= AGE_MIN && age <= AGE_MAX ? age : null;
}

function yearsBetween(fromStr, toStr) {
    const valid = /^\d{4}-\d{2}-\d{2}$/;
    if (!valid.test(String(fromStr || '')) || !valid.test(String(toStr || '')) || toStr < fromStr) return 0;
    const years = Number(toStr.slice(0, 4)) - Number(fromStr.slice(0, 4));
    return toStr.slice(5) < fromStr.slice(5) ? years - 1 : years;
}

/**
 * 지금 나이. 생년월일은 받지 않고 나이와 적은 날만 남기므로, 적은 날부터 한 해가 지날 때마다 한 살을 더한다.
 * profile 은 users/{uid}.healthProfile.
 */
export function currentAge(profile, todayStr) {
    const age = parseAge(profile?.age);
    if (age === null) return null;
    return Math.min(AGE_MAX, age + yearsBetween(profile?.ageDate, todayStr));
}

/**
 * 저장할 나이. 화면에 채워 준 나이를 그대로 두었으면 {} — 적은 날을 오늘로 바꾸면 나이가 영영 늦게 든다.
 */
export function buildAgePatch(inputValue, shownAge, todayStr) {
    const age = parseAge(inputValue);
    if (age === null || age === parseAge(shownAge)) return {};
    return { age, ageDate: todayStr };
}

/** 최대 심박수 = 220 - 나이. 나이를 모르면 null. */
export function maxHeartRate(age) {
    const value = parseAge(age);
    return value === null ? null : 220 - value;
}

/** 존 1~5 의 심박 범위(bpm, 양 끝 포함). 서로 겹치지 않는다. */
export function heartZones(maxHr) {
    const max = Number(maxHr);
    if (!(max >= 100 && max <= 220)) return [];
    const starts = ZONE_START_PERCENT.map((percent) => Math.ceil(max * percent / 100));
    return starts.map((from, i) => ({ zone: i + 1, from, to: i < 4 ? starts[i + 1] - 1 : max }));
}

/** 이 심박이 드는 존. 존 1 보다 낮으면 0, 최대 심박수를 넘어도 5. */
export function zoneOf(bpm, zones) {
    let found = 0;
    zones.forEach(({ zone, from }) => { if (Number(bpm) >= from) found = zone; });
    return found;
}

/**
 * 존마다 머문 시간(분). hr 은 운동 시간을 고르게 나눈 칸의 평균 심박(0 은 못 잰 칸)이다
 * (android WorkoutDetailCodec.bucketAverage — 120분이 넘으면 한 칸이 1분보다 길다).
 * 돌려주는 것: 길이 6 (0번은 존 1 보다 낮은 시간). 반올림해도 합이 잰 시간과 같다.
 */
export function minutesPerZone(hr, totalMinutes, zones) {
    const out = [0, 0, 0, 0, 0, 0];
    const series = Array.isArray(hr) ? hr.map(Number) : [];
    const total = Number(totalMinutes);
    if (!series.length || !(total > 0) || !zones.length) return out;
    const counts = [0, 0, 0, 0, 0, 0];
    series.forEach((bpm) => { if (bpm > 0) counts[zoneOf(bpm, zones)] += 1; });
    const perCell = total / series.length;
    const exact = counts.map((count) => count * perCell);
    exact.forEach((value, i) => { out[i] = Math.floor(value); });
    let left = Math.round(exact.reduce((a, b) => a + b, 0)) - out.reduce((a, b) => a + b, 0);
    exact.map((value, i) => [value - Math.floor(value), i])
        .sort((a, b) => b[0] - a[0])
        .forEach(([, i]) => { if (left > 0 && counts[i] > 0) { out[i] += 1; left -= 1; } });
    return out;
}

/** 다음 운동에 권하는 심박 범위(존 2~3). */
export function recommendedRange(zones) {
    return zones.length === 5 ? { from: zones[1].from, to: zones[2].to } : null;
}

/**
 * 평균 심박을 두고 하는 말. level: high(존 4 이상) · good(존 2~3) · easy(그 아래).
 * short 는 접힌 카드 한 줄, title·advice 는 펼친 자리.
 */
export function describeAverageHeartRate(avg, zones, english = false) {
    const bpm = Math.round(Number(avg));
    const range = recommendedRange(zones);
    if (!(bpm > 0) || !range) return null;
    const zone = zoneOf(bpm, zones);
    const span = english ? `${range.from}–${range.to} bpm` : `${range.from}~${range.to}bpm`;
    if (zone >= 4) {
        return english
            ? {
                zone, level: 'high',
                short: `Zone ${zone}, a bit high. Next time, stay within ${span}.`,
                title: `Your average of ${bpm} bpm was in zone ${zone}. That is a bit high.`,
                advice: `Next time, try to keep your heart rate within ${span} (zones 2–3).`
            }
            : {
                zone, level: 'high',
                short: `존 ${zone}, 조금 높았어요. 다음에는 ${span}으로 해 보세요.`,
                title: `평균 ${bpm}bpm, 존 ${zone}예요. 조금 높았어요.`,
                advice: `다음에는 심박수를 ${span}(존 2~3) 안으로 유지하면서 운동해 보세요.`
            };
    }
    if (zone >= 2) {
        return english
            ? {
                zone, level: 'good',
                short: `Zone ${zone}, right where you want it.`,
                title: `Your average of ${bpm} bpm was in zone ${zone}. Right where you want it.`,
                advice: `Keep it within ${span} (zones 2–3) next time too.`
            }
            : {
                zone, level: 'good',
                short: `존 ${zone}, 딱 좋아요.`,
                title: `평균 ${bpm}bpm, 존 ${zone}${zone === 2 ? '예요' : '이에요'}. 딱 좋아요.`,
                advice: `다음에도 ${span}(존 2~3) 안으로 유지해 보세요.`
            };
    }
    return english
        ? {
            zone, level: 'easy',
            short: 'An easy effort.',
            title: `Your average was ${bpm} bpm. An easy effort.`,
            advice: `On a day you feel good, you can bring it up to ${span} (zones 2–3).`
        }
        : {
            zone, level: 'easy',
            short: '가볍게 움직였어요.',
            title: `평균 ${bpm}bpm, 가볍게 움직였어요.`,
            advice: `몸이 괜찮은 날에는 ${span}(존 2~3)까지 올려 보세요.`
        };
}
