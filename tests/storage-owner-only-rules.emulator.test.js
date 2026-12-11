import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteObject, getBytes, getDownloadURL, getMetadata, listAll, ref, uploadBytes } from 'firebase/storage';

// 사진·영상은 올린 본인만 경로로 읽고 훑는다. 갤러리는 토큰 주소로 연다(2026-12-11).
const emulatorHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST || '';
const shouldRun = /^.+:\d+$/.test(emulatorHost);
const [host, rawPort] = emulatorHost.split(':');
const IMAGE_FOLDERS = [
    'diet_images', 'diet_images_thumbnails',
    'exercise_images', 'exercise_images_thumbnails', 'exercise_videos_thumbnails',
    'sleep_images', 'sleep_images_thumbnails', 'step_screenshots',
];
const FOLDERS = [...IMAGE_FOLDERS.map((name) => [name, 'image/jpeg']), ['exercise_videos', 'video/mp4']];
const bytes = new Uint8Array([1, 2, 3, 4]);
let testEnv;

describe.skipIf(!shouldRun)('photos and videos are readable by path only for the member who uploaded them', () => {
    beforeAll(async () => {
        testEnv = await initializeTestEnvironment({
            projectId: 'habitschool-rules-test',
            storage: { host, port: Number(rawPort), rules: readFileSync(resolve('storage.rules'), 'utf8') },
        });
    });
    afterAll(async () => { await testEnv?.cleanup(); });

    const as = (uid) => testEnv.authenticatedContext(uid).storage();

    it.each(FOLDERS)('%s: the owner uploads, reads, lists and deletes', async (folder, contentType) => {
        const file = ref(as('owner'), `${folder}/owner/1.bin`);
        await assertSucceeds(uploadBytes(file, bytes, { contentType }));
        await assertSucceeds(getMetadata(file));
        await assertSucceeds(getDownloadURL(file));
        await assertSucceeds(listAll(ref(as('owner'), `${folder}/owner`)));
        await assertSucceeds(deleteObject(file));
    });

    it.each(FOLDERS)('%s: another member can neither list the folder nor open a file by its path', async (folder, contentType) => {
        await assertSucceeds(uploadBytes(ref(as('owner'), `${folder}/owner/2.bin`), bytes, { contentType }));
        for (const storage of [as('other'), testEnv.unauthenticatedContext().storage()]) {
            await assertFails(listAll(ref(storage, `${folder}/owner`)));
            await assertFails(listAll(ref(storage, folder)));
            await assertFails(getMetadata(ref(storage, `${folder}/owner/2.bin`)));
            await assertFails(getDownloadURL(ref(storage, `${folder}/owner/2.bin`)));
            await assertFails(getBytes(ref(storage, `${folder}/owner/2.bin`)));
        }
        await assertFails(uploadBytes(ref(as('other'), `${folder}/owner/3.bin`), bytes, { contentType }));
    });

    it('still opens a shared photo through its token address, as the gallery does', async () => {
        const file = ref(as('owner'), 'diet_images/owner/shared.jpg');
        await uploadBytes(file, bytes, { contentType: 'image/jpeg' });
        const url = await getDownloadURL(file);
        expect(url).toContain('token=');
        const response = await fetch(url);
        expect(response.status).toBe(200);
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
        // 토큰을 떼면 열리지 않는다.
        const bare = new URL(url);
        bare.searchParams.delete('token');
        expect((await fetch(bare)).status).toBe(403);
    });
});
