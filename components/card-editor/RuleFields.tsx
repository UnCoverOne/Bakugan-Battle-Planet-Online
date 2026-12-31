"use client";
import {useId,useState} from "react";
import {ActionButton,Field} from "../design-system/primitives";
import {LucideIcon} from "../design-system/LucideIcon";
import {defaultRuleValue,isRuleObject,resolveRuleSchema,ruleVariantLabel,ruleVariants,safeRuleKey,selectRuleVariant,type RuleSchema} from "../../lib/content/rule-authoring-schema";
import styles from "./RuleFields.module.css";
import {MechanicPicker} from "./MechanicPicker";
import {fieldOrder,human as logicHuman,replaceVariant} from "./rule-logic";

type Props={schema:RuleSchema;value:unknown;onChange:(value:unknown)=>void;label:string;depth?:number;disabled?:boolean;hideFields?:readonly string[];compact?:boolean};
const human=(value:string)=>value.replace(/([a-z0-9])([A-Z])/g,"$1 $2").replace(/[-_]/g," ").replace(/^./,s=>s.toUpperCase());
const itemLabel=(value:unknown,fallback:string)=>isRuleObject(value)?human(String(value.kind??value.label??value.id??fallback)):typeof value==="string"?human(value):fallback;
function without(record:Record<string,unknown>,key:string){const next={...record};delete next[key];return next;}
function newEntry(schema:RuleSchema){
  const value=defaultRuleValue(schema);
  if(isRuleObject(value)&&schema.kind==="ref"&&["AbilityDefinition","RuleInstruction"].includes(schema.name)){
    value.id=(schema.name==="AbilityDefinition"?"ability":"instruction")+"-"+crypto.randomUUID().slice(0,8);
  }
  return value;
}
export function RuleField({schema,value,onChange,label,depth=0,disabled=false,hideFields=[],compact=false}:Props){
  const node=resolveRuleSchema(schema);
  const display=compact?logicHuman:human;
  const [picking,setPicking]=useState(false);
  const props={depth:depth+1,disabled,compact};
  if(depth>32)return <div role="alert">This nested value exceeds the editor depth limit.</div>;
  if(node.kind==="union"){
    const variants=ruleVariants(node),match=selectRuleVariant(variants,value);
    const selected=match<0&&value===null?variants.findIndex(option=>option.kind==="number"):match;
    const allLiterals=variants.every(option=>option.kind==="literal");
    const fixedNumber=compact&&selected>=0&&resolveRuleSchema(variants[selected]).kind==="number"&&variants.some(variant=>resolveRuleSchema(variant).kind==="object");
    if(fixedNumber)return <div className={styles.group}>
      <RuleField {...props} schema={variants[selected]} value={value} onChange={onChange} label={label}/>
      <ActionButton type="button" size="compact" tone="quiet" disabled={disabled} onClick={()=>setPicking(!picking)}>Use dynamic value <LucideIcon name="chevron-down" size={14}/></ActionButton>
      {picking&&<MechanicPicker schema={schema} label={"Value for "+label.toLowerCase()} current={selected} onCancel={()=>setPicking(false)} onSelect={variant=>{if(variant!==variants[selected])onChange(replaceVariant(variant,value));setPicking(false);}}/>}
    </div>;
    return <div className={styles.group}>
      {variants.length>12?<>
        <Field label={allLiterals?label:label+" type"}><ActionButton type="button" tone="secondary" disabled={disabled} onClick={()=>setPicking(!picking)}>{selected>=0?display(ruleVariantLabel(variants[selected])):"Select a supported value"}<LucideIcon name="chevron-down" size={16}/></ActionButton></Field>
        {picking&&<MechanicPicker schema={schema} label={"Select "+label.toLowerCase()} current={selected} onCancel={()=>setPicking(false)} onSelect={variant=>{if(variant!==variants[selected])onChange(allLiterals?newEntry(variant):replaceVariant(variant,value));setPicking(false);}}/>}
      </>:<Field label={allLiterals?label:label+" type"}>
        <select data-bb-control="field" disabled={disabled} value={selected<0?"":String(selected)} onChange={event=>{const index=Number(event.target.value);if(event.target.value!==""&&variants[index])onChange(allLiterals?newEntry(variants[index]):replaceVariant(variants[index],value));}}>
          {selected<0&&<option value="">Select a supported value</option>}
          {variants.map((variant,index)=><option key={index} value={index}>{display(ruleVariantLabel(variant))}</option>)}
        </select>
      </Field>}
      {selected>=0&&!allLiterals&&variants[selected].kind!=="literal"&&<RuleField {...props} hideFields={hideFields} schema={variants[selected]} value={value} onChange={onChange} label={label}/>}
      {selected<0&&<p role="alert">The stored value does not match the current typed model. Select a replacement deliberately.</p>}
    </div>;
  }
  if(node.kind==="literal")return <div className={styles.literal}><span>{label}</span><strong>{display(String(node.value))}</strong></div>;
  if(node.kind==="boolean")return <label className={styles.check}><input data-bb-control="choice" type="checkbox" checked={value===true} disabled={disabled} onChange={event=>onChange(event.target.checked)}/>{label}</label>;
  if(node.kind==="number")return <Field label={label}><input data-bb-control="field" type="number" step="any" disabled={disabled} value={typeof value==="number"&&Number.isFinite(value)?value:""} onChange={event=>onChange(event.target.value===""?null:Number(event.target.value))}/></Field>;
  if(node.kind==="string")return <Field label={label}>{label==="Source text"||label==="Note"||label==="Effect text"?<textarea data-bb-control="field" rows={3} disabled={disabled} value={typeof value==="string"?value:""} onChange={event=>onChange(event.target.value)}/>:<input data-bb-control="field" disabled={disabled} value={typeof value==="string"?value:""} onChange={event=>onChange(event.target.value)}/>}</Field>;
  if(node.kind==="array")return <RuleList {...props} item={node.item} value={value} onChange={onChange} label={label}/>;
  if(node.kind==="record")return <RuleRecord {...props} item={node.item} value={value} onChange={onChange} label={label}/>;
  if(node.kind==="object"){
    const record=isRuleObject(value)?value:{};
    const aliases=node.fields.some(field=>field.name==="effects")&&node.fields.some(field=>field.name==="actions");
    const fields=node.fields.filter(field=>!(aliases&&field.name==="actions")&&field.name!=="reviewed"&&!hideFields.includes(field.name)).sort((a,b)=>compact?fieldOrder(a.name)-fieldOrder(b.name):0);
    const instruction=aliases&&fields.some(field=>field.name==="sourceText");
    const technical=fields.filter(field=>(instruction&&["id","sourceText"].includes(field.name)||compact&&["id","sourceText"].includes(field.name)&&!node.fields.some(f=>f.name==="selector"))&&(!field.optional||record[field.name]!==undefined));
    const visibleFields=fields.filter(field=>!technical.includes(field));
    const optional=fields.filter(field=>field.optional&&record[field.name]===undefined);
    const unknown=Object.keys(record).filter(key=>!node.fields.some(field=>field.name===key)&&record[key]!==undefined);
    return <fieldset className={compact?styles.compactObject:styles.object} disabled={disabled} aria-label={compact?label:undefined}>
      {!compact&&<legend>{label}</legend>}
      {visibleFields.filter(field=>!field.optional||record[field.name]!==undefined).map(field=><div key={field.name} className={styles.field}>
        {field.optional&&<ActionButton size="icon" type="button" className={styles.removeField} tone="quiet" aria-label={"Remove "+human(field.name)} onClick={()=>onChange(without(record,field.name))}>{compact?<LucideIcon name="x" size={14}/>:"Remove"}</ActionButton>}
        <RuleField {...props} schema={field.schema} value={record[field.name]} label={compact?logicHuman(field.name):human(field.name)} onChange={next=>onChange({...record,[field.name]:next})}/>
      </div>)}
      {technical.length>0&&<details className={styles.technical}><summary>Technical properties</summary>{technical.map(field=><div key={field.name} className={styles.field}>{field.optional&&<ActionButton type="button" tone="quiet" onClick={()=>onChange(without(record,field.name))}>Remove {human(field.name)}</ActionButton>}<RuleField {...props} schema={field.schema} value={record[field.name]} label={compact?logicHuman(field.name):human(field.name)} onChange={next=>onChange({...record,[field.name]:next})}/></div>)}</details>}
      {optional.length>0&&<Field label={"Add optional field to "+label}><select data-bb-control="field" value="" onChange={event=>{const field=optional.find(f=>f.name===event.target.value);if(field)onChange({...record,[field.name]:newEntry(field.schema)});}}><option value="">Choose field…</option>{optional.map(field=><option key={field.name} value={field.name}>{human(field.name)}</option>)}</select></Field>}
      {unknown.map(key=><div key={key} className={styles.warning} role="alert">Unsupported field: {key}<ActionButton type="button" tone="quiet" onClick={()=>onChange(without(record,key))}>Remove field</ActionButton></div>)}
    </fieldset>;
  }
  return <p role="alert">This field requires a developer review; the editor cannot safely represent it.</p>;
}
function RuleList({item,value,onChange,label,depth,disabled}:{item:RuleSchema;value:unknown;onChange:(value:unknown)=>void;label:string;depth:number;disabled:boolean}){
  const values=Array.isArray(value)?value:[];
  const [drag,setDrag]=useState<number|null>(null);
  const reorder=(from:number,to:number)=>{if(disabled||from===to||from<0||to<0||from>=values.length||to>=values.length)return;const next=[...values];const [entry]=next.splice(from,1);next.splice(to,0,entry);onChange(next);};
  const duplicate=(index:number)=>{const copy=structuredClone(values[index]);if(label==="Instructions"&&isRuleObject(copy)&&typeof copy.id==="string")copy.id="instruction-"+crypto.randomUUID().slice(0,12);const next=[...values];next.splice(index+1,0,copy);onChange(next);};
  const move=(index:number,offset:number)=>{const copy=[...values];[copy[index],copy[index+offset]]=[copy[index+offset],copy[index]];onChange(copy);};
  const itemName=label==="Abilities"?"ability":label==="Instructions"?"instruction":label==="Choices"?"choice":label==="Effects"?"effect":"item";
  return <section className={styles.list} aria-label={label}>
    <div className={styles.listHeader}><strong>{label} ({values.length})</strong><ActionButton type="button" tone="secondary" disabled={disabled||values.length>=500} onClick={()=>onChange([...values,newEntry(item)])}>Add {itemName}</ActionButton></div>
    {!values.length&&<p className={styles.muted}>No {label.toLowerCase()}.</p>}
    {values.map((entry,index)=><details key={isRuleObject(entry)&&typeof entry.id==="string"?entry.id:index} className={styles.entry} open={index===0||undefined} onDragOver={event=>{if(drag!==null&&!disabled)event.preventDefault();}} onDrop={event=>{event.preventDefault();event.stopPropagation();if(drag!==null)reorder(drag,index);setDrag(null);}}>
      <summary>{index+1}. {itemLabel(entry,human(itemName))}{label==="Instructions"&&isRuleObject(entry)&&Array.isArray(entry.effects)&&<small>{entry.effects.map(effect=>itemLabel(effect,"Effect")).join(" · ")}</small>}</summary>
      <div className={styles.entryBody}>
        <div className={styles.listActions}>
          <button type="button" className={styles.dragHandle} draggable={!disabled} disabled={disabled} aria-label="Drag to reorder" title="Drag to reorder" onDragStart={event=>{setDrag(index);event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",String(index));}} onDragEnd={()=>setDrag(null)}><LucideIcon name="list" size={16}/></button>
          {["Instructions","Effects"].includes(label)&&<ActionButton size="icon" type="button" tone="quiet" disabled={disabled||values.length>=500} aria-label={"Duplicate "+itemName+" "+(index+1)} onClick={()=>duplicate(index)}><LucideIcon name="copy" size={16}/></ActionButton>}
          <ActionButton size="icon" type="button" tone="quiet" disabled={disabled||index===0} onClick={()=>move(index,-1)} aria-label={"Move "+itemName+" "+(index+1)+" up"}><LucideIcon name="arrow-up" size={16}/></ActionButton>
          <ActionButton size="icon" type="button" tone="quiet" disabled={disabled||index===values.length-1} onClick={()=>move(index,1)} aria-label={"Move "+itemName+" "+(index+1)+" down"}><LucideIcon name="arrow-down" size={16}/></ActionButton>
          <ActionButton size="icon" type="button" tone="danger" disabled={disabled} onClick={()=>onChange(values.filter((_,i)=>i!==index))} aria-label={"Remove "+itemName+" "+(index+1)}><LucideIcon name="trash-2" size={16}/></ActionButton>
        </div>
        <RuleField schema={item} value={entry} onChange={next=>onChange(values.map((old,i)=>i===index?next:old))} label={human(itemName)+" "+(index+1)} depth={depth} disabled={disabled}/>
      </div>
    </details>)}
  </section>;
}
function RuleRecord({item,value,onChange,label,depth,disabled}:{item:RuleSchema;value:unknown;onChange:(value:unknown)=>void;label:string;depth:number;disabled:boolean}){
  const id=useId(),[key,setKey]=useState("");
  const record=isRuleObject(value)?value:{};
  return <fieldset className={styles.object} disabled={disabled}><legend>{label}</legend>
    {Object.entries(record).map(([name,entry])=><div className={styles.field} key={name}><RuleField schema={item} value={entry} label={human(name)} onChange={next=>onChange({...record,[name]:next})} depth={depth} disabled={disabled}/><ActionButton type="button" tone="quiet" onClick={()=>onChange(without(record,name))}>Remove {name}</ActionButton></div>)}
    <label htmlFor={id}>New entry key</label><input className="bb-field" id={id} value={key} onChange={event=>setKey(event.target.value)}/><ActionButton type="button" tone="secondary" disabled={!safeRuleKey(key)||Object.hasOwn(record,key)} onClick={()=>{onChange({...record,[key]:newEntry(item)});setKey("");}}>Add entry</ActionButton>
  </fieldset>;
}

