export type ReplayTestReference = {
  id: string;
  storage: "local" | "server";
  before: number;
  after: number;
  command: string;
};

export function validateReplayTestReference(value: unknown): ReplayTestReference {
  const ref = value as Partial<ReplayTestReference> | null;
  if (!ref || typeof ref.id !== "string" || !/^[\w.:-]{1,160}$/.test(ref.id)
    || (ref.storage !== "local" && ref.storage !== "server")
    || !Number.isSafeInteger(ref.before) || ref.before! < 1 || !Number.isSafeInteger(ref.after) || ref.after! <= ref.before!
    || typeof ref.command !== "string" || !/^[A-Z_]{1,48}$/.test(ref.command) || ref.command === "CREATE_MATCH") {
    throw Error("The replay needs a recorded command after the selected position.");
  }
  return { id: ref.id, storage: ref.storage, before: ref.before!, after: ref.after!, command: ref.command };
}

