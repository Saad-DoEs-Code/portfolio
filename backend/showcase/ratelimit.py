"""Fixed-window, per-visitor request limits for the public demo endpoints."""
import time

from django.conf import settings
from django.core.cache import cache


def client_ip(request) -> str:
    # Only trust the header behind our own nginx, which overwrites it with the real client address
    # (proxy_set_header X-Forwarded-For $remote_addr), so visitors cannot spoof it.
    if settings.TRUST_X_FORWARDED_FOR:
        forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
        if forwarded:
            return forwarded.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR", "unknown")


def hit(request, bucket: str, limit: int, window_seconds: int = 3600, per_visitor: bool = True) -> tuple[bool, int]:
    """Record a request. Returns (allowed, seconds until the window resets).

    per_visitor=False counts every visitor together, for site-wide budgets.
    """
    window = int(time.time()) // window_seconds
    who = client_ip(request) if per_visitor else "all"
    key = f"rl:{bucket}:{who}:{window}"
    cache.add(key, 0, timeout=window_seconds + 5)
    try:
        count = cache.incr(key)
    except ValueError:
        cache.set(key, 1, timeout=window_seconds + 5)
        count = 1
    reset = window_seconds - int(time.time()) % window_seconds
    return count <= limit, reset
