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

const opening = new TestTimeline(createTestRecipe(token,"replay-browser")).opening;
const match = JSON.parse(JSON.stringify(opening.match).replaceAll("test-a","recorded-a").replaceAll("test-b","recorded-b")) as typeof opening.match;
match.players[0].name = "Recorded A";
match.players[1].name = "Recorded B";
const checkpoint = { match, clock: opening.clock, fingerprint: replayStateHash(match) };
const reference: ReplayTestReference = {
  id: match.id, storage: "server", before: match.version, after: match.version + 1, command: "DRAW_TURN_CARD",
};
console.log(JSON.stringify({ token, draft, second, actionName: first.card.displayName, replay: { ...handoff({ replay: reference }), reference, checkpoint } }));
