/** Physical presentation identities, not visual zone or catalogue identities.
 * The caller must pass a projected physical ID (or a scoped hidden-slot ID),
 * never reconstruct private identities from concealed state. */
export const cardResourceKey=(matchId:string,identity:string)=>`card:${matchId}:${identity}`;
export const corePieceResourceKey=(identity:string)=>`core:piece:${identity}`;
export const coreCellResourceKey=(cell:string)=>`core:cell:${cell}`;
