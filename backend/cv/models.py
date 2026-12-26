"""What the CV engine keeps between requests: the last good copy of each outside source."""
from django.db import models


class SourceSnapshot(models.Model):
    """The last good fetch from GitHub or itch.io. A failed refresh keeps the old data and notes the error."""

    class Source(models.TextChoices):
        GITHUB = "github", "GitHub"
        ITCH = "itch", "itch.io"

    source = models.CharField(max_length=10, choices=Source.choices, unique=True)
    account = models.CharField(max_length=80, blank=True, help_text="The username that was read.")
    data = models.JSONField(default=list, blank=True)
    fetched_at = models.DateTimeField(null=True, blank=True, help_text="Last successful read.")
    checked_at = models.DateTimeField(null=True, blank=True, help_text="Last attempt, successful or not.")
    error = models.CharField(max_length=300, blank=True)

    class Meta:
        verbose_name = "Live source"
        verbose_name_plural = "Live sources (GitHub, itch.io)"

    def __str__(self) -> str:
        return f"{self.get_source_display()} ({self.account or 'no account'})"


class LinkedInExport(models.Model):
    """Parsed parts of a LinkedIn data export. The zip itself is never stored: it also holds messages and contacts."""

    imported_at = models.DateTimeField(auto_now_add=True)
    data = models.JSONField(default=dict, blank=True, editable=False)
    note = models.CharField(max_length=200, blank=True, editable=False)

    class Meta:
        ordering = ["-imported_at"]
        verbose_name = "LinkedIn export"
        verbose_name_plural = "LinkedIn exports"

    def __str__(self) -> str:
        return f"LinkedIn export {self.imported_at:%d %b %Y}" if self.imported_at else "LinkedIn export"

    @classmethod
    def latest(cls) -> "LinkedInExport | None":
        return cls.objects.first()
