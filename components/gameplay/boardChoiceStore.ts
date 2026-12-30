/** Store lifetime is owned by a mounted gameplay session, never by the module. */
export function createBoardChoiceStore<T extends {id:string}>(){
  let current:T|null=null,owner:symbol|undefined,revision:string|undefined;
  const listeners=new Set<()=>void>();
  const notify=()=>{for(const listener of listeners)listener();};
  return {
    subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},
    getSnapshot:()=>current,
    owns:(candidate:symbol,id:string)=>owner===candidate&&current?.id===id,
    publish(nextOwner:symbol,next:T,nextRevision:string){
      if(owner===nextOwner&&current?.id===next.id&&revision===nextRevision)return;
      owner=nextOwner;current=next;revision=nextRevision;notify();
    },
    clear(previousOwner:symbol,id:string){
      if(owner!==previousOwner||current?.id!==id)return;
      owner=undefined;revision=undefined;current=null;notify();
    },
  };
}
