from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from lifelog.config import Settings, get_settings
from lifelog.db.session import get_engine
from lifelog.services import passcode

NOW = datetime(2026, 11, 9, 17, 0)  # a Monday


@pytest.fixture
def settings(tmp_path, monkeypatch):
    monkeypatch.setenv("LIFELOG_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("LIFELOG_BACKUP_DIR", str(tmp_path / "backups"))
    monkeypatch.setenv("LIFELOG_WEB_DIR", str(tmp_path / "none"))
    monkeypatch.setenv("LIFELOG_HOSTS", "log.test:8092")
    monkeypatch.setattr(Settings, "now", lambda self: NOW)
    passcode._unlocked.clear()
    passcode._failures.clear()
    get_settings.cache_clear()
    get_engine.cache_clear()
    yield get_settings()
    get_engine().dispose()
    get_settings.cache_clear()
    get_engine.cache_clear()


@pytest.fixture
def api(settings):
    from lifelog.api.app import create_app

    with TestClient(create_app(), base_url="http://log.test:8092", headers={"X-Lifelog": "1"}) as client:
        yield client


@pytest.fixture
def add(api):
    def _add(title="Something", day="2026-11-09", **fields):
        reply = api.post("/api/entries", json=[{"title": title, "day": day, **fields}])
        assert reply.status_code == 201, reply.text
        return reply.json()[0]

    return _add
