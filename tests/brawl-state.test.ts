import { setTurnAdjustment } from "../lib/rules/temporary";
import test from "node:test";
import assert from "node:assert/strict";
import { CARDS, STARTER_DECKS, makePlayer } from "../lib/data";
import {
  createMatch,
  cardChoiceSpec,
  passPriority,
  type MatchState,
  type PendingEffect,
} from "../lib/game";
import { playCard } from "../lib/game";
import { ensureRulesState } from "../lib/rules/state";
import { ruleDefinitionForCard } from "../lib/rules/catalogue";
import {
  brawlCombatants,
  brawlIsEngaged,
  orderedBatchEffects,
  powerStepStatus,
  brawlRollView,
  brawlStanding,
  brawlTopCard,
  publicBrawlCards,
} from "../components/gameplay/brawlState";

function engagedPowerMatch() {
  const player = makePlayer("player-a", "Dan", STARTER_DECKS[0]);
  const opponent = makePlayer("player-b", "Magnus", STARTER_DECKS[1]);
  const match = createMatch("BRL123", "bo1", [player, opponent]);
  match.turn = 1;
  match.phase = "power";
  match.stepLabel = "Brawl Phase • Power Step";
  match.priority = player.id;
  for (const participant of match.players) {
    const bakugan = participant.bakugan[0];
    bakugan.open = true;
    match.selected[participant.id] = bakugan.id;
    match.rolls[participant.id] = {
      playerId: participant.id,
      bakuganId: bakugan.id,
      target: "h3-3",
      resolvedTarget: "h3-3",
      result: "open-no-core",
      cores: [],
      accuracyRoll: 50,
      deviationRoll: 5000,
      doubleRoll: 50,
      secondCoreRoll: 5000,
      doubleCore: false,
      path: [],
      note: "Test roll",
    };
  }
  return match;
}

function pending(match: MatchState, playerId: string, id: string, name: string): PendingEffect {
  const template = CARDS.find((card) => card.type === "Action");
  assert.ok(template);
  return {
    id,
    controllerId: playerId,
    card: { ...template, id: `${id}-card`, name, displayName: name, effect: "" },
    choices: {},
    kind: "card",
  };
}

test("the Brawl HUD exposes both engaged active Bakugan and live modifiers", () => {
  const match = engagedPowerMatch();
  const player = match.players[0];
  const active = player.bakugan[0];
  setTurnAdjustment(match, active.id, "power", 300);
  setTurnAdjustment(match, active.id, "damage", 2);

  assert.equal(brawlIsEngaged(match), true);
  const views = brawlCombatants(match, player.id);
  assert.equal(views.length, 2);
  assert.equal(views[0].bakuganId, active.id);
  assert.equal(views[0].power, views[0].basePower + 300);
  assert.equal(views[0].damage, views[0].baseDamage + 2);
  assert.ok(views[0].sources.some(row=>row.contributions.some(c=>c.kind==="modifier"&&c.stat==="power"&&c.amount===300)));
  assert.equal(powerStepStatus(match).active, true);
});

test("a played Power Step card enters the batch and passes priority on explicit pass", () => {
  const match = engagedPowerMatch();
  const player = match.players[0];
  const opponent = match.players[1];
  const card = CARDS.find((candidate) => (
    candidate.type === "Action"
    && candidate.cost !== "X"
    && candidate.cost <= 3
    && cardChoiceSpec(match, player.id, candidate).length === 0
  ));
  assert.ok(card);
  player.hand = [{ ...card, id: "power-action" }];
  player.energyZone = Array.from({ length: 3 }, (_, index) => ({ ...card, id: `power-energy-${index}` }));
  player.energy = 3;
  Object.assign(player, { unchargedEnergyIds: player.energyZone.map((energy) => energy.id) });

  const next = playCard(match, player.id, "power-action", {});
  assert.equal(next.batch.length, 1);
  assert.equal(next.batch[0].card.id, "power-action");
  assert.equal(next.priority, player.id);
  assert.deepEqual(next.passes, []);
  assert.equal(passPriority(next, player.id).priority, opponent.id);
});

test("two consecutive passes with an empty Power Step batch advance to Victor", () => {
  const match = engagedPowerMatch();
  const player = match.players[0];
  const opponent = match.players[1];

  const afterFirstPass = passPriority(match, player.id);
  const afterSecondPass = passPriority(afterFirstPass, opponent.id);
  assert.equal(afterSecondPass.phase, "victor");
  assert.ok(afterSecondPass.brawlWinner);
});

test("roll pickup history is independent of current core membership and collision flags",()=>{
  const match=engagedPowerMatch(),player=match.players[0],roll=match.rolls[player.id];
  assert.equal(brawlRollView(roll).label,"Open — No Core");
  roll.doubleCore=true;
  roll.cores=["one"];
  assert.equal(brawlRollView(roll).label,"Open — Single Core");
  roll.cores=["one","two"];
  assert.equal(brawlRollView(roll).label,"Open — Double Core");
  assert.equal(brawlCombatants(match,player.id)[0].roll.coreCount,2);
  assert.equal(player.bakugan[0].heldCoreCells.length,0);
  roll.result="miss-closed";
  assert.equal(brawlRollView(roll).label,"Closed");
});
test("Victor is authoritative even when current numbers differ",()=>{
  const match=engagedPowerMatch(),[player,opponent]=match.players;
  setTurnAdjustment(match, player.bakugan[0].id, "power", 10000);
  assert.equal(brawlStanding(match,brawlCombatants(match,player.id)).playerId,player.id);
  match.phase="victor";match.brawlWinner=opponent.id;
  assert.deepEqual(brawlStanding(match,brawlCombatants(match,player.id)),{kind:"victor",playerId:opponent.id});
});
test("fused top card is used instead of the original character",()=>{
  const match=engagedPowerMatch(),b=match.players[0].bakugan[0];
  b.fusionCharacter={...b.character,id:"fusion-test",bPower:999,damage:9};
  b.fused=true;
  assert.equal(brawlTopCard(b).id,"fusion-test");
  assert.equal(brawlCombatants(match,match.players[0].id)[0].basePower,999);
});
test("legacy unowned values reconcile without identifying a hidden card",()=>{
  const match=engagedPowerMatch(),player=match.players[0],b=player.bakugan[0];
  setTurnAdjustment(match, b.id, "power", -100000);
  const view=brawlCombatants(match,player.id)[0];
  const power=view.sources.flatMap(r=>r.contributions).filter(c=>(c.kind==="base"||c.kind==="modifier")&&c.stat==="power");
  assert.equal(power.reduce((sum,c)=>sum+("amount" in c?c.amount:0),0),view.power);
  assert.equal(view.power,0);
});

test("roll type snapshots survive later attachment changes",()=>{
  const match=engagedPowerMatch(),p=match.players[0],roll=match.rolls[p.id];
  roll.cores=["a","b"];roll.capturedCoreTypes=["Shield","Helix"];
  assert.deepEqual(brawlCombatants(match,p.id)[0].roll.coreTypes,["Shield","Helix"]);
  roll.capturedCoreTypes=undefined;
  assert.deepEqual(brawlRollView(roll).coreTypes,[]);
});
test("source instance grouping distinguishes applied and prevented effects",()=>{
  const match=engagedPowerMatch(),player=match.players[0],b=player.bakugan[0];
  const action=CARDS.find(c=>c.type==="Action")!;
  const a={...action,id:"source-a"},copy={...action,id:"source-b"},secret={...action,id:"private-source"};
  player.discard.push(a,copy);player.hand.push(secret);
  setTurnAdjustment(match, b.id, "ShadowStrike", 1);
  const rules=ensureRulesState(match);
  for(const [card,id,stat,amount] of [[a,"first","power",400],[a,"second","damage",2],[copy,"third","power",-300],[secret,"fourth","damage",1]] as const){
    rules.modifiers.push({id,source:{kind:"card",instanceId:card.id,catalogId:card.catalogId as `bb-${number}`},controllerId:player.id,target:"chosen-bakugan",targetBakuganId:b.id,stat,amount,layer:"temporary",duration:"turn",createdTurn:match.turn,sourceCategory:"card"});
  }
  const view=brawlCombatants(match,player.id)[0];
  const sourceA=view.sources.find(r=>r.source.kind==="card"&&r.source.id===a.id)!;
  assert.equal(sourceA.contributions.filter(c=>c.kind==="modifier").length,2);
  assert.ok(view.sources.find(r=>r.source.kind==="card"&&r.source.id===copy.id)?.contributions.some(c=>c.kind==="prevented"&&c.amount===-300));
  assert.ok(!publicBrawlCards(match).some(c=>c.id===secret.id));
  assert.ok(!view.sources.some(r=>r.source.kind==="card"&&r.source.id===secret.id));
  assert.ok(view.sources.some(r=>r.source.kind==="system"&&r.contributions.some(c=>c.kind==="modifier"&&c.id==="fourth")));
});
test("reviewed Mc Q granted Victor text is attributed to the actual Hero",()=>{
  const match=engagedPowerMatch(),player=match.players[0];
  const card=CARDS.find(c=>c.catalogId==="sv-100")!;
  assert.ok(card);
  assert.ok(ruleDefinitionForCard(card).abilities.some(a=>a.presentationGrant?.subject==="controller-bakugan"));
  const hero={...card,id:"hero-mcq"};
  player.heroes.push(hero);
  const row=brawlCombatants(match,player.id)[0].sources.find(r=>r.source.kind==="card"&&r.source.id===hero.id);
  assert.ok(row?.contributions.some(c=>c.kind==="ability"&&c.scope==="granted"&&c.text.includes("[Victor]")&&c.text.includes("[DrawCard]")));
});
test("closed redacted opponent does not invoke unknown card definitions",()=>{
  const match=engagedPowerMatch(),[player,opponent]=match.players,b=opponent.bakugan[0];
  b.open=false;match.rolls[opponent.id].result="miss-closed";
  b.character={...b.character,catalogId:"hidden",name:"Hidden Card",displayName:"Hidden Card",effect:"",art:"/assets/card-back.png"};
  const views=brawlCombatants(match,player.id);
  assert.equal(views.length,2);
  assert.equal(views[1].statsAvailable,false);
  assert.equal(brawlStanding(match,views).kind,"automatic");
});
