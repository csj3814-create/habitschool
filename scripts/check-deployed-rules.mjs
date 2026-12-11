#!/usr/bin/env node
/**
 * 배포된 Firestore·Storage 규칙이 저장소 파일과 같은지 견준다. 읽기만 한다.
 *
 *   node scripts/check-deployed-rules.mjs            # 스테이징과 운영
 *   node scripts/check-deployed-rules.mjs prod       # 운영만
 *
 * 파일에 적는 것과 배포하는 것은 다른 일이다(CLAUDE.md 2026-08-15). 규칙을 고친 뒤와 배포한 뒤에 돌린다.
 * 하나라도 다르면 끝 값이 1 이다. 인증은 이 PC 의 Firebase CLI 로그인을 쓴다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECTS, accessToken } from './bug-inbox.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const normalize = (text) => String(text).replace(/\r\n/g, '\n').trim();

/** 릴리스 이름이 어느 파일의 규칙인지. 모르는 것은 null. */
export function ruleFileFor(releaseName = '') {
    const id = String(releaseName).split('/releases/')[1] || '';
    if (id === 'cloud.firestore') return 'firestore.rules';
    if (id.startsWith('firebase.storage/')) return 'storage.rules';
    return null;
}

/** 처음으로 다른 줄(1부터). 같으면 0. 줄 끝 방식 차이는 보지 않는다. */
export function firstDifferentLine(deployed, local) {
    const [a, b] = [normalize(deployed).split('\n'), normalize(local).split('\n')];
    for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return i + 1;
    return 0;
}

async function main() {
    const wanted = process.argv.slice(2);
    const unknown = wanted.filter((key) => !PROJECTS[key]);
    if (unknown.length) throw new Error(`모르는 이름: ${unknown.join(', ')} (${Object.keys(PROJECTS).join(' | ')})`);
    const token = accessToken();
    let different = 0;
    for (const key of wanted.length ? wanted : Object.keys(PROJECTS)) {
        const projectId = PROJECTS[key];
        const get = async (url) => {
            const response = await fetch(`https://firebaserules.googleapis.com/v1/${url}`, {
                headers: { Authorization: `Bearer ${token}`, 'x-goog-user-project': projectId },
            });
            if (!response.ok) throw new Error(`규칙을 읽지 못했습니다 (${key} ${response.status})`);
            return response.json();
        };
        const { releases = [] } = await get(`projects/${projectId}/releases`);
        const known = releases.filter((release) => ruleFileFor(release.name));
        for (const file of ['firestore.rules', 'storage.rules']) {
            const matched = known.filter((release) => ruleFileFor(release.name) === file);
            if (!matched.length) { different++; console.log(`✗ ${key} ${file}: 배포된 규칙이 없습니다`); }
            for (const release of matched) {
                const ruleset = await get(release.rulesetName);
                const line = firstDifferentLine(ruleset.source.files.map((f) => f.content).join('\n'), fs.readFileSync(path.join(ROOT, file), 'utf8'));
                if (line) different++;
                console.log(`${line ? '✗' : '✓'} ${key} ${file}: ${line ? `파일과 다릅니다 (${line}째 줄부터)` : '파일과 같습니다'} — ${release.updateTime.slice(0, 10)} 배포`);
            }
        }
    }
    process.exitCode = different ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((error) => { console.error(`실패: ${error.message}`); process.exitCode = 2; });
}
