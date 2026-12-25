// 화면 글(이름·소개·태그)은 사전(habitGroup.*)에 있다(해외 3단계 E4-2). 읽을 때마다 화면 언어로 돌려준다.
import { getLocale, t } from './i18n.js?v=660';

export const HABIT_GROUP_TYPES = Object.freeze(['exercise']);
// 2026-11-08 대표: 한 번에 한 모임(두 모임이면 한 달 보상이 2,000P). 이미 두 모임인 회원은 그대로 보인다.
export const MAX_HABIT_GROUP_MEMBERSHIPS = 1;
export const EXERCISE_GROUP_ENTRY_FEE_POINTS = 200;
// 2026-11-08 대표 결정: 모든 소모임을 4주 안에 14번, 완주 1,000P 로 (예전 120일 안에 100번, 3,000P).
// 2026-11-23 대표: 완주 보상 500P 로(런비커스는 1,000P 그대로). 이미 시작한 바퀴는 처음 금액 — functions/runtime.js 와 같다.
export const EXERCISE_GROUP_REWARD_TARGET = 14;
export const EXERCISE_GROUP_REWARD_POINTS = 500;
// 바퀴를 시작할 때 적어 둔 금액이 그 바퀴의 약속. 11/8 이전 문서의 3,000P 는 1,000P 로 본다(서버와 같음).
export const HABIT_GROUP_ROUND_REWARD_MAX_POINTS = 1000;
export const EXERCISE_GROUP_REWARD_WINDOW_DAYS = 28;

const DEFAULT_GROUP_RULES = Object.freeze({
    entryFeePoints: EXERCISE_GROUP_ENTRY_FEE_POINTS,
    rewardTarget: EXERCISE_GROUP_REWARD_TARGET,
    rewardPoints: EXERCISE_GROUP_REWARD_POINTS,
    windowDays: EXERCISE_GROUP_REWARD_WINDOW_DAYS
});

export const RUNBICKERS_GROUP_ID = 'exercise-runbickers';

export function getHabitGroupRoundRewardPoints(progress = {}, rules = DEFAULT_GROUP_RULES) {
    const stored = Number(progress?.rewardPoints);
    if (!Number.isFinite(stored) || stored <= 0) return rules.rewardPoints;
    return Math.min(stored, HABIT_GROUP_ROUND_REWARD_MAX_POINTS);
}

export const DEFAULT_HABIT_GROUPS = Object.freeze([
    {
        // 2026-11-07 대표 결정: 4주에 14번, 참가비 200P, 완주 1,000P. 달리기만 인정한다.
        // 인증은 서버가 기록을 보고 쓴다(functions/runtime.js syncRunningGroupCheckin).
        id: RUNBICKERS_GROUP_ID,
        type: 'exercise',
        emoji: '🏃',
        // 2026-11-22 대표: 영어 앱에도 보인다(habitschool.kr/en/run). 예전에는 koreanOnly 로 영어 목록에서 뺐다.
        linkSlug: 'runbickers',
        get title() { return t('habitGroup.runbickers.title'); },
        get description() { return t('habitGroup.runbickers.description'); },
        get tags() { return [t('habitGroup.runbickers.tag1'), t('habitGroup.runbickers.tag2')]; },
        requirement: Object.freeze({ kind: 'running', minKm: 1, maxPaceMinPerKm: 12 }),
        rules: Object.freeze({ entryFeePoints: 200, rewardTarget: 14, rewardPoints: 1000, windowDays: 28 }),
        memberCountEstimate: 30
    },
    {
        id: 'exercise-walking-10000',
        type: 'exercise',
        emoji: '🚶',
        get title() { return t('habitGroup.walking.title'); },
        get description() { return t('habitGroup.walking.description'); },
        get tags() { return [t('habitGroup.walking.tag1'), t('habitGroup.walking.tag2')]; },
        requirement: Object.freeze({ kind: 'steps', minSteps: 10000 }),
        memberCountEstimate: 22
    },
    {
        id: 'exercise-home-training',
        type: 'exercise',
        emoji: '🏠',
        get title() { return t('habitGroup.homeTraining.title'); },
        get description() { return t('habitGroup.homeTraining.description'); },
        get tags() { return [t('habitGroup.homeTraining.tag1'), t('habitGroup.homeTraining.tag2')]; },
        requirement: Object.freeze({ kind: 'exercise_record' }),
        memberCountEstimate: 16
    },
    {
        id: 'exercise-gym-checkin',
        type: 'exercise',
        emoji: '🏋️',
        get title() { return t('habitGroup.gym.title'); },
        get description() { return t('habitGroup.gym.description'); },
        get tags() { return [t('habitGroup.gym.tag1'), t('habitGroup.gym.tag2')]; },
        requirement: Object.freeze({ kind: 'exercise_record' }),
        memberCountEstimate: 12
    },
    {
        id: 'exercise-running-club',
        type: 'exercise',
        emoji: '🏃',
        get title() { return t('habitGroup.running.title'); },
        get description() { return t('habitGroup.running.description'); },
        get tags() { return [t('habitGroup.running.tag1'), t('habitGroup.running.tag2')]; },
        requirement: Object.freeze({ kind: 'exercise_record' }),
        memberCountEstimate: 14
    }
]);

export function listHabitGroups(type = 'all') {
    const normalizedType = String(type || 'all').trim();
    if (normalizedType === 'all') return [...DEFAULT_HABIT_GROUPS];
    return DEFAULT_HABIT_GROUPS.filter(group => group.type === normalizedType);
}

export function getHabitGroupById(groupId = '') {
    const normalizedId = String(groupId || '').trim();
    return DEFAULT_HABIT_GROUPS.find(group => group.id === normalizedId) || null;
}

/** 지금 화면 언어로 보여 줄 모임. 한국어 커뮤니티 모임은 영어 앱 목록에 넣지 않는다. */
export function getVisibleHabitGroups() {
    const isKorean = getLocale() === 'ko';
    return DEFAULT_HABIT_GROUPS.filter(group => isKorean || !group.koreanOnly);
}

export function getHabitGroupRules(groupOrId = '') {
    const group = typeof groupOrId === 'object' ? groupOrId : getHabitGroupById(groupOrId);
    return { ...DEFAULT_GROUP_RULES, ...(group?.rules || {}) };
}

/** 소모임 링크(?group=runbickers)의 이름을 모임으로 바꾼다. 모르는 이름이면 null. */
export function getHabitGroupByLinkSlug(slug = '') {
    const normalized = String(slug || '').trim().toLowerCase();
    if (!normalized) return null;
    return DEFAULT_HABIT_GROUPS.find(group => group.linkSlug === normalized) || null;
}

export function getHabitGroupMemberDocId(groupId = '', uid = '') {
    return `${String(groupId || '').trim()}_${String(uid || '').trim()}`;
}

export function getHabitGroupCheckinDocId(groupId = '', dateStr = '', uid = '') {
    return `${String(groupId || '').trim()}_${String(dateStr || '').trim()}_${String(uid || '').trim()}`;
}

export function getHabitGroupRewardProgressDocId(groupId = '', uid = '') {
    return getHabitGroupMemberDocId(groupId, uid);
}

export function getHabitGroupTypeLabel(type = '') {
    return String(type || '').trim() === 'exercise' ? t('habitGroup.type.exercise') : t('habitGroup.type.group');
}

export function getHabitGroupRecordTab() {
    return 'exercise';
}

function hasPositiveNumber(value) {
    return (Number(value) || 0) > 0;
}

function hasAnyString(...values) {
    return values.some(value => String(value || '').trim().length > 0);
}

function hasAnyExerciseItem(items = [], mediaKeys = []) {
    return Array.isArray(items) && items.some(item => {
        if (!item || typeof item !== 'object') return false;
        if (mediaKeys.some(key => hasAnyString(item[key]))) return true;
        return hasAnyString(item.mediaId, item.type, item.memo, item.name);
    });
}

export function getStepCount(dailyLog = {}) {
    const steps = dailyLog.steps || {};
    return Number(steps.count || steps.steps || steps.active_steps || 0) || 0;
}

export function hasStepGoalRecord(dailyLog = {}, minSteps = 10000) {
    return getStepCount(dailyLog) >= minSteps;
}

export function hasExerciseRecord(dailyLog = {}) {
    const exercise = dailyLog.exercise || {};
    return hasAnyExerciseItem(exercise.cardioList, ['imageUrl', 'imageThumbUrl'])
        || hasAnyExerciseItem(exercise.strengthList, ['videoUrl', 'videoThumbUrl', 'imageUrl'])
        || hasAnyString(
            exercise.cardioImageUrl,
            exercise.cardioImageThumbUrl,
            exercise.strengthVideoUrl,
            exercise.strengthVideoThumbUrl,
            exercise.cardioTime,
            exercise.cardioDist,
            exercise.memo
        )
        || hasPositiveNumber(exercise.cardioTime)
        || hasPositiveNumber(exercise.cardioDist);
}

export function hasAnyHabitGroupExerciseRecord(dailyLog = {}) {
    return hasStepGoalRecord(dailyLog, 10000) || hasExerciseRecord(dailyLog);
}

const RUNNING_TYPE_PATTERN = /달리|러닝|런닝|조깅|마라톤|트레드밀|running|run|jog|treadmill|marathon/i;
const MIN_READABLE_PACE = 2.5;
const RUNNING_REASON_ORDER = ['no_record', 'no_analysis', 'not_running', 'unread', 'short', 'slow'];
// 워치가 Health Connect 로 보낸 달리기(exercise.healthSessions). 2026-12-08 대표: 캡처 없이도 인정.
const WATCH_RUNNING_TYPES = new Set(['running', 'running_treadmill']);
const MAX_WATCH_SESSIONS = 12;

/** 워치 달리기를 거리·시간으로. 시간은 시작·끝 시각으로 재고, 없으면 적힌 분을 쓴다. */
export function watchRunsOf(exercise = {}) {
    const sessions = Array.isArray(exercise?.healthSessions) ? exercise.healthSessions : [];
    return sessions.slice(0, MAX_WATCH_SESSIONS)
        .filter((item) => item && WATCH_RUNNING_TYPES.has(String(item.type || '')))
        .map((item) => {
            const start = Number(item.startEpochMillis);
            const end = Number(item.endEpochMillis);
            const byClock = Number.isFinite(start) && Number.isFinite(end) && end > start ? (end - start) / 60000 : 0;
            const minutes = byClock > 0 ? byClock : Number(item.minutes);
            return {
                distanceKm: Number(item.distanceKm),
                durationMinutes: minutes > 0 ? Math.round(minutes * 100) / 100 : 0,
                startMs: byClock > 0 ? start : null,
                endMs: byClock > 0 ? end : null
            };
        });
}

// functions/running-group.js 와 같은 판정이다. 인증은 서버가 정하고, 여기 답은 저장 직후 안내에만 쓴다.
export function evaluateRunningRecord(exercise = {}, requirement = {}) {
    const items = Array.isArray(exercise?.cardioList) ? exercise.cardioList : [];
    const minKm = Number(requirement.minKm) || 1;
    const maxPace = Number(requirement.maxPaceMinPerKm) || 12;
    let reason = 'no_record';
    const raise = (next) => {
        if (RUNNING_REASON_ORDER.indexOf(next) > RUNNING_REASON_ORDER.indexOf(reason)) reason = next;
    };

    // 사진이 있는 캡처를 먼저 본다 — 모임 피드에 사진이 붙는다. 그다음 워치 달리기.
    const candidates = [];
    for (const item of items) {
        const analysis = item?.aiAnalysis;
        if (!analysis || !(item.imageUrl || item.imageThumbUrl)) {
            raise('no_analysis');
            continue;
        }
        if (!RUNNING_TYPE_PATTERN.test(String(analysis.exerciseType || ''))) {
            raise('not_running');
            continue;
        }
        candidates.push({
            distanceKm: Number(analysis.distanceKm),
            durationMinutes: Number(analysis.durationMinutes ?? item.durationMinutes),
            imageThumbUrl: item.imageThumbUrl || item.imageUrl || ''
        });
    }
    watchRunsOf(exercise).forEach((run) => candidates.push({ ...run, imageThumbUrl: '' }));

    for (const { distanceKm, durationMinutes, imageThumbUrl } of candidates) {
        if (!(distanceKm > 0) || !(durationMinutes > 0)) {
            raise('unread');
            continue;
        }
        const pace = durationMinutes / distanceKm;
        if (pace < MIN_READABLE_PACE) {
            raise('unread');
            continue;
        }
        if (distanceKm < minKm) {
            raise('short');
            continue;
        }
        if (pace > maxPace) {
            raise('slow');
            continue;
        }
        return {
            qualified: true,
            reason: '',
            distanceKm,
            durationMinutes,
            paceMinPerKm: Math.round(pace * 100) / 100,
            imageThumbUrl
        };
    }
    return { qualified: false, reason };
}

// 같은 달리기를 워치로도 받고 캡처로도 올리면 한 번만 센다 (2026-12-08 대표: "운동한 시각이 같아서
// 동시에 한 운동인지로"). 캡처에서 AI 가 읽은 시작 시각(startTime, 회원 기준 한국 시각)부터 그 시간만큼이
// 워치가 잰 시간과 겹치면 같은 달리기다. 기기마다 시작을 누른 때가 조금 달라 앞뒤 2분은 겹친 것으로 본다.
// 시작 시각을 읽지 못한 캡처는 같은지 알 수 없어 따로 센다 — 실제로 달린 것을 빼지 않는 쪽으로.
const SAME_RUN_SLACK_MS = 2 * 60000;

function captureWindowMs(dateStr, startTime, durationMinutes) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return null;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(startTime || ''))) return null;
    const start = Date.parse(`${dateStr}T${startTime}:00+09:00`);
    if (!Number.isFinite(start)) return null;
    return { start, end: start + durationMinutes * 60000 };
}

function overlapsWatchRun(window, run) {
    if (!window || !(run.startMs > 0) || !(run.endMs > run.startMs)) return false;
    return window.start <= run.endMs + SAME_RUN_SLACK_MS && run.startMs <= window.end + SAME_RUN_SLACK_MS;
}

// 워치와 캡처가 같은 달리기일 때의 시간 (2026-12-11 대표: "시간까지 고쳐서").
// 삼성 헬스는 멈춰 서면 스스로 시간을 멈추고, 워치는 시작~끝을 그대로 잰다(12/11 은 25분 43초 대 32분 18초).
// 그래서 캡처 시간이 더 짧으면 그쪽이 실제로 달린 시간이다. 다만 달린 도중에 찍은 캡처도 시간이 짧으므로
// 거리가 워치와 5%(짧은 달리기는 150m) 안에서 같을 때만 바꾼다. 같은 달리기인지는 여전히 시각으로만 가린다.
function movingMinutesOf(watchRun, captureRun) {
    const gap = Math.abs(captureRun.distanceKm - watchRun.distanceKm);
    const wholeRun = gap <= Math.max(0.15, watchRun.distanceKm * 0.05);
    const minutes = captureRun.durationMinutes;
    if (!wholeRun || !(minutes < watchRun.durationMinutes)) return watchRun.durationMinutes;
    return minutes / watchRun.distanceKm >= MIN_READABLE_PACE ? minutes : watchRun.durationMinutes;
}

// 이미 짝지은 워치 달리기와 절반 넘게 겹치는 캡처. 한 달리기를 도중과 끝에 두 번 찍은 것이다.
// 앞뒤 2분 여유로만 닿은 캡처는 바로 이어 뛴 다른 달리기일 수 있어 여기 들지 않는다.
function sitsInsideWatchRun(window, run) {
    if (!window || !(run.startMs > 0) || !(run.endMs > run.startMs)) return false;
    const shared = Math.min(window.end, run.endMs) - Math.max(window.start, run.startMs);
    return shared > (window.end - window.start) / 2;
}

/**
 * 하루 기록에서 달린 거리·시간을 더한다(러닝 마일리지, 2026-11-21 대표).
 * 모임 인증 기준(1km·12분/km)과 상관없이, AI 가 러닝 앱 캡처에서 읽은 달리기와 워치 달리기를 모두 센다.
 * 거리·시간을 못 읽었거나 사람이 달릴 수 없는 속도(2.5분/km 보다 빠름)는 빼고 센다.
 * 워치가 잰 시간과 겹치는 캡처는 같은 달리기로 보고 한 번만 센다 — 거리는 워치, 시간은 쉰 시간을 뺀 쪽(movingMinutesOf).
 */
export function sumDailyRunning(dailyLog = {}) {
    const items = Array.isArray(dailyLog?.exercise?.cardioList) ? dailyLog.exercise.cardioList : [];
    const readable = ({ distanceKm, durationMinutes }) => distanceKm > 0 && durationMinutes > 0
        && durationMinutes / distanceKm >= MIN_READABLE_PACE;
    const watchRuns = watchRunsOf(dailyLog?.exercise).filter(readable);
    const unmatched = [...watchRuns];
    const movingMinutes = new Map(); // 짝지은 워치 달리기 → 쉰 시간을 뺀 시간
    let km = 0;
    let minutes = 0;
    let runs = 0;
    watchRuns.forEach((run) => {
        km += run.distanceKm;
        runs += 1;
    });
    for (const item of items) {
        const analysis = item?.aiAnalysis;
        if (!analysis || !RUNNING_TYPE_PATTERN.test(String(analysis.exerciseType || ''))) continue;
        const run = {
            distanceKm: Number(analysis.distanceKm),
            durationMinutes: Number(analysis.durationMinutes ?? item.durationMinutes)
        };
        if (!readable(run)) continue;
        const window = captureWindowMs(dailyLog?.date, analysis.startTime, run.durationMinutes);
        const twin = unmatched.findIndex((watchRun) => overlapsWatchRun(window, watchRun));
        const watchRun = twin >= 0
            ? unmatched.splice(twin, 1)[0]
            : [...movingMinutes.keys()].find((matched) => sitsInsideWatchRun(window, matched));
        if (watchRun) {
            const known = movingMinutes.get(watchRun) ?? watchRun.durationMinutes;
            movingMinutes.set(watchRun, Math.min(known, movingMinutesOf(watchRun, run)));
            continue;
        }
        km += run.distanceKm;
        minutes += run.durationMinutes;
        runs += 1;
    }
    watchRuns.forEach((run) => { minutes += movingMinutes.get(run) ?? run.durationMinutes; });
    return { km, minutes: Math.round(minutes * 100) / 100, runs };
}

/** 이번 주(월~일) 러닝 마일리지: 거리(주)·시간(덧붙임)·달린 횟수와 요일별 거리. */
export function summarizeWeeklyRunning(weekLogs = [], { todayStr = '', weekStrs = [] } = {}) {
    const byDate = new Map();
    (weekLogs || []).forEach((log) => { if (log?.date) byDate.set(String(log.date), log); });
    const days = (weekStrs || []).map((dateStr) => {
        const day = sumDailyRunning(byDate.get(dateStr));
        return {
            date: dateStr,
            km: Math.round(day.km * 10) / 10,
            minutes: Math.round(day.minutes),
            isFuture: !!todayStr && dateStr > todayStr,
            isToday: dateStr === todayStr
        };
    });
    const totalKm = Math.round(days.reduce((sum, d) => sum + d.km, 0) * 10) / 10;
    const totalMinutes = days.reduce((sum, d) => sum + d.minutes, 0);
    const runDays = days.filter((d) => d.km > 0).length;
    return { days, totalKm, totalMinutes, runDays };
}

export function getHabitGroupRecordStatus(groupOrType = '', dailyLog = {}) {
    const group = typeof groupOrType === 'object' ? groupOrType : getHabitGroupById(groupOrType);
    const type = group?.type || (String(groupOrType || '').trim() === 'exercise' ? 'exercise' : '');
    if (type !== 'exercise') {
        return { type, complete: false, source: '', recordTab: 'exercise' };
    }

    if (group?.requirement?.kind === 'running') {
        const evaluation = evaluateRunningRecord(dailyLog.exercise, group.requirement);
        return {
            type: 'exercise',
            complete: evaluation.qualified,
            source: 'running',
            recordTab: 'exercise',
            reason: evaluation.reason
        };
    }

    if (group?.requirement?.kind === 'steps') {
        const minSteps = Number(group.requirement.minSteps || 10000) || 10000;
        return {
            type: 'exercise',
            complete: hasStepGoalRecord(dailyLog, minSteps),
            source: 'steps',
            recordTab: 'exercise',
            stepCount: getStepCount(dailyLog),
            minSteps
        };
    }

    return {
        type: 'exercise',
        complete: group ? hasExerciseRecord(dailyLog) : hasAnyHabitGroupExerciseRecord(dailyLog),
        source: 'exercise',
        recordTab: 'exercise'
    };
}

export function getRecommendedHabitGroups(dailyLog = {}, joinedGroupIds = []) {
    const joinedSet = new Set((joinedGroupIds || []).map(id => String(id || '').trim()).filter(Boolean));
    return getVisibleHabitGroups()
        .filter(group => !joinedSet.has(group.id))
        .sort((a, b) => {
            const memberDiff = (Number(b.memberCountEstimate) || 0) - (Number(a.memberCountEstimate) || 0);
            if (memberDiff) return memberDiff;
            return DEFAULT_HABIT_GROUPS.indexOf(a) - DEFAULT_HABIT_GROUPS.indexOf(b);
        });
}

function normalizeDateArray(values = []) {
    return [...new Set((Array.isArray(values) ? values : [])
        .map(value => String(value || '').trim())
        .filter(Boolean))]
        .sort();
}

/** "2026-09-14" 두 개 사이의 날짜 수. 끝나는 날을 포함해 센다. */
function countDaysInclusive(fromDateStr = '', toDateStr = '') {
    const from = Date.parse(`${String(fromDateStr).trim()}T00:00:00+09:00`);
    const to = Date.parse(`${String(toDateStr).trim()}T00:00:00+09:00`);
    if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
    return Math.round((to - from) / 86400000) + 1;
}

// 이 바퀴가 끝났는가 — 기간이 지났거나 보상을 받았다. 서버의 isHabitGroupRoundOver 와 같은 규칙.
// 2026-10-03 제보: "소모임 기간 종료가 지났는데 계속 떠있네? 마무리하고 결과 알려주고
// 리워드 확인하는 절차, 새로 소모임을 시작하는 절차가 필요하겠어."
export function isHabitGroupRoundOver(progressSummary = {}) {
    return !!(progressSummary.windowExpired || progressSummary.rewardStatus === 'paid');
}

/** 4주가 아직 진행 중인가 — 그동안은 마무리를 못 한다(서버 isHabitGroupWindowOpen 과 같은 규칙, 2026-11-22). 나가기는 getHabitGroupLeaveLock·getHabitGroupLeaveForfeitPoints. */
export function isHabitGroupWindowOpen(progressSummary = {}) {
    return !!progressSummary.windowEndDate && !progressSummary.windowExpired;
}

/**
 * 모임을 나갈 수 없는 까닭. '' 이면 나갈 수 있다(서버 getHabitGroupLeaveLock 과 같은 규칙, 판정은 서버가 한다).
 * 2026-12-09 대표: 보상 전이면 어느 모임이든 참가비를 포기하고 나간다. 4주가 끝날 때까지 잠그는 경우 둘:
 *  - 'rewarded': 14번을 채워 보상을 받은 4주(나가도 다른 모임에 못 들어간다)
 *  - 'partnerCover': 런비커스 특별 초대(참가비 면제) 첫 4주(11-24 규칙: 모임을 마쳐야 기본 앱으로)
 * membership.entryFeeStatus 는 회원의 모임 문서 값이다 — 특별 초대로 면제된 바퀴는 'partner_cover_waived'.
 */
export function getHabitGroupLeaveLock(progressSummary = {}, membership = {}) {
    if (!isHabitGroupWindowOpen(progressSummary)) return '';
    if (progressSummary.rewardStatus === 'paid') return 'rewarded';
    if (membership?.groupId === RUNBICKERS_GROUP_ID && membership?.entryFeeStatus === 'partner_cover_waived') return 'partnerCover';
    return '';
}

/**
 * 나가면 돌려받지 못하는 참가비(P). 0 보다 크면 나가기 전에 「참가비는 돌려드리지 않아요」를 묻는다(window.leaveHabitGroup).
 * 2026-12-09 대표: 보상 전이면 참가비를 돌려받지 않는다는 확인 뒤 나간다.
 * 4주가 끝난 것을 알 때만 묻지 않는다. 진행을 못 읽었으면(시간 초과 — windowEndDate 가 비고 windowExpired 도 false)
 * 아직 4주 중일 수 있으니 규칙의 참가비로 묻는다 — 서버는 보상 전 회원을 그대로 내보낸다.
 * 특별 초대로 면제된 바퀴('partner_cover_waived')는 낸 참가비가 없다(그 4주는 서버가 나가기를 막는다).
 */
export function getHabitGroupLeaveForfeitPoints(progressSummary = {}, membership = {}) {
    if (progressSummary?.windowExpired) return 0;
    if (membership?.entryFeeStatus === 'partner_cover_waived') return 0;
    return Number(progressSummary?.entryFeePoints) || 0;
}

/** 'YYYY-MM-DD' → '12.18' */
export function formatHabitGroupShortDate(dateStr = '') {
    const m = String(dateStr || '').match(/^\d{4}-(\d{2})-(\d{2})$/);
    return m ? `${Number(m[1])}.${Number(m[2])}` : '';
}

export function summarizeHabitGroupProgress(progress = {}, todayStr = '') {
    const rules = getHabitGroupRules(progress.groupId);
    const submittedDates = normalizeDateArray(progress.submittedDates);
    const approvedDates = normalizeDateArray(progress.approvedDates);
    const pendingDates = normalizeDateArray(progress.pendingDates);
    const rejectedDates = normalizeDateArray(progress.rejectedDates);
    const submittedCount = Array.isArray(progress.submittedDates) ? submittedDates.length : Number(progress.submittedCount || 0) || 0;
    const approvedCount = Array.isArray(progress.approvedDates) ? approvedDates.length : Number(progress.approvedCount || 0) || 0;
    const pendingCount = Array.isArray(progress.pendingDates) ? pendingDates.length : Number(progress.pendingCount || 0) || 0;
    const remainingCount = Math.max(0, rules.rewardTarget - submittedCount);

    // 14번은 아무 때나 채우면 되는 것이 아니라 4주(28일) 창 안에서 채워야 한다.
    // 화면이 그 창을 말해 주지 않으면, 남은 날을 알 방법이 없다.
    const startedDate = String(progress.startedDate || '').trim();
    const windowEndDate = String(progress.windowEndDate || '').trim();
    const daysLeft = (windowEndDate && todayStr)
        ? countDaysInclusive(todayStr, windowEndDate)
        : null;

    return {
        startedDate,
        windowEndDate,
        windowDaysLeft: Number.isFinite(daysLeft) ? Math.max(0, daysLeft) : null,
        windowExpired: Number.isFinite(daysLeft) ? daysLeft <= 0 : false,
        submittedDates,
        approvedDates,
        pendingDates,
        rejectedDates,
        submittedCount,
        approvedCount,
        pendingCount,
        rejectedCount: Array.isArray(progress.rejectedDates) ? rejectedDates.length : Number(progress.rejectedCount || 0) || 0,
        remainingCount,
        rewardStatus: progress.rewardStatus || 'in_progress',
        rewardPoints: getHabitGroupRoundRewardPoints(progress, rules),
        entryFeePoints: Number(progress.entryFeePoints || rules.entryFeePoints) || rules.entryFeePoints,
        target: rules.rewardTarget,
        complete: submittedCount >= rules.rewardTarget
    };
}

function shouldCountCheckinForProgress(checkin = null) {
    if (!checkin || typeof checkin !== 'object') return false;
    const status = String(checkin.reviewStatus || 'pending').trim();
    return !!checkin.date
        && checkin.countsTowardReward !== false
        && (status === 'pending' || status === 'approved');
}

export function applyHabitGroupProgressChange(progress = {}, previousCheckin = null, nextCheckin = null) {
    const next = {
        ...progress,
        submittedDates: normalizeDateArray(progress.submittedDates),
        approvedDates: normalizeDateArray(progress.approvedDates),
        pendingDates: normalizeDateArray(progress.pendingDates),
        rejectedDates: normalizeDateArray(progress.rejectedDates)
    };

    const removeDate = (key, date) => {
        if (!date) return;
        next[key] = normalizeDateArray(next[key]).filter(item => item !== date);
    };
    const addDate = (key, date) => {
        if (!date) return;
        next[key] = normalizeDateArray([...normalizeDateArray(next[key]), date]);
    };
    const removeCheckin = (checkin) => {
        if (!checkin?.date) return;
        removeDate('submittedDates', checkin.date);
        removeDate('pendingDates', checkin.date);
        removeDate('approvedDates', checkin.date);
        removeDate('rejectedDates', checkin.date);
    };
    const addCheckin = (checkin) => {
        if (!checkin?.date) return;
        const status = String(checkin.reviewStatus || 'pending').trim();
        if (shouldCountCheckinForProgress(checkin)) {
            addDate('submittedDates', checkin.date);
            if (status === 'approved') addDate('approvedDates', checkin.date);
            else addDate('pendingDates', checkin.date);
            return;
        }
        if (status === 'rejected') addDate('rejectedDates', checkin.date);
    };

    removeCheckin(previousCheckin);
    addCheckin(nextCheckin);

    const summary = summarizeHabitGroupProgress(next);
    return {
        ...next,
        submittedDates: summary.submittedDates,
        approvedDates: summary.approvedDates,
        pendingDates: summary.pendingDates,
        rejectedDates: summary.rejectedDates,
        submittedCount: summary.submittedCount,
        approvedCount: summary.approvedCount,
        pendingCount: summary.pendingCount,
        rejectedCount: summary.rejectedCount,
        rewardStatus: next.rewardStatus === 'paid'
            ? 'paid'
            : summary.submittedCount >= summary.target
            ? 'pending_review'
            : 'in_progress'
    };
}

export function summarizeHabitGroups({ groups = DEFAULT_HABIT_GROUPS, memberships = [], checkins = [] } = {}) {
    const activeMemberships = memberships.filter(item => item?.active !== false);
    const joinedGroupIds = new Set(activeMemberships.map(item => item.groupId).filter(Boolean));
    const checkedGroupIds = new Set(checkins
        .filter(item => String(item?.reviewStatus || 'pending') !== 'rejected')
        .map(item => item.groupId)
        .filter(Boolean));
    const joinedGroups = groups.filter(group => joinedGroupIds.has(group.id));

    return {
        joinedCount: joinedGroups.length,
        checkedInCount: joinedGroups.filter(group => checkedGroupIds.has(group.id)).length,
        recommendedCount: groups.filter(group => !joinedGroupIds.has(group.id)).length,
        joinedGroupIds,
        checkedGroupIds
    };
}

/**
 * 모임장 컨펌 목록에 띄우기 전에 서버의 자동 승인을 기다리는 시간.
 *
 * 인증은 대기로 저장되고 몇 초 뒤 서버가 그날 기록을 보고 승인한다(functions/group-auto-checkin.js).
 * 그 사이에 목록을 읽으면 이미 승인될 기록이 컨펌할 것처럼 뜨고, 목록은 1분 동안 남는다
 * (2026-12-15 대표 제보 — 저장 3초 뒤 승인된 본인 기록 두 건이 떴다).
 */
export const HABIT_GROUP_AUTO_REVIEW_WAIT_MS = 2 * 60 * 1000;

/** 방금 올라와 서버가 아직 보고 있을 대기 인증인가. updatedAtMs 는 마지막으로 저장한 때(모르면 0). */
export function isAwaitingAutoGroupReview(updatedAtMs, nowMs = Date.now()) {
    return updatedAtMs > 0 && nowMs - updatedAtMs < HABIT_GROUP_AUTO_REVIEW_WAIT_MS;
}
