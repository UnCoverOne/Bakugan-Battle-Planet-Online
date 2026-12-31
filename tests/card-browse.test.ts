import assert from "node:assert/strict";
import test from "node:test";
import {cardBrowsePosition} from "../lib/card-browse";
import {CARD_BY_ID} from "../lib/data";
test("browse sequence is bounded to the supplied order and separates physical printings",()=>{
 const cards=["sg-1","bb-8","br-6"].map(id=>CARD_BY_ID.get(id)!);
 assert.equal(cardBrowsePosition(cards,"sg-1")?.previous,undefined);
 assert.equal(cardBrowsePosition(cards,"sg-1")?.next?.catalogId,"bb-8");
 assert.equal(cardBrowsePosition(cards,"br-6")?.previous?.catalogId,"bb-8");
 assert.equal(cardBrowsePosition(cards,"br-6")?.next,undefined);
 assert.equal(cardBrowsePosition(cards,"bb-8")?.index,1);
 assert.equal(cardBrowsePosition(cards,"bb-999"),undefined);
 assert.equal(cardBrowsePosition([cards[0]],"sg-1"),undefined);
});
