import hashlib
import re

from django.conf import settings
from django.core.cache import cache
from django.http import HttpRequest, HttpResponse, JsonResponse
from django.views.decorators.http import require_GET

from showcase import ratelimit

from . import engine, pdf
from .roles import match_role

REQUESTS_PER_HOUR = 120


def _site(request: HttpRequest) -> str:
    if settings.CV_SITE_URL:
        return settings.CV_SITE_URL
    return "" if settings.DEBUG else request.build_absolute_uri("/").rstrip("/")


def _limited(request: HttpRequest):
    ok, reset = ratelimit.hit(request, "cv", REQUESTS_PER_HOUR)
    if ok:
        return None
    res = JsonResponse({"error": "Too many CV requests. Try again in a few minutes."}, status=429)
    res["Retry-After"] = str(reset)
    return res


def _build(request: HttpRequest, wait_for_ai: bool = True) -> dict:
    role = match_role(request.GET.get("role", ""))
    cv = engine.build(role, request=request, wait_for_ai=wait_for_ai)
    cv["site"] = _site(request)
    return cv


@require_GET
def cv_json(request: HttpRequest):
    """The CV, compiled now and curated for ?role=. Every field comes from a real source.

    It answers at once with the template summary unless an AI one is cached; the page then asks
    /api/cv/summary/ for the AI wording, so nobody waits on the model to see the CV.
    """
    if limited := _limited(request):
        return limited
    res = JsonResponse(_build(request, wait_for_ai=False))
    res["Cache-Control"] = "no-store"
    return res


@require_GET
def cv_summary(request: HttpRequest):
    """Only the summary for ?role=, worded by the AI when it passes the fact check."""
    if limited := _limited(request):
        return limited
    role = match_role(request.GET.get("role", ""))
    cv = engine.build(role, request=request)
    res = JsonResponse({"summary": cv["summary"], "summarySource": cv["summarySource"], "version": cv["version"]})
    res["Cache-Control"] = "no-store"
    return res


def _slug(text: str) -> str:
    return re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-") or "CV"


@require_GET
def cv_pdf(request: HttpRequest):
    """The same CV as a PDF. ?download=1 saves it instead of opening it."""
    if limited := _limited(request):
        return limited
    cv = _build(request)
    key = "cv-pdf:" + hashlib.sha256(f"{cv['version']}|{cv['summary']}|{cv['site']}".encode()).hexdigest()[:32]
    body = cache.get(key)
    if body is None:
        body = pdf.render(cv)
        cache.set(key, body, 6 * 3600)
    name = f"{_slug(cv['header']['name'])}-CV-{_slug(cv['role']['label'])}.pdf"
    res = HttpResponse(body, content_type="application/pdf")
    how = "attachment" if request.GET.get("download") else "inline"
    res["Content-Disposition"] = f'{how}; filename="{name}"'
    res["Cache-Control"] = "no-store"
    res["X-Content-Type-Options"] = "nosniff"
    return res
