from django.conf import settings
from django.db import models


class Game(models.Model):
    """A game shown in the Arcade. Unity WebGL builds are uploaded as a zip and played in the browser."""

    class Engine(models.TextChoices):
        UNITY = "unity", "Unity"
        UNREAL = "unreal", "Unreal"
        WEB = "web", "Web / Three.js"
        OTHER = "other", "Other"

    slug = models.SlugField(unique=True, help_text="Used in URLs, e.g. asteroid-rush.")
    title = models.CharField(max_length=120)
    engine = models.CharField(max_length=10, choices=Engine.choices, default=Engine.UNITY)
    genre = models.CharField(max_length=60, blank=True)
    blurb = models.TextField(blank=True)
    controls = models.CharField(max_length=200, blank=True)
    cover = models.ImageField(upload_to="covers/games/", blank=True)
    aspect = models.FloatField(default=16 / 9, help_text="Width / height of the game canvas.")

    build_zip = models.FileField(
        upload_to="builds/",
        blank=True,
        help_text="Zip of a WebGL build (the folder with index.html, Build/ and TemplateData/). "
        "It is extracted when you save.",
    )
    build_dir = models.CharField(max_length=200, blank=True, editable=False)
    entry_file = models.CharField(
        max_length=200,
        blank=True,
        help_text="Path of the page to open inside the build. Detected automatically (index.html).",
    )
    build_error = models.TextField(blank=True, editable=False)

    download_file = models.FileField(upload_to="downloads/", blank=True, help_text="For Unreal or desktop builds.")
    download_url = models.URLField(blank=True, help_text="Or link to an external download (itch.io, Drive).")
    video_url = models.URLField(blank=True, help_text="Embeddable video URL, e.g. https://www.youtube.com/embed/<id>.")

    published = models.BooleanField(default=True)
    order = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["order", "title"]

    def __str__(self) -> str:
        return self.title

    @property
    def play_path(self) -> str:
        """URL path that serves the build's entry page, or '' when there is no playable build."""
        if not (self.build_dir and self.entry_file):
            return ""
        return f"/play/{self.slug}/{self.entry_file}"

    @property
    def build_path(self):
        return settings.GAMES_ROOT / self.build_dir if self.build_dir else None


class Demo(models.Model):
    """A live demo in the AI Lab: a Claude chat, a web scraper, or an embedded app (Gradio, Streamlit, HF Space)."""

    class Kind(models.TextChoices):
        CHAT = "chat", "LLM chat"
        SCRAPER = "scraper", "Web scraper"
        EMBED = "embed", "Embedded app (Gradio / Streamlit / HF Space)"

    class Provider(models.TextChoices):
        DEFAULT = "", "Site default (LLM_PROVIDER in .env)"
        ANTHROPIC = "anthropic", "Claude (Anthropic)"
        GROQ = "groq", "Groq"
        MOCK = "mock", "Mock (free, canned reply)"

    class Effort(models.TextChoices):
        LOW = "low", "Low (fast, cheap)"
        MEDIUM = "medium", "Medium"
        HIGH = "high", "High"

    slug = models.SlugField(unique=True)
    title = models.CharField(max_length=120)
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.CHAT)
    tagline = models.CharField(max_length=200, blank=True)
    description = models.TextField(blank=True)
    tags = models.CharField(max_length=200, blank=True, help_text="Comma separated, e.g. Claude, Python, BeautifulSoup.")
    source_url = models.URLField(blank=True, help_text="Link to the code, e.g. a GitHub repo.")
    cover = models.ImageField(upload_to="covers/demos/", blank=True)

    # Chat and scraper-summary settings
    system_prompt = models.TextField(blank=True, help_text="Instructions for the model.")
    context = models.TextField(
        blank=True,
        help_text="Reference material the model may use, e.g. your bio and project list for an 'ask me' bot.",
    )
    starter_prompts = models.TextField(blank=True, help_text="One suggestion per line, shown as buttons.")
    provider = models.CharField(max_length=12, choices=Provider.choices, blank=True, default="")
    model = models.CharField(
        max_length=80,
        blank=True,
        help_text="Leave empty for the provider's default (claude-opus-5-5 for Claude, openai/gpt-oss-20b for Groq).",
    )
    effort = models.CharField(max_length=10, choices=Effort.choices, default=Effort.LOW)
    max_tokens = models.PositiveIntegerField(default=1024, help_text="Caps the cost of each reply.")

    # Scraper settings
    summarize = models.BooleanField(default=True, help_text="Scraper: send the page text to the model for a summary.")

    # Embed settings
    embed_url = models.URLField(blank=True, help_text="Embed: URL of the hosted app (must allow iframes).")

    rate_limit_per_hour = models.PositiveIntegerField(
        null=True, blank=True, help_text="Requests per visitor per hour. Empty uses the site default."
    )
    published = models.BooleanField(default=True)
    order = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["order", "title"]

    def __str__(self) -> str:
        return self.title

    @property
    def tag_list(self) -> list[str]:
        return [t.strip() for t in self.tags.split(",") if t.strip()]

    @property
    def starter_list(self) -> list[str]:
        return [s.strip() for s in self.starter_prompts.splitlines() if s.strip()]

    @property
    def resolved_provider(self) -> str:
        return self.provider or settings.LLM_PROVIDER

    @property
    def resolved_model(self) -> str:
        if self.model:
            return self.model
        provider = self.resolved_provider
        if provider == "groq":
            return settings.GROQ_DEFAULT_MODEL
        if provider == "mock":
            return "mock"
        return settings.LLM_DEFAULT_MODEL

    @property
    def resolved_rate_limit(self) -> int:
        return self.rate_limit_per_hour or settings.DEMO_RATE_LIMIT_PER_HOUR


class LeaderboardEntry(models.Model):
    """One submitted score from a Bastion mission. Scores come from the visitor's browser, so they are
    sanity-checked on the way in and can be hidden here if something looks wrong."""

    class Mission(models.TextChoices):
        HOLD_THE_LINE = "hold-the-line", "Hold the Line"
        SURVIVAL = "survival", "Endless Survival"

    class Difficulty(models.TextChoices):
        EASY = "easy", "Easy"
        NORMAL = "normal", "Normal"
        HARD = "hard", "Hard"

    mission = models.CharField(max_length=32, choices=Mission.choices)
    difficulty = models.CharField(max_length=8, choices=Difficulty.choices)
    name = models.CharField("Pilot name", max_length=16)
    score = models.PositiveIntegerField()
    wave = models.PositiveSmallIntegerField(default=1)
    seconds = models.PositiveIntegerField("Run length (s)", default=0)
    won = models.BooleanField(default=False)
    hidden = models.BooleanField(default=False, help_text="Hidden entries never show on the site.")
    # A salted hash, only for spotting one visitor flooding the board; the address itself is never stored.
    visitor = models.CharField(max_length=16, blank=True, editable=False)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-score", "created")
        indexes = [models.Index(fields=("mission", "difficulty", "hidden", "-score"))]
        verbose_name = "leaderboard entry"
        verbose_name_plural = "leaderboard"

    def __str__(self) -> str:
        return f"{self.name} · {self.score} ({self.get_mission_display()}, {self.get_difficulty_display()})"
