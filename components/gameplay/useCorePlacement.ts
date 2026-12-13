"use client";
import {useLayoutEffect,useRef,useState} from "react";
import type {MatchState} from "../../lib/game";
import {useInteractionSource} from "./interactionSource";
import {placementCanSubmit,placementPrompt,placementSlots,placementView,type PlacementItem} from "./corePlacementState";

export type CoreRect={left:number;top:number;width:number;height:number};
export type PlacementOrigin={scope:string;version:number;itemKey:string;cell:string;rect:CoreRect;dragged:boolean};
export function useCorePlacement(match:MatchState|null,playerId?:string,options:{enabled:boolean;snapshot?:boolean;readOnly?:boolean;submit?:(coreId:string,cell:string)=>Promise<void>}={enabled:true}){
  const frames=useInteractionSource(match,playerId,Boolean(options.snapshot));
  const view=placementView(match,playerId);
  const [selection,setSelection]=useState<{scope:string;version:number;key:string}|null>(null);
  const [hoverCell,setHoverCell]=useState("");
  const [pointerActive,setPointerActive]=useState(false);
  const [failure,setFailure]=useState<{scope:string;version:number;message:string}|null>(null);
  const [busy,setBusy]=useState(false);
  const inFlight=useRef(false),origin=useRef<PlacementOrigin|null>(null);
  const ledger=useRef<{scope:string;keys:string[]}>({scope:"",keys:[]});
  if(view&&match){
    const previous=ledger.current.scope===view.scope?ledger.current.keys:[];
    ledger.current={scope:view.scope,keys:placementSlots(previous,view,match)};
  }else ledger.current={scope:"",keys:[]};
  const slots=ledger.current.keys;
  const error=failure&&view&&match&&failure.scope===view.scope&&failure.version===match.version?failure.message:"";
  const selectedId=selection&&view&&match&&selection.scope===view.scope&&selection.version===match.version&&view.mine&&view.items.some(i=>i.key===selection.key)?selection.key:"";
  const canPlace=Boolean(view?.mine&&options.enabled&&!options.readOnly&&!busy&&view.items.length&&view.legalCells.length);
  const current=useRef({match,view,options,canPlace});current.current={match,view,options,canPlace};
  useLayoutEffect(()=>{setSelection(null);setHoverCell("");setPointerActive(false);},[view?.scope,match?.version]);
  useLayoutEffect(()=>{if(!options.enabled){setSelection(null);setHoverCell("");setPointerActive(false);}},[options.enabled]);
  const cancel=()=>{setSelection(null);setHoverCell("");setPointerActive(false);};
  const choose=(key:string,toggle=true)=>{
    if(!canPlace||!view||!match||!view.items.some(item=>item.key===key))return;
    setFailure(null);setSelection({scope:view.scope,version:match.version,key:toggle&&selectedId===key?"":key});setHoverCell("");
  };
  const place=async(key:string,cell:string,rect?:CoreRect)=>{
    const snapshot=current.current;
    const source=snapshot.view?.items.find(i=>i.key===key);
    if(inFlight.current||!snapshot.canPlace||!source||!snapshot.match||!snapshot.view||!snapshot.options.submit||!placementCanSubmit(snapshot.view,key,cell))return false;
    const live=frames.read(),generation=frames.generation();
    const actual=placementView(live.match,live.playerId);
    if(live.route!=="match"||live.match?.version!==snapshot.match.version||actual?.scope!==snapshot.view.scope||!placementCanSubmit(actual,key,cell))return false;
    const startScope=snapshot.view.scope,startVersion=snapshot.match.version;
    inFlight.current=true;setBusy(true);setFailure(null);setHoverCell("");
    const token=Array.from(document.querySelectorAll<HTMLElement>("[data-placement-core-id]")).find(element=>element.dataset.placementCoreId===key&&element.closest("[data-core-placement-rail]")?.getAttribute("data-placement-viewer")===snapshot.view?.actorId);
    const sourceRect=rect??token?.getBoundingClientRect();
    origin.current=sourceRect?{scope:startScope,version:startVersion,itemKey:key,cell,dragged:Boolean(rect),rect:{left:sourceRect.left,top:sourceRect.top,width:sourceRect.width,height:sourceRect.height}}:null;
    try{
      await snapshot.options.submit(source.core.id,cell);
      return true;
    }catch(cause){
      if(origin.current?.scope===startScope&&origin.current.version===startVersion)origin.current=null;
      const latest=frames.read();
      if(generation===frames.generation()&&placementView(latest.match,latest.playerId)?.scope===startScope){
        setFailure({scope:startScope,version:latest.match!.version,message:cause instanceof Error?cause.message:"The BakuCore could not be placed."});
      }
      return false;
    }finally{inFlight.current=false;setBusy(false);}
  };
  const items=new Map<string,PlacementItem>((view?.items??[]).map(item=>[item.key,item]));
  return {view,slots,items,selectedId,hoverCell,setHoverCell,pointerActive,setPointerActive,canPlace,busy,error,
    choose,cancel,place,origin,prompt:view&&match?placementPrompt(view,match,selectedId,busy):"",readOnly:Boolean(options.readOnly)};
}
export type CorePlacementController=ReturnType<typeof useCorePlacement>;
