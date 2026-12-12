/** A 100-bit recovery secret, grouped for easier transcription. */
export function generateRecoveryCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  const characters = Array.from(bytes, (byte) => alphabet[byte % alphabet.length]);
  return Array.from({ length: 5 }, (_, index) => characters.slice(index * 4, index * 4 + 4).join("")).join("-");
}

/** Accept pasted, lower-case and ungrouped recovery codes without changing their secret. */
export function normalizeRecoveryCode(value: unknown) {
  const text = typeof value === "string" ? value.trim().toUpperCase() : "";
  const compact = text.replace(/[\s-]/g, "");
  return /^[A-Z2-9]{20}$/.test(compact)
    ? compact.match(/.{4}/g)!.join("-")
    : text;
}
export function validRecoveryCode(value: string) {
  return /^[A-Z2-9]{4}(?:-[A-Z2-9]{4}){4}$/.test(normalizeRecoveryCode(value));
}
