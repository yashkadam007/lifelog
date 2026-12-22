"use client";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { LINKS, ON_A_PHONE } from "@/components/Shell";

export default function More() {
  return <>
    <header className="head"><div><h1>More</h1></div></header>
    <nav className="panel list more-list" aria-label="More">{LINKS.slice(ON_A_PHONE).map((l) => <Link key={l.href} href={l.href}><Icon name={l.icon} size={22} /><div><strong>{l.label}</strong><small>{l.hint}</small></div><Icon name="forward" /></Link>)}</nav>
  </>;
}
