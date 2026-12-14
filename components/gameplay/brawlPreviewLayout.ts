/** Use the actual opponent Character Card rectangles, not their parent
 * group (which includes unused BakuGear reservation). Equal clearance or
 * overlap is preserved regardless of the panel height. */
export function minimalBrawlAnchor(opponentCards:readonly {bottom:number}[],playerHero:{top:number;right:number}){
  const upper=Math.max(...opponentCards.map(card=>card.bottom));
  return {centerY:(upper+playerHero.top)/2,right:playerHero.right};
}
