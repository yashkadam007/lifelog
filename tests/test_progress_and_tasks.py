import pytest


@pytest.fixture
def out(add):
    return add("Going out", category="outings", status="ongoing", start_min=960)


def test_an_outing_ends_with_its_details_inside(api, out):
    day = api.get("/api/day").json()
    assert [e["title"] for e in day["ongoing"]] == ["Going out"]
    assert (day["summary"]["entries"], day["summary"]["logged_minutes"]) == (0, 0)

    inner = [
        {"title": "Dinner", "day": "2026-11-09", "category": "food", "place": "Old Mill", "people": ["Sam"]},
        {
            "title": "Film",
            "day": "2026-11-09",
            "category": "outings",
            "duration_min": 30,
            "people": ["Sam", "Alex"],
        },
    ]
    done = api.post(f"/api/entries/{out['id']}/finish", json={"end_min": 1015, "entries": inner})
    assert done.status_code == 200, done.text
    outing, dinner, film = done.json()
    assert (outing["status"], outing["end_min"], sorted(outing["people"])) == (
        "happened",
        1015,
        [],  # Guests at one stop did not necessarily attend the whole outing.
    )
    assert (dinner["start_min"], dinner["parent_id"]) == (None, out["id"])

    day = api.get("/api/day").json()
    assert day["ongoing"] == []
    # The film's half hour happened inside the outing, and Sam was there once.
    assert day["summary"]["logged_minutes"] == 55
    assert day["summary"]["people"] == [["Sam", 1], ["Alex", 1]] or day["summary"]["people"] == [
        ["Alex", 1],
        ["Sam", 1],
    ]
    detail = api.get(f"/api/entries/{out['id']}").json()
    assert [e["title"] for e in detail["inside"]] == ["Dinner", "Film"]
    assert api.get(f"/api/entries/{dinner['id']}").json()["parent"]["title"] == "Going out"
    assert api.post(f"/api/entries/{out['id']}/finish", json={}).status_code == 422
    assert sorted(film["people"]) == ["Alex", "Sam"]


def test_the_end_is_the_first_such_time_after_the_start(api, add):
    late = add("Party", day="2026-11-08", status="ongoing", start_min=1320)
    assert api.post(f"/api/entries/{late['id']}/finish", json={"end_min": 90}).json()[0]["end_min"] == 1530
    now = add("Call", status="ongoing", start_min=1020)
    assert api.post(f"/api/entries/{now['id']}/finish", json={"end_min": 1020}).json()[0]["end_min"] == 1021


def test_no_made_up_or_future_end(api, out):
    url = f"/api/entries/{out['id']}/finish"
    assert api.post(url, json={"end_min": 1200}).status_code == 422
    assert api.post(url, json={"end_min": 900}).status_code == 422  # would be tomorrow
    assert api.post(url, json={"end_min": None}).json()[0]["end_min"] is None


def test_a_failed_detail_leaves_it_in_progress(api, out):
    body = {"end_min": 1015, "entries": [{"title": "Trip", "day": "2026-12-25"}]}
    assert api.post(f"/api/entries/{out['id']}/finish", json=body).status_code == 422
    assert api.get("/api/day").json()["ongoing"][0]["end_min"] is None


def test_in_progress_needs_a_start_only(api, out):
    bad = {"title": "Work", "day": "2026-11-09", "status": "ongoing"}
    assert api.post("/api/entries", json=[bad]).status_code == 422
    assert api.post("/api/entries", json=[{**bad, "start_min": 500, "end_min": 600}]).status_code == 422
    url = f"/api/entries/{out['id']}"
    assert api.patch(url, json={"start_min": None}).status_code == 422
    assert api.patch(url, json={"end_min": 1000}).json()["status"] == "happened"
    back = api.patch(url, json={"status": "ongoing", "end_min": None}).json()
    assert (back["status"], back["end_min"]) == ("ongoing", None)


def test_quick_add_knows_what_is_being_finished(api, out):
    draft = lambda text: api.post("/api/drafts", json={"text": text}).json()  # noqa: E731
    assert draft("I'm back, had dinner with Sam")["finishing"]["id"] == out["id"]
    assert draft("had dinner with Sam")["finishing"] is None


def test_a_task_waits_then_gets_a_day_then_is_logged(api):
    (oil,) = api.post("/api/tasks", json=[{"title": "change bike oil"}]).json()
    assert (oil["title"], oil["day"]) == ("Change bike oil", None)
    assert api.get("/api/day").json()["tasks"] == []
    api.patch(f"/api/tasks/{oil['id']}", json={"day": "2026-11-15"})
    assert [t["title"] for t in api.get("/api/day?day=2026-11-15").json()["tasks"]] == ["Change bike oil"]
    week = api.get("/api/range?start=2026-11-09&end=2026-11-15").json()
    assert [t["day"] for t in week["tasks"]] == ["2026-11-15"]

    api.patch(f"/api/tasks/{oil['id']}", json={"day": "2026-11-07"})
    assert [t["day"] for t in api.get("/api/day").json()["tasks"]] == ["2026-11-07"]  # overdue shows today

    done = api.post(f"/api/tasks/{oil['id']}/done").json()
    assert api.post(f"/api/tasks/{oil['id']}/done").json() == done  # a double tap logs it once
    (entry,) = api.get("/api/day").json()["entries"]
    assert (entry["title"], entry["start_min"], entry["id"]) == ("Change bike oil", None, done["entry_id"])
    lists = api.get("/api/tasks").json()
    assert (lists["open"], [t["id"] for t in lists["done"]]) == ([], [oil["id"]])

    api.post(f"/api/tasks/{oil['id']}/reopen")
    assert api.get("/api/day").json()["entries"] == []
    assert len(api.get("/api/tasks").json()["open"]) == 1
    api.patch(f"/api/tasks/{oil['id']}", json={"day": None})
    assert api.get("/api/tasks").json()["open"][0]["day"] is None
    assert api.delete(f"/api/tasks/{oil['id']}").status_code == 204


def test_reopening_after_the_entry_was_deleted_by_hand(api):
    (task,) = api.post("/api/tasks", json=[{"title": "Frame painting"}]).json()
    entry_id = api.post(f"/api/tasks/{task['id']}/done").json()["entry_id"]
    api.delete(f"/api/entries/{entry_id}")
    assert api.post(f"/api/tasks/{task['id']}/reopen").json()["done_day"] is None
