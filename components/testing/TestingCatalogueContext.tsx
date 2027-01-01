"use client";
import {createContext,useContext,type ReactNode} from "react";
import {BASE_CARD_BY_ID,CARD_BY_ID,CARDS} from "../../lib/data-runtime";
import type {GameCard} from "../../lib/game";
import type {TestRecipe} from "../../lib/testing/session-core";
import type {CardPublicationStatus} from "../../lib/content/card-import";
import type {TestDraft} from "../../lib/testing/draft-input";

export type CatalogueSource=NonNullable<TestDraft["source"]>|"live";
export type TestingCatalogue={cards:readonly GameCard[];byId:ReadonlyMap<string,GameCard>;sources:ReadonlyMap<string,CatalogueSource>;statuses:ReadonlyMap<string,CardPublicationStatus>};
const fallback:TestingCatalogue={cards:CARDS,byId:CARD_BY_ID,sources:new Map(),statuses:new Map()};
const Context=createContext<TestingCatalogue>(fallback);
export function createTestingCatalogue(recipe:TestRecipe,overlays:ReadonlyMap<string,GameCard>=new Map()):TestingCatalogue{
  const byId=new Map(BASE_CARD_BY_ID),sources=new Map<string,CatalogueSource>(),statuses=new Map<string,CardPublicationStatus>();
  for(const card of recipe.publications??[])byId.set(card.catalogId,card);
  for(const [id,card] of overlays)byId.set(id,card);
  for(const draft of recipe.catalogueDrafts??[]){sources.set(draft.card.id,draft.source??"staged");if(draft.publicationStatus)statuses.set(draft.card.id,draft.publicationStatus);}
  for(const draft of recipe.drafts?.cards??[])sources.set(draft.card.id,"preset");
  return {cards:[...byId.values()],byId,sources,statuses};
}
export function TestingCatalogueProvider({value,children}:{value:TestingCatalogue|undefined;children:ReactNode}){
  return <Context.Provider value={value??fallback}>{children}</Context.Provider>;
}
export function useTestingCatalogue(){return useContext(Context);}
export const catalogueSourceLabel:Record<CatalogueSource,string>={live:"Live",local:"Local draft",staged:"Staged revision","pending-review":"Pending Review",incomplete:"Incomplete",preset:"Draft preset"};
