"""
Run the live pilots relay.

    python -m live                  # development: ws://127.0.0.1:8765/ws/live/
    LIVE_SOCKET=/run/portfolio-live/live.sock python -m live   # production, behind nginx

Settings come from backend/.env, like Django's.
"""
from __future__ import annotations

import asyncio
import logging
import os
import signal
import sys
from pathlib import Path

from dotenv import load_dotenv

from .server import run

BASE = Path(__file__).resolve().parent.parent
load_dotenv(BASE / ".env")


def env_bool(name: str, default: bool = False) -> bool:
    return os.getenv(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


def origins() -> list[str] | None:
    """Browsers on other sites may not connect. In development any origin is fine."""
    raw = os.getenv("LIVE_ALLOWED_ORIGINS") or os.getenv("DJANGO_CSRF_TRUSTED_ORIGINS", "")
    listed = [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    if env_bool("DJANGO_DEBUG"):
        return None
    if not listed:
        sys.exit("Set DJANGO_CSRF_TRUSTED_ORIGINS (or LIVE_ALLOWED_ORIGINS) so the relay knows which site may connect.")
    return listed


async def main() -> None:
    task = asyncio.create_task(
        run(
            host=os.getenv("LIVE_HOST", "127.0.0.1"),
            port=int(os.getenv("LIVE_PORT", "8765")),
            unix_path=os.getenv("LIVE_SOCKET") or None,
            origins=origins(),
            trust_proxy=env_bool("TRUST_X_FORWARDED_FOR"),
            echo_file=Path(os.getenv("LIVE_ECHO_FILE", str(BASE / "cache" / "live-echoes.json"))),
            ladder_file=Path(os.getenv("LIVE_LADDER_FILE", str(BASE / "cache" / "live-ladder.json"))),
        )
    )
    if sys.platform != "win32":
        # systemd stops the service with SIGTERM; cancel cleanly so recent echoes are saved.
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGTERM, signal.SIGINT):
            loop.add_signal_handler(sig, task.cancel)
    try:
        await task
    except asyncio.CancelledError:
        pass


def cli() -> None:
    logging.basicConfig(level=os.getenv("LIVE_LOG_LEVEL", "INFO"), format="%(levelname)s %(name)s: %(message)s")
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    cli()
