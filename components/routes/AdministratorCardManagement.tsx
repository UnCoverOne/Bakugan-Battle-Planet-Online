"use client";
import {useCallback,useEffect,useState} from "react";
import type {GameCard} from "../../lib/game";
import {cardSetCode} from "../../lib/content/catalogue";
import {useConfirmation} from "../application/ConfirmationProvider";
import {useAppFields} from "../application/AppProvider";
import {ResponsiveCardImage} from "../cards/ResponsiveCardImage";
import {BakuganRollingStat} from "../cards/BakuganRollingStats";
import {ActionButton,Field,StatusChip} from "../design-system/primitives";
import {AdminModal} from "./AdminModal";
import styles from "./AdministratorCardManagement.module.css";
type RollingSettings = {
  catalogId: string;
  rollAccuracy: number;
  doubleCoreChance: number;
  defaultRollAccuracy: number;
  defaultDoubleCoreChance: number;
};
async function request(section: string) {
  const response = await fetch(`/api/admin?section=${section}`, { cache: "no-store" });
  const json = await response.json() as {error?:string;cards:GameCard[];rollingSettings:RollingSettings[]};
  if (!response.ok) throw new Error(json.error ?? "Administrator data could not be loaded.");
  return json;
}
async function mutate(body: Record<string, unknown>) {
  const response = await fetch("/api/admin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await response.json() as {error?:string};
  if (!response.ok) throw new Error(json.error ?? "Administrator change failed.");
  return json;
}


function AdministratorInspector({card, rolling,onClose,onSaved}:{card:GameCard;rolling?:RollingSettings;onClose:()=>void;onSaved:()=>Promise<void>}) {
  const { notify } = useAppFields(["notify"]);
  const confirmAction=useConfirmation();
  const [editor, setEditor] = useState(() => JSON.stringify(card, null, 2));
  const [rollAccuracy, setRollAccuracy] = useState(String(rolling?.rollAccuracy ?? ""));
  const [doubleCoreChance, setDoubleCoreChance] = useState(String(rolling?.doubleCoreChance ?? ""));
  const [rollingSaving, setRollingSaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<"properties" | "rolling">("properties");
  useEffect(() => { setEditor(JSON.stringify(card, null, 2)); }, [card]);
  useEffect(() => {
    setRollAccuracy(String(rolling?.rollAccuracy ?? ""));
    setDoubleCoreChance(String(rolling?.doubleCoreChance ?? ""));
  }, [card.catalogId, rolling?.rollAccuracy, rolling?.doubleCoreChance]);
  const changed = editor !== JSON.stringify(card, null, 2);
  const rollingChanged = Boolean(rolling) && (rollAccuracy !== String(rolling?.rollAccuracy) || doubleCoreChance !== String(rolling?.doubleCoreChance));
  const validPercentage = (value: string) => /^(?:100|[1-9]?\d)$/.test(value);
  const rollingValid = validPercentage(rollAccuracy) && validPercentage(doubleCoreChance);
  const close = async () => {
    if ((changed || rollingChanged) && !await confirmAction({title:"Discard changes",consequence:"Unsaved administrator changes will be lost.",confirmLabel:"Discard"})) return;
    onClose();
  };
  const saveCard = async () => {
    setSaving(true);
    try {
      const parsed = JSON.parse(editor);
      if (parsed.catalogId !== card.catalogId || parsed.id !== card.id) throw new Error("Card IDs cannot be changed.");
      await mutate({ action: "card-save", card: parsed });
      window.dispatchEvent(new Event("bbp-card-overrides-updated"));
      notify(`${card.displayName} updated.`);
      await onSaved();
    } catch (error) { notify(error instanceof Error ? error.message : "Card save failed."); }
    finally { setSaving(false); }
  };
  const restore = async () => {
    if (!await confirmAction({title:"Restore card",objectName:card.displayName,consequence:"Restore this card to repository values?",confirmLabel:"Restore"})) return;
    setSaving(true);
    try {
      await mutate({ action: "card-reset", catalogId: card.catalogId });
      window.dispatchEvent(new Event("bbp-card-overrides-updated"));
      notify(`${card.displayName} restored.`);
      await onSaved();
    } catch (error) { notify(error instanceof Error ? error.message : "Restore failed."); }
    finally { setSaving(false); }
  };
  const saveRolling = async () => {
    if (!rolling || !rollingValid) return;
    setRollingSaving(true);
    try {
      await mutate({ action: "bakugan-roll-save", rolling: {
        catalogId: card.catalogId,
        rollAccuracy: Number(rollAccuracy),
        doubleCoreChance: Number(doubleCoreChance),
      } });
      window.dispatchEvent(new Event("bbp-card-overrides-updated"));
      notify(`${card.displayName} rolling properties updated.`);
      await onSaved();
    } catch (error) { notify(error instanceof Error ? error.message : "Rolling properties could not be saved."); }
    finally { setRollingSaving(false); }
  };
  const restoreRolling = async () => {
    if (!rolling || !await confirmAction({title:"Restore rolling probabilities",objectName:card.displayName,consequence:"Restore the original rolling probabilities?",confirmLabel:"Restore"})) return;
    setRollingSaving(true);
    try {
      await mutate({ action: "bakugan-roll-reset", catalogId: card.catalogId });
      window.dispatchEvent(new Event("bbp-card-overrides-updated"));
      notify(`${card.displayName} rolling properties restored to defaults.`);
      await onSaved();
    } catch (error) { notify(error instanceof Error ? error.message : "Rolling properties could not be reset."); }
    finally { setRollingSaving(false); }
  };
  return <AdminModal title={card.displayName} wide onClose={()=>void close()} busy={saving||rollingSaving}>
    <div className={styles.inspector}>
      <div className={styles.inspectorBody}>
        <div className={styles.preview}>
          <ResponsiveCardImage card={card} presentation="inspector" />
          {rolling && <div className={styles.rollingSummary} aria-label="Bakugan rolling stats">
            <BakuganRollingStat kind="rollAccuracy" value={rolling.rollAccuracy} plain />
            <BakuganRollingStat kind="doubleCoreChance" value={rolling.doubleCoreChance} plain />
          </div>}
          <div className={styles.badges}><StatusChip tone="info">{card.faction}</StatusChip><StatusChip>{cardSetCode(card)}</StatusChip><StatusChip>{card.type}</StatusChip></div>
          <p>{card.effect || "No printed effect."}</p>
        </div>
        <div className={styles.controls}>
          <div className={styles.inspectorTabs} role="tablist" aria-label="Administrator inspector sections">
            <button type="button" role="tab" id="administrator-tab-properties" aria-controls="administrator-panel-properties" aria-selected={activeTab === "properties"} onClick={() => setActiveTab("properties")}>Card Properties{changed ? " •" : ""}</button>
            {card.type === "Character" && rolling && <button type="button" role="tab" id="administrator-tab-rolling" aria-controls="administrator-panel-rolling" aria-selected={activeTab === "rolling"} onClick={() => setActiveTab("rolling")}>Rolling Properties{rollingChanged ? " •" : ""}</button>}
          </div>
          {activeTab === "properties" && <section role="tabpanel" id="administrator-panel-properties" aria-labelledby="administrator-tab-properties" className={styles.editorSection}>
            <h3>Card properties</h3>
            <p>Edit the complete card record. Card IDs are immutable and validated before saving.</p>
            <Field label="Card record (JSON)">
              <textarea spellCheck={false} value={editor} onChange={(event) => setEditor(event.target.value)} />
            </Field>
            <div className={styles.actions}>
              <ActionButton disabled={saving || !changed} onClick={() => void saveCard()}>{saving ? "Saving…" : "Save card"}</ActionButton>
              <button type="button" disabled={saving || !changed} onClick={() => setEditor(JSON.stringify(card, null, 2))}>Discard edits</button>
              <button type="button" disabled={saving} className={styles.danger} onClick={() => void restore()}>Restore original</button>
            </div>
          </section>}
          {activeTab === "rolling" && card.type === "Character" && rolling && <section role="tabpanel" id="administrator-panel-rolling" aria-labelledby="administrator-tab-rolling" className={styles.editorSection}>
            <h3>Rolling properties</h3>
            <p>Adjust this Bakugan&apos;s probability checks for newly created matches. Existing match snapshots and replays are unchanged.</p>
            <Field label="Roll accuracy (%)">
              <input type="number" min={0} max={100} step={1} value={rollAccuracy} onChange={(event) => setRollAccuracy(event.target.value)} />
            </Field>
            <p>Default: {rolling.defaultRollAccuracy}%. The chance of passing the initial accuracy check; the simulation may still affect which BakuCore is collected.</p>
            <Field label="Double Core chance (%)">
              <input type="number" min={0} max={100} step={1} value={doubleCoreChance} onChange={(event) => setDoubleCoreChance(event.target.value)} />
            </Field>
            <p>Default: {rolling.defaultDoubleCoreChance}%. Chance of attempting a second Core pickup when an eligible second Core is present.</p>
            {!rollingValid && <p role="alert">Enter whole-number percentages between 0 and 100 for both properties.</p>}
            <div className={styles.actions}>
              <ActionButton disabled={rollingSaving || !rollingChanged || !rollingValid} onClick={() => void saveRolling()}>{rollingSaving ? "Saving…" : "Save rolling properties"}</ActionButton>
              <button type="button" disabled={rollingSaving || !rollingChanged} onClick={() => { setRollAccuracy(String(rolling.rollAccuracy)); setDoubleCoreChance(String(rolling.doubleCoreChance)); }}>Discard edits</button>
              <button type="button" disabled={rollingSaving || (rolling.rollAccuracy === rolling.defaultRollAccuracy && rolling.doubleCoreChance === rolling.defaultDoubleCoreChance)} className={styles.danger} onClick={() => void restoreRolling()}>Restore defaults</button>
            </div>
          </section>}

        </div>
      </div>
    </div>
  </AdminModal>;
}

export function AdminCardEditor({card,onClose}:{card:GameCard;onClose:()=>void}){
 const [data,setData]=useState<{cards:GameCard[];rollingSettings:RollingSettings[]}|null>(null);
 const [error,setError]=useState("");
 const reload=useCallback(async()=>{try{setData(await request("cards"));setError("");}catch(e){setError(e instanceof Error?e.message:"Unable to load card.");}},[]);
 useEffect(()=>{void reload()},[reload]);
 if(!data)return <AdminModal title={card.displayName} onClose={onClose}>{error?<p role="alert">{error}</p>:<p role="status">Loading card properties…</p>}{error&&<ActionButton onClick={()=>void reload()}>Retry</ActionButton>}</AdminModal>;
 const current=data.cards.find(c=>c.catalogId===card.catalogId)??card;
 return <AdministratorInspector card={current} rolling={data.rollingSettings.find(item=>item.catalogId===card.catalogId)} onClose={onClose} onSaved={reload}/>;
}
