"use client";

import {useBakuCorePresentation} from "./BakuCorePresentation";
import { OriginalImage } from "@/components/media/OriginalImage";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type CardChoices, type MatchState } from "../../lib/game";
import { dispatchLocalGameAction } from "../../lib/engine/local-command-dispatcher";
import type { ChoiceField } from "../../lib/rules/choices";
import { cardCostBreakdown } from "../../lib/rules/costs";
import { writeCoordinatedMatch } from "./MatchStateCoordinator";
import { matchCommandHeaders, readMatchStore, useMatchSelector } from "./matchStore";
import styles from "./ChoiceQueueLayer.module.css";
import { isTopDeckField, renderableDeckInspectionField } from "./deckInspectionPresentation";
import { boardChoicePrompt, clearBoardChoiceHud, publishBoardChoiceHud } from "./boardChoiceHud";
import { reconcileChoiceAnswers, reconcileOrderedIds } from "./choiceSelectionContinuity";
import {choiceValues as valuesFor,assignChoice as assign,toggleChoice,choiceComplete as fieldComplete,isPhysicalTarget,discardTargetOwners,normalizeTargetField} from "./targetingState";
import {TargetingLayer} from "./TargetingLayer";
import {publicInteractionCards} from "../../lib/gameplay-interactions";

function EnergyIcon() {
  return (
    <OriginalImage
      className={styles.energyIcon}
      src="/assets/symbols/energy.svg"
      alt="Energy"
      width={16}
      height={16}
    />
  );
}

function renderEnergyIcons(text: string) {
  return text.split(/(\[Energy\])/gi).map((part, index) => (
    /^\[Energy\]$/i.test(part)
      ? <EnergyIcon key={`energy-${index}`} />
      : <span key={`text-${index}`}>{part}</span>
  ));
}

async function command(
  action: "choice" | "cancel-choice" | "order-triggers",
  payload: Record<string, unknown>,
) {
  const current = readMatchStore();
  const match = current.match;
  const playerId = current.playerId ?? match?.players[0]?.id;
  if (!match || !playerId) throw new Error("No active match is available.");
  if (!current.online) {
    writeCoordinatedMatch(dispatchLocalGameAction(match, playerId, action, payload));
    return;
  }
  const response = await fetch("/api/game", {
    method: "POST",
    cache: "no-store",
    headers: matchCommandHeaders(current),
    body: JSON.stringify({ action, code: match.code, playerId, expectedVersion: match.version, payload }),
  });
  const data = await response.json() as { state?: MatchState; error?: string };
  if (data.state) writeCoordinatedMatch(data.state);
  if (!response.ok) throw new Error(data.error ?? "The choice could not be recorded.");
}

export function ChoiceQueueLayer() {
  const {rollPresentationPending}=useBakuCorePresentation();
  const state = useMatchSelector((snapshot) => snapshot);
  const match = state.match;
  const playerId = state.playerId ?? match?.players[0]?.id;
  const placementBlocked=match?.phase==="placement"||match?.phase==="retract"||match?.phase==="startingPlayer";
  const pending = placementBlocked||rollPresentationPending||match?.phase==="result"?undefined:match?.pendingChoice;
  const deckInspectionActive = Boolean(
    renderableDeckInspectionField(pending?.schema.fields, playerId),
  );
  const fields = useMemo(() => pending?.schema.fields.filter((field) => (
    field.chooserId === playerId
    // Controller-owned discards retain the in-hand interaction. A discard
    // delegated to the other player needs a modal fallback on that player's
    // client; otherwise the private chooser transition can be visually silent.
    && (field.id !== "discardCardIds" || field.kind === "discard-pile-cards" || pending?.controllerId !== playerId)
    && !(field.id === "handCardIds" && field.kind === "hand-cards" && pending?.controllerId === playerId && field.minimum === 0 && field.maximum === 1 && /Energize/i.test(field.label))
    && !isTopDeckField(field)
    && !pending?.answers[playerId??""]
  )).map(field=>normalizeTargetField(field,match)) ?? [], [pending, playerId,match]);
  const boardFields = useMemo(() => fields.filter((field) => isPhysicalTarget(field,match,playerId)), [fields,match,playerId]);
  const modalFields = useMemo(() => fields.filter((field) => !isPhysicalTarget(field,match,playerId)), [fields,match,playerId]);
  const empowerField = modalFields.find((field) => field.id === "empower");
  const pendingCard = useMemo(() => {
    if (!match || !pending) return undefined;
    const cards = match.players.flatMap((player) => [
      ...player.hand,
      ...player.deckCards,
      ...player.discard,
      ...player.energyZone,
      ...player.heroes,
      ...player.bakugan.flatMap((bakugan) => [
        bakugan.character,
        ...(bakugan.fusionCharacter ? [bakugan.fusionCharacter] : []),
        ...bakugan.evoStack,
        ...(bakugan.bakuGear ?? []),
      ]),
    ]);
    return match.batch.find(effect=>effect.id===pending.pendingEffectId)?.card??cards.find((card) => card.id === pending.cardId)
      ?? (match.revealedFlip?.id === pending.cardId ? match.revealedFlip : undefined);
  }, [match, pending]);
  const empowerEffect = pendingCard?.effect
    .match(/\bEmpower\s*:\s*([\s\S]+)$/i)?.[1]
    ?.replace(/\s+/g, " ")
    .trim() ?? "";
  const printedEmpowerCost = Number(
    pendingCard?.effect.match(/\bEmpower\s*:[\s\S]*?pay(?: an additional)?\s+(\d+)\s+\[Energy\]/i)?.[1] ?? 3,
  );
  const empowerCost = match && pending && pendingCard
    ? cardCostBreakdown(
        match,
        pending.controllerId,
        pendingCard,
        { ...(pending.playRequest?.choices ?? {}), empower: "yes" },
      ).empowerCost
    : printedEmpowerCost;
  const triggerOrder = placementBlocked||rollPresentationPending||match?.phase==="result"?undefined:match?.triggerOrders.find((request) => request.controllerId === playerId && !request.orderedIds);
  const [answers, setAnswers] = useState<CardChoices>({});
  const [completedSteps,setCompletedSteps]=useState<string[]>([]);
  const [orderedIds, setOrderedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pendingChoiceId = pending?.id ?? "";
  const triggerOrderId = triggerOrder?.id ?? "";
  const previousPendingChoiceId = useRef("");
  const previousTriggerOrderId = useRef("");

  useEffect(() => {
    const isNewChoice = previousPendingChoiceId.current !== pendingChoiceId;
    previousPendingChoiceId.current = pendingChoiceId;
    setAnswers((current) => {
      const next = isNewChoice ? {} : reconcileChoiceAnswers(current, fields);
      const empower = fields.find((field) => field.id === "empower");
      return empower && !valuesFor(next, empower).length
        ? assign(next, empower, ["no"])
        : next;
    });
    if (isNewChoice) {setError("");setCompletedSteps([]);}
  }, [fields, pendingChoiceId]);

  useEffect(() => {
    const isNewOrder = previousTriggerOrderId.current !== triggerOrderId;
    previousTriggerOrderId.current = triggerOrderId;
    const legalIds = triggerOrder?.triggerIds ?? [];
    setOrderedIds((current) => isNewOrder ? [...legalIds] : reconcileOrderedIds(current, legalIds));
    if (isNewOrder) setError("");
  }, [triggerOrder, triggerOrderId]);

  const activeBoardField=boardFields.find(field=>!completedSteps.includes(String(field.id))||!fieldComplete(answers,field));
  const toggle=useCallback((field:ChoiceField,id:string)=>setAnswers(current=>toggleChoice(current,field,id)),[]);
  const submitChoices = useCallback(async () => {
    if (!pending || busy) return;
    setBusy(true); setError("");
    try {
      await command("choice", { choices: answers });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The choice could not be completed."); }
    finally { setBusy(false); }
  }, [answers, busy, pending]);

  const cancel = useCallback(async () => {
    if (!pending || busy) return;
    setBusy(true); setError("");
    try { await command("cancel-choice", {}); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The choice could not be cancelled."); }
    finally { setBusy(false); }
  }, [busy, pending]);

  const clearError = useCallback(() => setError(""), []);
  const selectedBoardIds = useMemo(
    () => activeBoardField ? valuesFor(answers, activeBoardField) : [],
    [activeBoardField, answers],
  );
  const selectedBoardNames = activeBoardField?.options
    .filter((option) => selectedBoardIds.includes(option.id))
    .map((option) => option.label) ?? [];
  const allFieldsComplete = fields.every((field) => fieldComplete(answers, field));
  const declineField=fields.find(field=>field.id==="confirmed"&&field.options.some(option=>option.id==="no"&&!option.disabled));
  const decline=async()=>{if(!pending||busy||!declineField)return;setBusy(true);setError("");try{await command("choice",{choices:{confirmed:false}});}catch(cause){setError(cause instanceof Error?cause.message:"The choice could not be completed.");}finally{setBusy(false);}};
  const sourceCard=pendingCard&&match&&pendingCard.catalogId!=="hidden"&&!pendingCard.art?.includes("/card-back.png")&&(match.players.find(p=>p.id===playerId)?.hand.some(card=>card.id===pendingCard.id)||publicInteractionCards(match).some(card=>card.id===pendingCard.id)||match.revealedFlip?.id===pendingCard.id)?pendingCard:undefined;
  const previousStep=completedSteps.at(-1);
  const back=()=>{if(!busy&&previousStep)setCompletedSteps(current=>current.slice(0,-1));};
  const canCancelBoardChoice = Boolean(
    pending?.kind === "card-play"
    && pending.cancellable !== false
    && pending.controllerId === playerId
    && !Object.keys(pending.answers).length,
  );
  const boardHudActive = Boolean(
    state.route === "match"
    && match
    && playerId
    && activeBoardField
    && !deckInspectionActive && !triggerOrder,
  );
  const boardHudId = boardHudActive
    ? `${match?.id}:${pending?.id}:${activeBoardField?.id}`
    : "";
  const boardHudPrompt = activeBoardField && pending
    ? boardChoicePrompt({
      sourceName: pending.schema.sourceName,
      fieldLabel: activeBoardField.label,
      targetKind: activeBoardField.kind,
      selectedNames: selectedBoardNames,
      minimum: activeBoardField.minimum,
      maximum: activeBoardField.maximum,
      complete: fieldComplete(answers,activeBoardField),
      canCancel: canCancelBoardChoice,
    })
    : "";

  const lastPhysical=boardFields.filter(f=>!completedSteps.includes(String(f.id))||!fieldComplete(answers,f)).length===1;
  const advance=()=>{if(!activeBoardField||busy||!fieldComplete(answers,activeBoardField))return;if(lastPhysical&&!modalFields.length){if(allFieldsComplete)void submitChoices();}else setCompletedSteps(current=>[...new Set([...current,String(activeBoardField.id)])]);};
  useEffect(() => {
    if (!boardHudActive || !match || !playerId || !boardHudId) return;
    publishBoardChoiceHud({
      id: boardHudId,
      matchId: match.id,
      playerId,
      prompt: boardHudPrompt,
      targetKind: activeBoardField?.kind,
      sourceId: pending?.schema.sourceId??"",
      sourceName: pending?.schema.sourceName??"",
      sourceCard,
      sourceEffectId:pending?.pendingEffectId,
      field: activeBoardField!,
      selectedIds:selectedBoardIds,
      discardOwners:discardTargetOwners(activeBoardField,match,playerId),
      confirmLabel:lastPhysical&&!modalFields.length?"Confirm targets":"Next",
      canCancel: canCancelBoardChoice,
      canDecline:Boolean(declineField),decline:()=>void decline(),canBack:Boolean(previousStep),back,
      canConfirm: Boolean(activeBoardField&&fieldComplete(answers,activeBoardField)&&(!lastPhysical||modalFields.length||allFieldsComplete)),
      busy,
      error,
      confirm: advance,
      cancel: () => void cancel(),
      clearError,
    });
    return () => clearBoardChoiceHud(boardHudId);
  }, [
    allFieldsComplete,
    activeBoardField,answers,selectedBoardIds,completedSteps,lastPhysical,modalFields.length,pending,sourceCard,declineField,previousStep,
    boardHudActive,
    boardHudId,
    boardHudPrompt,
    busy,
    canCancelBoardChoice,
    cancel,
    clearError,
    error,
    match,
    playerId,
    submitChoices,
  ]);

  if (state.route !== "match" || !match || !playerId) return null;
  if (deckInspectionActive && !triggerOrder) return null;
  if (!fields.length && !triggerOrder) return null;

  const submitOrder = async () => {
    if (!triggerOrder || busy) return;
    setBusy(true); setError("");
    try {
      await command("order-triggers", { requestId: triggerOrder.id, orderedIds });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The trigger order could not be completed."); }
    finally { setBusy(false); }
  };

  const moveTrigger = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= orderedIds.length) return;
    setOrderedIds((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  if(boardHudActive&&activeBoardField&&pending){
    return <TargetingLayer session={{id:boardHudId,field:activeBoardField,selected:selectedBoardIds,sourceId:pending.schema.sourceId,sourceEffectId:pending.pendingEffectId,busy,toggle:id=>toggle(activeBoardField,id)}}/>;
  }

  return (
    <div className={styles.backdrop} role="presentation">
      <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="choice-queue-title">
        <header>
          <small>{triggerOrder ? "SIMULTANEOUS TRIGGERS" : pending?.schema.simultaneous ? "PRIVATE SIMULTANEOUS CHOICE" : "PLAYER CHOICE"}</small>
          <h2 id="choice-queue-title">{triggerOrder ? `Order ${triggerOrder.event} triggers` : pending?.schema.sourceName}</h2>
          {!empowerField ? <p>{triggerOrder
            ? "The first trigger listed enters the batch first and resolves last."
            : boardFields.length
              ? "The target was chosen on the play area. Complete the remaining choice."
              : "Each required choice is requested and validated at its required timing."}</p> : null}
        </header>

        {modalFields.map((field) => {
          const selected = new Set(valuesFor(answers, field));
          if (field.id === "empower") {
            const enabled = selected.has("yes");
            return (
              <fieldset key={field.id} className={styles.fieldset}>
                <legend>Empower <span>Optional</span></legend>
                {empowerEffect ? <p className={styles.empowerEffect}><strong>Empower:</strong> {renderEnergyIcons(empowerEffect)}</p> : null}
                <div className={`${styles.options} ${styles.empowerOptions}`}>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-pressed={enabled}
                    data-selected={enabled}
                    disabled={busy}
                    onClick={() => setAnswers((current) => assign(current, field, [enabled ? "no" : "yes"]))}
                  >
                    <strong>Empower</strong>
                    <small>{enabled
                      ? <>On • Pay {empowerCost} <EnergyIcon /></>
                      : "Off • Resolve without Empower"}</small>
                  </button>
                </div>
              </fieldset>
            );
          }
          return (
            <fieldset key={field.id} className={styles.fieldset}>
              <legend>{field.label} <span>{field.minimum === field.maximum ? `Select ${field.minimum}` : `Select ${field.minimum}–${field.maximum}`}</span></legend>
              <div className={styles.options}>
                {field.options.map((item) => (
                  <button key={item.id} type="button" aria-pressed={selected.has(item.id)} data-selected={selected.has(item.id)} disabled={busy || item.disabled || (!selected.has(item.id) && field.maxPerCardType != null && Boolean(item.card?.type) && field.options.filter((option) => selected.has(option.id) && option.card?.type === item.card?.type).length >= field.maxPerCardType)} onClick={() => toggle(field, item.id)}>
                    <strong>{item.label}</strong>{item.description ? <small>{item.description}</small> : null}
                  </button>
                ))}
                {!field.options.length ? <p className={styles.empty}>No legal choices are available. This card cannot be played.</p> : null}
              </div>
            </fieldset>
          );
        })}

        {triggerOrder ? (
          <ol className={styles.triggerList}>
            {orderedIds.map((id, index) => {
              const trigger = triggerOrder.triggers.find((candidate) => candidate.id === id)!;
              return <li key={id}><span><strong>{trigger.card.name}</strong><small>{trigger.effect ?? trigger.card.effect}</small></span><div><button type="button" disabled={index === 0 || busy} onClick={() => moveTrigger(index, -1)}>↑</button><button type="button" disabled={index === orderedIds.length - 1 || busy} onClick={() => moveTrigger(index, 1)}>↓</button></div></li>;
            })}
          </ol>
        ) : null}

        <footer>
          {previousStep&&!triggerOrder&&<button type="button" className={styles.secondary} disabled={busy} onClick={back}>Back to targets</button>}
          {canCancelBoardChoice ? <button type="button" className={styles.secondary} disabled={busy} onClick={() => void cancel()}>Cancel card</button> : null}
          <button type="button" disabled={busy || (!triggerOrder&&!allFieldsComplete)} onClick={() => void (triggerOrder ? submitOrder() : submitChoices())}>
            {busy ? "Locking…" : triggerOrder ? "Confirm order" : empowerField ? "Confirm choice" : "Lock choices"}
          </button>
        </footer>
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
      </section>
    </div>
  );
}
