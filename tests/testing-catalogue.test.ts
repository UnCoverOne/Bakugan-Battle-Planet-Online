import test from "node:test";
import assert from "node:assert/strict";
import {CONTROLLED_CATALOGUE,CARD_SET_INFO,textFingerprint} from "../lib/content/catalogue";
import {CARD_BY_ID,BAKUGAN} from "../lib/data";
import {CARD_EDITOR_VERSION,cardDraftFromCatalogue,validateCardDraft} from "../lib/content/card-authoring";
import {authoredRulesFromDefinition} from "../lib/content/rule-authoring-schema";
import {reviewedRuleDefinitionForAuthoring,ruleDefinitionForCard} from "../lib/rules/catalogue";
import {catalogueDraft,testRecipeRuntime,validateTestDrafts} from "../lib/testing/draft-input";
import {draftCharacter} from "../lib/testing/draft-presets";
import {createTestRecipe,writeTestSession,readTestSession} from "../lib/testing/session";
import {TestTimeline} from "../lib/testing/timeline";
import {changeScenarioPhase,scenarioFromOpening,moveScenarioCard} from "../lib/testing/scenario-model";
import {temporaryAmount} from "../lib/rules/temporary";
import {fetchTestingCatalogue} from "../lib/card-testing-catalogue-client";
import {withIsolatedTestRules} from "../lib/rules/isolated-definitions";

const recipe=createTestRecipe("12345678-1234-4234-8234-123456789abc","catalogue-test");
function local(id:string,amount?:number){
 const card=cardDraftFromCatalogue(CONTROLLED_CATALOGUE.find(c=>c.id===id)!);
 const rules=authoredRulesFromDefinition(reviewedRuleDefinitionForAuthoring(id));
 if(amount!==undefined){
  const instruction=rules.abilities[0].instructions[0],effect=instruction.effects[0];
  assert.equal(effect.kind,"modify-stat");
  if(effect.kind!=="modify-stat")throw Error("Expected modifier.");
  const updated={...effect,amount};
  instruction.effects=[updated];instruction.actions=[updated];
 }
 return catalogueDraft(card,rules,"local");
}
test("a normal scenario resolves a rule-only local draft and retains it across history recovery",()=>{
 const draft=local("bb-2",777), initial=new TestTimeline(recipe);
 const scenario=changeScenarioPhase(scenarioFromOpening(initial.opening.match),"power");
 scenario.priority="A";scenario.players.A.zones.hand[0]=draft.card.id;
 for(let i=0;i<10;i++)scenario.players.A=moveScenarioCard(scenario.players.A,"deck",scenario.players.A.zones.deck.length-1,"energy");
 scenario.players.A.energy=10;
 const input={...recipe,scenario,catalogueDrafts:[draft]};
 const t=new TestTimeline(input),card=t.opening.match.players[0].hand[0];
 assert.equal(card.effect,CARD_BY_ID.get("bb-2")!.effect);
 assert.equal(card.testingDraft,recipe.sessionId);
 assert.throws(()=>ruleDefinitionForCard(card),/outside its testing session/);
 t.apply({type:"command",actor:"test-a",command:{type:"PREPARE_CARD_PLAY",cardId:card.id,choices:{}}},t.view().revision);
 for(let i=0;i<2;i++)t.apply({type:"command",actor:t.view().frame.match.priority as "test-a"|"test-b",command:{type:"PASS_PRIORITY"}},t.view().revision);
 assert.equal(temporaryAmount(t.view().frame.match,t.opening.match.players[0].bakugan[0].id,"power"),777);
 const result=t.view();
 const restored=new TestTimeline(input,result.history,t.opening.fingerprint);
 assert.equal(restored.view().frame.fingerprint,result.frame.fingerprint);
 assert.equal(CARD_BY_ID.get("bb-2")!.testingDraft,undefined);
 const memory=new Map<string,string>();
 const storage={getItem:(key:string)=>memory.get(key)??null,setItem:(key:string,value:string)=>{memory.set(key,value);},removeItem:(key:string)=>{memory.delete(key);}};
 assert.ok(writeTestSession(storage,"admin",{recipe:t.opening.recipe,fingerprint:t.opening.fingerprint,history:result.history}));
 assert.equal(readTestSession(storage,"admin").kind,"ready");
});
test("unpublished printings can be injected by ID in a normal test without touching the live catalogue",()=>{
 const base=local("bb-2");
 // Alternate printing IDs may share an actual collector number only in sets
 // whose policy allows alternate printings; choose an unused set number.
 const set="SG",number=Array.from({length:CARD_SET_INFO[set].collectorTotal},(_,i)=>i+1).find(n=>!CONTROLLED_CATALOGUE.some(c=>c.id.startsWith("sg-")&&c.number===n));
 const id=number?"sg-"+number:"sg-209-testing-printing";
 const card={...base.card,id,number:number??209,collectorNumber:String(number??209),slug:"testing-unpublished-printing",constructionIdentity:"identity:"+id,displayName:"Testing unpublished printing"};
 const generated=validateCardDraft(card).generatedDefinition;
 assert.ok(generated);
 const draft=catalogueDraft(card,authoredRulesFromDefinition(generated),"pending-review");
 const t=new TestTimeline({...recipe,catalogueDrafts:[draft]});
 const result=t.apply({type:"intervene",edit:{label:"Add pending card",edits:[{type:"add-card",seat:"A",catalogId:id,to:{zone:"hand"}}]}},0);
 const added=result.frame.match.players[0].hand.find(c=>c.catalogId===id);
 assert.equal(added?.testingDraft,recipe.sessionId);
 assert.equal(CARD_BY_ID.has(id),false);
});
test("catalogue snapshots are not limited to four presets and explicit handoffs take precedence",()=>{
 const ids=CONTROLLED_CATALOGUE.filter(c=>c.type==="Action").slice(0,5).map(c=>c.id);
 const drafts=ids.map(id=>local(id));
 assert.equal(validateTestDrafts(drafts,true).length,5);
 assert.throws(()=>validateTestDrafts(drafts),/one to four/);
 const first=local("bb-2",777),other=local("bb-2",999),runtime=testRecipeRuntime({...recipe,catalogueDrafts:[first],drafts:{cards:[other],focus:"bb-2"}});
 const card=runtime.cards.get("bb-2")!;
 withIsolatedTestRules(recipe.sessionId,runtime.definitions,()=>{
  const effect=ruleDefinitionForCard(card).abilities[0].instructions[0].effects[0];
  assert.equal(effect.kind==="modify-stat"?effect.amount:undefined,999);
 });
});
test("Character replacement and isolated back-face draft use the draft rather than the live definition",()=>{
 const original=BAKUGAN.find(b=>b.fusionCharacter)!;
 const front=local(original.character.catalogId),back=local(original.fusionCharacter!.catalogId);
 back.card={...back.card,bPower:(back.card.bPower??0)+123};
 const runtime=testRecipeRuntime({...recipe,catalogueDrafts:[back]});
 assert.equal(draftCharacter(original.character.catalogId,runtime.cards)?.fusionCharacter?.bPower,back.card.bPower);
 front.card={...front.card,bPower:(front.card.bPower??0)+321};
 const t=new TestTimeline({...recipe,catalogueDrafts:[front,back]});
 const result=t.apply({type:"intervene",edit:{label:"Replace Character",edits:[{type:"replace-bakugan",seat:"A",slot:0,catalogId:back.card.id}]}},0);
 assert.equal(result.frame.match.players[0].bakugan[0].fused,true);
 assert.equal(result.frame.match.players[0].bakugan[0].character.testingDraft,recipe.sessionId);
 assert.equal(result.frame.match.players[0].bakugan[0].bPower,front.card.bPower);
 assert.equal(result.frame.match.players[0].bakugan[0].fusionCharacter?.bPower,back.card.bPower);
 assert.notEqual(CARD_BY_ID.get(front.card.id)?.bPower,front.card.bPower);
});

test("administrator catalogue precedence is local then staged and stale local drafts are reported",async t=>{
 const staged=local("bb-2",555),valid=local("bb-2",777),stale=local("bb-3");
 const records=[{card:staged.card,definition:validateCardDraft(staged.card,{baseCardId:staged.card.id,authoredRules:staged.authoredRules}).authoredDefinition!,revision:1}];
 const editor={card:CARD_BY_ID.get("bb-2")!,reviewed:reviewedRuleDefinitionForAuthoring("bb-2"),publishedRevision:0};
 const key=(id:string)=>"bbp-card-editor-draft-v2:admin:"+id;
 const memory=new Map([
  [key(valid.card.id),JSON.stringify({version:CARD_EDITOR_VERSION,baseFingerprint:textFingerprint(JSON.stringify(editor)),draft:valid.card,rules:valid.authoredRules})],
  [key(stale.card.id),JSON.stringify({version:CARD_EDITOR_VERSION,baseFingerprint:"stale",draft:stale.card,rules:stale.authoredRules})],
  ["bbp-card-editor-draft-v2:another:bb-2","unrelated"],
 ]);
 const storage={get length(){return memory.size;},key:(index:number)=>[...memory.keys()][index]??null,getItem:(name:string)=>memory.get(name)??null,setItem:(name:string,value:string)=>{memory.set(name,value);},removeItem:(name:string)=>{memory.delete(name);},clear:()=>memory.clear()};
 t.mock.method(globalThis,"fetch",async (url:string)=>{
  const query=new URL(url,"https://test.invalid").searchParams;
  return Response.json(query.get("section")==="testing-catalogue"?{imports:[],staged:records}:editor);
 });
 const captured=await fetchTestingCatalogue("admin",new AbortController().signal,storage);
 assert.equal(captured.drafts.length,1);
 assert.equal(captured.drafts[0].source,"local");
 assert.equal(captured.warnings.length,1);
 assert.match(captured.warnings[0],/BB-3/);
 const installed=testRecipeRuntime({...recipe,catalogueDrafts:captured.drafts});
 const effect=installed.definitions.get("bb-2")!.abilities[0].instructions[0].effects[0];
 assert.equal(effect.kind==="modify-stat"?effect.amount:undefined,777);
});
