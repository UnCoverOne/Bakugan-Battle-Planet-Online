import { getDatabase } from "../../../../lib/account-server";
import { resolveLobbyIdentities } from "../../../../lib/lobby-identity-server";
import { lobbyRequestIdentityMatches } from "../../../../lib/lobby-session";
import { recoverSeriesResult } from "../../../../lib/lobby-result-server";
import { enforceD1RateLimit, requestClientKey } from "../../../../lib/request-security";
import { serverErrorResponse, AuthorizationError, ValidationError } from "../../../../lib/server-errors";

export const dynamic="force-dynamic";
export async function GET(request:Request){
  const correlationId=crypto.randomUUID();
  try{
    const id=new URL(request.url).searchParams.get("seriesId")??"";
    if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id))throw new ValidationError("Invalid series identity.");
    const db=await getDatabase();
    await enforceD1RateLimit(db,"series-result:"+requestClientKey(request),120,60000);
    const identities=await resolveLobbyIdentities(db,request);
    if(!identities.primary)throw new AuthorizationError("Result identity required.");
    if(!lobbyRequestIdentityMatches(request.headers.get("x-lobby-identity"),identities.primary))return Response.json({error:"Account session changed."},{status:409,headers:{"cache-control":"private, no-store"}});
    const result=await recoverSeriesResult(db,identities.primary,id);
    return Response.json(result?{result}:{error:"Terminal result unavailable."},{status:result?200:404,headers:{"cache-control":"private, no-store"}});
  }catch(error){return serverErrorResponse(error,correlationId,"Result unavailable.",{route:"/api/lobby/result",method:"GET"});}
}
