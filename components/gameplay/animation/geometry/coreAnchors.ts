import {cellPosition,matrixDisplayPoint,matrixFit,MATRIX_CORE_SIZE} from "../../hideMatrixGeometry";
import {heldCoreFanSlot,heldCorePlacements} from "../../gameScreenState";
import type {MatchState} from "../../../../lib/game";
export type CoreTransferGeometry={sourceX:number;sourceY:number;sourceSize:number;destinationX:number;destinationY:number;destinationSize:number;destinationRotation:number};
/** Land each Core in its final fan slot rather than the zone centre. Existing
 * held Cores use that same full fan geometry during the transfer. */
export function measureCoreTransfer(playArea:HTMLElement,match:MatchState,cell:string,oppositePerspective:boolean,owner:string,slot:number,bakuganId:string):CoreTransferGeometry|null{
  const source=cellPosition(cell,oppositePerspective),region=playArea.querySelector<HTMLElement>('[data-hide-matrix-region="true"]');
  const target=playArea.querySelector<HTMLElement>(`[data-core-zone-id="${owner}-bakucore-${slot}"]`);
  if(!source||!region||!target||!playArea.isConnected)return null;
  const board=playArea.getBoundingClientRect(),destination=target.getBoundingClientRect();
  if(!board.width||!board.height||!region.clientWidth||!region.clientHeight||!destination.width||!destination.height)return null;
  const placements=heldCorePlacements(match,bakuganId),index=placements.findIndex(item=>item.cell===cell);
  if(index<0)return null;
  const fan=heldCoreFanSlot(placements.length,index),mapped=matrixDisplayPoint(source,region.clientWidth,region.clientHeight);
  const sx=playArea.clientWidth/board.width,sy=playArea.clientHeight/board.height;
  const style=getComputedStyle(target),coverage=Number(style.getPropertyValue("--held-core-coverage"))||.84,multiplier=Number(style.getPropertyValue("--held-core-width-multiplier"))||1;
  return {sourceX:region.offsetLeft+mapped.x,sourceY:region.offsetTop+mapped.y,sourceSize:MATRIX_CORE_SIZE*matrixFit(region.clientWidth,region.clientHeight).scale,
    destinationX:(destination.left+destination.width*fan.leftPercent/100-board.left)*sx,destinationY:(destination.top+destination.height/2-board.top)*sy,
    destinationSize:Math.min(destination.width*fan.widthPercent/100*multiplier*sx,destination.height*coverage*sy),destinationRotation:fan.rotationDegrees};
}
