"use client";
import {Field,ActionButton} from "../design-system/primitives";
import {cardCollectorLabel,cardSetCode,CARD_SET_INFO} from "../../lib/content/catalogue";
import type {CardDraft} from "../../lib/content/card-authoring";
import type {GameCard,CoreType,Faction} from "../../lib/game";
import styles from "../routes/AdministratorCardManagement.module.css";

const factions: Faction[]=["Aquos","Pyrus","Darkus","Haos","Ventus","Aurelus"];
const types:GameCard["type"][]=["Action","Flip","Flip Hero","Hero","Baku-Gear","Evo","Character"];
const cores:CoreType[]=["Fist","Flaming Fist","Shield","Magic Shield","Helix"];
const rarities=["Common","Rare","Super Rare","Awesome Rare","Bakugan Elite","Character Card","Epic Character","Promo","N/A"];
export function CardPropertiesEditor({draft,onChange,disabled}:{draft:CardDraft;onChange:(patch:Partial<CardDraft>)=>void;disabled:boolean}){
  const combat=draft.type==="Character"||draft.type==="Evo";
  const set=cardSetCode(draft);
  return <section className={styles.editorSection}>
    <h3>Card properties</h3>
    <div className={styles.identity}><span>Printing <strong>{draft.id}</strong></span><span>{CARD_SET_INFO[set].name} · {cardCollectorLabel({...draft,catalogId:draft.id})}</span></div>
    <p className={styles.hint}>Identity and collector number are fixed. Gameplay changes are development drafts, not live overrides.</p>
    <fieldset className={styles.fields} disabled={disabled}><legend>Characteristics</legend>
      <Field label="Display name"><input value={draft.displayName} onChange={e=>onChange({displayName:e.target.value})}/></Field>
      <Field label="Internal name"><input value={draft.name} onChange={e=>onChange({name:e.target.value})}/></Field>
      <Field label="Card type"><select value={draft.type} onChange={e=>{const type=e.target.value as GameCard["type"];onChange({type,...(type!=="Character"&&type!=="Evo"?{bPower:null,damage:null,coreTypes:[]}:{}),...(type!=="Evo"?{evolvesFrom:null}:{}),...(type!=="Baku-Gear"?{armorRating:undefined}:{})});}}>{types.map(value=><option key={value}>{value}</option>)}</select></Field>
      <Field label="Primary faction"><select value={draft.faction} onChange={e=>{const faction=e.target.value as Faction;onChange({faction,factions:[...new Set([faction,...draft.factions.filter(value=>value!==draft.faction)])]});}}>{factions.map(value=><option key={value}>{value}</option>)}</select></Field>
      <Field label="Rarity"><select value={draft.rarity} onChange={e=>onChange({rarity:e.target.value})}>{[...new Set([...rarities,draft.rarity])].map(value=><option key={value}>{value}</option>)}</select></Field>
      <Field label="Energy cost"><input inputMode="text" value={draft.cost==="X"||typeof draft.cost==="number"&&Number.isFinite(draft.cost)?draft.cost:""} onChange={e=>{const value=e.target.value.toUpperCase();onChange({cost:value==="X"?"X":value.trim()===""?NaN:Number(value)});}}/></Field>
      {combat&&<><Field label="B-Power"><input type="number" min={0} step={1} value={draft.bPower??""} onChange={e=>onChange({bPower:e.target.value===""?null:Number(e.target.value)})}/></Field><Field label="Damage Rating"><input type="number" min={0} step={1} value={draft.damage??""} onChange={e=>onChange({damage:e.target.value===""?null:Number(e.target.value)})}/></Field></>}
      {draft.type==="Baku-Gear"&&<Field label="Armor Rating"><input type="number" min={0} step={1} value={draft.armorRating??""} onChange={e=>onChange({armorRating:e.target.value===""?undefined:Number(e.target.value)})}/></Field>}
      {draft.type==="Evo"&&<Field label="Evolves from"><input value={draft.evolvesFrom??""} onChange={e=>onChange({evolvesFrom:e.target.value||null})}/></Field>}
      <div className={styles.full}><span className={styles.label}>Faction identity</span><div className={styles.chips}>{factions.map(faction=><label className={styles.check} key={faction}><input type="checkbox" disabled={faction===draft.faction} checked={draft.factions.includes(faction)} onChange={e=>onChange({factions:e.target.checked?[...draft.factions,faction]:draft.factions.filter(value=>value!==faction)})}/>{faction}</label>)}</div></div>
      {(combat||draft.coreTypes.length>0)&&<div className={styles.full}><span className={styles.label}>BakuCore indicators</span>
        {draft.coreTypes.map((core,index)=><div className={styles.coreRow} key={index}><Field label={"Indicator "+(index+1)}><select value={core} onChange={e=>onChange({coreTypes:draft.coreTypes.map((value,i)=>i===index?e.target.value as CoreType:value)})}>{cores.map(value=><option key={value}>{value}</option>)}</select></Field><ActionButton type="button" tone="quiet" onClick={()=>onChange({coreTypes:draft.coreTypes.filter((_,i)=>i!==index)})}>Remove</ActionButton></div>)}
        <ActionButton type="button" tone="secondary" disabled={draft.coreTypes.length>=2} onClick={()=>onChange({coreTypes:[...draft.coreTypes,"Fist"]})}>Add BakuCore indicator</ActionButton>
      </div>}
      {(combat||draft.fusionPairId)&&<><Field label="Fusion pair ID"><input value={draft.fusionPairId??""} onChange={e=>onChange({fusionPairId:e.target.value||undefined})}/></Field><Field label="Fusion face"><select value={draft.fusionFace??""} onChange={e=>onChange({fusionFace:e.target.value==="a"||e.target.value==="b"?e.target.value:undefined})}><option value="">None</option><option value="a">Front (A)</option><option value="b">Fused (B)</option></select></Field></>}
    </fieldset>
    <fieldset className={styles.fields} disabled={disabled}><legend>Artwork and reference metadata</legend>
      <Field label="Artwork path" className={styles.full}><input value={draft.art} onChange={e=>onChange({art:e.target.value})}/></Field>
      <Field label="Source" className={styles.full}><input value={draft.source??""} onChange={e=>onChange({source:e.target.value})}/></Field>
      <label className={styles.check+" "+styles.full}><input type="checkbox" checked={Boolean(draft.hasProvidedScan)} onChange={e=>onChange({hasProvidedScan:e.target.checked})}/>Provided scan available</label>
    </fieldset>
    <details><summary>Technical identity</summary><dl className={styles.identityDetails}><dt>Catalogue ID</dt><dd>{draft.id}</dd><dt>Stable slug</dt><dd>{draft.slug}</dd><dt>Construction identity</dt><dd>{draft.constructionIdentity}</dd></dl></details>
  </section>;
}
