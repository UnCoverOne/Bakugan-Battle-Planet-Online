"use client";
import {combatants} from "../../lib/combatants";

import { useEffect } from "react";
import type { MatchState, PlayerState } from "../../lib/game";
import {
  selectableCharacterBakugan,
  fusionSelectableCharacterBakugan,
  selectionPlayer,
} from "./selectionState";
import styles from "./SelectionInteractionLayer.module.css";

const CHARACTER_ZONE_SELECTOR = '[data-zone-kind="character-card"]';
const PLAYER_CHARACTER_ZONE_SELECTOR = `${CHARACTER_ZONE_SELECTOR}[data-zone-owner="player"]`;
const PLAY_AREA_SELECTOR = '[data-gameplay-surface="true"]';

type SelectionInteractionLayerProps = {
  match: MatchState | null;
  playerId?: string;
  selectedCharacterId: string;
  onCharacterSelectionChange: (bakuganId: string) => void;
  onClearSelections: () => void;
};

function playerForZone(
  match: MatchState | null,
  localPlayer: PlayerState | null,
  owner: string | undefined,
) {
  if (!match || !localPlayer) return null;
  return owner === "player"
    ? localPlayer
    : match.players.find((player) => player.id !== localPlayer.id) ?? null;
}

export function SelectionInteractionLayer({
  match,
  playerId,
  selectedCharacterId,
  onCharacterSelectionChange,
  onClearSelections,
}: SelectionInteractionLayerProps) {
  useEffect(() => {
    const player = selectionPlayer(match, playerId);
    const normalSelectableIds = new Set(
      selectableCharacterBakugan(match, playerId).map((bakugan) => bakugan.id),
    );
    const fusionSelectableIds = new Set(
      fusionSelectableCharacterBakugan(match, playerId).map((bakugan) => bakugan.id),
    );
    const zones = Array.from(document.querySelectorAll<HTMLElement>(CHARACTER_ZONE_SELECTOR));

    for (const zone of zones) {
      const ownerPlayer = playerForZone(match, player, zone.dataset.zoneOwner);
      const slot = Math.max(0, Number(zone.dataset.slot ?? 1) - 1);
      const bakugan = ownerPlayer && combatants(ownerPlayer)[slot];
      const localZone = zone.dataset.zoneOwner === "player";
      const normalSelectable = Boolean(localZone && bakugan && normalSelectableIds.has(bakugan.id));
      const fusionSelectable = Boolean(localZone && bakugan && fusionSelectableIds.has(bakugan.id));
      const selectable = normalSelectable || fusionSelectable;
      const selected = Boolean(
        localZone
        && bakugan
        && (
          (normalSelectable && bakugan.id === selectedCharacterId)
          || (fusionSelectable && bakugan.id === selectedCharacterId)
        ),
      );
      const active = Boolean(bakugan && ownerPlayer && match?.selected[ownerPlayer.id] === bakugan.id);
      const open = Boolean(bakugan?.open);

      if (bakugan) zone.dataset.bakuganId = bakugan.id;
      else delete zone.dataset.bakuganId;
      zone.dataset.characterSelectable = selectable ? "true" : "false";
      zone.dataset.characterSelected = selected ? "true" : "false";
      zone.dataset.characterActive = active ? "true" : "false";
      zone.dataset.characterOpen = open ? "true" : "false";
      zone.dataset.fusionSelectable = fusionSelectable ? "true" : "false";
      zone.setAttribute("aria-pressed", selected ? "true" : "false");
      if (active) zone.setAttribute("aria-current", "true");
      else zone.removeAttribute("aria-current");

      if (selectable) {
        zone.tabIndex = 0;
        zone.setAttribute("role", "button");
        if (fusionSelectable && bakugan) {
          zone.setAttribute("aria-label", `${bakugan.name}, legal Fusion target${selected ? ", selected" : ""}`);
        }
      } else {
        zone.removeAttribute("tabindex");
        zone.removeAttribute("role");
      }
    }

    const toggleCharacter = (zone: HTMLElement) => {
      if (zone.dataset.characterSelectable !== "true") return;
      const bakuganId = zone.dataset.bakuganId ?? "";
      if (!bakuganId) return;
      onCharacterSelectionChange(
        bakuganId === selectedCharacterId ? "" : bakuganId,
      );
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      const characterZone = event.target.closest<HTMLElement>(PLAYER_CHARACTER_ZONE_SELECTOR);
      if (characterZone?.dataset.characterSelectable === "true") {
        toggleCharacter(characterZone);
        return;
      }

      const playArea = event.target.closest<HTMLElement>(PLAY_AREA_SELECTOR);
      if (!playArea) return;
      if (event.target.closest("button, [role=button], input, select, textarea, a")) return;
      onClearSelections();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      if (!(event.target instanceof Element)) return;
      const characterZone = event.target.closest<HTMLElement>(PLAYER_CHARACTER_ZONE_SELECTOR);
      if (characterZone?.dataset.characterSelectable !== "true") return;
      event.preventDefault();
      toggleCharacter(characterZone);
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      for (const zone of zones) {
        delete zone.dataset.bakuganId;
        delete zone.dataset.characterSelectable;
        delete zone.dataset.characterSelected;
        delete zone.dataset.characterActive;
        delete zone.dataset.characterOpen;
        delete zone.dataset.fusionSelectable;
        zone.removeAttribute("aria-pressed");
        zone.removeAttribute("aria-current");
        zone.removeAttribute("tabindex");
        zone.removeAttribute("role");
      }
    };
  }, [
    match,
    playerId,
    selectedCharacterId,
    onCharacterSelectionChange,
    onClearSelections,
  ]);

  return <span className={styles.selectionStyleAnchor} aria-hidden="true" />;
}
