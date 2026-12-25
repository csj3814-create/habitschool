/**
 * 다른 회원에게 보이는 이름을 고르는 한 곳. 메일 주소 모양이 든 값은 이름으로 치지 않는다.
 * 화면 쪽 판정은 js/security.js 의 cleanPublicName 이다. 둘은 같아야 한다(tests/public-name.test.js).
 */
const EMAIL_LIKE_PATTERN = /[^\s@＠]+[@＠][^\s@＠]+\.[^\s@＠]+/;

/** 이름으로 쓸 수 있으면 앞뒤 공백을 뗀 이름, 아니면 빈 글자. 길이를 자르기 전에 부른다(잘린 주소는 알아볼 수 없다). */
function cleanPublicName(value) {
    const name = typeof value === "string" ? value.trim() : "";
    return EMAIL_LIKE_PATTERN.test(name) ? "" : name;
}

/** 회원 문서의 이름. 직접 정한 이름 → 구글 이름 → fallback 순서. */
function resolvePublicName(userData, fallback = "") {
    return cleanPublicName(userData?.customDisplayName)
        || cleanPublicName(userData?.displayName)
        || fallback;
}

module.exports = { EMAIL_LIKE_PATTERN, cleanPublicName, resolvePublicName };
