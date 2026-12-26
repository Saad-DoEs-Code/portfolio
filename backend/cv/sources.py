"""Reads the CV's outside sources: public GitHub repos, a public itch.io page and a LinkedIn data export."""
from __future__ import annotations

import csv
import io
import logging
import os
import re
import zipfile
from datetime import timedelta
from urllib.parse import urlsplit

import requests
from bs4 import BeautifulSoup
from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

from .models import SourceSnapshot

log = logging.getLogger(__name__)

USER_AGENT = "OrbitalPortfolioCV/1.0 (+portfolio CV engine)"
GITHUB_USER = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")
ITCH_USER = re.compile(r"^[a-z0-9][a-z0-9_-]{0,62}$")


class SourceError(Exception):
    pass


# --- Which accounts ---------------------------------------------------------------------------


def _social_account(icon: str, host: str) -> str:
    from content.models import SocialLink

    for link in SocialLink.objects.filter(icon=icon, profile_id=1):
        parts = urlsplit(link.url if "://" in link.url else "https://" + link.url)
        netloc = (parts.hostname or "").lower()
        if icon == "itch" and netloc.endswith(".itch.io") and netloc != "www.itch.io":
            return netloc.removesuffix(".itch.io")
        if netloc in {host, "www." + host}:
            first = parts.path.strip("/").split("/")[0]
            if first:
                return first
    return ""


def github_account() -> str:
    name = os.getenv("GITHUB_USERNAME", "").strip() or _social_account("github", "github.com")
    return name if GITHUB_USER.match(name) else ""


def itch_account() -> str:
    name = (os.getenv("ITCH_USERNAME", "").strip() or _social_account("itch", "itch.io")).lower()
    return name if ITCH_USER.match(name) else ""


# --- GitHub -----------------------------------------------------------------------------------


def fetch_github(user: str) -> list[dict]:
    headers = {"Accept": "application/vnd.github+json", "User-Agent": USER_AGENT, "X-GitHub-Api-Version": "2022-11-28"}
    token = os.getenv("GITHUB_TOKEN", "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        res = requests.get(
            f"https://api.github.com/users/{user}/repos",
            params={"per_page": 100, "sort": "pushed", "type": "owner"},
            headers=headers,
            timeout=settings.CV_SOURCE_TIMEOUT,
        )
    except requests.RequestException as exc:
        raise SourceError("Could not reach GitHub.") from exc
    if res.status_code == 404:
        raise SourceError(f"GitHub has no user called {user}.")
    if res.status_code in {403, 429} and res.headers.get("X-RateLimit-Remaining") == "0":
        raise SourceError("GitHub's hourly limit was reached. It will be read again later (a GITHUB_TOKEN raises the limit).")
    if res.status_code != 200:
        raise SourceError(f"GitHub answered {res.status_code}.")
    repos = []
    for r in res.json():
        if not isinstance(r, dict) or r.get("fork") or r.get("private"):
            continue
        repos.append(
            {
                "name": str(r.get("name", ""))[:100],
                "description": str(r.get("description") or "")[:300],
                "url": str(r.get("html_url", "")),
                "homepage": str(r.get("homepage") or "")[:300],
                "language": str(r.get("language") or ""),
                "topics": [str(t) for t in (r.get("topics") or [])][:12],
                "stars": int(r.get("stargazers_count") or 0),
                "archived": bool(r.get("archived")),
                "pushed": str(r.get("pushed_at") or "")[:10],
                "created": str(r.get("created_at") or "")[:10],
            }
        )
    return repos


# --- itch.io ----------------------------------------------------------------------------------


def parse_itch(html: str, user: str) -> list[dict]:
    soup = BeautifulSoup(html, "html.parser")
    games = []
    for cell in soup.select(".game_cell"):
        link = cell.select_one("a.title, .game_title a, a.game_link")
        title = (link.get_text(" ", strip=True) if link else "").strip()
        if not title:
            continue
        url = str(link.get("href", "")) if link else ""
        if not url.startswith("https://") or not (urlsplit(url).hostname or "").endswith(".itch.io"):
            url = f"https://{user}.itch.io/"
        text = cell.select_one(".game_text")
        blurb = (text.get("title") or text.get_text(" ", strip=True)) if text else ""
        genre = cell.select_one(".game_genre")
        platforms = [s.get("title", "") for s in cell.select(".game_platform [title]")]
        games.append(
            {
                "title": title[:120],
                "url": url[:300],
                "blurb": str(blurb)[:300],
                "genre": genre.get_text(" ", strip=True)[:60] if genre else "",
                "platforms": [p for p in platforms if p][:6],
            }
        )
    return games


def fetch_itch(user: str) -> list[dict]:
    try:
        res = requests.get(
            f"https://{user}.itch.io/", headers={"User-Agent": USER_AGENT}, timeout=settings.CV_SOURCE_TIMEOUT
        )
    except requests.RequestException as exc:
        raise SourceError("Could not reach itch.io.") from exc
    if res.status_code == 404:
        raise SourceError(f"itch.io has no page for {user}.")
    if res.status_code != 200:
        raise SourceError(f"itch.io answered {res.status_code}.")
    return parse_itch(res.text[:2_000_000], user)


# --- Snapshots --------------------------------------------------------------------------------

FETCHERS = {"github": (github_account, fetch_github), "itch": (itch_account, fetch_itch)}


def refresh(source: str, force: bool = False) -> SourceSnapshot | None:
    """Re-reads a source when its copy is older than CV_REFRESH_HOURS. Returns None when no account is set."""
    account_of, fetch = FETCHERS[source]
    account = account_of()
    if not account:
        return None
    snap, _ = SourceSnapshot.objects.get_or_create(source=source)
    now = timezone.now()
    # After a failure, try again sooner than the normal refresh interval.
    wait = timedelta(hours=settings.CV_REFRESH_HOURS) if not snap.error else timedelta(minutes=30)
    fresh = snap.checked_at and now - snap.checked_at < wait
    if fresh and snap.account == account and not force:
        return snap
    # One worker refreshes at a time; the others keep serving the last copy.
    if not cache.add(f"cv-refresh:{source}", 1, timeout=60):
        return snap
    if snap.account != account:
        # A different account: the old copy belongs to someone else.
        snap.account, snap.data, snap.fetched_at = account, [], None
    try:
        snap.data, snap.fetched_at, snap.error = fetch(account), now, ""
    except SourceError as exc:
        snap.error = str(exc)[:300]
        log.warning("CV source %s failed: %s", source, exc)
    except (ValueError, TypeError, KeyError) as exc:
        snap.error = "Unexpected answer."
        log.warning("CV source %s returned something unexpected: %s", source, exc)
    finally:
        cache.delete(f"cv-refresh:{source}")
    snap.checked_at = now
    snap.save()
    return snap


# --- LinkedIn export --------------------------------------------------------------------------

# Only these files are read, and only these columns kept. The rest of the export never leaves memory.
LINKEDIN_FILES = {
    "profile.csv": ("profile", ["First Name", "Last Name", "Headline", "Summary"]),
    "positions.csv": ("positions", ["Company Name", "Title", "Description", "Location", "Started On", "Finished On"]),
    "education.csv": ("education", ["School Name", "Start Date", "End Date", "Notes", "Degree Name", "Activities"]),
    "skills.csv": ("skills", ["Name"]),
    "certifications.csv": ("certifications", ["Name", "Url", "Authority", "Started On", "Finished On"]),
    "projects.csv": ("projects", ["Title", "Description", "Url", "Started On", "Finished On"]),
    "honors.csv": ("honors", ["Title", "Description", "Issued On"]),
    "languages.csv": ("languages", ["Name", "Proficiency"]),
}
MAX_EXPORT_BYTES = 200 * 1024 * 1024
MAX_MEMBER_BYTES = 2 * 1024 * 1024


def _read_csv(raw: bytes, columns: list[str]) -> list[dict]:
    text = raw.decode("utf-8-sig", errors="replace")
    lines = text.splitlines()
    # Some LinkedIn files start with a note above the header row.
    start = next((i for i, line in enumerate(lines[:10]) if columns[0] in line), 0)
    rows = []
    for row in csv.DictReader(io.StringIO("\n".join(lines[start:]))):
        kept = {c: " ".join(str(row.get(c) or "").split()) if c not in {"Description", "Summary"} else str(row.get(c) or "").strip() for c in columns}
        if any(kept.values()):
            rows.append(kept)
        if len(rows) >= 200:
            break
    return rows


def parse_linkedin_export(upload) -> tuple[dict, str]:
    """Reads a LinkedIn 'Get a copy of your data' zip. Returns the kept data and a one-line note."""
    if getattr(upload, "size", 0) > MAX_EXPORT_BYTES:
        raise SourceError("That file is too large for a LinkedIn export.")
    try:
        zf = zipfile.ZipFile(upload)
    except zipfile.BadZipFile as exc:
        raise SourceError("That is not a zip file. Upload the zip LinkedIn emails you.") from exc
    data: dict = {}
    with zf:
        for info in zf.infolist():
            base = info.filename.replace("\\", "/").rsplit("/", 1)[-1].lower()
            if base not in LINKEDIN_FILES or info.file_size > MAX_MEMBER_BYTES:
                continue
            key, columns = LINKEDIN_FILES[base]
            data[key] = _read_csv(zf.read(info), columns)
    if not data.get("positions") and not data.get("education") and not data.get("skills"):
        raise SourceError("No positions, education or skills found. Is this the LinkedIn data export?")
    profile = (data.pop("profile", None) or [{}])[0]
    data["profile"] = {
        "name": " ".join(x for x in [profile.get("First Name", ""), profile.get("Last Name", "")] if x),
        "headline": profile.get("Headline", ""),
        "summary": profile.get("Summary", ""),
    }
    counts = [f"{len(data[k])} {k}" for k in ("positions", "education", "skills", "certifications", "projects") if data.get(k)]
    return data, "Read " + ", ".join(counts) + "."
