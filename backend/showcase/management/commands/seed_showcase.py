from django.core.management.base import BaseCommand

from showcase.models import Demo, Game

GAMES = [
    {
        "slug": "rocket-boost",
        "title": "Rocket Boost",
        "engine": "unity",
        "genre": "Physics flyer",
        "blurb": "Thrust and steer a rocket through three obstacle levels without touching the walls. "
        "Built while following a Unity course.",
        "controls": "Space to thrust · Left / Right arrows to rotate",
        "order": 1,
    },
    {
        "slug": "obstacle-dodge",
        "title": "Obstacle Dodge",
        "engine": "unity",
        "genre": "Obstacle course",
        "blurb": "Dodge spinners, falling blocks and projectiles on the way to the finish. My first Unity game, from a course.",
        "controls": "WASD or arrow keys to move",
        "order": 2,
    },
]

PORTFOLIO_CONTEXT = """\
Saad (Muhammad Saad Ur Rehman) is a Python automation engineer based in Multan, Pakistan, working remotely.
He builds web scrapers, data pipelines and Django platforms that run unattended on Linux servers.

Work:
- Freelance Python Automation Engineer, self-employed, May 2024 to now. US clients, mainly in real estate.
- Game Development Intern at KICS (Al-Khawarizmi Institute of Computer Science), UET Lahore, Sep 2023 to Mar 2024 (Unity, C#).
Education: BS Computer Science, UET Lahore, 2021-2025. MS Computer Science in progress.

Projects:
- Automated Property Violation Pipeline (2024 to now, sole developer): every week it pulls new code-violation cases
  from a US city's permit portal (Selenium), matches each to the property owner in county records (fast HTTP scraper),
  and emails a deduplicated Excel report. Retries, circuit breaker, nightly catch-up run, failure alerts.
  Django dashboard with run history and live logs; Celery, Redis, Nginx, systemd on a Linux VPS.
- County Lien Records OCR Pipeline (2026, sole developer): the county site blocks bots, so it uses the county's official
  public data feed. Pulls only the needed scanned pages from a ~450 MB daily archive, OCR extracts amounts, addresses,
  case and parcel numbers into a CSV, processes only new documents, tracks coverage. Django dashboard.
- Assam Healthcare website (2026, sole developer, assamhealthcare.pk): Django site for a medical-supplies distributor in
  Multan with multi-product quotation requests, competitor screening, batch catalogue importer, technical SEO,
  about 350 automated tests, self-deployed with Nginx and Gunicorn.
- Inventory Analytics & Demand Letters (2026): desktop tool that turns accounting-ledger exports into reorder reports,
  stock analysis and PDF supplier letters (pandas, Streamlit, Plotly, ReportLab).
- Delivery Diagnostics Console (Oct 2026, lead developer, with the DevInfantry team for a US client): read-only Django
  console that validates raw delivery events, classifies each delivery outcome and explains it; 76 automated tests.
- Introsort, reproduced (2026, university): C++17 implementation of Musser's 1997 introsort paper with adversarial inputs;
  on the median-of-3 killer input with 100,000 elements, quicksort took about 483 ms and introsort about 6 ms.
- Graph-based news classification (2024, university): scraping, NLTK, word graphs with networkx, graph edit distance.
- This orbital portfolio: React Three Fiber front end, Django back end, live LLM demos.
- Game prototypes in Unity: SANDTABLE: Warfront (multiplayer AR tabletop war game) and Afterglow (Android story game).
  Two small course games (Rocket Boost, Obstacle Dodge) are in the Arcade.

Skills: Python, Selenium, Requests, BeautifulSoup, pandas, OCR, Django, Django REST Framework, Celery, Redis, React,
TypeScript, SQL, Linux servers (Nginx, Gunicorn, systemd, cron), LLM APIs (Groq, Claude, OpenAI, Gemini), Unity and C#, C++.
He works only with public data and does not bypass CAPTCHAs or logins.
Open to freelance and full-time roles. Contact: saad.does.code@gmail.com, or the Experience & Contact world on this site.
"""

DEMOS = [
    {
        "slug": "ask-saad",
        "title": "Ask about Saad",
        "kind": "chat",
        "tagline": "An LLM-powered guide to my work. Ask it anything a client or recruiter would.",
        "description": "Answers questions using a short brief about my projects and skills. "
        "Streams tokens live through my Django back end (Claude or Groq).",
        "tags": "LLM API, Django, SSE streaming",
        "system_prompt": "You are the friendly guide on Saad's portfolio site. Answer questions about Saad's work "
        "using only the reference material. If the answer is not there, say you don't know and suggest "
        "contacting Saad. Keep answers under 120 words, in plain conversational English.",
        "context": PORTFOLIO_CONTEXT,
        "starter_prompts": "What does Saad automate?\nHow does he keep scrapers running?\n"
        "Has he built anything in Unity?",
        "order": 1,
    },
    {
        "slug": "site-summarizer",
        "title": "Website summarizer",
        "kind": "scraper",
        "tagline": "Paste any public URL. I scrape it, then an LLM summarises it.",
        "description": "Requests + BeautifulSoup pull the page, strip the noise and extract headings and links. "
        "The clean text goes to an LLM for a short summary. Private network addresses are blocked.",
        "tags": "Web scraping, BeautifulSoup, LLM API",
        "summarize": True,
        "order": 2,
    },
    {
        "slug": "gradio-showcase",
        "title": "Gradio app (link your own)",
        "kind": "embed",
        "tagline": "Embed any Gradio, Streamlit or Hugging Face Space demo.",
        "description": "Paste the public URL of a hosted app into this demo's Embed URL in the admin, "
        "then publish it.",
        "tags": "Gradio, Hugging Face",
        "published": False,
        "order": 3,
    },
]


class Command(BaseCommand):
    help = "Create the starter games and demos. Existing entries are left untouched."

    def handle(self, *args, **options):
        for data in GAMES:
            _, created = Game.objects.get_or_create(slug=data["slug"], defaults=data)
            self.stdout.write(f"{'created' if created else 'exists '} game {data['slug']}")
        for data in DEMOS:
            _, created = Demo.objects.get_or_create(slug=data["slug"], defaults=data)
            self.stdout.write(f"{'created' if created else 'exists '} demo {data['slug']}")
