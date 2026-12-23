import type {GameCard} from "./game";

/** Capture public, already-published catalogue records, never local drafts or live match state. */
export async function fetchPublishedCatalogue(signal:AbortSignal):Promise<GameCard[]> {
  const response=await fetch("/api/card-overrides",{cache:"no-store",signal});
  if(!response.ok)throw Error("Published catalogue unavailable.");
  const payload=await response.json() as {publishedCards?:GameCard[]};
  if(!Array.isArray(payload.publishedCards))throw Error("Published catalogue unavailable.");
  return payload.publishedCards;
}
