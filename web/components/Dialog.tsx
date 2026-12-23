"use client";
import { useEffect, useRef } from "react";

/** A native modal: full screen on a phone with its buttons on top, where the keyboard can't cover them. */
export function Dialog({ title, heading = true, hint, close, action, children }: { title: string; heading?: boolean; hint?: React.ReactNode; close: () => void; action?: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }}>
      <div className="dialog-body">{heading && <h2 className="dialog-title">{title}</h2>}{children}</div>
      <footer><small>{hint}</small><button type="button" className="btn" onClick={close}>{action ? "Cancel" : "Done"}</button>{action}</footer>
    </dialog>
  );
}
