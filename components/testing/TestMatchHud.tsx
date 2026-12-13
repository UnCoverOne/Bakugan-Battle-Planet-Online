"use client";

import {useEffect,useState} from "react";
import type {CardChoices,MatchState} from "../../lib/game";
import type {GameCommand} from "../../lib/engine/types";
import {handDiscardRequirement,type HandActionMode} from "../gameplay/matchHudState";
import {MatchHudLayer} from "../gameplay/MatchHudLayer";
import {CardHandLayer} from "../gameplay/CardHandLayer";
import {SelectionInteractionLayer} from "../gameplay/SelectionInteractionLayer";
import {TurnProgressTracker} from "../gameplay/TurnProgressTracker";
import hudLayout from "../gameplay/PersistentGameplayHud.module.css";
import {LucideIcon} from "../design-system/LucideIcon";
import {testActions} from "./testActions";

export type TestHudInput={
  locked:boolean;
  actor:"test-a"|"test-b";
  selectedCardId:string;
  onSelectedCardChange:(cardId:string)=>void;
  onCommand:(command:GameCommand)=>Promise<void>;
  onOpenActions:()=>void;
  onOpenTimeline:()=>void;
};

export function TestMatchHud({match,playerId,clock,portalRoot,input,placementActive=false}:{
  match:MatchState;playerId?:string;clock:number;portalRoot:HTMLElement|null;input:TestHudInput;placementActive?:boolean;
}){
  const [handMode,setHandMode]=useState<HandActionMode>(null);
  const [discardCards,setDiscardCards]=useState<string[]>([]);
  const [characterId,setCharacterId]=useState("");
  useEffect(()=>{
    setHandMode(null);setDiscardCards([]);setCharacterId("");input.onSelectedCardChange("");
  // Reset only on a new rules window, not on selection changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[match.id,match.gameNumber,match.phase,match.pendingChoice?.id,playerId]);
  const actions=testActions(structuredClone(match),input.actor,clock);
  const enabled=(command:GameCommand)=>actions.some(action=>JSON.stringify(action.command)===JSON.stringify(command));
  const command=(candidate:GameCommand)=>input.locked?Promise.reject(Error("The test is busy.")):input.onCommand(candidate);
  const available=(candidate:GameCommand)=>enabled(candidate)?command(candidate):Promise.reject(Error("This action is not available in the current test step."));
  const play=(cardId:string,choices:CardChoices)=>available({type:"PREPARE_CARD_PLAY",cardId,choices});
  const discard=(ids:string[])=>{
    const requirement=handDiscardRequirement(match,playerId);
    if(!requirement) return Promise.reject(Error("No discard decision is pending."));
    if(requirement.source==="hand-limit")return command({type:"DISCARD_TO_HAND_LIMIT",cardIds:ids});
    return command({type:"SUBMIT_CARD_CHOICE",choices:requirement.source==="energize-choice"?{handCardIds:ids}:{discardCardIds:ids}});
  };
  const flip=(cardId:string,choices:CardChoices)=>command({type:"PLAY_DAMAGE_FLIP",cardId,choices});
  const clear=()=>{setCharacterId("");input.onSelectedCardChange("");setDiscardCards([]);};
  const toggleDiscard=(cardId:string)=>{
    const requirement=handDiscardRequirement(match,playerId);
    if(!requirement?.optionIds.includes(cardId))return;
    setDiscardCards(previous=>previous.includes(cardId)?previous.filter(id=>id!==cardId):previous.length<requirement.maximum?[...previous,cardId]:previous);
    input.onSelectedCardChange("");
  };
  return <>
    {!input.locked&&<SelectionInteractionLayer match={match} playerId={playerId} selectedCharacterId={characterId} onCharacterSelectionChange={id=>{setCharacterId(id);input.onSelectedCardChange("");}} onClearSelections={clear}/>}
    <div className={hudLayout.layout} data-persistent-gameplay-hud="true" data-test-hud="true">
      <TurnProgressTracker match={match} clock={clock}/>
      <MatchHudLayer
        match={match} playerId={playerId} logicalClock={Math.max(clock,match.drawReadyAt??clock)} contextRoot={portalRoot}
        handMode={handMode} selectedHandCardId={input.selectedCardId} selectedDiscardCardIds={discardCards} selectedCharacterId={characterId}
        onHandModeChange={setHandMode} onSelectedHandCardChange={input.onSelectedCardChange}
        onSelectedDiscardCardsChange={setDiscardCards} onSelectedCharacterChange={setCharacterId}
        onDrawCard={()=>available({type:"DRAW_TURN_CARD"})}
        onFlipTieBreakCard={()=>available({type:"REVEAL_DAMAGE_FLIP"})}
        onActivateReroll={()=>available({type:"ACTIVATE_REROLL"})}
        onActivateFusion={(bakuganId,requirement)=>available({type:"ACTIVATE_FUSION",bakuganId,requirement})}
        onPlayCard={play}
        onEnergizeCard={cardId=>available({type:"ENERGIZE",cardId})}
        onDiscardCards={discard}
        onSkipEnergize={()=>available({type:"ENERGIZE"})}
        onPassTurn={()=>available({type:"PASS_PRIORITY"})}
        onFlipDamage={()=>available({type:"REVEAL_DAMAGE_FLIP"})}
        onPlayFlip={flip}
        onSkipFlip={()=>command({type:"PLAY_DAMAGE_FLIP",choices:{}})}
        onSelectCharacter={bakuganId=>available({type:"SELECT_BAKUGAN",bakuganId})}
        onExit={input.onOpenActions}
        interactionLocked={input.locked}
        externalActionError=""
      />
      <div className={hudLayout.utilityGroup} data-hud-region="upper" aria-label="Test match utilities">
        <button type="button" className={hudLayout.utilityButton} title="Advanced test actions" aria-label="Advanced test actions" disabled={input.locked} onClick={input.onOpenActions}><LucideIcon name="gamepad-2" size={22}/></button>
      </div>
      <div className={hudLayout.utilityGroup} data-hud-region="lower" aria-label="Test timeline controls">
        <button type="button" className={hudLayout.utilityButton} title="Test timeline" aria-label="Open test timeline" onClick={input.onOpenTimeline}><LucideIcon name="history" size={22}/></button>
      </div>
    </div>
    {match.phase!=="startingPlayer"&&!placementActive&&<CardHandLayer match={match} playerId={playerId} actionMode={handMode} revealOpponentCards allowSnapshotSelection selectedCardId={input.selectedCardId} selectedDiscardCardIds={discardCards} interactionLocked={input.locked} onCardSelect={id=>input.onSelectedCardChange(input.selectedCardId===id?"":id)} onDiscardCardSelect={toggleDiscard}/>}
  </>;
}
