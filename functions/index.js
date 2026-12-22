/**
 * Cloud Functions entrypoint kept intentionally small for easier inspection.
 */

// 회원이 화면을 보며 기다리는 함수는 콜드 스타트 때 runtime.js 전체(1만 4천 줄)를 읽느라
// 늦어지지 않게 자기 파일만 읽는다. 배포할 때는 FUNCTION_TARGET 이 없어 아래로 내려가
// 전체 목록을 만든다.
//  - 공유한 사진 받기(2026-11-05)
//  - 갤러리 댓글 달기(2026-11-22, 「게시」 뒤 3초 대기 — functions/gallery-comments.js)
const FAST_START_MODULES = {
    receiveSharedUpload: "./shared-upload",
    claimSharedUpload: "./shared-upload",
    classifySharedHealthImage: "./shared-upload",
    reportSharedImportTiming: "./shared-upload",
    addGalleryComment: "./gallery-comments",
    // 한 달 코칭(2026-11-23): AI 편지를 기다리는 동안 콜드 스타트까지 더하지 않는다.
    buyMonthlyCoaching: "./monthly-coaching",
    // 해빛 배지 펼치기(2026-11-24): 잠들어 있을 때 runtime.js 전체를 읽느라 몇 초씩 걸렸다.
    getGlobalRewardSnapshot: "./global-reward-snapshot",
    // 해빛 정원 연결(2026-12-22): 게임 사이트로 넘어가거나 정원이 열리기를 기다린다.
    gardenApi: "./garden-link",
    getGardenLink: "./garden-link",
    startGardenLink: "./garden-link",
    endGardenLink: "./garden-link",
};

const fastStartModule = FAST_START_MODULES[process.env.FUNCTION_TARGET];
if (fastStartModule) {
    const target = process.env.FUNCTION_TARGET;
    module.exports = { [target]: require(fastStartModule)[target] };
} else {
    // runtime이 admin.initializeApp()을 부른다. 먼저 로드해야 뒤따르는 모듈이
    // 초기화된 admin을 쓸 수 있다.
    const runtime = require("./runtime");
    const accountDeletion = require("./account-deletion");
    // _test 는 내보내지 않는다 — 함수가 아닌 객체를 내보내면 배포가 함수 묶음으로 읽는다.
    const {
        receiveSharedUpload,
        claimSharedUpload,
        classifySharedHealthImage,
        reportSharedImportTiming,
        cleanupSharedUploads,
    } = require("./shared-upload");
    const { addGalleryComment } = require("./gallery-comments");
    const { submitBugReportFallback } = require("./bug-report-fallback");
    const { claimFeatureBadge } = require("./feature-badges");
    const { getGlobalRewardSnapshot } = require("./global-reward-snapshot");
    const { buyMonthlyCoaching, getCoachingReviewQueue, sendCoachingDoctorNote } = require("./monthly-coaching");
    const { getWalletKeyPepper } = require("./wallet-key-pepper");
    const { gardenApi, getGardenLink, startGardenLink, endGardenLink } = require("./garden-link");

    module.exports = {
        ...runtime,
        ...accountDeletion,
        receiveSharedUpload,
        claimSharedUpload,
        classifySharedHealthImage,
        reportSharedImportTiming,
        cleanupSharedUploads,
        addGalleryComment,
        submitBugReportFallback,
        claimFeatureBadge,
        getGlobalRewardSnapshot,
        buyMonthlyCoaching,
        getCoachingReviewQueue,
        sendCoachingDoctorNote,
        getWalletKeyPepper,
        gardenApi,
        getGardenLink,
        startGardenLink,
        endGardenLink,
    };
}
