/** The surface is scoped by its provider; independent owners never stack scrims. */
export const FOCUS_OPACITY = {none: 0, subtle: .30, standard: .72, strong: .85} as const;
export type GameplayFocusLevel = keyof typeof FOCUS_OPACITY;
export const FOCUS_FADE_IN_MS = 150;
export const FOCUS_FADE_OUT_MS = 200;

export class GameplayFocusLeases {
  private readonly leases = new Map<symbol, {owner: string; level: GameplayFocusLevel}>();
  constructor(private readonly onChange: (opacity: number) => void) {}
  get opacity() {
    return Math.max(0, ...Array.from(this.leases.values(), lease => FOCUS_OPACITY[lease.level]));
  }
  acquire(owner: string, level: GameplayFocusLevel) {
    const token = Symbol(owner);
    const before = this.opacity;
    this.leases.set(token, {owner, level});
    if (before !== this.opacity) this.onChange(this.opacity);
    return () => {
      const previous = this.opacity;
      if (this.leases.delete(token) && previous !== this.opacity) this.onChange(this.opacity);
    };
  }
  clear() {
    const before = this.opacity;
    this.leases.clear();
    if (before) this.onChange(0);
  }
}
