"""
Load site content from a JSON export of frontend/src/data/portfolio.ts into the database.

    python manage.py import_content content.json            # only fills sections that are empty
    python manage.py import_content content.json --replace  # overwrite everything (asks first)
"""
import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from content.models import (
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


class Command(BaseCommand):
    help = "Import site content from a JSON export of the frontend's portfolio.ts."

    def add_arguments(self, parser):
        parser.add_argument("path")
        parser.add_argument("--replace", action="store_true", help="Overwrite sections that already have content.")
        parser.add_argument("--yes", action="store_true", help="Skip the confirmation for --replace.")

    def handle(self, path, replace=False, yes=False, **options):
        data = json.loads(Path(path).read_text(encoding="utf-8"))
        if replace and not yes:
            answer = input("This overwrites the content you edited in the admin. Type 'replace' to continue: ")
            if answer.strip() != "replace":
                raise CommandError("Cancelled.")
        with transaction.atomic():
            self._profile(data, replace)
            self._worlds(data, replace)
            self._projects(data, replace)
            self._skills(data, replace)
            self._experience(data, replace)
            self._side(data, replace)

    def _skip(self, label: str, exists: bool, replace: bool) -> bool:
        if exists and not replace:
            self.stdout.write(f"skip    {label} (already has content)")
            return True
        self.stdout.write(f"import  {label}")
        return False

    def _profile(self, data, replace):
        if self._skip("profile and copy", SiteProfile.objects.exists(), replace):
            return
        SiteProfile.objects.all().delete()
        p, s = data["profile"], data.get("siteText", {})
        profile = SiteProfile(
            name=p["name"],
            full_name=p.get("fullName", ""),
            handle=p.get("handle", ""),
            title=p["title"],
            tagline=p["tagline"],
            bio="\n\n".join(p.get("bio", [])),
            location=p.get("location", ""),
            email=p["email"],
            resume_url=p.get("resumeUrl", "") if str(p.get("resumeUrl", "")).startswith("http") else "",
            off_duty="\n".join(p.get("funFacts", [])),
            comet_name=data.get("comet", {}).get("name", "Comet Wren"),
            fragments_to_unlock=data.get("fragmentsToUnlock", 10),
        )
        for field, key in [
            ("menu_label", "menuLabel"),
            ("menu_intro", "menuIntro"),
            ("meta_description", "metaDescription"),
            ("about_links_heading", "aboutLinksHeading"),
            ("about_extra_heading", "aboutExtraHeading"),
            ("arcade_intro", "arcadeIntro"),
            ("lab_intro", "labIntro"),
            ("vault_intro", "vaultIntro"),
            ("contact_heading", "contactHeading"),
            ("contact_note", "contactNote"),
            ("contact_elsewhere_heading", "contactElsewhereHeading"),
        ]:
            if s.get(key):
                setattr(profile, field, s[key])
        profile.save()
        for i, link in enumerate(p.get("socials", [])):
            SocialLink.objects.create(profile=profile, label=link["label"], url=link["url"], icon=link.get("icon", "other"), order=i)

    def _worlds(self, data, replace):
        if self._skip("worlds", World.objects.exists(), replace):
            return
        World.objects.all().delete()
        for w in data["worlds"]:
            if w["id"] not in World.Section.values:
                continue  # e.g. Bastion: its wording lives in code, not in the admin
            c = w["colors"]
            World.objects.create(
                section=w["id"], name=w["name"], label=w["label"], tagline=w.get("tagline", ""),
                color_a=c["a"], color_b=c["b"], color_c=c["c"], atmosphere=c["atmosphere"],
            )

    def _projects(self, data, replace):
        if self._skip("projects", Project.objects.exists(), replace):
            return
        Project.objects.all().delete()
        for i, p in enumerate(data["projects"]):
            project = Project.objects.create(
                slug=p["id"], title=p["title"], engine=p.get("engine", "Other"), role=p.get("role", ""),
                year=p.get("year", ""), summary=p.get("summary", ""), highlights="\n".join(p.get("highlights", [])),
                tags=", ".join(p.get("tags", [])), featured=bool(p.get("featured")), order=i,
            )
            for j, link in enumerate(p.get("links", [])):
                ProjectLink.objects.create(project=project, label=link["label"], url=link["url"], order=j)

    def _skills(self, data, replace):
        if self._skip("skills", SkillGroup.objects.exists(), replace):
            return
        SkillGroup.objects.all().delete()
        for i, g in enumerate(data["skills"]):
            group = SkillGroup.objects.create(name=g["group"], order=i)
            for j, s in enumerate(g["items"]):
                Skill.objects.create(group=group, name=s["name"], note=s.get("note", ""), order=j)

    def _experience(self, data, replace):
        if self._skip("experience", ExperienceItem.objects.exists(), replace):
            return
        ExperienceItem.objects.all().delete()
        for i, e in enumerate(data["experience"]):
            ExperienceItem.objects.create(
                kind=e.get("kind", "work"), org=e["org"], role=e["role"], period=e.get("period", ""),
                summary=e.get("summary", ""), bullets="\n".join(e.get("bullets", [])), order=i,
            )

    def _side(self, data, replace):
        if self._skip("vault side projects", SideProject.objects.exists(), replace):
            return
        SideProject.objects.all().delete()
        for i, s in enumerate(data.get("sideProjects", [])):
            SideProject.objects.create(
                slug=s["id"], title=s["title"], when=s.get("when", ""), blurb=s["blurb"],
                status=s.get("status", "prototype"), url=s.get("url", ""), order=i,
            )
