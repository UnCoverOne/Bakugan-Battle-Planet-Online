"use client";
import {TestingWindow} from "./TestingWindow";

import { useEffect, useRef, useState } from "react";
import { DRAFT_BYTES, DRAFT_LIMIT, testDraftFromBundle, validateTestDrafts, type TestDraft } from "../../lib/testing/draft-input";
import type { CardType } from "../../lib/game";
import type { TestDraftPreset } from "../../lib/testing/session";
import { LucideIcon } from "../design-system/LucideIcon";
import styles from "./TestExecution.module.css";

const presets = {
  Action: "Power · Action in hand",
  Hero: "Power · Hero in hand",
  Evo: "Power · Compatible Character",
  "Baku-Gear": "Power · Gear in hand",
  Flip: "Damage · Flip on top of deck",
  "Flip Hero": "Damage · Flip Hero on top of deck",
  Character: "Selection · Draft Character on the team",
  Geogan: "Power · Geogan in hand",
} satisfies Record<CardType, string>;

export function DraftPresetPanel({ value, busy, error, onApply, onClose }: {
  value: TestDraftPreset;
  busy: boolean;
  error: string;
  onApply: (value: TestDraftPreset) => void;
  onClose: () => void;
}) {
  const [cards, setCards] = useState(value.cards);
  const [focus, setFocus] = useState(value.focus);
  const [activeHero,setActiveHero] = useState(Boolean(value.activeHero));
  const [problem, setProblem] = useState("");
  const [reading, setReading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); }, []);
  const selected = cards.find(draft => draft.card.id === focus);
  const hero = selected?.card.type === "Hero" || selected?.card.type === "Flip Hero";
  const add = async (files: File[]) => {
    setProblem("");
    if (!files.length) return;
    if (files.length + cards.length > DRAFT_LIMIT || files.some(file => file.size > DRAFT_BYTES * 2)) {
      setProblem("Load up to four draft printings. Select smaller review bundles.");
      return;
    }
    setReading(true);
    try {
      const imports = await Promise.all(files.map(async file => testDraftFromBundle(await file.text())));
      const next = new Map(cards.map(draft => [draft.card.id, draft]));
      imports.forEach(draft => next.set(draft.card.id,draft));
      setCards(validateTestDrafts([...next.values()]));
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : "The review bundles could not be loaded.");
    } finally { setReading(false); }
  };
  const remove = (draft: TestDraft) => {
    const next = cards.filter(entry => entry !== draft);
    setCards(next);
    if (draft.card.id === focus) { setFocus(next[0].card.id); setActiveHero(false); }
    setProblem("");
  };
  return <TestingWindow label="Draft presets" onClose={onClose} className={styles.panel}>
    <header>
      <h2>Draft presets</h2>
      <button data-bb-control="button" ref={close} type="button" className={styles.icon} aria-label="Close setup" onClick={onClose}><LucideIcon name="x" /></button>
    </header>
    <fieldset className={styles.body} disabled={busy || reading}>
      <input ref={input} hidden type="file" accept=".json,application/json" multiple onChange={event => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        void add(files);
      }} />
      <button type="button" className="bb-button" disabled={cards.length >= DRAFT_LIMIT} onClick={() => input.current?.click()}>Add review bundles</button>
      {cards.map(draft => <div key={draft.card.id} className={styles.row}>
        <button type="button" className={`bb-button bb-button--quiet ${styles.draftCard}`} aria-pressed={draft.card.id === focus} onClick={() => {setFocus(draft.card.id);setActiveHero(false);}}>
          {draft.card.displayName}
        </button>
        <button data-bb-control="button" type="button" className={styles.icon} aria-label={"Remove " + draft.card.displayName} disabled={cards.length === 1} onClick={() => remove(draft)}>
          <LucideIcon name="x" size={16} />
        </button>
      </div>)}
      {hero && <label>Hero starting position
        <select data-bb-control="field" value={activeHero?"active":"play"} onChange={event=>setActiveHero(event.target.value==="active")}>
          <option value="play">{selected?.card.type==="Flip Hero"?"On top of deck":"In hand"}</option>
          <option value="active">In play</option>
        </select>
      </label>}
      {selected && <p className={styles.muted}>{hero&&activeHero?"Power · Hero in play":selected.card.fusionFace === "b" && selected.card.type === "Character" ? "Power · Fused Character" : presets[selected.card.type]}</p>}
      {(problem || error) && <p role="alert" className={styles.error}>{problem || error}</p>}
      <button type="button" className="bb-button bb-button--primary" disabled={!selected} onClick={() => onApply({ cards, focus, ...(hero&&activeHero?{activeHero:true}:{}) })}>Apply preset</button>
    </fieldset>
  </TestingWindow>;
}
