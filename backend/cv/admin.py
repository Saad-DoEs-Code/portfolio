from django import forms
from django.contrib import admin, messages
from django.utils import timezone
from django.utils.html import format_html

from . import sources
from .models import LinkedInExport, SourceSnapshot


@admin.register(SourceSnapshot)
class SourceSnapshotAdmin(admin.ModelAdmin):
    list_display = ("source", "account", "items", "fetched_at", "checked_at", "problem")
    readonly_fields = ("source", "account", "fetched_at", "checked_at", "error", "data")
    actions = ["refresh_now"]

    def has_add_permission(self, request):
        return False

    @admin.display(description="Items")
    def items(self, obj):
        return len(obj.data or [])

    @admin.display(description="Problem")
    def problem(self, obj):
        return obj.error or "-"

    def changelist_view(self, request, extra_context=None):
        # Make sure every source with an account has a row to refresh.
        for name, (account_of, _) in sources.FETCHERS.items():
            if account_of():
                SourceSnapshot.objects.get_or_create(source=name)
        return super().changelist_view(request, extra_context)

    @admin.action(description="Refresh now from GitHub / itch.io")
    def refresh_now(self, request, queryset):
        for snap in queryset:
            done = sources.refresh(snap.source, force=True)
            if done is None:
                self.message_user(request, f"{snap.get_source_display()}: no account set.", messages.WARNING)
            elif done.error:
                self.message_user(request, f"{snap.get_source_display()}: {done.error}", messages.ERROR)
            else:
                self.message_user(request, f"{snap.get_source_display()}: read {len(done.data)} items.")


class LinkedInExportForm(forms.ModelForm):
    export_zip = forms.FileField(
        label="LinkedIn export (.zip)",
        help_text=(
            "On LinkedIn: Me → Settings & Privacy → Data privacy → Get a copy of your data. "
            "Only positions, education, skills, certifications, projects, honours, languages and your headline are kept. "
            "The zip itself is not saved."
        ),
    )

    class Meta:
        model = LinkedInExport
        fields: list[str] = []

    def clean_export_zip(self):
        upload = self.cleaned_data["export_zip"]
        try:
            self.parsed = sources.parse_linkedin_export(upload)
        except sources.SourceError as exc:
            raise forms.ValidationError(str(exc)) from exc
        return upload


@admin.register(LinkedInExport)
class LinkedInExportAdmin(admin.ModelAdmin):
    form = LinkedInExportForm
    list_display = ("__str__", "note", "in_use")
    readonly_fields = ("imported_at", "note", "kept")

    def get_fields(self, request, obj=None):
        return ("export_zip",) if obj is None else ("imported_at", "note", "kept")

    def has_change_permission(self, request, obj=None):
        return obj is None

    @admin.display(description="Used by the CV", boolean=True)
    def in_use(self, obj):
        latest = LinkedInExport.latest()
        return latest is not None and latest.pk == obj.pk

    @admin.display(description="What was kept")
    def kept(self, obj):
        rows = [f"<li>{k}: {len(v) if isinstance(v, list) else 'yes'}</li>" for k, v in obj.data.items()]
        return format_html("<ul>{}</ul>", format_html("".join(rows))) if rows else "-"

    def save_model(self, request, obj, form, change):
        obj.data, obj.note = form.parsed
        obj.imported_at = timezone.now()
        super().save_model(request, obj, form, change)
        # Keep only the newest few imports.
        for old in LinkedInExport.objects.all()[3:]:
            old.delete()
