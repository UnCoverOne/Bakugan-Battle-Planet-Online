"use client";
import {useId,useMemo,type ReactNode} from "react";
import {Field,ActionButton} from "../design-system/primitives";
import {LucideIcon} from "../design-system/LucideIcon";
import {GameSymbol} from "../cards/GameEffectText";
import {OriginalImage} from "../media/OriginalImage";
import {cardCollectorLabel,cardSetCode,CARD_SET_INFO,CONTROLLED_CATALOGUE} from "../../lib/content/catalogue";
import {CARDS} from "../../lib/data";
import {samePrintingProfile,constructionIdentityForCard} from "../../lib/content/construction-identity";
import {BAKUCORE_SYMBOLS} from "../../lib/reference";
import type {CardDraft,CardAuthoringIssue} from "../../lib/content/card-authoring";
import type {GameCard,CoreType,Faction} from "../../lib/game";
import styles from "../routes/AdministratorCardManagement.module.css";

const factions:Faction[]=["Aquos","Pyrus","Darkus","Haos","Ventus","Aurelus"];
const types:GameCard["type"][]=["Action","Flip","Flip Hero","Hero","Baku-Gear","Evo","Character","Geogan"];
const cores:CoreType[]=["Fist","Flaming Fist","Shield","Magic Shield","Helix"];
const rarities=["Common","Rare","Super Rare","Awesome Rare","Bakugan Elite","Character Card","Epic Character","Promo","N/A"];
function Property({field,issues,children,full=false}:{field:keyof CardDraft;issues:CardAuthoringIssue[];children:ReactNode;full?:boolean}){
  const messages=issues.filter(issue=>issue.field===field&&issue.severity!=="info");
  return <div data-editor-field={field} className={full?styles.full:styles.property} data-invalid={messages.some(issue=>issue.severity==="error")||undefined}>{children}{messages.map((issue,index)=><small key={issue.code+"-"+index} className={styles.fieldIssue} data-severity={issue.severity}>{issue.message}</small>)}</div>;
}
export function CardPropertiesEditor({draft,onChange,disabled,issues=[],allowReprintReview=false}:{draft:CardDraft;onChange:(patch:Partial<CardDraft>)=>void;disabled:boolean;issues?:CardAuthoringIssue[];allowReprintReview?:boolean}){
  const combat=draft.type==="Character"||draft.type==="Evo"||draft.type==="Geogan",set=cardSetCode(draft),id=useId();
  const names=useMemo(()=>[...new Set(CONTROLLED_CATALOGUE.filter(card=>card.type==="Character").map(card=>card.name))].sort(),[]);
  const pairs=useMemo(()=>[...new Set(CONTROLLED_CATALOGUE.flatMap(card=>card.fusionPairId?[card.fusionPairId]:[]))].sort(),[]);
  const reprintChoices=allowReprintReview&&!draft.fusionPairId?CARDS.filter(card=>card.catalogId!==draft.id&&!card.fusionPairId&&samePrintingProfile(draft,card,true)):[];
  const ownIdentity=constructionIdentityForCard({id:draft.id});
  const reprintOptions=new Map<string,string>([[ownIdentity,ownIdentity==="identity:"+draft.id?"Separate card":"Registered reprint"]]);
  for(const candidate of reprintChoices)reprintOptions.set(constructionIdentityForCard(candidate),candidate.catalogId.toUpperCase()+" · "+candidate.displayName);
  if(!reprintOptions.has(draft.constructionIdentity))reprintOptions.set(draft.constructionIdentity,"Current identity");
  const prop=(field:keyof CardDraft,children:ReactNode,full=false)=><Property field={field} issues={issues} full={full}>{children}</Property>;
  const factionIcon=(faction:Faction)=><OriginalImage src={"/assets/symbols/factions/"+faction.toLowerCase()+".png"} alt="" width={24} height={24}/>;
  return <section className={styles.editorSection}>
    <fieldset className={styles.fields} disabled={disabled}><legend>Card details</legend>
      {prop("displayName",<Field label="Display name"><input data-bb-control="field" value={draft.displayName} onChange={e=>onChange({displayName:e.target.value})}/></Field>,true)}
      {prop("type",<Field label="Card type"><select data-bb-control="field" value={draft.type} onChange={e=>{const type=e.target.value as GameCard["type"];onChange({type,...(type!=="Character"&&type!=="Evo"&&type!=="Geogan"?{bPower:null,damage:null,coreTypes:[]}:{}),...(type!=="Evo"?{evolvesFrom:null}:{}),...(type!=="Baku-Gear"?{armorRating:undefined}:{})});}}>{types.map(value=><option key={value}>{value}</option>)}</select></Field>)}
      {prop("rarity",<Field label="Rarity"><select data-bb-control="field" value={draft.rarity} onChange={e=>onChange({rarity:e.target.value})}>{[...new Set([...rarities,draft.rarity])].map(value=><option key={value}>{value}</option>)}</select></Field>)}
      {prop("faction",<><span className={styles.label}>Primary faction</span><div className={styles.iconChoices}>{factions.map(faction=><button type="button" key={faction} title={faction} aria-pressed={draft.faction===faction} onClick={()=>onChange({faction,factions:[...new Set([faction,...draft.factions.filter(value=>value!==draft.faction)])]})}>{factionIcon(faction)}<span>{faction}</span></button>)}</div></>,true)}
      {prop("factions",<><span className={styles.label}>Additional factions</span><div className={styles.iconChoices}>{factions.filter(faction=>faction!==draft.faction).map(faction=><button type="button" key={faction} title={faction} aria-pressed={draft.factions.includes(faction)} onClick={()=>onChange({factions:draft.factions.includes(faction)?draft.factions.filter(value=>value!==faction):[...draft.factions,faction]})}>{factionIcon(faction)}<span>{faction}</span></button>)}</div></>,true)}
    </fieldset>
    <fieldset className={styles.fields} disabled={disabled}><legend>Game characteristics</legend>
      {prop("cost",<Field label={<><GameSymbol token="[Energy]"/> Energy cost</>}><input data-bb-control="field" inputMode="text" value={draft.cost==="X"||typeof draft.cost==="number"&&Number.isFinite(draft.cost)?draft.cost:""} onChange={e=>{const value=e.target.value.toUpperCase();onChange({cost:value==="X"?"X":value.trim()===""?NaN:Number(value)});}}/></Field>)}
      {combat&&<>{prop("bPower",<Field label={<><GameSymbol token="[B]"/> B-Power</>}><input data-bb-control="field" type="number" min={0} step={1} value={draft.bPower??""} onChange={e=>onChange({bPower:e.target.value===""?null:Number(e.target.value)})}/></Field>)}{prop("damage",<Field label={<><GameSymbol token="[Damage Rating]"/> Damage Rating</>}><input data-bb-control="field" type="number" min={0} step={1} value={draft.damage??""} onChange={e=>onChange({damage:e.target.value===""?null:Number(e.target.value)})}/></Field>)}</>}
      {draft.type==="Geogan"&&prop("dropAccuracy",<Field label="Drop Accuracy (%)"><input data-bb-control="field" type="number" min={0} max={100} value={draft.dropAccuracy??95} onChange={e=>onChange({dropAccuracy:Number(e.target.value)})}/></Field>)}
      {draft.type==="Geogan"&&prop("doubleCoreChance",<Field label="Double Core Chance (%)"><input data-bb-control="field" type="number" min={0} max={100} value={draft.doubleCoreChance??5} onChange={e=>onChange({doubleCoreChance:Number(e.target.value)})}/></Field>)}
      {draft.type==="Baku-Gear"&&prop("armorRating",<Field label="Armor Rating"><input data-bb-control="field" type="number" min={0} step={1} value={draft.armorRating??""} onChange={e=>onChange({armorRating:e.target.value===""?undefined:Number(e.target.value)})}/></Field>)}
      {(combat||draft.coreTypes.length>0)&&prop("coreTypes",<><span className={styles.label}>BakuCore indicators</span>
        {draft.coreTypes.map((core,index)=><div className={styles.coreRow} key={index}><div className={styles.iconChoices} aria-label={"Indicator "+(index+1)}>{cores.map(value=><button type="button" key={value} title={value} aria-label={value+" for indicator "+(index+1)} aria-pressed={core===value} onClick={()=>onChange({coreTypes:draft.coreTypes.map((old,i)=>i===index?value:old)})}><GameSymbol token={BAKUCORE_SYMBOLS[value].token}/></button>)}</div><ActionButton size="icon" type="button" tone="quiet" aria-label={"Remove indicator "+(index+1)} onClick={()=>onChange({coreTypes:draft.coreTypes.filter((_,i)=>i!==index)})}><LucideIcon name="trash-2" size={18}/></ActionButton></div>)}
        <ActionButton type="button" tone="secondary" disabled={draft.coreTypes.length>=2} onClick={()=>onChange({coreTypes:[...draft.coreTypes,"Fist"]})}><LucideIcon name="plus" size={15}/> Add indicator</ActionButton></>,true)}
    </fieldset>
    {(combat||draft.fusionPairId)&&<fieldset className={styles.fields} disabled={disabled}><legend>Evolution & Fusion</legend>
      {draft.type==="Evo"&&prop("evolvesFrom",<Field label="Evolves from"><input data-bb-control="field" list={id+"-evolves"} value={draft.evolvesFrom??""} onChange={e=>onChange({evolvesFrom:e.target.value||null})}/><datalist id={id+"-evolves"}>{names.map(name=><option key={name} value={name}/>)}</datalist></Field>,true)}
      {prop("fusionPairId",<Field label="Fusion pair ID"><input data-bb-control="field" list={id+"-pairs"} value={draft.fusionPairId??""} onChange={e=>onChange({fusionPairId:e.target.value||undefined})}/><datalist id={id+"-pairs"}>{pairs.map(pair=><option key={pair} value={pair}/>)}</datalist></Field>)}
      {prop("fusionFace",<Field label="Fusion face"><select data-bb-control="field" value={draft.fusionFace??""} onChange={e=>onChange({fusionFace:e.target.value==="a"||e.target.value==="b"?e.target.value:undefined})}><option value="">None</option><option value="a">Front (A)</option><option value="b">Fused (B)</option></select></Field>)}
    </fieldset>}
    <fieldset className={styles.fields} disabled={disabled}><legend>Artwork & source</legend>
      {prop("art",<Field label="Artwork path"><input data-bb-control="field" value={draft.art} onChange={e=>onChange({art:e.target.value})}/></Field>,true)}
      {prop("source",<Field label="Source"><input data-bb-control="field" value={draft.source??""} onChange={e=>onChange({source:e.target.value})}/></Field>,true)}
      <label className={styles.check+" "+styles.full}><input data-bb-control="choice" type="checkbox" checked={Boolean(draft.hasProvidedScan)} onChange={e=>onChange({hasProvidedScan:e.target.checked})}/>Provided scan available</label>
    </fieldset>
    <div className={styles.identity}><h3>Printing</h3><dl className={styles.identityDetails}><dt>Catalogue ID</dt><dd>{draft.id}</dd><dt>Set</dt><dd>{CARD_SET_INFO[set].name} · {cardCollectorLabel({...draft,catalogId:draft.id})}</dd></dl></div>
    <details className={styles.ruleSection}><summary>Technical identity</summary>{allowReprintReview&&!draft.fusionPairId&&prop("constructionIdentity",<Field label="Canonical card / reprint"><select data-bb-control="field" disabled={disabled} value={draft.constructionIdentity} onChange={event=>onChange({constructionIdentity:event.target.value})}>{[...reprintOptions].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></Field>,true)}{prop("name",<Field label="Internal name"><input data-bb-control="field" disabled={disabled} value={draft.name} onChange={e=>onChange({name:e.target.value})}/></Field>)}<dl className={styles.identityDetails}><dt>Stable slug</dt><dd>{draft.slug}</dd><dt>Construction identity</dt><dd>{draft.constructionIdentity}</dd></dl></details>
  </section>;
}
