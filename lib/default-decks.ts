import type { DeckRecord } from "./data";
import { DECK_LIMIT, uniqueDeckName } from "./deck-transfer";

/** Copy only once during onboarding, not when reading an existing account. */
export function addDefaultDeckCopies(existing:DeckRecord[],templates:DeckRecord[],createId:()=>string=()=>crypto.randomUUID(),now=new Date().toISOString()):DeckRecord[]{
  const next=[...existing];
  for(const template of templates){
    if(next.length>=DECK_LIMIT)break;
    if(next.some(deck=>deck.sourceDeckId===template.id))continue;
    next.push({
      ...template,id:createId(),name:uniqueDeckName(template.name,next),visibility:"Private",
      factions:[...template.factions],bakuganIds:[...template.bakuganIds],coreIds:[...template.coreIds],cardIds:[...template.cardIds],
      tags:[...(template.tags??[])],printingPreferences:{...(template.printingPreferences??{})},
      creator:undefined,publishedAt:undefined,sourceCreator:"Battle Planet Online",sourceCreatorUserId:undefined,sourceDeckId:template.id,
      revision:1,updatedAt:now,favourite:false,
    });
  }
  return next;
}
