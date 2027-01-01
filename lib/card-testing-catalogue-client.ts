import { cardDraftBaseFingerprint,cardDraftStoragePrefix,type LocalCardDraft } from "./content/card-editor-draft";
import { CARD_EDITOR_VERSION, type CardDraft } from "./content/card-authoring";
import { authoredRulesFromDefinition } from "./content/rule-authoring-schema";
import type { ImportedCard } from "./content/card-import";
import type { RuleDefinition } from "./rules/model";
import type { GameCard } from "./game";
import { catalogueDraft, validateTestDrafts, type TestDraft } from "./testing/draft-input";

type Staged = {card:CardDraft;definition:RuleDefinition;revision:number};
type EditorRecord = {card:GameCard;reviewed:RuleDefinition;publishedRevision:number;status?:ImportedCard["status"]};

async function adminData<T>(section:string,signal:AbortSignal,id?:string):Promise<T>{
  const response=await fetch("/api/admin?section="+section+(id?"&id="+encodeURIComponent(id):""),{cache:"no-store",credentials:"same-origin",signal});
  if(!response.ok)throw Error("Administrator testing catalogue unavailable.");
  return await response.json() as T;
}

/** Capture once, for this administrator and this test. Never mutate the public
 * catalogue or silently replace a valid staged definition with a stale local draft. */
export async function fetchTestingCatalogue(accountId:string,signal:AbortSignal,storage?:Storage){
  const payload=await adminData<{imports:ImportedCard[];staged:Staged[]}>("testing-catalogue",signal);
  if(!Array.isArray(payload.imports)||!Array.isArray(payload.staged))throw Error("Invalid testing catalogue response.");
  const drafts=new Map<string,TestDraft>();
  for(const entry of payload.imports){
    if(entry.status==="live")continue;
    drafts.set(entry.card.id,{...catalogueDraft(entry.card,authoredRulesFromDefinition(entry.definition),entry.status,entry.status==="incomplete"),publicationStatus:entry.status});
  }
  for(const entry of payload.staged)drafts.set(entry.card.id,{...catalogueDraft(entry.card,authoredRulesFromDefinition(entry.definition),"staged"),publicationStatus:drafts.get(entry.card.id)?.publicationStatus??"live"});
  const warnings:string[]=[];
  const prefix=cardDraftStoragePrefix(accountId),saved:LocalCardDraft[]=[];
  try{
    const local=storage??window.localStorage;
    for(let i=0;i<local.length;i++){
      const key=local.key(i);if(!key?.startsWith(prefix))continue;
      try{
        const record=JSON.parse(local.getItem(key)??"null") as LocalCardDraft|null;
        if(!record||record.version!==CARD_EDITOR_VERSION||typeof record.draft?.id!=="string"||key!==prefix+encodeURIComponent(record.draft.id))throw Error("Invalid saved draft.");
        saved.push(record);
      }catch{warnings.push("A saved card draft could not be read.");}
    }
  }catch{warnings.push("Local card drafts are unavailable on this device.");}
  // Limit concurrent editor-record reads; these include canonical fingerprints.
  for(let offset=0;offset<saved.length;offset+=4)await Promise.all(saved.slice(offset,offset+4).map(async record=>{
    try{
      const data=await adminData<EditorRecord>("card-editor",signal,record.draft.id);
      if(data.card.catalogId!==record.draft.id||record.baseFingerprint!==cardDraftBaseFingerprint(data))throw Error("Draft requires review after a catalogue change.");
      const draft={...catalogueDraft(record.draft,record.rules,"local",data.status==="incomplete"),publicationStatus:data.status??"live" as const};
      validateTestDrafts([draft],true);
      drafts.set(record.draft.id,draft);
    }catch(cause){if(signal.aborted)throw cause;warnings.push(record.draft.id.toUpperCase()+": "+(cause instanceof Error?cause.message:"Draft unavailable."));}
  }));
  return {drafts:validateTestDrafts([...drafts.values()].sort((a,b)=>a.card.id.localeCompare(b.card.id)),true),warnings};
}
