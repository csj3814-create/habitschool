import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// 회원 메일(안내·연속 기록·다시 오세요)과 오류 제보 알림이 쓰는 메일 부품.
// 2026-12-24: 6.10.1 → 10.6.7. 큰 버전을 올릴 때 우리가 쓰는 모양이 그대로인지 여기서 본다.
const require = createRequire(import.meta.url);
const nodemailer = require('../functions/node_modules/nodemailer');
const { sendGuardedMemberEmail } = require('../functions/email-guard.js');

describe('메일 부품', () => {
    it('require 로 읽히고 gmail 설정이 구글 메일 서버로 풀린다', () => {
        const { options } = nodemailer.createTransport({ service: 'gmail', auth: { user: 'a@example.com', pass: 'x' } }).transporter;
        expect(options).toMatchObject({ host: 'smtp.gmail.com', port: 465, secure: true });
    });

    it('한글 제목·보내는 이·수신 거부 머리글을 담아 받는 분 한 명에게 보낸다', async () => {
        const built = [];
        const stream = nodemailer.createTransport({ streamTransport: true, buffer: true });
        const db = { collection: () => ({ doc: () => ({ get: async () => ({ exists: false }), set: async () => {} }) }) };
        const outcome = await sendGuardedMemberEmail({
            db, uid: 'u1', locale: 'ko', kind: 'test', appBaseUrl: 'https://example.com',
            transporter: { sendMail: async (mail) => { built.push(await stream.sendMail(mail)); } },
            mail: { from: '"해빛스쿨" <noreply@example.com>', to: 'member.name+tag@example.com', subject: '[해빛스쿨] 김"해빛", <님>, 오늘은 어떠세요? 🌟', html: '<p>안녕하세요</p>' },
        });
        expect(outcome.sent).toBe(true);
        const [{ envelope, message }] = built;
        expect(envelope).toEqual({ from: 'noreply@example.com', to: ['member.name+tag@example.com'] });
        const raw = message.toString();
        expect(raw).toMatch(/^List-Unsubscribe:\s+<https:\/\/example\.com/m);
        expect(raw).toMatch(/^List-Unsubscribe-Post: List-Unsubscribe=One-Click/m);
        expect(raw).toMatch(/^Subject: =\?UTF-8\?/m);
    });

    it('관리자 여러 명에게 쉼표로 이어 보낸다', async () => {
        const { envelope } = await nodemailer.createTransport({ streamTransport: true, buffer: true })
            .sendMail({ from: '"해빛스쿨 관제탑" <a@example.com>', to: ['b@example.com', 'c@example.com'].join(', '), subject: 's', html: 'h' });
        expect(envelope.to).toEqual(['b@example.com', 'c@example.com']);
    });
});
