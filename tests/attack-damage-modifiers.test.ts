import assert from "node:assert/strict";
import test from "node:test";
import { CARD_BY_ID, CORES, STARTER_DECKS, makePlayer } from "../lib/data";
import { createMatch, nextTurn, passPriority, totalDamage, type GameCard, type MatchState } from "../lib/game";
import { authorRuleDefinitionForCard, ruleDefinitionForCard } from "../lib/rules/catalogue";
import { activeAttackDamageModifiers, evaluateBakuganCharacteristics, prospectiveAttackDamage } from "../lib/rules/modifiers";
import { withIsolatedTestRules } from "../lib/rules/isolated-definitions";
import { setTurnAdjustment } from "../lib/rules/temporary";
import { brawlCombatantView } from "../components/gameplay/brawlState";

function card(id: string, suffix = "hero"): GameCard {
  const source = CARD_BY_ID.get(id);
  assert.ok(source);
  return { ...structuredClone(source), id: `${id}-${suffix}` };
}

function fixture(damages = [4, 3, 3], team = false) {
  const state = createMatch("ATTACK-BONUS", "bo1", [
    makePlayer("first", "First", STARTER_DECKS[0]),
    makePlayer("second", "Second", STARTER_DECKS[1]),
  ]);
  state.turn = 3;
  state.phase = "power";
  state.priority = state.startingPlayer = "first";
  state.placements = [];
  state.batch = [];
  state.triggerOrders = [];
  state.pendingChoice = undefined;
  const [player, opponent] = state.players;
  for (const owner of state.players) {
    owner.heroes = [];
    owner.bakugan.forEach((bakugan, i) => {
      bakugan.open = i === 0 || (owner === player && team);
      bakugan.heldCoreCells = [];
      bakugan.evoStack = [];
      bakugan.bakuGear = [];
      bakugan.fused = false;
      bakugan.character = { ...owner.bakugan[0].character, id: bakugan.character.id, bPower: owner === player ? 1200 : 100, damage: owner === player ? damages[i] : 1 };
      bakugan.bPower = bakugan.character.bPower!;
      bakugan.damage = bakugan.character.damage!;
    });
    state.selected[owner.id] = owner.bakugan[0].id;
    state.rolls[owner.id] = { result: "open-no-core", cores: [] } as unknown as MatchState["rolls"][string];
  }
  return { state, player, opponent, attacking: player.bakugan[0] };
}

for (const [id, bonus] of [["sv-100", 1], ["av-80", 3], ["av-82", 2], ["ps1-20", 5], ["bb-196", 1], ["bb-202", 10], ["bb-204", 3], ["bb-211", 5], ["bb-212", 4]] as const) {
  test(`${id} compiles an attack bonus independently of Damage Rating`, () => {
    const definition = ruleDefinitionForCard(card(id));
    const actions = definition.abilities.flatMap(a => a.instructions.flatMap(i => i.effects));
    assert.deepEqual(actions.filter(a => a.kind === "modify-attack-damage"), [
      { kind: "modify-attack-damage", amount: bonus, duration: "while-source-active" },
    ]);
    assert.equal(actions.some(a => a.kind === "modify-stat" && a.stat === "damage"), false);
    assert.ok(definition.abilities.some(a => a.kind === "static"));
    assert.equal(definition.play.choices.some(c => c.id === "targetBakuganId"), false);
  });
}

test("Mc Q leaves all Damage Ratings unchanged and adds once per attack; copies stack and removal is immediate", () => {
  const { state, player, opponent, attacking } = fixture([2, 3, 3], true);
  player.heroes.push(card("sv-100"));
  assert.deepEqual(player.bakugan.map(b => evaluateBakuganCharacteristics(state, b, player).damage), [2, 3, 3]);
  assert.equal(totalDamage(state, player.id), 2);
  assert.equal(prospectiveAttackDamage(state, player, attacking), 9);
  assert.equal(prospectiveAttackDamage(state, opponent, opponent.bakugan[0]), 1);
  player.heroes.push(card("sv-100", "second"));
  assert.equal(prospectiveAttackDamage(state, player, attacking), 10);
  player.heroes.shift();
  assert.equal(prospectiveAttackDamage(state, player, attacking), 9);
  player.heroes = [];
  assert.equal(prospectiveAttackDamage(state, player, attacking), 8);
});

test("DoubleStrike doubles the Damage Rating contribution, not the separate attack bonus", () => {
  const { state, player, attacking } = fixture();
  player.heroes.push(card("sv-100"));
  setTurnAdjustment(state, attacking.id, "DoubleStrike", 1);
  assert.equal(evaluateBakuganCharacteristics(state, attacking, player).damage, 4);
  assert.equal(prospectiveAttackDamage(state, player, attacking), 9);
  player.bakugan.forEach(b => { b.open = true; });
  assert.equal(prospectiveAttackDamage(state, player, attacking), 21);
});

test("Dan retains his B-Power bonus while his attack bonus and Nillious apply once to a Team Attack", () => {
  const { state, player, attacking } = fixture([2, 3, 3], true);
  player.heroes.push(card("ps1-20"), card("av-82"));
  for (const bakugan of player.bakugan) {
    assert.equal(evaluateBakuganCharacteristics(state, bakugan, player).power, 1700);
    assert.equal(evaluateBakuganCharacteristics(state, bakugan, player).damage, bakugan.damage);
  }
  assert.equal(prospectiveAttackDamage(state, player, attacking), 15);
});

test("Wynton's attack bonus and ShadowStrike follow the live Trifecta condition", () => {
  const { state, player, attacking } = fixture([2, 3, 3], true);
  player.heroes.push(card("av-80"));
  assert.equal(prospectiveAttackDamage(state, player, attacking), 8);
  assert.equal(evaluateBakuganCharacteristics(state, attacking, player).shadowStrike, false);
  for (let i = 0; i < 3; i++) {
    const cell = `test-core-${i}`;
    const core = { ...structuredClone(CORES[0]), id: cell, bonus: 0, damageBonus: 0, conditionalBonus: 0, conditionalDamage: 0 };
    player.bakugan[i].heldCoreCells = [cell];
    state.placements.push({ core, cell, playerId: player.id, order: i, attachedTo: player.bakugan[i].id });
  }
  assert.equal(prospectiveAttackDamage(state, player, attacking), 11);
  assert.equal(evaluateBakuganCharacteristics(state, attacking, player).damage, 2);
  assert.equal(evaluateBakuganCharacteristics(state, attacking, player).shadowStrike, true);
  state.placements.pop();
  player.bakugan[2].heldCoreCells = [];
  assert.equal(prospectiveAttackDamage(state, player, attacking), 8);
  assert.equal(evaluateBakuganCharacteristics(state, attacking, player).shadowStrike, false);
});

test("Mc Q's actual Victor trigger uses the corrected Team Attack total", () => {
  for (const [damages, expected] of [[[2, 3, 3], false], [[3, 3, 3], true]] as const) {
    const { state, player, opponent } = fixture([...damages], true);
    player.heroes.push(card("sv-100"));
    const victor = passPriority(passPriority(state, player.id), opponent.id);
    assert.equal(victor.phase, "victor");
    assert.equal(victor.batch.some(e => e.card.catalogId === "sv-100" && e.kind === "trigger"), expected);
  }
});

test("Damage Step receives the same attack total; the bonus does not affect a Damage Rating brawl", () => {
  const { state, player, opponent } = fixture([2, 3, 3], true);
  player.heroes.push(card("sv-100"));
  let next = passPriority(passPriority(state, player.id), opponent.id);
  next = passPriority(passPriority(next, next.priority), next.priority === player.id ? opponent.id : player.id);
  assert.equal(next.phase, "damage");
  assert.equal(next.pendingDamage, 9);

  const setup = fixture([1, 3, 3]);
  setup.player.heroes.push(card("sv-100"), card("av-82"));
  setup.opponent.bakugan[0].character.damage = setup.opponent.bakugan[0].damage = 2;
  setup.state.victorByDamage = true;
  const victor = passPriority(passPriority(setup.state, setup.player.id), setup.opponent.id);
  assert.equal(victor.brawlWinner, setup.opponent.id);
});

test("resolving Mc Q activates only the live attack modifier, without storing a stat bonus", () => {
  const { state, player, attacking } = fixture();
  state.passes = ["second"];
  state.batch = [{ id: "mcq-play", controllerId: player.id, card: card("sv-100"), choices: {}, kind: "card" }];
  const next = passPriority(state, player.id);
  const owner = next.players[0];
  assert.equal(owner.heroes.length, 1);
  assert.equal(evaluateBakuganCharacteristics(next, owner.bakugan[0], owner).damage, attacking.damage);
  assert.equal(prospectiveAttackDamage(next, owner, owner.bakugan[0]), 5);
  assert.equal(next.rules?.modifiers.length ?? 0, 0);
});

test("temporary attack modifiers expire at reset and never change Damage Rating", () => {
  const { state, player } = fixture();
  const source = { ...card("bb-17", "temporary"), testingDraft: "attack-test", effect: "+2 [Damage] to your Bakugan attacks this turn." };
  state.passes = ["second"];
  state.batch = [{ id: "temporary-play", controllerId: player.id, card: source, choices: {}, kind: "card" }];
  const next = withIsolatedTestRules("attack-test", new Map([[source.catalogId, authorRuleDefinitionForCard(source)]]), () => passPriority(state, player.id));
  assert.equal(prospectiveAttackDamage(next, next.players[0], next.players[0].bakugan[0]), 6);
  assert.equal(totalDamage(next, player.id), 4);
  next.phase = "reset";
  const reset = nextTurn(next);
  assert.equal(activeAttackDamageModifiers(reset, reset.players[0], reset.players[0].bakugan[0]).length, 0);
});

test("the shared Brawl preview attributes the attack bonus without inflating the Damage Rating", () => {
  const { state, player } = fixture();
  player.heroes.push(card("sv-100"));
  const view = brawlCombatantView(state, player);
  assert.ok(view?.statsAvailable);
  assert.equal(view.damage, 4);
  const source = view.sources.find(row => row.source.id === player.heroes[0].id);
  assert.ok(source?.contributions.some(c => c.kind === "note" && c.text === "+1 [Damage] to attacks"));
  assert.equal(source?.contributions.some(c => c.kind === "modifier" && c.stat === "damage"), false);
});


test("ordinary Damage Rating bonuses remain per Bakugan alongside attack bonuses", () => {
  const { state, player, attacking } = fixture([2, 3, 3], true);
  player.heroes.push(card("aa-70"), card("sv-100"));
  assert.deepEqual(player.bakugan.map(b => evaluateBakuganCharacteristics(state, b, player).damage), [3, 4, 4]);
  assert.equal(totalDamage(state, player.id), 3);
  assert.equal(prospectiveAttackDamage(state, player, attacking), 12);
});

test("Fury and Turbo attack bonuses follow their conditions without changing stats", () => {
  const { state, player, opponent, attacking } = fixture([2, 3, 3], true);
  player.heroes.push(card("bb-211"), card("bb-212"));
  player.energyZone = [];
  opponent.energyZone = [];
  assert.equal(prospectiveAttackDamage(state, player, attacking), 8);
  player.hand = [];
  assert.equal(prospectiveAttackDamage(state, player, attacking), 13);
  player.energyZone.push(card("bb-17", "energy"));
  assert.equal(prospectiveAttackDamage(state, player, attacking), 17);
  assert.deepEqual(player.bakugan.map(b => evaluateBakuganCharacteristics(state, b, player).damage), [2, 3, 3]);
  player.hand.push(card("bb-17", "hand"));
  assert.equal(prospectiveAttackDamage(state, player, attacking), 12);
  opponent.energyZone.push(card("bb-17", "opposing-energy"));
  assert.equal(prospectiveAttackDamage(state, player, attacking), 8);
});
