import {fingerprintedAsset} from "../../../../lib/assets";
const cache=new Map<string,Promise<boolean>>();
const MAX_ENTRIES=96;
export const ARTWORK_PREPARE_MS=160;
export function prepareArtwork(source:string):Promise<boolean>{
  const url=fingerprintedAsset(source.replace("/full/","/thumb/"));
  const cached=cache.get(url);if(cached)return cached;
  const pending=new Promise<boolean>(resolve=>{
    const image=new Image();let done=false;
    const finish=(ok:boolean)=>{if(done)return;done=true;clearTimeout(timeout);image.onload=null;image.onerror=null;resolve(ok);};
    const timeout=window.setTimeout(()=>finish(false),ARTWORK_PREPARE_MS);
    image.onload=()=>finish(true);image.onerror=()=>finish(false);image.src=url;
    if(image.complete)finish(image.naturalWidth>0);
  });
  cache.set(url,pending);if(cache.size>MAX_ENTRIES)cache.delete(cache.keys().next().value!);
  void pending.then(ok=>{if(!ok&&cache.get(url)===pending)cache.delete(url);});
  return pending;
}
