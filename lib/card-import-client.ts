import type { ImportedCard, CardPublicationStatus } from "./content/card-import";
export async function fetchCardImports(signal?:AbortSignal):Promise<ImportedCard[]> {
  const response=await fetch("/api/admin?section=card-imports",{cache:"no-store",credentials:"same-origin",signal});
  if(!response.ok)throw Error("Unable to load imported cards.");
  const payload=await response.json() as {imports:ImportedCard[]};
  return payload.imports;
}
export async function submitCardImports(cards:unknown[],onProgress:(completed:number)=>void):Promise<{id:string;status:CardPublicationStatus}[]> {
  if(!cards.length)throw Error("No card records in this file.");
  const results:{id:string;status:CardPublicationStatus}[]=[];
  for(let offset=0;offset<cards.length;offset+=8){
    const response=await fetch("/api/admin",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({action:"card-import",cards:cards.slice(offset,offset+8)})});
    const result=await response.json() as {results?:typeof results;error?:string};
    if(!response.ok||!result.results)throw Error("Imported "+results.length+" of "+cards.length+". "+(result.error??"Import failed."));
    results.push(...result.results);onProgress(results.length);
  }
  return results;
}
