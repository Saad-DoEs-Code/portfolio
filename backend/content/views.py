from django.http import HttpRequest, JsonResponse
from django.views.decorators.http import require_GET

from showcase.models import Demo, Game
from showcase.views import demo_json, game_json

from .models import ExperienceItem, Project, SideProject, SiteProfile, SkillGroup, World, lines, paragraphs


def _url(f) -> str:
    return f.url if f else ""


def profile_json(p: SiteProfile) -> dict:
    return {
        "name": p.name,
        "handle": p.handle,
        "title": p.title,
        "tagline": p.tagline,
        "bio": paragraphs(p.bio),
        "location": p.location,
        "email": p.email,
        "avatar": _url(p.avatar),
        "resumeUrl": _url(p.resume_file) or p.resume_url,
        "socials": [{"label": s.label, "url": s.url, "icon": s.icon} for s in p.socials.all()],
        "funFacts": lines(p.off_duty),
    }


def site_json(p: SiteProfile) -> dict:
    return {
        "menuLabel": p.menu_label,
        "menuIntro": p.menu_intro,
        "metaDescription": p.meta_description,
        "aboutLinksHeading": p.about_links_heading,
        "aboutExtraHeading": p.about_extra_heading,
        "arcadeIntro": p.arcade_intro,
        "labIntro": p.lab_intro,
        "vaultIntro": p.vault_intro,
        "contactHeading": p.contact_heading,
        "contactNote": p.contact_note,
        "contactElsewhereHeading": p.contact_elsewhere_heading,
        "cometName": p.comet_name,
        "fragmentsToUnlock": p.fragments_to_unlock,
    }


@require_GET
def content(request: HttpRequest):
    """Everything the site shows, in one request. Sections with no rows yet are null so the site keeps its fallback."""
    profile = SiteProfile.objects.prefetch_related("socials").filter(pk=1).first()
    worlds = list(World.objects.all())
    projects = list(Project.objects.filter(published=True).prefetch_related("links"))
    groups = list(SkillGroup.objects.prefetch_related("items"))
    experience = list(ExperienceItem.objects.filter(published=True))
    side = list(SideProject.objects.filter(published=True))

    return JsonResponse(
        {
            "profile": profile_json(profile) if profile else None,
            "site": site_json(profile) if profile else None,
            "worlds": [
                {
                    "id": w.section,
                    "name": w.name,
                    "label": w.label,
                    "tagline": w.tagline,
                    "colors": {"a": w.color_a, "b": w.color_b, "c": w.color_c, "atmosphere": w.atmosphere},
                }
                for w in worlds
            ]
            or None,
            "projects": [
                {
                    "id": p.slug,
                    "title": p.title,
                    "engine": p.engine,
                    "role": p.role,
                    "year": p.year,
                    "summary": p.summary,
                    "highlights": lines(p.highlights),
                    "tags": [t.strip() for t in p.tags.split(",") if t.strip()],
                    "image": _url(p.image),
                    "links": [{"label": l.label, "url": l.url} for l in p.links.all()],
                    "featured": p.featured,
                }
                for p in projects
            ]
            if Project.objects.exists()
            else None,
            "skills": [
                {"group": g.name, "items": [{"name": s.name, "note": s.note} for s in g.items.all()]} for g in groups
            ]
            or None,
            "experience": [
                {
                    "id": str(e.pk),
                    "kind": e.kind,
                    "org": e.org,
                    "role": e.role,
                    "period": e.period,
                    "summary": e.summary,
                    "bullets": lines(e.bullets),
                }
                for e in experience
            ]
            if ExperienceItem.objects.exists()
            else None,
            "sideProjects": [
                {"id": s.slug, "title": s.title, "when": s.when, "blurb": s.blurb, "status": s.status, "url": s.url}
                for s in side
            ]
            if SideProject.objects.exists()
            else None,
            "games": [game_json(request, g) for g in Game.objects.filter(published=True)],
            "demos": [demo_json(request, d) for d in Demo.objects.filter(published=True)],
        }
    )
