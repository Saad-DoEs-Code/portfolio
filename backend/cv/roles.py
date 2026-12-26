"""Role profiles: how a typed role like "Backend Engineer" decides what the CV puts first.

Nothing here adds facts. Keywords only rank and pick among real entries.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

MAX_ROLE_CHARS = 60
ROLE_CHARS = re.compile(r"[^A-Za-z0-9 +#./&-]")


@dataclass(frozen=True)
class Role:
    key: str
    label: str
    aliases: tuple[str, ...]
    keywords: dict[str, int]
    custom: bool = False
    query: str = ""
    focus: str = ""  # How the summary names the kind of work.


ROLES: tuple[Role, ...] = (
    Role(
        "backend",
        "Backend Engineer",
        ("backend", "back end", "back-end", "api", "django", "server side", "python developer", "software engineer", "sde"),
        {
            "django": 3, "api": 2, "rest": 2, "celery": 3, "redis": 2, "sql": 3, "postgresql": 3, "postgres": 3,
            "linux": 2, "python": 2, "backend": 3, "back end": 3, "server": 2, "pipeline": 1, "testing": 1,
            "docker": 2, "fastapi": 3, "flask": 2, "database": 2, "vps": 1, "nginx": 2, "websocket": 2,
            "websockets": 2, "auth": 1, "platform": 1, "data validation": 1,
        },
        focus="back-end systems",
    ),
    Role(
        "game",
        "Game Developer",
        ("game", "gameplay", "unity", "unreal", "gamedev", "game dev", "graphics", "3d", "level design"),
        {
            "unity": 3, "unreal": 3, "c#": 3, "c++": 2, "three.js": 2, "glsl": 2, "shader": 2,
            "game": 3, "games": 3, "gameplay": 2, "physics": 2, "3d": 2, "webgl": 2, "jam": 2, "multiplayer": 2,
            "opengl": 2, "react three fiber": 2, "prototype": 1, "arcade": 1, "itch.io": 1,
        },
        focus="games and real-time 3D",
    ),
    Role(
        "ai",
        "AI Engineer",
        ("ai", "ml", "machine learning", "llm", "nlp", "genai", "generative", "data scientist", "deep learning", "prompt"),
        {
            "llm": 3, "llms": 3, "llm apis": 3, "nlp": 3, "ai": 3, "machine learning": 3, "ml": 2, "claude": 2,
            "gpt": 2, "groq": 2, "rag": 3, "embeddings": 2, "nltk": 2, "classifier": 2, "classification": 2,
            "ocr": 2, "pytorch": 3, "tensorflow": 3, "scikit-learn": 3, "python": 2, "agent": 2, "agents": 2,
            "chatbot": 2, "networkx": 1, "graph": 1,
        },
        focus="AI and language-model features",
    ),
    Role(
        "automation",
        "Python Automation Engineer",
        ("automation", "scraping", "scraper", "web scraping", "rpa", "bot", "etl", "python automation"),
        {
            "selenium": 3, "scraping": 3, "web scraping": 3, "scraper": 3, "beautifulsoup": 2, "requests": 2,
            "pipeline": 3, "pipelines": 3, "data pipelines": 3, "automation": 3, "ocr": 2, "pandas": 2,
            "excel": 2, "celery": 2, "python": 3, "data": 1, "etl": 3, "unattended": 2, "reports": 1,
            "pyinstaller": 1, "linux": 1,
        },
        focus="automation and data pipelines",
    ),
    Role(
        "web",
        "Full-stack Developer",
        ("full stack", "full-stack", "fullstack", "frontend", "front end", "front-end", "web", "react", "javascript", "typescript"),
        {
            "react": 3, "typescript": 3, "javascript": 3, "tailwind css": 2, "tailwind": 2, "css": 2, "html": 1,
            "django": 2, "three.js": 2, "web": 2, "website": 2, "seo": 1, "frontend": 3, "vite": 1,
            "react three fiber": 2, "rest": 1, "api": 1, "sql": 1,
        },
        focus="full-stack web products",
    ),
    Role(
        "data",
        "Data Analyst",
        ("data analyst", "analytics", "analyst", "bi", "business intelligence", "dashboard", "reporting"),
        {
            "pandas": 3, "streamlit": 3, "plotly": 3, "sql": 3, "excel": 3, "analytics": 3, "dashboard": 2,
            "reports": 2, "reportlab": 1, "data": 2, "python": 2, "data validation": 2, "visualisation": 2,
        },
        focus="data analysis and reporting",
    ),
)

GENERAL = Role(
    "general",
    "Software Engineer",
    (),
    {"python": 2, "django": 1, "automation": 1, "pipeline": 1, "react": 1, "typescript": 1, "unity": 1, "llm": 1},
    focus="software that runs on its own",
)

STOP = {"and", "the", "for", "with", "engineer", "developer", "dev", "senior", "junior", "lead", "intern", "role", "job"}


def clean_query(text: str) -> str:
    return " ".join(ROLE_CHARS.sub(" ", text or "").split())[:MAX_ROLE_CHARS].strip()


def _has(text: str, term: str) -> bool:
    return re.search(rf"(?<![a-z0-9]){re.escape(term)}(?![a-z0-9])", text) is not None


def match_role(query: str) -> Role:
    """The best role profile for a typed role. Unknown roles rank by their own words."""
    q = clean_query(query)
    low = q.lower()
    if not low:
        return GENERAL
    best, best_score = None, 0
    for role in ROLES:
        if low in {role.key, role.label.lower()}:
            return role
        score = sum(len(a) for a in role.aliases if _has(low, a))
        if score > best_score:
            best, best_score = role, score
    if best:
        return Role(best.key, best.label, best.aliases, best.keywords, query=q, focus=best.focus)
    words = [w for w in re.split(r"[^a-z0-9+#.]+", low) if len(w) >= 2 and w not in STOP]
    keywords = {**GENERAL.keywords, **{w: 3 for w in words}}
    label = " ".join(w if w.isupper() else w[:1].upper() + w[1:] for w in q.split())
    return Role("custom", label, (), keywords, custom=True, query=q, focus=f"{label} work")


def score(text: str, role: Role) -> int:
    low = (text or "").lower()
    return sum(weight for term, weight in role.keywords.items() if _has(low, term))


def suggestions() -> list[dict]:
    return [{"key": r.key, "label": r.label} for r in ROLES]
