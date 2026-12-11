export async function readJsonResponse(response: Response, fallbackMessage: string) {
  const body = await response.text();
  if (!body.trim()) {
    throw new Error(`${fallbackMessage} (HTTP ${response.status}).`);
  }
  try {
    return JSON.parse(body) as Record<string, unknown>;
  } catch {
    throw new Error(`${fallbackMessage} (HTTP ${response.status}).`);
  }
}

/** Narrow untrusted JSON without pretending an arbitrary payload matches a server contract. */
export function jsonObject(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function jsonErrorMessage(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value : fallback;
}
