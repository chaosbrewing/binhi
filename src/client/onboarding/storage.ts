/**
 * BINHI-ONBOARD-001: tutorial progress in localStorage, per account: the key holds the signed-in
 * user's id (on BINHI Desktop, the local profile's id), so two accounts in one browser never share it.
 *
 * Every access is wrapped: storage that is missing, full, blocked or corrupt
 * never breaks the application. A failed write keeps the value in memory for
 * the rest of the session; a failed or invalid read is NOT_STARTED. Nothing
 * here touches the project database, the network or any other key.
 */
import { initialState, parseState, type OnboardingState } from "./state.js";

export const STATE_KEY_PREFIX = "binhi.onboarding.v1:";
/** Kill switch: "1" keeps every tutorial surface hidden (support, and tests that must not see it). */
export const DISABLE_KEY = "binhi.onboarding.disabled";
export const PREFS_KEY = "binhi.onboarding.prefs";

export interface Prefs {
  reduceTransparency: boolean;
}
export const DEFAULT_PREFS: Prefs = { reduceTransparency: false };

export function stateKey(userId: string): string {
  return `${STATE_KEY_PREFIX}${userId}`;
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export class OnboardingStorage {
  private memory = new Map<string, string>();
  /** Keys whose last write did not reach the backing store: their in-memory value is newer and wins until a write succeeds. */
  private unsaved = new Set<string>();

  constructor(private readonly backing: () => StorageLike | null = defaultBacking) {}

  private read(key: string): string | null {
    if (this.unsaved.has(key)) return this.memory.get(key) ?? null;
    try {
      const store = this.backing();
      if (store) return store.getItem(key);
    } catch {
      /* fall through to memory */
    }
    return this.memory.get(key) ?? null;
  }

  private write(key: string, value: string): void {
    this.memory.set(key, value);
    try {
      const store = this.backing();
      if (!store) {
        this.unsaved.add(key);
        return;
      }
      store.setItem(key, value);
      this.unsaved.delete(key);
    } catch {
      /* quota or disabled: the in-memory copy still serves this session, and reads prefer it */
      this.unsaved.add(key);
    }
  }

  isDisabled(): boolean {
    return this.read(DISABLE_KEY) === "1";
  }

  loadState(userId: string): OnboardingState {
    const raw = this.read(stateKey(userId));
    if (raw === null) return initialState();
    try {
      return parseState(JSON.parse(raw)) ?? initialState();
    } catch {
      return initialState();
    }
  }

  saveState(userId: string, state: OnboardingState): void {
    this.write(stateKey(userId), JSON.stringify(state));
  }

  loadPrefs(): Prefs {
    const raw = this.read(PREFS_KEY);
    if (raw === null) return { ...DEFAULT_PREFS };
    try {
      const o = JSON.parse(raw) as unknown;
      if (typeof o === "object" && o !== null && typeof (o as Record<string, unknown>).reduceTransparency === "boolean") return { reduceTransparency: (o as Prefs).reduceTransparency };
    } catch {
      /* fall through */
    }
    return { ...DEFAULT_PREFS };
  }

  savePrefs(prefs: Prefs): void {
    this.write(PREFS_KEY, JSON.stringify({ reduceTransparency: prefs.reduceTransparency }));
  }
}

function defaultBacking(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}
