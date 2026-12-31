"use client";
import {useCallback,useDeferredValue,useEffect,useId,useImperativeHandle,useMemo,useRef,useState,type KeyboardEvent,type Ref} from "react";
import type {GameCard} from "../../lib/game";
import type {RuleDefinition} from "../../lib/rules/model";
import type {ControlledCardRecord} from "../../lib/content/catalogue";
import {fetchCardImports} from "../../lib/card-import-client";
import {CARD_PUBLICATION_LABEL,type CardPublicationStatus} from "../../lib/content/card-import";
import {CONTROLLED_CATALOGUE,cardSetCode,textFingerprint} from "../../lib/content/catalogue";
import {CARD_EDITOR_VERSION,cardDraftFromCatalogue,createCardAuthoringBundle,parseCardAuthoringBundle,serializeCardAuthoringBundle,validateCardDraft,type CardDraft} from "../../lib/content/card-authoring";
import {authoredRulesFromDefinition,isRuleObject,ruleSchema,synchronizeRuleAliases,type AuthoredRules} from "../../lib/content/rule-authoring-schema";
import {LIVE_CARD_FIELDS,liveCardPatchErrors,type LiveCardPatch} from "../../lib/content/card-editor-live";
import {testDraftFromBundle} from "../../lib/testing/draft-input";
import {prepareTestingHandoff} from "../../lib/testing/testing-handoff";
import {useConfirmation} from "../application/ConfirmationProvider";
import {useAppFields} from "../application/AppProvider";
import {ResponsiveCardImage} from "../cards/ResponsiveCardImage";
import {BakuganRollingStat} from "../cards/BakuganRollingStats";
import {ActionButton,Field,StatusChip} from "../design-system/primitives";
import {CardEditorDialog} from "../card-editor/CardEditorDialog";
import {AbilityBuilder} from "../card-editor/AbilityBuilder";
import {LucideIcon,type LucideIconName} from "../design-system/LucideIcon";
import {CardPropertiesEditor} from "../card-editor/CardPropertiesEditor";
import {PrintedTextEditor} from "../card-editor/PrintedTextEditor";
import {RuleField} from "../card-editor/RuleFields";
import styles from "./AdministratorCardManagement.module.css";
import {cardBrowsePosition} from "../../lib/card-browse";
import {CardBrowseControls,browseCardKey} from "../cards/CardBrowseControls";

type RollingSettings={catalogId:string;rollAccuracy:number;doubleCoreChance:number;defaultRollAccuracy:number;defaultDoubleCoreChance:number};
type EditorRecord={status?:CardPublicationStatus;imported?:boolean;importIssues?:import("../../lib/content/card-authoring").CardAuthoringIssue[];canonical:ControlledCardRecord;card:GameCard;reviewed:RuleDefinition;originalReviewed:RuleDefinition;rolling?:RollingSettings;metadataFingerprint:string;publishedRevision:number};
type Tab="properties"|"printed"|"rules"|"rolling"|"history";
const issueTab=(field:string):Tab=>field==="effect"||field==="mechanics"?"printed":field==="rules"||field==="provenance"?"rules":"properties";
type LocalDraft={version:string;baseFingerprint:string;draft:CardDraft;rules:AuthoredRules;updatedAt:number};
const storageKey=(accountId:string,cardId:string)=>"bbp-card-editor-draft-v2:"+encodeURIComponent(accountId)+":"+encodeURIComponent(cardId);
const draftFingerprint=(data:EditorRecord)=>textFingerprint(JSON.stringify({card:data.card,reviewed:data.reviewed,publishedRevision:data.publishedRevision}));
const draftFor=(data:EditorRecord):CardDraft=>{const {catalogId,publication,...card}=data.card;void catalogId;void publication;return cardDraftFromCatalogue({...data.canonical,...card,id:data.canonical.id,constructionIdentity:card.constructionIdentity??data.canonical.constructionIdentity});};
const ruleFor=(data:EditorRecord)=>authoredRulesFromDefinition(data.reviewed);
const serialize=(draft:CardDraft,rules:AuthoredRules)=>JSON.stringify({draft,rules});
const safeRules=(value:unknown):value is AuthoredRules=>isRuleObject(value)&&isRuleObject(value.play)&&Array.isArray(value.abilities)&&isRuleObject(value.provenance)&&Array.isArray(value.provenance.citations)&&Array.isArray(value.provenance.authorityOrder);
const percent=(value:string)=>/^(?:100|[1-9]?\d)$/.test(value);
function restoreLocal(data:EditorRecord,key:string){
  const pristine={draft:draftFor(data),rules:ruleFor(data)};
  try{
    const raw=localStorage.getItem(key);
    if(raw){
      const stored=JSON.parse(raw) as LocalDraft;
      if(stored.draft?.id!==data.canonical.id||!safeRules(stored.rules))throw Error("Invalid saved draft.");
      if(stored.baseFingerprint!==draftFingerprint(data))return {...pristine,stale:stored,message:"The catalogue changed since this draft was saved. Review or discard the previous draft."};
      return {draft:stored.draft,rules:stored.rules,stale:undefined,message:"Restored local draft."};
    }
    return {...pristine,stale:undefined,message:"Draft changes are kept on this device."};
  }catch{return {...pristine,stale:undefined,message:"Local draft could not be restored. Import a review bundle if available."};}
}
async function request(catalogId:string,signal?:AbortSignal):Promise<EditorRecord>{
  const response=await fetch("/api/admin?section=card-editor&id="+encodeURIComponent(catalogId),{cache:"no-store",credentials:"same-origin",signal});
  const result=await response.json() as EditorRecord&{error?:string};
  if(!response.ok)throw Error(result.error??"Card data could not be loaded.");
  if(result.canonical?.id!==catalogId||result.card?.catalogId!==catalogId||!result.reviewed)throw Error("The server returned a different printing.");
  return result;
}
async function mutate(body:Record<string,unknown>){
  const response=await fetch("/api/admin",{method:"POST",headers:{"content-type":"application/json"},credentials:"same-origin",body:JSON.stringify(body)});
  const result=await response.json() as {error?:string;candidate?:{fingerprint:string};snapshot?:{catalogId:string;revision:number;fingerprint:string;card:CardDraft;definition:RuleDefinition};revisions?:{revision:number;fingerprint:string;actor_id:string;created_at:number}[];revision?:number;activeRevision?:number;published?:boolean};
  if(!response.ok)throw Error(result.error??"Administrator change failed.");
  return result;
}
function download(filename:string,value:string){
  const url=URL.createObjectURL(new Blob([value],{type:"application/json"})),anchor=document.createElement("a");
  anchor.href=url;anchor.download=filename;anchor.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function liveChanges(draft:CardDraft,current:GameCard):LiveCardPatch{
  return Object.fromEntries(LIVE_CARD_FIELDS.filter(field=>draft[field]!==current[field]&&draft[field]!==undefined).map(field=>[field,draft[field]]));
}
function AdministratorInspector({data,accountId,onClose,onSaved,browseCards,onBrowseCard,initialTab,closeRef,onBusyChange}:{data:EditorRecord;accountId:string;onClose:()=>void;onSaved:()=>Promise<EditorRecord>;browseCards?:readonly GameCard[];onBrowseCard?:(card:GameCard,tab:Tab)=>void;initialTab:Tab;closeRef:Ref<{close:()=>void}>;onBusyChange:(busy:boolean)=>void}){
  const {notify}=useAppFields(["notify"]);
  const confirmAction=useConfirmation(),key=storageKey(accountId,data.canonical.id),id=useId();
  const [initial]=useState(()=>restoreLocal(data,key));
  const [draft,setDraft]=useState(initial.draft),[rules,setRules]=useState(initial.rules);
  const [stale,setStale]=useState(initial.stale),[status,setStatus]=useState(initial.message),[saved,setSaved]=useState(initial.message.startsWith("Recovered the previous")?serialize(draftFor(data),ruleFor(data)):serialize(initial.draft,initial.rules));
  const [tab,setTab]=useState<Tab>(initialTab==="rolling"&&!data.rolling?"properties":initialTab),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [focusAbility,setFocusAbility]=useState<{id:string;request:number}|undefined>(undefined);
  const [showValidation,setShowValidation]=useState(false),[zoom,setZoom]=useState(false),[compare,setCompare]=useState<{title:string;card:CardDraft;rules:AuthoredRules}|null>(null);
  const [activeRevision,setActiveRevision]=useState(data.publishedRevision??0);
  const [history,setHistory]=useState<NonNullable<Awaited<ReturnType<typeof mutate>>["revisions"]>|null>(null);
  const [accuracy,setAccuracy]=useState(String(data.rolling?.rollAccuracy??"")),[doubleCore,setDoubleCore]=useState(String(data.rolling?.doubleCoreChance??""));
  const file=useRef<HTMLInputElement>(null);
  const transferringDraft=useRef(false);
  const canonical=data.canonical,card=data.card,rolling=data.rolling;
  const tabs:{id:Tab;label:string;icon:LucideIconName}[]=[{id:"properties",label:"Properties",icon:"sliders-horizontal"},{id:"printed",label:"Effect",icon:"file-text"},{id:"rules",label:"Rules",icon:"waypoints"},...(card.type === "Character" && rolling?[{id:"rolling" as const,label:"Rolling",icon:"locate-fixed" as const}]:[]),{id:"history",label:"History",icon:"history"}];
  const signature=useMemo(()=>serialize(draft,rules),[draft,rules]);
  const pristine=useMemo(()=>serialize(draftFor(data),ruleFor(data)),[data]);
  const changed=signature!==pristine;
  const deferredDraft=useDeferredValue(draft),deferredRules=useDeferredValue(rules);
  const authoringOptions=useMemo(()=>({baseCardId:canonical.id,...(data.imported?{catalogue:[...CONTROLLED_CATALOGUE,canonical]}:{})}),[canonical,data.imported]);
  const validation=useMemo(()=>validateCardDraft(deferredDraft,{...authoringOptions,authoredRules:deferredRules}),[authoringOptions,deferredDraft,deferredRules]);
  const suggested=useMemo(()=>validation.generatedDefinition?authoredRulesFromDefinition(validation.generatedDefinition):undefined,[validation.generatedDefinition]);
  const errors=validation.issues.filter(issue=>issue.severity==="error");
  const warnings=validation.issues.filter(issue=>issue.severity==="warning");
  const metadata=liveChanges(draft,card),metadataChanged=Object.keys(metadata).length>0;
  const checksReady=deferredDraft===draft&&deferredRules===rules;
  const unpublished=data.status==="pending-review"||data.status==="incomplete";
  const canPublish=!busy&&!stale&&(changed||unpublished)&&!errors.length&&checksReady;
  const metadataValid=!data.imported&&!data.publishedRevision&&metadataChanged&&!liveCardPatchErrors(metadata).length&&!(draft.hasProvidedScan&&draft.art.endsWith("card-missing.svg"));
  const rollingChanged=Boolean(rolling)&&(accuracy!==String(rolling?.rollAccuracy)||doubleCore!==String(rolling?.doubleCoreChance));
  const rollingValid=percent(accuracy)&&percent(doubleCore);
  const patch=(changes:Partial<CardDraft>)=>setDraft(current=>({...current,...changes}));
  const updateRules=(changes:Partial<AuthoredRules>)=>setRules(current=>synchronizeRuleAliases({...current,...changes,provenance:{...(changes.provenance??current.provenance),reviewed:false}}));
  const persist=useCallback(()=>{
    if(stale)return false;
    try{
      if(signature===pristine)localStorage.removeItem(key);
      else localStorage.setItem(key,JSON.stringify({version:CARD_EDITOR_VERSION,baseFingerprint:draftFingerprint(data),draft,rules,updatedAt:Date.now()} satisfies LocalDraft));
      setSaved(signature);setStatus(signature===pristine?"No unsaved development changes.":"Development draft saved on this device.");return true;
    }catch{setStatus("Browser storage is unavailable. Export the draft before closing.");return false;}
  },[data,draft,key,pristine,rules,signature,stale]);
  useEffect(()=>{
    if(stale||signature===saved)return;
    const timeout=window.setTimeout(()=>{persist();},450);
    return()=>window.clearTimeout(timeout);
  },[persist,saved,signature,stale]);
  useEffect(()=>{
    if(signature===saved&&!rollingChanged)return;
    const warn=(event:BeforeUnloadEvent)=>{if(!transferringDraft.current){event.preventDefault();event.returnValue="";}};
    window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);
  },[signature,saved,rollingChanged]);
  useEffect(()=>{
    const resetTransfer=()=>{transferringDraft.current=false;};
    window.addEventListener("pageshow",resetTransfer);
    return()=>window.removeEventListener("pageshow",resetTransfer);
  },[]);
  const canLeave=async()=>{
    if(busy)return;
    if(rollingChanged&&!await confirmAction({title:"Discard unsaved rolling changes?",consequence:"The current live rolling probabilities will be retained.",confirmLabel:"Discard"}))return;
    if(!stale&&signature!==saved&&!persist()&&!await confirmAction({title:"Close without saving draft?",consequence:"Local draft storage is unavailable. Export first to keep the changes.",confirmLabel:"Discard"}))return;
    return true;
  };
  const close=async()=>{if(await canLeave())onClose();};
  const browse=onBrowseCard?cardBrowsePosition(browseCards,card.catalogId):undefined;
  const goToCard=async(next:GameCard)=>{if(await canLeave())onBrowseCard?.(next,tab);};
  useImperativeHandle(closeRef,()=>({close:()=>{if(zoom)setZoom(false);else void close();}}));
  useEffect(()=>{onBusyChange(busy);},[busy,onBusyChange]);
  const resetDraft=async()=>{
    if(!await confirmAction({title:"Discard development draft?",objectName:card.displayName,consequence:"Restore the reviewed properties and rules. Live metadata and rolling overrides are not changed.",confirmLabel:"Discard draft"}))return;
    const next=draftFor(data),nextRules=ruleFor(data);
    try{localStorage.removeItem(key);}catch{/* explicit in-memory reset */}
    setDraft(next);setRules(nextRules);setSaved(serialize(next,nextRules));setStale(undefined);setStatus("Restored reviewed definition.");
  };
  const restoreRepositoryDraft=async()=>{
    if(!await confirmAction({title:"Restore repository definition as draft?",objectName:card.displayName,consequence:"Replace the local draft with repository properties and rules. Nothing changes live until you publish.",confirmLabel:"Restore draft"}))return;
    setDraft(cardDraftFromCatalogue(canonical));setRules(authoredRulesFromDefinition(data.originalReviewed));setStale(undefined);setStatus("Repository definition restored as a draft.");
  };
  const loadStaleDraft=async()=>{
    if(!stale)return;
    if(!await confirmAction({title:"Load previous draft for review?",consequence:"The catalogue has changed. Check all differences before preparing a review bundle.",confirmLabel:"Load draft"}))return;
    setDraft(stale.draft);setRules(stale.rules);setStale(undefined);setStatus("Previous draft loaded for manual review.");
  };
  const regenerate=async()=>{
    const result=validateCardDraft(draft,authoringOptions).generatedDefinition;
    if(!result){setError("Rule suggestion unavailable until card validation errors are resolved.");return;}
    if(!await confirmAction({title:"Replace draft rules with compiler suggestion?",consequence:"This replaces the current authored rules, including manual corrections. The published definition is unchanged.",confirmLabel:"Regenerate rules"}))return;
    setRules(authoredRulesFromDefinition(result));setTab("rules");setStatus("Compiler suggestion loaded as an unreviewed draft.");
  };
  const restoreRules=async()=>{
    if(!await confirmAction({title:"Restore reviewed rules?",consequence:"Discard only the authored ability and play-definition changes. Printed text and properties remain in the draft.",confirmLabel:"Restore rules"}))return;
    setRules(ruleFor(data));setStatus("Reviewed rules copied into the development draft.");
  };
  const bundle=()=>createCardAuthoringBundle(draft,data.imported?undefined:canonical.id,rules);
  const exportDraft=()=>{
    try{const review=bundle();download(canonical.id+"-authoring.json",serializeCardAuthoringBundle(review));setStatus(review.issues.some(issue=>issue.severity==="error")?"Draft exported with unresolved validation errors.":"Unreviewed source-control bundle exported.");}catch(cause){setError(cause instanceof Error?cause.message:"Export failed.");}
  };
  const importDraft=async(selected:File)=>{
    try{
      if(selected.size>2_000_000)throw Error("The review bundle is too large.");
      const imported=parseCardAuthoringBundle(await selected.text());
      if(imported.issues.some(issue=>issue.severity==="error"&&issue.field!=="rules"&&issue.field!=="provenance"))throw Error("The imported card has invalid properties. Correct the source bundle before importing.");
      if(imported.card.id!==canonical.id||imported.baseCardId!==(data.imported?undefined:canonical.id))throw Error("This bundle belongs to another printing. Open that printing in the Compendium.");
      if(imported.authoredRules&&!safeRules(imported.authoredRules))throw Error("The imported authored rules are malformed.");
      if(!await confirmAction({title:"Import development draft?",consequence:"Replace this local draft with the imported data. Imported rules are unreviewed and revalidated against the current catalogue.",confirmLabel:"Import"}))return;
      setDraft(imported.card);setRules(imported.authoredRules??(imported.generatedDefinition?authoredRulesFromDefinition(imported.generatedDefinition):ruleFor(data)));setStale(undefined);setStatus("Imported draft; review the validation and rules before export.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Import failed.");}finally{if(file.current)file.current.value="";}
  };
  const changeLive=async(action:string,payload:Record<string,unknown>,message:string,metadataOnly=false)=>{
    setBusy(true);setError("");
    try{
      await mutate({action,...payload});
      const fresh=await onSaved();
      if(metadataOnly)setDraft(current=>({...current,art:fresh.card.art,source:fresh.card.source,hasProvidedScan:fresh.card.hasProvidedScan}));
      else{setAccuracy(String(fresh.rolling?.rollAccuracy??""));setDoubleCore(String(fresh.rolling?.doubleCoreChance??""));}
      window.dispatchEvent(new Event("bbp-card-overrides-updated"));
      window.dispatchEvent(new Event("bbp-card-imports-updated"));notify(message);setStatus(message);
    }catch(cause){setError(cause instanceof Error?cause.message:"Administrator change failed.");}finally{setBusy(false);}
  };
  const previewPublication=async()=>{
    if(busy||stale)return;
    setBusy(true);setError("");
    try{
      await mutate({action:"card-publication-preview",catalogId:canonical.id,draft,rules});
      setStatus("Server publication checks passed. No live changes were made.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Publication validation failed.");}
    finally{setBusy(false);}
  };
  const loadHistory=async()=>{
    if(busy)return;
    setBusy(true);setError("");
    try{
      const result=await mutate({action:"card-publication-history",catalogId:canonical.id});
      if(!Array.isArray(result.revisions))throw Error("Revision history unavailable.");
      setHistory(result.revisions);setActiveRevision(result.activeRevision??0);
    }catch(cause){setError(cause instanceof Error?cause.message:"Revision history failed.");}
    finally{setBusy(false);}
  };
  const compareRevision=async(revision:number)=>{
    if(busy)return;setBusy(true);setError("");
    try{const result=await mutate({action:"card-publication-read",catalogId:canonical.id,revision});const snapshot=result.snapshot;
      if(!snapshot||snapshot.card.id!==canonical.id||snapshot.revision!==revision)throw Error("Invalid revision snapshot.");
      setCompare({title:"Revision "+revision,card:snapshot.card,rules:authoredRulesFromDefinition(snapshot.definition)});
    }catch(cause){setError(cause instanceof Error?cause.message:"Comparison failed.");}finally{setBusy(false);}
  };
  const restoreRevision=async(revision:number)=>{
    if(busy||stale)return;
    setBusy(true);setError("");
    try{
      const result=await mutate({action:"card-publication-read",catalogId:canonical.id,revision});
      const snapshot=result.snapshot;
      if(!snapshot||snapshot.catalogId!==canonical.id||snapshot.revision!==revision||snapshot.card.id!==canonical.id)throw Error("Invalid revision snapshot.");
      const restoredRules=authoredRulesFromDefinition(snapshot.definition);
      const validation=validateCardDraft(snapshot.card,{...authoringOptions,authoredRules:restoredRules});
      if(validation.issues.some(issue=>issue.severity==="error"))throw Error("This revision no longer passes current validation.");
      if(!await confirmAction({title:"Restore revision "+revision+" as draft?",objectName:card.displayName,consequence:"Replace the local draft with this saved revision. Live cards and matches are unchanged.",confirmLabel:"Restore draft"}))return;
      setDraft(snapshot.card);setRules(restoredRules);setStatus("Revision "+revision+" restored as a local draft.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Revision restoration failed.");}
    finally{setBusy(false);}
  };
  const stagePublication=async()=>{
    if(!canPublish)return;
    setBusy(true);setError("");
    try{
      const history=await mutate({action:"card-publication-history",catalogId:canonical.id});
      if(!Array.isArray(history.revisions))throw Error("Revision history unavailable.");
      const expectedRevision=history.revisions[0]?.revision??0;
      const preview=await mutate({action:"card-publication-preview",catalogId:canonical.id,draft,rules});
      if(!preview.candidate?.fingerprint)throw Error("Publication preview unavailable.");
      if(!await confirmAction({title:"Stage card revision?",objectName:card.displayName,consequence:"Save these properties and executable rules as a server revision. This does not change the live catalogue or matches.",confirmLabel:"Stage revision"}))return;
      const result=await mutate({action:"card-publication-stage",catalogId:canonical.id,draft,rules,expectedRevision,fingerprint:preview.candidate.fingerprint});
      setStatus("Server revision "+result.revision+" saved. Not published.");
      setHistory(null);
      notify("Card revision staged.");
      if(data.imported){await onSaved();window.dispatchEvent(new Event("bbp-card-imports-updated"));}
    }catch(cause){setError(cause instanceof Error?cause.message:"Revision staging failed.");}
    finally{setBusy(false);}
  };
  const publish=async()=>{
    if(!canPublish)return;
    const expectedHead=data.publishedRevision??0;
    setBusy(true);setError("");
    try{
      const history=await mutate({action:"card-publication-history",catalogId:canonical.id});
      if(!Array.isArray(history.revisions)||history.activeRevision!==expectedHead)throw Error("The published card changed. Reopen the editor before publishing.");
      const expectedRevision=history.revisions[0]?.revision??0;
      const preview=await mutate({action:"card-publication-preview",catalogId:canonical.id,draft,rules});
      if(!preview.candidate?.fingerprint)throw Error("Publication preview unavailable.");
      if(!await confirmAction({title:"Publish card changes?",objectName:card.displayName,consequence:"Confirm you have reviewed the printed text and tested the executable rules. Changes become available across the website and new matches; existing matches retain their definitions.",confirmLabel:"Publish card"}))return;
      const result=await mutate({action:"card-publication-publish",catalogId:canonical.id,draft,rules,expectedRevision,expectedHead,fingerprint:preview.candidate.fingerprint,confirmedReview:true});
      if(!result.published)throw Error("Publication was not confirmed.");
      const fresh=await onSaved(),next=draftFor(fresh),nextRules=ruleFor(fresh);
      try{localStorage.removeItem(key);}catch{/* published server revision remains authoritative */}
      setDraft(next);setRules(nextRules);setSaved(serialize(next,nextRules));setStale(undefined);setHistory(null);setActiveRevision(result.revision??0);
      window.dispatchEvent(new Event("bbp-card-overrides-updated"));
      window.dispatchEvent(new Event("bbp-card-imports-updated"));
      notify(fresh.status==="pending-review"?"Approved; waiting for the other Fusion face.":"Card published.");setStatus(fresh.status==="pending-review"?"Approved; waiting for the other Fusion face.":"Published revision "+result.revision+".");
    }catch(cause){setError(cause instanceof Error?cause.message:"Publication failed.");}
    finally{setBusy(false);}
  };
  const saveMetadata=async()=>{
    if(!metadataValid||busy)return;
    if(!await confirmAction({title:"Save live card metadata?",objectName:card.displayName,consequence:"Only artwork and reference metadata will be applied to the deployed catalogue. Gameplay characteristics and rules remain local drafts.",confirmLabel:"Save metadata"}))return;
    await changeLive("card-save",{card:{catalogId:canonical.id,expectedFingerprint:data.metadataFingerprint,...metadata}},"Card metadata saved.",true);
  };
  const resetMetadata=async()=>{
    if(!await confirmAction({title:"Restore original metadata?",objectName:card.displayName,consequence:"Restore repository artwork and reference fields.",confirmLabel:"Restore"}))return;
    await changeLive("card-reset",{catalogId:canonical.id},"Original card metadata restored.",true);
  };
  const saveRolling=async()=>{
    if(!rolling||!rollingValid||!rollingChanged)return;
    if(!await confirmAction({title:"Save rolling properties?",objectName:card.displayName,consequence:"These probabilities apply to newly created matches. Existing matches and replays retain their recorded values.",confirmLabel:"Save rolling"}))return;
    await changeLive("bakugan-roll-save",{rolling:{catalogId:rolling.catalogId,rollAccuracy:Number(accuracy),doubleCoreChance:Number(doubleCore)}},"Rolling properties saved.");
  };
  const resetRolling=async()=>{
    if(!rolling||!await confirmAction({title:"Restore rolling defaults?",consequence:"Restore the original probabilities for new matches.",confirmLabel:"Restore"}))return;
    await changeLive("bakugan-roll-reset",{catalogId:rolling.catalogId},"Rolling defaults restored.");
  };
  const testCard=async()=>{
    try{
      if(rolling&&!rollingValid)throw Error("Enter valid rolling probabilities before testing.");
      if(!persist())throw Error("Save or export the local draft before leaving the editor.");
      const unpublished=data.imported&&data.status==="incomplete"?{card:draft,authoredRules:rules,allowUnresolved:true as const}:testDraftFromBundle(bundle(),rolling?{accuracy:Number(accuracy),doubleCore:Number(doubleCore)}:undefined);
      // The rolling edits travel with the unpublished preview without a live save.
      const companions=data.imported&&draft.fusionPairId?(await fetchCardImports()).filter(entry=>entry.status!=="live"&&entry.card.fusionPairId===draft.fusionPairId&&entry.card.id!==draft.id).map(entry=>({card:entry.card,authoredRules:authoredRulesFromDefinition(entry.definition),...(entry.status==="incomplete"?{allowUnresolved:true as const}:{})})):[];
      const destination=prepareTestingHandoff(sessionStorage,accountId,{draft:unpublished,companions},crypto.randomUUID(),Date.now());
      transferringDraft.current=true;
      window.location.assign(destination);
    }catch(cause){transferringDraft.current=false;setError(cause instanceof Error?cause.message:"Test handoff failed.");}
  };
  const tabKeys=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
    const next=event.key==="ArrowRight"?(index+1)%tabs.length:event.key==="ArrowLeft"?(index+tabs.length-1)%tabs.length:event.key==="Home"?0:event.key==="End"?tabs.length-1:-1;
    if(next<0)return;event.preventDefault();openTab(tabs[next].id);document.getElementById(id+"-"+tabs[next].id)?.focus();
  };
  const original:GameCard={...canonical,catalogId:canonical.id,id:canonical.id};
  const goToIssue=(field:string,message:string)=>{
    if(field==="rules"){const match=message.match(/^Abilities\[(\d+)\]/);const ability=match?rules.abilities[Number(match[1])]:rules.abilities.find(item=>message.startsWith(item.id+":")||item.instructions.some(instruction=>message.startsWith(instruction.id+":")));if(ability)setFocusAbility(previous=>({id:ability.id,request:(previous?.request??0)+1}));}
    setTab(issueTab(field));setShowValidation(false);
    window.requestAnimationFrame(()=>{const target=Array.from(document.querySelectorAll<HTMLElement>("[data-editor-field]")).find(node=>node.dataset.editorField===field);if(target){for(let parent=target.parentElement;parent;parent=parent.parentElement)if(parent.tagName==="DETAILS")parent.setAttribute("open","");if(target.tagName==="DETAILS")target.setAttribute("open","");target.scrollIntoView({block:"center"});target.querySelector<HTMLElement>("input,select,textarea,button")?.focus({preventScroll:true});}else document.getElementById(id+"-panel-"+issueTab(field))?.focus();});
  };
  useEffect(()=>{if(initialTab!=="history")return;let cancelled=false;mutate({action:"card-publication-history",catalogId:canonical.id}).then(result=>{if(!cancelled&&Array.isArray(result.revisions)){setHistory(result.revisions);setActiveRevision(result.activeRevision??0);}}).catch(cause=>{if(!cancelled)setError(cause instanceof Error?cause.message:"Revision history failed.");});return()=>{cancelled=true;};},[initialTab,canonical.id]);
  const openTab=(next:Tab)=>{setTab(next);if(next==="history"&&history===null&&!busy)void loadHistory();};
  const comparePublished=()=>{setCompare({title:"Published definition",card:draftFor(data),rules:ruleFor(data)});openTab("history");};
  const differenceKeys=compare?Object.keys({...compare.card,...draft}).filter(key=>JSON.stringify(compare.card[key as keyof CardDraft])!==JSON.stringify(draft[key as keyof CardDraft])):[];
  const ruleDifferences=compare?(["play","abilities","provenance"] as const).filter(key=>JSON.stringify(compare.rules[key])!==JSON.stringify(rules[key])):[];
  const issueList=(items:typeof validation.issues)=>items.map((issue,index)=><button data-bb-control="button" type="button" className={styles.issue} data-severity={issue.severity} key={issue.code+"-"+index} onClick={()=>goToIssue(issue.field,issue.message)}><LucideIcon name={issue.severity==="error"?"circle-alert":issue.severity==="warning"?"info":"check"} size={17}/><span><strong>{issue.field.replace(/([a-z])([A-Z])/g,"$1 $2")}</strong>{issue.message}</span><LucideIcon name="chevron-right" size={15}/></button>);
  return <div className={styles.inspector} data-card-editor={canonical.id} aria-busy={busy} onKeyDown={event=>{if(!busy&&!zoom)browseCardKey(event,browse,next=>void goToCard(next));}}>
      <div className={styles.workspaceHeader}>
        <div className={styles.workspaceIdentity}><strong>{draft.displayName||card.displayName}</strong><span>{canonical.id.toUpperCase()} · {cardSetCode(canonical)}</span></div>
        <div className={styles.workspaceState}>
          <CardBrowseControls position={browse} onSelect={next=>void goToCard(next)} disabled={busy}/>
          <div className={styles.workspaceStatusChips}>
          <StatusChip tone={data.status==="incomplete"?"danger":data.status==="pending-review"?"warning":"success"}>{CARD_PUBLICATION_LABEL[data.status??"live"]}{data.publishedRevision?" · Rev "+data.publishedRevision:""}</StatusChip>
          {changed&&<StatusChip tone="info">Draft changes</StatusChip>}
          </div>
          <details className={styles.menu}><summary aria-label="Editor actions" title="Editor actions"><LucideIcon name="ellipsis"/></summary><div className={styles.menuList} onClick={event=>{if((event.target as HTMLElement).closest("button"))event.currentTarget.closest("details")?.removeAttribute("open");}}>
            <div className={styles.mobileMenuState}><StatusChip tone={data.status==="incomplete"?"danger":data.status==="pending-review"?"warning":"success"}>{CARD_PUBLICATION_LABEL[data.status??"live"]}{data.publishedRevision?" · Rev "+data.publishedRevision:""}</StatusChip>{changed&&<StatusChip tone="info">Draft changes</StatusChip>}</div>
            <button data-bb-control="button" type="button" disabled={busy||!!stale} onClick={()=>file.current?.click()}><LucideIcon name="files"/>Import draft</button>
            <button data-bb-control="button" type="button" disabled={busy||!!stale} onClick={exportDraft}><LucideIcon name="download"/>Export bundle</button>
            <button data-bb-control="button" type="button" disabled={!canPublish} onClick={()=>void previewPublication()}><LucideIcon name="check"/>Server validation</button>
            <button data-bb-control="button" type="button" disabled={!canPublish} onClick={()=>void stagePublication()}><LucideIcon name="layers"/>Stage revision</button>
            <button data-bb-control="button" type="button" disabled={busy} onClick={comparePublished}><LucideIcon name="history"/>Compare with published</button>
            <button data-bb-control="button" type="button" disabled={busy||!changed} onClick={()=>void resetDraft()}><LucideIcon name="undo-2"/>Discard draft</button>
          </div></details>
        </div>
      </div>
      <input ref={file} type="file" accept=".json,application/json" hidden onChange={event=>{const selected=event.target.files?.[0];if(selected)void importDraft(selected);}}/>
      <div className={styles.inspectorBody}>
        <aside className={styles.preview} aria-label="Original card reference">
          <button type="button" className={styles.previewImage} onClick={()=>setZoom(!zoom)} aria-label={zoom?"Close enlarged card":"Enlarge original card"} aria-expanded={zoom}><ResponsiveCardImage card={original} presentation="inspector" alt={"Original scan of "+canonical.displayName}/><span><LucideIcon name="image" size={16}/> Original scan</span></button>
          <div className={styles.referenceDetails}><span>{draft.faction} · {draft.type}</span>{rolling&&<div className={styles.rollingSummary}><BakuganRollingStat kind="rollAccuracy" value={rolling.rollAccuracy} plain/><BakuganRollingStat kind="doubleCoreChance" value={rolling.doubleCoreChance} plain/></div>}{changed&&<span className={styles.hint}>Draft differs from published definition</span>}</div>
          {data.importIssues?.length?<details className={styles.importIssues}><summary>Import diagnostics ({data.importIssues.length})</summary><ul>{data.importIssues.map((issue,index)=><li key={index}>{issue.message}</li>)}</ul></details>:null}
        </aside>
        {zoom&&<div className={styles.zoom} role="group" aria-label="Enlarged card"><button data-bb-control="button" type="button" className={styles.iconButton} onClick={()=>setZoom(false)} aria-label="Close enlarged card"><LucideIcon name="x"/></button><ResponsiveCardImage card={original} presentation="inspector" alt={"Enlarged scan of "+canonical.displayName}/></div>}
        <div className={styles.controls}>
          <div className={styles.inspectorTabs} role="tablist" aria-label="Card editor sections">{tabs.map((item,index)=>{const count=errors.filter(issue=>issueTab(issue.field)===item.id).length;const warn=warnings.filter(issue=>issueTab(issue.field)===item.id).length;return <button data-bb-control="tab" key={item.id} id={id+"-"+item.id} type="button" role="tab" aria-controls={id+"-panel-"+item.id} aria-selected={tab===item.id} tabIndex={tab===item.id?0:-1} onKeyDown={event=>tabKeys(event,index)} onClick={()=>openTab(item.id)}><LucideIcon name={item.icon} size={19}/><span>{item.label}</span>{count+warn>0&&<span className={styles.tabCount} data-error={count>0}>{count+warn}</span>}</button>;})}</div>
          <div className={styles.scrollPane}>
            {stale&&<div className={styles.notice} role="alert"><strong>Draft from an older version</strong><p>The reviewed card changed. Review or discard the previous draft.</p><div className={styles.actions}><ActionButton type="button" tone="secondary" onClick={()=>void loadStaleDraft()}>Review old draft</ActionButton><ActionButton type="button" tone="quiet" onClick={()=>void resetDraft()}>Discard old draft</ActionButton></div></div>}
            <div role="tabpanel" tabIndex={-1} id={id+"-panel-"+tab} aria-labelledby={id+"-"+tab} className={styles.editorSection}>
              {tab==="properties"&&<><CardPropertiesEditor draft={draft} onChange={patch} disabled={busy||Boolean(stale)} issues={validation.issues} allowReprintReview={Boolean(data.imported&&!data.publishedRevision)}/>{!data.imported&&!data.publishedRevision&&<details className={styles.ruleSection}><summary>Live artwork override</summary><p className={styles.hint}>Applies only artwork and reference metadata. Other changes remain in the draft.</p><div className={styles.actions}><ActionButton type="button" tone="secondary" disabled={busy||!!stale||!metadataValid} onClick={()=>void saveMetadata()}>Apply metadata only</ActionButton><ActionButton type="button" tone="quiet" disabled={busy||!!stale} onClick={()=>void resetMetadata()}>Restore artwork</ActionButton></div></details>}</>}
              {tab==="printed"&&<PrintedTextEditor draft={draft} rules={rules} suggested={suggested} reviewedText={data.reviewed.sourceText} onChange={patch} onRegenerate={()=>void regenerate()} disabled={busy||Boolean(stale)}/>}
              {tab==="rules"&&<section className={styles.editorSection} data-editor-field="rules">
                <div className={styles.actions}><ActionButton type="button" tone="secondary" disabled={busy||!!stale||!suggested} onClick={()=>void regenerate()}><LucideIcon name="sparkles" size={16}/> Generate rules</ActionButton><ActionButton type="button" tone="quiet" disabled={busy||!!stale} onClick={()=>void restoreRules()}>Restore reviewed</ActionButton></div>
                <details className={styles.ruleSection}><summary>Play, costs & choices</summary><RuleField schema={ruleSchema("CardPlayDefinition")} value={rules.play} label="Card play" onChange={value=>updateRules({play:value as AuthoredRules["play"]})} disabled={busy||!!stale}/></details>
                <AbilityBuilder focusAbility={focusAbility} value={rules.abilities} onChange={abilities=>updateRules({abilities})} disabled={busy||!!stale}/>
                <details className={styles.ruleSection} data-editor-field="provenance"><summary>Sources & provenance</summary><RuleField schema={ruleSchema("RuleProvenance")} value={rules.provenance} label="Provenance" onChange={value=>updateRules({provenance:value as AuthoredRules["provenance"]})} disabled={busy||!!stale}/></details>
              </section>}
              {tab==="rolling"&&card.type==="Character"&&rolling&&<section className={styles.editorSection}>
                <h3>Rolling probabilities</h3><div className={styles.rollingFields}>
                <Field label="Roll accuracy (%)" hint={"Default "+rolling.defaultRollAccuracy+"%"}><input data-bb-control="field" type="number" min={0} max={100} step={1} value={accuracy} disabled={busy} onChange={e=>setAccuracy(e.target.value)}/></Field>
                <Field label="Double Core chance (%)" hint={"Default "+rolling.defaultDoubleCoreChance+"%"}><input data-bb-control="field" type="number" min={0} max={100} step={1} value={doubleCore} disabled={busy} onChange={e=>setDoubleCore(e.target.value)}/></Field></div>
                {!rollingValid&&<p role="alert">Use whole numbers from 0 to 100.</p>}
                <p className={styles.hint}>Rolling overrides apply separately to new matches. The test handoff includes unsaved rolling values.</p>
                <div className={styles.actions}><ActionButton type="button" disabled={busy||!rollingValid||!rollingChanged} onClick={()=>void saveRolling()}>Apply rolling changes</ActionButton><ActionButton type="button" tone="quiet" disabled={busy||!rollingChanged} onClick={()=>{setAccuracy(String(rolling.rollAccuracy));setDoubleCore(String(rolling.doubleCoreChance));}}>Discard changes</ActionButton><ActionButton type="button" tone="quiet" disabled={busy} onClick={()=>void resetRolling()}>Restore defaults</ActionButton></div>
              </section>}
              {tab==="history"&&<section className={styles.editorSection}>
                <div className={styles.sectionIntro}><h3>Revision history</h3><ActionButton type="button" tone="quiet" disabled={busy} onClick={()=>void loadHistory()}><LucideIcon name="refresh-cw" size={17}/> Refresh</ActionButton></div>
                <div className={styles.actions}><ActionButton type="button" tone="secondary" disabled={busy} onClick={comparePublished}>Compare with published</ActionButton>{data.publishedRevision>0&&<ActionButton type="button" tone="quiet" disabled={busy} onClick={()=>void restoreRepositoryDraft()}>Use repository version</ActionButton>}</div>
                {compare&&<div className={styles.comparison}><div className={styles.sectionIntro}><h3>{compare.title} vs draft</h3><button data-bb-control="button" className={styles.iconButton} type="button" aria-label="Close comparison" onClick={()=>setCompare(null)}><LucideIcon name="x" size={17}/></button></div>{differenceKeys.length+ruleDifferences.length===0?<p>No differences.</p>:<>{differenceKeys.map(key=><details key={key}><summary>{key}</summary><div className={styles.compareColumns}><div><small>{compare.title}</small><pre>{JSON.stringify(compare.card[key as keyof CardDraft],null,2)??"—"}</pre></div><div><small>Draft</small><pre>{JSON.stringify(draft[key as keyof CardDraft],null,2)??"—"}</pre></div></div></details>)}{ruleDifferences.map(key=><details key={key}><summary>{key}</summary><div className={styles.compareColumns}><div><small>{compare.title}</small><pre>{JSON.stringify(compare.rules[key],null,2)}</pre></div><div><small>Draft</small><pre>{JSON.stringify(rules[key],null,2)}</pre></div></div></details>)}</>}</div>}
                {history===null?<p className={styles.hint}>{busy?"Loading revisions…":"No revisions loaded."}</p>:history.length===0?<p className={styles.hint}>No saved revisions.</p>:<ol className={styles.revisionList}>{history.map(entry=><li key={entry.revision}><div><strong>Revision {entry.revision}</strong><StatusChip tone={entry.revision===activeRevision?"success":"neutral"}>{entry.revision===activeRevision?"Live":"Saved"}</StatusChip><span>{new Date(entry.created_at).toLocaleString()} · {entry.actor_id}</span></div><div className={styles.actions}><ActionButton type="button" tone="quiet" disabled={busy} onClick={()=>void compareRevision(entry.revision)}>Compare</ActionButton><ActionButton type="button" tone="secondary" disabled={busy||!!stale} onClick={()=>void restoreRevision(entry.revision)}>Restore draft</ActionButton></div></li>)}</ol>}
              </section>}
            </div>
            {tab!=="history"&&validation.issues.some(issue=>issueTab(issue.field)===tab&&issue.severity!=="info")&&<div className={styles.tabIssues}>{issueList(validation.issues.filter(issue=>issueTab(issue.field)===tab&&issue.severity!=="info"))}</div>}
          </div>
        </div>
      </div>
      {showValidation&&<section className={styles.validationDrawer} aria-label="Validation issues"><div className={styles.sectionIntro}><h3>Validation</h3><button data-bb-control="button" className={styles.iconButton} type="button" aria-label="Close validation" onClick={()=>setShowValidation(false)}><LucideIcon name="x"/></button></div>{validation.issues.length?issueList(validation.issues):<p>No structural issues detected. Gameplay still requires review.</p>}</section>}
      {error&&<p className={styles.error} role="alert">{error}</p>}
      <footer className={styles.footer}>
        <div className={styles.footerStatus}><button data-bb-control="button" type="button" className={styles.validationButton} aria-expanded={showValidation} onClick={()=>setShowValidation(!showValidation)}><LucideIcon name={errors.length||warnings.length?"circle-alert":"check"} size={18}/><StatusChip tone={errors.length?"danger":warnings.length?"warning":"success"}>{!checksReady?"Checking…":errors.length?errors.length+" errors":warnings.length?warnings.length+" warnings":"Checks passed"}</StatusChip></button><p role="status">{status}</p></div>
        <div className={styles.footerActions}>
          <ActionButton type="button" tone="secondary" disabled={busy||!!stale||(errors.length>0&&data.status!=="incomplete")||!checksReady} onClick={testCard}><LucideIcon name="play" size={16}/> Test Card</ActionButton>
          <ActionButton type="button" tone="save" disabled={busy||!!stale||!changed} onClick={()=>persist()}>Save Draft</ActionButton>
          <ActionButton type="button" disabled={!canPublish} onClick={()=>void publish()}>{unpublished?"Approve & Publish":"Publish Changes"}</ActionButton>
        </div>
      </footer>
    </div>;
}
export function AdminCardEditor({card,onClose,browseCards,onBrowseCard}:{card:GameCard;onClose:()=>void;browseCards?:readonly GameCard[];onBrowseCard?:(card:GameCard)=>void}){
  const {authUser}=useAppFields(["authUser"]);
  const [initialTab,setInitialTab]=useState<Tab>("properties"),[editorBusy,setEditorBusy]=useState(false);
  const closeRef=useRef<{close:()=>void}>(null);
  const [data,setData]=useState<EditorRecord|null>(null),[error,setError]=useState(""),[attempt,setAttempt]=useState(0);
  const reload=useCallback(async()=>{const result=await request(card.catalogId);setData(result);return result;},[card.catalogId]);
  useEffect(()=>{
    const controller=new AbortController();
    request(card.catalogId,controller.signal).then(result=>{if(!controller.signal.aborted){setData(result);setError("");}}).catch(cause=>{if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:"Unable to load card.");});
    return()=>controller.abort();
  },[card.catalogId,attempt]);
  if(!authUser?.roles?.includes("administrator"))return <CardEditorDialog title="Card editor" onClose={onClose}><p className={styles.loading} role="alert">Administrator access is required.</p></CardEditorDialog>;
  const record=data?.canonical.id===card.catalogId?data:null;
  return <CardEditorDialog title="Edit Card" busy={editorBusy&&!!record} onClose={()=>{if(record&&closeRef.current)closeRef.current.close();else onClose();}}>
    {record?<AdministratorInspector key={record.canonical.id+":"+authUser.id} data={record} accountId={authUser.id} onClose={onClose} onSaved={reload} browseCards={browseCards} onBrowseCard={onBrowseCard?(next,tab)=>{setInitialTab(tab);setError("");setEditorBusy(false);onBrowseCard(next);}:undefined} initialTab={initialTab} closeRef={closeRef} onBusyChange={setEditorBusy}/>:<div className={styles.loading}>
      <CardBrowseControls position={onBrowseCard?cardBrowsePosition(browseCards,card.catalogId):undefined} onSelect={next=>{setError("");onBrowseCard?.(next);}}/>
      {error?<p role="alert">{error}</p>:<p role="status">Loading card properties…</p>}{error&&<ActionButton type="button" onClick={()=>setAttempt(value=>value+1)}>Retry</ActionButton>}
    </div>}
  </CardEditorDialog>;
}
