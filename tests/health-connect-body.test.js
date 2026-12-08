import { afterEach, describe, expect, it } from 'vitest';
import {
    HEALTH_CONNECT_BODY_MIN_NATIVE_VERSION,
    compareHealthConnectHeight,
    describeHealthConnectBody,
    describeHealthConnectHeight,
    healthConnectHeightButtonLabel,
    healthConnectOriginLabel,
    isOlderThanSavedBody,
    parseHealthConnectBodyPayload,
    supportsHealthConnectBody
} from '../js/health-connect-body.js';
import { readAppSource, readRawRepoFile, readRepoFile } from './source-helpers.js';

const ok = (extra = {}) => ({
    focus: 'health-connect-body',
    hcStatus: 'ok',
    hcWeight: '74.90',
    hcBodyFat: '7.7',
    hcBmr: '1735',
    hcLeanMass: '69.10',
    hcMeasuredAt: String(Date.UTC(2026, 8, 23, 13, 55)), // 2026-09-23 22:55 KST
    hcOrigin: 'cn.fitdays.fitdays',
    ...extra
});

describe('Health Connect 체성분 읽기', () => {
    it('체성분 주소가 아니면 손대지 않는다', () => {
        expect(parseHealthConnectBodyPayload({ focus: 'health-connect-steps' })).toBeNull();
    });

    it('저장된 기록보다 예전 값이면 채우지 않는다 (같은 날·날짜 모름은 채운다)', () => {
        expect(isOlderThanSavedBody('2026-09-22', '2026-10-25')).toBe(true);
        expect(isOlderThanSavedBody('2026-10-25', '2026-10-25')).toBe(false);
        expect(isOlderThanSavedBody('2026-10-28', '2026-10-25')).toBe(false);
        expect(isOlderThanSavedBody(null, '2026-10-25')).toBe(false);
        expect(isOlderThanSavedBody('2026-09-22', '')).toBe(false);
        const entry = readRawRepoFile('js/app-core.js');
        expect(entry).toMatch(/if \(isOlderThanSavedBody\(payload\.measuredDate, savedDate\)\) \{\s*_pendingHealthConnectBodyImport = null;/);
        expect(entry).toContain("orderBy('date', 'desc'), limit(1)");
        for (const file of ['js/i18n-ko.js', 'js/i18n-en.js']) {
            expect(readRawRepoFile(file)).toContain("'hcBody.older'");
            expect(readRawRepoFile(file)).toContain("'hcBody.fillAnyway'");
        }
    });

    it('셸이 걸음수 동기화를 덧붙여 focus 가 덮여도 hcStatus 로 체성분을 알아본다', () => {
        // 2026-10-30 휴대폰에서 실제로 돌아온 주소: focus=health-connect-steps & hcStatus=ok …
        const p = parseHealthConnectBodyPayload(ok({ focus: 'health-connect-steps', stepCount: '7954' }));
        expect(p.status).toBe('ok');
        expect(p.weight).toBe(74.9);
        const entry = readRawRepoFile('js/app-core.js');
        expect(entry).toMatch(/if \(params\.focus === 'health-connect-body' \|\| params\.hcStatus\) \{\s*handleHealthConnectBodyDeepLink\(params\);/);
    });

    it('값을 읽고 체지방량은 체중 × 체지방률로 계산했다고 표시한다', () => {
        const p = parseHealthConnectBodyPayload(ok());
        expect(p.status).toBe('ok');
        expect(p.weight).toBe(74.9);
        expect(p.bodyFatPct).toBe(7.7);
        expect(p.fat).toBeCloseTo(5.8, 1);
        expect(p.fatDerived).toBe(true);
        expect(p.bmr).toBe(1735);
        expect(p.leanMass).toBe(69.1);
        expect(p.originLabel).toBe('Fitdays');
    });

    it('측정일은 한국 날짜로 읽는다', () => {
        // UTC 13:55 는 한국 22:55 — 같은 날. UTC 16:00 은 한국 다음날 01:00.
        expect(parseHealthConnectBodyPayload(ok()).measuredDate).toBe('2026-09-23');
        expect(parseHealthConnectBodyPayload(ok({ hcMeasuredAt: String(Date.UTC(2026, 8, 23, 16, 0)) })).measuredDate)
            .toBe('2026-09-24');
    });

    it('골격근량·내장지방은 만들어 내지 않는다', () => {
        // Health Connect 규격에 없다. 제지방량을 골격근량으로 쓰지 않는다.
        const p = parseHealthConnectBodyPayload(ok());
        expect(p.smm).toBeUndefined();
        expect(p.visceral).toBeUndefined();
    });

    it('사람 범위를 벗어난 값은 버린다 — 주소는 누구든 만들 수 있다', () => {
        const p = parseHealthConnectBodyPayload(ok({ hcWeight: '749', hcBodyFat: '0' }));
        expect(p.weight).toBeNull();
        expect(p.bodyFatPct).toBeNull();
        expect(p.fat).toBeNull();
        expect(p.bmr).toBe(1735);
    });

    it('골량·체수분·키도 읽는다', () => {
        const p = parseHealthConnectBodyPayload(ok({ hcBoneMass: '3.21', hcBodyWater: '45.60', hcHeight: '176.0' }));
        expect(p.boneMass).toBe(3.2);
        expect(p.bodyWater).toBe(45.6);
        expect(p.height).toBe(176);
    });

    it('골량·체수분·키가 범위를 벗어나면 버린다', () => {
        const p = parseHealthConnectBodyPayload(ok({ hcBoneMass: '32', hcBodyWater: '2', hcHeight: '17.6' }));
        expect(p.boneMass).toBeNull();
        expect(p.bodyWater).toBeNull();
        expect(p.height).toBeNull();
    });

    it('키만 있으면 측정이 없는 것이다', () => {
        expect(parseHealthConnectBodyPayload(ok({ hcWeight: '', hcBodyFat: '', hcBmr: '', hcLeanMass: '', hcHeight: '176' })).status)
            .toBe('empty');
        expect(parseHealthConnectBodyPayload(ok({ hcWeight: '', hcBodyFat: '', hcBmr: '', hcLeanMass: '', hcBodyWater: '45' })).status)
            .toBe('ok');
    });

    it('쓸 만한 값이 하나도 없으면 비었다고 말한다', () => {
        expect(parseHealthConnectBodyPayload(ok({ hcWeight: '', hcBodyFat: '', hcBmr: '', hcLeanMass: '' })).status)
            .toBe('empty');
    });

    it('실패 사유를 그대로 넘기고, 없으면 실패로 본다', () => {
        expect(parseHealthConnectBodyPayload({ focus: 'health-connect-body', hcStatus: 'denied' })).toEqual({ status: 'denied' });
        expect(parseHealthConnectBodyPayload({ focus: 'health-connect-body' })).toEqual({ status: 'failed' });
    });

    it('모르는 출처 앱은 Health Connect 로 부른다', () => {
        expect(healthConnectOriginLabel('com.example.scale')).toBe('Health Connect');
        expect(healthConnectOriginLabel('com.sec.android.app.shealth')).toBe('Samsung Health');
    });

    it('상태마다 사람 말로 설명한다', () => {
        for (const status of ['empty', 'denied', 'unavailable', 'update_required', 'failed']) {
            expect(describeHealthConnectBody({ status }).length).toBeGreaterThan(10);
        }
        expect(describeHealthConnectBody(parseHealthConnectBodyPayload(ok())))
            .toContain('골격근량·내장지방은 Health Connect 에 없어서 그대로 뒀어요');
    });

    it('예전 셸에는 버튼을 보이지 않는다', () => {
        expect(supportsHealthConnectBody('9')).toBe(false);
        expect(supportsHealthConnectBody('')).toBe(false);
        expect(supportsHealthConnectBody(String(HEALTH_CONNECT_BODY_MIN_NATIVE_VERSION))).toBe(true);
    });
});

describe('Android 셸과 웹이 같은 약속을 쓴다', () => {
    const ROUTES = readRepoFile('android/app/src/main/java/com/habitschool/app/AppRoutes.kt');
    const MANIFEST = readRepoFile('android/app/src/main/AndroidManifest.xml');
    const ENTRY = readRepoFile('android/app/src/main/java/com/habitschool/app/NativeEntryActivity.kt');
    const GRADLE = readRepoFile('android/app/build.gradle.kts');
    const APP = readAppSource();

    it('주소에 싣는 이름이 웹이 읽는 이름과 같다', () => {
        // 한쪽 이름만 바뀌면 값은 주소에 실려 오는데 웹은 빈칸으로 본다.
        const webKeys = APP.split('const HEALTH_CONNECT_BODY_PARAM_KEYS = [')[1].split(']')[0]
            .match(/'([^']+)'/g).map((k) => k.replace(/'/g, ''));
        // 1.0.17(20) 셸은 제지방량·골량·체수분을 읽지 않는다(플레이 '최소 범위' 거부, 2026-11-30).
        // 웹은 그 값을 아직 보내는 옛 셸(1.0.16 이하)을 위해 이름을 계속 받는다.
        const LEGACY_ONLY = new Set(['hcLeanMass', 'hcBoneMass', 'hcBodyWater']);
        for (const key of webKeys) {
            if (LEGACY_ONLY.has(key)) expect(ROUTES).not.toContain(`"${key}" to`);
            else expect(ROUTES).toContain(`"${key}" to`);
        }
        // 셸이 싣는 이름은 모두 웹이 읽는다.
        const shellKeys = [...ROUTES.split('fun withHealthConnectBody(')[1].split('fun ')[0]
            .matchAll(/"(hc[A-Za-z]+)" to/g)].map(([, key]) => key);
        expect(shellKeys.length).toBeGreaterThan(0);
        for (const key of shellKeys) expect(webKeys).toContain(key);
        expect(ROUTES).toContain('"focus" to "health-connect-body"');
    });

    it('웹이 부르는 주소를 셸이 받는다', () => {
        expect(APP).toContain("new URL('habitschool://health-connect/body')");
        expect(MANIFEST).toMatch(/android:host="health-connect"\s*android:path="\/body"/);
        expect(ENTRY).toContain('data.path == "/body"');
    });

    it('건강 권한은 읽기만 쓴다', () => {
        expect(MANIFEST).not.toMatch(/android\.permission\.health\.WRITE_/);
    });

    it('권한이 없는 셸에는 웹이 버튼을 보이지 않는다', () => {
        // 권한 선언 없이 버튼이 보이면 누를 때마다 "권한이 없어요" 만 뜬다.
        // 체성분 읽기 권한이 manifest 에 들어간 빌드부터 문턱을 넘어야 한다.
        expect(ROUTES).toContain('"nativeVersion"');
        const versionCode = Number(GRADLE.match(/versionCode = (\d+)/)[1]);
        const hasBodyPermission = /<uses-permission\s+android:name="android\.permission\.health\.READ_WEIGHT"/.test(MANIFEST);
        if (hasBodyPermission) {
            expect(versionCode).toBeGreaterThanOrEqual(HEALTH_CONNECT_BODY_MIN_NATIVE_VERSION);
        } else {
            expect(versionCode).toBeLessThan(HEALTH_CONNECT_BODY_MIN_NATIVE_VERSION);
        }
    });
});

describe('저장에 출처와 측정일이 남는다', () => {
    const APP = readAppSource();
    const save = APP.split('window.saveHealthProfile = async function () {')[1].split('\n};\n')[0];

    it('출처를 남기고, 손으로 넣었으면 manual', () => {
        expect(save).toContain("source: extras?.source || 'manual'");
    });

    it('입력칸이 없는 골량·체수분도 기록에 남긴다', () => {
        expect(save).toContain('record.boneMass = extras.boneMass');
        expect(save).toContain('record.bodyWater = extras.bodyWater');
    });

    it('측정일이 있으면 그날 문서로 — 미래 날짜는 받지 않는다', () => {
        expect(save).toContain('extras.measuredDate <= dateStr');
        expect(save).toContain('"inbodyHistory", recordDate');
    });

    it('로그인 뒤 저장된 프로필이 가져온 값을 덮지 않는다', () => {
        // 저장된 값으로 체성분 칸을 다 채운 **뒤에** 가져온 값을 다시 입혀야 한다.
        const auth = readRepoFile('js/auth.js');
        const apply = auth.indexOf('window.applyPendingBodyCompositionImport?.()');
        expect(apply).toBeGreaterThan(-1);
        for (const id of ['prof-fat', 'prof-bmr', 'prof-weight', 'prof-body-fat-pct', 'prof-height']) {
            const fill = auth.indexOf(`if (el('${id}')) el('${id}').value =`);
            expect(fill, id).toBeGreaterThan(-1);
            expect(fill, id).toBeLessThan(apply);
        }
    });
});

describe('Health Connect 키 (2026-12-08 — 키를 넣어 둔 회원에게도 읽은 키가 보인다)', () => {
    afterEach(() => {
        delete globalThis.window;
    });

    it('Health Connect 키가 없으면 아무 말도 하지 않는다', () => {
        for (const hc of [null, undefined, '', 'abc', 0]) {
            expect(compareHealthConnectHeight(hc, '184').action).toBe('none');
        }
        expect(describeHealthConnectHeight(compareHealthConnectHeight(null, ''))).toBe('');
        expect(healthConnectHeightButtonLabel(compareHealthConnectHeight(null, '184'))).toBe('');
    });

    it('키 칸이 비어 있으면 채우고, 읽은 키와 BMI 에 쓴다는 것을 말한다', () => {
        expect(compareHealthConnectHeight(184, '')).toEqual({ action: 'fill', hc: 184 });
        expect(compareHealthConnectHeight(184, '   ')).toEqual({ action: 'fill', hc: 184 });
        expect(compareHealthConnectHeight(184, null)).toEqual({ action: 'fill', hc: 184 });
        expect(describeHealthConnectHeight(compareHealthConnectHeight(184, '')))
            .toBe('Health Connect 에서 키 184cm 를 읽어 기본 정보에 채웠어요. 저장하면 건강습관 점수의 BMI 에 써요.');
        expect(healthConnectHeightButtonLabel(compareHealthConnectHeight(184, ''))).toBe('');
    });

    it('같으면 같다고 말하고 단추는 없다 (0.5cm 안쪽은 같은 키)', () => {
        for (const current of ['184', '184.0', '183.6', ' 184.4 ']) {
            const check = compareHealthConnectHeight(184, current);
            expect(check.action, current).toBe('same');
            expect(healthConnectHeightButtonLabel(check)).toBe('');
        }
        expect(describeHealthConnectHeight(compareHealthConnectHeight(184, '184')))
            .toBe('Health Connect 에서 키 184cm 를 읽었어요. 넣어 둔 키와 같아 그 키 그대로 건강습관 점수의 BMI 에 써요.');
    });

    it('0.5cm 부터는 다른 키다', () => {
        expect(compareHealthConnectHeight(184, '183.5').action).toBe('differs');
        expect(compareHealthConnectHeight(184, '184.5').action).toBe('differs');
    });

    it('다르면 넣어 둔 키는 그대로 두고, 바꿀지는 단추로 묻는다', () => {
        const check = compareHealthConnectHeight(182.5, '184');
        expect(check).toEqual({ action: 'differs', hc: 182.5, current: '184' });
        expect(describeHealthConnectHeight(check))
            .toBe('Health Connect 의 키는 182.5cm 예요. 넣어 둔 184cm 를 그대로 뒀어요. 바꾸면 BMI 도 새 키로 계산해요.');
        expect(healthConnectHeightButtonLabel(check)).toBe('Health Connect 키 182.5cm 로 바꾸기');
        // 키 칸은 type=number 라 숫자가 아닌 값은 들어오지 않는다. 혹시 들어와도 덮지 않고 묻는다.
        expect(compareHealthConnectHeight(184, '백팔십').action).toBe('differs');
    });

    it('영어 화면(/en)에서는 영어로 말한다', () => {
        globalThis.window = { location: { pathname: '/en', origin: 'https://habitschool.web.app' } };
        expect(describeHealthConnectHeight(compareHealthConnectHeight(182.5, '184')))
            .toBe('Health Connect height: 182.5 cm. We kept the height you entered (184 cm). If you switch, your BMI will use the new height.');
        expect(healthConnectHeightButtonLabel(compareHealthConnectHeight(182.5, '184'))).toBe('Use Health Connect height (182.5 cm)');
        expect(describeHealthConnectHeight(compareHealthConnectHeight(184, '184')))
            .toBe('Height read from Health Connect: 184 cm. It matches the height you entered, which is used for the BMI in your health habit score.');
        expect(describeHealthConnectHeight(compareHealthConnectHeight(184, '')))
            .toBe('Height read from Health Connect (184 cm) and filled in Basic info. Tap save to use it for the BMI in your health habit score.');
    });

    it('한국어·영어 문구가 둘 다 있고 자리표시가 같다', () => {
        const keys = {
            'hcBody.heightFilled': ['{cm}'],
            'hcBody.heightSame': ['{cm}'],
            'hcBody.heightKept': ['{saved}', '{hc}'],
            'hcBody.heightKeptSaved': ['{saved}', '{hc}'],
            'hcBody.useHeight': ['{cm}'],
            'hcBody.heightUsed': ['{cm}']
        };
        for (const file of ['js/i18n-ko.js', 'js/i18n-en.js']) {
            const source = readRawRepoFile(file);
            for (const [key, slots] of Object.entries(keys)) {
                const line = source.split('\n').find((l) => l.includes(`'${key}'`));
                expect(line, `${file} ${key}`).toBeTruthy();
                for (const slot of slots) expect(line, `${file} ${key}`).toContain(slot);
            }
        }
    });

    it('앱은 차 있는 키 칸을 덮지 않고, 바꾸기 단추는 체성분 칸을 다시 채우지 않는다', () => {
        const source = readRawRepoFile('js/app-core.js');
        const apply = source.slice(source.indexOf('window.applyPendingBodyCompositionImport = function'));
        const applyBody = apply.slice(0, apply.indexOf('\n};\n'));
        expect(applyBody).toContain("compareHealthConnectHeight(payload.height, heightEl.value)");
        expect(applyBody).toContain("if (heightCheck.action === 'fill') heightEl.value = String(heightCheck.hc);");
        expect(applyBody).not.toMatch(/put\('prof-height'/);
        expect(applyBody).toContain('window.refreshHealthCardLines?.()');
        // 키 문장은 이스케이프해서 넣고, 바뀐 말은 화면 읽기 프로그램이 읽어 준다.
        expect(applyBody).toContain('id="hc-height-note" role="status" aria-live="polite"');
        expect(applyBody).toContain('${escapeHtml(heightNote)}');
        expect(applyBody).toContain('<button type="button" onclick="window.useHealthConnectHeight()"');
        expect(applyBody).toContain('${escapeHtml(heightButton)}');
        const use = source.slice(source.indexOf('window.useHealthConnectHeight = function'));
        const useBody = use.slice(0, use.indexOf('\n};\n'));
        expect(useBody).toContain('heightEl.value = String(cm)');
        expect(useBody).toContain('window.setHealthProfileDirty?.(true)');
        expect(useBody).not.toContain('applyPendingBodyCompositionImport');
    });

    it('저장하면 묻던 것을 거두고, 눌러도 아무 일 없는 단추를 남기지 않는다', () => {
        const source = readRawRepoFile('js/app-core.js');
        const save = source.slice(source.indexOf('window.saveHealthProfile = async function () {'));
        const saveBody = save.slice(0, save.indexOf('\n};\n'));
        expect(saveBody).toContain('_healthConnectHeightOffer = null;');
        expect(saveBody).toContain("document.querySelector('#hc-height-note button')?.remove();");
        // 바꾸지 않고 저장했으면 「바꾸면 …」 문장도 넣어 둔 키로 계산한다는 말로 바꾼다.
        expect(saveBody).toContain("t('hcBody.heightKeptSaved'");
        expect(saveBody.indexOf("t('hcBody.heightKeptSaved'")).toBeLessThan(saveBody.indexOf('_healthConnectHeightOffer = null;'));
        const use = source.slice(source.indexOf('window.useHealthConnectHeight = function'));
        const useBody = use.slice(0, use.indexOf('\n};\n'));
        expect(useBody).toContain("document.querySelector('#hc-height-note button')?.remove();");
    });
});

describe('Health Connect 체성분에서 돌아온 뒤', () => {
    it('체성분 카드가 보일 때까지 기다렸다가 그 카드로 데려간다', () => {
        const source = readRawRepoFile('js/app-core.js');
        const handler = source.slice(source.indexOf('function handleHealthConnectBodyDeepLink('));
        expect(handler.slice(0, 400)).toContain('focusBodyCompositionCardWhenShown();');
        // 돌아온 직후에는 동의 묶음이 감춰져 있어 바로 스크롤하면 아무 일도 없다(2026-10-30).
        expect(source).toContain("const isShown = () => card.getClientRects().length > 0 && getVisibleTabName() === 'dashboard';");
        // 체성분 카드는 내 기록 탭의 접힌 건강 정보 안에 있다(2026-11-13). 먼저 펼친다.
        expect(handler.slice(0, 400)).toContain('openHealthPanel();');
        expect(source).toContain("if (!isShown()) { window.setTimeout(tick, 150); return; }");
    });
});
