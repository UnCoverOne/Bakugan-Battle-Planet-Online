import { getDatabase } from "./account-server";
import { listPublishedPatches, type ManagedPatch } from "./patch-notes-server";

export async function publicWebsitePatches(): Promise<ManagedPatch[]> {
  // Never fall back to bundled articles on a database failure: their deletion
  // or archival state can only be established from the authoritative store.
  return listPublishedPatches(await getDatabase());
}
