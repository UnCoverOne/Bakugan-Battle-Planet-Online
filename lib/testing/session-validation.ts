import type { GameCard } from "../game";
import { ruleDefinitionForCard } from "../rules/catalogue";
import { CURRENT_GAME_VERSION_PROFILE } from "../content/versions";
import { validateScenarioConfig } from "./scenario";
import { validateReplayTestReference } from "./replay-reference";
import type { TestRecipe, TestDraftPreset } from "./session";
import type { TestDraft } from "./draft-input";

const TEST_SESSION_SCHEMA = 1 as const;
const isRecord=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const seedPattern=/^[a-zA-Z0-9._:-]{1,128}$/;

/** Shared recipe checks. The provided draft validator must perform full authored-rule validation. */
export function validateTestRecipeCore(value:unknown, validateTestDrafts:(input:unknown,catalogue?:boolean)=>TestDraft[]):TestRecipe{
  if(!isRecord(value)||value.schema!==TEST_SESSION_SCHEMA||value.template!=="standard-opening"
    ||typeof value.sessionId!=="string"||!uuid.test(value.sessionId)||typeof value.seed!=="string"||!seedPattern.test(value.seed))
    throw new Error("Invalid test session recipe.");
  const versions=value.versions;
  if(!isRecord(versions)||Object.entries(CURRENT_GAME_VERSION_PROFILE).some(([key,version])=>versions[key]!==version))
    throw new Error("This test session belongs to a different game version.");
  if (Number(value.scenario!==undefined)+Number(value.drafts!==undefined)+Number(value.replay!==undefined)>1)
    throw Error("Choose one testing source.");
  let drafts:TestDraftPreset|undefined;
  if(value.drafts!==undefined){
    if(!isRecord(value.drafts))throw Error("Invalid draft preset.");
    const cards=validateTestDrafts(value.drafts.cards),focus=value.drafts.focus;
    if(typeof focus!=="string"||!cards.some(draft=>draft.card.id===focus))throw Error("The selected draft is unavailable.");
    const selected=cards.find(draft=>draft.card.id===focus)!;
    if(value.drafts.activeHero!==undefined&&(value.drafts.activeHero!==true||!["Hero","Flip Hero"].includes(selected.card.type)))
      throw Error("Only a Hero can start in play.");
    drafts={cards,focus,...(value.drafts.activeHero?{activeHero:true}:{})};
  }
  const catalogueDrafts=value.catalogueDrafts===undefined?undefined:validateTestDrafts(value.catalogueDrafts,true);
  if(value.replay&&catalogueDrafts?.length)throw Error("Replay checkpoints cannot use draft catalogue overrides.");
  let publications:GameCard[]|undefined;
  if(value.publications!==undefined){
    if(!Array.isArray(value.publications)||value.publications.length>2000||JSON.stringify(value.publications).length>2_000_000)throw Error("Invalid published catalogue snapshot.");
    publications=value.publications as GameCard[];
    if(new Set(publications.map(c=>c.catalogId)).size!==publications.length||publications.some(c=>!c.publication||c.testingDraft||c.id!==c.catalogId))throw Error("Invalid published card snapshot.");
    for(const card of publications)ruleDefinitionForCard(card);
  }
  return {schema:TEST_SESSION_SCHEMA,sessionId:value.sessionId,seed:value.seed,template:"standard-opening",versions:{...CURRENT_GAME_VERSION_PROFILE},
    ...(value.scenario===undefined?{}:{scenario:validateScenarioConfig(value.scenario)}),...(drafts?{drafts}:{}),
    ...(value.replay===undefined?{}:{replay:validateReplayTestReference(value.replay)}),...(publications?{publications}:{}),...(catalogueDrafts?{catalogueDrafts}:{})};
}
