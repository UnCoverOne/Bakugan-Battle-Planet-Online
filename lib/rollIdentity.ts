import type {MatchState,RollOutcome} from "./game";

/** Stable public identity for a resolved roll; independent of visual timing. */
export function rollResultSignature(
  match: MatchState | null | undefined,
) {
  if (!match || !match.players.length) return "";
  const outcomes = match.players
    .map((player) => match.rolls[player.id])
    .filter((roll): roll is RollOutcome => Boolean(roll));
  if (outcomes.length !== match.players.length) return "";
  return `${match.gameNumber}:${match.turn}:reroll-${match.rerollSequence ?? 0}:${outcomes
    .map((roll) => `${roll.playerId}:${roll.simulationProfileId ?? "legacy"}:${roll.attempt ?? 1}:${roll.rerollSequence ?? 0}:${roll.result}:${roll.accuracyRoll}:${roll.deviationRoll}:${roll.doubleRoll}:${roll.secondCoreRoll}:${roll.cores.join(",")}`)
    .join("|")}`;
}

/** Only confirmed versions in this browser may be treated as transient roll evidence. */
export type RollWitness={matchId:string;gameNumber:number;version:number;signature:string};
