import type { ReplayFrame } from "./engine/replay-types";

/** Skip lobby-only setup when a viewer first opens a complete match replay. */
export function firstGameplayReplayFrameIndex(frames: readonly ReplayFrame[]) {
  const gameplay = frames.findIndex((candidate) => candidate.state.phase !== "lobby");
  return gameplay >= 0 ? gameplay : 0;
}


/** Keep the recorded battlefield perspective first (bottom), never the viewer's
 * account. Only a genuine completed state can establish the final score/winner. */
export function replayParticipants(frames:readonly ReplayFrame[],perspectiveId:string|undefined){
  const final=frames.at(-1)?.state;
  const players=final?.players??[];
  const first=players.find(player=>player.id===perspectiveId)??players[0];
  const second=players.find(player=>player.id!==first?.id);
  const completed=final?.phase==="result";
  const describe=(player:typeof first|undefined)=>({
    name:player?.name?.trim()||"Unknown Brawler",
    score:completed&&player&&Number.isFinite(final?.series?.[player.id])?String(final!.series[player.id]):"—",
    winner:Boolean(completed&&player&&final?.winner===player.id),
  });
  return {first:describe(first),second:describe(second),completed};
}
