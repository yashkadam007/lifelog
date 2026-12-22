import json
import socketserver
import tempfile
import threading
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

import pytest

from lifelog.errors import Unavailable
from lifelog.parsing.claude import ClaudeParser

NOW = datetime(2026, 11, 9, 17, 0)


@contextmanager
def bridge(reply, seen=None):
    class Handler(socketserver.StreamRequestHandler):
        def handle(self):
            request = json.loads(self.rfile.readline())
            if seen is not None:
                seen.append(request)
            self.wfile.write(json.dumps(reply).encode() + b"\n")

    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "s"
        with socketserver.UnixStreamServer(str(path), Handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            yield ClaudeParser(path, timeout=3)
            server.shutdown()


def test_reads_an_answer():
    seen = []
    item = {"title": "Dinner", "category": "food", "day": "2026-11-08", "start": "23:00", "end": "00:40",
            "duration_min": 100, "people": ["Sam"], "place": None, "guessed": ["start", "category", "nonsense"]}  # fmt: skip
    with bridge({"entries": [item]}, seen) as parser:
        entry = parser.parse("dinner", now=NOW, day=NOW.date()).entries[0]
    assert (entry.start_min, entry.end_min, entry.duration_min, entry.status) == (
        1380,
        1480,
        None,
        "happened",
    )
    assert entry.guessed == ["category", "time"]
    categories = seen[0].pop("categories")
    assert categories[1][:2] == ["food", "Food & drink"]
    assert seen == [{"text": "dinner", "now": "2026-11-09T17:00", "weekday": "Monday", "day": "2026-11-09"}]


def test_reads_todos_and_things_in_progress():
    going = {"title": "Going out", "day": "2026-11-09", "ongoing": True}
    todos = [{"title": "Change bike oil", "day": "2026-11-15"}, {"title": "Old", "day": "2026-11-01"}]
    with bridge({"entries": [going, {**going, "end": "16:00", "start": "15:00"}], "todos": todos}) as parser:
        draft = parser.parse("x", now=NOW, day=NOW.date())
    assert [(e.status, e.start_min, e.guessed) for e in draft.entries] == [
        ("ongoing", 1020, ["time"]),
        ("happened", 900, []),
    ]
    assert [(t.title, str(t.day)) for t in draft.tasks] == [
        ("Change bike oil", "2026-11-15"),
        ("Old", "None"),
    ]


@pytest.mark.parametrize(
    "reply",
    [{}, {"error": "login expired"}, {"entries": "no"}, {"entries": [{"title": ""}]},
     {"entries": [{"title": "x", "day": "2026-11-09", "start": "99:99"}]}],
)  # fmt: skip
def test_a_bad_answer_is_unavailable(reply):
    with bridge(reply) as parser, pytest.raises(Unavailable):
        parser.parse("x", now=NOW, day=NOW.date())


def test_no_bridge():
    with pytest.raises(Unavailable):
        ClaudeParser(Path("/nonexistent")).parse("x", now=NOW, day=NOW.date())
