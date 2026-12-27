import json
import tempfile
from pathlib import Path

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.test import TestCase

from .models import ExperienceItem, Project, SideProject, SiteProfile, SkillGroup, World

SAMPLE = {
    "profile": {
        "name": "Saad",
        "fullName": "Saad Example",
        "handle": "@saad",
        "title": "Engineer",
        "tagline": "Builds worlds.",
        "bio": ["First paragraph.", "Second paragraph."],
        "location": "Earth",
        "email": "saad@example.com",
        "resumeUrl": "#",
        "socials": [{"label": "GitHub", "url": "https://github.com/", "icon": "github"}],
        "funFacts": ["Likes Saturn."],
    },
    "siteText": {"menuLabel": "Orbital portfolio", "labIntro": "Live demos.", "contactHeading": "Say hello"},
    "worlds": [
        {"id": "about", "name": "Terra Nova", "label": "About", "tagline": "Hi",
         "colors": {"a": "#1b4fa8", "b": "#2ea86b", "c": "#e9f5ff", "atmosphere": "#5ec8ff"}},
        {"id": "bastion", "name": "Bastion", "label": "Missions",
         "colors": {"a": "#1a1216", "b": "#8f2d2d", "c": "#ffb347", "atmosphere": "#ff5d5d"}},
    ],
    "projects": [
        {"id": "rush", "title": "Rush", "engine": "Unity", "role": "Solo", "year": "2025", "summary": "Shooter.",
         "highlights": ["Fast", "Small"], "tags": ["Unity", "C#"], "links": [{"label": "Play", "url": "#arcade"}],
         "featured": True},
    ],
    "skills": [{"group": "Engines", "items": [{"name": "Unity", "note": "Daily"}]}],
    "experience": [{"id": "e1", "kind": "work", "org": "Studio", "role": "Dev", "period": "2023",
                    "summary": "Did things.", "bullets": ["One", "Two"]}],
    "sideProjects": [{"id": "golf", "title": "Gravity Golf", "when": "2024", "blurb": "Putt.", "status": "jam"}],
    "comet": {"name": "Comet Wren"},
    "fragmentsToUnlock": 10,
}


def import_sample(**kwargs):
    path = Path(tempfile.mkdtemp()) / "content.json"
    path.write_text(json.dumps(SAMPLE), encoding="utf-8")
    call_command("import_content", str(path), stdout=open(Path(tempfile.mkdtemp()) / "out.txt", "w"), **kwargs)


class ContentApiTests(TestCase):
    def test_empty_database_returns_nulls_so_the_site_keeps_its_fallback(self):
        data = self.client.get("/api/content/").json()
        for key in ("profile", "site", "worlds", "projects", "skills", "experience", "sideProjects"):
            self.assertIsNone(data[key], key)
        self.assertEqual(data["games"], [])

    def test_imported_content_is_served(self):
        import_sample()
        data = self.client.get("/api/content/").json()
        self.assertEqual(data["profile"]["bio"], ["First paragraph.", "Second paragraph."])
        self.assertEqual(data["profile"]["socials"][0]["label"], "GitHub")
        self.assertEqual(data["profile"]["funFacts"], ["Likes Saturn."])
        self.assertEqual(data["profile"]["resumeUrl"], "")  # '#' placeholder is not imported as a link
        self.assertEqual(data["site"]["labIntro"], "Live demos.")
        self.assertEqual(data["site"]["cometName"], "Comet Wren")
        self.assertEqual(data["worlds"][0]["colors"]["atmosphere"], "#5ec8ff")
        p = data["projects"][0]
        self.assertEqual((p["id"], p["highlights"], p["tags"]), ("rush", ["Fast", "Small"], ["Unity", "C#"]))
        self.assertEqual(p["links"], [{"label": "Play", "url": "#arcade"}])
        self.assertEqual(data["skills"], [{"group": "Engines", "items": [{"name": "Unity", "note": "Daily"}]}])
        self.assertEqual(data["experience"][0]["bullets"], ["One", "Two"])
        self.assertEqual(data["sideProjects"][0]["status"], "jam")

    def test_import_sets_the_cv_name_and_skips_worlds_the_admin_does_not_manage(self):
        import_sample()
        self.assertEqual(SiteProfile.load().full_name, "Saad Example")
        self.assertEqual(list(World.objects.values_list("section", flat=True)), ["about"])

    def test_edits_show_up_and_unpublished_items_are_hidden(self):
        import_sample()
        profile = SiteProfile.load()
        profile.tagline = "Edited in the admin."
        profile.save()
        Project.objects.update(published=False)
        ExperienceItem.objects.update(published=False)
        data = self.client.get("/api/content/").json()
        self.assertEqual(data["profile"]["tagline"], "Edited in the admin.")
        # Hiding every item shows an empty list, not the fallback.
        self.assertEqual(data["projects"], [])
        self.assertEqual(data["experience"], [])

    def test_import_does_not_overwrite_edits_without_replace(self):
        import_sample()
        Project.objects.filter(slug="rush").update(title="My edit")
        import_sample()
        self.assertEqual(Project.objects.get(slug="rush").title, "My edit")
        import_sample(replace=True, yes=True)
        self.assertEqual(Project.objects.get(slug="rush").title, "Rush")

    def test_profile_is_a_singleton(self):
        import_sample()
        extra = SiteProfile(name="X", title="t", tagline="t", bio="b", email="x@example.com")
        extra.save()
        self.assertEqual(SiteProfile.objects.count(), 1)

    def test_world_colours_must_be_hex(self):
        import_sample()
        w = World.objects.get(section="about")
        w.color_a = "blue"
        with self.assertRaises(ValidationError):
            w.full_clean()


class AdminPagesTests(TestCase):
    def setUp(self):
        import_sample()
        user = get_user_model().objects.create_superuser("admin", "admin@example.com", "pw-for-tests-only")
        self.client.force_login(user)

    def test_profile_changelist_opens_the_single_profile(self):
        r = self.client.get("/admin/content/siteprofile/")
        self.assertRedirects(r, "/admin/content/siteprofile/1/change/")
        self.assertEqual(self.client.get("/admin/content/siteprofile/1/change/").status_code, 200)

    def test_every_content_admin_page_renders(self):
        world = World.objects.first()
        project = Project.objects.first()
        group = SkillGroup.objects.first()
        item = ExperienceItem.objects.first()
        side = SideProject.objects.first()
        for url in [
            "/admin/",
            "/admin/content/world/",
            f"/admin/content/world/{world.pk}/change/",
            "/admin/content/project/",
            "/admin/content/project/add/",
            f"/admin/content/project/{project.pk}/change/",
            "/admin/content/skillgroup/",
            f"/admin/content/skillgroup/{group.pk}/change/",
            "/admin/content/experienceitem/",
            f"/admin/content/experienceitem/{item.pk}/change/",
            "/admin/content/sideproject/",
            f"/admin/content/sideproject/{side.pk}/change/",
            "/admin/showcase/game/",
            "/admin/showcase/demo/",
        ]:
            self.assertEqual(self.client.get(url).status_code, 200, url)

    def test_world_colour_edit_through_admin(self):
        world = World.objects.get(section="about")
        r = self.client.post(
            f"/admin/content/world/{world.pk}/change/",
            {"name": "New Terra", "label": "About", "tagline": "Hi",
             "color_a": "#112233", "color_b": "#2ea86b", "color_c": "#e9f5ff", "atmosphere": "#5ec8ff"},
        )
        self.assertEqual(r.status_code, 302)
        data = self.client.get("/api/content/").json()
        self.assertEqual((data["worlds"][0]["name"], data["worlds"][0]["colors"]["a"]), ("New Terra", "#112233"))
