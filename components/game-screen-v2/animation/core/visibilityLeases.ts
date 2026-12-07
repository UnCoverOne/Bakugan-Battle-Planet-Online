/** Temporary ownership is scoped to the exact rendered object, not its zone.
 * Preserve pre-existing inert state; release is safe to call more than once. */
type LeasedElement={count:number;inert:boolean};
export class VisibilityLeases{
  private leases=new Map<HTMLElement,LeasedElement>();
  acquire(element:HTMLElement|null){
    if(!element)return ()=>undefined;
    const existing=this.leases.get(element);
    const entry=existing??{count:0,inert:element.inert};
    entry.count++;
    if(!existing){this.leases.set(element,entry);element.dataset.animationOwned="true";element.inert=true;}
    let released=false;
    return ()=>{if(released)return;released=true;const record=this.leases.get(element);if(record!==entry)return;
      if(--record.count===0){delete element.dataset.animationOwned;element.inert=record.inert;this.leases.delete(element);}
    };
  }
  clear(){for(const [element,record] of this.leases){delete element.dataset.animationOwned;element.inert=record.inert;}this.leases.clear();}
}
