// 관제탑 캐시를 문서 하나에 눌러 담는다.
//
// Firestore 문서는 1MB 까지다. 회원 명단은 회원이 1,000명을 넘으면서 이 한도를 넘어
// 저장이 매번 실패했다(2026-12-15, 1,510명 1.6MB). 메일 이력처럼 같은 글이 되풀이되는
// 자료라 gzip 으로 누르면 0.16MB 로 줄어든다.

const zlib = require("zlib");

/** JSON 으로 옮길 수 있는 값을 gzip Buffer 로. 콜러블 응답과 같은 모양(JSON)으로 담는다. */
function packAdminCache(value) {
    return zlib.gzipSync(JSON.stringify(value));
}

/** packAdminCache 의 짝. 깨진 자료면 예외가 난다 — 부르는 쪽이 새로 만든다. */
function unpackAdminCache(packed) {
    return JSON.parse(zlib.gunzipSync(packed).toString("utf8"));
}

module.exports = { packAdminCache, unpackAdminCache };
