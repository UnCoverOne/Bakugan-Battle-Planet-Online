import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {CARDS,STARTER_DECKS,makePlayer} from "../lib/data";
import {createMatch,redactForPlayer,type GameCard} from "../lib/game";
import {flipDamageCard,resolveManualDamage} from "../lib/manualDamage";
import {ensureRulesState} from "../lib/rules/state";
import {armorOpacity,armorReduction,damageView,DAMAGE_PRESENTATION_TIMING} from "../components/game-screen-v2/damagePresentationState";
import {eventsOf,resolvePresentationTransition} from "../components/game-screen-v2/animation/events/presentationEvents";
import {armorDefinition} from "../components/game-screen-v2/animation/definitions/presentationDefinitions";
import {resolveTurnProgress} from "../components/game-screen-v2/turnProgressState";

function setup(pending=8){
  const a=makePlayer("a","Dan",STARTER_DECKS[0]),b=makePlayer("b","Magnus",STARTER_DECKS[1]);
  const match=createMatch("DAMAGE","bo1",[a,b]);match.turn=1;match.phase="damage";match.pendingLoser=a.id;match.priority=a.id;match.pendingDamage=pending;match.damageOrigin=b.bakugan[0].id;
  return match;
}
function gear():GameCard{const card=CARDS.find(c=>c.catalogId==="sv-105")!;return {...card,id:"armor-card"};}
test("damage view is public but only the damaged player may flip",()=>{
  const match=setup();
  assert.equal(damageView(match,"a")?.remaining,8);assert.equal(damageView(match,"a")?.canFlip,true);
  assert.equal(damageView(redactForPlayer(match,"b"),"b")?.ownerId,"a");assert.equal(damageView(match,"b")?.canFlip,false);
  match.players[0].deckCards=[];match.players[0].deck=0;
  assert.equal(damageView(match,"a")?.canFlip,true); // empty Deck still requires the authoritative deck-out action
  match.phase="result";assert.equal(damageView(match,"a"),null);
});
test("shield amount is only actual capped Armor reduction, not the ordinary damage card",()=>{
  const match=setup();match.players[0].deckCards=[gear()];match.players[0].deck=1;
  const after=flipDamageCard(match,"a");
  assert.equal(after.pendingDamage,5);assert.equal(armorReduction(match,after,"a"),2);
  assert.equal(armorReduction(redactForPlayer(match,"b"),redactForPlayer(after,"b"),"a"),2);
  assert.equal(armorReduction(match,{...after,version:after.version+1},"a"),0);
  assert.equal(armorReduction(match,after,"b"),0);
  const ignored=setup();ignored.players[0].deckCards=[gear()];ignored.players[0].deck=1;
  ensureRulesState(ignored).ignoreArmorRating!.b=true;
  const noArmor=flipDamageCard(ignored,"a");assert.equal(noArmor.pendingDamage,7);assert.equal(armorReduction(ignored,noArmor,"a"),0);
  const capped=setup(2);capped.players[0].deckCards=[gear()];capped.players[0].deck=1;
  const finished=flipDamageCard(capped,"a");assert.equal(armorReduction(capped,finished,"a"),1);
});
test("a Flip revealed on the last damage still requires a decision",()=>{
  const match=setup(1);
  const flip=CARDS.find(c=>c.type==="Flip")!;match.players[0].deckCards=[{...flip,id:"last-flip"}];match.players[0].deck=1;
  const revealed=flipDamageCard(match,"a");
  assert.equal(damageView(revealed,"a")?.remaining,0);assert.equal(damageView(revealed,"a")?.decision,true);
  assert.equal(damageView(revealed,"a")?.canFlip,false);assert.equal(damageView(revealed,"b")?.decision,false);
  assert.equal(damageView(resolveManualDamage(revealed,"a"),"a"),null);
});
test("Armor feedback uses shared clock timings and retains opacity on interruption",()=>{
  const t=DAMAGE_PRESENTATION_TIMING;assert.equal(t.armorEnter+t.armorHold+t.armorExit,850);
  assert.equal(armorOpacity(0),0);assert.equal(armorOpacity(0,.6),.6);assert.equal(armorOpacity(100),1);
  assert.equal(armorOpacity(750),.5);assert.equal(armorOpacity(850),0);assert.equal(armorOpacity(200,0,true),1);
});
test("post-damage priority stays Damage and an effect attack preserves interrupted progression",()=>{
  const match=setup();match.phase="postDamage";
  assert.equal(resolveTurnProgress(match)?.stepKey,"damage");
  match.phase="damage";match.pendingEffectDamageResume={phase:"endPlay",sourceEffectId:"effect",priority:"a",deadline:0,stepLabel:"Play"};
  assert.equal(resolveTurnProgress(match)?.phaseKey,"end");assert.equal(resolveTurnProgress(match)?.stepKey,"play");
});
test("board owns damage, shield feedback and shared artwork; legacy overlays are retired",()=>{
  const read=(name:string)=>readFileSync(new URL("../components/game-screen-v2/"+name,import.meta.url),"utf8");
  assert.equal(existsSync(new URL("../components/game-screen-v2/DamageStepLayer.tsx",import.meta.url)),false);
  assert.equal(existsSync(new URL("../components/game-screen-v2/DamageStepLayer.module.css",import.meta.url)),false);
  assert.equal(existsSync(new URL("../components/game-screen-v2/CardChoiceEditor.tsx",import.meta.url)),false);
  assert.match(read("DamageIndicator.tsx"),/<LucideIcon name="shield"/);
  assert.match(read("DamageIndicator.tsx"),/dispatchPresentation\(runtime,armorDefinition/);
  assert.match(read("GameScreen.tsx"),/data-damage-flip-available/);
  assert.match(read("GameScreen.tsx"),/<DiscardStackFace key=\{card.id\}/);
  assert.match(read("MatchHudLayer.tsx"),/onPlayFlip\(match.revealedFlip!\.id,\{\}\)/);
  assert.doesNotMatch(read("MatchHudLayer.tsx"),/flipChoiceOpen|CardChoiceEditor/);
  const animation=read("animation/GameplayAnimationProvider.tsx");
  assert.match(animation,/stillInDiscard/);assert.match(animation,/FlightSprite key=\{frame.payload.movement.resource\}/);
  assert.match(animation,/FlightFace key=\{face.art\}/);
  assert.doesNotMatch(animation,/artworkReady\(/);
});

test("semantic armor event records the actual capped reduction and definition timing",()=>{
 const before=setup();before.players[0].deckCards=[gear()];before.players[0].deck=1;
 const after=flipDamageCard(before,"a");
 const transition=resolvePresentationTransition(before,after,{mode:"live",viewerId:"a",now:100});
 const event=eventsOf(transition,"armor-applied")[0];assert.ok(event);
 assert.equal(event.payload.amount,2);
 assert.equal(armorDefinition.plan(event,{reduced:false})?.duration,850);
 assert.equal(eventsOf(resolvePresentationTransition(null,after,{mode:"replay",viewerId:"b",now:100}),"armor-applied").length,0);
});
