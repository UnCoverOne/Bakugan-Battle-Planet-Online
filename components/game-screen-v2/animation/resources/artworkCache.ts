import {fingerprintedAsset} from "../../../../lib/assets";
type Asset={ready:boolean;pending:Promise<boolean>};
const cache=new Map<string,Asset>();
const MAX_ENTRIES=96;
export const ARTWORK_PREPARE_MS=160;
function key(source:string){return fingerprintedAsset(source.replace("/full/","/thumb/"));}
export function artworkReady(source:string){return cache.get(key(source))?.ready===true;}
/** Start bounded prefetch without delaying gameplay or hiding a destination
 * while waiting. The moving card uses its back until permitted artwork loads. */
export function prepareArtwork(source:string):Promise<boolean>{
  const url=key(source);
  const cached=cache.get(url);if(cached)return cached.pending;
  const entry:Asset={ready:false,pending:Promise.resolve(false)};
  entry.pending=new Promise<boolean>(resolve=>{
    const image=new Image();let done=false;
    const finish=(ok:boolean)=>{if(done)return;done=true;clearTimeout(timeout);image.onload=null;image.onerror=null;entry.ready=ok;resolve(ok);};
    const timeout=window.setTimeout(()=>finish(false),ARTWORK_PREPARE_MS);
    image.onload=()=>finish(true);image.onerror=()=>finish(false);image.src=url;
    if(image.complete)finish(image.naturalWidth>0);
  });
  cache.set(url,entry);if(cache.size>MAX_ENTRIES)cache.delete(cache.keys().next().value!);
  void entry.pending.then(ok=>{if(!ok&&cache.get(url)===entry)cache.delete(url);});
  return entry.pending;
}
