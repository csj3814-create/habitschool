/**
 * 운동 카드를 누르면 펼쳐지는 자세한 분석 (2026-12-11 대표: "운동 박스를 누르면 자세한 분석을 추가로
 * 더 보여주면 더 좋겠다. AI 분석 박스 열리는 것처럼").
 *
 * 접힌 카드 — 지금까지의 요약에 존 한 줄과 「자세히 보기」 단추.
 * 펼친 자리 — 존 1~5 를 칠한 심박 그래프, 다음 운동 안내, 존마다 머문 시간, AI 분석.
 *
 * 본인 기록 화면에서만 쓴다. 존 경계를 보면 나이를 거꾸로 셀 수 있어서, 다른 회원이 보는 갤러리 카드는
 * 예전 그대로 buildHealthExerciseCardHtml 만 부른다.
 */
import { buildHealthExerciseCardHtml } from './health-cards.js?v=639';
import { describeAverageHeartRate, heartZones, minutesPerZone, zoneOf } from './heart-zones.js?v=639';

const PLOT_W = 300;
const PLOT_H = 100;

const beatsOf = (hr) => (Array.isArray(hr) ? hr.map(Number) : []).filter((n) => n > 0);

function hasHeartRate(item) {
    return beatsOf(item?.hr).length >= 2;
}

function hasAnalysis(item) {
    return !!item?.aiAnalysis && typeof item.aiAnalysis === 'object' && item.aiAnalysis.isExercise !== false;
}

function clockAt(ms, formatClock) {
    return Number(ms) > 0 && typeof formatClock === 'function' ? formatClock(Number(ms)) : '';
}

/** 그래프 세로 범위. 나이를 알면 존 1~5 가 늘 다 보이고, 모르면 잰 심박만큼만. */
function plotRange(beats, zones) {
    const low = Math.min(...beats);
    const high = Math.max(...beats);
    if (!zones.length) return { low: low - 5, high: high + 5 };
    return { low: Math.min(zones[0].from, low - 3), high: Math.max(zones[4].to, high + 3) };
}

function linePath(hr, { low, high }) {
    const step = PLOT_W / (hr.length - 1);
    let d = '';
    let pen = false;
    hr.forEach((raw, i) => {
        const bpm = Number(raw);
        if (!(bpm > 0)) { pen = false; return; }
        const y = PLOT_H - (bpm - low) / (high - low) * PLOT_H;
        d += `${pen ? 'L' : 'M'}${(i * step).toFixed(1)} ${y.toFixed(1)} `;
        pen = true;
    });
    return d.trim();
}

function buildHeartRatePlot(item, zones, { english, formatClock }) {
    const beats = beatsOf(item.hr);
    const average = Math.round(Number(item.hrAvg) || beats.reduce((a, b) => a + b, 0) / beats.length);
    const highest = Math.max(...beats);
    const range = plotRange(beats, zones);
    const at = (bpm) => `${((bpm - range.low) / (range.high - range.low) * 100).toFixed(2)}%`;

    const bands = zones.map(({ zone, from }, i) => {
        const top = i < 4 ? zones[i + 1].from : range.high;
        return `<span class="hc-zone-band hc-zone-${zone}" style="bottom:${at(from)};height:calc(${at(top)} - ${at(from)})"></span>`
            + `<b class="hc-zone-name" style="bottom:calc((${at(from)} + ${at(top)}) / 2)">${english ? 'Z' : '존 '}${zone}</b>`;
    }).join('');
    const marks = zones.length ? [...zones.map((z) => z.from), zones[4].to] : [Math.min(...beats), highest];
    const scale = marks.map((bpm) => `<i class="hc-zone-mark" style="bottom:${at(bpm)}">${bpm}</i>`).join('');
    const start = clockAt(item.startEpochMillis, formatClock);
    const end = clockAt(item.endEpochMillis, formatClock);
    const label = english
        ? `Heart rate over the workout, average ${average}, highest ${highest} bpm`
        : `운동하는 동안의 심박, 평균 ${average}, 최고 ${highest}bpm`;

    return `<div class="hc-zone-head"><strong>💓 ${english ? 'Heart rate' : '심박'}</strong>`
        + `<span>${english ? `avg ${average} · max ${highest} bpm` : `평균 ${average} · 최고 ${highest}bpm`}</span></div>`
        + `<div class="hc-zone-plot" data-hc-plot role="img" aria-label="${label}">${bands}${scale}`
        + `<span class="hc-zone-avg" style="bottom:${at(average)}"></span>`
        + `<svg class="hc-zone-line" viewBox="0 0 ${PLOT_W} ${PLOT_H}" preserveAspectRatio="none" aria-hidden="true"><path d="${linePath(item.hr, range)}"/></svg>`
        + `<span class="hc-zone-cursor" hidden></span></div>`
        + `<div class="hc-zone-axis"><span>${start}</span>`
        + `<span class="hc-zone-readout" aria-hidden="true">${english ? 'Dashed = average' : '점선은 평균이에요'}</span>`
        + `<span>${end}</span></div>`;
}

function buildZoneMinutes(item, zones, english) {
    const minutes = minutesPerZone(item.hr, item.minutes, zones);
    const most = Math.max(1, ...minutes.slice(1));
    const rows = [...zones].reverse().map(({ zone, from, to }) => `<li>`
        + `<b><i class="hc-dot hc-zone-${zone}"></i>${english ? 'Z' : '존 '}${zone}</b>`
        + `<span class="hc-zone-range">${from}${english ? '–' : '~'}${to}</span>`
        + `<span class="hc-zone-bar"><i class="hc-zone-${zone}" style="width:${(minutes[zone] / most * 100).toFixed(1)}%"></i></span>`
        + `<span class="hc-zone-min">${minutes[zone]}${english ? ' min' : '분'}</span></li>`).join('');
    const below = minutes[0] > 0
        ? `<p class="hc-zone-foot">${english ? `Below zone 1: ${minutes[0]} min.` : `존 1보다 낮은 시간은 ${minutes[0]}분이에요.`}</p>`
        : '';
    return `<ul class="hc-zone-list" aria-label="${english ? 'Minutes in each heart rate zone (bpm)' : '심박 존마다 머문 시간(bpm)'}">${rows}</ul>${below}`;
}

/** 펼친 자리. 보여 줄 것이 없으면 ''. AI 분석은 [data-hc-ai] 안에 부르는 쪽이 그린다. */
export function buildWorkoutDetailHtml(item, { english = false, formatClock = null, maxHr = null } = {}) {
    const parts = [];
    if (hasHeartRate(item)) {
        const zones = heartZones(maxHr);
        const said = describeAverageHeartRate(item.hrAvg, zones, english);
        parts.push(buildHeartRatePlot(item, zones, { english, formatClock }));
        if (said) {
            parts.push(`<div class="hc-zone-advice hc-zone-${said.level}"><strong>${said.title}</strong><span>${said.advice}</span></div>`);
        }
        parts.push(zones.length
            ? buildZoneMinutes(item, zones, english)
                + `<p class="hc-zone-foot">${english
                    ? `Zones use a maximum of ${zones[4].to} bpm (220 minus your age). It varies from person to person.`
                    : `최대 심박수를 ${zones[4].to}bpm(220-나이)으로 보고 나눴어요. 사람마다 조금 달라요.`}</p>`
            : `<div class="hc-zone-advice"><span>${english
                ? 'Enter your age to see this split into heart rate zones 1–5.'
                : '나이를 넣으면 심박을 존 1~5로 나눠 보여 드려요.'}</span>`
                + `<button type="button" class="hc-zone-age" data-hc-age>${english ? 'Enter age' : '나이 넣기'}</button></div>`);
    }
    if (hasAnalysis(item)) parts.push('<div class="hc-ai-analysis" data-hc-ai></div>');
    return parts.join('');
}

export function workoutToggleLabel(open, english) {
    if (open) return english ? 'Hide details' : '접기';
    return english ? '📈 See details' : '📈 자세히 보기';
}

/** 본인 기록 화면의 운동 카드. 펼칠 것이 없으면 예전 카드 그대로다. */
export function buildWorkoutCardHtml(item, { english = false, formatClock = null, offerDetail = false, maxHr = null, open = false } = {}) {
    const body = buildWorkoutDetailHtml(item, { english, formatClock, maxHr });
    if (!body) return buildHealthExerciseCardHtml(item, { english, formatClock, offerDetail });
    const key = Number(item.startEpochMillis) || 0;
    const said = hasHeartRate(item) ? describeAverageHeartRate(item.hrAvg, heartZones(maxHr), english) : null;
    const panel = (said ? `<p class="hc-zone-note">💓 ${said.short}</p>` : '')
        + `<button type="button" class="hc-more-btn" data-hc-more aria-expanded="${open}" aria-controls="hc-panel-${key}">${workoutToggleLabel(open, english)}</button>`
        + `<div class="hc-panel" id="hc-panel-${key}"${open ? '' : ' hidden'}>${body}</div>`;
    return buildHealthExerciseCardHtml(item, { english, formatClock, offerDetail, panel, panelKey: key, panelOpen: open });
}

/** 카드를 접고 편다. 펼친 카드의 key 를 openKeys 에 남겨 다시 그려도 그대로 열려 있게 한다. */
export function toggleWorkoutCard(card, openKeys, english) {
    const panel = card?.querySelector('.hc-panel');
    const button = card?.querySelector('[data-hc-more]');
    if (!panel || !button) return false;
    const open = panel.hidden;
    panel.hidden = !open;
    card.classList.toggle('is-open', open);
    button.setAttribute('aria-expanded', String(open));
    button.textContent = workoutToggleLabel(open, english);
    const key = Number(card.dataset.hcCard);
    if (open) openKeys.add(key);
    else openKeys.delete(key);
    return open;
}

/** 그래프를 짚은 자리(0~1)의 심박. 못 잰 칸이면 null. */
export function heartRateAt(item, ratio, { maxHr = null, formatClock = null, english = false } = {}) {
    const hr = Array.isArray(item?.hr) ? item.hr : [];
    if (hr.length < 2 || !Number.isFinite(ratio)) return null;
    const index = Math.round(Math.min(1, Math.max(0, ratio)) * (hr.length - 1));
    const bpm = Number(hr[index]);
    if (!(bpm > 0)) return null;
    const start = Number(item.startEpochMillis);
    const end = Number(item.endEpochMillis);
    const clock = end > start ? clockAt(start + (end - start) * index / (hr.length - 1), formatClock) : '';
    const zones = heartZones(maxHr);
    const zone = zones.length ? zoneOf(bpm, zones) : 0;
    const zoneText = zone > 0 ? (english ? `zone ${zone}` : `존 ${zone}`) : '';
    return { ratio: index / (hr.length - 1), text: [clock, `${bpm}bpm`, zoneText].filter(Boolean).join(' · ') };
}

/** 손가락·마우스가 지나는 자리의 심박을 그래프 아래에 적는다. */
export function bindHeartRateReadout(box, { findItem, options }) {
    const show = (event) => {
        const plot = event.target.closest?.('[data-hc-plot]');
        if (!plot || !box.contains(plot)) return;
        const rect = plot.getBoundingClientRect();
        const item = findItem(Number(plot.closest('[data-hc-card]')?.dataset.hcCard));
        const point = rect.width > 0 ? heartRateAt(item, (event.clientX - rect.left) / rect.width, options()) : null;
        const cursor = plot.querySelector('.hc-zone-cursor');
        const readout = plot.parentElement.querySelector('.hc-zone-readout');
        if (!point || !cursor || !readout) return;
        cursor.hidden = false;
        cursor.style.left = `${(point.ratio * 100).toFixed(2)}%`;
        readout.textContent = point.text;
    };
    box.addEventListener('pointerdown', show);
    box.addEventListener('pointermove', show);
}
