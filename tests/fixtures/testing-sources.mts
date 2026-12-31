import { energizeCard } from "../../lib/game";
import { CARD_BY_ID } from "../../lib/data";
import { CONTROLLED_CATALOGUE } from "../../lib/content/catalogue";
import { createCardAuthoringBundle } from "../../lib/content/card-authoring";
import { authoredRulesFromDefinition } from "../../lib/content/rule-authoring-schema";
import { reviewedRuleDefinitionForAuthoring } from "../../lib/rules/catalogue";
import { testDraftFromBundle } from "../../lib/testing/draft-input";
import { prepareTestingHandoff } from "../../lib/testing/testing-handoff";
import { createTestRecipe } from "../../lib/testing/session";
import { TestTimeline } from "../../lib/testing/timeline";
import { replayStateHash } from "../../lib/engine/replay-codec";
import type { ReplayTestReference } from "../../lib/testing/replay-checkpoint";

const token = "abcdefff-1234-4234-8234-123456789abc";

function bundle(id: string) {
  const card = CONTROLLED_CATALOGUE.find(card => card.id === id)!;
  return createCardAuthoringBundle(card,id,authoredRulesFromDefinition(reviewedRuleDefinitionForAuthoring(id)));
}

function handoff(source: Parameters<typeof prepareTestingHandoff>[2]) {
  const entries: [string,string][] = [];
  const url = prepareTestingHandoff({
    getItem: () => null,
    setItem: (key,value) => { entries.push([key,value]); },
  }, "cc-0", source, token, Date.now());
  return { url, entries };
}

const first = bundle("bb-2");
const second = bundle("bb-138");
const draft = handoff({ draft: testDraftFromBundle(first) });
const fixationCard=CONTROLLED_CATALOGUE.find(card=>card.id==="bb-8")!;
const fixationRules=authoredRulesFromDefinition(reviewedRuleDefinitionForAuthoring("bb-8"));
fixationRules.abilities[0].instructions[0].choices=[{
  id:"targetBakuganId",timing:"resolve",selector:"chosen-bakugan",
  label:"Choose a Bakugan to retract",chooser:"controller",owner:"any",
  openState:"open",notOpenedThisTurn:true,minimum:1,maximum:1,
}];
const fixation=handoff({draft:testDraftFromBundle(createCardAuthoringBundle(fixationCard,"bb-8",fixationRules))});

const opening = new TestTimeline(createTestRecipe(token,"replay-browser")).opening;
const match = JSON.parse(JSON.stringify(opening.match).replaceAll("test-a","recorded-a").replaceAll("test-b","recorded-b")) as typeof opening.match;
match.players[0].name = "Recorded A";
match.players[1].name = "Recorded B";
for (const player of match.players) {
  player.discard.push({...CARD_BY_ID.get("bb-138")!,id:player.id+"-flip"});
  player.heroes.push({...CARD_BY_ID.get("av-71")!,id:player.id+"-flip-hero"});
}
const checkpoint = { match, clock: opening.clock, fingerprint: replayStateHash(match) };
const reference: ReplayTestReference = {
  id: match.id, storage: "server", before: match.version, after: match.version + 1, command: "DRAW_TURN_CARD",
};
// Begin at the exact shared-HUD failure: both players have Energized and
// Aquocrawler's self trigger is waiting for its first priority pass.
const energizeMatch=structuredClone(match);
energizeMatch.phase="energize";
energizeMatch.turn=3;
energizeMatch.startingPlayer=energizeMatch.players[0].id;
energizeMatch.priority=energizeMatch.startingPlayer;
energizeMatch.passes=[];
energizeMatch.players[0].energizedThisTurn=false;
energizeMatch.players[1].energizedThisTurn=true;
energizeMatch.players[0].hand=[{...CARD_BY_ID.get("sv-2")!,id:"recorded-a-aquocrawler"}];
const energized=energizeCard(energizeMatch,energizeMatch.players[0].id,"recorded-a-aquocrawler");
const energizeCheckpoint={match:energized,clock:opening.clock,fingerprint:replayStateHash(energized)};
const energizeReference:ReplayTestReference={...reference,before:energized.version,after:energized.version+1,command:"PASS_PRIORITY"};
const aquocrawler={...handoff({replay:energizeReference}),checkpoint:energizeCheckpoint};
console.log(JSON.stringify({ token, draft, fixation, aquocrawler, second, actionName: first.card.displayName, replay: { ...handoff({ replay: reference }), reference, checkpoint } }));

