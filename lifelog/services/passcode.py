"""An optional lock. It keeps out someone holding your unlocked phone; Tailscale keeps out everyone else.

Forgotten it? On the server: podman exec lifelog-web python -m lifelog.services.passcode
"""

import hashlib
import hmac
import secrets
import time

from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from lifelog.crud import preferences as preference_crud
from lifelog.db.session import unit_of_work
from lifelog.errors import Invalid, Locked

IDLE = 15 * 60
TRIES, WAIT = 5, 60

# In memory on purpose: a restart locks every device. One process serves the app.
_unlocked: dict[str, float] = {}  # token -> when it was last used
_failures: list[float] = []


class Attempt(BaseModel):
    passcode: str = Field(max_length=64)


class NewPasscode(BaseModel):
    current: str = Field(default="", max_length=64)
    new: str | None = Field(default=None, min_length=4, max_length=64)  # nothing turns the lock off


def is_on(db: Session) -> bool:
    return preference_crud.get(db).passcode is not None


def check(db: Session, token: str | None) -> None:
    """Raise unless there is no lock, or this device unlocked it and has been used since."""
    if not is_on(db):
        return
    now = time.monotonic()
    if token is None or now - _unlocked.get(token, float("-inf")) > IDLE:
        _unlocked.pop(token or "", None)
        raise Locked("Enter your passcode.")
    _unlocked[token] = now


def unlock(db: Session, passcode: str) -> str:
    _verify(db, passcode)
    now = time.monotonic()
    for token in [t for t, used in _unlocked.items() if now - used > IDLE]:
        del _unlocked[token]
    token = secrets.token_urlsafe(32)
    _unlocked[token] = now
    return token


def lock(token: str | None) -> None:
    _unlocked.pop(token or "", None)


def change(db: Session, item: NewPasscode) -> str | None:
    """Set, replace or remove the passcode. Every other device has to enter the new one."""
    if is_on(db):
        _verify(db, item.current)
    _unlocked.clear()
    if item.new is None:
        preference_crud.get(db).passcode = None
        return None
    salt = secrets.token_bytes(16)
    preference_crud.get(db).passcode = f"{salt.hex()}:{_hash(item.new, salt).hex()}"
    db.flush()
    return unlock(db, item.new)


def _verify(db: Session, passcode: str) -> None:
    now = time.monotonic()
    _failures[:] = [t for t in _failures if now - t < WAIT]
    if len(_failures) >= TRIES:
        raise Invalid("Too many tries. Wait a minute.")
    salt, expected = (bytes.fromhex(p) for p in (preference_crud.get(db).passcode or ":").split(":"))
    if not expected or not hmac.compare_digest(_hash(passcode, salt), expected):
        _failures.append(now)
        raise Invalid("That's not the passcode.")
    _failures.clear()


def _hash(passcode: str, salt: bytes) -> bytes:
    return hashlib.scrypt(passcode.encode(), salt=salt, n=2**14, r=8, p=1)


if __name__ == "__main__":
    with unit_of_work() as session:
        preference_crud.get(session).passcode = None
    print("Passcode removed.")
