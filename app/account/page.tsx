import type { Metadata } from "next";
import { LegacyAccountRedirect } from "../../components/application/LegacyAccountRedirect";

export const metadata: Metadata = { title: "Brawler Account" };
export default async function AccountPage({searchParams}:{searchParams:Promise<{feature?:string|string[]}>}) {
  const {feature}=await searchParams;
  return <LegacyAccountRedirect feature={typeof feature==="string"?feature:undefined}/>;
}
