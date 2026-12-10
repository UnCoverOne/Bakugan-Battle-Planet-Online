import {headers} from "next/headers";
import {redirect} from "next/navigation";
import {getSessionUser} from "../../../lib/account-server";
import {CardTestHandoff} from "../../../components/card-editor/CardTestHandoff";

export const dynamic="force-dynamic";
export default async function CardTestHandoffPage(){
  const user=await getSessionUser(new Request("https://administrator.local/game-screen-lab/card",{headers:new Headers(await headers())}));
  if(!user?.roles.includes("administrator"))redirect("/compendium");
  return <CardTestHandoff accountId={user.id}/>;
}
