from django.core.management.base import BaseCommand

from showcase.models import Demo, Game

GAMES = [
    {
        "slug": "asteroid-rush",
        "title": "Asteroid Rush",
        "engine": "unity",
        "genre": "Arcade shooter",
        "blurb": "Break rocks, chase combos, survive the swarm. Short runs, big scores.",
        "controls": "WASD to move · Mouse to aim · Click to fire",
        "order": 1,
    },
    {
        "slug": "orbit-sim",
        "title": "Orbit Sim",
        "engine": "unity",
        "genre": "Sandbox",
        "blurb": "Build a solar system by hand and see if it survives.",
        "controls": "Click to place · Drag for velocity · Scroll to zoom",
        "order": 2,
    },
    {
        "slug": "hollow-reach",
        "title": "Hollow Reach",
        "engine": "unreal",
        "genre": "Exploration",
        "blurb": "Walk the dark corridors of a mining station that should have been abandoned.",
        "controls": "WASD · Mouse · E to interact",
        "order": 3,
    },
]

PORTFOLIO_CONTEXT = """\
Saad is a software engineer who builds games and interactive experiences in Unity and Unreal Engine.
Focus areas: gameplay systems, physics and vehicles, procedural generation, performance, editor tooling.
Also works with LLMs (completed Ed Donner's LLM Engineering course) and web scraping, and builds Django back ends.
Languages: C#, C++, TypeScript, Python, HLSL/GLSL.
Selected projects: Asteroid Rush (Unity arcade shooter, WebGL), Hollow Reach (Unreal 5 exploration prototype),
Orbit Sim (Unity n-body gravity sandbox), Tower Tides (48-hour game jam), and this orbital portfolio
(React Three Fiber, custom shaders, Django back end).
Open to freelance and full-time roles. Contact through the Experience & Contact world on this site.
"""

DEMOS = [
    {
        "slug": "ask-saad",
        "title": "Ask about Saad",
        "kind": "chat",
        "tagline": "An LLM-powered guide to my work. Ask it anything a recruiter would.",
        "description": "Answers questions using a short brief about my projects and skills. "
        "Streams tokens live through my Django back end (Claude or Groq).",
        "tags": "LLM API, Django, SSE streaming",
        "system_prompt": "You are the friendly guide on Saad's portfolio site. Answer questions about Saad's work "
        "using only the reference material. If the answer is not there, say you don't know and suggest "
        "contacting Saad. Keep answers under 120 words, in plain conversational English.",
        "context": PORTFOLIO_CONTEXT,
        "starter_prompts": "What kind of games does Saad build?\nHas he shipped anything with Unreal?\n"
        "What does he do with LLMs?",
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
