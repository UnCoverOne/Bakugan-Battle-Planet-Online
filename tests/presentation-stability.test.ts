import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// These contracts protect the cross-layer sequencing that prevents one visual
// representation from disappearing before its animated replacement is ready.
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("card motion has bounded resource ownership and independent completion",()=>{
  const source=read("components/gameplay/animation/GameplayAnimationProvider.tsx");
  const driver=read("components/gameplay/animation/core/motionRuntime.ts");
  assert.match(driver,/scheduler\.advance/);
  assert.match(driver,/watchdog/);
  assert.match(source,/scope\.own/);
  assert.doesNotMatch(source,/onAnimationEnd/);
  const continuity=read("components/gameplay/presentationContinuity.ts");
  assert.match(continuity,/current\.version===previous\.version\+1/);
});

test("gameplay settings use the shared native dialog and application mixer",()=>{
  const menu=read("components/gameplay/GameMenuHud.tsx"),settings=read("components/application/SettingsMenu.tsx"),sound=read("components/application/audio/AudioMixer.ts");
  assert.match(menu,/useSettingsMenu\(\)/);
  assert.match(menu,/setOpen\(false\);openSettings\(trigger\.current\)/);
  assert.match(settings,/dialog\.showModal\(\)/);
  for(const label of ["Automatic Draw","Automatic Pass","Preview Scale","Text Scale","Reduced Motion","High Contrast","Master Volume","Music","UI Sounds","Game Sounds"])assert.ok(settings.includes('label="'+label+'"'),label);
  assert.match(settings,/label=\{label\+" volume"\}/);
  assert.match(sound,/gameSoundVolume/);assert.match(sound,/masterVolume/);
  assert.doesNotMatch(menu,/gameSoundVolume|musicVolume|uiSoundVolume/);
});
test("viewport stability and authoritative match publication remain selector-aware",()=>{
  const viewport=read("components/gameplay/animation/core/viewportStability.ts"),provider=read("components/gameplay/animation/core/useMotionRuntime.tsx"),store=read("components/gameplay/matchStore.ts");
  assert.doesNotMatch(viewport,/visualViewport\?\.addEventListener\("scroll"/);
  assert.match(viewport,/bbp-viewport-stable/);assert.match(provider,/observePresentationEnvironment/);
  assert.match(store,/shallowSelectorEqual/);
  assert.match(store,/next\.version <= current\.version[\s\S]*normalizeMatchState\(next\)/);
  assert.match(store,/presentationPublication=\{matchId:normalized\.id,version:normalized\.version/);
  assert.match(store,/snapshot = \{ \.\.\.snapshot, match: normalized \};\s*notify\(\);/);
});
test("presentation systems discard stale phase callouts and avoid independent broad DOM observers",()=>{
  const phase=read("components/gameplay/PhaseTransitionLayer.tsx"),observation=read("components/gameplay/animation/events/presentationObservation.ts");
  assert.match(phase,/usePresentationTransition/);assert.match(phase,/transition\.progressionReset/);
  assert.match(observation,/seen\.has\(event\.payload\.transition\.signature\)/);
  for(const file of ["PhaseTransitionLayer.tsx","BrawlExperienceLayer.tsx","GameScreen.tsx","BakuCoreLayer.tsx"]){
    assert.doesNotMatch(read("components/gameplay/"+file),/new MutationObserver|transitionQueue|resolutionQueue|effectBurst/);
  }
  const cores=read("components/gameplay/BakuCoreLayer.tsx");
  assert.match(cores,/preparedTransferCells/);assert.match(cores,/useRollVisualElapsed/);assert.match(cores,/showTrace/);
  assert.doesNotMatch(cores,/completedTraceSignature|rollTraceVeil|rollTraceGlow/);
});
test("Batch layout, roll results and retained Tie Break scenes share presentation ownership",()=>{
  const batch=read("components/gameplay/BatchPresentation.tsx"),roll=read("components/gameplay/RollResultLayer.tsx"),tie=read("components/gameplay/TieBreakLayer.tsx");
  assert.match(batch,/animateElement\(runtime,frame/);assert.match(batch,/data-batch-layout-id/);
  assert.match(batch,/batchTerminalDefinition/);assert.match(roll,/data-roll-presentation=\{phase\}/);
  assert.doesNotMatch(roll,/aria-modal\s*=\s*["'{]|onDismiss|role="dialog"/);
  assert.match(tie,/tieBreakSceneDefinition/);assert.match(tie,/resources\.own/);
});
test("board targeting makes the Batch pass through without a redundant reveal overlay",()=>{
  const batch=read("components/gameplay/BatchPresentation.tsx"),css=read("components/gameplay/BatchPresentation.module.css");
  assert.match(batch,/const blocked=targeting==="board"\|\|decisionPanel/);
  assert.match(batch,/data-batch-pass-through=\{blocked\?"true":undefined\}/);
  assert.match(css,/data-batch-pass-through=true[^}]*opacity:\.18/);
  assert.match(css,/pointer-events:none!important/);
});
test("Training AI worker failures are bounded and recover across match steps", () => {
  const client = read("components/gameplay/GameplayClient.tsx");
  const readiness = read("lib/opponentAiCanAct.ts");

  assert.match(client, /OPPONENT_AI_DECISION_TIMEOUT_MS = 8_000/);
  assert.match(client, /OPPONENT_AI_WORKER_READY_TIMEOUT_MS = 2_500/);
  assert.match(client, /const ensureOpponentAiWorker = useCallback\(async/);
  assert.match(client, /await createOpponentAiWorkerAsync\(\(\) => \(/);
  assert.match(client, /context: \{ stage: "preflight" \}/);
  assert.match(client, /worker\.postMessage\(\{ type: "ping", requestId: 0 \}\)/);
  assert.match(client, /name: "WorkerDecisionTimeout"[\s\S]*message: "The opponent AI decision timed out\."/);
  assert.match(client, /opponentAiDecisionError\([\s\S]*"worker-timeout"[\s\S]*workerError\.message/);
  assert.match(client, /storedState\.match\?\.phase === "placement"/);
  assert.match(client, /match\.phase === "startingPlayer"/);
  assert.match(client, /const primary = await requestOpponentAiDecision\(latest, "training-bot"\)/);
  assert.match(client, /const command = decision \?\? recoverOpponentAiCommand\(latest, "training-bot"\)/);
  assert.doesNotMatch(client, /fresh-worker-recovered/);
  assert.doesNotMatch(client, /requestOpponentAiDecision\(latest, "training-bot", true\)/);
  assert.match(client, /window\.clearTimeout\(pending\.timeoutId\)/);
  assert.match(client, /if \(!requestStarted && botActionKey\.current === key\)/);
  assert.match(client, /await import\("\.\.\/\.\.\/lib\/opponentAi"\)/);
  assert.match(client, /withOpponentAiRecoveryDiagnostic/);
  assert.match(client, /recoverOpponentAiCommand/);
  assert.match(readiness, /recoveryEnergizeCardId\(match, playerId\)/);
  assert.match(readiness, /recoveryBakuganId\(match, playerId\)/);
  assert.match(readiness, /canPassPriority\(match, playerId\)[\s\S]*type: "PASS_PRIORITY"/);
  assert.match(readiness, /match\.phase === "handLimit"[\s\S]*type: "DISCARD_TO_HAND_LIMIT"/);
  assert.match(readiness, /match\.phase === "damage"[\s\S]*type: "PLAY_DAMAGE_FLIP"/);
});

test("Energy count is authoritative and arrival uses the shared movement runtime",()=>{
  const screen=read("components/gameplay/GameScreen.tsx");
  const definition=read("components/gameplay/animation/definitions/presentationDefinitions.ts");
  assert.match(screen,/\{safeCardCount\(energy\.cards\.length\)\}/);
  assert.match(definition,/to\.zone==="energy"\?CARD_MOVEMENT_MS\.energize/);
  assert.doesNotMatch(read("components/gameplay/GameScreen.module.css"),/data-energizing/);
});

test("board decisions share the action and context HUD with keyboard accessible targets",()=>{
  const decisions=read("components/gameplay/DecisionSessionLayer.tsx"),targets=read("components/gameplay/TargetingLayer.tsx"),hud=read("components/gameplay/MatchHudLayer.tsx");
  assert.match(decisions,/usePublishBoardChoiceHud/);assert.match(read("components/gameplay/boardChoiceHud.ts"),/store\.clear\(owner,id\)/);
  assert.match(targets,/setAttribute\("tabindex",valid&&!current\.busy\?"0":"-1"\)/);
  assert.match(targets,/setAttribute\("aria-pressed"/);
  assert.match(hud,/activeBoardChoice\?\.prompt/);assert.match(hud,/label="Cancel Card"/);
  assert.match(hud,/activeBoardChoice\?\.confirmLabel\?\?"Confirm targets"/);
  assert.match(hud,/disabled=\{!activeBoardChoice\?\.canConfirm\}/);
});
