import pytest

from lifelog.services import passcode

BLUE = {"name": "Photography", "colour": "green", "words": "camera, Photos"}


def test_categories(api, add):
    made = api.post("/api/categories", json=BLUE).json()
    assert made == {
        "key": "photography",
        "name": "Photography",
        "colour": "green",
        "icon": "other",
        "words": "camera photos",
    }
    assert api.post("/api/categories", json=BLUE).status_code == 422
    assert api.post("/api/categories", json={**BLUE, "name": "X", "colour": "url(evil)"}).status_code == 422
    draft = api.post("/api/drafts", json={"text": "cleaned the camera"}).json()
    assert draft["draft"]["entries"][0]["category"] == "photography"
    entry = add("Shoot", category="photography")
    assert (
        api.post("/api/entries", json=[{"title": "x", "day": "2026-11-09", "category": "nope"}]).status_code
        == 404
    )

    assert api.post("/api/categories", json={**BLUE, "name": "X", "icon": "<svg>"}).status_code == 422
    assert api.put("/api/categories/photography", json={**BLUE, "icon": "camera"}).json()["icon"] == "camera"
    renamed = api.put("/api/categories/photography", json={**BLUE, "name": "Photos"}).json()
    assert renamed["icon"] == "camera"
    assert "Photos" in api.get("/api/export.csv").text
    assert api.delete("/api/categories/photography").status_code == 204
    assert api.get(f"/api/entries/{entry['id']}").json()["entry"]["category"] == "other"
    assert api.delete("/api/categories/exercise").status_code == 422
    names = [c["name"] for c in api.get("/api/status").json()["categories"]]
    assert names[0] == "Exercise" and len(names) == 6


def test_a_name_in_another_script_still_gets_a_key(api):
    key = api.post("/api/categories", json={**BLUE, "name": "संगीत"}).json()["key"]
    assert key.startswith("category-")


def test_waking_hours(api):
    assert api.patch("/api/preferences", json={"waking_start": 480}).json()["waking_start"] == 480
    assert api.get("/api/day").json()["waking_minutes"] == 540
    assert api.patch("/api/preferences", json={"waking_end": 500}).status_code == 422
    assert api.get("/api/status").json()["preferences"]["waking_end"] == 1380


@pytest.fixture
def clock(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(passcode.time, "monotonic", lambda: now[0])
    return now


def test_the_lock(api, clock):
    assert api.put("/api/passcode", json={"new": "123"}).status_code == 422
    assert api.put("/api/passcode", json={"new": "4321"}).status_code == 204
    assert api.get("/api/status").json()["locked"] is True  # the device that set it stays in
    api.post("/api/lock")
    for path in ("/api/status", "/api/day", "/api/export.json", "/api/search?q=x"):
        assert api.get(path).status_code == 401
    assert api.put("/api/passcode", json={"new": None}).status_code == 401
    assert api.post("/api/unlock", json={"passcode": "0000"}).status_code == 422
    assert api.post("/api/unlock", json={"passcode": "4321"}).status_code == 204
    assert api.get("/api/day").status_code == 200

    clock[0] += passcode.IDLE - 1
    assert api.get("/api/day").status_code == 200
    clock[0] += passcode.IDLE + 1
    assert api.get("/api/day").status_code == 401

    api.post("/api/unlock", json={"passcode": "4321"})
    assert api.put("/api/passcode", json={"current": "nope", "new": None}).status_code == 422
    assert api.put("/api/passcode", json={"current": "4321", "new": None}).status_code == 204
    api.cookies.clear()
    assert api.get("/api/day").status_code == 200


def test_guessing_is_slowed_down(api, clock):
    api.put("/api/passcode", json={"new": "4321"})
    api.post("/api/lock")
    for _ in range(5):
        api.post("/api/unlock", json={"passcode": "0000"})
    assert api.post("/api/unlock", json={"passcode": "4321"}).status_code == 422
    clock[0] += 61
    assert api.post("/api/unlock", json={"passcode": "4321"}).status_code == 204


def test_erasing(api, add):
    add("Dinner", people=["Sam"], place="Old Mill", foods=["Soup"])
    api.post("/api/tasks", json=[{"title": "Oil"}])
    api.post("/api/chapters", json={"title": "Trip", "type": "trip", "start_day": "2026-11-01"})
    api.post("/api/categories", json=BLUE)
    assert api.post("/api/erase", json={"confirm": "yes"}).status_code == 422
    assert api.post("/api/erase", json={"confirm": "DELETE"}).status_code == 204
    left = api.get("/api/export.json").json()
    assert (left["entries"], left["chapters"], left["to_do"], left["people"]) == ([], [], [], [])
    status = api.get("/api/status").json()
    assert status["fitlog"]["paused"] and status["places"] == [] and len(status["categories"]) == 7
