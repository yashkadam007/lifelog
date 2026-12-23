"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { announceChange, api, lockedEvent, useApi } from "@/lib/api";
import { selectedDay } from "@/lib/time";
import type { AppStatus, Entry,EntryValues } from "@/lib/types";
import { Icon, type IconName } from "./Icon";
import { Lock } from "./Lock";
import { QuickAdd, type Backup } from "./QuickAdd";

interface Toast {
  text: string;
  undo?: () => void | Promise<void>;
}
/** Where quick add begins: on a day, with some words typed, or bringing something in progress to an end. */
export interface Start {
  template?:EntryValues;
  day?: string;
  text?: string;
  finish?: Entry;
}
export const draftKey = "lifelog.draft";
interface ShellActions {
  log: (start?: Start) => void;
  toast: (toast: Toast) => void;
  status?: AppStatus;
  /** The name of a category. */
  kind: (key: string) => string;
}
const Actions = createContext<ShellActions>({ log: () => {}, toast: () => {}, kind: (key) => key });
export const useShell = () => useContext(Actions);

export const LINKS: { href: string; label: string; icon: IconName; also: string[]; hint?: string }[] = [
  { href: "/", label: "Today", icon: "today", also: ["/entry/"] },
  { href: "/week/", label: "Calendar", icon: "calendar", also: ["/month/"] },
  { href: "/todo/", label: "To-do", icon: "todo", also: [] },
  { href: "/search/", label: "Search", icon: "search", also: [] },
  // A phone has room for four. The rest are behind More.
  { href: "/chapters/", label: "Chapters", icon: "chapters", also: ["/chapter/"], hint: "Trips, home visits, projects and habits" },
  { href: "/year/", label: "Year", icon: "year", also: [], hint: "Totals and where your time went" },
  { href: "/people/", label: "People", icon: "people", also: ["/person/"], hint: "Who you spend time with" },
  { href: "/atlas/", label: "Atlas", icon: "atlas", also: ["/place/"], hint: "Places you’ve been and what you ate" },
  { href: "/settings/", label: "Settings", icon: "settings", also: [], hint: "Categories, totals, data and privacy" },
];
export const ON_A_PHONE = 4;
const IDLE = 15 * 60_000; // the server forgets a device after this long too

/** Categories choose from the colours in style.css. Keys are plain slugs made by the server. */
const categoryStyles = (status?: AppStatus) =>
  status?.categories
    .map(({ key, colour }) => `.c-${key}{--bg:var(--${colour}-bg);--fg:var(--${colour}-fg);--bar:var(--${colour}-bar)}`)
    .join("");

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [adding, setAdding] = useState<Start | null>(null);
  const [backup, setBackup] = useState<Backup>();
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((next: Toast) => {
    clearTimeout(timer.current);
    setToast(next);
    timer.current = setTimeout(() => setToast(null), 7000);
  }, []);
  const { data: status } = useApi<AppStatus>("/status");
  const [locked, setLocked] = useState(false);
  const actions = useMemo(
    () => ({
      log: (start: Start = {}) => setAdding({ day: selectedDay(), ...start }),
      toast: say,
      status,
      kind: (key: string) => status?.categories.find((c) => c.key === key)?.name ?? key,
    }),
    [say, status],
  );

  useEffect(() => {
    if (locked) return;
    let last = Date.now(),
      idle: ReturnType<typeof setTimeout>;
    const lock = () => {
      setAdding(null);
      setBackup(undefined);
      setToast(null);
      setLocked(true);
    };
    const check = () => {
      clearTimeout(idle);
      const left = last + IDLE - Date.now();
      if (left > 0) idle = setTimeout(check, left);
      else {
        lock();
        void api("/lock", "POST").catch(() => {});
      }
    };
    const active = () => {
      if (Date.now() - last >= IDLE) check();
      else last = Date.now();
    };
    const events = ["pointerdown", "pointermove", "keydown", "input", "wheel", "touchstart"];
    window.addEventListener(lockedEvent, lock);
    if (status?.locked) {
      check();
      events.forEach((name) => window.addEventListener(name, active, true));
      document.addEventListener("visibilitychange", check);
      window.addEventListener("pageshow", check);
    }
    return () => {
      clearTimeout(idle);
      events.forEach((name) => window.removeEventListener(name, active, true));
      window.removeEventListener(lockedEvent, lock);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [status?.locked, locked]);

  useEffect(() => {
    const key = sessionStorage.getItem(draftKey);
    if (locked || !status || !key || adding) return;
    const stop = new AbortController();
    api<string | null>(`/draft-backup/${key}`, "GET", undefined, stop.signal)
      .then((raw) => {
        if (!raw || stop.signal.aborted || sessionStorage.getItem(draftKey) !== key) return;
        const saved: Backup = JSON.parse(raw);
        setBackup(saved);
        setAdding(saved.start);
      })
      .catch(() => {});
    return () => stop.abort();
  }, [locked, !!status, adding]);

  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if (!locked && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setAdding((now) => now ?? { day: selectedDay() });
      }
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, [locked]);

  if (locked)
    return (
      <Lock
        opened={() => {
          setLocked(false);
          announceChange();
        }}
      />
    );

  return (
    <Actions.Provider value={actions}>
      <style>{categoryStyles(status)}</style>
      <div hidden={locked}>
        <div className="shell">
          <nav className="nav" aria-label="Main">
            <div className="wordmark">Life Log</div>
            {LINKS.map((link, i) => {
              const here = path === link.href || link.also.includes(path);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`${here ? "here" : ""} ${i < ON_A_PHONE ? "" : "extra"}`}
                  aria-current={here ? "page" : undefined}
                >
                  <Icon name={link.icon} />
                  {link.label}
                </Link>
              );
            })}
            <Link
              href="/more/"
              className={`more ${path === "/more/" || LINKS.slice(ON_A_PHONE).some((l) => l.href === path || l.also.includes(path)) ? "here" : ""}`}
            >
              <Icon name="more" />
              More
            </Link>
          </nav>
          <main>
            <Suspense fallback={null}>{children}</Suspense>
          </main>
          <button className="log-bar" onClick={() => actions.log()}>
            What did you do? “gym 6 to 8”
            <span>
              <Icon name="plus" />
            </span>
          </button>
          {toast && (
            <div className="toast" role="status">
              <span>{toast.text}</span>
              {toast.undo && (
                <button
                  onClick={async () => {
                    setToast(null);
                    try {
                      await toast.undo?.();
                    } catch (error) {
                      say({ text: (error as Error).message });
                    }
                  }}
                >
                  Undo
                </button>
              )}
            </div>
          )}
        </div>
        {adding && (
          <QuickAdd
            start={adding}
            backup={backup}
            close={() => {
              setAdding(null);
              setBackup(undefined);
            }}
          />
        )}
      </div>
    </Actions.Provider>
  );
}
