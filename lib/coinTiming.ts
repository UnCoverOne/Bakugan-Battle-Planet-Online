// Shared by authoritative game deadlines and presentation. Historical events retain their recorded duration.
export const COIN_INTRO_MS = 800;
export const COIN_FLIGHT_MS = 1500;
export const COIN_LANDING_MS = 300;
export const COIN_RESULT_HOLD_MS = 900;
export const COIN_IMPACT_MS = COIN_INTRO_MS + COIN_FLIGHT_MS;
export const COIN_FLIP_ANIMATION_MS = COIN_IMPACT_MS + COIN_LANDING_MS;
export const COIN_PRESENTATION_MS = COIN_FLIP_ANIMATION_MS + COIN_RESULT_HOLD_MS;
export function coinTimeline(duration = COIN_PRESENTATION_MS) {
  const ratio = Number.isFinite(duration) && duration > 0 ? duration / COIN_PRESENTATION_MS : 1;
  return {intro: COIN_INTRO_MS * ratio, flight: COIN_FLIGHT_MS * ratio, impact: COIN_IMPACT_MS * ratio, landing: COIN_LANDING_MS * ratio, reveal: COIN_FLIP_ANIMATION_MS * ratio};
}
