"use client";
import { useRef, type TouchEvent } from "react";

/** Horizontal gestures only. Leave screen edges to browser navigation. */
export function useSwipe(left: () => void, right: () => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart(e: TouchEvent) {
      const t = e.touches[0];
      start.current =
        e.touches.length === 1 &&
        t.clientX > 25 &&
        t.clientX < innerWidth - 25 &&
        !(e.target as Element).closest("input,select,textarea,.task-edit")
          ? { x: t.clientX, y: t.clientY }
          : null;
    },
    onTouchCancel() {
      start.current = null;
    },
    onTouchEnd(e: TouchEvent) {
      if (!start.current || e.touches.length) return;
      const t = e.changedTouches[0],
        dx = t.clientX - start.current.x,
        dy = t.clientY - start.current.y;
      start.current = null;
      if (Math.abs(dx) >= 70 && Math.abs(dx) > 2 * Math.abs(dy)) {
        e.stopPropagation();
        if (e.cancelable) e.preventDefault();
        if (dx < 0) left();
        else right();
      }
    },
  };
}
