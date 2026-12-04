"use client";

import { LucideIcon } from "../design-system/LucideIcon";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { type CardChoices, type MatchState } from "../../lib/game";
import { dispatchLocalGameAction } from "../../lib/engine/local-command-dispatcher";
import type { ChoiceOption } from "../../lib/rules/choices";
import { writeCoordinatedMatch } from "./MatchStateCoordinator";
import { matchCommandHeaders, readMatchStore, useMatchSelector } from "./matchStore";
import { CardArt } from "../cards/CardArt";
import deckStyles from "./DeckInspectionLayer.module.css";
import searchStyles from "./DeckSearchLayer.module.css";
import {
  isFullDeckSearchField,
  isInspectedDeckPlayCardPlayable,
  renderableDeckInspectionField,
} from "./deckInspectionPresentation";
import { reconcileOrderedIds, retainLegalSelection } from "./choiceSelectionContinuity";

const styles = { ...deckStyles, ...searchStyles };

async function submitChoiceCommand(answers: CardChoices) {
  const current = readMatchStore();
  const match = current.match;
  const playerId = current.playerId ?? match?.players[0]?.id;
  if (!match || !playerId) throw new Error("No active match is available.");
  if (!current.online) {
    writeCoordinatedMatch(dispatchLocalGameAction(match, playerId, "choice", { choices: answers }));
    return;
  }
  const response = await fetch("/api/game", {
    method: "POST",
    cache: "no-store",
    headers: matchCommandHeaders(current),
    body: JSON.stringify({
      action: "choice",
      code: match.code,
      playerId,
      expectedVersion: match.version,
      payload: { choices: answers },
    }),
  });
  const data = await response.json() as { state?: MatchState; error?: string };
  if (data.state) writeCoordinatedMatch(data.state);
  if (!response.ok) throw new Error(data.error ?? "The deck choice could not be recorded.");
}

function cardOptionById(options: readonly ChoiceOption[], id: string) {
  return options.find((option) => option.id === id);
}

function cardName(option: ChoiceOption) {
  return option.card?.displayName || option.card?.name || option.label;
}

function moveValue(values: readonly string[], sourceId: string, targetId: string) {
  const source = values.indexOf(sourceId);
  const target = values.indexOf(targetId);
  if (source < 0 || target < 0 || source === target) return [...values];
  const next = [...values];
  const [moved] = next.splice(source, 1);
  next.splice(target, 0, moved);
  return next;
}

function moveBy(values: readonly string[], index: number, delta: number) {
  const target = index + delta;
  if (target < 0 || target >= values.length) return [...values];
  const next = [...values];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function DeckInspectionLayer() {
  const snapshot = useMatchSelector((state) => state);
  const match = snapshot.match;
  const playerId = snapshot.playerId ?? match?.players[0]?.id;
  const pending = match?.phase==="result"?undefined:match?.pendingChoice;
  const deckField = useMemo(() => (
    renderableDeckInspectionField(pending?.schema.fields, playerId)
  ), [pending, playerId]);
  const searchMode = Boolean(deckField && isFullDeckSearchField(deckField));
  const directSelection=deckField?.kind==="deck-card";
  const selectionField = useMemo(() => directSelection?deckField:pending?.schema.fields.find((field) => (
    field.id === "deckCardId"
    && field.chooserId === deckField?.chooserId
    && (
      searchMode
        ? /\bfrom your deck\b/i.test(field.label)
        : /\btop\s+\d+\s+cards?\b/i.test(field.label)
    )
  )), [deckField, pending, searchMode,directSelection]);
  const confirmationField = useMemo(() => pending?.schema.fields.find((field) => (
    field.id === "confirmed" && field.chooserId === deckField?.chooserId
  )), [deckField, pending]);
  const [orderedIds, setOrderedIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [draggingId, setDraggingId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choiceIdentity = `${pending?.id ?? ""}:${deckField?.id ?? ""}`;
  const previousChoiceIdentity = useRef("");
  const deckOptionIds = useMemo(
    () => deckField?.options.map((option) => option.id) ?? [],
    [deckField?.options],
  );
  const selectionOptionIds = useMemo(
    () => selectionField?.options.filter((option) => !option.disabled).map((option) => option.id) ?? [],
    [selectionField?.options],
  );

  useEffect(() => {
    const isNewChoice = previousChoiceIdentity.current !== choiceIdentity;
    previousChoiceIdentity.current = choiceIdentity;
    setOrderedIds((current) => isNewChoice ? [...deckOptionIds] : reconcileOrderedIds(current, deckOptionIds));
    setSelectedId((current) => isNewChoice ? "" : retainLegalSelection(current, selectionOptionIds));
    setDraggingId("");
    if (isNewChoice) {
      setBusy(false);
      setError("");
    }
  }, [choiceIdentity, deckOptionIds, selectionOptionIds]);

  if (snapshot.route !== "match" || !match || !playerId || !pending || !deckField) return null;

  const mode = searchMode ? "search" : deckField.visibility === "public" ? "reveal" : "look";
  const allowReorder = !searchMode && deckField.id === "orderedCardIds" && !deckField.viewerOnly;
  const isChooser = deckField.chooserId === playerId;
  const chooser = match.players.find((player) => player.id === deckField.chooserId);
  const orderedOptions = orderedIds
    .map((id) => cardOptionById(deckField.options, id))
    .filter((option): option is ChoiceOption => Boolean(option?.card));
  const displayedOptions = searchMode
    ? [...orderedOptions].sort((left, right) => (
      cardName(left).localeCompare(cardName(right))
      || String(left.card?.type).localeCompare(String(right.card?.type))
      || left.id.localeCompare(right.id)
    ))
    : orderedOptions;
  const requestedWindowSize = searchMode
    ? displayedOptions.length
    : Math.max(displayedOptions.length, deckField.requestedWindowSize ?? displayedOptions.length);
  const emptyWindowSlots = Math.max(0, requestedWindowSize - displayedOptions.length);
  const resolvingEffect = match.batch.find((effect) => effect.id === pending.pendingEffectId);
  const resolvingText = resolvingEffect?.effect ?? resolvingEffect?.card.effect ?? "";
  const inspectedDeckPlay = Boolean(confirmationField)
    && /may play (?:it|one of (?:them|those cards)) for free/i.test(resolvingText);
  const inspectedCard = selectionField
    ? cardOptionById(displayedOptions, selectedId)?.card
    : displayedOptions[0]?.card;
  const eligibleIds = new Set(selectionField?.options.filter(option=>!option.disabled).map((option) => option.id) ?? []);
  const inspectedCardPlayable = !inspectedDeckPlay
    || isInspectedDeckPlayCardPlayable(
      inspectedCard?.type,
      Boolean(inspectedCard && eligibleIds.has(inspectedCard.id)),
    );
  const selectionRequired = Boolean(selectionField && selectionField.minimum > 0);
  const orderComplete = searchMode || directSelection || (
    orderedIds.length >= deckField.minimum
    && orderedIds.length <= deckField.maximum
  );
  const canConfirm = orderComplete
    && inspectedCardPlayable
    && (!selectionRequired || Boolean(selectedId));
  const eligibleCount = eligibleIds.size;

  const submit = async (confirmed: boolean) => {
    if (!isChooser || busy || (confirmed && !canConfirm)) return;
    // Selection-based top-deck effects consume the selected card first while
    // preserving the visible relative order of every remaining inspected card.
    const resolvedOrder = selectionField && selectedId
      ? [selectedId, ...orderedIds.filter((id) => id !== selectedId)]
      : orderedIds;
    const answers: CardChoices = confirmationField && !confirmed
      ? { confirmed: false }
      : {
        ...(searchMode||directSelection ? {} : { orderedCardIds: resolvedOrder }),
        ...(selectionField && selectedId ? { deckCardId: selectedId } : {}),
        ...(confirmationField ? { confirmed: true } : {}),
      };
    setBusy(true);
    setError("");
    try {
      await submitChoiceCommand(answers);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The deck choice could not be completed.");
      setBusy(false);
    }
  };

  const dropCard = (event: DragEvent<HTMLElement>, targetId: string) => {
    if (!allowReorder || !isChooser || busy) return;
    event.preventDefault();
    const sourceId = event.dataTransfer.getData("text/plain") || draggingId;
    setOrderedIds((current) => moveValue(current, sourceId, targetId));
    setDraggingId("");
  };

  const status = !isChooser
    ? `Waiting for ${chooser?.name ?? "the chooser"} to resolve this effect`
    : searchMode
      ? !eligibleCount
        ? "No legal search targets remain. Finish the search to shuffle the deck."
        : selectedId
          ? "The selected card will be revealed and moved to your hand, then the deck will be shuffled."
          : selectionRequired
            ? "Select one highlighted legal card from the cards currently remaining in your deck."
            : "Select a highlighted card to put it into your hand, or finish the search without taking one."
      : inspectedDeckPlay
        ? inspectedCardPlayable
          ? selectionField && !selectedId
            ? "Select an eligible card to play, or skip this effect."
            : "Choose whether to play the inspected card for free or skip it."
          : "A Flip card cannot be played by this effect. Skip it to continue."
      : selectionField
        ? selectionRequired ? "Select a card before confirming" : "Card selection is optional"
        : allowReorder ? "Leftmost card will be on top" : "Confirm to continue resolving";

  return (
    <div className={`${styles.backdrop} ${mode === "reveal" ? styles.revealBackdrop : ""}`}>
      <section
        className={`${styles.panel} ${mode === "reveal" ? styles.revealPanel : ""} ${searchMode ? styles.searchPanel : ""}`}
        role="dialog"
        aria-modal={mode === "reveal" ? undefined : "true"}
        aria-labelledby="deck-inspection-title"
        data-deck-inspection-mode={mode}
        data-deck-reorder={allowReorder ? "true" : "false"}
        data-deck-selection={selectionField ? "true" : "false"}
      >
        <header className={styles.header}>
          <div>
            <small>{mode === "reveal"
              ? "PUBLIC DECK REVEAL"
              : searchMode
                ? "PRIVATE DECK SEARCH"
                : "PRIVATE DECK VIEW"}</small>
            <h2 id="deck-inspection-title">{searchMode
              ? selectionField?.label ?? deckField.label
              : deckField.label}</h2>
            <p>{mode === "reveal"
              ? `${chooser?.name ?? "A player"} revealed these cards to both players.`
              : searchMode
                ? `${displayedOptions.length} card${displayedOptions.length === 1 ? "" : "s"} currently remain in the deck. All are visible here; ${eligibleCount} ${eligibleCount === 1 ? "is" : "are"} a legal target for this effect.`
                : allowReorder
                  ? "Drag the cards, or use the arrow controls, to set the new top-to-bottom order."
                  : "Only you can see these cards. Their order cannot be changed by this effect."}</p>
          </div>
          <strong className={styles.source}>{pending.schema.sourceName}</strong>
        </header>

        <ol
          className={`${styles.cards} ${searchMode ? styles.searchCards : ""}`}
          aria-label={searchMode
            ? "All cards currently remaining in the deck"
            : "Top cards of the deck, first card is on top"}
        >
          {displayedOptions.map((option, index) => {
            const card = option.card!;
            const selected = selectedId === option.id;
            const eligible = !selectionField || eligibleIds.has(option.id);
            const selectable = Boolean(selectionField && eligible && isChooser && !busy);
            return (
              <li
                className={styles.card}
                data-card-id={option.id}
                data-selected={selected ? "true" : "false"}
                data-eligible={eligible ? "true" : "false"}
                data-draggable={allowReorder && isChooser && !busy ? "true" : "false"}
                data-dragging={draggingId === option.id ? "true" : "false"}
                draggable={allowReorder && isChooser && !busy}
                onDragStart={(event) => {
                  if (!allowReorder || !isChooser || busy) return;
                  setDraggingId(option.id);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", option.id);
                }}
                onDragEnd={() => setDraggingId("")}
                onDragOver={(event) => {
                  if (allowReorder && isChooser && !busy) event.preventDefault();
                }}
                onDrop={(event) => dropCard(event, option.id)}
                key={option.id}
              >
                {!searchMode ? (
                  <span className={styles.position} aria-label={`Deck position ${index + 1}`}>{index + 1}</span>
                ) : null}
                <button
                  type="button"
                  className={styles.cardButton}
                  data-selectable={selectable ? "true" : "false"}
                  aria-disabled={selectable ? undefined : "true"}
                  aria-pressed={selectionField ? selected : undefined}
                  aria-label={`${card.displayName || card.name}${searchMode ? "" : `, deck position ${index + 1}`}${selectable ? ", select this card" : searchMode && selectionField ? ", not a legal target" : ""}`}
                  tabIndex={selectable ? 0 : -1}
                  onClick={() => {
                    if (selectable) setSelectedId((current) => current === option.id && !selectionRequired ? "" : option.id);
                  }}
                >
                  <CardArt
                    src={card.art}
                    cardType={card.type}
                    presentation="readable"
                    alt={card.displayName || card.name}
                    width="744"
                    height="1039"
                    loading="eager"
                    decoding="async"
                    draggable={false}
                  />
                  <span className={styles.cardCaption}>
                    <strong>{card.displayName || card.name}</strong>
                    <span>{card.faction} • {card.type} • {card.cost === "X" ? "X" : card.cost} Energy</span>
                    {searchMode && selectionField ? (
                      <em className={eligible ? styles.eligible : styles.ineligible}>
                        {eligible ? "Legal search target" : "Not eligible"}
                      </em>
                    ) : null}
                  </span>
                </button>
                {allowReorder && isChooser ? (
                  <div className={styles.moveControls} aria-label={`Move ${card.displayName || card.name}`}>
                    <button type="button" disabled={busy || index === 0} onClick={() => setOrderedIds((current) => moveBy(current, index, -1))} aria-label="Move toward top"><LucideIcon name="arrow-left" size={18}/></button>
                    <button type="button" disabled={busy || index === orderedOptions.length - 1} onClick={() => setOrderedIds((current) => moveBy(current, index, 1))} aria-label="Move toward bottom"><LucideIcon name="arrow-right" size={18}/></button>
                  </div>
                ) : null}
              </li>
            );
          })}
          {!searchMode ? Array.from({ length: emptyWindowSlots }, (_, index) => (
            <li
              className={`${styles.card} ${styles.emptySlot}`}
              aria-hidden="true"
              data-empty-slot="true"
              key={`empty-deck-window-${index}`}
            >
              <span>Empty</span>
            </li>
          )) : null}
        </ol>

        <footer className={styles.footer}>
          <span className={styles.status}>{status}</span>
          {isChooser && confirmationField ? (
            <button type="button" className={styles.secondary} disabled={busy} onClick={() => void submit(false)}>
              {inspectedDeckPlay ? "Skip" : "Do not use"}
            </button>
          ) : null}
          {isChooser && inspectedCardPlayable ? (
            <button type="button" disabled={busy || !canConfirm} onClick={() => void submit(true)}>
              {busy
                ? "Resolving…"
                : searchMode
                  ? selectedId ? "Take selected card" : "Finish search"
                  : inspectedDeckPlay ? "Play card" : allowReorder ? "Confirm order" : selectionField ? "Confirm selection" : "Continue"}
            </button>
          ) : null}
        </footer>
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
      </section>
    </div>
  );
}
