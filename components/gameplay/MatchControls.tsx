"use client";

import {useGameplayViewport} from "./useGameplayViewport";
import {type ComponentProps,type ReactNode} from "react";
import {handDropActions,handDragIdentityIsCurrent,sameHandDropAction,type HandDragIdentity,type HandDropAction} from "./cardDragState";
import {CardDragInteractionLayer} from "./CardDragInteractionLayer";
import {CardHandLayer} from "./CardHandLayer";
import {CardPreviewLayer} from "./CardPreviewLayer";
import {DecisionSessionLayer} from "./DecisionSessionLayer";
import {DeckInspectionLayer} from "./DeckInspectionLayer";
import {EnergyAffordabilityLayer} from "./EnergyAffordabilityLayer";
import {MatchHudLayer} from "./MatchHudLayer";
import {SelectionInteractionLayer} from "./SelectionInteractionLayer";
import {TurnProgressTracker} from "./TurnProgressTracker";
import hudLayout from "./PersistentGameplayHud.module.css";
import type {DecisionCommand} from "./decisionSessionState";
import {useReducedMotion} from "../application/useReducedMotion";
import {useInteractionSource} from "./interactionSource";

type Props=ComponentProps<typeof MatchHudLayer>&{
  children:ReactNode;
  clock?:number;
  commandPending:boolean;
  hideHand:boolean;
  handLocked:boolean;
  onClearSelections:()=>void;
  onCardSelect:(id:string)=>void;
  onDiscardCardSelect:(id:string)=>void;
  onCharacterSelectionChange:(id:string)=>void;
  submit:DecisionCommand;
  drag:Omit<ComponentProps<typeof CardDragInteractionLayer>,"match"|"playerId"|"source"|"onDrop">&{blocked?:()=>boolean};
};

// Snapshot controls are remounted on seeks and perspective changes. Their
// callbacks must validate against the latest committed frame, never a live game.
export function MatchControls({children,clock,commandPending,hideHand,handLocked,onClearSelections,
  onCardSelect,onDiscardCardSelect,onCharacterSelectionChange,submit,drag,...hud}:Props){
  const {match,playerId,handMode,selectedHandCardId,selectedDiscardCardIds,selectedCharacterId}=hud;
  const viewport=useGameplayViewport();
  const reduced=useReducedMotion();
  const snapshot=clock!==undefined;
  const source=useInteractionSource(match,playerId,snapshot);
  const {onPlayCard:playHandCard,onDiscardCards:discardSelectedCards,onEnergizeCard:energizeHandCard}=hud;
  const dropHandCard=async(identity:HandDragIdentity,action:HandDropAction,generation:number)=>{
    const current=source.read();
    if(current.route!=="match"||generation!==source.generation()||!drag.enabled||drag.blocked?.()||
      !handDragIdentityIsCurrent(identity,current.match,current.playerId)||
      !handDropActions(current.match,current.playerId,identity.cardId).some(candidate=>sameHandDropAction(candidate,action))) {
      throw new Error("The card action is no longer available.");
    }
    if(action.kind==="play")await playHandCard(identity.cardId,{});
    else if(action.source==="choice")await discardSelectedCards([identity.cardId]);
    else await energizeHandCard(identity.cardId);
    if(generation===source.generation()){hud.onHandModeChange(null);onClearSelections();}
  };

  return <>
    {!handLocked&&<SelectionInteractionLayer match={match} playerId={playerId} selectedCharacterId={selectedCharacterId}
      onCharacterSelectionChange={onCharacterSelectionChange} onClearSelections={onClearSelections}/>}
    <div ref={viewport} className={hudLayout.layout} data-persistent-gameplay-hud="true"
      data-interface-motion={reduced?"reduced":"full"} data-test-hud={snapshot||undefined}>
      <TurnProgressTracker match={match} clock={clock}/>
      <MatchHudLayer {...hud}/>
      {children}
    </div>
    <DecisionSessionLayer source={source} match={match} playerId={playerId} submit={submit} commandPending={commandPending} interactionLocked={hud.interactionLocked}/>
    <DeckInspectionLayer source={source} match={match} playerId={playerId} submit={submit} commandPending={commandPending}/>
    <EnergyAffordabilityLayer match={match} playerId={playerId}/>
    {!hideHand&&<CardHandLayer match={match} playerId={playerId} actionMode={handMode} revealOpponentCards={snapshot}
      dragEnabled={drag.enabled} interactionLocked={handLocked} selectedCardId={selectedHandCardId}
      selectedDiscardCardIds={selectedDiscardCardIds} onCardSelect={onCardSelect} onDiscardCardSelect={onDiscardCardSelect}/>}
    <CardDragInteractionLayer enabled={drag.enabled} onActiveChange={drag.onActiveChange} onError={drag.onError} onDrop={dropHandCard} source={source} match={match} playerId={playerId}/>
    <CardPreviewLayer match={match} playerId={playerId}/>
  </>;
}
