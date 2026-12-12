import type {MatchState} from "../../../../lib/game";
import {turnProgressSnapshot} from "../../turnProgressState";
import {resolvePresentationTransition,type PresentationTransition,type ResolveOptions} from "./presentationEvents";

/** Scoped observation history is immutable. The provider commits one observation
 * per authoritative snapshot, not per renderer, animation frame or setting. */
export type PresentationObservation={
  readonly key:string;
  readonly match:MatchState|null;
  readonly viewer?:string;
  readonly mode:ResolveOptions["mode"];
  readonly seen:ReadonlySet<string>;
  readonly transition:PresentationTransition;
};

export function observePresentation(previous:PresentationObservation|null,match:MatchState|null,options:ResolveOptions):PresentationObservation{
  const viewer=options.viewerId??match?.players[0]?.id;
  const key=JSON.stringify([match?.id,match?.gameNumber,match?.version,viewer,options.mode]);
  if(previous?.key===key)return previous;
  const prior=previous&&previous.viewer===viewer&&previous.mode===options.mode?previous.match:null;
  const transition=resolvePresentationTransition(prior,match,{...options,viewerId:viewer});
  const sameScope=Boolean(prior&&match&&prior.id===match.id&&prior.gameNumber===match.gameNumber);
  const seen=new Set(sameScope?previous?.seen:[]);
  const progress=turnProgressSnapshot(match);
  const repeated=transition.events.some(event=>event.kind==="progression"&&seen.has(event.payload.transition.signature));
  if(progress){seen.add(progress.signature);if(seen.size>128)seen.delete(seen.values().next().value!);}
  // Stable descriptors prevent acknowledgement-only versions from restarting a
  // sequence. A gap is a new observation, not an instruction to animate.
  function stable<K extends "alternateWin"|"roll"|"coin"|"tieBreak"|"gameEnded">(kind:K):PresentationTransition[K]{
    return previous&&sameScope&&transition.continuity==="adjacent"&&transition[kind]?.id===previous.transition[kind]?.id?previous.transition[kind]:transition[kind];
  }
  return {key,match,viewer,mode:options.mode,seen,transition:{
    ...transition,alternateWin:stable("alternateWin"),roll:stable("roll"),coin:stable("coin"),tieBreak:stable("tieBreak"),gameEnded:stable("gameEnded"),
    progressionReset:transition.progressionReset||repeated,events:repeated?transition.events.filter(event=>event.kind!=="progression"):transition.events,
  }};
}
