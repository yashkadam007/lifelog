import pytest

SUNDAY = "2026-11-15"
TODAY = "2026-11-09"


def task(api, title, **details):
    result = api.post("/api/tasks", json=[{"title": title, **details}])
    assert result.status_code == 201, result.text
    return result.json()[0]


def path(t):
    return "/api/tasks/" + t["id"]


def plan(api, day=SUNDAY):
    r = api.get("/api/planner", params={"day": day})
    assert r.is_success, r.text
    return r.json()


def booking(*items, start=720):
    return {
        "day": SUNDAY,
        "start": start,
        "items": [{k: t[k] for k in ("day", "id", "estimate_min")} for t in items],
    }


def test_propose_confirm_and_release(api, add):
    add("Travel", day="2026-11-14", status="planned", start_min=1050, end_min=1980)
    add("Lunch", day=SUNDAY, status="planned", start_min=540, end_min=720)
    add("Dinner", day=SUNDAY, status="planned", start_min=900, end_min=1380)
    add("Errand", day=SUNDAY, status="planned")
    first = task(api, "Return books", estimate_min=50, deadline=SUNDAY)
    second = task(api, "Clean", estimate_min=100)
    third = task(api, "Shop", estimate_min=35)
    task(api, "Idea", someday=True, estimate_min=10)
    task(api, "Busy", day="2026-11-14", estimate_min=20)
    task(api, "Waiting", needs=[first["id"]], estimate_min=15)
    found = plan(api)
    assert found["windows"] == [{"start": 720, "end": 900}]
    assert found["untimed"] == ["Errand"]
    assert found["candidates"] == [first, third, second]
    assert api.post("/api/planner", json=booking(first, first)).status_code == 422
    assert api.post("/api/planner", json=booking(first, second, third)).status_code == 422
    assert plan(api) == found
    body = booking(first, second)
    assert api.post("/api/planner", json=body).status_code == 204
    assert api.post("/api/planner", json=body).status_code == 422
    result = plan(api)
    assert [(t["title"], t["planned_min"]) for t in result["reserved"]] == [
        ("Return books", 720),
        ("Clean", 770),
    ]
    assert result["windows"] == [{"start": 870, "end": 900}]
    assert result["candidates"] == [third]
    day = api.get("/api/day", params={"day": SUNDAY}).json()
    assert not day["summary"]["logged_minutes"]
    assert api.post("/api/planner?undo=true", json=body).status_code == 204
    assert plan(api) == found


def test_revalidate_changes_on_confirmation(api, add):
    first = task(api, "First", estimate_min=10)
    second = task(api, "Second", estimate_min=20)
    body = booking(first, second)
    api.patch(path(second), json={"estimate_min": 30})
    assert api.post("/api/planner", json=body).status_code == 422
    assert not plan(api)["reserved"]
    add("Meeting", day=SUNDAY, status="planned", start_min=725, end_min=745)
    assert api.post("/api/planner", json=booking(first)).status_code == 422
    assert plan(api, TODAY)["windows"][0]["start"] > 1020
    assert api.get("/api/planner?day=2026-11-08").status_code == 422


def test_prerequisites_checklist_and_dates(api):
    one = task(api, "Order parts")
    two = task(api, "Repair", needs=[one["id"]], category="learning", subtasks=[{"title": "Read guide"}])
    three = task(api, "Inspect", needs=[two["id"]])
    assert two["waiting_for"] == ["Order parts"]
    assert api.patch(path(one), json={"needs": [three["id"]]}).status_code == 422
    assert api.delete(path(one)).status_code == 422
    assert api.post(path(two) + "/done").status_code == 422
    assert api.post(path(one) + "/done").is_success
    assert api.post(path(two) + "/done").status_code == 422
    assert api.patch(path(two), json={"subtasks": [{"title": "Read guide", "done": True}]}).is_success
    assert api.post(path(two) + "/done", json={"day": "2026-11-08"}).status_code == 422
    done = api.post(path(two) + "/done").json()
    assert api.get("/api/entries/" + done["entry_id"]).json()["entry"]["category"] == "learning"
    assert api.post(path(one) + "/reopen").status_code == 422
    assert api.post(path(two) + "/reopen").is_success
    assert api.post(path(one) + "/reopen").is_success
    assert api.delete(path(three)).is_success


def test_recurring_checklist_and_someday(api):
    recurring = task(
        api,
        "Study",
        estimate_min=30,
        category="learning",
        day=TODAY,
        repeat={"unit": "week"},
        subtasks=[{"title": "Read", "done": True}],
    )
    assert api.post(path(recurring) + "/done").is_success
    (following,) = api.get("/api/tasks").json()["open"]
    assert following["category"] == "learning" and following["estimate_min"] == 30
    assert not following["subtasks"][0]["done"]
    idea = task(api, "Try something", someday=True)
    assert api.post(path(idea) + "/done").status_code == 422
    assert not api.patch(path(idea), json={"day": SUNDAY}).json()["someday"]


@pytest.mark.parametrize("fields", [[], ["people", "duration", "place"]])
def test_pins_are_distinct_from_highlights(api, add, fields):
    e = add("Reading", duration_min=30)
    url = "/api/entries/" + e["id"]
    assert api.patch(url, json={"reuse": fields}).is_success
    (pin,) = api.get("/api/favourites").json()
    assert not pin["starred"] and pin["reuse"] == fields
    assert api.get("/api/export.json").json()["entries"][0]["reuse"] == fields
    assert api.patch(url, json={"reuse": ["source_id"]}).status_code == 422
    api.patch(url, json={"reuse": None})
    assert not api.get("/api/favourites").json()


def test_questions_answer_from_happened_records_and_linked_tasks(api, add):
    def search(text, previous=""):
        return api.get("/api/search", params={"q": text, "previous": previous}).json()

    first = add("Going out", category="outings", day="2026-10-02", status="ongoing", start_min=510)
    api.post(
        "/api/entries/" + first["id"] + "/finish",
        json={"end_min": 810, "entries": [{"title": "Film", "category": "outings", "day": "2026-10-02"}]},
    )
    add("Out", category="outings", day="2026-10-03")
    add("Out", category="outings", day="2026-10-04", status="planned")
    add("Out", category="outings", day="2026-10-05", status="skipped")
    add("Out", category="outings")
    asked = "How many times did I go out last month?"
    found = search(asked)
    assert found["count"] == 2 and found["intent"] == "count" and found["days"] == 2
    assert search("What about this month?", asked)["count"] == 1
    assert search("When was my first outing?")["first_day"] == "2026-10-02"
    oil = task(api, "Change bike oil")
    body = {"key": "a" * 32, "items": [{"title": "Service completed", "day": TODAY}], "links": [oil["id"]]}
    assert api.post("/api/capture", json=body).is_success
    result = search("When did I last change my bike oil?")
    assert result["intent"] == "last" and result["last_day"] == TODAY and result["count"] == 1
    assert result["entries"][0]["title"] == "Service completed"
    assert search("How many tasks did I complete this month?")["count"] == 1
    assert search("How many to-dos did I finish last month?")["count"] == 0
    add("Run", activity="run", duration_min=35, distance_km=5)
    assert search("How far did I run this week?")["summary"]["run_km"] == 5
    assert search("How much time did I spend running?")["summary"]["logged_minutes"] == 35
