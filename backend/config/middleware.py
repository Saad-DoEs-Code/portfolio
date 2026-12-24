"""Small site-wide middleware: admin login throttling and JSON-only compression."""
from __future__ import annotations

from django.conf import settings
from django.http import HttpResponse
from django.middleware.gzip import GZipMiddleware

from showcase import ratelimit

LOGIN_ATTEMPTS = 10
LOGIN_WINDOW = 15 * 60


class AdminLoginThrottle:
    """At most 10 admin sign-in attempts per address every 15 minutes.

    Django's admin has no lockout of its own, so without this a password could be guessed
    at whatever speed the server answers.
    """

    def __init__(self, get_response):
        self.get_response = get_response
        self.login_path = f"/{settings.ADMIN_URL}login/"

    def __call__(self, request):
        if request.method == "POST" and request.path == self.login_path:
            allowed, reset = ratelimit.hit(request, "admin-login", LOGIN_ATTEMPTS, LOGIN_WINDOW)
            if not allowed:
                minutes = max(1, reset // 60)
                return HttpResponse(
                    f"Too many sign-in attempts from this address. Try again in about {minutes} min.",
                    status=429,
                    content_type="text/plain; charset=utf-8",
                    headers={"Retry-After": str(reset)},
                )
        return self.get_response(request)


class JsonGZipMiddleware(GZipMiddleware):
    """Compress API JSON only.

    Plain GZipMiddleware would also buffer the streamed demo replies (text/event-stream) and
    re-compress game files that are already compressed.
    """

    def process_response(self, request, response):
        if not response.get("Content-Type", "").startswith("application/json"):
            return response
        return super().process_response(request, response)
