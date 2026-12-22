"""Public leaderboard for the Bastion missions: read the top pilots, submit a finished run."""
from __future__ import annotations

import hashlib
import json
import re

from django.conf import settings
from django.http import HttpRequest, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_http_methods

from . import ratelimit
from .models import LeaderboardEntry

TOP = 10
SUBMITS_PER_HOUR = 12
NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 _.\-]{1,15}$")
# Short and obvious only; anything subtler is handled by hiding entries in the admin.
BLOCKED = ("fuck", "shit", "cunt", "nigg", "fag", "rape", "nazi", "hitler", "porn", "sex")
# The most a run can plausibly score per wave reached (boss waves on Hard with a full combo).
MAX_PER_WAVE = 9000
MAX_WAVE = 500


def _error(message: str, status: int = 400) -> JsonResponse:
    return JsonResponse({"error": message}, status=status)


def _visitor(request: HttpRequest) -> str:
    raw = f"{settings.SECRET_KEY}:{ratelimit.client_ip(request)}".encode()
    return hashlib.sha256(raw).hexdigest()[:16]


def top_entries(mission: str, difficulty: str, limit: int = TOP) -> list[dict]:
    """Best score per pilot name, highest first."""
    seen: set[str] = set()
    out: list[dict] = []
    qs = LeaderboardEntry.objects.filter(mission=mission, difficulty=difficulty, hidden=False).order_by("-score", "created")
    for e in qs[:200]:
        key = e.name.casefold()
        if key in seen:
            continue
        seen.add(key)
        out.append({"id": e.pk, "name": e.name, "score": e.score, "wave": e.wave, "won": e.won, "date": e.created.date().isoformat()})
        if len(out) >= limit:
            break
    return out


def _valid_choice(value, choices) -> bool:
    return isinstance(value, str) and value in {c for c, _ in choices}


@csrf_exempt  # anonymous JSON endpoint, reads no cookies; protected by validation and rate limits
@require_http_methods(["GET", "POST"])
def leaderboard(request: HttpRequest):
    if request.method == "GET":
        mission = request.GET.get("mission", "")
        difficulty = request.GET.get("difficulty", "")
        if not _valid_choice(mission, LeaderboardEntry.Mission.choices) or not _valid_choice(difficulty, LeaderboardEntry.Difficulty.choices):
            return _error("Unknown mission or difficulty.")
        return JsonResponse({"entries": top_entries(mission, difficulty)})

    try:
        body = json.loads(request.body or b"{}")
    except json.JSONDecodeError:
        return _error("Send JSON.")
    if not isinstance(body, dict):
        return _error("Send a JSON object.")

    mission, difficulty = body.get("mission"), body.get("difficulty")
    if not _valid_choice(mission, LeaderboardEntry.Mission.choices) or not _valid_choice(difficulty, LeaderboardEntry.Difficulty.choices):
        return _error("Unknown mission or difficulty.")
    name = " ".join(str(body.get("name", "")).split())
    if not NAME_RE.match(name):
        return _error("Use 2 to 16 letters, numbers, spaces, dots, dashes or underscores, starting with a letter or number.")
    if any(b in name.casefold().replace(" ", "") for b in BLOCKED):
        return _error("Pick a different name.")
    try:
        score = int(body.get("score"))
        wave = int(body.get("wave"))
        seconds = int(body.get("seconds"))
    except (TypeError, ValueError):
        return _error("Score, wave and seconds must be numbers.")
    won = bool(body.get("won"))
    if not (0 < score <= MAX_PER_WAVE * max(1, wave) and 1 <= wave <= MAX_WAVE and 0 <= seconds <= 6 * 3600):
        return _error("That run does not add up.")
    # Every wave takes some seconds to arrive and be cleared.
    if seconds < (wave - 1) * 6:
        return _error("That run does not add up.")
    if mission == LeaderboardEntry.Mission.HOLD_THE_LINE and wave > 5:
        return _error("That run does not add up.")

    allowed, reset = ratelimit.hit(request, "leaderboard", SUBMITS_PER_HOUR)
    if not allowed:
        return _error(f"Too many scores from here. Try again in about {max(1, reset // 60)} min.", 429)

    entry = LeaderboardEntry.objects.create(
        mission=mission, difficulty=difficulty, name=name, score=score, wave=wave, seconds=seconds, won=won, visitor=_visitor(request)
    )
    better = (
        LeaderboardEntry.objects.filter(mission=mission, difficulty=difficulty, hidden=False, score__gt=score)
        .values("name")
        .distinct()
        .count()
    )
    return JsonResponse({"id": entry.pk, "rank": better + 1, "entries": top_entries(mission, difficulty)}, status=201)
