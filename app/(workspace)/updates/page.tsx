import type { Metadata } from "next";
import { publicWebsitePatches } from "../../../lib/patch-notes-public";
import { patchDate, patchSearchText } from "../../../lib/patch-notes-presentation";
import { patchElement } from "../../../lib/patch-notes-catalogue";
import {PatchManagementAction} from "../../../components/routes/PatchManagementAction";
import { PatchArchive } from "../../../components/routes/PatchArchive";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "Website Updates" };
export const dynamic = "force-dynamic";

export default async function WebsiteUpdatesPage() {
  const patches = await publicWebsitePatches();
  return <main className={styles.page}>
    <header className={styles.heading}>
      <h1>Website Updates</h1><PatchManagementAction/>
      <p>Explore the latest features, balance changes and improvements to Battle Planet Online.</p>
    </header>
    <PatchArchive patches={patches.map((patch, index) => ({
      articleId:patch.articleId, articleType:patch.articleType, version: patch.version, title: patch.title, summary: patch.summary,
      date: patchDate(patch.publishedAt), latest: patch.articleType!=="hotfix" && index===patches.findIndex(item=>item.articleType!=="hotfix"),
      searchText: patchSearchText(patch, change => patchElement(change)?.name ?? ""),
    }))} />
  </main>;
}
