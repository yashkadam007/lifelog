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
    assert seen == [{"text": "dinner", "now": "2026-11-09T17:00", "weekday": "Monday", "day": "2026-11-09"}]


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
