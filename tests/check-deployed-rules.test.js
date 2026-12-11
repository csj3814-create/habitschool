import { describe, expect, it } from 'vitest';
import { firstDifferentLine, ruleFileFor } from '../scripts/check-deployed-rules.mjs';

describe('comparing deployed rules with the files', () => {
    it('knows which file a release belongs to', () => {
        expect(ruleFileFor('projects/p/releases/cloud.firestore')).toBe('firestore.rules');
        expect(ruleFileFor('projects/p/releases/firebase.storage/p.firebasestorage.app')).toBe('storage.rules');
        expect(ruleFileFor('projects/p/releases/something.else')).toBeNull();
        expect(ruleFileFor('')).toBeNull();
    });

    it('ignores line endings but finds the first changed, missing or extra line', () => {
        expect(firstDifferentLine('a\r\nb\r\n', 'a\nb')).toBe(0);
        expect(firstDifferentLine('a\nb', 'a\nc')).toBe(2);
        expect(firstDifferentLine('a', 'a\nb')).toBe(2);
        expect(firstDifferentLine('a\nb\nc', 'a\nb')).toBe(3);
    });
});
