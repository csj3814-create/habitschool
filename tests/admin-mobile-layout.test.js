import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { labelStackedTable } from '../js/admin-utils.js';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN = readFileSync(resolve(ROOT_DIR, 'admin.html'), 'utf8');

// 2026-12-06 대표 제보: "관제탑을 모바일에서도 친화적으로 사용하기 편하게."
// 넓은 화면은 그대로, 폭 600px 이하에서만 다르게 그린다 (tasks/2026-12-09_관제탑_모바일_계획.md).
const MOBILE = ADMIN.split('@media (max-width: 600px) {\n            body { padding: 10px; }')[1]?.split('\n        }\n    </style>')[0] || '';

describe('관제탑 휴대폰 화면', () => {
    it('휴대폰 규칙이 한 덩어리로 있다', () => {
        expect(MOBILE.length).toBeGreaterThan(1000);
    });

    it('머리 단추가 세로로 접히지 않는다 — 제목 아래 한 줄', () => {
        expect(MOBILE).toContain('.header { flex-direction: column;');
        expect(MOBILE).toContain('.btn-hdr { flex: 1 1 auto; padding: 8px 10px; font-size: 12px; white-space: nowrap; }');
    });

    // 2026-12-09 대표: "메뉴 라인도 두 줄로" — 한 줄로 옆으로 밀면 뒤쪽 탭이 안 보였다.
    it('탭은 한 줄에 넷씩 두 줄, 화면 위에 붙어 따라온다', () => {
        expect(MOBILE).toContain('.tab-nav { position: sticky; top: 0;');
        expect(MOBILE).toContain('display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));');
        expect(MOBILE).not.toContain('overflow-x: auto; gap: 6px;');
        expect(ADMIN).not.toContain('activeTabButton.scrollIntoView');
        expect((ADMIN.match(/<button class="tab-btn[^"]*" data-tab=/g) || []).length).toBe(8);
    });

    it('회원 리스트와 신고 목록은 카드로 그린다', () => {
        expect(ADMIN).toContain('<table id="member-table" class="m-stack">');
        expect(ADMIN).toContain('<h3 style="color:#C62828;">🚨 신고 목록</h3>\n            <table class="m-stack">');
        expect(MOBILE).toContain('.m-stack thead { display: none; }');
        expect(MOBILE).toContain('.m-stack td::before { content: attr(data-label);');
        // 회원 카드: 이름 한 줄 + 오른쪽 위 「상세」
        expect(ADMIN).toContain('<td class="member-detail-cell"><button class="btn-view" onclick="openDetail(');
        expect(MOBILE).toContain('#member-tbody td.member-detail-cell { position: absolute;');
    });

    it('표를 새로 그리거나 나중에 넣어도(협력 병원) 칸 이름표를 다시 단다', () => {
        expect(ADMIN).toContain("node.querySelectorAll('table.m-stack').forEach(labelStackedTable);");
        expect(ADMIN).toContain('.observe(document.body, { childList: true, subtree: true });');
    });

    // 2026-12-09 대표: "협력병원 보기 좋게", "쿠폰 관제도 보기 좋게"
    it('협력 병원은 병원 이름이 제목인 카드, QR 주소는 상자 안에서 줄을 바꾼다', () => {
        expect(ADMIN).toContain('<table class="clinic-list-table m-stack"');
        expect(ADMIN).toContain('<td class="m-title" style="padding:8px 4px;"><span style="display:inline-block;width:10px;height:10px;');
        expect(ADMIN).toContain('<td class="clinic-link-cell" style="padding:8px 4px;">');
        expect(MOBILE).toContain('.m-stack td.m-title::before { content: none; }');
        expect(MOBILE).toContain('.clinic-list-table td.clinic-link-cell a { word-break: break-all; }');
    });

    it('쿠폰 발급 관제는 상품이 제목인 카드 — 넓은 화면의 최소 너비를 푼다', () => {
        expect(ADMIN).toContain('<table class="reward-admin-table m-stack" style="font-size:12px;">');
        expect(ADMIN).toContain('<td class="rm-product m-title">');
        expect(MOBILE).toContain('.reward-admin-table.m-stack { min-width: 0; }');
        expect(MOBILE).toContain('.reward-admin-table.m-stack td.rm-product { order: -1;');
        // 넓은 화면은 그대로 880px
        expect(ADMIN).toContain('.reward-admin-table { min-width: 880px; }');
    });

    it('나머지 표는 옆으로 밀되 첫 칸을 고정한다', () => {
        expect(MOBILE).toContain('table:not(.m-stack) th:first-child, table:not(.m-stack) td:first-child {');
        expect(MOBILE).toContain('position: sticky; left: 0;');
    });

    it('회원 창은 꽉 찬 화면에서 프로필 → 다이렉트 처방 순서', () => {
        expect(MOBILE).toContain('.modal-content { max-width: none; height: 100%; border-radius: 0;');
        expect(ADMIN).toContain('<div class="sec-box modal-profile-box">');
        expect(ADMIN).toContain('<div class="sec-box modal-rx-box" style="margin-bottom:0;">');
        expect(MOBILE).toContain('.modal-col-left > .modal-profile-box { order: 1; }');
        expect(MOBILE).toContain('.modal-col-left > .modal-rx-box { order: 2; }');
    });

    it('주간 처방 한 건이 카드 한 장 — 내용과 단추가 아래 줄로', () => {
        expect(MOBILE).toContain('.rxq-body, .rxq-actions { grid-column: 1 / -1; }');
    });
});

describe('labelStackedTable', () => {
    const cell = (colSpan = 1) => ({ colSpan, dataset: {} });
    const table = (headers, rows) => ({
        tHead: { rows: [{ cells: headers.map((textContent) => ({ textContent })) }] },
        tBodies: [{ rows: rows.map((cells) => ({ cells })) }],
    });

    it('머리글 이름을 칸마다 달고, 정렬 표시는 뺀다', () => {
        const row = [cell(), cell(), cell()];
        labelStackedTable(table(['기록일 ↕', '이름', '포인트 ↕'], [row]));
        expect(row.map((c) => c.dataset.label)).toEqual(['기록일', '이름', '포인트']);
    });

    it('여러 칸을 합친 안내 줄에는 달지 않는다', () => {
        const loading = cell(10);
        labelStackedTable(table(['기록일', '이름'], [[loading]]));
        expect(loading.dataset.label).toBeUndefined();
    });

    it('합친 칸 뒤의 칸은 제자리 이름을 받는다', () => {
        const row = [cell(2), cell()];
        labelStackedTable(table(['a', 'b', 'c'], [row]));
        expect(row[1].dataset.label).toBe('c');
    });

    it('머리글이 없는 표는 건드리지 않는다', () => {
        expect(() => labelStackedTable({ tHead: null, tBodies: [] })).not.toThrow();
        expect(() => labelStackedTable(null)).not.toThrow();
    });
});
