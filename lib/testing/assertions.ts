import type { MatchState } from "../game";
import type { TestHistory } from "./history";

export const TEST_ASSERTION_LIMIT = 40;
const phases = ["lobby","startingPlayer","placement","draw","energize","selection","preRoll","target","reroll","power","victor","damage","postDamage","retract","endPlay","charge","reset","handLimit","result"] as const satisfies readonly MatchState["phase"][];
const seats = ["A", "B", "None"] as const;

const fields = {
  phase: { label: "Phase", options: phases },
  turn: { label: "Turn" },
  priority: { label: "Priority", options: seats },
  winner: { label: "Winner", options: seats },
  damage: { label: "Pending damage" },
  batch: { label: "Batch size" },
  choice: { label: "Pending choice", options: ["Yes", "No"] },
  deck: { label: "Cards in deck", perPlayer: true },
  hand: { label: "Cards in hand", perPlayer: true },
  discard: { label: "Cards in discard", perPlayer: true },
  energy: { label: "Cards in Energy", perPlayer: true },
  heroes: { label: "Heroes in play", perPlayer: true },
  open: { label: "Open Bakugan", perPlayer: true },
  score: { label: "Series score", perPlayer: true },
  "hand-card": {label:"Card in hand",perPlayer:true,card:true,options:["Yes","No"]},
  "discard-card": {label:"Card in discard",perPlayer:true,card:true,options:["Yes","No"]},
  "hero-card": {label:"Hero in play",perPlayer:true,card:true,options:["Yes","No"]},
} as const;

export type TestAssertionField = keyof typeof fields;
export const testAssertionFields: Record<TestAssertionField, { label: string; options?: readonly string[]; perPlayer?: boolean; card?:boolean }> = fields;
export type TestAssertion = {
  node: number;
  field: TestAssertionField;
  seat?: "A" | "B";
  cardId?:string;
  operator: "equal" | "at-least" | "at-most";
  expected: number | string;
};
export type TestAssertionResult = { assertion: TestAssertion; actual: number | string; passed: boolean };
export const assertionOperators = { equal: "is", "at-least": "is at least", "at-most": "is at most" } as const;

export function validateTestAssertions(value: unknown, history: TestHistory): TestAssertion[] {
  if (!Array.isArray(value) || value.length > TEST_ASSERTION_LIMIT) throw Error("A test supports up to 40 assertions.");
  return value.map(value => {
    const item = value as Partial<TestAssertion> | null;
    if (!item || typeof item.field !== "string" || !Object.hasOwn(testAssertionFields,item.field)
      || typeof item.operator !== "string" || !Object.hasOwn(assertionOperators,item.operator)
      || typeof item.node !== "number" || !Number.isSafeInteger(item.node) || item.node < 0 || item.node > history.nodes.length) {
      throw Error("Invalid assertion or timeline position.");
    }
    const field = testAssertionFields[item.field];
    if (field.perPlayer && item.seat !== "A" && item.seat !== "B") throw Error("Choose a player for this assertion.");
    if(field.card&&(typeof item.cardId!=="string"||!/^[a-zA-Z0-9._:-]{1,80}$/.test(item.cardId)))throw Error("Enter a catalogue ID for the checked card.");
    const expected = item.expected;
    if (field.options ? typeof expected !== "string" || !field.options.includes(expected) || item.operator !== "equal"
      : typeof expected !== "number" || !Number.isSafeInteger(expected) || expected < 0 || expected > 100_000) {
      throw Error("Choose an expected value for this assertion.");
    }
    return { node: item.node, field: item.field, operator: item.operator, expected: expected!, ...(field.perPlayer ? { seat: item.seat } : {}), ...(field.card?{cardId:item.cardId}:{}) };
  });
}

export function evaluateTestAssertion(match: MatchState, assertion: TestAssertion): TestAssertionResult {
  const player = match.players[assertion.seat === "B" ? 1 : 0];
  const seat = (id?: string) => id === match.players[0]?.id ? "A" : id === match.players[1]?.id ? "B" : "None";
  const values = {
    phase: () => match.phase, turn: () => match.turn, priority: () => seat(match.priority),
    winner: () => seat(match.seriesEnd ? match.seriesEnd.winnerId : match.winner), damage: () => match.pendingDamage,
    batch: () => match.batch.length, choice: () => match.pendingChoice ? "Yes" : "No",
    deck: () => player.deck, hand: () => player.hand.length, discard: () => player.discard.length,
    energy: () => player.energyZone.length, heroes: () => player.heroes.length,
    open: () => player.bakugan.filter(item => item.open).length, score: () => match.series[player.id] ?? 0,
    "hand-card":()=>player.hand.some(card=>card.catalogId===assertion.cardId)?"Yes":"No",
    "discard-card":()=>player.discard.some(card=>card.catalogId===assertion.cardId)?"Yes":"No",
    "hero-card":()=>player.heroes.some(card=>card.catalogId===assertion.cardId)?"Yes":"No",
  };
  const actual = values[assertion.field]();
  const expected = assertion.expected;
  const passed = assertion.operator === "equal" ? actual === expected : typeof actual === "number" && typeof expected === "number"
    && (assertion.operator === "at-least" ? actual >= expected : actual <= expected);
  return { assertion, actual, passed };
}
