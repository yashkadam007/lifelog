"""The bridge's reports to Langfuse: right numbers, and none of the person's words."""

import importlib.util
import io
import json
import socket
import threading
import urllib.error
from pathlib import Path

import pytest

SECRET = "Dinner with Zebedee at Quillfeather"
REQUEST = {
    "text": SECRET,
    "now": "2026-11-09T17:00",
    "day": "2026-11-09",
    "categories": [["food", "Food", "meal"]],
}
USAGE = {"input_tokens": 1200, "output_tokens": 90, "cache_read_input_tokens": 0, "service_tier": "standard"}


@pytest.fixture
def bridge(tmp_path, monkeypatch):
    spec = importlib.util.spec_from_file_location("bridge", Path("deploy/claude_bridge.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.KEY, module.TRACING = tmp_path / "key", tmp_path / "langfuse.json"
    module.KEY.write_text("test")
    module.TRACING.write_text(json.dumps({"url": "http://langfuse", "project": "p", "secret_key": "s"}))
    module.sent = []

    def urlopen(call, timeout):
        if "anthropic" in call.full_url:
            if isinstance(module.answer, Exception):
                raise module.answer
            return io.BytesIO(json.dumps(module.answer).encode())
        module.sent.append(call)
        if module.down:
            raise urllib.error.URLError("refused")
        return io.BytesIO(b"{}")

    module.answer, module.down = None, False
    monkeypatch.setattr(module.urllib.request, "urlopen", urlopen)
    return module


def ask(bridge):
    ours, theirs = socket.socketpair()
    worker = threading.Thread(target=bridge.Handler, args=(theirs, None, None))
    worker.start()
    ours.sendall(json.dumps(REQUEST).encode() + b"\n")
    with ours, ours.makefile("rb") as stream:
        reply = json.loads(stream.readline())
        worker.join(5)
    theirs.close()
    return reply


def reported(bridge):
    (call,) = bridge.sent
    text = call.data.decode()
    assert not any(word in text for word in ("Dinner", "Zebedee", "Quillfeather"))
    (span,) = json.loads(text)["resourceSpans"][0]["scopeSpans"][0]["spans"]
    assert int(span["endTimeUnixNano"]) >= int(span["startTimeUnixNano"])
    return {a["key"].split("langfuse.")[1]: a["value"]["stringValue"] for a in span["attributes"]}


def answer(text, stop="end_turn"):
    return {"stop_reason": stop, "usage": USAGE, "content": [{"type": "text", "text": text}]}


def test_reports_tokens_without_the_sentence(bridge):
    bridge.answer = answer(json.dumps({"entries": [{"title": SECRET}], "todos": []}))
    assert ask(bridge)["entries"][0]["title"] == SECRET
    found = reported(bridge)
    assert json.loads(found["observation.usage_details"]) == {"input": 1200, "output": 90}
    assert found["observation.model.name"] == bridge.MODEL
    assert found["observation.metadata.outcome"] == "ok"


@pytest.mark.parametrize(
    ("result", "label", "counted"),
    [
        (answer(SECRET), "bad answer", True),
        (answer("{", stop="max_tokens"), "bad answer", True),
        (TimeoutError(SECRET), "timeout", False),
        (urllib.error.URLError(SECRET), "unreachable", False),
        (urllib.error.HTTPError("u", 429, SECRET, {}, io.BytesIO(b"{}")), "http 429", False),
    ],
)
def test_reports_why_a_call_failed(bridge, result, label, counted):
    bridge.answer = result
    assert "error" in ask(bridge)
    found = reported(bridge)
    assert (found["observation.status_message"], found["observation.level"]) == (label, "ERROR")
    assert ("observation.usage_details" in found) is counted


def test_quick_add_works_without_langfuse(bridge):
    bridge.answer = answer(json.dumps({"entries": [], "todos": []}))
    bridge.down = True
    assert ask(bridge) == {"entries": [], "todos": []}
    bridge.TRACING.unlink()
    bridge.sent.clear()
    assert ask(bridge) == {"entries": [], "todos": []}
    assert bridge.sent == []
