/**
 * 사진·영상을 올리면 「저장」을 누르지 않아도 그 자리에서 기록에 넣는다 (2026-12-30 대표 결정).
 *
 * 「저장」을 누르지 않고 나간 새 회원은 첫 기록 성공 창도, 받은 포인트도 보지 못했고 다음 날 12% 만
 * 돌아왔다(누른 회원 30%). 그동안은 AI 분석이 끝까지 성공했을 때만 사진이 딸려 저장됐다.
 *
 * 여기는 **무엇을 쓸지만** 정한다. 쓰기·화면·순서는 app-core.js 가 한다.
 *
 * - 올린 사진 한 장만 쓴다. 적고 있던 감사 일기·체중·혈압·혈당은 건드리지 않는다(그건 「저장」이 한다).
 * - 날짜는 **사진을 고를 때 정해진 날짜**다. 올라가는 사이에 자정이 지나도, 다른 날을 열어 봐도 그 날에 넣는다.
 * - firestore.rules 의 isValidDailyLog 가 userId·date 를 요구한다. 지우는 쓰기도 늘 함께 보낸다.
 *
 * 의존성이 없는 순수 모듈이다(테스트에서 그대로 불러온다).
 */

const EXERCISE_FIELDS = {
    cardio: { list: 'cardioList', url: 'imageUrl', thumb: 'imageThumbUrl' },
    strength: { list: 'strengthList', url: 'videoUrl', thumb: 'videoThumbUrl' }
};

export function isExerciseMediaKind(kind = '') {
    return Object.hasOwn(EXERCISE_FIELDS, kind);
}

/** 같은 날 같은 칸이면 같은 열쇠다. 칸에 새 사진을 넣으면 앞 사진의 저장은 그만둔다. */
export function mediaAutoSaveKey(dateStr = '', job = {}) {
    return [dateStr, job.kind, job.slot || job.mediaId || ''].join('|');
}

/** 그 칸에 지금 저장돼 있는 원본 주소. 없으면 빈 글. */
export function savedMediaUrl(log = {}, job = {}) {
    if (job.kind === 'diet') return String(log?.diet?.[`${job.slot}Url`] || '');
    if (job.kind === 'sleep') return String(log?.sleepAndMind?.sleepImageUrl || '');
    const fields = EXERCISE_FIELDS[job.kind];
    const items = fields ? log?.exercise?.[fields.list] : null;
    const item = (Array.isArray(items) ? items : []).find((entry) => String(entry?.mediaId || '') === String(job.mediaId || ''));
    return String(item?.[fields?.url] || '');
}

/**
 * 식단·수면 사진 한 장을 넣는 조각. 다른 칸은 담지 않는다(merge 쓰기라 그대로 남는다).
 *
 * analysis — 지금 화면에 있는 그 칸의 분석. 저장돼 있던 사진이 다른 사진으로 바뀔 때만 함께 쓴다:
 * 안 쓰면 앞 사진의 분석이 새 사진 옆에 남는다. 처음 넣는 칸에는 쓰지 않는다 — 분석이 먼저
 * 저장됐을 수 있다.
 * defaults — 그날 문서에 아직 없을 때만 넣는 값(이름·공개 설정).
 */
export function buildPhotoSavePatch({ uid, dateStr, job, url, thumbUrl = null, savedLog = {}, analysis = null, defaults = {} }) {
    const patch = { userId: uid, date: dateStr };
    const previousUrl = savedMediaUrl(savedLog, job);
    const replaced = !!previousUrl && previousUrl !== url;
    if (job.kind === 'diet') {
        patch.diet = { [`${job.slot}Url`]: url, [`${job.slot}ThumbUrl`]: thumbUrl || null };
        if (replaced) patch.dietAnalysis = { [job.slot]: analysis || null };
    } else if (job.kind === 'sleep') {
        patch.sleepAndMind = { sleepImageUrl: url, sleepImageThumbUrl: thumbUrl || null };
        if (replaced) patch.sleepAndMind.sleepAnalysis = analysis || null;
    } else {
        return null;
    }
    Object.entries(defaults).forEach(([key, value]) => {
        if (value !== undefined && value !== null && savedLog?.[key] === undefined) patch[key] = value;
    });
    return patch;
}

/**
 * 식단·수면 사진을 지우는 조각. 분석도 함께 지운다 — 남기면 점수에 계속 잡힌다.
 * merge 쓰기에서는 키를 빼면 서버 값이 남으므로 null 을 적는다.
 */
export function buildPhotoRemovalPatch({ uid, dateStr, job }) {
    const patch = { userId: uid, date: dateStr };
    if (job.kind === 'diet') {
        patch.diet = { [`${job.slot}Url`]: null, [`${job.slot}ThumbUrl`]: null };
        patch.dietAnalysis = { [job.slot]: null };
    } else if (job.kind === 'sleep') {
        patch.sleepAndMind = { sleepImageUrl: null, sleepImageThumbUrl: null, sleepAnalysis: null };
    } else {
        return null;
    }
    return patch;
}

/** 운동 목록에 넣을 한 항목. */
export function buildExerciseMediaItem({ job, url, thumbUrl = null, analysis = null, durationMinutes }) {
    const fields = EXERCISE_FIELDS[job.kind];
    if (!fields || !job.mediaId || !url) return null;
    return {
        mediaId: job.mediaId,
        [fields.url]: url,
        [fields.thumb]: thumbUrl || null,
        aiAnalysis: analysis || null,
        durationMinutes
    };
}

/**
 * 운동 목록은 항목을 통째로 바꿔 쓴다. 원본 저장 → 작은 사진 → 분석이 차례로 따로 들어오므로,
 * **같은 사진·영상이면** 이번에 모르는 값은 서버에 있던 것을 둔다. 안 그러면 늦게 온 작은 사진이
 * 먼저 저장된 분석을 지운다. 다른 영상으로 바뀌었으면 앞 영상의 것이라 두지 않는다(시간은 회원이 적은 값이라 둔다).
 * 시간은 undefined 가 "모른다", null 이 "회원이 비웠다" 다.
 */
export function mergeExerciseMediaItem(kind, savedItem = null, incoming = {}) {
    const fields = EXERCISE_FIELDS[kind];
    if (!fields) return incoming;
    if (!savedItem) return { ...incoming, durationMinutes: incoming.durationMinutes ?? null };
    const same = !!incoming[fields.url] && savedItem[fields.url] === incoming[fields.url];
    return {
        ...incoming,
        [fields.thumb]: incoming[fields.thumb] || (same ? savedItem[fields.thumb] : null) || null,
        aiAnalysis: incoming.aiAnalysis || (same ? savedItem.aiAnalysis : null) || null,
        durationMinutes: (incoming.durationMinutes === undefined ? savedItem.durationMinutes : incoming.durationMinutes) ?? null
    };
}

/** 쓴 조각을 휴대폰에 들고 있는 그날 기록에 겹친다. 한 겹 안쪽까지만 합친다(목록은 통째로 바꾼다). */
export function applyMediaPatchToLog(log = {}, patch = {}) {
    const next = { ...(log || {}) };
    Object.entries(patch || {}).forEach(([key, value]) => {
        const mergeable = value && typeof value === 'object' && !Array.isArray(value);
        next[key] = mergeable ? { ...(next[key] || {}), ...value } : value;
    });
    return next;
}

/** 이 조각이 그 칸의 사진 주소를 정하는가(지우는 null 도 정하는 것이다). 분석만 담은 조각이면 false. */
export function patchSetsMediaUrl(patch = {}, job = {}) {
    if (job.kind === 'diet') return patch?.diet?.[`${job.slot}Url`] !== undefined;
    if (job.kind === 'sleep') return patch?.sleepAndMind?.sleepImageUrl !== undefined;
    return false;
}

/**
 * v664 까지의 앱이 남긴 미뤄 둔 쓰기는 하루의 식단·운동 전체를 들고 있다(queuedAt 이 없다). 그대로 쓰면 그 뒤에
 * 저장한 사진을 지우고 지운 사진을 되살린다. 자기 칸만 남긴다. 남길 것이 없으면 null.
 */
export function normalizeQueuedMediaEntry(entry) {
    if (!entry || entry.queuedAt || entry.exerciseOp) return entry;
    const docId = String(entry.docId || '');
    const at = docId.lastIndexOf('_');
    const patch = entry.patchBody || {};
    const base = { userId: docId.slice(0, at), date: docId.slice(at + 1) };
    const pick = (source, keys) => Object.fromEntries(keys.filter((key) => source?.[key] !== undefined).map((key) => [key, source[key]]));
    const next = { ...entry, committedData: null, queuedAt: entry.updatedAt || 1 };
    const fields = EXERCISE_FIELDS[entry.kind];
    if (fields) {
        const list = patch.exercise?.[fields.list];
        const incomingItem = (Array.isArray(list) ? list : []).find((item) => String(item?.mediaId || '') === entry.target);
        if (!incomingItem) return null;
        // 예전 앱의 null 은 "비웠다" 가 아니라 "모른다" 였다.
        const item = { ...incomingItem, durationMinutes: incomingItem.durationMinutes ?? undefined };
        return { ...next, patchBody: base, exerciseOp: { type: entry.kind, incomingItem: item } };
    }
    if (entry.kind === 'diet') {
        next.patchBody = { ...base, diet: pick(patch.diet, [`${entry.target}Url`, `${entry.target}ThumbUrl`]) };
        if (patch.dietAnalysis?.[entry.target]) next.patchBody.dietAnalysis = { [entry.target]: patch.dietAnalysis[entry.target] };
        return next;
    }
    if (entry.kind === 'sleep') {
        next.patchBody = { ...base, sleepAndMind: pick(patch.sleepAndMind, ['sleepImageUrl', 'sleepImageThumbUrl', 'sleepAnalysis']) };
        return next;
    }
    return null;
}

/**
 * 사진 칸 하나에 한 일을 하루 기록 사본에 되풀이한다. 하루를 통째로 들고 있다가 나중에 쓰거나 그리는 곳
 * (오프라인 보관함, 읽는 중이던 기록)이 그 사이 저장한 사진을 지우거나 지운 사진을 되살리지 않게 한다.
 *
 * write: { job, removed, patch(식단·수면 조각), item(운동 한 항목) }
 */
export function applyMediaWriteToLog(log = {}, { job = {}, removed = false, patch = {}, item = null } = {}) {
    const next = applyMediaPatchToLog(log, patch);
    const fields = EXERCISE_FIELDS[job.kind];
    if (!fields || (!removed && !item)) return next;
    const list = Array.isArray(next.exercise?.[fields.list]) ? next.exercise[fields.list] : [];
    const isTarget = (entry) => String(entry?.mediaId || '') === String(job.mediaId || '');
    const merged = removed ? null : mergeExerciseMediaItem(job.kind, list.find(isTarget), item);
    const nextList = !merged ? list.filter((entry) => !isTarget(entry))
        : list.some(isTarget) ? list.map((entry) => (isTarget(entry) ? merged : entry))
            : [...list, merged];
    next.exercise = { ...(next.exercise || {}), [fields.list]: nextList };
    return next;
}

/**
 * 저장을 알리는 한 줄의 문구 열쇠와 값. 여러 장이 잇따라 저장되면 한 번에 모아 말한다.
 * 사진 없이 걸음수만 넣었으면 걸음수를 말한다. 오늘이 아닌 날에 넣었으면 그 날짜를 말한다 — 자정을 넘기면 어느 날에 들어갔는지 알 수 없다.
 */
export function describeMediaAutoSave({ count = 0, steps = 0, points = 0, dateStr = '', todayStr = '' } = {}) {
    if (!(count > 0)) {
        return steps > 0 ? { key: `steps.manual.${points > 0 ? 'donePoints' : 'done'}`, params: { count: steps.toLocaleString('en-US'), points } } : null;
    }
    const otherDay = !!dateStr && !!todayStr && dateStr !== todayStr;
    const key = `mediaAutoSave.toast${otherDay ? 'OtherDay' : ''}${points > 0 ? 'Points' : ''}`;
    return { key, params: { n: count, points, date: dateStr } };
}

const DIET_METRIC_KEYS = ['weight', 'glucose', 'bpSystolic', 'bpDiastolic'];

function isSameRecordValue(a, b) {
    const left = String(a ?? '').trim();
    const right = String(b ?? '').trim();
    if (left === right) return true;
    return left !== '' && right !== '' && Number(left) === Number(right);
}

/**
 * 화면에는 있는데 기록에는 아직 없는 것의 이름들(「저장」이 맡을 것). log 는 휴대폰에 든 그날 기록이다.
 * form: { metrics, sleepHours, gratitudeChanged, meditationCompletedAt, stepCount, mediaLeft, mediaRemoved, exerciseDetailLeft }
 */
export function listUnsavedRecordFields(log = {}, form = {}) {
    const mind = log?.sleepAndMind || {};
    const isMetricChanged = (key) => !isSameRecordValue(form.metrics?.[key], log?.metrics?.[key]);
    const steps = Number(form.stepCount) || 0;
    return [
        form.mediaLeft && 'media',
        form.mediaRemoved && 'removedMedia',
        form.exerciseDetailLeft && 'exerciseDetail',
        isMetricChanged('weight') && 'weight',
        isMetricChanged('glucose') && 'glucose',
        (isMetricChanged('bpSystolic') || isMetricChanged('bpDiastolic')) && 'bloodPressure',
        steps > 0 && steps !== (Number(log?.steps?.count) || 0) && 'steps',
        !isSameRecordValue(form.sleepHours, mind.sleepHours) && 'sleepHours',
        form.meditationCompletedAt && form.meditationCompletedAt !== mind.meditationCompletedAt && 'meditation',
        form.gratitudeChanged && 'gratitude'
    ].filter(Boolean);
}

/** 그 탭에 저장된 것이 하나라도 있는가. 아무것도 없는 날에 "모두 저장됐어요" 라고 하지 않는다. */
export function hasSavedRecordInTab(log = {}, tab = '') {
    if (tab === 'diet') {
        return Object.entries(log?.diet || {}).some(([key, value]) => key.endsWith('Url') && !!value)
            || DIET_METRIC_KEYS.some((key) => String(log?.metrics?.[key] ?? '').trim() !== '');
    }
    if (tab === 'exercise') {
        const { cardioList, strengthList, healthSessions } = log?.exercise || {};
        return [cardioList, strengthList, healthSessions].some((list) => Array.isArray(list) && list.length > 0)
            || Number(log?.steps?.count) > 0;
    }
    if (tab === 'sleep') {
        const mind = log?.sleepAndMind || {};
        return !!(mind.sleepImageUrl || mind.sleepHours || mind.meditationDone || mind.gratitude || log?.gratitudeWritten);
    }
    return false;
}

/** 올리기에 실패한 뒤 몇 번째에 얼마나 쉬었다 다시 할지. 다 쓰면 null — 그때는 「저장」이 맡는다. */
const UPLOAD_RETRY_DELAYS_MS = [5000, 20000, 60000];
export function nextUploadRetryDelay(retried = 0) {
    return UPLOAD_RETRY_DELAYS_MS[retried] ?? null;
}
