// 첫 기록 뒤 다음 끼니에 돌아올 길 하나를 기기에 맞춰 고른다(가입 안내의 "다음 끼니" 칸은 2026-11-07 에 지웠다).
//
// 2026-11-02: 최근 60일 가입자 중 웹만 쓴 사람의 첫 기록은 8%, 플레이 앱은 63% 였다. 웹에는 돌아올 길이
// 없었다 — 홈 화면 아이콘도 없고, 알림 허락은 3%, 첫 기록 안내 메일은 43명 중 1명을 데려왔다.
// 같은 날 대표: "바탕화면 앱 설치하기를 더 우선 권유해야겠지", "PWA를 사용중인 유저를 구글 플레이스토어 앱을
// 깔으라고 권유하는 건 아닌 듯. HBT 빠진 마이너 버전으로 가라는 것과 같을테니." 그래서 웹에서는 웹 앱 설치만
// 권한다. 같은 브라우저·같은 로그인이라 스토어를 거치지 않는다(플레이 앱 권유를 누른 9명 중 앱을 연 사람은 0명).
// 설계: tasks/2026-11-02_가입_안내_끝_첫기록_설계.md

/**
 * @returns {'notify'|'install'|null}
 *   notify  — 플레이 앱 안: 알림을 허락받아 식사 시간에 부른다
 *   install — 웹: 웹 앱을 바탕화면·홈 화면에 설치하게 한다(어느 기기든)
 *   null    — 이미 설치한 웹 앱으로 열었다
 */
export function resolveReturnPath({ inPlayApp = false, standalone = false } = {}) {
    if (inPlayApp) return 'notify';
    if (standalone) return null;
    return 'install';
}

// 다음 끼니 시각. 습관 알림(settings.reminderPreference.hourKst, 회원 시각)은 하루 한 번 이 시각에,
// 그날 기록이 없을 때만 간다.
export function nextMealReminderHour(hour) {
    const h = Number(hour);
    if (h < 11) return 12;
    if (h < 17) return 18;
    return 12;
}

// 첫 기록 결과 창의 알림 허락 결과(ensureAppNotificationPermission 의 status)를 서버에 남길 이름으로 줄인다.
// settings.firstRecordReturn.result — 관제탑 「🌱 성장」의 "허락된 사람" 이 이 값을 센다(2026-11-23 설계 4-0).
export function normalizeReminderPermissionResult(status) {
    if (status === 'granted') return 'granted';
    if (status === 'permission-denied') return 'denied';
    if (status === 'permission-dismissed') return 'dismissed';
    if (status === 'unsupported' || status === 'install-required') return 'unsupported';
    return 'error';
}

// 가입 안내에서 어느 단추를 크게 보일지(2026-12-28). 가입의 47% 가 밤 8시~아침 7시인데, 그때 「지금 찍기」 를
// 고른 사람은 21%(낮 10~14시 41%)였다. 밤에는 눈앞에 먹을 것이 없으니 찍어 둔 사진을 먼저 권한다.
// 설계: tasks/2026-12-28_가입_첫화면_찍어둔_사진_설계.md
export function isNightForFoodPhoto(hour) {
    const h = Number(hour);
    return h >= 20 || h < 7;
}

// 첫 기록 사진을 어느 날의 기록으로 둘지. 오늘 찍은 것이 하나라도 있으면 오늘, 없고 어제 것이 있으면 어제,
// 둘 다 아니면 ''(받지 않는다). captures: [{ date, kstDate }] — 해외에서 찍으면 두 날짜가 다를 수 있다.
export function pickFirstRecordDate({ captures = [], todayStr = '', yesterdayStr = '' } = {}) {
    const has = (day) => !!day && captures.some((c) => c && (c.date === day || c.kstDate === day));
    if (has(todayStr)) return todayStr;
    return has(yesterdayStr) ? yesterdayStr : '';
}

// 2026-11-23 설계 4-1: 기록한 날이 딱 하루인 회원에게 식단 탭 맨 위에서 둘째 기록을 권한다.
// 첫 기록 당일에는 보이지 않는다(그 하루가 오늘이면 아니다). complete 가 false 면 기록을 다 읽지 못한
// 것이라 하루뿐인지 알 수 없다 — 그때는 보이지 않는다.
export function isSecondRecordDay({ activeDates = [], todayStr = '', complete = true } = {}) {
    if (!complete || !todayStr) return false;
    const dates = [...new Set(activeDates)];
    return dates.length === 1 && dates[0] < todayStr;
}

// 둘째 기록 상자 아래 알림 줄. 플레이 앱에서, 습관 알림이 꺼져 있고, 이 줄에 한 번도 답하지 않은 회원에게만.
// "나중에" 를 한 번 누르면 다시 묻지 않는다(settings.secondRecordPrompt.choice).
export function shouldOfferSecondRecordReminder({ inPlayApp = false, reminderEnabled = false, prompt = null } = {}) {
    return !!inPlayApp && !reminderEnabled && !prompt?.choice;
}

// "내일부터 이 시간에" — 앱을 다시 연 지금 시각. 밤과 새벽(22시~7시)은 끼니 시각으로 옮긴다.
export function secondRecordReminderHour(hour) {
    const h = Math.floor(Number(hour));
    if (h >= 8 && h <= 21) return h;
    return nextMealReminderHour(h);
}
