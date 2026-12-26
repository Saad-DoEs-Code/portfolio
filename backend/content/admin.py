from django import forms
from django.contrib import admin
from django.http import HttpResponseRedirect
from django.urls import reverse
from django.utils.html import format_html

from .models import (
    ExperienceItem,
    Project,
    ProjectLink,
    SideProject,
    SiteProfile,
    Skill,
    SkillGroup,
    SocialLink,
    World,
)


class SocialLinkInline(admin.TabularInline):
    model = SocialLink
    extra = 1
    fields = ("label", "url", "icon", "order")


@admin.register(SiteProfile)
class SiteProfileAdmin(admin.ModelAdmin):
    """A single page: the changelist jumps straight to the one row."""

    inlines = [SocialLinkInline]
    fieldsets = (
        ("You", {"fields": ("name", "full_name", "handle", "title", "tagline", "bio", "location", "email", "avatar")}),
        ("Résumé", {"fields": ("resume_file", "resume_url")}),
        ("About page", {"fields": ("about_links_heading", "about_extra_heading", "off_duty")}),
        ("Main menu and link previews", {"fields": ("menu_label", "menu_intro", "meta_description")}),
        ("Section intros", {"fields": ("arcade_intro", "lab_intro", "vault_intro")}),
        ("Contact", {"fields": ("contact_heading", "contact_note", "contact_elsewhere_heading")}),
        ("Play", {"fields": ("comet_name", "fragments_to_unlock")}),
    )

    def has_add_permission(self, request):
        return not SiteProfile.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False

    def changelist_view(self, request, extra_context=None):
        obj = SiteProfile.load()
        if obj:
            return HttpResponseRedirect(reverse("admin:content_siteprofile_change", args=[obj.pk]))
        return HttpResponseRedirect(reverse("admin:content_siteprofile_add"))


class ColorInput(forms.TextInput):
    input_type = "color"


class WorldForm(forms.ModelForm):
    class Meta:
        model = World
        fields = "__all__"
        widgets = {f: ColorInput() for f in ("color_a", "color_b", "color_c", "atmosphere")}


@admin.register(World)
class WorldAdmin(admin.ModelAdmin):
    form = WorldForm
    list_display = ("name", "section", "label", "swatches")
    readonly_fields = ("section",)

    def has_add_permission(self, request):
        return False  # the seven worlds are fixed; edit their wording and colours

    def has_delete_permission(self, request, obj=None):
        return False

    @admin.display(description="Colours")
    def swatches(self, obj: World):
        return format_html(
            "".join(
                '<span style="display:inline-block;width:14px;height:14px;border-radius:50%;'
                'margin-right:3px;background:{}"></span>'
                for _ in range(4)
            ),
            obj.color_a, obj.color_b, obj.color_c, obj.atmosphere,
        )


class ProjectLinkInline(admin.TabularInline):
    model = ProjectLink
    extra = 1
    fields = ("label", "url", "order")


@admin.register(Project)
class ProjectAdmin(admin.ModelAdmin):
    inlines = [ProjectLinkInline]
    list_display = ("title", "engine", "year", "featured", "published", "order")
    list_editable = ("featured", "published", "order")
    list_filter = ("engine", "featured", "published")
    prepopulated_fields = {"slug": ("title",)}
    fields = ("title", "slug", "engine", "role", "year", "summary", "highlights", "tags", "image", "featured", "published", "order")


class SkillInline(admin.TabularInline):
    model = Skill
    extra = 1
    fields = ("name", "note", "order")


@admin.register(SkillGroup)
class SkillGroupAdmin(admin.ModelAdmin):
    inlines = [SkillInline]
    list_display = ("name", "skill_count", "order")
    list_editable = ("order",)

    @admin.display(description="Skills")
    def skill_count(self, obj: SkillGroup):
        return obj.items.count()


@admin.register(ExperienceItem)
class ExperienceAdmin(admin.ModelAdmin):
    list_display = ("role", "org", "kind", "period", "published", "order")
    list_editable = ("published", "order")
    list_filter = ("kind", "published")


@admin.register(SideProject)
class SideProjectAdmin(admin.ModelAdmin):
    list_display = ("title", "status", "when", "published", "order")
    list_editable = ("published", "order")
    prepopulated_fields = {"slug": ("title",)}
