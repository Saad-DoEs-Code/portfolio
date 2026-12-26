"""Everything the portfolio displays, editable in the admin and served by /api/content/."""
from django.core.validators import RegexValidator
from django.db import models

hex_color = RegexValidator(r"^#[0-9a-fA-F]{6}$", "Use a hex colour like #4f2bd6.")


def lines(text: str) -> list[str]:
    return [line.strip() for line in text.splitlines() if line.strip()]


def paragraphs(text: str) -> list[str]:
    return [" ".join(p.split()) for p in text.replace("\r\n", "\n").split("\n\n") if p.strip()]


class Ordered(models.Model):
    order = models.PositiveIntegerField(default=0, help_text="Lower numbers come first.")

    class Meta:
        abstract = True
        ordering = ["order", "id"]


class SiteProfile(models.Model):
    """Single row: who you are, plus every bit of page copy that isn't a list."""

    # Identity
    name = models.CharField(max_length=80, default="Saad")
    handle = models.CharField(max_length=80, blank=True)
    full_name = models.CharField(max_length=120, blank=True, help_text="Your full name, for the top of the generated CV.")
    title = models.CharField(max_length=160, help_text="Shown under your name everywhere.")
    tagline = models.CharField(max_length=200, help_text="One line. Big on the main menu.")
    bio = models.TextField(help_text="Separate paragraphs with a blank line.")
    location = models.CharField(max_length=120, blank=True)
    email = models.EmailField(help_text="Where the contact form sends people.")
    avatar = models.ImageField(upload_to="profile/", blank=True)
    resume_file = models.FileField(upload_to="profile/", blank=True, help_text="Upload a PDF…")
    resume_url = models.URLField(blank=True, help_text="…or link to one.")
    off_duty = models.TextField(blank=True, help_text="About page list. One item per line.")

    # Main menu and page
    menu_label = models.CharField(max_length=80, default="Orbital portfolio", help_text="Small text, top left of the menu.")
    menu_intro = models.CharField(
        max_length=300, default="A small solar system of my work. Each world is a section.",
        help_text="Sentence under the tagline on the main menu.",
    )
    meta_description = models.CharField(max_length=300, blank=True, help_text="Search engine and link preview text.")

    # Section copy
    about_links_heading = models.CharField(max_length=60, default="Links")
    about_extra_heading = models.CharField(max_length=60, default="Off duty")
    arcade_intro = models.TextField(blank=True)
    lab_intro = models.TextField(blank=True)
    vault_intro = models.TextField(blank=True)
    contact_heading = models.CharField(max_length=60, default="Say hello")
    contact_note = models.CharField(max_length=200, default="Opens your mail app for now.")
    contact_elsewhere_heading = models.CharField(max_length=60, default="Elsewhere")

    # Play
    comet_name = models.CharField(max_length=60, default="Comet Wren")
    fragments_to_unlock = models.PositiveSmallIntegerField(default=10, help_text="Ore fragments that reveal the Vault.")

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Site profile and copy"
        verbose_name_plural = "Site profile and copy"

    def __str__(self) -> str:
        return f"{self.name} · {self.title}"

    def save(self, *args, **kwargs):
        self.pk = 1  # singleton
        super().save(*args, **kwargs)

    @classmethod
    def load(cls) -> "SiteProfile | None":
        return cls.objects.filter(pk=1).first()


class SocialLink(Ordered):
    class Icon(models.TextChoices):
        GITHUB = "github", "GitHub"
        LINKEDIN = "linkedin", "LinkedIn"
        ITCH = "itch", "itch.io"
        YOUTUBE = "youtube", "YouTube"
        X = "x", "X"
        MAIL = "mail", "Email"
        OTHER = "other", "Other"

    profile = models.ForeignKey(SiteProfile, on_delete=models.CASCADE, related_name="socials")
    label = models.CharField(max_length=40)
    url = models.CharField(max_length=300, help_text="A web link, or mailto:you@example.com.")
    icon = models.CharField(max_length=10, choices=Icon.choices, default=Icon.OTHER)

    class Meta(Ordered.Meta):
        pass

    def __str__(self) -> str:
        return self.label


class World(models.Model):
    """Name, wording and colours of a world. Orbit sizes and speeds stay in code."""

    class Section(models.TextChoices):
        ABOUT = "about", "About"
        SKILLS = "skills", "Skills"
        ARCADE = "arcade", "Arcade"
        LAB = "lab", "AI Lab"
        PROJECTS = "projects", "Projects"
        EXPERIENCE = "experience", "Experience & Contact"
        VAULT = "vault", "Vault (hidden)"

    section = models.CharField(max_length=12, choices=Section.choices, unique=True)
    name = models.CharField(max_length=40, help_text="The planet's name, e.g. Terra Nova.")
    label = models.CharField(max_length=40, help_text="What the section is, e.g. About.")
    tagline = models.CharField(max_length=160, blank=True)
    color_a = models.CharField(max_length=7, validators=[hex_color], help_text="Base colour (ocean, bands, rock).")
    color_b = models.CharField(max_length=7, validators=[hex_color], help_text="Second colour (land, bands, lava).")
    color_c = models.CharField(max_length=7, validators=[hex_color], help_text="Highlights (ice, storms, hot spots).")
    atmosphere = models.CharField(max_length=7, validators=[hex_color], help_text="Glow and label colour.")

    class Meta:
        ordering = ["id"]

    def __str__(self) -> str:
        return f"{self.name} ({self.get_section_display()})"


class Project(Ordered):
    class Engine(models.TextChoices):
        PYTHON = "Python", "Python"
        WEB = "Web", "Web"
        CPP = "C++", "C++"
        UNITY = "Unity", "Unity"
        UNREAL = "Unreal", "Unreal"
        OTHER = "Other", "Other"

    slug = models.SlugField(unique=True)
    title = models.CharField(max_length=120)
    engine = models.CharField("Type", max_length=10, choices=Engine.choices, default=Engine.PYTHON)
    role = models.CharField(max_length=120, blank=True)
    year = models.CharField(max_length=20, blank=True)
    summary = models.TextField()
    highlights = models.TextField(blank=True, help_text="One per line.")
    tags = models.CharField(max_length=200, blank=True, help_text="Comma separated.")
    image = models.ImageField(upload_to="projects/", blank=True)
    featured = models.BooleanField(default=False)
    published = models.BooleanField(default=True)

    def __str__(self) -> str:
        return self.title


class ProjectLink(Ordered):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="links")
    label = models.CharField(max_length=60)
    url = models.CharField(max_length=300, help_text="A web link, or #arcade to fly to the Arcade.")

    def __str__(self) -> str:
        return self.label


class SkillGroup(Ordered):
    name = models.CharField(max_length=60)

    def __str__(self) -> str:
        return self.name


class Skill(Ordered):
    group = models.ForeignKey(SkillGroup, on_delete=models.CASCADE, related_name="items")
    name = models.CharField(max_length=60)
    note = models.CharField(max_length=200, blank=True, help_text="Years, what you shipped with it, or how you use it.")

    def __str__(self) -> str:
        return self.name


class ExperienceItem(Ordered):
    class Kind(models.TextChoices):
        WORK = "work", "Work"
        EDUCATION = "education", "Education"
        AWARD = "award", "Award"

    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.WORK)
    org = models.CharField("Organisation", max_length=120)
    role = models.CharField(max_length=120)
    period = models.CharField(max_length=60, help_text="e.g. 2023 - Present")
    summary = models.TextField(blank=True)
    bullets = models.TextField(blank=True, help_text="One per line.")
    published = models.BooleanField(default=True)

    class Meta(Ordered.Meta):
        verbose_name = "Experience entry"
        verbose_name_plural = "Experience"

    def __str__(self) -> str:
        return f"{self.role} · {self.org}"


class SideProject(Ordered):
    class Status(models.TextChoices):
        SHIPPED = "shipped", "Shipped"
        PROTOTYPE = "prototype", "Prototype"
        ABANDONED = "abandoned", "Shelved"
        JAM = "jam", "Game jam"

    slug = models.SlugField(unique=True)
    title = models.CharField(max_length=120)
    when = models.CharField(max_length=60, blank=True)
    blurb = models.TextField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PROTOTYPE)
    url = models.URLField(blank=True)
    published = models.BooleanField(default=True)

    class Meta(Ordered.Meta):
        verbose_name = "Vault side project"

    def __str__(self) -> str:
        return self.title
