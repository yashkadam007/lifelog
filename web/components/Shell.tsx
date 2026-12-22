"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Icon, type IconName } from "./Icon";
import { QuickAdd } from "./QuickAdd";

interface Toast { text: string; undo?: () => void | Promise<void> }
interface ShellActions {
  /** Open quick add, optionally on a day or with a time already filled in. */
  log: (start?: { day?: string; text?: string }) => void;
  toast: (toast: Toast) => void;
}
const Actions = createContext<ShellActions>({ log: () => {}, toast: () => {} });
export const useShell = () => useContext(Actions);

const LINKS: { href: string; label: string; icon: IconName; also: string[] }[] = [
  { href: "/", label: "Today", icon: "today", also: ["/entry/"] },
  { href: "/week/", label: "Calendar", icon: "calendar", also: ["/month/"] },
  { href: "/chapters/", label: "Chapters", icon: "chapters", also: ["/chapter/"] },
  { href: "/settings/", label: "Settings", icon: "settings", also: [] },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [adding, setAdding] = useState<{ day?: string; text?: string } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((next: Toast) => {
    clearTimeout(timer.current);
    setToast(next);
    timer.current = setTimeout(() => setToast(null), 7000);
  }, []);
  const actions = useMemo(() => ({ log: (start = {}) => setAdding(start), toast: say }), [say]);

  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setAdding((now) => now ?? {}); }
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);

  return (
    <Actions.Provider value={actions}>
      <div className="shell">
        <nav className="nav" aria-label="Main">
          <div className="wordmark">Life Log</div>
          {LINKS.map((link) => {
            const here = path === link.href || link.also.includes(path);
            return <Link key={link.href} href={link.href} className={here ? "here" : ""} aria-current={here ? "page" : undefined}><Icon name={link.icon} />{link.label}</Link>;
          })}
        </nav>
        <main><Suspense fallback={null}>{children}</Suspense></main>
        <button className="log-bar" onClick={() => setAdding({})}>What did you do? “gym 6 to 8”<span><Icon name="plus" /></span></button>
        {toast && (
          <div className="toast" role="status">
            <span>{toast.text}</span>
            {toast.undo && <button onClick={async () => { setToast(null); try { await toast.undo?.(); } catch (error) { say({ text: (error as Error).message }); } }}>Undo</button>}
          </div>
        )}
      </div>
      {adding && <QuickAdd start={adding} close={() => setAdding(null)} />}
    </Actions.Provider>
  );
}
