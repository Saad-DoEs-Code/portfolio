"""Serves extracted game builds with the headers Unity WebGL expects (pre-compressed .br / .gz files)."""
from __future__ import annotations

import mimetypes
from pathlib import Path

from django.conf import settings
from django.http import FileResponse, Http404, HttpRequest

from .models import Game

# Unity names compressed files like Build/game.wasm.br; the browser must be told the encoding
# and the type of the inner file, or it refuses to instantiate the wasm.
ENCODINGS = {".br": "br", ".gz": "gzip", ".unityweb": None}
TYPES = {
    ".wasm": "application/wasm",
    ".js": "application/javascript",
    ".mjs": "application/javascript",
    ".data": "application/octet-stream",
    ".symbols.json": "application/octet-stream",
    ".json": "application/json",
    ".html": "text/html; charset=utf-8",
    ".css": "text/css",
}


def _content_type(name: str) -> str:
    for ext, ctype in TYPES.items():
        if name.endswith(ext):
            return ctype
    guessed, _ = mimetypes.guess_type(name)
    return guessed or "application/octet-stream"


def serve_game_file(request: HttpRequest, slug: str, path: str = ""):
    game = Game.objects.filter(slug=slug, published=True).exclude(build_dir="").first()
    if game is None:
        raise Http404("No such game.")
    root: Path = (settings.GAMES_ROOT / game.build_dir).resolve()
    target = (root / (path or game.entry_file)).resolve()
    if target != root and root not in target.parents:
        raise Http404("Not found.")
    if target.is_dir():
        target = target / "index.html"
    if not target.is_file():
        raise Http404("Not found.")

    name = target.name
    encoding = None
    inner = name
    for ext, enc in ENCODINGS.items():
        if name.endswith(ext):
            encoding = enc
            inner = name[: -len(ext)]
            break

    response = FileResponse(open(target, "rb"), content_type=_content_type(inner))
    if encoding:
        response["Content-Encoding"] = encoding
    for header, value in settings.GAME_RESPONSE_HEADERS.items():
        response[header] = value
    # Builds are immutable per upload except the entry page.
    response["Cache-Control"] = "no-cache" if inner.endswith(".html") else "public, max-age=3600"
    # The Arcade embeds the game in an iframe on the portfolio itself.
    response["X-Frame-Options"] = "SAMEORIGIN"
    return response
