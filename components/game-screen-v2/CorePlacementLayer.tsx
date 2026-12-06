"use client";

import { BakuCoreArt } from "@/components/bakucore/BakuCoreArt";

import { useState } from "react";
import { HEX_CELLS, legalPlacementCells, type CoreType, type MatchState } from "../../lib/game";
import { dispatchLocalGameAction } from "../../lib/engine/local-command-dispatcher";
import { writeCoordinatedMatch } from "./MatchStateCoordinator";
import { CorePlacementMatrix } from "./CorePlacementMatrix";
import { MatrixPlacementCell } from "./MatrixPlacementCell";
import { matchCommandHeaders, readMatchStore } from "./matchStore";
import { playerUsesOppositeMatrixPerspective } from "./matrixPerspectiveState";
import styles from "./CorePlacementLayer.module.css";

const CORE_BACK_ART: Record<CoreType, string> = {
  Fist: "/assets/core-backs/fist.png",
  "Flaming Fist": "/assets/core-backs/flaming-fist.png",
  Shield: "/assets/core-backs/shield.png",
  "Magic Shield": "/assets/core-backs/magic-shield.png",
  Helix: "/assets/core-backs/helix.png",
};

export function CorePlacementLayer({ match, playerId }: {
  match: MatchState | null;
  playerId?: string;
}) {
  const [selectedCoreId, setSelectedCoreId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const actorId = playerId ?? match?.players[0]?.id;
  const oppositePerspective = playerUsesOppositeMatrixPerspective(match, actorId);
  const player = match?.players.find((candidate) => candidate.id === actorId);
  const legal = match ? legalPlacementCells(match) : [];

  if (!match || !actorId || !player || match.phase !== "placement") return null;

  const submit = async (coreId: string, cell: string) => {
    if (busy || match.priority !== actorId) return;
    setBusy(true);
    setError("");
    try {
      const stored = readMatchStore();
      if (!stored.online) {
        writeCoordinatedMatch(dispatchLocalGameAction(match, actorId, "place", { coreId, cell }));
      } else {
        const response = await fetch("/api/game", {
          method: "POST",
          cache: "no-store",
          headers: matchCommandHeaders(stored),
          body: JSON.stringify({ action: "place", code: match.code, playerId: actorId, expectedVersion: match.version, payload: { coreId, cell } }),
        });
        const data = await response.json() as { state?: MatchState; error?: string };
        if (data.state) writeCoordinatedMatch(data.state);
        if (!response.ok) throw new Error(data.error ?? "The BakuCore could not be placed.");
      }
      setSelectedCoreId("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The BakuCore could not be placed.");
    } finally { setBusy(false); }
  };

  const mine = match.priority === actorId;
  const unused = player.cores.filter((core) => !match.placements.some((placement) => placement.playerId === actorId && placement.core.id === core.id));
  return <section className={styles.layer} aria-label="BakuCore placement">
    <header><div><small>CORE PLACEMENT • {match.placements.length}/12</small><h1>{mine ? "PLACE A BAKUCORE" : `${match.players.find((candidate) => candidate.id === match.priority)?.name ?? "Opponent"} IS PLACING`}</h1></div><p>{match.stepLabel}</p></header>
    <div className={styles.layout}>
      <aside className={styles.tray} aria-label="Your unused BakuCores">
        <strong>YOUR UNUSED CORES</strong>
        {unused.map((core) => <button type="button" key={core.id} disabled={!mine || busy} data-selected={selectedCoreId === core.id} onClick={() => setSelectedCoreId(core.id)}>
          <BakuCoreArt core={core} alt={core.name} className={styles.trayCoreArt} loading="eager" />
          <span>{core.name}</span>
        </button>)}
      </aside>
      <CorePlacementMatrix label="Face-down BakuCore matrix" oppositePerspective={oppositePerspective}>
        {HEX_CELLS.map((cell) => {
          const placement = match.placements.find((candidate) => candidate.cell === cell.id);
          const available = mine && !busy && Boolean(selectedCoreId) && legal.includes(cell.id);
            return <MatrixPlacementCell key={cell.id} cellId={cell.id} oppositePerspective={oppositePerspective}
              available={available} art={placement ? CORE_BACK_ART[placement.core.type] : undefined}
              onSelect={() => void submit(selectedCoreId, cell.id)} />;
        })}
      </CorePlacementMatrix>
      <aside className={styles.order}><strong>PLACEMENT ORDER</strong>{match.log.filter((entry) => entry.kind === "game").slice(-8).reverse().map((entry) => <p key={entry.id}>{entry.message}</p>)}</aside>
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
  </section>;
}
