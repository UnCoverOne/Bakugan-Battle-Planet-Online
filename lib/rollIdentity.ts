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

/** Bounded, locally witnessed roll history; gaps cannot establish a fresh roll.
 * The current authoritative snapshot supplies all visual details separately. */
export function observeRollWitnesses(previous:MatchState,current:MatchState,existing:readonly RollWitness[]):RollWitness[]{
  if(previous.id!==current.id||previous.gameNumber!==current.gameNumber)return [];
  const signature=rollResultSignature(current);
  if(!signature||signature===rollResultSignature(previous)||current.version!==previous.version+1)return [...existing];
  if(existing.some(witness=>witness.matchId===current.id&&witness.gameNumber===current.gameNumber&&witness.signature===signature))return [...existing];
  return [...existing,{matchId:current.id,gameNumber:current.gameNumber,version:current.version,signature}].slice(-8);
}
