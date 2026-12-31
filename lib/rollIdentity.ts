import type {PublicGameEvent} from "./engine/projection";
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

/** A projected engine receipt can establish a resolution even when transport
 * coalesces intermediate snapshots. Never interpret a historical baseline as a roll. */
export function rollResolutionVersion(previous:MatchState,current:MatchState,events:readonly PublicGameEvent[]):number|null{
  const signature=rollResultSignature(current);
  if(previous.id!==current.id||previous.gameNumber!==current.gameNumber||current.version<=previous.version||!signature||signature===rollResultSignature(previous))return null;
  if(current.version===previous.version+1)return current.version;
  for(const event of events){
    const p=event.payload,version=p.newVersion;
    if(event.gameId===current.id&&event.type==="COMMAND_COMPLETED"&&p.rollSignature===signature&&p.rollGameNumber===current.gameNumber&&typeof version==="number"&&Number.isInteger(version)&&version>previous.version&&version<=current.version)return version;
  }
  // An already observed, unresolved roll decision is also direct evidence.
  // This covers polling snapshots delivered before their command receipts.
  if(previous.turn===current.turn&&["target","reroll"].includes(previous.phase))return current.version;
  return null;
}

/** Bounded, locally witnessed roll history; unrelated gaps cannot establish a fresh roll.
 * The current authoritative snapshot supplies all visual details separately. */
export function observeRollWitnesses(previous:MatchState,current:MatchState,existing:readonly RollWitness[],events:readonly PublicGameEvent[]=[]):RollWitness[]{
  if(previous.id!==current.id||previous.gameNumber!==current.gameNumber)return [];
  const signature=rollResultSignature(current);
  const version=rollResolutionVersion(previous,current,events);
  if(version===null)return [...existing];
  if(existing.some(witness=>witness.matchId===current.id&&witness.gameNumber===current.gameNumber&&witness.signature===signature))return [...existing];
  return [...existing,{matchId:current.id,gameNumber:current.gameNumber,version,signature}].slice(-8);
}
