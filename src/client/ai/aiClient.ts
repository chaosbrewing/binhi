import { useCallback, useEffect, useState } from "react";
import { api, type AiStatus } from "../api.js";
import { useAuth } from "../auth/AuthContext.js";

/**
 * What the Home prompt box and the AI page need from AI drafting (Task 5). The
 * desktop asks its main process through a bridge; the web asks the server over
 * HTTP. This is the web implementation; the desktop files are not touched.
 */
export interface AiClient {
  /** The account's AI status; disabled when the feature is off, signed out or the server cannot say. */
  status(): Promise<AiStatus>;
  /** One draft. Resolves with the new project, or rejects with an `ApiError` holding a plain message. */
  draft(sentence: string, signal: AbortSignal): Promise<{ projectId: string; remaining: number }>;
}

export const DISABLED: AiStatus = { enabled: false, plan: "legacy", used: 0, limit: 0 };

export const webAiClient: AiClient = {
  async status() {
    try {
      const s = await api.aiStatus();
      return s && typeof s.enabled === "boolean" ? s : DISABLED;
    } catch {
      // Signed out (401), an older server without the route (404), or offline: all mean "not offered", quietly.
      return DISABLED;
    }
  },
  draft(sentence, signal) {
    return api.aiDraft(sentence, signal);
  },
};

/** Shared by the shell, Home and the AI page, so one page load asks the server once per account. */
let cached: { userId: string; promise: Promise<AiStatus> } | null = null;
const listeners = new Set<(s: AiStatus) => void>();

function load(userId: string, fresh = false): Promise<AiStatus> {
  if (!cached || cached.userId !== userId || fresh) {
    const promise = webAiClient.status();
    cached = { userId, promise };
    void promise.then((s) => {
      if (cached?.promise === promise) listeners.forEach((l) => l(s));
    });
  }
  return cached.promise;
}

/** The current account's AI status, or null while it loads. `refresh` asks the server again (after a draft). */
export function useAiStatus(): { status: AiStatus | null; refresh: () => void } {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [status, setStatus] = useState<AiStatus | null>(null);
  useEffect(() => {
    if (!userId) {
      setStatus(DISABLED);
      return;
    }
    let active = true;
    const listen = (s: AiStatus) => active && setStatus(s);
    listeners.add(listen);
    void load(userId).then(listen);
    return () => {
      active = false;
      listeners.delete(listen);
    };
  }, [userId]);
  const refresh = useCallback(() => {
    if (userId) void load(userId, true);
  }, [userId]);
  return { status, refresh };
}
