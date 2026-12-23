"use client";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { REST } from "@/components/Shell";
import { Head } from "@/components/Views";

export default function More() {
  return <><Head title="More" />
    <nav className="more" aria-label="More">{REST.map((l) => <Link key={l.href} className="li" href={l.href}><Icon name={l.icon} size={22} /><span><strong>{l.label}</strong><small>{l.hint}</small></span><Icon name="forward" size={16} /></Link>)}</nav>
  </>;
}
