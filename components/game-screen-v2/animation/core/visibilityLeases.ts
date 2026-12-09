/** One registry per battlefield. Scopes release only their own claims. */
export class VisibilityLeases {
 private entries=new Map<Element,Map<string,{count:number;previous:string|null;inert?:boolean}>>();
 acquire(element:Element|null|undefined,attribute="data-animation-owned",value="true"){
  if(!element)return ()=>{};
  let attributes=this.entries.get(element);
  if(!attributes){attributes=new Map();this.entries.set(element,attributes);}
  let entry=attributes.get(attribute);
  if(!entry){entry={count:0,previous:element.getAttribute(attribute),inert:attribute==="data-animation-owned"&&element instanceof HTMLElement?element.inert:undefined};attributes.set(attribute,entry);element.setAttribute(attribute,value);if(entry.inert!==undefined)(element as HTMLElement).inert=true;}
  entry.count++;
  let released=false;
  return ()=>{if(released)return;released=true;if(attributes!.get(attribute)!==entry)return;if(--entry!.count)return;
   this.restore(element,attribute,entry!);attributes!.delete(attribute);if(!attributes!.size)this.entries.delete(element);
  };
 }
 private restore(element:Element,attribute:string,entry:{previous:string|null;inert?:boolean}){
  if(entry.previous===null)element.removeAttribute(attribute);else element.setAttribute(attribute,entry.previous);
  if(entry.inert!==undefined)(element as HTMLElement).inert=entry.inert;
 }
 scope(){
  const releases=new Set<()=>void>();
  return {acquire:(element:Element|null|undefined,attribute?:string,value?:string)=>{const release=this.acquire(element,attribute,value);const done=()=>{releases.delete(done);release();};releases.add(done);return done;},clear:()=>{for(const release of [...releases])release();}};
 }
 clear(){for(const [element,attributes] of this.entries){for(const [attribute,entry] of attributes)this.restore(element,attribute,entry);attributes.clear();}this.entries.clear();}
}
