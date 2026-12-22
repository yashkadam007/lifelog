"""Pure arithmetic on minutes since midnight: what is covered, what is empty, who shares an hour."""

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass

DAY = 24 * 60


@dataclass(frozen=True)
class Span:
    start: int
    end: int
    key: str = ""

    def clipped(self, start: int, end: int) -> "Span | None":
        low, high = max(self.start, start), min(self.end, end)
        return Span(low, high, self.key) if high > low else None


def merged(spans: Iterable[Span]) -> list[Span]:
    """Join overlapping or touching spans, so an hour with two activities is one hour."""
    result: list[Span] = []
    for span in sorted(spans, key=lambda s: (s.start, s.end)):
        if result and span.start <= result[-1].end:
            result[-1] = Span(result[-1].start, max(result[-1].end, span.end))
        else:
            result.append(Span(span.start, span.end))
    return result


def covered(spans: Iterable[Span]) -> int:
    return sum(s.end - s.start for s in merged(spans))


def gaps(spans: Iterable[Span], *, start: int, end: int, minimum: int = 45) -> list[Span]:
    """Empty stretches of at least `minimum` minutes between `start` and `end`."""
    result, cursor = [], start
    for span in merged(spans):
        if span.start - cursor >= minimum and cursor < end:
            result.append(Span(cursor, min(span.start, end)))
        cursor = max(cursor, span.end)
    if end - cursor >= minimum:
        result.append(Span(cursor, end))
    return [g for g in result if g.end - g.start >= minimum]


def split_by_key(spans: Iterable[Span]) -> dict[str, float]:
    """Minutes per key, with overlapping activities sharing the time equally."""
    spans = list(spans)
    totals: dict[str, float] = defaultdict(float)
    edges = sorted({edge for s in spans for edge in (s.start, s.end)})
    for low, high in zip(edges, edges[1:], strict=False):
        active = [s.key for s in spans if s.start <= low and s.end >= high]
        for key in active:
            totals[key] += (high - low) / len(active)
    return dict(totals)


def full_by_key(spans: Iterable[Span]) -> dict[str, float]:
    """Minutes per key, with every activity keeping its whole time."""
    groups: dict[str, list[Span]] = defaultdict(list)
    for span in spans:
        groups[span.key].append(span)
    return {key: float(covered(group)) for key, group in groups.items()}


def within_hours(spans: Iterable[Span], start: int, end: int) -> int:
    """Minutes covered between two clock times, on whichever days the spans fall."""
    total = 0
    for span in merged(spans):
        for day in range(span.start // DAY, span.end // DAY + 1):
            if part := span.clipped(day * DAY + start, day * DAY + end):
                total += part.end - part.start
    return total
