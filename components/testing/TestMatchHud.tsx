"use client";

import {useEffect,useState} from "react";
import type {CardChoices,MatchState} from "../../lib/game";
import type {GameCommand} from "../../lib/engine/types";
import {handDiscardRequirement,type HandActionMode} from "../gameplay/matchHudState";
import hudLayout from "../gameplay/PersistentGameplayHud.module.css";
import {LucideIcon} from "../design-system/LucideIcon";
import type {useCorePlacement} from "../gameplay/useCorePlacement";
import {matchEndView} from "../../lib/match-result-navigation";
import {MatchEndWindow} from "../gameplay/MatchEndWindow";
import {MatchControls} from "../gameplay/MatchControls";
import {useBoardChoiceHud} from "../gameplay/boardChoiceHud";
import {apiActionToCommand} from "../../lib/engine/commands";

export type TestHudInput={
  locked:boolean;
  selectedCardId:string;
  onSelectedCardChange:(cardId:string)=>void;
  onCommand:(command:GameCommand)=>Promise<void>;
  onOpenActions:()=>void;
  onOpenTimeline:()=>void;
};

export function TestMatchHud({match,playerId,clock,portalRoot,input,placement}:{
  match:MatchState;playerId?:string;clock:number;portalRoot:HTMLElement|null;input:TestHudInput;placement:ReturnType<typeof useCorePlacement>|null;
}){
  const [dismissed,setDismissed]=useState("");
  const local=playerId??match.players[0]?.id;
  const result=matchEndView(match,local,match.players.find(player=>player.id!==local)?.id);
  const [handMode,setHandMode]=useState<HandActionMode>(null);
  const [discardCards,setDiscardCards]=useState<string[]>([]);
  const [characterId,setCharacterId]=useState("");
  useEffect(()=>{
    setHandMode(null);setDiscardCards([]);setCharacterId("");input.onSelectedCardChange("");
  // Reset only on a new rules window, not on selection changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[match.id,match.gameNumber,match.phase,match.pendingChoice?.id,playerId]);
  const [dragActive,setDragActive]=useState(false);
  const [dragError,setDragError]=useState("");
  const boardChoice=useBoardChoiceHud();
  const setup=Boolean(placement)||match.phase==="startingPlayer";
  const command=(candidate:GameCommand)=>input.locked?Promise.reject(Error("The test is busy.")):input.onCommand(candidate);
  const play=(cardId:string,choices:CardChoices)=>command({type:"PREPARE_CARD_PLAY",cardId,choices});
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
    setCharacterId("");
    setDiscardCards(previous=>previous.includes(cardId)?previous.filter(id=>id!==cardId):previous.length<requirement.maximum?[...previous,cardId]:previous);
    input.onSelectedCardChange("");
  };
  return <>
    <MatchControls
        corePlacement={placement} setupLocked={setup}
        clock={clock} commandPending={input.locked} hideHand={setup} handLocked={input.locked||setup}
        onCharacterSelectionChange={id=>{setCharacterId(id);input.onSelectedCardChange("");}}
        onClearSelections={clear}
        onCardSelect={id=>{setCharacterId("");input.onSelectedCardChange(input.selectedCardId===id?"":id);}}
        onDiscardCardSelect={toggleDiscard}
        submit={(action,payload)=>command(apiActionToCommand(action,payload))}
        drag={{
          enabled:!input.locked&&!setup&&!boardChoice&&match.phase!=="result",
          onActiveChange:setDragActive,onError:setDragError,
        }}
        match={match} playerId={playerId} logicalClock={Math.max(clock,match.drawReadyAt??clock)} contextRoot={portalRoot}
        handMode={handMode} selectedHandCardId={input.selectedCardId} selectedDiscardCardIds={discardCards} selectedCharacterId={characterId}
        onHandModeChange={setHandMode} onSelectedHandCardChange={input.onSelectedCardChange}
        onSelectedDiscardCardsChange={setDiscardCards} onSelectedCharacterChange={setCharacterId}
        onDrawCard={()=>command({type:"DRAW_TURN_CARD"})}
        onFlipTieBreakCard={()=>command({type:"REVEAL_DAMAGE_FLIP"})}
        onActivateReroll={()=>command({type:"ACTIVATE_REROLL"})}
        onActivateFusion={(bakuganId,requirement)=>command({type:"ACTIVATE_FUSION",bakuganId,requirement})}
        onPlayCard={play}
        onEnergizeCard={cardId=>command({type:"ENERGIZE",cardId})}
        onDiscardCards={discard}
        onSkipEnergize={()=>command({type:"ENERGIZE"})}
        onPassTurn={()=>command({type:"PASS_PRIORITY"})}
        onFlipDamage={()=>command({type:"REVEAL_DAMAGE_FLIP"})}
        onPlayFlip={flip}
        onSkipFlip={()=>command({type:"PLAY_DAMAGE_FLIP",choices:{}})}
        onSelectCharacter={bakuganId=>command({type:"SELECT_BAKUGAN",bakuganId})}
        onExit={result?()=>setDismissed(""):input.onOpenActions}
        interactionLocked={input.locked||dragActive||setup}
        externalActionError={dragError}
      >
      <div className={hudLayout.utilityGroup} data-hud-region="upper" aria-label="Test match utilities">
        <button type="button" className={hudLayout.utilityButton} title="Advanced test actions" aria-label="Advanced test actions" disabled={input.locked} onClick={input.onOpenActions}><LucideIcon name="gamepad-2" size={22}/></button>
      </div>
      <div className={hudLayout.utilityGroup} data-hud-region="lower" aria-label="Test timeline controls">
        <button type="button" className={hudLayout.utilityButton} title="Test timeline" aria-label="Open test timeline" onClick={input.onOpenTimeline}><LucideIcon name="history" size={22}/></button>
      </div>
    </MatchControls>
    {result&&!input.locked&&dismissed!==result.key&&<MatchEndWindow
      view={result} busy={false} error="" continueLabel="Open test timeline"
      onClose={()=>setDismissed(result.key)}
      onContinue={()=>{setDismissed(result.key);input.onOpenTimeline();}}
    />}
  </>;
}
