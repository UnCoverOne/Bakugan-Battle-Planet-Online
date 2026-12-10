import {redirect} from "next/navigation";

/** Compatibility for old bookmarks; the authenticated Compendium inspector owns editing. */
export default function RetiredCardEditorPage(){
  redirect("/compendium");
}
