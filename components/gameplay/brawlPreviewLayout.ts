/** Anchor the Minimal preview on the measured territory gap, including
 * when the panel is taller than the gap or the territories overlap.
 * Its right edge follows the player's Hero zone / playmat inset. */
export function minimalBrawlAnchor(opponentCharacters:{bottom:number},playerHero:{top:number;right:number}){
  return {centerY:(opponentCharacters.bottom+playerHero.top)/2,right:playerHero.right};
}
