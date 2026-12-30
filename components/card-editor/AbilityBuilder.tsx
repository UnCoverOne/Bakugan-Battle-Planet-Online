"use client";
import {useEffect,useState} from "react";
import type {AbilityDefinition,RuleInstruction} from "../../lib/rules/model";
import {defaultRuleValue,ruleSchema,isRuleObject} from "../../lib/content/rule-authoring-schema";
import {ActionButton,Field} from "../design-system/primitives";
import {LucideIcon} from "../design-system/LucideIcon";
import {RuleField} from "./RuleFields";
import styles from "./RuleFields.module.css";

const human=(value:string)=>value.replace(/([a-z0-9])([A-Z])/g,"$1 $2").replace(/[-_]/g," ").replace(/^./,s=>s.toUpperCase());
const short=(value:unknown):string=>{
  if(!isRuleObject(value))return typeof value==="string"?human(value):String(value??"None");
  const kind=human(String(value.kind??value.event??"Rule"));
  const amount=typeof value.amount==="number"?value.amount:typeof value.count==="number"?value.count:typeof value.value==="number"?value.value:null;
  const scope=typeof value.scope==="string"?value.scope:typeof value.playerScope==="string"?value.playerScope:typeof value.relationship==="string"?value.relationship:"";
  return kind+(amount===null?"":" · "+amount)+(scope?" · "+human(scope):"");
};
const newId=(prefix:string)=>prefix+"-"+crypto.randomUUID().slice(0,12);
function newInstruction():RuleInstruction{
  const value=defaultRuleValue(ruleSchema("RuleInstruction")) as RuleInstruction;
  return {...value,id:newId("instruction")};
}
function duplicateAbility(value:AbilityDefinition):AbilityDefinition{
  const copy=structuredClone(value);
  return {...copy,id:newId("ability"),instructions:copy.instructions.map(instruction=>({...instruction,id:newId("instruction")}))};
}
const kinds:AbilityDefinition["kind"][]=["spell","triggered","activated","static","character","pre-payment"];
export function AbilityBuilder({value,onChange,disabled,focusAbility}:{value:AbilityDefinition[];onChange:(next:AbilityDefinition[])=>void;disabled:boolean;focusAbility?:{id:string;request:number}}){
  const [selected,setSelected]=useState<string|null>(null),[drag,setDrag]=useState<number|null>(null),[advanced,setAdvanced]=useState(false);
  useEffect(()=>{if(focusAbility){setSelected(focusAbility.id);setAdvanced(false);}},[focusAbility]);
  const index=Math.max(0,value.findIndex(ability=>ability.id===selected)),ability=value[index];
  const replace=(next:AbilityDefinition)=>onChange(value.map((item,i)=>i===index?next:item));
  const move=(from:number,to:number)=>{if(disabled||from===to||from<0||to<0||from>=value.length||to>=value.length)return;const next=[...value];const [item]=next.splice(from,1);next.splice(to,0,item);onChange(next);setSelected(item.id);};
  const add=()=>{const next={...defaultRuleValue(ruleSchema("AbilityDefinition")) as AbilityDefinition,id:newId("ability"),instructions:[newInstruction()]};onChange([...value,next]);setSelected(next.id);};
  return <section className={styles.builder} aria-label="Abilities">
    <div className={styles.listHeader}><h3>Abilities <small>{value.length}</small></h3><ActionButton type="button" tone="secondary" disabled={disabled||value.length>=500} onClick={add}><LucideIcon name="plus" size={16}/> Add ability</ActionButton></div>
    {value.length===0?<p className={styles.muted}>No abilities. Add an ability to define executable behaviour.</p>:<div className={styles.outline}>
      {value.map((item,i)=><div key={item.id+"-"+i} className={styles.abilityRow} data-active={index===i} onDragOver={event=>{if(drag!==null&&!disabled)event.preventDefault();}} onDrop={event=>{event.preventDefault();if(drag!==null)move(drag,i);setDrag(null);}}>
        <button type="button" className={styles.dragHandle} draggable={!disabled} disabled={disabled} title="Drag to reorder" aria-label="Drag to reorder ability" onDragStart={event=>{setDrag(i);event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",String(i));}} onDragEnd={()=>setDrag(null)}><LucideIcon name="list" size={18}/></button>
        <button type="button" className={styles.abilitySelect} aria-pressed={index===i} onClick={()=>setSelected(item.id)}><strong>{item.trigger?short(item.trigger):human(item.kind)}</strong><small>{item.instructions.flatMap(instruction=>instruction.effects.map(short)).join(" · ")||"No executable effects"}</small></button>
        <ActionButton size="icon" type="button" tone="quiet" aria-label={"Move ability "+(i+1)+" up"} disabled={disabled||i===0} onClick={()=>move(i,i-1)}><LucideIcon name="arrow-up" size={16}/></ActionButton>
        <ActionButton size="icon" type="button" tone="quiet" aria-label={"Move ability "+(i+1)+" down"} disabled={disabled||i===value.length-1} onClick={()=>move(i,i+1)}><LucideIcon name="arrow-down" size={16}/></ActionButton>
      </div>)}
    </div>}
    {ability&&<div className={styles.canvas}>
      <div className={styles.listHeader}><h3>{ability.trigger?short(ability.trigger):human(ability.kind)}</h3><div className={styles.listActions}>
        <ActionButton size="icon" type="button" tone="quiet" disabled={disabled||value.length>=500} aria-label="Duplicate ability" title="Duplicate ability" onClick={()=>{const copy=duplicateAbility(ability);const next=[...value];next.splice(index+1,0,copy);onChange(next);setSelected(copy.id);}}><LucideIcon name="copy" size={17}/></ActionButton>
        <ActionButton size="icon" type="button" tone="quiet" disabled={disabled} aria-label={"Remove ability "+(index+1)} title="Remove ability" onClick={()=>{onChange(value.filter((_,i)=>i!==index));setSelected(null);}}><LucideIcon name="trash-2" size={17}/></ActionButton>
        <ActionButton type="button" tone="quiet" aria-pressed={advanced} onClick={()=>setAdvanced(!advanced)}>{advanced?"Simple":"Advanced"}</ActionButton>
      </div></div>
      {advanced?<RuleField schema={ruleSchema("AbilityDefinition")} value={ability} label="Ability" onChange={next=>replace(next as AbilityDefinition)} disabled={disabled}/>:<>
        <Field label="Ability type"><select data-bb-control="field" disabled={disabled} value={ability.kind} onChange={event=>{const kind=event.target.value as AbilityDefinition["kind"];replace({...ability,kind,...(kind==="triggered"&&!ability.trigger?{trigger:defaultRuleValue(ruleSchema("TriggerDefinition")) as AbilityDefinition["trigger"]}:{})});}}>{kinds.map(kind=><option key={kind} value={kind}>{human(kind)}</option>)}</select></Field>
        {(ability.trigger||ability.kind==="triggered")?<RuleField schema={ruleSchema("TriggerDefinition")} value={ability.trigger} label="Trigger" disabled={disabled} onChange={trigger=>replace({...ability,trigger:trigger as AbilityDefinition["trigger"]})}/>:<ActionButton type="button" tone="secondary" disabled={disabled} onClick={()=>replace({...ability,trigger:defaultRuleValue(ruleSchema("TriggerDefinition")) as AbilityDefinition["trigger"]})}>Add trigger</ActionButton>}
        <RuleField schema={{kind:"array",item:ruleSchema("RuleInstruction")}} value={ability.instructions} label="Instructions" disabled={disabled} onChange={next=>replace({...ability,instructions:next as RuleInstruction[]})}/>
        {ability.presentationGrant&&<p className={styles.muted}>This ability includes a presentation grant. Edit it under Advanced.</p>}
      </>}
    </div>}
  </section>;
}
