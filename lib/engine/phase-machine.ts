import type { MatchState, Phase } from "../game";
import { EngineCommandError, EngineInvariantError, type GameCommand, type StructuredPhase } from "./types";

const STRICT_COMMAND_PHASES: Partial<Record<GameCommand["type"], readonly Phase[]>> = {
  SET_READY: ["lobby"],
  SET_LOBBY_READY: ["lobby"],
  START_MATCH: ["lobby"],
  UPDATE_LOBBY_SETTINGS: ["lobby"],
  UPDATE_LOBBY_DECK: ["lobby"],
  RANKED_BAN_DECK: ["lobby"],
  RANKED_SELECT_DECK: ["lobby", "result"],
  GAMEPLAY_READY: ["startingPlayer"],
  BEGIN_CORE_PLACEMENT: ["startingPlayer"],
  PLACE_CORE: ["placement", "retract"],
  ENERGIZE: ["energize"],
  SELECT_BAKUGAN: ["selection"],
  SELECT_ROLL_TARGET: ["target", "reroll"],
  CONFIRM_ROLL: ["target", "reroll"],
  ACTIVATE_REROLL: ["power"],
  ACTIVATE_FUSION: ["preRoll", "power", "victor", "postDamage", "endPlay"],
  REVEAL_DAMAGE_FLIP: ["damage", "power"],
  PLAY_DAMAGE_FLIP: ["damage"],
  DISCARD_TO_HAND_LIMIT: ["handLimit"],
  START_NEXT_SERIES_GAME: ["result"],
  ACK_GAME_RESULT: ["result"],
  JOIN_PLAYER: ["lobby"],
  NEXT_TURN: ["postDamage", "retract", "endPlay", "charge", "reset", "handLimit"],
};

const TRANSITIONS: Record<Phase, readonly Phase[]> = {
  lobby: ["lobby", "startingPlayer", "result"],
  startingPlayer: ["startingPlayer", "placement", "result"],
  placement: ["placement", "draw", "result"],
  draw: ["draw", "energize", "selection", "retract", "result"],
  energize: ["energize", "selection", "retract", "result"],
  selection: ["selection", "preRoll", "retract", "result"],
  preRoll: ["preRoll", "target", "power", "retract", "result"],
  target: ["target", "power", "retract", "result"],
  reroll: ["reroll", "power", "target", "retract", "result"],
  power: ["power", "reroll", "victor", "damage", "postDamage", "retract", "endPlay", "result"],
  victor: ["victor", "damage", "postDamage", "retract", "endPlay", "result"],
  damage: ["damage", "power", "reroll", "postDamage", "retract", "endPlay", "handLimit", "result"],
  postDamage: ["postDamage", "power", "reroll", "retract", "endPlay", "handLimit", "draw", "result"],
  retract: [
    "retract", "draw", "energize", "selection", "preRoll", "target", "reroll", "power", "victor",
    "damage", "postDamage", "endPlay", "handLimit", "result",
  ],
  endPlay: ["endPlay", "retract", "charge", "result"],
  charge: ["charge", "reset", "result"],
  reset: ["reset", "handLimit", "draw", "result"],
  handLimit: ["handLimit", "reset", "retract", "draw", "result"],
  result: ["result", "lobby", "startingPlayer", "placement", "draw"],
};

export function structuredPhaseFor(phase: Phase): StructuredPhase {
  switch (phase) {
    case "lobby": return { area: "lobby", step: "ready", phase: phase };
    case "startingPlayer": return { area: "setup", step: "starting-player", phase: phase };
    case "placement": return { area: "setup", step: "core-placement", phase: phase };
    case "draw": return { area: "setup", step: "draw", phase: phase };
    case "energize": return { area: "setup", step: "energize", phase: phase };
    case "selection": return { area: "roll", step: "selection", phase: phase };
    case "preRoll": return { area: "roll", step: "pre-roll-priority", phase: phase };
    case "target": return { area: "roll", step: "targeting-and-rolling", phase: phase };
    case "reroll": return { area: "roll", step: "reroll", phase: phase };
    case "power": return { area: "brawl", step: "power", phase: phase };
    case "victor": return { area: "brawl", step: "victor", phase: phase };
    case "damage": return { area: "brawl", step: "damage", phase: phase };
    case "postDamage": return { area: "brawl", step: "post-damage", phase: phase };
    case "retract": return { area: "brawl", step: "retract", phase: phase };
    case "endPlay": return { area: "end", step: "play", phase: phase };
    case "charge": return { area: "end", step: "charge", phase: phase };
    case "reset": return { area: "end", step: "reset", phase: phase };
    case "handLimit": return { area: "end", step: "hand-limit", phase: phase };
    case "result": return { area: "result", step: "match-result", phase: phase };
  }
}

export function assertCommandAllowedInPhase(state: MatchState, command: GameCommand) {
  const allowed = STRICT_COMMAND_PHASES[command.type];
  if (allowed && !allowed.includes(state.phase)) {
    throw new EngineCommandError(
      "COMMAND_NOT_ALLOWED_IN_PHASE",
      `${command.type} is not legal during ${state.phase}.`,
    );
  }
}

export function assertValidPhaseTransition(
  before: MatchState,
  after: MatchState,
  command: GameCommand,
) {
  if (command.type === "RESOLVE_DEADLINE") return;
  // Separate attacks suspend an effect instead of advancing the turn.
  const suspended = after.pendingEffectDamageResume;
  if (after.phase === "damage" && before.phase !== "damage" && suspended
    && !before.pendingEffectDamageResume && suspended.phase === before.phase
    && after.batch.some(effect => effect.id === suspended.sourceEffectId)) return;

  // Finishing separate damage restores the recorded phase, which need not
  // be a normal successor of the Damage Step.
  const resumed = before.pendingEffectDamageResume;
  if (before.phase === "damage" && resumed && !suspended
    && after.phase === resumed.phase
    && before.batch.some(effect => effect.id === resumed.sourceEffectId)) return;

  // A revealed Flip opens a response window without ending the attack.
  const flipResume = before.rules?.damageResume;
  if (before.phase === "postDamage" && after.phase === "damage"
    && flipResume?.previousPhase === "damage" && !after.rules?.damageResume
    && before.pendingLoser === flipResume.playerId
    && after.pendingLoser === flipResume.playerId
    && after.priority === flipResume.playerId && after.pendingDamage > 0
    && !after.pendingChoice
    && after.batch.every(effect => effect.id === after.pendingEffectDamageResume?.sourceEffectId)) return;

  if (TRANSITIONS[before.phase].includes(after.phase)) return;
  throw new EngineInvariantError(
    "INVALID_PHASE_TRANSITION",
    `Command ${command.type} attempted an invalid phase transition from ${before.phase} to ${after.phase}.`,
  );
}
