import { GameState } from "./types";

export function nextRandom(state: GameState): number {
  // mulberry32 deterministic PRNG
  let t = (state.rngState += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  state.rngState = t >>> 0;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randInt(state: GameState, maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  return Math.floor(nextRandom(state) * maxExclusive);
}

export function shuffle<T>(state: GameState, items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(state, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function pickRandom<T>(state: GameState, items: T[]): T {
  return items[randInt(state, items.length)];
}

export function allocUid(state: GameState, prefix: string): string {
  const id = `${prefix}_${state.nextUid}`;
  state.nextUid += 1;
  return id;
}

export function addLog(
  state: GameState,
  category: GameState["log"][number]["category"],
  message: string,
  investigatorId?: string
): void {
  state.log.push({
    id: state.nextLogId++,
    round: state.round,
    phase: state.phase,
    category,
    message,
    investigatorId,
  });
}
