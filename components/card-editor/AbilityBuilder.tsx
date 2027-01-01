"use client";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {defaultRuleValue,isRuleObject,resolveRuleSchema,ruleSchema,ruleVariants,synchronizeRuleAliases,validateRuleValue,type AuthoredRules,type RuleSchema} from "../../lib/content/rule-authoring-schema";
import {ActionButton} from "../design-system/primitives";
import {LucideIcon} from "../design-system/LucideIcon";
import {useConfirmation} from "../application/ConfirmationProvider";
import {RuleField} from "./RuleFields";
import {MechanicPicker} from "./MechanicPicker";
import {createScanSteps,flowChoice,flowCondition,flowEffect,isEmptyStep,moveFlowStep,projectGameplayFlow,type FlowStep} from "./gameplay-flow";
import type {RuleAction,RuleInstruction} from "../../lib/rules/model";
import {choiceLabels,duplicateRuleEntry,hasChoiceDependencies,human,issuePath,newRuleEntry,objectSchema,pathKey,readPath,replaceVariant,schemaAt,summary,visualFields,writePath,type RulePath} from "./rule-logic";
import styles from "./LogicWorkspace.module.css";

type Issue={field:string;message:string;severity:string};
type Props={value:AuthoredRules;onChange:(value:AuthoredRules)=>void;disabled:boolean;printedText:string;suggested?:AuthoredRules;issues:Issue[];onRegenerate:()=>void;onRestore:()=>void;focusIssue?:{message:string;request:number};reference?:ReactNode};
type Picker={path:RulePath;schema:RuleSchema;label:string;mode:"insert"|"replace"|"step";index?:number};
type Menu={path:RulePath;schema:RuleSchema;name:string};
type Snapshot={rules:AuthoredRules;selection:RulePath;nav:string};
// Session-local clipboard, explicitly operated by the editor; no persistence or system clipboard permission.
type RuleClipboard={schema:RuleSchema;entries:unknown[]};
let sessionClipboard:RuleClipboard|undefined;
const getSessionClipboard=()=>sessionClipboard;
function saveSessionClipboard(value:RuleClipboard){sessionClipboard=value;}
const maxEntries=500,maxHistory=40;
const isArray=(value:unknown):value is unknown[]=>Array.isArray(value);
const same=(a:RulePath,b:RulePath)=>pathKey(a)===pathKey(b);
const parentPath=(path:RulePath)=>path.slice(0,-1);
const normalize=(rules:AuthoredRules)=>synchronizeRuleAliases({...rules,provenance:{...rules.provenance,reviewed:false}});
const listName=(key:string)=>key==="abilities"?"ability":key==="instructions"?"instruction":key==="choices"?"choice":key==="costModifiers"||key==="components"?"cost":"effect";
const navFor=(rules:AuthoredRules,path:RulePath)=>path[0]==="abilities"?rules.abilities[Number(path[1])]?.id??"play":String(path[0]);
const fieldName=(name:string)=>name==="whenTrue"?"Then":name==="whenFalse"?"Otherwise":human(name);

export function AbilityBuilder({value,onChange,disabled,printedText,suggested,issues,onRegenerate,onRestore,focusIssue,reference}:Props){
  const confirm=useConfirmation();
  const [view,setView]=useState<"flow"|"technical">("flow"),[expandedFlow,setExpandedFlow]=useState<Set<string>>(new Set()),[flowMenu,setFlowMenu]=useState<string>();
  const [clipboard,setClipboard]=useState(getSessionClipboard);
  const copyToClipboard=(entry:RuleClipboard)=>{saveSessionClipboard(entry);setClipboard(entry);};
  const [nav,setNav]=useState(value.abilities[0]?.id??"play"),[selection,setSelection]=useState<RulePath>(value.abilities.length?["abilities",0]:["play"]);
  const [inspecting,setInspecting]=useState(false),[picker,setPicker]=useState<Picker>(),[menu,setMenu]=useState<Menu>(),[collapsed,setCollapsed]=useState<Set<string>>(new Set());
  const [past,setPast]=useState<Snapshot[]>([]),[future,setFuture]=useState<Snapshot[]>([]),[feedback,setFeedback]=useState("");
  const [inline,setInline]=useState<{path:RulePath;text:string}>(),[bulk,setBulk]=useState<{parent:RulePath;indices:number[]}>();
  const [drag,setDrag]=useState<RulePath>(),[drop,setDrop]=useState<string>(),[query,setQuery]=useState(""),[searchOpen,setSearchOpen]=useState(false),[showReference,setShowReference]=useState(false);
  const longPress=useRef<{timer:number;x:number;y:number}|undefined>(undefined),skipClick=useRef<{key:string;until:number}|undefined>(undefined);
  const workspace=useRef<HTMLElement>(null),inspector=useRef<HTMLElement>(null),previous=useRef(JSON.stringify(value)),lastEmitted=useRef<string|null>(null),lastSelected=useRef<HTMLElement|null>(null);
  const currentSignature=JSON.stringify(value);
  // External restore, import, or publication invalidates history, never replay a previous draft over it.
  useEffect(()=>{
    if(previous.current===currentSignature)return;
    previous.current=currentSignature;
    if(lastEmitted.current===currentSignature){lastEmitted.current=null;return;}
    setExpandedFlow(new Set());setFlowMenu(undefined);setPast([]);setFuture([]);setBulk(undefined);setMenu(undefined);setPicker(undefined);setCollapsed(new Set());setInspecting(false);
    setNav(value.abilities[0]?.id??"play");setSelection(value.abilities.length?["abilities",0]:["play"]);
  },[currentSignature,value]);
  const abilityIndex=value.abilities.findIndex(ability=>ability.id===nav),activePath:RulePath=abilityIndex>=0?["abilities",abilityIndex]:nav==="provenance"?["provenance"]:["play"];
  const activeSchema=schemaAt(value,activePath)??ruleSchema("CardPlayDefinition"),active=readPath(value,activePath);
  const selectedSchema=schemaAt(value,selection),selectedValue=readPath(value,selection),selectedObject=selectedSchema&&objectSchema(selectedSchema,selectedValue);
  const names=choiceLabels(value,abilityIndex<0?undefined:abilityIndex);
  const flowActive=view==="flow"&&abilityIndex>=0;
  const instructionPath:RulePath=[...activePath,"instructions"];
  const instructions=abilityIndex>=0?value.abilities[abilityIndex].instructions:[];
  const flowSteps=flowActive?projectGameplayFlow(instructions,names):[];
  const switchView=(next:"flow"|"technical")=>{setView(next);setMenu(undefined);setFlowMenu(undefined);setPicker(undefined);setBulk(undefined);setInspecting(false);setQuery("");setCollapsed(new Set());};

  const snapshot=():Snapshot=>({rules:value,selection,nav});
  const emit=(rules:AuthoredRules)=>{const next=normalize(rules);lastEmitted.current=JSON.stringify(next);onChange(next);};
  const select=(path:RulePath,open=true)=>{setSelection(path);setNav(navFor(value,path));setInspecting(open);setMenu(undefined);setPicker(undefined);};
  const commit=(next:AuthoredRules,path=selection,nextNav=navFor(next,path),open=inspecting)=>{
    if(disabled||JSON.stringify(normalize(next))===currentSignature)return;
    setPast(old=>[...old.slice(-(maxHistory-1)),snapshot()]);setFuture([]);emit(next);setSelection(path);setNav(nextNav);setInspecting(open);setMenu(undefined);setPicker(undefined);setInline(undefined);setBulk(undefined);setFlowMenu(undefined);setFeedback("");
  };
  const change=(path:RulePath,next:unknown)=>{
    if(path[0]==="abilities"&&path.length===2&&isRuleObject(next)&&next.kind==="triggered"&&!next.trigger)next={...next,trigger:defaultRuleValue(ruleSchema("TriggerDefinition"))};
    const old=readPath(value,path);
    if(isRuleObject(old)&&isRuleObject(next)&&typeof old.selector==="string"&&old.id!==next.id){
      // Choice slots carry engine meaning. Never rename downstream references automatically.
      void confirm({title:"Change choice reference?",consequence:"Existing effects still refer to the previous engine choice slot. Review dependent effects and update their references explicitly before publishing.",confirmLabel:"Change reference"}).then(accepted=>{if(accepted)commit(writePath(value,path,next),path,navFor(value,path),true);});return;
    }
    commit(writePath(value,path,next),path,navFor(value,path),true);
  };
  function restore(direction:"undo"|"redo"){
    if(disabled)return;const stack=direction==="undo"?past:future,entry=stack.at(-1);if(!entry)return;
    if(direction==="undo"){setPast(stack.slice(0,-1));setFuture(old=>[...old,snapshot()]);}else{setFuture(stack.slice(0,-1));setPast(old=>[...old,snapshot()]);}
    emit(entry.rules);setSelection(entry.selection);setNav(entry.nav);setBulk(undefined);setMenu(undefined);setPicker(undefined);setExpandedFlow(new Set());setFlowMenu(undefined);setCollapsed(new Set());setFeedback(direction==="undo"?"Change undone":"Change redone");
  }
  const navTo=(id:string)=>{setExpandedFlow(new Set());setFlowMenu(undefined);const index=value.abilities.findIndex(ability=>ability.id===id);select(index>=0?["abilities",index]:id==="provenance"?["provenance"]:["play"],false);setNav(id);setCollapsed(new Set());setBulk(undefined);setQuery("");};
  const focusPath=(path:RulePath)=>{setView("technical");setFlowMenu(undefined);select(path);setCollapsed(new Set());setQuery("");window.requestAnimationFrame(()=>{const row=Array.from(workspace.current?.querySelectorAll<HTMLElement>("[data-rule-path]")??[]).find(node=>node.dataset.rulePath===pathKey(path));if(row&&row.getClientRects().length)row.scrollIntoView({block:"nearest"});else inspector.current?.scrollIntoView({block:"start"});});};
  useEffect(()=>{
    if(!focusIssue)return;const path=issuePath(value,focusIssue.message)??(focusIssue.message.startsWith("Provenance")?["provenance"]:undefined);if(path)focusPath(path);
    // The request is an explicit navigation event, not reactive to draft edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[focusIssue]);
  const closeInspector=()=>{setInspecting(false);setPicker(undefined);setMenu(undefined);window.requestAnimationFrame(()=>{const row=Array.from(workspace.current?.querySelectorAll<HTMLElement>("[data-rule-path]")??[]).find(node=>node.dataset.rulePath===pathKey(selection));const button=row?.querySelector<HTMLElement>("button[aria-pressed]")??lastSelected.current;if(button?.isConnected){button.scrollIntoView({block:"nearest"});button.focus({preventScroll:true});}});};
  useEffect(()=>{if(inspecting&&workspace.current&&workspace.current.clientWidth<=680)inspector.current?.scrollIntoView({block:"start"});},[inspecting]);
  const safeguard=async(title:string,consequence:string)=>confirm({title,consequence,confirmLabel:"Continue"});
  const clearPress=()=>{if(longPress.current){window.clearTimeout(longPress.current.timer);longPress.current=undefined;}};
  useEffect(()=>()=>{if(longPress.current)window.clearTimeout(longPress.current.timer);},[]);
  const listFor=(path:RulePath)=>{const list=readPath(value,path);return isArray(list)?list:[];};
  const insert=(path:RulePath,index:number,entry:unknown)=>{
    const list=listFor(path);if(disabled||list.length>=maxEntries)return;const next=[...list];next.splice(index,0,entry);const target=[...path,index];commit(writePath(value,path,next),target,undefined,true);setCollapsed(new Set());
  };
  const startAdd=(path:RulePath,schema:RuleSchema,index:number)=>{
    if(disabled||listFor(path).length>=maxEntries)return;
    const node=resolveRuleSchema(schema);if(node.kind==="union"&&ruleVariants(node).some(variant=>resolveRuleSchema(variant).kind==="object")){
      setPicker({path,schema,index,label:"Add "+listName(String(path.at(-1))),mode:"insert"});setInspecting(true);setMenu(undefined);return;
    }
    let entry=newRuleEntry(schema);
    if(schema.kind==="ref"&&schema.name==="ChoiceSpec"&&isRuleObject(entry)){
      const used=new Set(Object.keys(choiceLabels(value,abilityIndex<0?undefined:abilityIndex)));
      const ids=ruleVariants(ruleSchema("CardChoiceId"));const available=ids.find(variant=>variant.kind==="literal"&&typeof variant.value==="string"&&!used.has(variant.value));
      if(available?.kind==="literal")entry={...entry,id:available.value};
      else{setFeedback("All available engine choice slots are in use. Review existing choices before adding another.");return;}
    }
    insert(path,index,entry);
  };
  const remove=async(path:RulePath)=>{
    if(disabled)return;const item=readPath(value,path),parent=parentPath(path),index=path.at(-1),list=readPath(value,parent);
    if(!await safeguard("Remove "+(typeof index==="number"?listName(String(parent.at(-1))):fieldName(String(index)))+"?",hasChoiceDependencies(item)?"This element may define or use a selection or previous result. Review dependent effects after removing it. You can undo the change.":"This removes the selected rule from the draft. You can undo the change."))return;
    if(typeof index==="number"&&isArray(list)){
      const next=list.filter((_,i)=>i!==index);const nextPath=next.length?[...parent,Math.min(index,next.length-1)]:parentPath(parent);
      commit(writePath(value,parent,next),nextPath.length?nextPath:["play"],undefined,false);setCollapsed(new Set());
    }else{commit(writePath(value,path,undefined),parent,undefined,true);}
  };
  const move=async(path:RulePath,to:number)=>{
    if(disabled)return;const parent=parentPath(path),from=path.at(-1),list=listFor(parent);
    if(typeof from!=="number"||from===to||to<0||to>=list.length)return;
    if(list.some(hasChoiceDependencies)&&!await safeguard("Reorder dependent rules?","Changing order can change choice availability or previous-result values. Review the sequence after moving it."))return;
    const next=[...list];const [item]=next.splice(from,1);next.splice(to,0,item);commit(writePath(value,parent,next),[...parent,to],undefined,inspecting);setCollapsed(new Set());
  };
  const duplicate=async(path:RulePath,schema:RuleSchema)=>{
    const index=path.at(-1),item=readPath(value,path);if(disabled||typeof index!=="number"||schema.kind==="ref"&&schema.name==="ChoiceSpec")return;
    if(hasChoiceDependencies(item)&&!await safeguard("Duplicate dependent rules?","The copy keeps engine choice references. Verify choice IDs and dependencies before publishing."))return;
    insert(parentPath(path),index+1,duplicateRuleEntry(schema,item));
  };
  const paste=async(path:RulePath,schema:RuleSchema,index:number)=>{
    if(!clipboard||disabled)return;const entries=clipboard.entries,list=listFor(path);if(entries.some(item=>validateRuleValue(schema,item).length)||list.length+entries.length>maxEntries){setFeedback("The copied rules are not compatible with this list or exceed its capacity.");return;}
    if(hasChoiceDependencies(entries)&&!await safeguard("Paste dependent rules?","The copied rules retain engine choice references. Verify their referenced selections in this card."))return;
    const next=[...list];next.splice(index,0,...entries.map(item=>duplicateRuleEntry(schema,item)));commit(writePath(value,path,next),[...path,index],undefined,true);setCollapsed(new Set());
  };
  const toggleBulk=(path:RulePath)=>{const index=path.at(-1),parent=parentPath(path);if(typeof index!=="number")return;
    setBulk(current=>{const indices=current&&same(current.parent,parent)?current.indices:[];return {parent,indices:indices.includes(index)?indices.filter(i=>i!==index):[...indices,index].sort((a,b)=>a-b)};});setMenu(undefined);};
  const bulkAction=async(action:"up"|"down"|"delete"|"copy",path:RulePath,schema:RuleSchema)=>{
    if(!bulk||!same(bulk.parent,path)||!bulk.indices.length||disabled&&action!=="copy")return;
    const list=listFor(path),indices=bulk.indices.filter(i=>i>=0&&i<list.length),selected=indices.map(i=>list[i]);if(!indices.length)return;
    if(action==="copy"){copyToClipboard({schema,entries:structuredClone(selected)});setFeedback(`${selected.length} rules copied.`);setBulk(undefined);return;}
    if(action==="delete"){
      if(!await safeguard(`Remove ${indices.length} rules?`,hasChoiceDependencies(selected)?"These rules may define choices or depend on earlier results. Review dependent effects after removing them.":"The selected rules will be removed from the draft. You can undo the change."))return;
      const next=list.filter((_,i)=>!indices.includes(i));commit(writePath(value,path,next),next.length?[...path,Math.min(indices[0],next.length-1)]:parentPath(path),undefined,false);setCollapsed(new Set());return;
    }
    if(action==="up"&&indices[0]===0||action==="down"&&indices.at(-1)===list.length-1)return;
    if(hasChoiceDependencies(list)&&!await safeguard("Reorder dependent rules?","Changing order can change choice availability or previous-result values. Review the sequence after moving it."))return;
    const next=[...list],direction=action==="up"?-1:1,ordered=action==="up"?indices:[...indices].reverse();for(const index of ordered)[next[index],next[index+direction]]=[next[index+direction],next[index]];
    const moved=indices.map(index=>index+direction);commit(writePath(value,path,next),[...path,moved[0]],undefined,false);setBulk({parent:path,indices:moved});setCollapsed(new Set());
  };
  const toggleCollapse=(path:RulePath)=>setCollapsed(old=>{const next=new Set(old),key=pathKey(path);if(next.has(key))next.delete(key);else next.add(key);return next;});
  const actionMenu=(path:RulePath,schema:RuleSchema,name:string,removable:boolean)=>{
    const index=path.at(-1),parent=parentPath(path),list=listFor(parent),isList=typeof index==="number",choice=schema.kind==="ref"&&schema.name==="ChoiceSpec",union=resolveRuleSchema(schema).kind==="union";
    return <div className={styles.contextMenu} aria-label={name+" actions"}>
      <button type="button" onClick={()=>select(path)}>Edit properties</button>
      {union&&<button type="button" disabled={disabled} onClick={()=>{setSelection(path);setInspecting(true);setPicker({path,schema,label:"Replace "+name,mode:"replace"});setMenu(undefined);}}>Replace mechanic</button>}
      {isList&&<><button type="button" disabled={disabled||list.length>=maxEntries} onClick={()=>startAdd(parent,schema,index)}>Insert above</button><button type="button" disabled={disabled||list.length>=maxEntries} onClick={()=>startAdd(parent,schema,index+1)}>Insert below</button>
        <button type="button" disabled={disabled||index===0} onClick={()=>void move(path,index-1)}>Move up</button><button type="button" disabled={disabled||index===list.length-1} onClick={()=>void move(path,index+1)}>Move down</button>
        {!choice&&<button type="button" disabled={disabled||list.length>=maxEntries} onClick={()=>void duplicate(path,schema)}>Duplicate</button>}
        {parent[0]!=="abilities"||parent.length>1?<button type="button" onClick={()=>toggleBulk(path)}>Select multiple</button>:null}
        <button type="button" onClick={()=>{copyToClipboard({schema,entries:[structuredClone(readPath(value,path))]});setFeedback("Rule copied. Use Paste in a compatible list.");setMenu(undefined);}}>Copy</button>
        <button type="button" disabled={disabled||!clipboard||list.length>=maxEntries} onClick={()=>void paste(parent,schema,index+1)}>Paste below</button></>}
      {removable&&<button type="button" className={styles.danger} disabled={disabled} onClick={()=>void remove(path)}>Delete {name}</button>}
    </div>;
  };
  function renderList(path:RulePath,schema:RuleSchema,label:string,depth:number){
    const node=resolveRuleSchema(schema);if(node.kind!=="array")return null;const list=listFor(path),name=listName(String(path.at(-1)));
    return <div className={styles.sequence} key={pathKey(path)} data-empty={list.length===0}>
      <div className={styles.groupHeader}>{list.length>0&&<span>{label} <small>{list.length}</small></span>}<button type="button" className={styles.addButton} disabled={disabled||list.length>=maxEntries} onClick={()=>startAdd(path,node.item,list.length)} aria-label={"Add "+name+" to "+label}><LucideIcon name="plus" size={15}/><span>Add {name}</span></button></div>
      {bulk&&same(bulk.parent,path)&&<div className={styles.bulkBar} aria-label="Selected rules"><strong>{bulk.indices.length} selected</strong><button type="button" disabled={disabled||!bulk.indices.length||bulk.indices[0]===0} onClick={()=>void bulkAction("up",path,node.item)} aria-label="Move selected rules up"><LucideIcon name="arrow-up" size={15}/></button><button type="button" disabled={disabled||!bulk.indices.length||bulk.indices.at(-1)===list.length-1} onClick={()=>void bulkAction("down",path,node.item)} aria-label="Move selected rules down"><LucideIcon name="arrow-down" size={15}/></button><button type="button" disabled={!bulk.indices.length} onClick={()=>void bulkAction("copy",path,node.item)} aria-label="Copy selected rules"><LucideIcon name="copy" size={15}/></button><button type="button" disabled={disabled||!bulk.indices.length} onClick={()=>void bulkAction("delete",path,node.item)} aria-label="Delete selected rules"><LucideIcon name="trash-2" size={15}/></button><button type="button" onClick={()=>setBulk(undefined)} aria-label="Exit multiple selection"><LucideIcon name="x" size={15}/></button></div>}
      {list.map((item,index)=>renderNode([...path,index],node.item,item,name,true,depth))}
      {clipboard&&clipboard.entries.every(item=>validateRuleValue(node.item,item).length===0)&&<button type="button" className={styles.addButton} disabled={disabled||list.length>=maxEntries} onClick={()=>void paste(path,node.item,list.length)}>Paste {name}</button>}
    </div>;
  }
  function renderChildren(path:RulePath,schema:RuleSchema,item:unknown,depth:number){
    if(depth>32)return <p className={styles.empty}>Select the parent to edit deeply nested values.</p>;
    return visualFields(schema,item).map(field=>{
      const childPath=[...path,field.name],child=readPath(item,[field.name]),node=resolveRuleSchema(field.schema);
      if(node.kind==="array"){
        if(field.optional&&child===undefined)return <button type="button" key={field.name} disabled={disabled} className={styles.addButton} onClick={()=>{commit(writePath(value,childPath,[]),path,undefined,false);}}><LucideIcon name="plus" size={14}/> Add {fieldName(field.name).toLowerCase()}</button>;
        if(!field.optional&&field.name!=="whenTrue"&&field.name!=="whenFalse")return renderList(childPath,field.schema,fieldName(field.name),depth);
        return <div className={field.name==="whenTrue"||field.name==="whenFalse"?styles.branch:undefined} key={field.name}>{renderList(childPath,field.schema,fieldName(field.name),depth)}{field.optional&&<button type="button" className={styles.addButton} disabled={disabled} onClick={()=>void remove(childPath)}>Remove {fieldName(field.name).toLowerCase()}</button>}</div>;
      }
      if(child===undefined&&field.optional)return null;
      if(child===undefined)return <button type="button" key={field.name} className={styles.addButton} disabled={disabled} onClick={()=>change(childPath,field.name==="trigger"?defaultRuleValue(field.schema):{kind:"always"})}><LucideIcon name="plus" size={14}/> Add {fieldName(field.name).toLowerCase()}</button>;
      // An unconditional instruction remains editable, but its no-op condition is a small insertion affordance.
      if(field.name==="condition"&&isRuleObject(child)&&child.kind==="always")return <button type="button" key={field.name} className={styles.addButton} onClick={()=>select(childPath)}><LucideIcon name="plus" size={14}/> Set condition</button>;
      return renderNode(childPath,field.schema,child,field.name==="trigger"?"trigger":"condition",field.optional,depth);
    });
  }
  const toggleFlow=(step:FlowStep)=>setExpandedFlow(old=>{const next=new Set(old);if(next.has(step.key))next.delete(step.key);else next.add(step.key);return next;});
  const openStepPicker=(index=instructions.length)=>{
    if(disabled||abilityIndex<0||instructions.length>=maxEntries)return;
    setPicker({path:instructionPath,schema:ruleSchema("RuleAction"),label:"Add step",mode:"step",index});setInspecting(true);setFlowMenu(undefined);
  };
  const addFlowSteps=(entries:RuleInstruction[],editEffect=false)=>{
    if(disabled||abilityIndex<0)return;
    const empty=instructions.length===1&&isEmptyStep(instructions[0]);
    const start=empty?0:Math.min(instructions.length,picker?.index??instructions.length);
    if((empty?0:instructions.length)+entries.length>maxEntries){setFeedback("The ability cannot contain more steps.");return;}
    const next=empty?[...entries]:[...instructions.slice(0,start),...entries,...instructions.slice(start)];
    const path=[...instructionPath,start,...(editEffect?["effects",0]:[])];
    commit(writePath(value,instructionPath,next),path,undefined,editEffect);
    setExpandedFlow(new Set());
  };
  const flowEdit= (step:FlowStep)=>{setView("technical");setCollapsed(new Set());setFlowMenu(undefined);select([...instructionPath,step.start]);};
  const flowOperation=async(step:FlowStep,index:number,action:"up"|"down"|"duplicate"|"delete"|"copy")=>{
    const group=instructions.slice(step.start,step.start+step.count);
    if(action==="copy"){copyToClipboard({schema:ruleSchema("RuleInstruction"),entries:structuredClone(group)});setFeedback("Step copied.");setFlowMenu(undefined);return;}
    if(disabled)return;
    if(action==="up"||action==="down"){
      const direction=action==="up"?-1:1,neighbor=flowSteps[index+direction];if(!neighbor)return;
      if(instructions.some(hasChoiceDependencies)&&!await safeguard("Reorder dependent steps?","Changing order can change choice availability or previous results. The entire mechanic will move together."))return;
      const next=moveFlowStep(instructions,flowSteps,index,direction);
      commit(writePath(value,instructionPath,next),[...instructionPath,direction===-1?neighbor.start:step.start+neighbor.count],undefined,false);
    }else if(action==="delete"){
      if(!await safeguard("Delete "+step.title+"?","This removes the entire step and its underlying rules. Review dependent choices after removal. You can undo this change."))return;
      const next=instructions.filter((_,i)=>i<step.start||i>=step.start+step.count);
      commit(writePath(value,instructionPath,next),activePath,undefined,false);
    }else{
      if(instructions.length+step.count>maxEntries)return;
      if(hasChoiceDependencies(group)&&!await safeguard("Duplicate dependent step?","The copy keeps engine choice references. Verify choice dependencies before publishing."))return;
      const copies=group.map(item=>duplicateRuleEntry(ruleSchema("RuleInstruction"),item) as RuleInstruction);
      const next=[...instructions];next.splice(step.start+step.count,0,...copies);
      commit(writePath(value,instructionPath,next),[...instructionPath,step.start+step.count],undefined,false);
    }
    setExpandedFlow(new Set());
  };
  function renderFlow(){
    const ability=value.abilities[abilityIndex];
    const trigger=ability.trigger?summary(ability.trigger,names):undefined;
    return <div className={styles.flow}>
      <div className={styles.flowStart}><LucideIcon name="zap" size={17}/><button type="button" className={styles.flowStartButton} aria-label="Edit ability properties" onClick={()=>select(activePath)}>{trigger?.title??(ability.kind==="spell"?"When this card resolves":human(ability.kind))}{trigger?.detail&&<small>{trigger.detail}</small>}</button>{ability.trigger&&<button type="button" className={styles.iconButton} aria-label="Edit trigger" onClick={()=>focusPath([...activePath,"trigger"])}><LucideIcon name="pencil" size={15}/></button>}</div>
      {flowSteps.map((step,i)=>{
        const item=instructions[step.start],path=[...instructionPath,step.start],effectPath=[...path,"effects",0],effect=item.effects[0];
        const simple=step.kind==="instruction"&&item.condition.kind==="always"&&!item.choices.length&&item.effects.length===1&&!item.repeatWhileSelected&&!item.independentChoices;
        const amount=step.kind==="instruction"&&simple&&effect&&"amount" in effect&&typeof effect.amount==="number"&&(effect.kind==="draw"||effect.kind==="modify-stat"||effect.kind==="energize")?effect.amount:undefined;
        const open=expandedFlow.has(step.key)||Boolean(query);
        const invalid=instructions.slice(step.start,step.start+step.count).some(instruction=>validateRuleValue(ruleSchema("RuleInstruction"),instruction).length>0||!instruction.effects.length);
        const matches=!query||[step.title,step.detail,...instructions.slice(step.start,step.start+step.count).map(item=>JSON.stringify(item))].join(" ").toLowerCase().includes(query.toLowerCase());
        const icon=step.kind==="scan"?"eye":effect?.kind==="draw"?"layers":effect?.kind==="energize"?"zap":"waypoints";
        return <div className={styles.flowStep} key={step.key} data-flow-step={step.kind} data-match={query?matches:undefined}>
          <div className={styles.flowRow} data-rule-path={pathKey(simple?effectPath:path)}>
            <button type="button" className={styles.flowToggle} aria-expanded={open} aria-label={(open?"Collapse ":"Expand ")+step.title} onClick={()=>toggleFlow(step)}><LucideIcon name={open?"chevron-down":"chevron-right"} size={16}/></button>
            <LucideIcon name={icon} className={styles.flowGlyph} size={20}/>
            <button type="button" className={styles.flowTitle} aria-pressed={same(selection,simple?effectPath:path)} aria-label={step.kind==="scan"?"Scan details":(simple?"Edit ":"Show details for ")+step.title} onClick={()=>step.kind==="scan"?toggleFlow(step):simple?select(effectPath):toggleFlow(step)}><strong>{step.title}</strong>{step.detail&&<small>{step.detail}</small>}</button>
            {invalid&&<LucideIcon name="circle-alert" className={styles.invalid} size={17}/>}
            {amount!==undefined&&!disabled&&(inline&&same(inline.path,effectPath)?<input className={styles.inlineAmount} data-bb-control="field" type="number" aria-label="Quick edit amount" autoFocus value={inline.text} onChange={event=>setInline({path:effectPath,text:event.target.value})} onBlur={()=>{const number=Number(inline.text);if(inline.text.trim()&&Number.isFinite(number))commit(writePath(value,[...effectPath,"amount"],number),effectPath,undefined,false);setInline(undefined);}} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();event.currentTarget.blur();}if(event.key==="Escape"){event.preventDefault();event.stopPropagation();setInline(undefined);}}}/>:<button type="button" className={styles.flowQuick} aria-label={"Quick edit amount: "+step.title} onClick={()=>setInline({path:effectPath,text:String(amount)})}><LucideIcon name="pencil" size={15}/></button>)}
            <button type="button" className={styles.flowQuick} aria-expanded={flowMenu===step.key} aria-label={step.title+" actions"} onClick={()=>setFlowMenu(flowMenu===step.key?undefined:step.key)}><LucideIcon name="ellipsis" size={19}/></button>
          </div>
          {flowMenu===step.key&&<div className={styles.contextMenu} aria-label={step.title+" actions"}>
            <button type="button" onClick={()=>flowEdit(step)}>Edit technical details</button>
            <button type="button" disabled={disabled||instructions.length>=maxEntries} onClick={()=>openStepPicker(step.start)}>Insert step above</button><button type="button" disabled={disabled||instructions.length>=maxEntries} onClick={()=>openStepPicker(step.start+step.count)}>Insert step below</button>
            <button type="button" disabled={disabled||i===0} onClick={()=>void flowOperation(step,i,"up")}>Move up</button><button type="button" disabled={disabled||i===flowSteps.length-1} onClick={()=>void flowOperation(step,i,"down")}>Move down</button>
            <button type="button" disabled={disabled||instructions.length+step.count>maxEntries} onClick={()=>void flowOperation(step,i,"duplicate")}>Duplicate step</button>
            <button type="button" onClick={()=>void flowOperation(step,i,"copy")}>Copy step</button><button type="button" disabled={disabled} className={styles.danger} onClick={()=>void flowOperation(step,i,"delete")}>Delete step</button>
          </div>}
          {open&&<div className={styles.flowDetails}>
            {step.kind==="scan"?<><div className={styles.flowLine}><LucideIcon name="eye" size={16}/><div><strong>Inspect the top card privately</strong><small>Look at the top card of your deck.</small></div></div><div className={styles.flowBranch}><strong>If an inspection reaction is available</strong><p>You may reveal the card and activate its reaction. Choose a combatant if the reaction requires one.</p></div><div className={styles.flowLine}><LucideIcon name="list" size={16}/><div><strong>Choose where the card goes</strong><small>When a valid top card is available: leave it on top or put it on the bottom.</small></div></div></>:<>
              {item.condition.kind!=="always"&&<button type="button" className={styles.flowBranch} onClick={()=>focusPath([...path,"condition"])}><strong>If {flowCondition(item.condition)}</strong><small>Edit condition</small></button>}
              {item.choices.map((choice,j)=>{const description=flowChoice(choice);return <button type="button" key={j} className={styles.flowLine} onClick={()=>select([...path,"choices",j])}><LucideIcon name="list" size={16}/><div><strong>{description.title}</strong>{description.detail&&<small>{description.detail}</small>}</div><LucideIcon name="chevron-right" size={15}/></button>;})}
              {item.effects.map((effect,j)=>{const description=flowEffect(effect,names);return <div key={j} className={styles.flowEffect}><button type="button" className={styles.flowLine} onClick={()=>select([...path,"effects",j])}><LucideIcon name="arrow-right" size={16}/><div><strong>{description.title}</strong>{description.detail&&<small>{description.detail}</small>}</div><LucideIcon name="chevron-right" size={15}/></button>{effect.kind==="conditional"&&<div className={styles.flowBranch}><strong>Then</strong>{effect.whenTrue.map((child,k)=><button type="button" key={k} className={styles.flowLine} onClick={()=>focusPath([...path,"effects",j,"whenTrue",k])}>{flowEffect(child,names).title}</button>)}{effect.whenFalse&&<><strong>Otherwise</strong>{effect.whenFalse.map((child,k)=><button type="button" key={k} className={styles.flowLine} onClick={()=>focusPath([...path,"effects",j,"whenFalse",k])}>{flowEffect(child,names).title}</button>)}</>}</div>}</div>;})}
            </>}
            <button type="button" className={styles.addButton} onClick={()=>flowEdit(step)}><LucideIcon name="sliders-horizontal" size={15}/> Edit technical details</button>
          </div>}
        </div>;
      })}
      <button type="button" className={styles.flowAdd} disabled={disabled||instructions.length>=maxEntries} onClick={()=>openStepPicker()}><LucideIcon name="plus" size={18}/> Add step</button>
      {clipboard&&clipboard.entries.every(item=>validateRuleValue(ruleSchema("RuleInstruction"),item).length===0)&&<button type="button" className={styles.addButton} disabled={disabled||instructions.length+clipboard.entries.length>maxEntries} onClick={()=>void paste(instructionPath,ruleSchema("RuleInstruction"),instructions.length)}>Paste steps</button>}
    </div>;
  }
  function renderNode(path:RulePath,schema:RuleSchema,item:unknown,name:string,removable:boolean,depth:number):ReactNode{
    const key=pathKey(path),children=visualFields(schema,item),selected=same(selection,path),closed=collapsed.has(key),index=path.at(-1),listItem=typeof index==="number",canDrop=listItem&&drag&&same(parentPath(drag),parentPath(path))&&!same(drag,path);
    const inlineAmount=name==="effect"&&isRuleObject(item)&&typeof item.amount==="number"&&(item.kind==="draw"||item.kind==="modify-stat");
    const bulkActive=listItem&&bulk&&same(bulk.parent,parentPath(path));
    const info=summary(item,names),invalid=validateRuleValue(schema,item).length>0,match=!query||`${info.title} ${info.detail} ${name}`.toLowerCase().includes(query.toLowerCase());
    const caption=name==="instruction"?`Instruction ${Number(index)+1}`:name==="condition"?"If":human(name);
    return <div className={styles.node} key={key} data-kind={name} data-drop={drop===key}>
      <div className={styles.logicRow} data-active={selected} data-match={query?match:undefined} data-rule-path={key} data-multi={bulkActive&&bulk.indices.includes(index as number)} onDragOver={event=>{if(canDrop&&!disabled){event.preventDefault();event.stopPropagation();setDrop(key);}}} onDragLeave={()=>setDrop(undefined)} onDrop={event=>{if(canDrop&&drag&&typeof index==="number"){event.preventDefault();event.stopPropagation();void move(drag,index);}setDrag(undefined);setDrop(undefined);}}>
        {bulkActive&&<input className={styles.bulkCheck} data-bb-control="choice" type="checkbox" aria-label={"Select "+caption} checked={bulk.indices.includes(index as number)} onChange={()=>toggleBulk(path)}/>}
        {children.length>0?<button type="button" className={styles.iconButton} aria-label={(closed?"Expand ":"Collapse ")+caption} aria-expanded={!closed} onClick={()=>toggleCollapse(path)}><LucideIcon name={closed?"chevron-right":"chevron-down"} size={16}/></button>:listItem?<button type="button" className={styles.grip} draggable={!disabled} disabled={disabled} aria-label={"Drag "+name+" to reorder"} onDragStart={event=>{setDrag(path);event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",key);}} onDragEnd={()=>{setDrag(undefined);setDrop(undefined);}}><LucideIcon name="list" size={16}/></button>:<span className={styles.marker}/>}
        <button type="button" className={styles.logicSelect} aria-pressed={selected} onClick={event=>{if(skipClick.current?.key===key&&skipClick.current.until>Date.now()){skipClick.current=undefined;return;}if(listItem&&parentPath(path).length>1&&(event.ctrlKey||event.metaKey||bulkActive)){toggleBulk(path);return;}lastSelected.current=event.currentTarget;select(path);}} onContextMenu={event=>{event.preventDefault();clearPress();setMenu({path,schema,name});}} onPointerDown={event=>{if(event.pointerType!=="touch")return;clearPress();longPress.current={x:event.clientX,y:event.clientY,timer:window.setTimeout(()=>{skipClick.current={key,until:Date.now()+1000};setMenu({path,schema,name});longPress.current=undefined;},550)};}} onPointerMove={event=>{if(longPress.current&&Math.hypot(event.clientX-longPress.current.x,event.clientY-longPress.current.y)>10)clearPress();}} onPointerCancel={clearPress} onPointerUp={clearPress}>
          <span className={styles.rowLabel}>{caption}</span><span className={styles.rowContent}><strong>{info.title}</strong>{info.detail&&<small>{info.detail}</small>}</span>{invalid&&<LucideIcon name="circle-alert" className={styles.invalid} size={15}/>}</button>
        {inlineAmount&&!disabled&&(inline&&same(inline.path,path)?<input className={styles.inlineAmount} data-bb-control="field" aria-label="Quick edit amount" type="number" autoFocus value={inline.text} onChange={event=>setInline({path,text:event.target.value})} onBlur={()=>{const number=Number(inline.text);if(inline.text.trim()&&Number.isFinite(number))commit(writePath(value,[...path,"amount"],number),path,undefined,false);setInline(undefined);}} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();event.currentTarget.blur();}if(event.key==="Escape"){event.preventDefault();event.stopPropagation();setInline(undefined);}}}/>:<button type="button" className={styles.quickEdit} title="Edit amount" aria-label={"Quick edit amount: "+info.title} onClick={()=>setInline({path,text:String((item as Record<string,unknown>).amount)})}><LucideIcon name="pencil" size={13}/></button>)}
        {listItem&&children.length>0&&<button type="button" className={styles.grip} draggable={!disabled} disabled={disabled} aria-label={"Drag "+name+" to reorder"} onDragStart={event=>{setDrag(path);event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",key);}} onDragEnd={()=>{setDrag(undefined);setDrop(undefined);}}><LucideIcon name="list" size={16}/></button>}
        <button type="button" className={styles.iconButton} aria-label={caption+" actions"} aria-expanded={!!menu&&same(menu.path,path)} onClick={()=>setMenu(menu&&same(menu.path,path)?undefined:{path,schema,name})}><LucideIcon name="ellipsis" size={17}/></button>
      </div>
      {menu&&same(menu.path,path)&&actionMenu(path,schema,name,removable)}
      {!closed&&children.length>0&&<div className={styles.children}>{renderChildren(path,schema,item,depth+1)}</div>}
    </div>;
  }
  const addAbility=()=>insert(["abilities"],value.abilities.length,newRuleEntry(ruleSchema("AbilityDefinition")));
  const referencedChoices=isRuleObject(selectedValue)?Object.entries(selectedValue).filter(([key,item])=>typeof item==="string"&&(/ChoiceId$/.test(key)||key==="choiceId"||key==="repeatWhileSelected")).flatMap(([,item])=>{
    const paths:RulePath[]=[];value.play.choices.forEach((choice,i)=>{if(choice.id===item)paths.push(["play","choices",i]);});
    if(abilityIndex>=0)value.abilities[abilityIndex].instructions.forEach((instruction,i)=>instruction.choices.forEach((choice,j)=>{if(choice.id===item)paths.push(["abilities",abilityIndex,"instructions",i,"choices",j]);}));
    return paths.map(path=>({path,label:summary(readPath(value,path),names).title}));
  }):[];
  const selectedIsVariant=selectedSchema&&resolveRuleSchema(selectedSchema).kind==="union";
  const selectedTitle=selection[0]==="play"&&selection.length===1?"Play & costs":selection[0]==="provenance"?"Sources & provenance":summary(selectedValue,names).title;
  const suggestedChanged=suggested&&JSON.stringify({play:suggested.play,abilities:suggested.abilities})!==JSON.stringify({play:value.play,abilities:value.abilities});
  const ruleIssues=issues.filter(issue=>(issue.field==="rules"||issue.field==="provenance"||issue.field==="effect"||issue.field==="mechanics")&&issue.severity!=="info");
  return <section ref={workspace} className={styles.workspace} data-rule-workspace="" data-view={view} data-inspecting={inspecting} onKeyDown={event=>{
    const target=event.target as HTMLElement;
    if(event.key==="Escape"&&(flowMenu||menu||picker||bulk||inspecting)){event.preventDefault();event.stopPropagation();if(flowMenu)setFlowMenu(undefined);else if(menu)setMenu(undefined);else if(picker){if(picker.mode==="step")closeInspector();else setPicker(undefined);}else if(bulk)setBulk(undefined);else closeInspector();return;}
    if(target.closest("input,textarea,select,[contenteditable=true]"))return;
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="z"){event.preventDefault();event.stopPropagation();restore(event.shiftKey?"redo":"undo");}
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==="y"){event.preventDefault();event.stopPropagation();restore("redo");}
  }}>
    <header className={styles.toolbar}><div className={styles.toolbarTitle}><LucideIcon name="waypoints" size={18}/><strong>Rules workspace</strong></div><div className={styles.toolbarActions}>
      <button type="button" className={styles.mobileSearch} aria-label="Find in current section" aria-expanded={searchOpen} onClick={()=>{setSearchOpen(!searchOpen);if(searchOpen)setQuery("");}}><LucideIcon name="search" size={17}/></button>
      <ActionButton tone="quiet" size="icon" disabled={disabled||!past.length} aria-label="Undo rule change" title="Undo" onClick={()=>restore("undo")}><LucideIcon name="undo-2" size={18}/></ActionButton>
      <ActionButton tone="quiet" size="icon" disabled={disabled||!future.length} aria-label="Redo rule change" title="Redo" onClick={()=>restore("redo")}><LucideIcon name="undo-2" className={styles.redoIcon} size={18}/></ActionButton>
      <ActionButton tone="quiet" size="compact" aria-label="Toggle card reference" onClick={()=>setShowReference(!showReference)} aria-expanded={showReference}><LucideIcon name="file-text" size={16}/> <span>Reference</span></ActionButton>
      <details className={styles.toolbarMenu}><summary aria-label="Rule actions"><LucideIcon name="ellipsis" size={19}/></summary><div className={styles.contextMenu}><button type="button" disabled={disabled||!suggested} onClick={event=>{event.currentTarget.closest("details")?.removeAttribute("open");setShowReference(true);}}>Review compiler suggestion</button><button type="button" disabled={disabled} onClick={event=>{event.currentTarget.closest("details")?.removeAttribute("open");onRestore();}}>Restore reviewed rules</button></div></details>
    </div></header>
    <div className={styles.viewSwitch} aria-label="Rules editor view"><button type="button" aria-pressed={view==="flow"} onClick={()=>switchView("flow")}><LucideIcon name="waypoints" size={16}/> Gameplay flow</button><button type="button" aria-pressed={view==="technical"} onClick={()=>switchView("technical")}><LucideIcon name="sliders-horizontal" size={16}/> Technical view</button></div>
    {showReference&&<section className={styles.reference} aria-label="Printed text reference"><div className={styles.referenceCopy}><strong>Printed effect</strong><p>{printedText||"No printed effect."}</p>{reference}</div><div className={styles.referenceCopy}><strong>Compiler suggestion</strong>{suggested?<><p>{suggestedChanged?"The suggested executable rules differ from the draft.":"The generated play and ability rules match the draft."}</p>{suggestedChanged&&<details><summary>Compare abilities and play rules</summary><div className={styles.compare}>{([value,suggested] as const).map((rules,i)=><div key={i}><small>{i?"Suggested":"Current"}</small><p>{summary(rules.play).title} · {rules.play.choices.length} choices · {rules.play.costModifiers.length} costs</p>{rules.abilities.map(ability=><div key={ability.id}><strong>{ability.trigger?summary(ability.trigger).title:summary(ability).title}</strong>{ability.instructions.map(instruction=><p key={instruction.id}>{instruction.condition.kind!=="always"?summary(instruction.condition).title+": ":""}{summary(instruction).title}</p>)}</div>)}<details><summary>Full typed definition</summary><pre>{JSON.stringify({play:rules.play,abilities:rules.abilities},null,2)}</pre></details></div>)}</div></details>}<ActionButton size="compact" tone="secondary" disabled={disabled} onClick={onRegenerate}>Generate rules</ActionButton></>:<p>Resolve card validation issues to generate rules.</p>}</div></section>}
    <div className={styles.workGrid}>
      <nav className={styles.navigator} aria-label="Rule navigator"><div className={styles.paneHeader}><strong>Navigator</strong></div><label className={styles.mobileNavigator}><span>Rule section</span><select data-bb-control="field" value={nav} onChange={event=>navTo(event.target.value)}><option value="play">Play & costs</option>{value.abilities.map((ability,i)=><option key={ability.id} value={ability.id}>Ability {i+1} · {ability.trigger?summary(ability.trigger).title:summary(ability).title}</option>)}<option value="provenance">Sources & provenance</option></select></label>
        <div className={styles.navItems}><button type="button" className={styles.navItem} aria-pressed={nav==="play"} onClick={()=>navTo("play")}><strong>Play & costs</strong><small>{value.play.choices.length} choices · {value.play.costModifiers.length} costs</small></button>
          <div className={styles.navHeading}>Abilities <span>{value.abilities.length}</span></div>{value.abilities.map((ability,i)=><button type="button" key={ability.id+"-"+i} className={styles.navItem} aria-pressed={nav===ability.id} draggable={!disabled} data-drop={drop===pathKey(["abilities",i])} onDragStart={event=>{setDrag(["abilities",i]);event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",ability.id);}} onDragEnd={()=>{setDrag(undefined);setDrop(undefined);}} onDragOver={event=>{if(drag?.length===2&&drag[0]==="abilities"&&drag[1]!==i&&!disabled){event.preventDefault();setDrop(pathKey(["abilities",i]));}}} onDragLeave={()=>setDrop(undefined)} onDrop={event=>{if(drag?.length===2&&drag[0]==="abilities"&&!disabled){event.preventDefault();void move(drag,i);}setDrag(undefined);setDrop(undefined);}} onClick={()=>navTo(ability.id)}><strong>{i+1}. {ability.trigger?summary(ability.trigger).title:summary(ability).title}</strong><small>{view==="flow"?projectGameplayFlow(ability.instructions).length+" steps":ability.instructions.length+" instructions"}</small></button>)}
          <button type="button" className={styles.navItem} aria-pressed={nav==="provenance"} onClick={()=>navTo("provenance")}><strong>Sources & provenance</strong></button></div>
        <ActionButton tone="secondary" size="compact" disabled={disabled||value.abilities.length>=maxEntries} onClick={addAbility}><LucideIcon name="plus" size={16}/> Add ability</ActionButton>
      </nav>
      <section className={styles.logic} aria-label="Executable rules"><div className={styles.paneHeader}><div className={styles.logicHeading}><strong>{abilityIndex>=0?(flowActive?`Ability ${abilityIndex+1}`:`Ability ${abilityIndex+1} · ${human(value.abilities[abilityIndex].kind)}`):nav==="provenance"?"Sources & provenance":"Play & costs"}</strong></div><div className={styles.headingActions}>
        <button type="button" className={styles.iconButton} title="Collapse all" aria-label="Collapse all rules" onClick={()=>{if(flowActive){setExpandedFlow(new Set());setQuery("");return;}setCollapsed(new Set(Array.from(workspace.current?.querySelectorAll<HTMLElement>("[data-rule-path]")??[]).map(row=>row.dataset.rulePath??"").filter(key=>key!==pathKey(activePath))));}}><LucideIcon name="chevron-up" size={18}/></button><button type="button" className={styles.iconButton} title="Expand all" aria-label="Expand all rules" onClick={()=>{setCollapsed(new Set());if(flowActive)setExpandedFlow(new Set(flowSteps.map(step=>step.key)));}}><LucideIcon name="chevron-down" size={18}/></button>
        {abilityIndex>=0&&<button type="button" className={styles.iconButton} aria-label={"Remove ability "+(abilityIndex+1)} disabled={disabled} onClick={()=>void remove(activePath)}><LucideIcon name="trash-2" size={16}/></button>}
      </div></div><div className={styles.searchBox+" "+styles.logicSearch} data-open={searchOpen}><LucideIcon name="search" size={16}/><input data-bb-control="field" aria-label="Find in current section" placeholder="Find in current section…" value={query} onChange={event=>{setQuery(event.target.value);if(event.target.value)setCollapsed(new Set());}}/></div>
        {flowActive?renderFlow():renderNode(activePath,activeSchema,active,abilityIndex>=0?"ability":nav==="provenance"?"provenance":"play",abilityIndex>=0,0)}
        {ruleIssues.length>0&&<details className={styles.problems}><summary>Problems ({ruleIssues.length})</summary>{ruleIssues.map((issue,i)=><button type="button" key={i} data-severity={issue.severity} disabled={!issuePath(value,issue.message)&&issue.field!=="provenance"&&issue.field!=="effect"&&issue.field!=="mechanics"} onClick={()=>{if(issue.field==="effect"||issue.field==="mechanics")setShowReference(true);else focusPath(issuePath(value,issue.message)??["provenance"]);}}><LucideIcon name={issue.severity==="error"?"circle-alert":"info"} size={16}/><span>{issue.message}</span></button>)}</details>}
      </section>
      <aside className={styles.inspector} ref={inspector} aria-label="Rule properties"><div className={styles.paneHeader}><strong>{picker?"Mechanics":"Properties"}</strong><ActionButton size="icon" tone="quiet" aria-label="Back to logic" onClick={closeInspector}><LucideIcon name="x" size={17}/></ActionButton></div>
        {picker?<MechanicPicker key={pathKey(picker.path)+picker.mode} schema={picker.schema} label={picker.label} onCancel={()=>{setPicker(undefined);if(picker.mode==="step")closeInspector();}} templates={picker.mode==="step"?[{id:"scan",label:"Scan",category:"Cards & zones",detail:"Inspect the top card, optionally react, then choose its placement."},{id:"custom",label:"Custom instruction",category:"Control flow",detail:"Build a step using the full technical editor."}]:[]} onTemplate={id=>{
          if(id==="scan")addFlowSteps(createScanSteps());else if(id==="custom"){addFlowSteps([newRuleEntry(ruleSchema("RuleInstruction")) as RuleInstruction]);setView("technical");setInspecting(true);}
        }} onSelect={async variant=>{
          if(disabled)return;if(picker.mode==="step"){const effect=newRuleEntry(variant) as RuleAction;addFlowSteps([{...newRuleEntry(ruleSchema("RuleInstruction")) as RuleInstruction,effects:[effect],actions:[effect]}],true);return;}if(picker.mode==="insert")insert(picker.path,picker.index??listFor(picker.path).length,newRuleEntry(variant));else{
            const old=readPath(value,picker.path),next=replaceVariant(variant,old);if(JSON.stringify(next)===JSON.stringify(old)){setPicker(undefined);return;}
            if(!await safeguard("Replace mechanic?","Compatible properties are retained. Fields not supported by the new mechanic will be removed; review the new rule before publishing."))return;
            change(picker.path,next);
          }
        }}/>:selectedSchema&&selectedValue!==undefined?<div className={styles.propertyBody}>
          <div className={styles.propertyTitle}><strong>{selectedTitle}</strong><small>{selection.map(part=>typeof part==="number"?String(part+1):human(part)).join(" / ")}</small></div>
          {selectedIsVariant&&<ActionButton size="compact" tone="secondary" disabled={disabled} onClick={()=>setPicker({path:selection,schema:selectedSchema,label:"Replace mechanic",mode:"replace"})}>Change mechanic <LucideIcon name="chevron-down" size={15}/></ActionButton>}
          {selectedObject?<RuleField key={pathKey(selection)+String(isRuleObject(selectedValue)?selectedValue.kind:"")} schema={selectedObject} value={selectedValue} onChange={next=>change(selection,next)} label="Properties" compact hideFields={[...(selectedIsVariant?["kind"]:[]),...(flowActive&&selection.includes("effects")?[]:visualFields(selectedSchema,selectedValue).filter(field=>!field.optional||resolveRuleSchema(field.schema).kind==="array"||readPath(selectedValue,[field.name])!==undefined).map(field=>field.name))]} disabled={disabled}/>:<RuleField key={pathKey(selection)} schema={selectedSchema} value={selectedValue} onChange={next=>change(selection,next)} label="Value" compact disabled={disabled}/>}
          {referencedChoices.length>0&&<div className={styles.referenceLinks}><strong>Referenced choices</strong>{referencedChoices.map(({path,label})=><button type="button" key={pathKey(path)} onClick={()=>focusPath(path)}><LucideIcon name="link" size={15}/>{label}</button>)}</div>}
          {selectedIsVariant&&selectedObject&&selectedObject.fields.every(field=>field.name==="kind"||visualFields(selectedSchema,selectedValue).some(child=>child.name===field.name))&&<p className={styles.empty}>No additional properties.</p>}
          {selection[0]==="provenance"&&<p className={styles.empty}>Review status is updated by the publication workflow.</p>}
        </div>:<p className={styles.empty}>Select a rule to edit its properties.</p>}
      </aside>
    </div>
    {feedback&&<div className={styles.feedback} role="status">{feedback}</div>}
  </section>;
}
