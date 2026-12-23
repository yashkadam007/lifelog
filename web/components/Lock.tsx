"use client";
import { useState } from "react";
import { api } from "@/lib/api";

export function Lock({ opened }: { opened: () => void }) {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  return <form className="lock" onSubmit={async (e) => {
    e.preventDefault();
    try { await api("/unlock", "POST", { passcode }); opened(); } catch (x) { setError((x as Error).message); setPasscode(""); }
  }}>
    <h1>Life Log</h1>
    <input aria-label="Passcode" type="password" autoFocus autoComplete="current-password" maxLength={64} value={passcode} placeholder="Passcode" onChange={(e) => setPasscode(e.target.value)} />
    {error && <p className="notice" role="alert">{error}</p>}
    <button className="btn solid" disabled={!passcode}>Unlock</button>
  </form>;
}
