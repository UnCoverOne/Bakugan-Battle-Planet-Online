import type {Metadata} from "next";
import {headers} from "next/headers";
import {redirect} from "next/navigation";
import {getSessionUser} from "../../../../lib/account-server";
import {TestingWorkspace} from "../../../../components/testing/TestingWorkspace";

export const metadata:Metadata={title:"Gameplay Testing",robots:{index:false,follow:false}};
export const dynamic="force-dynamic";
export default async function TestingPage(){
  const user=await getSessionUser(new Request("https://administrator.local/admin/testing",{headers:new Headers(await headers())}));
  if(!user?.roles.includes("administrator"))redirect("/");
  return <TestingWorkspace accountId={user.id}/>;
}
