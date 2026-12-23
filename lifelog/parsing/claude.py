"""Quick add through Claude, by way of the bridge process that holds the API key (deploy/claude_bridge.py).

Only the typed sentence, the date and time, and the category names leave this machine. Known people and
places are matched locally afterwards.
"""

import json
import re
import socket
from datetime import date, datetime
from pathlib import Path

from pydantic import ValidationError

from lifelog.errors import Unavailable
from lifelog.parsing.draft import Draft, DraftEntry, DraftTask
from lifelog.parsing.rules import RulesParser
from lifelog.vocabulary import BUILT_IN, CategoryWords, Status

FIELDS = {"title", "category", "activity", "day", "part_of_day", "distance_km", "place", "people", "foods"}


class ClaudeParser:
    def __init__(self, bridge: Path, *, timeout: float = 45):
        self._bridge, self._timeout = bridge, timeout

    def parse(self, text: str, *, now: datetime, day: date, known: list[CategoryWords] = BUILT_IN) -> Draft:
        local = RulesParser().parse(text, now=now, day=day, known=known)
        if local.finish_min is not None or any(t.reminder_day or t.repeat for t in local.tasks):
            return local
        request = {
            "text": text,
            "now": now.isoformat(timespec="minutes"),
            "weekday": f"{now:%A}",
            "day": day.isoformat(),
            "categories": [list(c) for c in known],
        }
        reply = self._ask(request)
        try:
            return Draft(
                entries=[_entry(item, now) for item in reply["entries"][:10]],
                tasks=[_task(item, now.date()) for item in reply.get("todos", [])[:10]],
                finished=bool(reply.get("finished")),
            )
        except (ValidationError, KeyError, TypeError, ValueError, AttributeError) as error:
            raise Unavailable("Claude's answer didn't make sense.") from error

    def _ask(self, request: dict) -> dict:
        try:
            with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as connection:
                connection.settimeout(self._timeout)
                connection.connect(str(self._bridge))
                connection.sendall(json.dumps(request).encode() + b"\n")
                with connection.makefile("rb") as stream:
                    reply = json.loads(stream.readline(200_000) or b"{}")
        except (OSError, ValueError) as error:
            raise Unavailable("Claude can't be reached right now.") from error
        if "entries" not in reply:
            raise Unavailable(str(reply.get("error") or "Claude didn't answer.")[:200])
        return reply


def _minutes(clock: str | None) -> int | None:
    if not clock:
        return None
    match = re.fullmatch(r"(\d{1,2}):(\d{2})", clock)
    if not match or int(match[1]) > 24 or int(match[2]) > 59:
        raise ValueError(clock)
    return int(match[1]) % 24 * 60 + int(match[2])


def _task(item: dict, today: date) -> DraftTask:
    task = DraftTask(title=item["title"], day=item.get("day"))
    if task.day and task.day < today:
        task.day = None
    return task


def _entry(item: dict, now: datetime) -> DraftEntry:
    start, end, duration = _minutes(item.get("start")), _minutes(item.get("end")), item.get("duration_min")
    if start is None:
        end = None
    elif end is not None:
        end, duration = end if end > start else end + 1440, None
    elif duration:
        end, duration = start + duration, None
    values = {k: v for k, v in item.items() if k in FIELDS and v is not None}
    entry = DraftEntry(**values, start_min=start, end_min=end, duration_min=duration or None)
    if start is not None:
        entry.part_of_day = None
    if entry.day > now.date() or (
        entry.day == now.date() and start is not None and start > now.hour * 60 + now.minute
    ):
        entry.status = Status.PLANNED
    elif item.get("ongoing") and entry.day == now.date() and end is None and not duration:
        entry.status, entry.part_of_day = Status.ONGOING, None
        if start is None:
            entry.start_min = now.hour * 60 + now.minute
            item = {**item, "guessed": [*(item.get("guessed") or []), "start"]}
    names = {"start": "time", "end": "time", "duration_min": "time"}
    guessed = {names.get(g, g) for g in item.get("guessed") or []} & (FIELDS | {"time"})
    entry.guessed = sorted(guessed)
    return entry
