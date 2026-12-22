"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** Fired when the server asks for the passcode. */
export const lockedEvent = "lifelog:locked";

export async function api<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(`/api${path}`, {
      method, signal, cache: "no-store",
      headers: method === "GET" ? {} : { "X-Lifelog": "1", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new Error("Can't reach your log. Check Tailscale, then try again.");
  }
  if (reply.status === 204) return undefined as T;
  const data = await reply.json().catch(() => null);
  if (reply.status === 401) window.dispatchEvent(new Event(lockedEvent));
  if (!reply.ok) throw new Error(data?.error ?? "That didn't work. Try again.");
  return data as T;
}

const changed = "lifelog:changed";
/** Tell every open view that the log changed. */
export const announceChange = () => window.dispatchEvent(new Event(changed));

/** Load a path, and load it again whenever the log changes or the app comes back into view. */
export function useApi<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string }>({ path });
  const latest = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const turn = ++latest.current;
    try {
      const data = await api<T>(path);
      if (turn === latest.current) setState({ path, data });
    } catch (error) {
      if (turn === latest.current) setState((old) => ({ path, data: old.path === path ? old.data : undefined, error: (error as Error).message }));
    }
  }, [path]);
  useEffect(() => {
    load();
    const visible = () => document.visibilityState === "visible" && load();
    window.addEventListener(changed, load);
    document.addEventListener("visibilitychange", visible);
    return () => { window.removeEventListener(changed, load); document.removeEventListener("visibilitychange", visible); };
  }, [load]);
  return { data: state.path === path ? state.data : undefined, error: state.path === path ? state.error : undefined };
}
