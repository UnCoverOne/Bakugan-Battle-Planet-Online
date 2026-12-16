import type {SocialAccountSummary,SocialSnapshot} from "./social";
const lists=["friends","incomingRequests","outgoingRequests","onlineBrawlers","offlineBrawlers"] as const;
type List=typeof lists[number];
type Presence=Pick<SocialAccountSummary,"userId"|"online"|"presence"|"relationship">;
export type CompactSocialSnapshot={revision:number;accounts?:SocialAccountSummary[];snapshot:Omit<SocialSnapshot,List>&Record<List,Presence[]>};
/** Stable account artwork/statistics are transferred only when their revision changes. */
export function packSocialSnapshot(snapshot:SocialSnapshot,revision:number,knownRevision:number|null):CompactSocialSnapshot {
  const accounts=new Map<string,SocialAccountSummary>();
  const packed={...snapshot} as CompactSocialSnapshot["snapshot"];
  for(const list of lists)packed[list]=snapshot[list].map(account=>{
    accounts.set(account.userId,account);
    return {userId:account.userId,online:account.online,presence:account.presence,relationship:account.relationship};
  });
  return {revision,snapshot:packed,...(knownRevision===revision?{}:{accounts:[...accounts.values()]})};
}
export function unpackSocialSnapshot(payload:CompactSocialSnapshot,previous:ReadonlyMap<string,SocialAccountSummary>) {
  const accounts=payload.accounts?new Map(payload.accounts.map(account=>[account.userId,account])):new Map(previous);
  const snapshot={...payload.snapshot} as SocialSnapshot;
  for(const list of lists)snapshot[list]=payload.snapshot[list].map(state=>{
    const account=accounts.get(state.userId);
    if(!account)throw new Error("Social directory changed. Refreshing.");
    return {...account,...state};
  });
  return {snapshot,accounts};
}
