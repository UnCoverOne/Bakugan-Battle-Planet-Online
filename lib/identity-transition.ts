/** The current lobby owns identity-change preflight; no account or guest membership is transferred. */
let beforeChange:(()=>Promise<void>)|null=null;
export function registerIdentityPreflight(callback:()=>Promise<void>){
  beforeChange=callback;return ()=>{if(beforeChange===callback)beforeChange=null;};
}
export async function flushBeforeIdentityChange(){await beforeChange?.();}

export function controllerCacheKey(identity:string,membershipId:string,seriesId:string){
  return "bbp-controller-v3:"+JSON.stringify([identity,membershipId,seriesId]);
}
export function readControllerCache(identity:string,membershipId:string,seriesId:string):Record<string,string>{
  try{const item=JSON.parse(sessionStorage.getItem(controllerCacheKey(identity,membershipId,seriesId))??"null");
    return typeof item?.capability==="string"&&item.capability&&typeof item.controllerId==="string"&&item.controllerId?{"x-match-capability":item.capability,"x-match-controller":item.controllerId}:{};
  }catch{return {};}
}
export function writeControllerCache(identity:string,membershipId:string,seriesId:string,capability:string,controllerId:string){
  try{sessionStorage.setItem(controllerCacheKey(identity,membershipId,seriesId),JSON.stringify({capability,controllerId}));}catch{}
}
export function removeControllerCache(identity:string,membershipId:string,seriesId:string){
  try{sessionStorage.removeItem(controllerCacheKey(identity,membershipId,seriesId));}catch{}
}

// A notification, not an identity credential. Other tabs must reverify cookies.
export const IDENTITY_CHANGED_KEY="bbp-auth-changed-v1";
export function announceIdentityChange(){
  try{localStorage.setItem(IDENTITY_CHANGED_KEY,crypto.randomUUID());}catch{}
}
export function accountRequestIdentityMatches(expected:string|null,userId:string){
  return expected===null||expected===userId;
}
