export type RollPanelBounds={owner:"opponent"|"player";height:number};
export type RollResultLayout={positions:Partial<Record<RollPanelBounds["owner"],number>>;scale:number;stacked:boolean};
/** Client-coordinate layout. Hand clearance is preferred; if physically
 * impossible, stack in the HUD-safe lane above the hands, never under HUDs. */
export function rollResultLayout(safeTop:number,safeBottom:number,handTop:number,handBottom:number,panels:readonly RollPanelBounds[],gap=8):RollResultLayout{
  const ordered=[...panels].sort((a,b)=>a.owner===b.owner?0:a.owner==="opponent"?-1:1);
  const positions:RollResultLayout["positions"]={};
  if(!ordered.length)return {positions,scale:1,stacked:false};
  const top=Math.max(safeTop,handTop),bottom=Math.min(safeBottom,handBottom);
  const total=ordered.reduce((n,p)=>n+p.height,0),gaps=gap*(ordered.length-1);
  if(bottom-top>=total+gaps){
    for(const panel of ordered)positions[panel.owner]=panel.owner==="opponent"?top:bottom-panel.height;
    return {positions,scale:1,stacked:false};
  }
  const available=Math.max(1,safeBottom-safeTop);
  const actualGap=Math.min(gap,available/(ordered.length*4));
  const scale=Math.min(1,Math.max(0,(available-actualGap*(ordered.length-1))/Math.max(1,total)));
  const stackHeight=total*scale+actualGap*(ordered.length-1);
  let y=safeTop+Math.max(0,(available-stackHeight)/2);
  for(const panel of ordered){positions[panel.owner]=y;y+=panel.height*scale+actualGap;}
  return {positions,scale,stacked:true};
}
