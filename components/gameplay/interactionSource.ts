import {useLayoutEffect,useRef} from "react";
import {readMatchStore,matchRuntimeGeneration} from "./matchStore";
import type {MatchState} from "../../lib/game";

export type InteractionFrame={match?:MatchState|null;playerId?:string};
export type InteractionSource={
  read:()=>InteractionFrame & {route:string};
  generation:()=>number;
};

export function useInteractionSource(match:InteractionFrame["match"],playerId:string|undefined,snapshot:boolean){
  const frame=useRef({route:"match" as const,match,playerId});
  useLayoutEffect(()=>{frame.current={route:"match",match,playerId};},[match,playerId]);
  return useRef<InteractionSource>(snapshot?{read:()=>frame.current,generation:():number=>0}:{read:readMatchStore,generation:matchRuntimeGeneration}).current;
}
