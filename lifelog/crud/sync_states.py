"""When each source last answered."""

from sqlalchemy.orm import Session

from lifelog.db.models import SyncState


def get(db: Session, source: str) -> SyncState:
    state = db.get(SyncState, source)
    if state is None:
        state = SyncState(source=source, seen=0)
        db.add(state)
        db.flush()
    return state
