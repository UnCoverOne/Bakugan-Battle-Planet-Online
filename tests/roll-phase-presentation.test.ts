import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { progressionCuePolicy } from "../components/game-screen-v2/progressionPresentationState";
import { PHASE_TRANSITION_ICON_KEY_BY_STEP } from "../components/game-screen-v2/PhaseTransitionStepIcon";
import {
  describeTurnTransition,
  phaseTransitionShouldPresent,
  presentedTurnProgress,
  turnProgressSnapshot,
  turnStepsForPhase,
} from "../components/game-screen-v2/turnProgressState";

test("Rolling and coin focus suppress floating cues while Batch allows HUD progression", () => {
  const base={rolling:false,coin:false,complete:false,choice:false,batch:false};
  assert.deepEqual(progressionCuePolicy({...base,rolling:true}),{announcement:false,hud:true,targets:false});
  assert.deepEqual(progressionCuePolicy({...base,coin:true}),{announcement:false,hud:true,targets:false});
  assert.deepEqual(progressionCuePolicy({...base,batch:true}),{announcement:true,hud:true,targets:false});
  assert.deepEqual(progressionCuePolicy(base),{announcement:true,hud:true,targets:true});
});

test("Phase Transition callouts use official game icons for every step", () => {
  assert.deepEqual(PHASE_TRANSITION_ICON_KEY_BY_STEP, {
    draw: "draw",
    energize: "energy",
    selection: "scan",
    rolling: "reroll",
    power: "power",
    victor: "victor",
    damage: "damage",
    retracting: "remove",
    play: "draw",
    charge: "energy",
    reset: "reroll",
  });
});

test("a pending roll presentation does not rewind authoritative Power progress", () => {
  const staleSelection = turnProgressSnapshot({
    phase: "preRoll",
    stepLabel: "Roll Phase • Selection Step • Priority",
    turn: 3,
  });
  const authoritativePower = turnProgressSnapshot({
    phase: "power",
    stepLabel: "Brawl Phase • Power Step",
    turn: 3,
  });

  const presented = presentedTurnProgress(
    authoritativePower,
    staleSelection,
    true,
  );

  assert.equal(presented?.phaseKey, "brawl");
  assert.equal(presented?.stepKey, "power");
  assert.equal(presented?.signature, "3:brawl:power");
});

test("Power is presented normally after the roll animation settles", () => {
  const power = turnProgressSnapshot({
    phase: "power",
    stepLabel: "Brawl Phase • Power Step",
    turn: 3,
  });

  assert.equal(presentedTurnProgress(power, null, false)?.stepKey, "power");
});

test("the End Phase HUD tracks Play, Charge, and Reset as distinct live steps", () => {
  assert.deepEqual(turnStepsForPhase("end").map((step) => step.key), ["play", "charge", "reset"]);
  assert.equal(turnProgressSnapshot({ phase: "endPlay", stepLabel: "End Phase • Play Step", turn: 5 })?.stepKey, "play");
  assert.equal(turnProgressSnapshot({ phase: "charge", stepLabel: "End Phase • Charge Step", turn: 5 })?.stepKey, "charge");
  assert.equal(turnProgressSnapshot({ phase: "reset", stepLabel: "End Phase • Reset Step", turn: 5 })?.stepKey, "reset");
  assert.equal(turnProgressSnapshot({ phase: "handLimit", stepLabel: "End of turn • Discard to seven", turn: 5 })?.stepKey, "reset");
});

test("a blocked live transition is consumed instead of appearing after presentation settles", () => {
  const rolling = turnProgressSnapshot({
    phase: "target",
    stepLabel: "Roll Phase • Rolling Step",
    turn: 3,
  });
  const power = turnProgressSnapshot({
    phase: "power",
    stepLabel: "Brawl Phase • Power Step",
    turn: 3,
  });
  const transition = describeTurnTransition(rolling, power);
  assert.ok(transition && power);

  const seen = new Set<string>();
  assert.equal(phaseTransitionShouldPresent(transition, power, true, seen), false);
  seen.add(transition.signature);
  assert.equal(phaseTransitionShouldPresent(transition, power, false, seen), false);
});

test("Transition callouts reject stale, blocked, and already presented steps", () => {
  const draw = turnProgressSnapshot({
    phase: "draw",
    stepLabel: "Start Phase • Draw Step",
    turn: 4,
  });
  const energize = turnProgressSnapshot({
    phase: "energize",
    stepLabel: "Start Phase • Energize Step",
    turn: 4,
  });
  const selection = turnProgressSnapshot({
    phase: "selection",
    stepLabel: "Roll Phase • Selection Step",
    turn: 4,
  });
  const transition = describeTurnTransition(draw, energize);

  assert.ok(transition && energize && selection);
  assert.equal(phaseTransitionShouldPresent(transition, energize, false, new Set()), true);
  assert.equal(phaseTransitionShouldPresent(transition, energize, true, new Set()), false);
  assert.equal(phaseTransitionShouldPresent(transition, selection, false, new Set()), false);
  assert.equal(
    phaseTransitionShouldPresent(transition, energize, false, new Set([transition.signature])),
    false,
  );
});

test("turn progress maps all four phases to shared transition icons", () => {
  const tracker = readFileSync(
    new URL("../components/game-screen-v2/TurnProgressTracker.tsx", import.meta.url),
    "utf8",
  );
  assert.match(tracker, /PhaseTransitionStepIcon/);
  for (const [phase, step] of Object.entries({
    start: "draw",
    roll: "rolling",
    brawl: "power",
    end: "charge",
  })) {
    assert.ok(tracker.includes(phase + ': "' + step + '"'), phase);
  }
});
