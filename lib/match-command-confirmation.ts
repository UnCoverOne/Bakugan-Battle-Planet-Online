/**
 * A command may be released only after the authoritative state confirms that
 * particular command, or after a successful receipt and a state at least as
 * recent as the receipt. An unrelated opponent update is not confirmation.
 */
export function confirmsCommandPublication(
  pending: { commandId: string; matchId: string; expectedVersion: number },
  publication: { commandId?: string; matchId?: string; version?: number },
): boolean {
  return publication.commandId === pending.commandId
    && publication.matchId === pending.matchId
    && Number.isSafeInteger(publication.version)
    && (publication.version ?? -1) > pending.expectedVersion;
}

export function confirmsAcknowledgedState(
  pending: { matchId: string; expectedVersion: number },
  acknowledgedVersion: number | undefined,
  state: { id: string; version: number } | null,
): boolean {
  return Boolean(state && state.id === pending.matchId
    && Number.isSafeInteger(acknowledgedVersion)
    && (acknowledgedVersion ?? -1) > pending.expectedVersion
    && state.version >= (acknowledgedVersion ?? Infinity));
}
