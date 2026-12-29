import type { GameCard, MatchState, PlayerState } from "../game";
import type { GameCommand, GameVersionProfile } from "./types";
import type { StatePatchOperation } from "./state-patch";

export const REPLAY_SCHEMA_VERSION = 2 as const;

export type CompactCardInstance = {
  /** Physical instance ID used by commands and rules. */
  i: string;
  /** Immutable catalogue ID used to restore the card definition. */
  c: string;
  /** Published definition pinned when this instance was created. */
  s?: GameCard;
  m?: import("../content/card-editor-live").LiveCardPatch;
  /** Turn this instance entered play, when applicable. */
  p?: number;
  /** Temporary owner-only Energy reveal deadline. */
  r?: number;
  /** This Hero was played through InstaBrawl and awaits end-of-turn cleanup. */
  ib?: 1;
};

export type CompactCoreInstance = { i: string; c: string };

export type CompactBakuganInstance = {
  i: string;
  c: string;
  ci: string;
  cs?: CompactCardInstance;
  fs?: CompactCardInstance;
  /** Match-specific rolling thresholds, retained even if Administrator values later change. */
  ra?: number;
  dc?: number;
  o?: 1;
  h?: string[];
  e?: CompactCardInstance[];
  g?: CompactCardInstance[];
  f?: 1;
  t?: number;
};

export type CompactPlayerState = {
  id: string;
  n: string;
  a?: string;
  /** Lobby deck format/name are mutable player state, not catalogue data. */
  lf?: "standard" | "singleton" | "competitive";
  ln?: string;
  /** Explicit deck selection, including an unconfirmed temporary lobby deck. Absent in older archives. */
  lc?: 0 | 1;
  b: CompactBakuganInstance[];
  /** Optional battlefield entity, never a permanent roster member. */
  tc?: { b: CompactBakuganInstance; owner: string; replaced: string };
  c: CompactCoreInstance[];
  d: CompactCardInstance[];
  h: CompactCardInstance[];
  x?: CompactCardInstance[];
  e?: CompactCardInstance[];
  r?: CompactCardInstance[];
  en?: number;
  rd?: 1;
  cn?: 0;
  ls?: number;
  et?: 1;
  cp?: number;
  pt?: PlayerState["playedCardTypesThisTurn"];
  pm?: PlayerState["playedCardMechanicsThisTurn"];
  fp?: PlayerState["factionsPlayedThisTurn"];
  rv?: string;
};

type ReplayableCommand = Exclude<GameCommand,
  { type: "JOIN_PLAYER" } | { type: "UPDATE_LOBBY_DECK" }
> | { type: "JOIN_PLAYER"; player: CompactPlayerState }
  | { type: "UPDATE_LOBBY_DECK"; player: CompactPlayerState };

export type CompactReplayCommand = {
  a: string;
  t: number;
  s: string;
  c: ReplayableCommand;
};

export type CompactReplayGenesis = {
  /** The non-player initial match state contains no duplicated catalogue data. */
  state: Omit<MatchState, "players">;
  players: CompactPlayerState[];
};

export type ReplayRecording = {
  schemaVersion: typeof REPLAY_SCHEMA_VERSION;
  genesis: CompactReplayGenesis;
  commands: CompactReplayCommand[];
  /** @deprecated Read-only compatibility for v1 archives created before command routing. */
  localTransitions?: Array<{
    /** Number of reducer commands recorded before this delta. */
    q: number;
    t: number;
    l: string;
    p: StatePatchOperation[];
  }>;
};

export type ReplayArchive = {
  schemaVersion: typeof REPLAY_SCHEMA_VERSION;
  replayId: string;
  capturedAt: number;
  startedAt: number;
  completedAt: number;
  finalVersion: number;
  finalStateHash: string;
  versions: GameVersionProfile;
  recording: ReplayRecording;
  /**
   * Self-contained playback captured while the recording's engine/catalogue
   * were authoritative. New archives prefer this over re-running old commands.
   */
  playback?: FrozenReplayPlayback;
};

export type ReplayMarker = {
  index: number;
  at: number;
  type: "start" | "phase" | "card" | "roll" | "damage" | "game" | "result" | "command";
  label: string;
};

export type ReplayFrame = {
  index: number;
  at: number;
  commandType: "CREATE_MATCH" | GameCommand["type"];
  label: string;
  state: MatchState;
};

export type ReplayTransportStep = {
  index: number;
  at: number;
  commandType: ReplayFrame["commandType"];
  label: string;
  patch: StatePatchOperation[];
};

export type FrozenReplayPlayback = {
  schemaVersion: 1;
  initialFrame: ReplayFrame;
  steps: ReplayTransportStep[];
  markers: ReplayMarker[];
  /** Integrity hash of the final self-contained presentation state. */
  finalStateHash: string;
};

export type ReplayBundle = {
  /** Public archive metadata only; the unprojected recording/playback stay private. */
  archive: Omit<ReplayArchive, "recording" | "playback">;
  perspectivePlayerId: string;
  frames: ReplayFrame[];
  markers: ReplayMarker[];
};

export type ReplayTransportBundle = {
  archive: Omit<ReplayArchive, "recording" | "playback">;
  perspectivePlayerId: string;
  initialState: MatchState;
  steps: ReplayTransportStep[];
  markers: ReplayMarker[];
};
