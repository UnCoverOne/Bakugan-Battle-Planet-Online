import {cellPosition,matrixDisplayPoint} from "../../hideMatrixGeometry";
export type CoreTransferGeometry={sourceX:number;sourceY:number;destinationX:number;destinationY:number};
/** Matrix and held-Core anchors share the actual play-area coordinate space. */
export function measureCoreTransfer(playArea:HTMLElement,cell:string,oppositePerspective:boolean,owner:string,slot:number):CoreTransferGeometry|null{
  const source=cellPosition(cell,oppositePerspective),region=playArea.querySelector<HTMLElement>('[data-hide-matrix-region="true"]');
  const target=playArea.querySelector<HTMLElement>(`[data-core-zone-id="${owner}-bakucore-${slot}"]`);
  if(!source||!region||!target||!playArea.isConnected)return null;
  const board=playArea.getBoundingClientRect(),destination=target.getBoundingClientRect();
  if(!board.width||!board.height||!region.clientWidth||!region.clientHeight||!destination.width||!destination.height)return null;
  const mapped=matrixDisplayPoint(source,region.clientWidth,region.clientHeight);
  return {sourceX:region.offsetLeft+mapped.x,sourceY:region.offsetTop+mapped.y,destinationX:(destination.left+destination.width/2-board.left)*playArea.clientWidth/board.width,destinationY:(destination.top+destination.height/2-board.top)*playArea.clientHeight/board.height};
}
