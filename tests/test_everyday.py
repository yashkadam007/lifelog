from datetime import datetime
from pathlib import Path

import pytest

from lifelog.parsing.claude import ClaudeParser

TODAY = "2026-11-09"
PAST = "2026-11-08"


def draft(api, text):
    response = api.post("/api/drafts", json={"text": text})
    assert response.is_success, response.text
    return response.json()


def test_explicit_return_and_guests(api, add):
    first = add("Going out", category="outings", status="ongoing", start_min=810)
    add("Studying", status="ongoing", start_min=830)
    text = "I'm back at 4:30 pm, had coffee"
    match = draft(api, text)
    assert match["finishing"] is None and len(match["choices"]) == 2
    assert match["draft"]["finish_min"] == 990
    assert [e["title"] for e in match["draft"]["entries"]] == ["Coffee"]
    now = datetime(2026, 11, 9, 17)
    assert ClaudeParser(Path("unused")).parse(text, now=now, day=now.date()).finish_min == 990
    body = {
        "key": "b" * 32,
        "finish_id": first["id"],
        "end_min": 990,
        "throughout": ["Guest B"],
        "items": [
            {"title": "Coffee", "day": TODAY, "duration_min": 30, "people": ["Guest A", "Guest B"]},
            {"title": "Bookshop", "day": TODAY, "people": ["Guest C"]},
        ],
        "links": [None, None],
    }
    assert api.post("/api/capture", json=body).is_success
    assert sorted(p["minutes"] for p in api.get("/api/people").json()) == [0, 30, 180]
    assert api.post(f"/api/capture/{body['key']}/undo").is_success
    assert len(api.get("/api/day").json()["ongoing"]) == 2


def test_overnight_and_edit_preview(api, add):
    e = add("Going out", day=PAST, category="outings", status="ongoing", start_min=1200)
    path = f"/api/entries/{e['id']}"
    match = draft(api, "I'm back at 12:30 am")
    assert match["draft"]["entries"] == []
    assert (
        api.post(path + "/finish", json={"end_min": match["draft"]["finish_min"]}).json()[0]["end_min"]
        == 1470
    )
    edit = api.post("/api/drafts", json={"text": "Actually, I got back at 9:30 pm", "day": PAST}).json()[
        "edits"
    ][0]
    assert edit["changes"] == {"end_min": 1290}
    implicit = api.post("/api/drafts", json={"text": "Actually, I got back at 9:30", "day": PAST}).json()
    assert implicit["edits"][0]["changes"] == edit["changes"]
    assert api.get(path).json()["entry"]["end_min"] == 1470
    first = {**edit["changes"], "expected": edit["entry"]["updated_at"]}
    assert api.patch(path, json=first).json()["end_min"] == 1290
    assert api.patch(path, json=first).status_code == 422
    assert api.patch(path, json=edit["before"]).json()["end_min"] == 1470
    for _ in range(2):
        add("Dinner", day=PAST)
    edits = draft(api, "Add Guest D to yesterday's dinner")["edits"]
    assert len(edits) == 2 and edits[0]["changes"] == {"people": ["Guest D"]}


@pytest.mark.parametrize("unit", ["15 km", "60 minutes"])
@pytest.mark.parametrize(("prefix", "count"), [("over", 0), ("under", 0), ("at least", 1), ("at most", 1)])
def test_exact_bounds(api, add, unit, prefix, count):
    add("Run", activity="run", distance_km=15, duration_min=60)
    assert len(api.get("/api/search", params={"q": f"run {prefix} {unit}"}).json()["entries"]) == count


@pytest.mark.parametrize("accept", [True, False])
def test_matched_task_and_retry(api, accept):
    t = api.post("/api/tasks", json=[{"title": "Change bike oil", "day": TODAY}]).json()[0]
    suggestion = draft(api, "Changed the bike oil yesterday")
    assert suggestion["matches"] == [[t]]
    body = {"key": "a" * 32, "items": suggestion["draft"]["entries"], "links": [t["id"] if accept else None]}
    saved = api.post("/api/capture", json=body).json()
    assert saved == api.post("/api/capture", json=body).json()
    history = api.get("/api/tasks").json()["done"]
    assert len(history) == int(accept)
    if accept:
        assert history[0]["done_day"] == PAST and history[0]["entry_id"] == saved["entries"][0]
        assert api.post(f"/api/tasks/{t['id']}/reopen").is_success
        assert api.get(f"/api/entries/{saved['entries'][0]}").is_success
    else:
        assert api.post(f"/api/capture/{body['key']}/undo").is_success
        assert api.post(f"/api/capture/{body['key']}/undo").is_success
        assert not api.get(f"/api/day?day={PAST}").json()["entries"]


def test_recurrence_and_snooze(api):
    reminder = draft(api, "Remind me Sunday at 10 am")["draft"]["tasks"][0]
    assert (reminder["title"], reminder["reminder_day"], reminder["reminder_min"]) == (
        "Reminder",
        "2026-11-15",
        600,
    )
    task = draft(api, "Remind me to change bike oil every three months after service")["draft"]["tasks"][0]
    task.update(day="2026-11-01", deadline="2026-11-12", reminder_day=TODAY, reminder_min=600)
    todo = api.post("/api/tasks", json=[task]).json()[0]
    path = f"/api/tasks/{todo['id']}"

    def listing():
        return api.get("/api/tasks").json()

    assert listing()["due"] == [todo]
    assert api.patch(path, json={"reminder_day": "2026-11-10"}).json()["day"] == task["day"]
    assert not listing()["due"]
    assert api.post(path + "/done", json={"day": "2026-11-10"}).status_code == 422
    for _ in range(2):
        done = api.post(path + "/done", json={"day": PAST}).json()
        assert api.get(f"/api/entries/{done['entry_id']}").json()["entry"]["day"] == PAST
    assert [t["day"] for t in listing()["open"]] == ["2027-02-08"]
    assert api.post(path + "/reopen").is_success
    assert [t["id"] for t in listing()["open"]] == [todo["id"]]
    assert api.patch(path, json={"day": "2026-01-31", "repeat": {"unit": "month"}}).is_success
    api.post(path + "/done", json={"day": "2026-02-01"})
    next_task = listing()["open"][0]
    assert next_task["day"] == "2026-02-28"
    api.post(f"/api/tasks/{next_task['id']}/done", json={"day": "2026-02-28"})
    assert listing()["open"][0]["day"] == "2026-03-31"
    assert api.post(path + "/reopen").status_code == 422


def test_journal_review_and_lock(api, add):
    entry = add("Breakfast", start_min=480, end_min=540)
    add("Lunch", start_min=720, end_min=780)
    add("Plan", day=PAST, status="planned")
    api.post("/api/tasks", json=[{"title": "Shopping", "deadline": PAST}])
    before = api.get("/api/day").json()
    assert len(before["awaiting"]) == len(before["overdue"]) == len(before["gaps"]) == 1
    api.patch(f"/api/journal/{TODAY}", json={"note": "Sunny", "skipped": [[540, 720]]})
    api.patch(f"/api/entries/{entry['id']}", json={"starred": True})
    after = api.get("/api/day").json()
    assert before["summary"] == after["summary"] and not after["gaps"]
    assert after["note"] == "Sunny" and after["entries"][0]["starred"]
    url = "/api/draft-backup/" + "e" * 32
    assert api.put(url, json="a draft").is_success
    assert api.put("/api/passcode", json={"new": "1357"}).is_success
    api.post("/api/lock")
    assert api.get(url).status_code == 401
    api.post("/api/unlock", json={"passcode": "1357"})
    assert api.get(url).json() == "a draft"
    assert api.put(url, json="").is_success and api.get(url).json() is None
