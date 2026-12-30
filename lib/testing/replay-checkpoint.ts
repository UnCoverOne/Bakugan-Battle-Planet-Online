import { CURRENT_GAME_VERSION_PROFILE, type GameVersionProfile } from "../content/versions";
import type { CompactReplayCommand, ReplayFrame } from "../engine/replay-types";
import { replayStateHash } from "../engine/replay-state-hash";
import { assertStateWithinRuntimeLimits } from "../engine/limits";
import { ruleDefinitionForCard } from "../rules/catalogue";
import type { MatchState } from "../game";

import {type ReplayTestReference} from "./replay-reference";
export {validateReplayTestReference,type ReplayTestReference} from "./replay-reference";

export type ReplayTestCheckpoint = { match: MatchState; clock: number; fingerprint: string };
const MAX_CHECKPOINT_BYTES = 1_000_000;
const playablePhases: readonly MatchState["phase"][] = [
  "startingPlayer", "placement", "draw", "energize", "selection", "preRoll", "target", "reroll", "power",
  "victor", "damage", "postDamage", "retract", "endPlay", "charge", "reset", "handLimit",
];

export function assertReplayTestVersion(versions: GameVersionProfile) {
  if (Object.entries(CURRENT_GAME_VERSION_PROFILE).some(([key, version]) => key !== "applicationVersion" && versions?.[key as keyof GameVersionProfile] !== version)) {
    throw Error("This replay uses a different game version. Its battlefield can be viewed in Replay Theatre.");
  }
}

export function replayTestCheckpoint(
  frames: readonly ReplayFrame[],
  reference: ReplayTestReference,
  commands?: readonly CompactReplayCommand[],
): ReplayTestCheckpoint {
  const index = frames.findIndex((frame, i) => frame.state.version === reference.before
    && frames[i + 1]?.state.version === reference.after && frames[i + 1]?.commandType === reference.command);
  const frame = frames[index], next = frames[index + 1];
  if (!frame || !next || frame.label.startsWith("Recovered ") || next.label.startsWith("Recovered ")
    || frame.label.startsWith("Replay gap") || next.label.startsWith("Replay gap")) {
    throw Error("The selected replay command has no exact checkpoint in the retained data.");
  }
  if (commands && (
    commands.filter(command => command.t === next.at && command.c.type === next.commandType).length !== 1
    || frames.filter(candidate => candidate.at === next.at && candidate.commandType === next.commandType).length !== 1
  )) {
    throw Error("The selected replay transition cannot be matched to a recorded command.");
  }
  return validateReplayTestCheckpoint({ match: frame.state, clock: frame.at, fingerprint: replayStateHash(frame.state) }, reference);
}

export function validateReplayTestCheckpoint(value: ReplayTestCheckpoint | undefined, reference: ReplayTestReference): ReplayTestCheckpoint {
  const match = value?.match;
  if (!match || match.id !== reference.id || match.version !== reference.before
    || !playablePhases.includes(match.phase) || !Array.isArray(match.players) || match.players.length !== 2
    || new Set(match.players.map(player => player.id)).size !== 2 || match.players.some(player => !player.id || player.id === "system")
    || !Number.isSafeInteger(value.clock) || value.clock < 1_600_000_000_000 || value.clock >= 1_900_000_000_000
    || JSON.stringify(match).length > MAX_CHECKPOINT_BYTES || value.fingerprint !== replayStateHash(match)) {
    throw Error("The replay does not contain a complete playable checkpoint for this position.");
  }
  for (const player of match.players) {
    if (!Array.isArray(player.deckCards) || player.deck !== player.deckCards.length || player.bakugan.length !== 3 || player.cores.length !== 6) {
      throw Error("Private deck order or battlefield data is missing from this replay.");
    }
    const cards = [...player.deckCards, ...player.hand, ...player.discard, ...player.heroes, ...player.energyZone,
      ...player.bakugan.flatMap(b => [b.character, ...(b.fusionCharacter ? [b.fusionCharacter] : []), ...b.evoStack, ...(b.bakuGear ?? [])])];
    if (cards.some(card => {
      if(!card?.id||card.testingDraft)return true;
      try{ruleDefinitionForCard(card);return false;}catch{return true;}
    })) {
      throw Error("This replay contains a printing whose rules are unavailable in this build.");
    }
  }
  assertStateWithinRuntimeLimits(match);
  return value;
}
