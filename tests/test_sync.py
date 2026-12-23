import json
import socketserver
import tempfile
import threading
from http.server import BaseHTTPRequestHandler
from pathlib import Path

import pytest

from lifelog.db.session import unit_of_work
from lifelog.errors import Unavailable
from lifelog.services import sync
from lifelog.sources.fitlog import FitlogSource, Result, read_workout

RUN = {
    "id": "apple:1",
    "date": "2026-11-08",
    "time": "06:30",
    "kind": "run",
    "title": "Treadmill",
    "km": 8.2,
    "minutes": 50.4,
    "hr": 151,
}
GYM = {"id": "hevy:1", "date": "2026-11-07", "time": "18:05", "kind": "gym", "title": "Push", "minutes": 62,
       "sets": [{"exercise": "Bench", "kg": 40, "reps": 8}, {"exercise": "Bench", "kg": 40, "reps": 7}]}  # fmt: skip


def run(*items):
    with unit_of_work() as db:
        return sync.apply_workouts(db, [read_workout(i) for i in items])


def entries(api):
    return api.get("/api/range?start=2026-11-01&end=2026-11-09").json()["entries"]


@pytest.fixture
def source(monkeypatch):
    class Source:
        km = 8.2
        requests = []

        def query(self, ids, bounds):
            self.requests.append((ids, bounds))
            details = {
                RUN["id"]: dict(km=self.km, hr=151, sets=0, exercises=0),
                GYM["id"]: dict(km=None, hr=None, sets=2, exercises=1),
            }
            matches = [key for key in ids if not bounds or key == RUN["id"] and self.km > bounds["gt"]]
            return Result(
                details={k: details[k] for k in ids},
                matches=matches,
                total_km=self.km if RUN["id"] in matches else 0,
            )

    fake = Source()
    monkeypatch.setattr(sync, "fitlog_source", lambda: fake)
    return fake


def test_sync_twice_adds_once(api, source):
    assert run(RUN, GYM) == 2
    assert run(RUN, GYM) == 0
    gym, treadmill = entries(api)
    assert (treadmill["title"], treadmill["distance_km"], treadmill["start_min"], treadmill["minutes"]) == (
        "Treadmill run",
        8.2,
        390,
        50,
    )
    assert gym["workout_fields"] == {"Exercises": "1", "Sets": "2"}
    assert len(source.requests) == 1
    assert not gym["fields"]


@pytest.mark.parametrize("import_first", [False, True])
def test_review_merge_keep_and_undo(api, add, import_first, source):
    source.km = 15
    workout = {**RUN, "km": 15}
    if import_first:
        run(workout)
    manual = add(
        "Run",
        day=RUN["date"],
        activity="run",
        distance_km=15,
        note="Nice",
        people=["Guest"],
        place="Test park",
    )
    run(workout)
    path = "/api/workout-matches"
    (pair,) = api.get(path).json()
    choice = {"manual": manual["id"], "synced": pair["synced"]["id"], "merge": True}
    assert api.post(path, json=choice).is_success
    assert run(workout) == 0
    (merged,) = entries(api)
    assert merged["id"] == choice["synced"] and merged["note"] == "Nice"
    assert merged["people"] == ["Guest"] and merged["place"]["name"] == "Test park"
    assert api.get("/api/day?day=" + RUN["date"]).json()["entries"][0]["distance_km"] == 15
    assert api.post(path + "/undo", json=choice).is_success
    assert len(entries(api)) == 2
    assert api.get(path).json()[0]["synced"]["note"] == ""
    assert api.post(path, json={**choice, "merge": False}).is_success
    assert not api.get(path).json() and len(entries(api)) == 2


def test_your_additions_survive_and_fitlogs_facts_win(api, source):
    run(RUN)
    url = f"/api/entries/{entries(api)[0]['id']}"
    assert api.patch(url, json={"distance_km": 99}).status_code == 422
    assert (
        api.patch(url, json={"people": ["Alex"], "note": "hot", "fields": {"Shoes": "Blue"}}).status_code
        == 200
    )
    source.km = 8.5  # A correction is visible before the next sync.
    entry = entries(api)[0]
    assert (entry["distance_km"], entry["people"], entry["note"]) == (8.5, ["Alex"], "hot")
    assert entry["fields"] == {"Shoes": "Blue"}
    assert entry["workout_fields"] == {"Average heart rate": "151 bpm"}


def test_distance_search_uses_fitlog_and_preserves_local_distances(api, add, source):
    run(RUN)
    add("Local run", activity="run", distance_km=17)
    source.km = 15
    path = "/api/search?q=runs+over+15+km"
    assert [e["title"] for e in api.get(path).json()["entries"]] == ["Local run"]
    assert source.requests == [([RUN["id"]], {"gt": 15})]
    source.km = 16
    assert api.get(path).json()["count"] == 2
    assert api.get("/api/search?q=how+far+did+I+run").json()["distance"] == 33
    with unit_of_work() as db:
        from lifelog.crud.entries import from_source

        record = from_source(db, "fitlog")[RUN["id"]]
        assert record.details == {} and record.fields == {}


def test_offline_workout_keeps_notes_and_time(api):
    run(RUN)
    entry = entries(api)[0]
    path = "/api/entries/" + entry["id"]
    assert api.patch(path, json={"note": "Felt good"}).is_success
    saved = api.get(path).json()["entry"]
    assert (saved["minutes"], saved["note"], saved["distance_km"], saved["workout_fields"]) == (
        50,
        "Felt good",
        None,
        None,
    )
    assert api.get("/api/search?q=runs+over+5+km").json()["incomplete"]
    answer = api.get("/api/search?q=how+far+did+I+run").json()
    assert answer["distance"] is None and answer["incomplete"]


def test_deleted_here_stays_deleted(api):
    run(RUN, GYM)
    api.delete(f"/api/entries/{entries(api)[1]['id']}")
    run(RUN, GYM)
    assert [e["title"] for e in entries(api)] == ["Push"]


def test_a_merge_in_fitlog_keeps_the_same_entry(api):
    run(RUN)
    before = entries(api)[0]["id"]
    manual = {
        "id": "manual:9",
        "date": "2026-11-08",
        "kind": "run",
        "title": "Tempo",
        "km": 8,
        "minutes": 50,
        "device": "apple:1",
    }
    assert run(manual) == 0
    after = entries(api)
    assert [(e["id"], e["title"]) for e in after] == [(before, "Tempo run")]


def test_gone_from_fitlog_then_back(api):
    run(RUN, GYM)
    run(GYM)
    assert [e["title"] for e in entries(api)] == ["Push"]
    run(RUN, GYM)
    assert len(entries(api)) == 2


def test_an_empty_answer_deletes_nothing(api):
    run(RUN)
    with pytest.raises(Unavailable):
        run()
    assert len(entries(api)) == 1


def test_reads_over_the_socket():
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            ok = self.path == "/api/workouts" and self.headers["Host"] == "fit:8091"
            self.send_response(200 if ok else 403)
            self.end_headers()
            self.wfile.write(json.dumps({"entries": [RUN]}).encode())

        def do_POST(self):
            assert self.path == "/api/workouts/query" and self.headers["X-Workout-Read"] == "1"
            assert json.loads(self.rfile.read(int(self.headers["Content-Length"]))) == {
                "ids": ["apple:1"],
                "gt": 7,
            }
            self.send_response(200)
            self.end_headers()
            self.wfile.write(
                json.dumps(
                    dict(
                        details={"apple:1": dict(km=8.2, hr=151, sets=0, exercises=0)},
                        matches=["apple:1"],
                        total_km=8.2,
                    )
                ).encode()
            )

        def log_message(self, *_):
            pass

        def address_string(self):
            return "local"

    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "s"
        with socketserver.UnixStreamServer(str(path), Handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            source = FitlogSource(path, host="fit:8091")
            assert source.workouts()[0].id == "apple:1"
            assert source.query(["apple:1"], {"gt": 7}).details["apple:1"].km == 8.2
            with pytest.raises(Unavailable):
                FitlogSource(path, host="wrong").workouts()
            server.shutdown()
        with pytest.raises(Unavailable):
            FitlogSource(Path(folder) / "missing", host="fit:8091").workouts()
