"use client";
import {SystemState} from "../application/SystemState";
import {LoadingScreen} from "../application/LoadingScreen";

import "../../app/gameplay-foundation.css";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useLayoutEffect, useState } from "react";
import { useAppFields } from "../application/AppProvider";
import { primeMatchStore } from "../game-screen-v2/matchStore";

const GameplayRuntime = dynamic(
  () => import("../game-screen-v2/GameplayRuntime").then((module) => module.GameplayRuntime),
  { ssr: false, loading: () => <LoadingScreen variant="viewport" label="Loading game…"/> },
);

/**
 * AppProvider intentionally debounces durable browser writes. Prime the
 * route-local gameplay store from its live React state before mounting the
 * heavyweight runtime so navigation cannot race localStorage persistence.
 */
export function MatchRuntime() {
  const { ready, match, online, playerId, matchCapability, matchControllerId, settings } = useAppFields(["ready", "match", "online", "playerId", "matchCapability", "matchControllerId", "settings"]);
  const [bootstrappedMatchId, setBootstrappedMatchId] = useState("");
  const [missingMatch, setMissingMatch] = useState(false);

  useLayoutEffect(() => {
    if (!ready || !match) return;
    const primed = primeMatchStore({
      route: "match",
      match,
      online,
      playerId,
      capability: matchCapability,
      controllerId: matchControllerId,
      settings,
    });
    if (primed.match?.id === match.id) {
      setBootstrappedMatchId(match.id);
      setMissingMatch(false);
    }
  }, [match, matchCapability, matchControllerId, online, playerId, ready, settings]);

  useEffect(() => {
    if (!ready || match) {
      setMissingMatch(false);
      return;
    }
    const timeout = window.setTimeout(() => setMissingMatch(true), 900);
    return () => window.clearTimeout(timeout);
  }, [match, ready]);

  if(missingMatch)return <SystemState variant="viewport" tone="error" title="Game unavailable" description="The active game could not be restored." actions={<Link className="bb-button bb-button--primary" href="/play/lobby">Return to Lobby</Link>}/>;

  if (!ready || !match || bootstrappedMatchId !== match.id) {
    return <LoadingScreen variant="viewport" label="Recovering game…"/>;
  }

  return <GameplayRuntime key={match.id} />;
}
