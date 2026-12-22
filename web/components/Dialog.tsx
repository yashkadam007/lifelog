"use client";
import { useEffect, useRef } from "react";

/** A native modal: full screen on a phone, centred on a desktop. Escape and Cancel both ask to close. */
export function Dialog({ title, close, action, children }: { title: string; close: () => void; action: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }}>
      <header><button type="button" className="cancel" onClick={close}>Cancel</button><strong>{title}</strong>{action}</header>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
