/**
 * 지갑의 HBT 온체인 거래 내역 — HBT 계약의 전송을 한 곳에 모아 두고, 새 블록만 이어 읽는다.
 *
 * 2026-12-09: getHbtTransferHistory 가 함수 사용 시간 1위였다(하루 약 900~1,100초, 전체의 16%).
 * 응답 시간은 중간값 13.8초, p95 61초였는데 자산 화면은 4.5초만 기다려 결과는 대부분 버려졌다.
 * 원인: 회원이 화면을 열 때마다 그 지갑으로 최신 블록부터 거꾸로 훑었다. 내역을 읽는 공개 RPC
 * (bsc-rpc.publicnode.com)는 한 번에 1만 블록까지만 받는데 5만 블록부터 시작해 실패를 거듭했고,
 * 받음·보냄을 따로 물어 호출이 보통 60번이었다. 그러고도 약 15시간 치만 보였다.
 *
 * 이제는 회원과 상관없이 HBT 계약의 전송 전체를 hbt_transfer_index/{체인} 문서 하나에 모은다.
 * 2분 안에 누가 읽었으면 블록체인을 다시 읽지 않고, 아니면 저장한 블록의 다음부터만 읽는다.
 * 하루 RPC 호출은 회원 수와 상관없이 약 20번(하루 약 19만 블록 ÷ 1만)이 된다. 회원 화면에는 이 목록에서
 * 그 지갑이 받거나 보낸 것만 골라 보낸다. HBT 전송은 드물다(2026-12-09 실측: 메인넷 10만 블록에 0건).
 * 문서에는 공개 블록체인에 있는 값(주소·금액·블록)만 담는다. 회원 id 는 없다.
 */
const { ethers } = require("ethers");

const HBT_TRANSFER_INDEX_COLLECTION = "hbt_transfer_index";
// 자산 화면은 30초마다 다시 그릴 수 있다. 앱에서 한 전환·챌린지는 Firestore 기록으로 먼저 보이므로
// 온체인 내역은 2분 늦어도 된다.
const HBT_TRANSFER_INDEX_FRESH_MS = 2 * 60 * 1000;
// 모아 두는 전송 수(최신순). 한 건 약 250바이트 — 1,000건이면 문서 한도(1MiB)의 4분의 1이다.
const HBT_TRANSFER_INDEX_MAX = 1000;
// 블록 시각을 한 번에 몇 개씩 물을지. 공개 RPC 의 요청 제한에 걸리지 않을 만큼만.
const BLOCK_TIMESTAMP_CONCURRENCY = 5;

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const HBT_TRANSFER_INTERFACE = new ethers.Interface([
    "event Transfer(address indexed from, address indexed to, uint256 value)"
]);
const HBT_TRANSFER_TOPIC = ethers.id("Transfer(address,address,uint256)");

function normalizeAddress(address) {
    return String(address || "").trim().toLowerCase();
}

function toChecksumAddressOrEmpty(address) {
    try {
        return ethers.getAddress(String(address || "").trim());
    } catch (_) {
        return "";
    }
}

function classifyHbtTransfer(fromAddress, toAddress, walletAddress, stakingAddress = "") {
    const normalizedWallet = normalizeAddress(walletAddress);
    const normalizedFrom = normalizeAddress(fromAddress);
    const normalizedTo = normalizeAddress(toAddress);
    const normalizedStaking = normalizeAddress(stakingAddress);

    const direction = normalizedFrom === normalizedWallet && normalizedTo === normalizedWallet
        ? "self"
        : normalizedTo === normalizedWallet
            ? "in"
            : "out";

    let kind = "external";
    if (normalizedFrom === ZERO_ADDRESS) {
        kind = "mint";
    } else if (normalizedTo === ZERO_ADDRESS) {
        kind = "burn";
    } else if (
        normalizedStaking &&
        normalizedStaking !== ZERO_ADDRESS &&
        (normalizedFrom === normalizedStaking || normalizedTo === normalizedStaking)
    ) {
        kind = "staking";
    } else if (direction === "self") {
        kind = "self";
    }

    const counterparty = direction === "in"
        ? toChecksumAddressOrEmpty(fromAddress)
        : toChecksumAddressOrEmpty(toAddress);

    return { direction, kind, counterparty };
}

function isRpcRateLimitError(error) {
    const batchedErrors = Array.isArray(error?.value) ? error.value : [];
    const messages = [
        error?.shortMessage,
        error?.message,
        error?.error?.message,
        error?.info?.error?.message,
        ...batchedErrors.map(entry => entry?.error?.message)
    ]
        .map(value => String(value || "").toLowerCase())
        .filter(Boolean);

    const errorCodes = batchedErrors
        .map(entry => Number(entry?.error?.code))
        .filter(code => Number.isFinite(code));

    return errorCodes.includes(-32005) || messages.some(message =>
        message.includes("rate limit") ||
        message.includes("too many requests") ||
        message.includes("limit exceeded") ||
        message.includes("blocks range") ||
        message.includes("block range") ||
        message.includes("0 - 10000") ||
        message.includes("limited to") ||
        // 한 번에 돌려줄 로그 수를 넘었을 때. 조각을 줄이면 풀린다.
        message.includes("returned more than") ||
        message.includes("max results")
    );
}

function kstDateFromMs(timestampMs) {
    return timestampMs
        ? new Date(timestampMs + 9 * 60 * 60 * 1000).toISOString().split("T")[0]
        : "";
}

async function fetchBlockTimestamps(provider, blockNumbers) {
    const timestamps = new Map();
    const queue = [...blockNumbers];
    async function worker() {
        while (queue.length) {
            const blockNumber = queue.shift();
            const block = await provider.getBlock(blockNumber).catch(() => null);
            if (block) timestamps.set(blockNumber, Number(block.timestamp) * 1000);
        }
    }
    const workers = Array.from({ length: Math.min(BLOCK_TIMESTAMP_CONCURRENCY, queue.length) }, worker);
    await Promise.all(workers);
    return timestamps;
}

function transferKey(transfer) {
    return `${String(transfer?.txHash || "").toLowerCase()}:${Number(transfer?.logIndex)}`;
}

function sortTransfersNewestFirst(transfers) {
    return [...transfers].sort((a, b) => {
        if (a.blockNumber !== b.blockNumber) return b.blockNumber - a.blockNumber;
        return b.logIndex - a.logIndex;
    });
}

/**
 * 최신 블록부터 minBlock 까지 거꾸로 훑어 HBT 계약의 전송을 모두 모은다(지갑으로 거르지 않는다).
 *
 * complete 는 "minBlock~최신 블록 사이를 빠뜨리지 않고 읽었다"는 뜻이다.
 * - 요청 제한(rate limit)이 가장 작은 조각에서도 풀리지 않아 멈추면 false — 다음 호출이 그 구간을 다시 읽어야 한다.
 * - 최대 조각 수를 다 써서 멈추면 true — 아무도 오래 안 열었으면 중간 구간을 건너뛴다.
 *   예전에는 늘 최근 약 15시간 치만 보여 줬다.
 *
 * @returns {Promise<{transfers: object[], latestBlock: number, complete: boolean}>}
 *   transfers: { txHash, logIndex, blockNumber, from, to, amountRaw, timestampMs } 최신순
 */
async function scanHbtContractTransfers(provider, {
    minBlock = 0,
    habitAddress,
    chunkSize: maxChunkSize,
    minChunkSize,
    maxChunks,
    logger = console,
} = {}) {
    const latestBlock = Number(await provider.getBlockNumber());
    const startBlock = Math.max(0, Math.floor(Number(minBlock) || 0));
    const collected = new Map();
    let toBlock = latestBlock;
    let chunkCount = 0;
    let chunkSize = maxChunkSize;
    let complete = true;

    while (toBlock >= startBlock && chunkCount < maxChunks) {
        const fromBlock = Math.max(startBlock, toBlock - chunkSize + 1);
        let logs = [];

        try {
            logs = await provider.getLogs({
                address: habitAddress,
                topics: [HBT_TRANSFER_TOPIC],
                fromBlock,
                toBlock
            });
        } catch (error) {
            if (!isRpcRateLimitError(error)) throw error;

            if (chunkSize > minChunkSize) {
                const nextChunkSize = Math.max(minChunkSize, Math.floor(chunkSize / 2));
                logger.warn(
                    `[hbt-history] RPC rate limited for blocks ${fromBlock}-${toBlock}; retrying with chunk ${nextChunkSize}`
                );
                chunkSize = nextChunkSize;
                continue;
            }

            logger.warn(
                `[hbt-history] RPC rate limited at minimum chunk ${chunkSize}; returning partial HBT history`
            );
            complete = false;
            break;
        }

        (Array.isArray(logs) ? logs : []).forEach((log) => {
            const mapKey = transferKey({ txHash: log.transactionHash, logIndex: log.index });
            if (collected.has(mapKey)) return;

            let parsed;
            try {
                parsed = HBT_TRANSFER_INTERFACE.parseLog(log);
            } catch (_) {
                return;
            }

            const fromAddress = parsed?.args?.from;
            const toAddress = parsed?.args?.to;
            const rawValue = parsed?.args?.value;
            if (!fromAddress || !toAddress || rawValue === undefined || rawValue === null) {
                return;
            }

            const amountRaw = BigInt(rawValue.toString());
            if (!(amountRaw > 0n)) return;

            collected.set(mapKey, {
                txHash: log.transactionHash,
                logIndex: log.index,
                blockNumber: log.blockNumber,
                from: toChecksumAddressOrEmpty(fromAddress),
                to: toChecksumAddressOrEmpty(toAddress),
                amountRaw: amountRaw.toString(),
            });
        });

        toBlock = fromBlock - 1;
        chunkCount += 1;
        if (chunkSize < maxChunkSize) {
            chunkSize = Math.min(maxChunkSize, chunkSize * 2);
        }
    }

    const sortedTransfers = sortTransfersNewestFirst(Array.from(collected.values()));
    const uniqueBlockNumbers = [...new Set(sortedTransfers.map((item) => item.blockNumber))];
    const blockTimestampMap = await fetchBlockTimestamps(provider, uniqueBlockNumbers);
    const transfers = sortedTransfers.map((transfer) => ({
        ...transfer,
        timestampMs: blockTimestampMap.get(transfer.blockNumber) || 0,
    }));

    return { transfers, latestBlock, complete };
}

/**
 * 모아 둔 전송에서 이 지갑이 받거나 보낸 것만, 화면이 쓰는 모양으로(방향·종류·상대·금액·날짜) 최신순 limit 개.
 */
function hbtHistoryForWallet(transfers = [], walletAddress, {
    stakingAddress = "",
    networkTag = "",
    decimals = 8,
    limit = 50,
} = {}) {
    const wallet = normalizeAddress(walletAddress);
    if (!wallet) return [];
    return sortTransfersNewestFirst(
        transfers.filter((t) => isStoredTransfer(t)
            && (normalizeAddress(t.from) === wallet || normalizeAddress(t.to) === wallet))
    )
        .slice(0, Math.max(1, Math.floor(Number(limit) || 1)))
        .map((t) => {
            const { direction, kind, counterparty } = classifyHbtTransfer(t.from, t.to, wallet, stakingAddress);
            const timestampMs = Number(t.timestampMs) || 0;
            return {
                txHash: t.txHash,
                logIndex: t.logIndex,
                blockNumber: t.blockNumber,
                from: t.from,
                to: t.to,
                amount: ethers.formatUnits(BigInt(t.amountRaw), decimals),
                amountRaw: String(t.amountRaw),
                direction,
                kind,
                counterparty,
                network: networkTag,
                timestampMs,
                date: kstDateFromMs(timestampMs),
            };
        });
}

function isStoredTransfer(transfer) {
    return !!transfer
        && typeof transfer.txHash === "string"
        && transfer.txHash.length > 0
        && Number.isFinite(Number(transfer.blockNumber))
        && Number.isFinite(Number(transfer.logIndex))
        && /^\d+$/.test(String(transfer.amountRaw ?? ""));
}

/**
 * hbt_transfer_index/{체인} 문서 → 쓸 수 있는 값. 다른 체인의 것이면 null(처음부터 다시 읽는다).
 */
function readHbtTransferIndex(data, { chainKey } = {}) {
    if (!data || typeof data !== "object") return null;
    if (String(data.chainKey || "") !== String(chainKey || "")) return null;

    const scanned = Number(data.scannedToBlock);
    return {
        transfers: Array.isArray(data.transfers) ? data.transfers.filter(isStoredTransfer) : [],
        scannedToBlock: data.scannedToBlock !== null && Number.isSafeInteger(scanned) && scanned >= 0 ? scanned : null,
        updatedAtMs: Number(data.updatedAtMs) || 0,
    };
}

/** 2분 안에 누가 끝까지 읽었으면 블록체인을 다시 읽지 않는다. */
function isHbtTransferIndexFresh(index, nowMs, freshMs = HBT_TRANSFER_INDEX_FRESH_MS) {
    if (!index || index.scannedToBlock === null || !(index.updatedAtMs > 0)) return false;
    const age = nowMs - index.updatedAtMs;
    return age >= 0 && age < freshMs;
}

/** 어느 블록부터 읽을지 — 저장한 블록의 다음부터, 저장값이 없으면 처음부터(최대 조각 수만큼 최근 것). */
function hbtTransferScanStartBlock(index) {
    return index && index.scannedToBlock !== null ? index.scannedToBlock + 1 : 0;
}

/** 모아 둔 전송과 새로 읽은 전송을 합친다. 같은 거래는 새로 읽은 쪽, 최신순, max 개까지. */
function mergeHbtTransfers(stored = [], fresh = [], max = HBT_TRANSFER_INDEX_MAX) {
    const byKey = new Map();
    for (const transfer of stored) if (isStoredTransfer(transfer)) byKey.set(transferKey(transfer), transfer);
    for (const transfer of fresh) if (isStoredTransfer(transfer)) byKey.set(transferKey(transfer), transfer);
    return sortTransfersNewestFirst([...byKey.values()]).slice(0, max);
}

/**
 * 다음 호출이 어디부터 읽을지. 끝까지 읽었으면 최신 블록(뒤처진 RPC 가 더 낮은 번호를 주면 이전 값),
 * 요청 제한으로 멈췄으면 이전 값 그대로 — 그 구간을 다음에 다시 읽는다. 찾은 전송은 합칠 때 중복이 없어진다.
 */
function nextHbtScannedToBlock({ previous = null, latestBlock, complete }) {
    if (!complete) return previous;
    const latest = Number(latestBlock);
    if (latestBlock === null || latestBlock === undefined || !Number.isSafeInteger(latest) || latest < 0) return previous;
    return previous === null ? latest : Math.max(previous, latest);
}

/**
 * 읽은 결과로 저장할 값. 읽기 전에 본 값(seen)에, 읽는 사이 다른 호출이 먼저 저장한 값(current)까지 합친다 —
 * 늦게 끝난 쪽이 먼저 저장한 전송·블록을 지우지 않게. 저장값은 저마다 그 블록까지 빠짐없으므로 더 큰 블록을 쓴다.
 */
function combineHbtTransferIndex({ seen = null, current = null, scan, max = HBT_TRANSFER_INDEX_MAX } = {}) {
    const stored = [...(seen?.transfers || []), ...(current?.transfers || [])];
    const blocks = [seen?.scannedToBlock, current?.scannedToBlock].filter((block) => Number.isSafeInteger(block));
    return {
        transfers: mergeHbtTransfers(stored, scan?.transfers || [], max),
        scannedToBlock: nextHbtScannedToBlock({
            previous: blocks.length ? Math.max(...blocks) : null,
            latestBlock: scan?.latestBlock,
            complete: !!scan?.complete,
        }),
    };
}

module.exports = {
    HBT_TRANSFER_INDEX_COLLECTION,
    HBT_TRANSFER_INDEX_FRESH_MS,
    HBT_TRANSFER_INDEX_MAX,
    HBT_TRANSFER_INTERFACE,
    HBT_TRANSFER_TOPIC,
    classifyHbtTransfer,
    isRpcRateLimitError,
    scanHbtContractTransfers,
    hbtHistoryForWallet,
    readHbtTransferIndex,
    isHbtTransferIndexFresh,
    hbtTransferScanStartBlock,
    mergeHbtTransfers,
    nextHbtScannedToBlock,
    combineHbtTransferIndex,
};
