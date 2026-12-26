"""Compiles the CV at request time from every source, then curates it for a role.

Sources, most trusted first:
  1. the portfolio admin (profile, experience, projects, skills) — hand-written and checked;
  2. the latest LinkedIn data export uploaded in the admin;
  3. public GitHub repos and the public itch.io page, re-read every few hours;
  4. games published in the site's Arcade.
The curation step only ranks, picks and trims. It never writes new facts.
"""
from __future__ import annotations

import hashlib
import json
import re
from datetime import date

from django.conf import settings
from django.utils import timezone

from content.models import ExperienceItem, Project, SiteProfile, SkillGroup, lines, paragraphs
from showcase.models import Game

from . import sources
from .models import LinkedInExport, SourceSnapshot
from .roles import GENERAL, Role, score, suggestions

MONTHS = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
PROJECT_SLOTS = 4
MORE_REPOS = 4
BULLETS_PER_JOB = 4
SKILL_GROUPS = 5


# --- Small helpers ----------------------------------------------------------------------------


def _norm(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()


def _tokens(text: str) -> set[str]:
    return {t for t in _norm(text).split() if len(t) > 2 and t not in {"the", "and", "for", "of", "university"}}


def _same(a: str, b: str) -> bool:
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return False
    return len(ta & tb) / min(len(ta), len(tb)) >= 0.6


def _start(period: str) -> tuple[int, int]:
    """(year, month) a period starts in, for sorting. Unknown sorts last."""
    m = re.search(r"([A-Za-z]{3})[a-z]*\.?\s+(\d{4})", period or "")
    if m and m.group(1).lower() in MONTHS:
        return int(m.group(2)), MONTHS[m.group(1).lower()]
    y = re.search(r"(\d{4})", period or "")
    return (int(y.group(1)), 1) if y else (0, 0)


def _period(start: str, end: str) -> str:
    start, end = (start or "").strip(), (end or "").strip()
    if not start and not end:
        return ""
    return f"{start} - {end or 'Present'}" if start else end


def _bullets(text: str) -> list[str]:
    out = []
    for line in re.split(r"[\n\r]+|(?:^|\s)[•▪●◦]\s+", text or ""):
        line = line.strip(" -–•\t")
        if len(line) > 3:
            out.append(" ".join(line.split()))
    return out


def _repo_title(name: str) -> str:
    words = re.split(r"[-_\s]+", name)
    return " ".join(w if any(c.isupper() for c in w[1:]) or w.isupper() else w[:1].upper() + w[1:] for w in words if w)


def _months_ago(day: str) -> int:
    try:
        d = date.fromisoformat(day)
    except ValueError:
        return 999
    today = timezone.now().date()
    return (today.year - d.year) * 12 + today.month - d.month


# --- 1. Gather facts --------------------------------------------------------------------------


def gather(refresh: bool = True) -> dict:
    """Every verified fact the CV may use, merged from all sources."""
    if refresh:
        for name in sources.FETCHERS:
            sources.refresh(name)
    profile = SiteProfile.objects.prefetch_related("socials").filter(pk=1).first()
    linked = LinkedInExport.latest()
    li = linked.data if linked else {}
    snaps = {s.source: s for s in SourceSnapshot.objects.all()}

    # Header
    li_profile = li.get("profile") or {}
    name = (getattr(profile, "full_name", "") if profile else "") or li_profile.get("name") or (profile.name if profile else "")
    links = []
    if profile:
        for s in profile.socials.all():
            if s.icon != "mail":
                links.append({"label": s.get_icon_display() if s.icon != "other" else s.label, "url": s.url})
    header = {
        "name": name,
        "title": profile.title if profile else li_profile.get("headline", ""),
        "location": profile.location if profile else "",
        "email": profile.email if profile else "",
        "links": links,
        "bio": paragraphs(profile.bio) if profile else [],
    }

    # Experience and education: the admin first, LinkedIn fills gaps and adds what is missing.
    work, education, awards = [], [], []
    for e in ExperienceItem.objects.filter(published=True):
        item = {"org": e.org, "role": e.role, "period": e.period, "location": "", "summary": e.summary, "bullets": lines(e.bullets), "source": "portfolio"}
        {"work": work, "education": education, "award": awards}[e.kind].append(item)
    for p in li.get("positions", []):
        org, role = p.get("Company Name", ""), p.get("Title", "")
        match = next((w for w in work if _same(w["org"], org) or (_same(w["role"], role) and _same(w["org"] + " " + w["role"], org + " " + role))), None)
        bullets = _bullets(p.get("Description", ""))
        if match:
            if not match["bullets"] and bullets:
                match["bullets"] = bullets
            match["location"] = match["location"] or p.get("Location", "")
            continue
        work.append({"org": org, "role": role, "period": _period(p.get("Started On", ""), p.get("Finished On", "")), "location": p.get("Location", ""), "summary": "", "bullets": bullets, "source": "linkedin"})
    for ed in li.get("education", []):
        school, degree = ed.get("School Name", ""), ed.get("Degree Name", "")
        if any(_same(x["org"], school) for x in education):
            continue
        education.append({"org": school, "role": degree, "period": _period(ed.get("Start Date", ""), ed.get("End Date", "")), "summary": ed.get("Notes", ""), "bullets": [], "source": "linkedin"})
    for h in li.get("honors", []):
        if not any(_same(a["role"], h.get("Title", "")) for a in awards):
            awards.append({"org": "", "role": h.get("Title", ""), "period": h.get("Issued On", ""), "summary": h.get("Description", ""), "bullets": [], "source": "linkedin"})
    present = lambda w: "present" in w["period"].lower()  # noqa: E731
    work.sort(key=lambda w: (present(w), _start(w["period"])), reverse=True)

    # Projects: the admin's write-ups, then GitHub repos and games that are not already among them.
    projects = []
    for p in Project.objects.filter(published=True).prefetch_related("links"):
        urls = [l.url for l in p.links.all()]
        projects.append(
            {
                "title": p.title, "kind": "project", "year": p.year, "role": p.role,
                "summary": p.summary, "bullets": lines(p.highlights),
                "tags": [t.strip() for t in p.tags.split(",") if t.strip()], "engine": p.engine,
                "url": next((u for u in urls if u.startswith("http")), ""), "urls": urls,
                "featured": p.featured, "slug": p.slug, "source": "portfolio",
            }
        )
    for g in Game.objects.filter(published=True):
        if any(_same(x["title"], g.title) for x in projects):
            continue
        projects.append(
            {
                "title": g.title, "kind": "game", "year": "", "role": "", "summary": g.blurb, "bullets": [],
                "tags": [t for t in [g.get_engine_display(), g.genre, "game"] if t], "engine": g.get_engine_display(),
                "url": g.download_url or "", "urls": [], "featured": False, "slug": g.slug, "source": "arcade", "playable": True,
            }
        )
    itch = snaps.get("itch")
    for g in (itch.data if itch else []) or []:
        same = next((x for x in projects if _same(x["title"], g["title"])), None)
        if same:
            same["url"] = same["url"] or g["url"]
            continue
        projects.append(
            {
                "title": g["title"], "kind": "game", "year": "", "role": "", "summary": g.get("blurb", ""), "bullets": [],
                "tags": [t for t in [g.get("genre", ""), *g.get("platforms", []), "game", "itch.io"] if t], "engine": "",
                "url": g["url"], "urls": [], "featured": False, "slug": "", "source": "itch",
            }
        )
    for p in li.get("projects", []):
        if p.get("Title") and not any(_same(x["title"], p["Title"]) for x in projects):
            projects.append(
                {
                    "title": p["Title"], "kind": "project", "year": _period(p.get("Started On", ""), p.get("Finished On", "")),
                    "role": "", "summary": p.get("Description", ""), "bullets": [], "tags": [], "engine": "",
                    "url": p.get("Url", ""), "urls": [], "featured": False, "slug": "", "source": "linkedin",
                }
            )
    repos = []
    gh = snaps.get("github")
    for r in (gh.data if gh else []) or []:
        linked_to = next(
            (x for x in projects if r["url"] in x["urls"] or r["url"] == x["url"] or _norm(r["name"]) == _norm(x["slug"]) or _same(r["name"], x["title"])),
            None,
        )
        if linked_to:
            linked_to["url"] = linked_to["url"] or r["url"]
            linked_to.setdefault("pushed", r["pushed"])
            continue
        if r["name"].lower() == (gh.account or "").lower():
            continue  # the profile README repo
        repos.append(
            {
                "title": _repo_title(r["name"]), "kind": "repo", "year": r["pushed"][:4], "role": "",
                "summary": r["description"], "bullets": [], "tags": [t for t in [r["language"], *r["topics"]] if t],
                "engine": r["language"], "url": r["url"], "urls": [], "featured": False, "slug": r["name"],
                "pushed": r["pushed"], "archived": r["archived"], "source": "github",
            }
        )

    # Skills: the admin's groups, plus LinkedIn skills not already listed.
    skills = [{"group": g.name, "items": [s.name for s in g.items.all()]} for g in SkillGroup.objects.prefetch_related("items")]
    known = {_norm(i) for g in skills for i in g["items"]}
    extra = [s["Name"] for s in li.get("skills", []) if s.get("Name") and _norm(s["Name"]) not in known and not any(_norm(s["Name"]) in k or k in _norm(s["Name"]) for k in known)]
    if extra:
        skills.append({"group": "More", "items": extra[:30]})

    certs = [
        {"name": c.get("Name", ""), "by": c.get("Authority", ""), "when": c.get("Started On", ""), "url": c.get("Url", "")}
        for c in li.get("certifications", [])
        if c.get("Name")
    ]
    languages = [f"{l['Name']} ({l['Proficiency']})" if l.get("Proficiency") else l["Name"] for l in li.get("languages", []) if l.get("Name")]

    def status(key: str, label: str, snap) -> dict:
        if snap is None:
            return {"id": key, "label": label, "ok": False, "updated": None, "count": 0, "note": "Not set up"}
        return {
            "id": key, "label": label, "ok": bool(snap.fetched_at) and not snap.error,
            "updated": snap.fetched_at.isoformat() if snap.fetched_at else None,
            "count": len(snap.data or []), "note": snap.error or "",
        }

    source_list = [
        {"id": "portfolio", "label": "Portfolio", "ok": profile is not None, "updated": profile.updated_at.isoformat() if profile else None, "count": len(projects), "note": ""},
        status("github", "GitHub", gh if sources.github_account() else None),
        {
            "id": "linkedin", "label": "LinkedIn", "ok": linked is not None,
            "updated": linked.imported_at.isoformat() if linked else None, "count": len(li.get("positions", [])),
            "note": "" if linked else "No export uploaded yet",
        },
        status("itch", "itch.io", itch if sources.itch_account() else None),
    ]
    return {
        "header": header, "work": work, "education": education, "awards": awards, "projects": projects,
        "repos": repos, "skills": skills, "certifications": certs, "languages": languages, "sources": source_list,
    }


# --- 2. Curate for a role ---------------------------------------------------------------------


def _project_score(p: dict, role: Role) -> int:
    text = " ".join([p["title"], p["summary"], " ".join(p["bullets"]), " ".join(p["tags"]), p.get("engine", ""), p.get("role", "")])
    s = score(text, role) * 2
    if s == 0:
        return 0
    if p["featured"]:
        s += 3
    if p["source"] in {"portfolio", "arcade"}:
        s += 2  # written up and checked by hand
    if p.get("pushed") and _months_ago(p["pushed"]) <= 12:
        s += 1
    if p.get("archived"):
        s -= 1
    if not p["summary"]:
        s -= 2
    return s


def curate(facts: dict, role: Role) -> dict:
    # Projects: best matches first. Fill empty slots with featured work so the CV is never thin.
    pool = facts["projects"] + facts["repos"]
    ranked = sorted(pool, key=lambda p: (_project_score(p, role), p["featured"], p.get("pushed", "")), reverse=True)
    chosen = [p for p in ranked if _project_score(p, role) > 0][:PROJECT_SLOTS]
    for p in sorted(facts["projects"], key=lambda p: not p["featured"]):
        if len(chosen) >= PROJECT_SLOTS:
            break
        if p not in chosen and p["summary"]:
            chosen.append(p)
    more = [r for r in ranked if r["kind"] == "repo" and r not in chosen and r["summary"] and _project_score(r, role) > 0][:MORE_REPOS]

    # Skills: groups and items in order of relevance; unrelated groups drop off the end.
    groups = []
    for g in facts["skills"]:
        items = sorted(g["items"], key=lambda i: -score(i, role))
        if g["group"] == "More":
            items = [i for i in items if score(i, role) > 0][:8]
        if items:
            groups.append({"group": g["group"], "items": items, "_s": score(g["group"] + " " + " ".join(items), role)})
    groups.sort(key=lambda g: -g["_s"])
    skills = [{"group": g["group"], "items": g["items"]} for g in groups[:SKILL_GROUPS]]

    # Experience: every job stays; its bullets are reordered for the role and trimmed.
    experience = []
    for w in facts["work"]:
        bullets = sorted(w["bullets"], key=lambda b: -score(b, role))[:BULLETS_PER_JOB]
        experience.append({"org": w["org"], "role": w["role"], "period": w["period"], "location": w["location"], "summary": w["summary"], "bullets": bullets})

    def card(p: dict) -> dict:
        bullets = sorted(p["bullets"], key=lambda b: -score(b, role))[:2]
        kind_note = {"game": "Game", "repo": "GitHub"}.get(p["kind"], "")
        sub: dict[str, str] = {}
        for t in [kind_note, *p["tags"]]:
            if t and t.lower() not in sub and t.lower() not in {"itch.io"}:
                sub[t.lower()] = t
        return {"title": p["title"], "kind": p["kind"], "subtitle": " · ".join(list(sub.values())[:5]), "year": p["year"], "summary": p["summary"], "bullets": bullets, "url": p["url"], "source": p["source"]}

    matched = any(_project_score(p, role) > 0 for p in pool) or any(g["_s"] > 0 for g in groups)
    if role.custom:
        own = [w for w in role.keywords if w not in GENERAL.keywords]
        matched = any(score(" ".join([p["title"], p["summary"], " ".join(p["tags"])]), Role("x", "", (), {w: 1 for w in own})) for p in pool) or any(score(i, Role("x", "", (), {w: 1 for w in own})) for g in facts["skills"] for i in g["items"])
    top_skills = [i for g in skills for i in g["items"] if score(i, role) > 0][:5] or [i for g in skills for i in g["items"]][:5]
    return {
        "headline": role.label if role.key != "general" and matched else (facts["header"]["title"] or role.label),
        "_matched": matched,
        "skills": skills,
        "experience": experience,
        "projects": [card(p) for p in chosen],
        "moreRepos": [{"title": r["title"], "url": r["url"], "summary": r["summary"]} for r in more],
        "education": [{"org": e["org"], "role": e["role"], "period": e["period"], "note": e["summary"]} for e in facts["education"]],
        "awards": [{"title": a["role"], "org": a["org"], "period": a["period"], "note": a["summary"]} for a in facts["awards"]],
        "certifications": facts["certifications"][:6],
        "languages": facts["languages"],
        "_topSkills": top_skills,
    }


def _join(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def template_summary(facts: dict, cv: dict, role: Role) -> str:
    """A plain summary built only from facts. Used when the AI is off, busy or gives something unsafe."""
    title = (facts["header"]["title"] or "Software developer").rstrip(".")
    parts = [title[:1].upper() + title[1:] + "."]
    current = next((w for w in facts["work"] if "present" in w["period"].lower()), None)
    if current and not _same(current["role"], title):
        at = "" if current["org"].lower() in {"self-employed", "freelance", ""} else f" at {current['org']}"
        parts.append(f"Currently {current['role']}{at}.")
    names = [p["title"] for p in cv["projects"][:3]]
    if names:
        lead = f"Work relevant to {role.focus} includes" if cv.get("_matched", True) else "Selected work includes"
        parts.append(f"{lead} {_join(names)}.")
    if cv["_topSkills"]:
        parts.append("Main tools: " + ", ".join(cv["_topSkills"]) + ".")
    return " ".join(parts)


def fingerprint(facts: dict, role: Role) -> str:
    body = json.dumps({k: v for k, v in facts.items() if k != "sources"}, sort_keys=True, default=str)
    return hashlib.sha256(f"{role.key}|{role.label.lower()}|{body}".encode()).hexdigest()[:24]


def build(role: Role, request=None, use_ai: bool = True, wait_for_ai: bool = True) -> dict:
    """use_ai=False: template summary only. wait_for_ai=False: use an AI summary only if one is cached."""
    from .summary import summarise

    facts = gather()
    cv = curate(facts, role)
    fallback = template_summary(facts, cv, role)
    summary, how = summarise(facts, cv, role, fallback, request=request, cached_only=not wait_for_ai) if use_ai else (fallback, "template")
    cv.pop("_topSkills")
    matched = cv.pop("_matched")
    header = {k: v for k, v in facts["header"].items() if k != "bio"}
    return {
        "role": {"key": role.key, "label": role.label, "custom": role.custom, "query": role.query, "matched": matched},
        "suggestions": suggestions(),
        "generatedAt": timezone.now().isoformat(),
        "version": fingerprint(facts, role),
        "summarySource": how,
        "sources": facts["sources"],
        "header": header,
        "summary": summary,
        **cv,
        "site": getattr(settings, "CV_SITE_URL", ""),
    }
