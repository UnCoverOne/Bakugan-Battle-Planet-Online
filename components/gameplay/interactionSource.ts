import {useLayoutEffect,useRef} from "react";
import {readMatchStore,matchRuntimeGeneration} from "./matchStore";
import type {MatchState} from "../../lib/game";

export type InteractionFrame={match?:MatchState|null;playerId?:string};
export type InteractionSource={
  read:()=>InteractionFrame & {route:string};
  generation:()=>number;
};

export function useInteractionSource(match:InteractionFrame["match"],playerId:string|undefined,snapshot:boolean){
  const frame=useRef<InteractionFrame & {route:string}>({route:"match",match,playerId});
  const generation=useRef(0);
  const scope=JSON.stringify([match?.id,match?.gameNumber,playerId,snapshot]);
  useLayoutEffect(()=>{frame.current={route:"match",match,playerId};},[match,playerId,scope]);
  // Nonlinear seeks and perspective changes remount snapshot controls. An
  // in-flight callback from that mount must not operate on a retired frame.
  useLayoutEffect(()=>{
    const activeGeneration=++generation.current;
    return()=>{generation.current=activeGeneration+1;frame.current={route:"inactive"};};
  },[scope]);
  return useRef<InteractionSource>(snapshot?{read:()=>frame.current,generation:()=>generation.current}:{read:readMatchStore,generation:matchRuntimeGeneration}).current;
}
