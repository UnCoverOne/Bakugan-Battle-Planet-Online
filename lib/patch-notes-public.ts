import { getDatabase } from "./account-server";
import { defaultAsManaged, listPublishedPatches, type ManagedPatch } from "./patch-notes-server";
import { WEBSITE_PATCHES } from "./content/website-updates";

export async function publicWebsitePatches(): Promise<ManagedPatch[]> {
  try {
    return await listPublishedPatches(await getDatabase());
  } catch {
    return WEBSITE_PATCHES.map(defaultAsManaged);
  }
}
