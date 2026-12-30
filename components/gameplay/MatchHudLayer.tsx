"use client";
import {combatants} from "../../lib/combatants";
import { aiPlayerName, isTrainingBot } from "../../lib/ai-identity";
import { AiOpponentAvatar } from "../profile/AiOpponentAvatar";
import {OriginalImage} from "../media/OriginalImage";

import { createPortal } from "react-dom";
import { ProfileAvatar } from "../profile/ProfileAvatar";
import { useHudProfiles } from "./useHudProfiles";
import { useAppFields } from "../application/AppProvider";
import { PhaseTransitionStepIcon } from "./PhaseTransitionStepIcon";
import { useEffect, useState } from "react";
import {useGameplayShortcuts,useShortcutPreferences,useShortcutUiVisible} from "./useGameplayShortcuts";
import { fusionActivationRequirements, type CardChoices, type MatchState, type PlayerState } from "../../lib/game";
import {isCompletedSeriesResult} from "../../lib/match-result-navigation";
import { drawStepIsPending } from "../../lib/turnStart";
import {
  compactMatchHudSlots,
  handDiscardRequirement,
  handChoiceActionLabel,
  handCardIsActionable,
  matchRoundTarget,
  playableHandCards,
  resolvedHandActionMode,
  resolveHudPlayers,
  visibleMatchHudActions,
  type HandActionMode,
  type MatchHudActionKey,
} from "./matchHudState";
import { characterSelectionCanConfirm, playerActionTooltip, fusionSelectableCharacterBakugan } from "./selectionState";
import { useBoardChoiceHud } from "./boardChoiceHud";
import {decisionWaiting} from "./decisionSessionState";
import {useBakuCorePresentation} from "./BakuCorePresentation";
import {CardToken} from "../cards/CardToken";
import {damageView} from "./damagePresentationState";
import {tieBreakPrompt} from "./tieBreakPresentationState";
import styles from "./MatchHudLayer.module.css";
import {placementMode,placementRemaining} from "./corePlacementState";
import type {CorePlacementController} from "./useCorePlacement";


type MatchActionHandler = () => void | Promise<void>;
type PlayCardHandler = (cardId: string, choices: CardChoices) => void | Promise<void>;
type EnergizeCardHandler = (cardId: string) => void | Promise<void>;
type SelectCharacterHandler = (bakuganId: string) => void | Promise<void>;
type ActivateFusionHandler = (bakuganId: string, requirementId: string) => void | Promise<void>;
type DiscardCardsHandler = (cardIds: string[]) => void | Promise<void>;

function PlayerStatusHud({match,player,position,avatar,rank}: {match:MatchState;player:PlayerState;position:"player"|"opponent";avatar?:string;rank?:string|null}) {
  const name=aiPlayerName(player);
  const hasPriority=match.priority===player.id;
  const target=matchRoundTarget(match);
  const wins=match.series[player.id]??0;
  return <section className={styles.playerHud} data-hud-region={position} data-target-player-id={player.id} data-priority={hasPriority}
    aria-label={`${position==="player"?"Your":"Opponent"} player details: ${name}${hasPriority?", has priority":""}`}>
    {isTrainingBot(player.id)?<AiOpponentAvatar className={styles.avatar}/>:<ProfileAvatar profile={{name,avatar}} className={styles.avatar}/>}
    <div className={styles.playerCopy}><strong title={name}>{name}</strong><span data-disconnected={!player.connected}>{player.connected?(placementMode(match)?placementRemaining(match,player.id)+" Cores "+(match.phase==="retract"?"to return":"remaining"):(rank??"")):"RECONNECTING"}</span></div>
    <div className={styles.roundWins} aria-label={match.format==="bo3"?`${wins} of ${target} games won`:undefined}>
      {match.format==="bo3"&&Array.from({length:target},(_,index)=><span key={index} data-won={index<wins} aria-hidden="true"/>)}
    </div>
    <svg className={styles.priorityIcon} viewBox="0 0 100 86.6" data-active={hasPriority} role="img" aria-label={hasPriority?"Has priority":"Does not have priority"}>
      <polygon points="26,2 74,2 98,43.3 74,84.6 26,84.6 2,43.3" className={styles.priorityCore}/><path d="M50 22 63 43.3 50 64.6 37 43.3Z" className={styles.priorityMark}/>
    </svg>
  </section>;
}

function ActionButton({
  action,
  label,
  active = false,
  busy,
  disabled = false,
  onClick,
  shortcut,
}: {
  action: string;
  label: string;
  active?: boolean;
  busy: boolean;
  disabled?: boolean;
  onClick: () => void;
  shortcut?:string;
}) {
  const {enabled,hints}=useShortcutPreferences();
  const shortcutUiVisible=useShortcutUiVisible();
  return (
    <button
      type="button"
      className={styles.actionButton}
      data-action={action}
      data-game-shortcut={shortcut}
      aria-keyshortcuts={enabled&&shortcut?(shortcut===" "?"Space":shortcut==="escape"?"Escape":shortcut==="enter"?"Enter":shortcut.toUpperCase()):undefined}
      data-active={active ? "true" : "false"}
      disabled={busy || disabled}
      onClick={onClick}
    >
      <span key={action} data-action-label>{label}</span>{shortcutUiVisible&&enabled&&hints&&shortcut&&<kbd aria-hidden="true" style={{position:"absolute",insetInlineEnd:4,top:"calc(50% - var(--hud-action-face-height, 44px) / 2 + 2px)",fontSize:"0.7em",lineHeight:1,opacity:0.65,whiteSpace:"nowrap",pointerEvents:"none"}}>{shortcut===" "?"Space":shortcut==="escape"?"Esc":shortcut==="enter"?"Enter":shortcut.toUpperCase()}</kbd>}
    </button>
  );
}

export function MatchHudLayer({
  match,
  playerId,
  handMode,
  selectedHandCardId,
  selectedDiscardCardIds,
  selectedCharacterId,
  onHandModeChange,
  onSelectedHandCardChange,
  onSelectedDiscardCardsChange,
  onSelectedCharacterChange,
  onDrawCard,
  onFlipTieBreakCard,
  onActivateReroll,
  onActivateFusion,
  onPlayCard,
  onEnergizeCard,
  onDiscardCards,
  onSkipEnergize,
  onPassTurn,
  onFlipDamage,
  onPlayFlip,
  onSkipFlip,
  onSelectCharacter,
  onExit,resultReady=true,interactionLocked=false,submissionPending=false,externalActionError="",corePlacement=null,setupLocked=false,tieBreakPending=false,logicalClock,contextRoot,
}: {
  match: MatchState | null;
  playerId?: string;
  handMode: HandActionMode;
  selectedHandCardId: string;
  selectedDiscardCardIds: string[];
  selectedCharacterId: string;
  onHandModeChange: (mode: HandActionMode) => void;
  onSelectedHandCardChange: (cardId: string) => void;
  onSelectedDiscardCardsChange: (cardIds: string[]) => void;
  onSelectedCharacterChange: (bakuganId: string) => void;
  onDrawCard: MatchActionHandler;
  onFlipTieBreakCard: MatchActionHandler;
  onActivateReroll: MatchActionHandler;
  onActivateFusion: ActivateFusionHandler;
  onPlayCard: PlayCardHandler;
  onEnergizeCard: EnergizeCardHandler;
  onDiscardCards: DiscardCardsHandler;
  onSkipEnergize: MatchActionHandler;
  onPassTurn: MatchActionHandler;
  onFlipDamage: MatchActionHandler;
  onPlayFlip: PlayCardHandler;
  onSkipFlip: MatchActionHandler;
  onSelectCharacter: SelectCharacterHandler;
  onExit: MatchActionHandler;
  resultReady?:boolean;
  interactionLocked?:boolean;
  submissionPending?:boolean;
  tieBreakPending?:boolean;
  externalActionError?:string;
  corePlacement?:CorePlacementController|null;
  setupLocked?:boolean;
  logicalClock?:number;
  contextRoot?:HTMLElement|null;
}) {
  const { profile } = useAppFields(["profile"]);
  const hudProfiles=useHudProfiles(match?.id);
  const [mounted,setMounted]=useState(false);
  useEffect(()=>{setMounted(true);},[]);
  const [abilityZones, setAbilityZones] = useState<HTMLElement[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [fusionRequirementId, setFusionRequirementId] = useState("");
  const boardChoice = useBoardChoiceHud();
  const {rollPresentationPending}=useBakuCorePresentation();
  const { player, opponent } = resolveHudPlayers(match, playerId);
  const drawPending = drawStepIsPending(match);
  useGameplayShortcuts(Boolean(match&&playerId&&player?.id===playerId&&match.phase!=="result"&&!interactionLocked&&!submissionPending&&!busy&&!rollPresentationPending));

  useEffect(() => {
    setError("");
    setFusionRequirementId("");
  }, [match?.phase, match?.version, selectedHandCardId]);

  useEffect(() => {
    if (!drawPending) return;
    const update = () => setNow(Date.now());
    update();
    const interval = window.setInterval(update, 250);
    return () => window.clearInterval(interval);
  }, [drawPending]);

  useEffect(() => {
    setAbilityZones(Array.from(document.querySelectorAll<HTMLElement>('[data-zone-kind="character-card"][data-zone-owner="player"]')));
  }, [match?.id, match?.version, player?.id]);
  if (!match || !player || !opponent) return null;

  const effectiveHandMode = resolvedHandActionMode(match, player.id, handMode);
  const playable = playableHandCards(match, player.id);
  const selectedCard = player.hand.find((card) => card.id === selectedHandCardId);
  const discardRequirement = handDiscardRequirement(match, player.id);
  const optionalHandEnergize = discardRequirement?.source === "energize-choice";
  const baseActions = visibleMatchHudActions({
    match,
    playerId: player.id,
    mode: effectiveHandMode,
    selectedCardId: selectedHandCardId,
    selectedCharacterId,
    selectionPending: false,
    now:logicalClock??now,
  });
  const characterSelectionReady = characterSelectionCanConfirm(
    match,
    player.id,
    selectedCharacterId,
  );
  const actions = {
    ...baseActions,
    select: baseActions.select || characterSelectionReady,
  };
  const activeBoardChoice = !setupLocked&&!rollPresentationPending&&match.phase!=="result"&&boardChoice
    && boardChoice.matchId === match.id
    && boardChoice.playerId === player.id
    ? boardChoice
    : null;
  const actionSlots = setupLocked ? [corePlacement?.selectedId&&!corePlacement.busy?"cancel-placement" as const:null,null] : rollPresentationPending ? [null,null] : match.phase==="result" ? [null,"exit" as const] : activeBoardChoice
    ? [activeBoardChoice.secondary ? "secondary-choice" as const : activeBoardChoice.canCancel ? "cancel-choice" as const : null, "confirm-choice" as const]
    : optionalHandEnergize ? ["skip-energize" as const, "discard" as const] : discardRequirement ? ["clear-discard" as const,"discard" as const] : match.pendingChoice||match.triggerOrders.some(r=>!r.orderedIds)?[null,null]:compactMatchHudSlots(actions);
  const shortcutFor=(action:string)=>{
    if(interactionLocked||submissionPending||busy||rollPresentationPending)return undefined;
    switch(action){
      case "draw-card":case "flip-damage":case "flip-tie-break":return "d";
      case "play-card":return "q";case "energize-card":return "e";
      case "pass-turn":return match.pendingEffectPlay?"s":" ";
      case "skip-energize":case "skip-flip":return "s";
      case "select":case "discard":return "enter";
      case "confirm-choice":return activeBoardChoice?.presentation!=="binary"?"enter":undefined;
      case "cancel-placement":case "clear-discard":case "cancel-choice":return "escape";
      default:return undefined;
    }
  };
  const displayedError = match.phase==="result"?"":setupLocked?(corePlacement?.error??""):activeBoardChoice?.error || error || externalActionError;
  const fusionRequirements = fusionActivationRequirements(match, player.id, selectedCharacterId)
    .filter((requirement) => requirement.legal);
  const selectedFusionRequirement = fusionRequirements.find((requirement) => requirement.id === fusionRequirementId)
    ?? fusionRequirements[0];
  const run = async (handler: MatchActionHandler) => {
    if (busy||interactionLocked) return;
    setBusy(true);
    setError("");
    try {
      await handler();
      onHandModeChange(null);
      onSelectedHandCardChange("");
      onSelectedDiscardCardsChange([]);
      onSelectedCharacterChange("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The action could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  const playSelectedCard = () => {
    const card = selectedCard && playable.some((candidate) => candidate.id === selectedCard.id)
      ? selectedCard
      : null;
    if (!card) {
      setError("Select a highlighted card from your hand, then press Play Card.");
      return;
    }

    // The authoritative choice queue owns every required selection. Preparing
    // the play does not spend Energy or move the card until all choosers lock
    // valid answers.
    void run(() => onPlayCard(card.id, {}));
  };

  const energizeSelectedCard = () => {
    if (handMode !== "energize") onHandModeChange("energize");
    if (!selectedCard || !handCardIsActionable(match, player.id, selectedCard, "energize")) {
      setError("Choose a highlighted card from your hand, then press Energize Card.");
      return;
    }
    void run(() => onEnergizeCard(selectedCard.id));
  };

  const discardSelectedCards = () => {
    if (!discardRequirement) return;
    const legalIds = selectedDiscardCardIds.filter((id) => discardRequirement.optionIds.includes(id));
    if (legalIds.length < discardRequirement.minimum || legalIds.length > discardRequirement.maximum) {
      const expected = discardRequirement.minimum === discardRequirement.maximum
        ? `exactly ${discardRequirement.minimum}`
        : `${discardRequirement.minimum}–${discardRequirement.maximum}`;
      setError(`Select ${expected} card${discardRequirement.maximum === 1 ? "" : "s"} from your hand, then press ${optionalHandEnergize ? "Energize" : "Discard"}.`);
      return;
    }
    void run(() => onDiscardCards(legalIds));
  };

  const confirmSelection = () => {
    if (characterSelectionReady) {
      void run(() => onSelectCharacter(selectedCharacterId));
      return;
    }

  };

  const activateSelectedFusion = () => {
    if (!selectedCharacterId || !selectedFusionRequirement) {
      setError("Select an eligible Fusion Bakugan first.");
      return;
    }
    void run(() => onActivateFusion(selectedCharacterId, selectedFusionRequirement.id));
  };

  const damage=damageView(match,player.id);
  const playRevealedFlip=()=>{
    if(!match.revealedFlip||!damage?.canPlay)return;
    void run(()=>onPlayFlip(match.revealedFlip!.id,{}));
  };

  const actionConfig: Record<MatchHudActionKey, {
    label: string;
    active: boolean;
    onClick: () => void;
  }> = {
    exit: {
      label: "View Result",
      active: resultReady,
      onClick: () => void onExit(),
    },
    "draw-card": {
      label: "Draw",
      active: false,
      onClick: () => void run(onDrawCard),
    },
    "flip-damage": {label:"Flip Card",active:true,onClick:()=>void run(onFlipDamage)},
    "flip-tie-break": {
      label: "Flip Card",
      active: true,
      onClick: () => void run(onFlipTieBreakCard),
    },
    "activate-reroll": {
      label: "Reroll",
      active: true,
      onClick: () => void run(onActivateReroll),
    },
    fuse: {
      label: "Fuse",
      active: Boolean(selectedFusionRequirement),
      onClick: activateSelectedFusion,
    },
    discard: {
      label: handChoiceActionLabel(discardRequirement, selectedDiscardCardIds.length),
      active: Boolean(discardRequirement
        && (!optionalHandEnergize || selectedDiscardCardIds.length > 0)
        && selectedDiscardCardIds.length >= discardRequirement.minimum
        && selectedDiscardCardIds.length <= discardRequirement.maximum),
      onClick: discardSelectedCards,
    },
    "play-card": {
      label: match.pendingEffectPlay?.controllerId === player.id && match.pendingEffectPlay.free
        ? "Play for Free"
        : "Play Card",
      active: Boolean(selectedCard && playable.some(card => card.id === selectedCard.id)),
      onClick: playSelectedCard,
    },
    "energize-card": {
      label: "Energize Card",
      active: Boolean(selectedCard && handCardIsActionable(match, player.id, selectedCard, "energize")),
      onClick: energizeSelectedCard,
    },
    "skip-energize": {
      label: optionalHandEnergize ? "Skip" : "Skip Energizing",
      active: false,
      onClick: optionalHandEnergize
        ? () => void run(() => onDiscardCards([]))
        : () => void run(onSkipEnergize),
    },
    "pass-turn": {
      label: match.pendingEffectPlay?.controllerId === player.id
        ? (match.pendingEffectPlay.free ? "Skip Free Play" : "Skip Card Play")
        : "Pass Turn",
      active: false,
      onClick: () => void run(onPassTurn),
    },
    "play-flip": {
      label: "Play Flip",
      active: true,
      onClick: playRevealedFlip,
    },
    "skip-flip": {
      label: "Skip Flip",
      active: false,
      onClick: () => void run(onSkipFlip),
    },
    select: {
      label: "Select",
      active: characterSelectionReady,
      onClick: confirmSelection,
    },
  };

  const prompt = submissionPending?"Confirming action…":rollPresentationPending?"Rolling…":corePlacement?corePlacement.prompt:match.phase==="startingPlayer"?"Determining placement order…":setupLocked?"Returning BakuCores…":match.phase==="result"?(isCompletedSeriesResult(match)?"Match complete":"Game complete"):activeBoardChoice?.prompt || (discardRequirement ? `${optionalHandEnergize?"Energize":"Discard"} ${discardRequirement.minimum===discardRequirement.maximum?discardRequirement.maximum:discardRequirement.minimum+"–"+discardRequirement.maximum} card(s) from your Hand · ${selectedDiscardCardIds.length}/${discardRequirement.maximum} selected` : decisionWaiting(match,player.id)||damage?.prompt||tieBreakPrompt(match,player.id,tieBreakPending)||playerActionTooltip({match,playerId:player.id,selectedCharacterId,selectedHandCardId,now:logicalClock??now})) || (match.priority&&match.priority!==player.id?"Waiting for opponent":"Resolving effects");
  const abilityLocked=Boolean(interactionLocked||rollPresentationPending||match.phase==="result"||activeBoardChoice||match.pendingChoice||match.pendingCoinFlip||match.pendingReroll||match.triggerOrders.some(request=>!request.orderedIds));
  const fusionIds=new Set(abilityLocked?[]:fusionSelectableCharacterBakugan(match,player.id).map(bakugan=>bakugan.id));
  const rerollId=match.selected[player.id]??combatants(player).find(bakugan=>bakugan.open)?.id;
  return (<>
    <PlayerStatusHud match={match} player={opponent} position="opponent" avatar={hudProfiles[opponent.id]?.avatar} rank={hudProfiles[opponent.id]?.rank}/>
    <PlayerStatusHud match={match} player={player} position="player" avatar={hudProfiles[player.id]?.avatar??profile?.avatar} rank={hudProfiles[player.id]?.rank}/>
    {mounted&&createPortal(<section className={styles.contextHud} data-hud-region="context" aria-label="Gameplay context">
      <div className={styles.contextMessage} data-error={Boolean(displayedError)} role={displayedError?"alert":"status"}>{displayedError&&<span className={styles.decisionError}>{displayedError}</span>}{activeBoardChoice?<div className={styles.targetContext}>{activeBoardChoice.sourceCard&&<span data-target-source-proxy={activeBoardChoice.sourceId} data-zone-kind="target-source" data-card-id={activeBoardChoice.sourceCard.id} tabIndex={0} className={styles.targetSource}><CardToken card={activeBoardChoice.sourceCard}/></span>}<span><strong>{activeBoardChoice.sourceName}</strong><br/>{prompt}</span>{activeBoardChoice.canBack&&<button type="button" onClick={activeBoardChoice.back} disabled={interactionLocked||activeBoardChoice.busy}>Back</button>}{activeBoardChoice.canDecline&&<button type="button" onClick={activeBoardChoice.decline} disabled={interactionLocked||activeBoardChoice.busy}>Skip</button>}{activeBoardChoice.secondary&&activeBoardChoice.canCancel&&<button type="button" onClick={activeBoardChoice.cancel} disabled={interactionLocked||activeBoardChoice.busy}>Cancel Card</button>}{activeBoardChoice.controls&&<div className={styles.decisionControls}>{activeBoardChoice.controls}</div>}</div>:!displayedError?prompt:null}</div>
    </section>,contextRoot??document.body)}
    <section className={styles.actionHud} data-hud-region="action" aria-label="Available player actions">
      <div className={styles.actionGrid}>
        {actionSlots.map((action,slotIndex)=><div className={styles.actionSlot} data-slot={slotIndex===0?"secondary":"primary"} key={slotIndex}>
          {action==="cancel-placement"?<ActionButton shortcut={shortcutFor(action)} action={action} label="Cancel" busy={Boolean(corePlacement?.busy)} onClick={()=>corePlacement?.cancel()}/>:
          action==="clear-discard"?<ActionButton shortcut={shortcutFor(action)} action={action} label="Clear Selection" busy={busy||interactionLocked} disabled={!selectedDiscardCardIds.length} onClick={()=>onSelectedDiscardCardsChange([])}/>:
          action==="secondary-choice"?<ActionButton shortcut={shortcutFor(action)} action={action} label={activeBoardChoice?.secondaryLabel??"Skip"} busy={interactionLocked||(activeBoardChoice?.busy??false)} disabled={activeBoardChoice?.secondaryDisabled} onClick={()=>activeBoardChoice?.secondary?.()}/>:
          action==="cancel-choice"?<ActionButton shortcut={shortcutFor(action)} action={action} label="Cancel Card" busy={interactionLocked||(activeBoardChoice?.busy??false)} onClick={()=>activeBoardChoice?.cancel()}/>:
          action==="confirm-choice"?<ActionButton shortcut={shortcutFor(action)} action={action} label={activeBoardChoice?.busy?"Locking…":activeBoardChoice?.confirmLabel??"Confirm targets"} active={Boolean(activeBoardChoice?.canConfirm)} busy={interactionLocked||(activeBoardChoice?.busy??false)} disabled={!activeBoardChoice?.canConfirm} onClick={()=>activeBoardChoice?.confirm()}/>:
          action?<ActionButton shortcut={shortcutFor(action)} action={action} label={actionConfig[action].label} active={actionConfig[action].active} busy={busy||interactionLocked} disabled={(action==="exit"&&!resultReady)||(["play-card","energize-card","discard","select","fuse"].includes(action)&&!actionConfig[action].active)} onClick={actionConfig[action].onClick}/>:null}
        </div>)}
      </div>
    </section>
    {abilityZones.map(zone=>{
      const bakugan=combatants(player)[Number(zone.dataset.slot)-1];
      if(!bakugan)return null;
      const reroll=!abilityLocked&&actions["activate-reroll"]&&bakugan.id===rerollId;
      const fuse=fusionIds.has(bakugan.id);
      if(!reroll&&!fuse)return null;
      return createPortal(<div className={styles.abilityControls} onPointerDown={event=>event.stopPropagation()} onKeyDown={event=>event.stopPropagation()}>
        {reroll&&<button type="button" className={styles.abilityButton} data-contextual-ability="reroll" aria-label={`Reroll ${bakugan.name}`} title="Reroll" disabled={busy} onClick={actionConfig["activate-reroll"].onClick}><PhaseTransitionStepIcon step="rolling"/></button>}
        {fuse&&<button type="button" className={styles.abilityButton} data-contextual-ability="fusion" aria-label={`Fuse ${bakugan.name}`} title="Fuse" disabled={busy} onClick={()=>{onSelectedHandCardChange("");onSelectedCharacterChange(bakugan.id);}}><OriginalImage src="/assets/symbols/fusion.png" alt=""/></button>}
        {fuse&&bakugan.id===selectedCharacterId&&fusionRequirements.length>1&&<select data-select-compact="" className={styles.fusionRequirement} aria-label="Fusion requirement" value={selectedFusionRequirement?.id??""} onChange={event=>setFusionRequirementId(event.target.value)}>{fusionRequirements.map(requirement=><option key={requirement.id} value={requirement.id}>{requirement.label}</option>)}</select>}
      </div>,zone.parentElement??zone,bakugan.id);
    })}

    </>
  );
}
