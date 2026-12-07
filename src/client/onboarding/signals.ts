/**
 * BINHI-ONBOARD-001: how the tutorial observes application state.
 *
 * Emit-only and synchronous: the components that publish here never change
 * their own behaviour because of it. No network, no persistence, and no project
 * content: only counts, ids, a save state and a numeric fingerprint per layer
 * (kept in memory, never stored or sent).
 */
export type SaveState = "saved" | "unsaved" | "saving" | "conflict" | "error";

export interface EditorSnapshot {
  projectId: string | null;
  /** The design for `projectId` is open and its document is available. */
  loaded: boolean;
  layerCount: number;
  selectedId: string | null;
  /** layer id -> FNV-1a hash of that layer's properties; lets a step see that a property changed without keeping the value. */
  layerHashes: Record<string, number>;
  saveState: SaveState | null;
  /** The editor's own error message, shown to the person already; used to word recovery help. */
  error: string | null;
}

export const EMPTY_EDITOR: EditorSnapshot = { projectId: null, loaded: false, layerCount: 0, selectedId: null, layerHashes: {}, saveState: null, error: null };

export interface DesignCreatedEvent { n: number; projectId: string }
export interface DesignCreateFailedEvent { n: number; message: string }
export interface ExportRenderedEvent { n: number; projectId: string | null; mime: string; bytes: number }
export interface ExportSavedEvent { n: number; projectId: string | null; mime: string; status: "ok" | "cancelled" | "error"; message?: string }

export interface SignalState {
  editor: EditorSnapshot;
  /** Increases with every event, so a step can accept only events newer than the moment it began. */
  seq: number;
  designCreated: DesignCreatedEvent | null;
  createFailed: DesignCreateFailedEvent | null;
  exportRendered: ExportRenderedEvent | null;
  exportSaved: ExportSavedEvent | null;
}

type Listener = () => void;

export function hashText(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function hashLayers(layers: readonly { id: string }[] | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const layer of layers ?? []) out[layer.id] = hashText(JSON.stringify(layer));
  return out;
}

class Signals {
  private state: SignalState = { editor: EMPTY_EDITOR, seq: 0, designCreated: null, createFailed: null, exportRendered: null, exportSaved: null };
  private listeners = new Set<Listener>();

  /** Arrow properties: these are handed to useSyncExternalStore unbound. */
  get = (): SignalState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(next: SignalState): void {
    this.state = next;
    for (const l of [...this.listeners]) {
      try {
        l();
      } catch (e) {
        console.warn("BINHI tutorial: a listener failed and was ignored.", e instanceof Error ? e.message : String(e));
      }
    }
  }

  publishEditor(snapshot: EditorSnapshot): void {
    this.set({ ...this.state, editor: snapshot });
  }

  designCreated(projectId: string): void {
    const n = this.state.seq + 1;
    this.set({ ...this.state, seq: n, designCreated: { n, projectId } });
  }

  designCreateFailed(message: string): void {
    const n = this.state.seq + 1;
    this.set({ ...this.state, seq: n, createFailed: { n, message: message.slice(0, 200) } });
  }

  exportRendered(payload: Omit<ExportRenderedEvent, "n">): void {
    const n = this.state.seq + 1;
    this.set({ ...this.state, seq: n, exportRendered: { n, ...payload } });
  }

  exportSaved(payload: Omit<ExportSavedEvent, "n">): void {
    const n = this.state.seq + 1;
    this.set({ ...this.state, seq: n, exportSaved: { n, ...payload } });
  }
}

/** The one shared instance. Publishing is always safe, even when no tutorial is mounted. */
export const signals = new Signals();

/** Used by tests that need a fresh instance. */
export function createSignals(): Signals {
  return new Signals();
}
export type { Signals };
