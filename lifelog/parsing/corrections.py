"""Recognise edits before sending a sentence to an entry parser."""

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from lifelog.parsing.rules import CLOCK, _Text, _times


@dataclass
class Correction:
    day: date
    target: str
    field: str
    value: str | int | float
    ambiguous_clock: bool = False


def correction(text: str, now: datetime, day: date) -> Correction | None:
    raw = text.strip(" .,").replace("’", "'")
    actual = re.match(r"^(?:actually|correction|sorry|i meant)\b[,: ]*", raw, re.I)
    words = raw[actual.end() :] if actual else raw
    if re.search(r"\byesterday\b", words, re.I):
        day = now.date() - timedelta(days=1)
    elif re.search(r"\btoday\b", words, re.I):
        day = now.date()
    words = re.sub(r"\b(?:yesterday|today)(?:'s)?\s*", "", words, flags=re.I).strip()

    def edit(target, field, value):
        return Correction(
            day, re.sub(r"^(?:the|my)\s+", "", target.strip(), flags=re.I).casefold(), field, value
        )

    if m := re.fullmatch(r"add (.+?) to (.+)", words, re.I):
        return edit(m[2], "people", m[1])
    if m := re.fullmatch(r"(.+?) was (with|at) (.+)", words, re.I):
        if m[2].lower() == "with":
            return edit(m[1], "people", m[3])
        if not m[3][0].isdigit():
            return edit(m[1], "place", m[3])
    if m := re.fullmatch(r"(?:move|reschedule) (.+?) to tomorrow", words, re.I):
        return edit(m[1], "day", (now.date() + timedelta(days=1)).isoformat())
    if actual and re.fullmatch(r"(?:it was |that was )?yesterday", raw[actual.end() :], re.I):
        return Correction(now.date(), "", "day", day.isoformat())
    if m := re.fullmatch(
        r"(.+?) (?:was|took|lasted) (\d+(?:\.\d+)?)\s*(km|minutes?|mins?|hours?)", words, re.I
    ):
        if m[3].lower() == "km":
            return edit(m[1], "distance_km", float(m[2]))
        return edit(m[1], "duration_min", round(float(m[2]) * (60 if m[3].lower().startswith("h") else 1)))
    if m := re.fullmatch(
        rf"(?:(?:i )?(?:got back|came home|returned)|i'm back|(.+?) (started|ended|finished|was)) at ({CLOCK})",
        words,
        re.I,
    ):
        if not m[1] and not actual:
            return None
        at = _times(_Text("at " + m[3], set()), day, now)[0]
        if at is not None:
            result = edit(
                m[1] or "@outing",
                "start_min" if (m[2] or "").lower() in ("started", "was") else "end_min",
                at,
            )
            result.ambiguous_clock = not m[6] and 1 <= int(m[4]) <= 12
            return result
    return None
