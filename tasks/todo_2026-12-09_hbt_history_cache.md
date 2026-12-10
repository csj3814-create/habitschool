# HBT 온체인 내역 조회 — 계약 전송을 한 곳에 모으고, 새 블록만 읽기 (2026-12-09~10)

## 왜
- 함수 사용 시간 1위가 `getHbtTransferHistory` 다: 하루 약 900~1,100초, 전체의 16%. 하루 약 160번 불린다.
- 응답 시간 중간값 13.8초, p95 61초. 자산 화면은 4.5초만 기다린다(`ASSET_HISTORY_TIMEOUT_MS`).
  그래서 결과는 대부분 버려지는데, 서버는 끝까지 블록체인을 훑었다.

## 실측으로 알게 된 것 (2026-12-09)
- 메인넷 블록은 0.45초마다 생긴다(하루 약 19만 블록).
- 내역을 읽는 RPC 는 `bsc-rpc.publicnode.com` 이다.
  - 한 번에 1만 블록까지만 받는다("query exceeds max block range 10000").
  - 로그는 최근 약 36만 블록(45시간)치만 갖는다. 그보다 오래된 구간은 **오류 없이 빈 결과**다.
  - 예전 코드는 5만 블록에서 시작해 5만·2.5만·1.25만이 차례로 실패한 뒤 6,250블록씩 읽었다.
    받음·보냄을 따로 물어 호출이 보통 60번이었고, 그러고도 약 15시간치만 보였다.
- 다른 RPC: 1rpc.io 는 한 번에 50블록까지만, bsc-dataseed 는 getLogs 를 거절한다. 테스트넷 RPC 도 거절한다.
- HBT 계약의 전송은 드물다. 최근 10만 블록에 0건이었다.

## 한 일 — 회원별이 아니라 계약 전체를 한 곳에
- `functions/hbt-transfer-history.js` (새 파일)
  - scanHbtContractTransfers: 계약의 Transfer 를 지갑으로 거르지 않고 조각마다 한 번에 읽는다.
  - hbtHistoryForWallet: 모은 전송 중 이 지갑이 받거나 보낸 것만 고르고, 방향·종류·상대·금액·날짜를 붙인다.
  - 모음 다루기: readHbtTransferIndex, isHbtTransferIndexFresh(2분), hbtTransferScanStartBlock,
    mergeHbtTransfers(최대 1,000건), nextHbtScannedToBlock
- `functions/runtime.js`
  - 모음 문서는 `hbt_transfer_index/{체인}` 하나다. 2분 안에 누가 읽었으면 RPC 없이 그대로 쓴다.
    아니면 scannedToBlock+1 부터만 읽고 합쳐 저장한다.
  - RPC 가 모두 실패해도 모아 둔 것이 있으면 그것을 돌려준다.
  - 저장은 트랜잭션 안에서 지금 값과 합쳐서 한다(combineHbtTransferIndex). 두 사람이 거의 같이 열어도
    늦게 끝난 쪽이 먼저 저장된 블록·전송을 지우지 않는다(별도 검토에서 짚은 점).
  - 메인넷 조각 1만 블록(최소 2,500), 한 번에 최대 36조각(36만 블록 = publicnode 가 가진 45시간).
- 문서에는 공개 블록체인의 값(주소·금액·블록)만 있고 회원 id 는 없다.
  firestore.rules 의 기본 거부에 걸리므로 클라이언트는 읽을 수 없고, **규칙 배포는 필요 없다**.
- 화면(js/) 코드는 그대로다. 돌려주는 칸도 예전과 같다.

## 확인한 것
- [x] tests/hbt-transfer-history.test.js 24개, account-deletion 20개 통과
- [x] 메인넷 실제 로그: 12/7 전환 블록을 새 코드로 읽어 그 지갑의 민트 12,000 HBT 를 찾았다(앱 기록 txHash 와 같음)
- [x] 메인넷 이어 읽기: 1시간치(8천 블록)는 getLogs 1번, 0.7초(로컬 PC 에서)
- [x] 전체 테스트: 4,546개 통과(2026-12-10)
- [x] 별도 검토: 막는 문제 없음. 동시 저장 덮어쓰기 1건 → 트랜잭션 합치기로 고침
- [x] 스테이징 배포(2026-12-10, acf537cf, 이 함수만, 판 00160) — 앱을 열어 실제로 부름: 200, 1.3초, 오류 없음.
      hbt_transfer_index/testnet 문서가 생겼다. 테스트넷 RPC 가 getLogs 를 거절해 내역은 비고 scannedToBlock 은 null 이다(예상대로)
- [x] 운영 배포(2026-12-10, f6265a8c, 이 함수만, 판 00113) — 웹 앱(첫 화면 주소)을 열어 실제로 부름. 모두 200, 경고 로그 없음
  - 첫 조회 40~44초(36조각). 제한 60초 안에 끝나 hbt_transfer_index/mainnet 에 scannedToBlock 이 저장됐다
  - 2분 안 재조회 0.03~0.05초, 2분 지난 뒤 새 블록만 읽기 0.27초. 배포 전에는 11~28초였다
  - 저장된 전송 0건은 맞다: 앱 기록으로 최근 45시간의 챌린지 2건은 모두 무료 챌린지(onChain=false)이고, 마지막 전환은 12/7 로 창 밖이다
  - 앱은 이 응답을 4.5초까지만 기다린다(ASSET_HISTORY_TIMEOUT_MS). 예전 11~28초 응답은 화면에 쓰이지 못했다
  - `/app` 주소는 안드로이드용 라이트 모드라 이 함수를 부르지 않는다. 확인은 첫 화면 주소로 한다
- [ ] 새 전송이 실제로 모이는지: 다음 P→HBT 전환 뒤 모음 문서의 transfers 가 늘었는지 본다
- [ ] 운영 배포 뒤 며칠 지나 Monitoring 으로 gethbttransferhistory 초/일·지연 다시 재기(재는 방법은 메모리 cost-analysis-how-to)

## 남는 한계
- 45시간 넘게 아무도 자산 화면을 열지 않으면 그 사이 전송은 빠진다. publicnode 가 더 오래된 로그를 주지 않는다.
  앱에서 한 전환·챌린지는 Firestore 기록(blockchain_transactions)으로 따로 보인다.
- 처음 한 번은 36조각(약 36번 호출)을 읽는다. 그 뒤로는 보통 1번이다.
