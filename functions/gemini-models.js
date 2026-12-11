"use strict";

// 앱이 부르는 Gemini 모델은 여기서만 정한다(2026-12-11 대표 결정).
//
// 2026-12-01 부터 구글이 `gemini-2.5-flash` 호출을 `gemini-3.5-flash-lite` 로 자동 전환해 답하고 있었다.
// 그 이름에 기대면 언제 또 바뀌는지 알 수 없어, 실제로 답하던 모델로 이름을 고정했다.
//
// **모델 이름만 바꾸면 안 된다.** 3.x 는 `thinkingBudget: 0` 을 받지 않아 400 으로 앱 AI 가 모두 멈춘다
// (2026-12-11 확인). 생각을 끄는 설정도 여기 것을 함께 쓴다. `gemini-3.8-flash` 는 minimal 을 받지 않는다.

/** 식단·운동·수면·체성분·번역·4주 코칭·공유 사진 분류 */
const GEMINI_MODEL = "gemini-3.5-flash-lite";

/**
 * 혈액검사만. 지난 결과가 나란히 적힌 결과지에서 머리글이 흐릿하면 3.5-flash-lite 는 8번 모두 지난 결과
 * 칸을 읽었고 3.6-flash 는 8번 모두 맞았다(2026-12-11, 만든 결과지).
 * 다른 분석에는 쓰지 않는다 — 운동 강도를 더 높게 매겨(32장 중 20장) 적립 분이 달라진다.
 */
const GEMINI_MODEL_BLOOD_TEST = "gemini-3.6-flash";

/** 생각 끄기. 모델과 짝이다 — 모델을 바꾸면 이 값을 받는지 먼저 불러 본다. */
const GEMINI_THINKING_OFF = Object.freeze({ thinkingLevel: "minimal" });

module.exports = { GEMINI_MODEL, GEMINI_MODEL_BLOOD_TEST, GEMINI_THINKING_OFF };
