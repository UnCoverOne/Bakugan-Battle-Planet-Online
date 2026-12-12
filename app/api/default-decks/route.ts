import { getDatabase } from "../../../lib/account-server";
import { availableDefaultDecks } from "../../../lib/administration-server";
import { serverErrorResponse } from "../../../lib/server-errors";
export const dynamic="force-dynamic";
export async function GET(){
  try{return Response.json({decks:(await availableDefaultDecks(await getDatabase())).map(item=>item.deck)},{headers:{"cache-control":"no-store"}});}
  catch(error){return serverErrorResponse(error,crypto.randomUUID(),"Default Decks are unavailable.",{route:"/api/default-decks",method:"GET"});}
}
