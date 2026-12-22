"""Everything that differs between machines, read from LIFELOG_* environment variables."""

from datetime import datetime
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="LIFELOG_")

    data_dir: Path = Path("/data")
    backup_dir: Path = Path("/backups")
    web_dir: Path = Path("/app/web")
    # Comma-separated Host headers this app answers to, including the port.
    hosts: str = "localhost:8092"
    timezone: str = "Asia/Kolkata"
    waking_start: int = 7 * 60
    waking_end: int = 23 * 60

    claude_socket: Path | None = None
    fitlog_socket: Path | None = None
    fitlog_host: str = "localhost:8091"
    fitlog_url: str = ""
    sync_minutes: int = 10

    @property
    def database(self) -> Path:
        return self.data_dir / "lifelog.db"

    def now(self) -> datetime:
        """Current wall-clock time at home, without tzinfo, matching how entries are stored."""
        return datetime.now(ZoneInfo(self.timezone)).replace(tzinfo=None)


@lru_cache
def get_settings() -> Settings:
    return Settings()
