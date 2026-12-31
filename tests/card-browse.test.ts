import assert from "node:assert/strict";
import test from "node:test";
import {cardBrowsePosition} from "../lib/card-browse";
import {CARD_BY_ID} from "../lib/data";
test("browse sequence is bounded to the supplied order and separates physical printings",()=>{
 const original=CARD_BY_ID.get("br-6")!;
 const reprint={...original,id:"sg-1",catalogId:"sg-1"};
 const cards=[reprint,CARD_BY_ID.get("bb-8")!,original];
 assert.equal(cardBrowsePosition(cards,"sg-1")?.previous,undefined);
 assert.equal(cardBrowsePosition(cards,"sg-1")?.next?.catalogId,"bb-8");
 assert.equal(cardBrowsePosition(cards,"br-6")?.previous?.catalogId,"bb-8");
 assert.equal(cardBrowsePosition(cards,"br-6")?.next,undefined);
 assert.equal(cardBrowsePosition(cards,"bb-8")?.index,1);
 assert.equal(cardBrowsePosition(cards,"bb-999"),undefined);
 assert.equal(cardBrowsePosition([cards[0]],"sg-1"),undefined);
});
