import {redirect} from "next/navigation";
/** Compatibility for old developer bookmarks. Never read active match storage. */
export default function RetiredGameScreenLabPage(){redirect("/admin?tab=testing");}
