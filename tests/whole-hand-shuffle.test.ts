import assert from "node:assert/strict";
import test from "node:test";
import { CARD_BY_ID, STARTER_DECKS, makePlayer } from "../lib/data";
import { createMatch, passPriority, playCard, type GameCard, type MatchState } from "../lib/game";
import { activePendingDraw, drawPendingCard } from "../lib/drawQueue";
import { ruleDefinitionForCard } from "../lib/rules/catalogue";
import { temporaryAmount } from "../lib/rules/temporary";

function card(id: string, instanceId: string): GameCard {
  const source = CARD_BY_ID.get(id);
  assert.ok(source);
  return { ...structuredClone(source), id: instanceId };
}

function fixture(id: string, handSize: number, emptyDeck = false) {
  const state = createMatch("SHUFFLE-HAND", "bo1", [makePlayer("first", "First", STARTER_DECKS[0]), makePlayer("second", "Second", STARTER_DECKS[1])]);
  state.turn = 3;
  state.phase = "power";
  state.priority = state.startingPlayer = "first";
  const [player] = state.players;
  for (const owner of state.players) {
    owner.heroes = [];
    owner.bakugan[0].open = true;
    state.selected[owner.id] = owner.bakugan[0].id;
  }
  const source = card(id, "played-action");
  player.hand = [source, ...Array.from({ length: handSize }, (_, i) => card("bb-1", `hand-${i}`))];
  player.deckCards = emptyDeck ? [] : Array.from({ length: 10 }, (_, i) => card("bb-1", `deck-${i}`));
  player.deck = player.deckCards.length;
  player.discard = [card("bb-1", "keep-in-discard")];
  player.energyZone = Array.from({ length: 5 }, (_, i) => card("bb-1", `energy-${i}`));
  player.energy = 5;
  return { state, source };
}

function resolveBatch(state: MatchState) {
  let next = passPriority(state, state.priority);
  next = passPriority(next, next.priority);
  return next;
}

for (const [id, stat, bonus] of [["sv-62", "power", 700], ["ff-54", "damage", 5]] as const) {
  test(`${id} compiles ordered combat, whole-hand shuffle, and result-count draw instructions`, () => {
    const definition = ruleDefinitionForCard(card(id, "compile"));
    const instructions = definition.abilities.flatMap(a => a.instructions);
    assert.deepEqual(instructions.map(i => i.effects.map(e => e.kind)), [["modify-stat"], ["move"], ["draw"]]);
    const shuffle = instructions[1].effects[0];
    assert.ok(shuffle.kind === "move");
    assert.equal(shuffle.verb, "shuffle");
    assert.equal(shuffle.sourceZone, "hand");
    assert.equal(shuffle.all, true);
    assert.deepEqual(instructions[2].effects[0], { kind: "draw", amount: { kind: "previous-result", property: "amount", scope: "total" }, playerScope: "controller" });
    assert.equal(instructions.flatMap(i => i.choices).length, 0, "whole-hand shuffle needs no selection");
  });

  for (const count of [0, 1, 3]) {
    test(`${id} shuffles and redraws exactly ${count} remaining hand cards through normal play`, () => {
      const { state, source } = fixture(id, count);
      const oldDeckIds = state.players[0].deckCards.map(c => c.id);
      let next = playCard(state, "first", source.id);
      assert.equal(next.players[0].hand.length, count, "the played Action is no longer in hand");
      next = resolveBatch(next);
      const player = next.players[0];
      assert.equal(temporaryAmount(next, player.bakugan[0].id, stat), bonus);
      assert.equal(player.hand.length, 0);
      assert.equal(player.deckShuffles, 1);
      assert.deepEqual(player.deckCards.map(c => c.id).sort(), [...oldDeckIds, ...Array.from({ length: count }, (_, i) => `hand-${i}`)].sort());
      assert.equal(player.deck, 10 + count);
      assert.equal(activePendingDraw(next)?.total ?? 0, count);
      assert.equal(next.pendingChoice, undefined);
      assert.ok(player.discard.some(c => c.id === "keep-in-discard"));
      for (let i = 0; i < count; i++) next = drawPendingCard(next, "first");
      assert.equal(next.players[0].hand.length, count);
      assert.equal(next.players[0].deck, 10);
      assert.equal(activePendingDraw(next), null);
      assert.equal(next.players[0].discard.filter(c => c.id === source.id).length, 1);
      assert.equal(next.players[0].deckShuffles, 1, "manual draw resumption must not shuffle again");
      assert.equal(temporaryAmount(next, next.players[0].bakugan[0].id, stat), bonus, "combat bonus must not repeat on resumption");
    });
  }

  test(`${id} shuffles before drawing even when the deck starts empty`, () => {
    const { state, source } = fixture(id, 3, true);
    let next = resolveBatch(playCard(state, "first", source.id));
    assert.equal(next.players[0].deck, 3);
    assert.equal(activePendingDraw(next)?.total, 3);
    for (let i = 0; i < 3; i++) next = drawPendingCard(next, "first");
    assert.deepEqual(next.players[0].hand.map(c => c.id).sort(), ["hand-0", "hand-1", "hand-2"]);
    assert.equal(next.players[0].deck, 0);
  });

  test(`${id} counts the hand at resolution, not when the Action was played`, () => {
    const { state, source } = fixture(id, 1);
    const played = playCard(state, "first", source.id);
    played.players[0].hand.push(card("bb-1", "drawn-in-response"));
    const resolved = resolveBatch(played);
    assert.equal(resolved.players[0].hand.length, 0);
    assert.equal(activePendingDraw(resolved)?.total, 2);
    assert.ok(resolved.players[0].deckCards.some(c => c.id === "drawn-in-response"));
  });
}
