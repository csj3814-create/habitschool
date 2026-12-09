import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

const ADMIN = readRepoFile('admin.html');
const RUNTIME = readRepoFile('functions/runtime.js');

// 관제탑은 열 때마다 users 컬렉션을 통째로 읽었다. 회원 606명이면 606건이고,
// 소비처가 다섯 곳이라 회원이 늘면 그대로 늘어난다.
describe('회원 목록을 통째로 읽지 않는다', () => {
    it('users 컬렉션 전체 읽기가 남아 있지 않다', () => {
        expect(ADMIN).not.toContain("getDocs(collection(db, 'users'))");
    });

    it('emailLogs 컬렉션 전체 읽기도 없앴다', () => {
        // 문서마다 보낸 메일 본문이 들어 있어, 목록을 열 때마다 그만큼 내려받았다.
        expect(ADMIN).not.toContain("getDocs(collection(db, 'emailLogs'))");
        expect(ADMIN).toContain('getNormalizedEmailLog(m.emailLog || {}');
    });

    it('서버가 준 목록을 기존 소비처 모양으로 감싼다', () => {
        // 다섯 곳을 전부 고쳐 쓰는 대신 forEach(u => u.data()) 모양을 유지한다.
        expect(ADMIN).toContain('function toMemberSnapshot(members)');
        expect(ADMIN).toContain('callback({ id: member.uid, data: () => member })');
        expect(ADMIN).toContain('const usersPromise = fetchAdminMemberSnapshot();');
    });

    it('서버는 목록에 healthProfile 을 싣지 않는다', () => {
        // 한 명 열 때만 필요한 값이다. 목록에 넣으면 606배가 된다.
        const fn = RUNTIME.split('async function buildAdminMemberList() {')[1].split('\n}\n')[0];
        expect(fn).not.toContain('healthProfile');
        expect(fn).toContain('blockedUsers: blocked.slice(0, 3)');
        expect(fn).toContain('blockedCount: blocked.length');
    });

    it('잘라 온 차단 목록을 개수로 착각하지 않는다', () => {
        expect(ADMIN).toContain('Number(d.blockedCount ?? d.blockedUsers?.length ?? 0)');
    });
});

// 목록의 '최근 기록일' 은 daily_logs 500건 창에서 나왔다. 하루 20~30건이면 그 창은
// 최근 20~25일이고, 그보다 오래 쉰 회원은 날짜가 빈칸으로 보인다.
describe('최근 기록일이 조회 창에 매여 있지 않다', () => {
    it('회원 문서의 lastLogDate 를 쓴다', () => {
        // 500건 창의 r.date 는 폴백으로도 남기지 않는다 — 그 조회를 브라우저에서 없앴다.
        expect(ADMIN).toContain("date: m.lastLogDate || '-',");
    });

    it('기록이 들어오면 트리거가 적어 둔다', () => {
        expect(RUNTIME).toContain('await updateUserLastLogDate(userId, logDate);');
    });

    it('지난 기록을 고쳐도 최근 기록일이 뒤로 가지 않는다', () => {
        const fn = RUNTIME.split('async function updateUserLastLogDate(userId, logDate) {')[1].split('\n}')[0];
        // 앞선 날짜만 앞으로 민다. 이전 값은 복귀 판정에 쓰이므로 그대로 돌려준다.
        expect(fn).toContain('if (known >= logDate) return previous;');
    });

    it('갱신이 실패해도 포인트 정산을 재시도시키지 않는다', () => {
        const fn = RUNTIME.split('async function updateUserLastLogDate(userId, logDate) {')[1].split('\n}')[0];
        expect(fn).toContain('} catch (error) {');
        expect(fn).not.toContain('throw');
    });
});

describe('건강 추이는 서버 한 곳에서 계산한다', () => {
    it('관제탑에 같은 계산을 다시 두지 않는다', () => {
        // 개인 화면과 코호트 화면이 같은 규칙을 쓴다. 두 벌이 되면 조용히 갈라진다.
        expect(ADMIN).not.toContain('function summarizeChange');
        expect(ADMIN).not.toContain('function aggregateWeekly');
        expect(ADMIN).toContain("httpsCallable(fns, 'getHealthTrends')");
    });

    it('uid 를 주면 한 명, 안 주면 코호트', () => {
        const fn = RUNTIME.split('exports.getHealthTrends = onCall(')[1].split('\n);')[0];
        expect(fn).toContain('if (uid) {');
        expect(fn).toContain('loadMemberHealthTrends(uid, todayStr)');
        expect(fn).toContain('loadCohortHealthTrends(todayStr)');
    });

    it('코호트는 회원마다 질의하지 않는다', () => {
        const fn = RUNTIME.split('async function loadCohortHealthTrends(todayStr) {')[1].split('\n}\n')[0];
        expect(fn).toContain('db.collection("daily_logs").where("date", ">=", since).get()');
    });

    it('개인 추이는 캐시하지 않는다', () => {
        // 방금 들어온 기록이 안 보이는 편이 더 나쁘다.
        const fn = RUNTIME.split('exports.getHealthTrends = onCall(')[1].split('\n);')[0];
        const memberBranch = fn.split('if (uid) {')[1].split('}')[0];
        expect(memberBranch).not.toContain('cache');
    });
});

// 스테이징에서 "추이를 불러오지 못했습니다 (setInfo is not defined)" 로 표가 통째로 비었다.
// openDetail 안의 지역 함수를 나중에 도착한 추이가 부르려 했기 때문이다.
describe('프로필 다시 그리기', () => {
    it('setInfo 는 모듈 스코프에 있다', () => {
        expect(ADMIN).toContain('function setInfo(id, value, measuredOn) {');
        expect(ADMIN).not.toContain('const setInfo = (id, value, measuredOn)');
    });

    it('추이가 도착하면 프로필을 다시 그린다', () => {
        expect(ADMIN).toContain('decorateProfileWithMeasurements(hp, memberTrendPayload);');
    });
});

// 좌측 열은 프로필 아래로 처방·포인트 조정·발송 이력이 이어져 모달보다 길다.
// 스크롤을 걷어냈더니 '포인트 수동 조정' 아래가 아예 닿지 않았다.
describe('모달 좌측 열', () => {
    it('스크롤을 유지한다', () => {
        expect(ADMIN).toContain('<div class="modal-col-left" style="overflow-y:auto;padding-right:4px;">');
    });
});

// 2026-09-24: '최근 기록일 채우기' 는 1회성 버튼이었고 할 일을 마쳤다.
// 그 뒤에도 '대상 3명' 이 떴다 — 버튼은 0점짜리 기록도 기록으로 셌고, 자동 갱신은
// 점수가 있는 기록만 센다. 누르면 기록하지 않은 날이 최근 기록일로 들어간다.
// 또 이 카드의 결과 칸이 다른 카드와 같은 id(backfill-result)를 써서 결과가 엉뚱한
// 곳에 찍혔다. 버튼과 서버 함수를 함께 걷어냈다.
describe('최근 기록일은 자동 갱신 하나로만 채운다', () => {
    it('1회성 백필 버튼과 함수가 남아 있지 않다', () => {
        expect(RUNTIME).not.toContain('exports.backfillLastLogDate');
        expect(ADMIN).not.toContain('runLastLogDateBackfill');
        expect(ADMIN).not.toContain("'backfillLastLogDate'");
    });

    it('결과 칸 id 가 하나뿐이다', () => {
        expect(ADMIN.split('id="backfill-result"').length - 1).toBe(1);
    });
});

// 관제탑을 처음 열 때 회원 목록이 나오기까지 15.7초가 걸렸다(운영 실측).
// 두 번째부터는 0.7초 — 함수가 깨어나는 시간과 첫 집계 비용이었다.
describe('회원 목록을 빨리 만든다', () => {
    it('목록이 쓰는 필드만 읽는다', () => {
        // 회원 문서에는 healthProfile·milestones·missionHistory 처럼 목록이 한 번도
        // 보지 않는 것들이 들어 있다. 606개를 통째로 읽으면 그게 전부 따라온다.
        expect(RUNTIME).toContain('db.collection("users").select(...ADMIN_MEMBER_FIELDS).get()');
        expect(RUNTIME).toContain('db.collection("emailLogs").select(...ADMIN_EMAIL_LOG_FIELDS).get()');
    });

    it('보낸 메일 본문은 읽지 않는다', () => {
        const fields = RUNTIME.split('const ADMIN_EMAIL_LOG_FIELDS = [')[1].split('];')[0];
        expect(fields).not.toContain('lastSentHtml');
        expect(fields).toContain('lastSentAt');
    });

    it('한 화면에서 두 번 부르지 않는다', () => {
        // 대시보드 소스 경로와 getData 경로가 각자 불러, 깨어나는 값을 두 번 치렀다.
        expect(ADMIN).toContain('let adminMemberSnapshotInFlight = null;');
        expect(ADMIN).toContain('if (!force && adminMemberSnapshotInFlight) return adminMemberSnapshotInFlight;');
    });
});

// 회원이 607명인데 화면이 "총 0명" 이라고 말한 제보가 있었다. 목록이 아직 안 왔을
// 뿐인데, 불러오는 중과 아무도 없는 것을 같은 문장으로 말하고 있었다.
describe('빈 목록의 이유를 구분해 말한다', () => {
    it('불러오는 중에는 인원수를 말하지 않는다', () => {
        expect(ADMIN).toContain("memberListState === 'loading'");
        expect(ADMIN).toContain("'회원 목록을 불러오는 중…'");
        expect(ADMIN).toContain("'회원 목록을 불러오지 못했습니다'");
    });

    it('실패하면 다시 시도할 수 있다', () => {
        expect(ADMIN).toContain('window.reloadMemberList');
        expect(ADMIN).toContain('다시 시도');
    });

    it('아직 안 받아왔으면 "조건에 맞는 회원 없음" 이라고 하지 않는다', () => {
        expect(ADMIN).toContain("if (memberListState !== 'ready') { renderMemberPagination(0); return; }");
    });

    it('회원 목록은 대시보드보다 오래 기다린다', () => {
        // 9초는 Firestore 를 직접 읽던 시절의 값이다. 콜러블은 깨어나는 데만 몇 초가
        // 걸릴 수 있고, 그때 빈 목록을 받느니 기다리는 편이 낫다.
        expect(ADMIN).toContain('const ADMIN_MEMBER_FETCH_TIMEOUT_MS = 25000;');
        expect(ADMIN).toContain("resolveAdminRead(usersPromise, 'users', EMPTY_ADMIN_QUERY_SNAPSHOT, ADMIN_MEMBER_FETCH_TIMEOUT_MS)");
    });
});

// "10초 이상 기다렸는데 아무것도 안 나와" — 콘솔에도 아무 메시지가 없었다.
// 제한시간이 없는 경로에서 멈춰 있으면 화면도 콘솔도 침묵한다.
describe('멈추면 멈췄다고 말한다', () => {
    it('영원히 기다리는 await 가 없다', () => {
        // getData 의 기본 경로에는 제한시간이 없었다. allowPartial 경로에만 있었다.
        expect(ADMIN).not.toContain('await Promise.all([dailyLogsPromise, usersPromise]);');
        expect(ADMIN).toContain("withAdminTimeout(dailyLogsPromise, '기록 데이터', ADMIN_DASHBOARD_CORE_TIMEOUT_MS)");
        expect(ADMIN).toContain("withAdminTimeout(usersPromise, '회원 목록', ADMIN_MEMBER_FETCH_TIMEOUT_MS)");
    });

    it('회원 목록 콜러블도 제한시간 안에 있다', () => {
        expect(ADMIN).not.toContain('const usersQ = await fetchAdminMemberSnapshot();');
        expect(ADMIN).toContain("withAdminTimeout(fetchAdminMemberSnapshot(), '회원 목록', ADMIN_MEMBER_FETCH_TIMEOUT_MS)");
    });

    it('제한시간이 지나면 이유를 들고 던진다', () => {
        // 조용히 빈 값을 돌려주면 호출부가 "데이터가 없다" 로 착각한다.
        const fn = ADMIN.split('function withAdminTimeout(promise, label, timeoutMs) {')[1].split('\n    }')[0];
        expect(fn).toContain('reject(new Error(');
        expect(fn).toContain('초 안에 받지 못했습니다');
    });

    it('탭 로드 실패를 콘솔이 아니라 화면에 적는다', () => {
        expect(ADMIN).toContain('showTabError(name, e);');
        expect(ADMIN).toContain('function showTabError(name, error)');
        expect(ADMIN).toContain('onclick="refreshTab()"');
    });

    it('다시 시도가 매달린 요청을 다시 물지 않는다', () => {
        // 시간 초과된 promise 가 dedupe 에 남아 있으면 재시도가 같은 것을 또 기다린다.
        const reload = ADMIN.split('window.reloadMemberList = function() {')[1].split('};')[0];
        expect(reload).toContain('adminMemberSnapshotInFlight = null;');
        const refresh = ADMIN.split('window.refreshTab = function() {')[1].split('};')[0];
        expect(refresh).toContain('adminMemberSnapshotInFlight = null;');
    });
});

// 자산&HBT 는 20~30초 만에 열렸다. 그 탭은 daily_logs 500건(1.6MB)을 기다리는데,
// 화면에 그 데이터를 한 글자도 쓰지 않는다.
describe('쓰지 않는 데이터를 기다리지 않는다', () => {
    it('기록이 필요 없는 탭은 기록을 걸지 않는다', () => {
        // 자산&HBT · 차단 현황 · 초대 현황 셋 다 usersQ 만 쓴다.
        const calls = ADMIN.match(/await getData\([^)]*\)/g) || [];
        expect(calls.filter(c => c.includes('withLogs: false'))).toHaveLength(3);
        expect(ADMIN).not.toContain('const { usersQ } = await getData();');
    });

    it('이제 기록을 기다리는 호출부가 없다', () => {
        // 마지막 소비처였던 지표 채우기가 서버로 옮겨갔다.
        expect(ADMIN).not.toContain('const { snap, usersQ } = await getData();');
        expect(ADMIN).not.toContain('fillMemberMetricsWhenReady');
    });

    it('기록 없이 받은 결과를 캐시에 남기지 않는다', () => {
        // snap 이 빈 채로 캐시에 들어가면, 기록이 필요한 호출부가 그걸 물려받아
        // "기록이 없다" 로 잘못 읽는다.
        const branch = ADMIN.split('if (options.withLogs === false) {')[1].split('\n        }')[0];
        expect(branch).toContain('return { snap: EMPTY_ADMIN_QUERY_SNAPSHOT, usersQ };');
        expect(branch).not.toContain('cache =');
    });
});

// 공복혈당·혈압 두 칸 때문에 브라우저가 daily_logs 500건(1.6MB)을 내려받았다.
// 롱폴링 채널을 20~30초 점유해서, 신고 목록·보상마켓 읽기가 그 뒤에 줄을 섰다.
describe('지표는 서버가 추려서 보낸다', () => {
    it('서버가 uid 당 숫자 세 개만 싣는다', () => {
        expect(RUNTIME).toContain('const ADMIN_MEMBER_LOG_FIELDS = [');
        expect(RUNTIME).toContain('db.collection("daily_logs").orderBy("date", "desc").limit(500)');
        expect(RUNTIME).toContain('.select(...ADMIN_MEMBER_LOG_FIELDS).get()');
        expect(RUNTIME).toContain('latestMetrics: buildAdminLatestMetrics(');
    });

    it('본문·사진·식단 분석은 읽지 않는다', () => {
        const fields = RUNTIME.split('const ADMIN_MEMBER_LOG_FIELDS = [')[1].split('];')[0];
        expect(fields).toContain('metrics.glucose');
        expect(fields).not.toContain('dietAnalysis');
        expect(fields).not.toContain('photo');
    });

    it('관제탑은 그 값을 그대로 쓴다', () => {
        expect(ADMIN).toContain('const glu = m.latestMetrics?.glucose || 0;');
        expect(ADMIN).toContain("const rawName = m.latestLogUserName || '';");
    });

    it('회원 목록 경로에 500건 조회가 남아 있지 않다', () => {
        const body = ADMIN.split('async function loadMembers() {')[1];
        const fn = body.slice(0, body.indexOf('window.reloadMemberList'));
        // 주석에는 사연으로 남아 있다. 조회 자체가 없는지를 본다.
        expect(fn).not.toContain("collection(db, 'daily_logs')");
        expect(fn).not.toContain('getData(');
    });
});

// 운영 Network 기록에 getAdminMembers 가 432kB 씩 두 번 찍혔다. 진행 중인 요청만
// 합치고 끝난 결과는 버리고 있어서, 탭마다 같은 목록을 다시 받았다.
describe('회원 목록을 한 번만 받는다', () => {
    it('받아 둔 결과를 다시 쓴다', () => {
        expect(ADMIN).toContain('let adminMemberSnapshotCache = null;');
        expect(ADMIN).toContain('if (!force && adminMemberSnapshotCache) return adminMemberSnapshotCache;');
        expect(ADMIN).toContain('adminMemberSnapshotCache = snapshot;');
    });

    it('새로고침은 그 결과를 버린다', () => {
        const reload = ADMIN.split('window.reloadMemberList = function() {')[1].split('};')[0];
        expect(reload).toContain('adminMemberSnapshotCache = null;');
        const refresh = ADMIN.split('window.refreshTab = function() {')[1].split('};')[0];
        expect(refresh).toContain('adminMemberSnapshotCache = null;');
    });
});

// 자산&HBT 탭은 daily_logs 500건과 blockchain_transactions 500건을 브라우저로
// 내려받았다. 화면이 쓰는 건 문서마다 필드 몇 개뿐인데, 클라이언트 SDK 에는
// 필드 마스크가 없어 문서를 통째로 받아야 한다.
describe('자산&HBT 도 서버가 추려서 보낸다', () => {
    it('서버가 네 출처를 한 번에 읽는다', () => {
        expect(RUNTIME).toContain('exports.getAdminEconomy = onCall(');
        const fn = RUNTIME.split('async function buildAdminEconomy() {')[1].split('\n}')[0];
        expect(fn).toContain('.select(...ADMIN_ECONOMY_LOG_FIELDS).get()');
        expect(fn).toContain('.select(...ADMIN_ECONOMY_TX_FIELDS).get()');
    });

    it('화면 문구는 서버로 옮기지 않는다', () => {
        // 라벨을 functions 에 복제하면 두 벌이 되고 조용히 갈라진다.
        // (주석에는 그 이유로 예시가 적혀 있으니 함수 본문만 본다.)
        const fn = RUNTIME.split('async function buildAdminEconomy() {')[1]
            .split('exports.getAdminEconomy')[0];
        expect(fn).not.toContain('🥗');
        expect(fn).not.toContain('🏅');
        expect(fn).not.toContain('MVP');
        expect(ADMIN).toContain('`🥗 식단 +${r.diet}P`');
        expect(ADMIN).toContain('`🏅 챌린지 완료 (${tier})`');
    });

    it('관제탑에 500건 조회가 남아 있지 않다', () => {
        const points = ADMIN.split('async function loadAllPointsData(usersQ) {')[1].split('\n    }')[0];
        expect(points).not.toContain("collection(db, 'daily_logs')");
        expect(points).not.toContain("collection(db, 'blockchain_transactions')");
        const tx = ADMIN.split('async function loadTxRows() {')[1].split('\n    }')[0];
        expect(tx).not.toContain("collection(db, 'blockchain_transactions')");
    });

    it('한 화면에서 콜러블을 한 번만 부른다', () => {
        // 포인트 내역과 HBT 거래가 같은 payload 를 쓴다.
        expect(ADMIN).toContain('let adminEconomyCache = null;');
        expect(ADMIN).toContain('if (!force && adminEconomyCache) return adminEconomyCache;');
    });

    it('회원 상세 모달도 기록 500건을 기다리지 않는다', () => {
        expect(ADMIN).not.toContain('await Promise.all([getData(), detailLogsPromise])');
        expect(ADMIN).toContain('getData(false, { withLogs: false }),\n                detailLogsPromise');
    });
});

// 2026-11-12 관제탑 「최근 거래」: 소모임 참가비·환불은 포인트 거래라 금액이 "-" 로만 나왔다.
describe('admin recent transactions show points and hide emails', () => {
    const ADMIN_HTML = readRepoFile('admin.html');
    const RUNTIME_JS = readRepoFile('functions/runtime.js');

    it('the server sends a signed point amount for habit group rows', () => {
        const helper = RUNTIME_JS.split('function adminTxPointsDelta(')[1].split('\n}\n')[0];
        expect(helper).toContain('if (row.type === "exercise_group_entry") {');
        expect(helper).toContain('return used === null ? null : -used;');
        expect(helper).toContain('if (row.type === "exercise_group_entry_refund") return num(row.refundPoints);');
        expect(helper).toContain('if (row.type === "exercise_group_reward") return num(row.rewardPoints);');
        expect(RUNTIME_JS).toContain('points: adminTxPointsDelta(row),');
        // 쿼리가 필드를 골라 읽는다. 목록에 없으면 금액이 늘 비어 온다(스테이징에서 그렇게 나왔다).
        const fields = RUNTIME_JS.split('const ADMIN_ECONOMY_TX_FIELDS = [')[1].split('];')[0];
        for (const field of ['pointsUsed', 'entryFeePoints', 'refundPoints', 'rewardPoints']) {
            expect(fields).toContain(`"${field}"`);
        }
    });

    it('the table shows the date on one line, points with a sign, and a title that covers both', () => {
        expect(ADMIN_HTML).toContain('<h3>💸 최근 거래 (HBT·포인트)</h3>');
        expect(ADMIN_HTML).toContain("return `${t.points > 0 ? '+' : ''}${t.points.toLocaleString()}P`;");
        expect(ADMIN_HTML).toContain('<td style="white-space:nowrap;">${escapeHtml(row.date)}</td>');
        expect(ADMIN_HTML).not.toContain("txDate.toLocaleDateString('ko')");
    });

    it('masks a nickname that is really an email address', () => {
        const body = ADMIN_HTML.split('function maskEmailLikeName(name) {')[1].split('\n    }')[0];
        const mask = new Function('name', body);
        expect(mask('abcdef@hanmail.net')).toBe('abc***@hanmail.net');
        expect(mask('ab@x.com')).toBe('ab***@x.com');
        expect(mask('달려라하니')).toBe('달려라하니');
        expect(mask('')).toBe('');
        expect(ADMIN_HTML).toContain('pointsUsersMap[u.id] = maskEmailLikeName(');
    });
});
