import { canPassPriority, canPlayInPriority, canMakeEnergizeDecision, priorityWindow } from "../../lib/priority-eligibility";
import { fusionActivationRequirements, type Bakugan, type MatchState, type PlayerState } from "../../lib/game";
import { playerCanConfirmRoll, playerCanSelectRollTarget } from "../../lib/rolling";
import { playerCanDrawTurnCard } from "../../lib/turnStart";
import {maximumHandSizeForPlayer} from "../../lib/rules/hand-limit";

export function selectionPlayer(
  match: MatchState | null | undefined,
  playerId?: string,
): PlayerState | null {
  if (!match?.players.length) return null;
  return match.players.find((candidate) => candidate.id === playerId)
    ?? match.players[0]
    ?? null;
}

export function selectableCharacterBakugan(
  match: MatchState | null | undefined,
  playerId?: string,
): readonly Bakugan[] {
  const player = selectionPlayer(match, playerId);
  if (!match || !player || match.phase !== "selection") return [];
  if (match.selected[player.id]) return [];

  const closed = player.bakugan.filter((bakugan) => !bakugan.open);
  return closed.length ? closed : player.bakugan;
}

export function characterSelectionCanConfirm(
  match: MatchState | null | undefined,
  playerId: string | undefined,
  bakuganId: string,
) {
  if (!bakuganId) return false;
  return selectableCharacterBakugan(match, playerId)
    .some((bakugan) => bakugan.id === bakuganId);
}

export function fusionSelectableCharacterBakugan(
  match: MatchState | null | undefined,
  playerId?: string,
): readonly Bakugan[] {
  const player = selectionPlayer(match, playerId);
  if (!match || !player || !canPlayInPriority(match, player.id)) return [];
  if (match.pendingChoice || match.pendingCoinFlip || match.pendingReroll) return [];
  return player.bakugan.filter((bakugan) => fusionActivationRequirements(match, player.id, bakugan.id).some((requirement) => requirement.legal));
}

export function activeBakuganId(
  match: MatchState | null | undefined,
  playerId?: string,
) {
  const player = selectionPlayer(match, playerId);
  return player ? match?.selected[player.id] ?? "" : "";
}

export function playerActionTooltip({
  match,
  playerId,
  selectedCharacterId,
  selectedHandCardId,
  now = Date.now(),
}: {
  match: MatchState | null | undefined;
  playerId?: string;
  selectedCharacterId?: string;
  selectedHandCardId?: string;
  now?: number;
}): string {
  const player = selectionPlayer(match, playerId);
  if (!match || !player) return "";

  if (playerCanDrawTurnCard(match, player.id, now)) {
    return "Draw your next card.";
  }

  if (canMakeEnergizeDecision(match, player.id)) {
    return selectedHandCardId
      ? "Energize the selected card."
      : "Select a card to Energize, or skip.";
  }

  if (match.phase === "selection" && !match.selected[player.id]) {
    const selected = player.bakugan.find((bakugan) => bakugan.id === selectedCharacterId);
    return selected
      ? `Press Select to confirm ${selected.name}.`
      : "Select a Character Card.";
  }

  if (playerCanSelectRollTarget(match, player.id)) {
    return match.phase === "reroll"
      ? "Select a BakuCore for the reroll."
      : "Select a BakuCore.";
  }

  if (playerCanConfirmRoll(match, player.id)) {
    return match.phase === "reroll"
      ? "Reroll target locked."
      : "Both targets locked.";
  }

  if (canPassPriority(match, player.id) && priorityWindow(match) === "batch-only") {
    return "Pass priority to resolve the Batch.";
  }
  if (canPlayInPriority(match, player.id)) {
    const fusionTarget = fusionSelectableCharacterBakugan(match, player.id)
      .find((bakugan) => bakugan.id === selectedCharacterId);
    if (fusionTarget) return `Press Fuse to activate ${fusionTarget.name}'s Fusion ability.`;
    return selectedHandCardId
      ? "Play the selected card, or choose another."
      : "Select a playable card, or pass.";
  }

  if(match.phase==="handLimit"&&match.priority===player.id){const amount=Math.max(0,player.hand.length-maximumHandSizeForPlayer(match,player.id));if(amount)return `Select ${amount} card${amount===1?"":"s"} to discard.`;}

  return "";
}
