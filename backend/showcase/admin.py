from django.contrib import admin, messages
from django.utils.html import format_html

from .builds import BuildError, extract_build, remove_build
from .models import Demo, Game, LeaderboardEntry


@admin.register(Game)
class GameAdmin(admin.ModelAdmin):
    list_display = ("title", "engine", "build_status", "published", "order")
    list_editable = ("published", "order")
    list_filter = ("engine", "published")
    prepopulated_fields = {"slug": ("title",)}
    readonly_fields = ("build_status", "build_dir", "build_error")
    fieldsets = (
        (None, {"fields": ("title", "slug", "engine", "genre", "blurb", "controls", "cover", "aspect")}),
        (
            "Playable build (Unity WebGL or any web build)",
            {"fields": ("build_zip", "entry_file", "build_status", "build_dir", "build_error")},
        ),
        ("Downloads and video", {"fields": ("download_file", "download_url", "video_url")}),
        ("Listing", {"fields": ("published", "order")}),
    )

    @admin.display(description="Build")
    def build_status(self, obj: Game):
        if obj.build_error:
            return format_html('<span style="color:#c33">Failed: {}</span>', obj.build_error)
        if obj.play_path:
            return format_html('<a href="{}" target="_blank">Ready · open</a>', obj.play_path)
        return "No build"

    def save_model(self, request, obj: Game, form, change):
        super().save_model(request, obj, form, change)
        if "build_zip" in form.changed_data:
            if obj.build_zip:
                try:
                    build_dir, entry = extract_build(obj.build_zip.path, obj.slug)
                    obj.build_dir = build_dir
                    obj.entry_file = form.cleaned_data.get("entry_file") or entry
                    obj.build_error = ""
                    messages.success(request, f"Build extracted. Playable at {obj.play_path}")
                except BuildError as exc:
                    obj.build_error = str(exc)
                    messages.error(request, f"Build rejected: {exc}")
            else:
                remove_build(obj.build_dir)
                obj.build_dir = ""
                obj.build_error = ""
            obj.save(update_fields=["build_dir", "entry_file", "build_error"])

    def delete_model(self, request, obj: Game):
        remove_build(obj.build_dir)
        super().delete_model(request, obj)


@admin.register(Demo)
class DemoAdmin(admin.ModelAdmin):
    list_display = ("title", "kind", "provider_display", "model_display", "published", "order")
    list_editable = ("published", "order")
    list_filter = ("kind", "published")
    prepopulated_fields = {"slug": ("title",)}
    fieldsets = (
        (None, {"fields": ("title", "slug", "kind", "tagline", "description", "tags", "source_url", "cover")}),
        (
            "Model (chat and scraper summaries)",
            {"fields": ("system_prompt", "context", "starter_prompts", "provider", "model", "effort", "max_tokens")},
        ),
        ("Scraper", {"fields": ("summarize",)}),
        ("Embedded app", {"fields": ("embed_url",)}),
        ("Limits and listing", {"fields": ("rate_limit_per_hour", "published", "order")}),
    )

    @admin.display(description="Provider")
    def provider_display(self, obj: Demo):
        return obj.resolved_provider if obj.kind != Demo.Kind.EMBED else "external"

    @admin.display(description="Model")
    def model_display(self, obj: Demo):
        return obj.resolved_model if obj.kind != Demo.Kind.EMBED else "external"


@admin.register(LeaderboardEntry)
class LeaderboardEntryAdmin(admin.ModelAdmin):
    list_display = ("name", "score", "mission", "difficulty", "wave", "won", "seconds", "created", "hidden")
    list_editable = ("hidden",)
    list_filter = ("mission", "difficulty", "hidden", "won")
    search_fields = ("name", "visitor")
    readonly_fields = ("mission", "difficulty", "name", "score", "wave", "seconds", "won", "visitor", "created")
    actions = ("hide", "unhide")

    def has_add_permission(self, request):
        return False

    @admin.action(description="Hide from the site")
    def hide(self, request, queryset):
        self.message_user(request, f"Hid {queryset.update(hidden=True)} entries.", messages.SUCCESS)

    @admin.action(description="Show on the site again")
    def unhide(self, request, queryset):
        self.message_user(request, f"Restored {queryset.update(hidden=False)} entries.", messages.SUCCESS)
