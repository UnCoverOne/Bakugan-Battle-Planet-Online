export const SIMULATION_RUN_LIMIT = 12;
export const SIMULATION_COMMAND_LIMIT = 600;
export type SimulationOptions = { seed: string; runs: number; maxCommands: number };
export type SimulationOutcome = "A" | "B" | "other-result" | "stalled" | "decision-failed" | "illegal-command" | "engine-fault" | "command-limit";
export type SimulationRun = {
  seed: string;
  outcome: SimulationOutcome;
  commands: number;
  turns: number;
  logicalMs: number;
  durationMs: number;
  phase: string;
  detail?: string;
};
export function validateSimulationOptions(input: SimulationOptions): SimulationOptions {
  if (!input || typeof input.seed !== "string" || !/^[a-zA-Z0-9._:-]{1,100}$/.test(input.seed)) {
    throw Error("Enter a seed of 1–100 letters, numbers, dots, colons, hyphens or underscores.");
  }
  if (!Number.isInteger(input.runs) || input.runs < 1 || input.runs > SIMULATION_RUN_LIMIT
    || !Number.isInteger(input.maxCommands) || input.maxCommands < 1 || input.maxCommands > SIMULATION_COMMAND_LIMIT) {
    throw Error("Choose up to 12 runs and 600 commands per run.");
  }
  return { seed: input.seed, runs: input.runs, maxCommands: input.maxCommands };
}
