"use client";
import { useSyncExternalStore } from "react";

const query = "(max-width: 760px)";
const watch = (tell: () => void) => { const media = matchMedia(query); media.addEventListener("change", tell); return () => media.removeEventListener("change", tell); };
/** The same width as the phone layout in style.css, for the few things that are drawn differently. */
export const usePhone = () => useSyncExternalStore(watch, () => matchMedia(query).matches, () => false);
