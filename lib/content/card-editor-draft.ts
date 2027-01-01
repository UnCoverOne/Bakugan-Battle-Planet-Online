import type {GameCard} from "../game";
import type {RuleDefinition} from "../rules/model";
import {textFingerprint} from "./catalogue";
import type {CardDraft} from "./card-authoring";
import type {AuthoredRules} from "./rule-authoring-schema";

export type LocalCardDraft={version:string;baseFingerprint:string;draft:CardDraft;rules:AuthoredRules;updatedAt:number};
export const cardDraftStoragePrefix=(accountId:string)=>"bbp-card-editor-draft-v2:"+encodeURIComponent(accountId)+":";
export const cardDraftStorageKey=(accountId:string,cardId:string)=>cardDraftStoragePrefix(accountId)+encodeURIComponent(cardId);
export function cardDraftBaseFingerprint(data:{card:GameCard;reviewed:RuleDefinition;publishedRevision:number}){
 return textFingerprint(JSON.stringify({card:data.card,reviewed:data.reviewed,publishedRevision:data.publishedRevision}));
}
