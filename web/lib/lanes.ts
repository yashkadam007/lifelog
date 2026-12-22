/** Side-by-side columns for things that overlap: each item gets a lane and its group's lane count. */
export function lanes<T>(items: T[], start: (item: T) => number, end: (item: T) => number) {
  const sorted = [...items].sort((a, b) => start(a) - start(b) || end(b) - end(a));
  const placed: { item: T; lane: number; of: number }[] = [];
  let group: typeof placed = [], free: number[] = [], groupEnd = -Infinity;
  const close = () => { for (const p of group) p.of = free.length; placed.push(...group); group = []; free = []; };
  for (const item of sorted) {
    if (start(item) >= groupEnd) { close(); groupEnd = -Infinity; }
    let lane = free.findIndex((until) => until <= start(item));
    if (lane < 0) lane = free.length;
    free[lane] = end(item);
    groupEnd = Math.max(groupEnd, end(item));
    group.push({ item, lane, of: 1 });
  }
  close();
  return placed;
}
