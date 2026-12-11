// 에뮬레이터 전용: 연속이 끊긴 회원이 예전에 달성한 마일스톤 보너스를 한 번만 받는지 본다.
// 운영·스테이징 데이터는 건드리지 않는다.
//
//   firebase emulators:exec --only firestore,functions,auth --project demo-habitschool "node scripts/emulator-milestone-claim.mjs"
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-habitschool';
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

let failed = 0;
const check = (name, actual, expected) => {
    const ok = JSON.stringify(actual) === JSON.stringify(expected);
    console.log(`${ok ? '통과' : '실패'}  ${name} ${ok ? '' : `(나온 값 ${JSON.stringify(actual)}, 기대 ${JSON.stringify(expected)})`}`);
    if (!ok) failed++;
};
const val = (v) => typeof v === 'object' ? { mapValue: { fields: fields(v) } }
    : typeof v === 'boolean' ? { booleanValue: v }
    : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) };
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
async function put(path, data) {
    const res = await fetch(`${FS}/${path}`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields: fields(data) }) });
    if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
}
async function user(uid) {
    const { fields: f } = await (await fetch(`${FS}/users/${uid}`, { headers: HEADERS })).json();
    return { coins: Number(f.coins?.integerValue || 0), milestones: Object.keys(f.milestones?.mapValue?.fields || {}).sort() };
}
let n = 0;
async function member(milestones) {
    const res = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `m${++n}-${Date.now()}@example.test`, password: 'emulator-only', returnSecureToken: true }),
    });
    const { localId: uid, idToken } = await res.json();
    await put(`users/${uid}`, { coins: 100, milestones });
    const claim = async (milestoneId) => {
        const body = await (await fetch(`http://127.0.0.1:5001/${PROJECT}/asia-northeast3/claimMilestoneBonus`, {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({ data: { milestoneId } }),
        })).json();
        return body.error ? body.error.status : body.result.reward;
    };
    return { uid, claim };
}

// 1) 예전에 7일을 달성했고 지금은 연속이 끊긴 회원. 식단을 하루 기록한 적이 있다.
const broken = await member({ streak7: { achieved: true, date: '2026-11-01', bonusClaimed: false } });
await put(`daily_logs/${broken.uid}_2026-11-01`, { userId: broken.uid, date: '2026-11-01', awardedPoints: { diet: true, dietPoints: 10 } });
check('끊긴 연속 7일 보너스를 받는다', await broken.claim('streak7'), 45);
check('두 번째는 거절', await broken.claim('streak7'), 'ALREADY_EXISTS');
check('아래 단계 1일도 받는다', await broken.claim('streak1'), 20);
check('달성한 적 없는 14일은 거절', await broken.claim('streak14'), 'FAILED_PRECONDITION');
check('다른 분야 운동 1일은 거절', await broken.claim('exercise1'), 'FAILED_PRECONDITION');
check('잔액은 받은 만큼만 는다', (await user(broken.uid)).coins, 165);

// 2) 지금 채운 마일스톤이 하나도 없는 회원. 다시 셀 때 달성 기록이 지워지면 안 된다.
const empty = await member({ streak3: { achieved: true, date: '2026-11-01', bonusClaimed: false } });
check('못 받는 것을 눌러도', await empty.claim('streak30'), 'FAILED_PRECONDITION');
check('저장된 달성 기록은 남는다', (await user(empty.uid)).milestones, ['streak3']);

// 3) 동시에 두 번 눌러도 한 번만 나간다.
const double = (await Promise.all([empty.claim('streak3'), empty.claim('streak3')])).map(String).sort();
check('동시에 두 번 누르면 한 번만', double, ['25', 'ALREADY_EXISTS']);
check('잔액도 한 번만', (await user(empty.uid)).coins, 125);

console.log(failed ? `\n실패 ${failed}` : '\n모두 통과');
process.exit(failed ? 1 : 0);
