"use strict";

// 마일스톤 보너스를 받을 수 있는지 (2026-12-11 대표 결정: 한 번 달성했으면 준다).
//
// `users.milestones.{id}.achieved` 는 달성한 날 서버(refreshMilestones)가 적고, 연속이 끊겨도
// 지우지 않는다. 앱은 그것을 보고 「+50P 받기」를 띄우는데, 서버는 받는 순간의 연속을 다시 세어
// 거절했다. 그래서 눌러도 안 되는 단추가 300명에게 남아 있었다(2026-12-11 운영 집계).
//
// 회원은 milestones 를 직접 쓰지 못한다(firestore.rules 의 users update). 같은 보너스가 두 번
// 나가지 않는 것은 원장(point_ledger/{uid}_milestones)이 지킨다.

/**
 * @param {object} definition 받으려는 마일스톤 { id, category, target }
 * @param {Array<object>} definitions 전체 마일스톤
 * @param {object} stats 지금 다시 센 값 { streak, diet, exercise, mind }
 * @param {object} milestones 회원 문서에 저장된 milestones
 * @returns {boolean}
 */
function hasReachedMilestone({ definition, definitions = [], stats = {}, milestones = {} } = {}) {
    if (!definition) return false;
    if (Number(stats?.[definition.category] || 0) >= definition.target) return true;
    // 더 높은 단계를 달성했으면 아래 단계도 달성한 것이다. 앱(js/milestone-helpers.js)도 그렇게 단추를 띄운다.
    return definitions.some((item) => item.category === definition.category
        && item.target >= definition.target
        && milestones?.[item.id]?.achieved === true);
}

module.exports = { hasReachedMilestone };
