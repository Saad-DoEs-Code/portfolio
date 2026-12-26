import io
import json
import zipfile
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from content.models import ExperienceItem, Project, ProjectLink, SiteProfile, Skill, SkillGroup, SocialLink

from . import engine, sources
from .models import LinkedInExport, SourceSnapshot
from .roles import match_role
from .summary import is_safe


def linkedin_zip(**files) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, text in files.items():
            zf.writestr(name, text)
        zf.writestr("messages.csv", "FROM,TO,CONTENT\nsomeone,me,private message\n")
        zf.writestr("Connections.csv", "Notes:\nFirst Name,Last Name,Email Address\nAna,Lee,ana@example.com\n")
    return buf.getvalue()


EXPORT = linkedin_zip(
    **{
        "Profile.csv": "First Name,Last Name,Maiden Name,Address,Birth Date,Headline,Summary\nAda,Lovelace,,1 Secret Road,1815-12-10,Engineer,Builds things\n",
        "Positions.csv": 'Company Name,Title,Description,Location,Started On,Finished On\nAcme,Backend Developer,"Built a Django API\nRan Celery workers",Remote,Jan 2022,Mar 2023\nKICS,Intern,Unity work,Lahore,Sep 2023,Mar 2024\n',
        "Education.csv": "School Name,Start Date,End Date,Notes,Degree Name,Activities\nOxford,2015,2019,,BSc Maths,\n",
        "Skills.csv": "Name\nPostgreSQL\nDjango\nKnitting\n",
        "Certifications.csv": "Name,Url,Authority,Started On,Finished On,License Number\nAWS Cloud Practitioner,https://example.com/c,Amazon,Jan 2024,,ABC123\n",
    }
)


GITHUB_REPOS = [
    {"name": "fast-api-thing", "description": "A FastAPI and PostgreSQL service", "html_url": "https://github.com/ada/fast-api-thing", "language": "Python", "topics": ["api"], "stargazers_count": 2, "fork": False, "private": False, "archived": False, "pushed_at": "2026-11-01T00:00:00Z", "created_at": "2025-01-01T00:00:00Z", "homepage": ""},
    {"name": "forked-lib", "description": "fork", "html_url": "https://github.com/ada/forked-lib", "fork": True},
    {"name": "pipeline", "description": "Already on the site", "html_url": "https://github.com/ada/pipeline", "language": "Python", "topics": [], "fork": False, "pushed_at": "2026-10-01T00:00:00Z"},
    {"name": "unity-jam", "description": "A Unity C# game jam entry", "html_url": "https://github.com/ada/unity-jam", "language": "C#", "topics": ["game"], "fork": False, "pushed_at": "2024-01-01T00:00:00Z"},
]

ITCH_HTML = """
<div class="game_cell"><div class="game_cell_data">
  <div class="game_title"><a class="title game_link" href="https://ada.itch.io/star-hop">Star Hop</a></div>
  <div class="game_text" title="Hop between stars in a tiny physics game">Hop between stars</div>
  <div class="game_genre">Platformer</div>
  <div class="game_platform"><span title="Play in browser"></span></div>
</div></div>
<div class="game_cell"><div class="game_title"><a class="title game_link" href="javascript:alert(1)">Bad Link</a></div></div>
"""


class FakeResponse:
    def __init__(self, status=200, data=None, text="", headers=None):
        self.status_code, self._data, self.text, self.headers = status, data, text, headers or {}

    def json(self):
        return self._data


@override_settings(LLM_PROVIDER="mock", CV_REFRESH_HOURS=6)
class CvEngineTests(TestCase):
    def setUp(self):
        cache.clear()
        p = SiteProfile.objects.create(name="Ada", full_name="Ada Lovelace", title="Software developer", tagline="t", bio="Hello.", email="ada@example.com", location="London")
        SocialLink.objects.create(profile=p, label="GitHub", url="https://github.com/ada", icon="github")
        SocialLink.objects.create(profile=p, label="itch", url="https://ada.itch.io", icon="itch")
        ExperienceItem.objects.create(kind="work", org="Self-employed", role="Freelance Python Developer", period="May 2024 - Present", bullets="Built Selenium scrapers\nRan a Django + Celery platform on Linux\nMade Unity prototypes")
        ExperienceItem.objects.create(kind="work", org="KICS, UET Lahore", role="Game Development Intern", period="Sep 2023 - Mar 2024")
        ExperienceItem.objects.create(kind="education", org="UET Lahore", role="BS Computer Science", period="2021 - 2025")
        pr = Project.objects.create(slug="pipeline", title="Pipeline", summary="Django and Celery data pipeline", tags="Python, Django, Celery", featured=True)
        ProjectLink.objects.create(project=pr, label="Code", url="https://github.com/ada/pipeline")
        Project.objects.create(slug="game", title="Rocket Game", engine="Unity", summary="A Unity physics game", tags="Unity, C#")
        Project.objects.create(slug="nlp", title="News Classifier", summary="NLP classifier with NLTK", tags="Python, NLP, NLTK")
        g = SkillGroup.objects.create(name="Back end", order=1)
        Skill.objects.create(group=g, name="Django")
        g2 = SkillGroup.objects.create(name="Games", order=2)
        Skill.objects.create(group=g2, name="Unity")

    def fake_get(self, url, **kwargs):
        if "api.github.com" in url:
            return FakeResponse(data=GITHUB_REPOS)
        if "ada.itch.io" in url:
            return FakeResponse(text=ITCH_HTML)
        raise AssertionError(url)

    # --- sources

    def test_accounts_come_from_social_links(self):
        self.assertEqual(sources.github_account(), "ada")
        self.assertEqual(sources.itch_account(), "ada")

    def test_github_and_itch_are_read_and_cached(self):
        with mock.patch("cv.sources.requests.get", side_effect=self.fake_get) as get:
            gh = sources.refresh("github")
            itch = sources.refresh("itch")
            sources.refresh("github")  # fresh: no second call
        self.assertEqual(get.call_count, 2)
        self.assertEqual([r["name"] for r in gh.data], ["fast-api-thing", "pipeline", "unity-jam"])  # forks skipped
        self.assertEqual(itch.data[0]["title"], "Star Hop")
        self.assertEqual(itch.data[0]["blurb"], "Hop between stars in a tiny physics game")
        self.assertEqual(itch.data[1]["url"], "https://ada.itch.io/")  # unsafe link replaced

    def test_failed_refresh_keeps_last_good_copy(self):
        with mock.patch("cv.sources.requests.get", side_effect=self.fake_get):
            sources.refresh("github")
        limited = FakeResponse(status=403, headers={"X-RateLimit-Remaining": "0"})
        with mock.patch("cv.sources.requests.get", return_value=limited):
            snap = sources.refresh("github", force=True)
        self.assertEqual(len(snap.data), 3)
        self.assertIn("hourly limit", snap.error)

    def test_linkedin_export_keeps_only_cv_fields(self):
        data, note = sources.parse_linkedin_export(io.BytesIO(EXPORT))
        self.assertEqual(set(data), {"profile", "positions", "education", "skills", "certifications"})
        self.assertEqual(data["profile"], {"name": "Ada Lovelace", "headline": "Engineer", "summary": "Builds things"})
        dumped = json.dumps(data)
        for private in ("Secret Road", "1815", "private message", "ana@example.com", "ABC123"):
            self.assertNotIn(private, dumped)
        self.assertIn("2 positions", note)

    def test_bad_linkedin_upload_is_refused(self):
        with self.assertRaises(sources.SourceError):
            sources.parse_linkedin_export(io.BytesIO(b"not a zip"))
        with self.assertRaises(sources.SourceError):
            sources.parse_linkedin_export(io.BytesIO(linkedin_zip(**{"Random.csv": "a\n1\n"})))

    # --- curation

    def _cv(self, role: str) -> dict:
        with mock.patch("cv.sources.requests.get", side_effect=self.fake_get):
            return engine.build(match_role(role), use_ai=False)

    def test_roles_match(self):
        self.assertEqual(match_role("Senior Backend Engineer").key, "backend")
        self.assertEqual(match_role("game dev").key, "game")
        self.assertEqual(match_role("AI/ML engineer").key, "ai")
        self.assertEqual(match_role("").key, "general")
        odd = match_role("Quantum <script>alert(1)</script> Plumber" + "x" * 100)
        self.assertTrue(odd.custom)
        self.assertLessEqual(len(odd.query), 60)
        self.assertNotIn("<", odd.query)

    def test_backend_cv_leads_with_backend_work(self):
        cv = self._cv("Backend Engineer")
        self.assertEqual(cv["header"]["name"], "Ada Lovelace")
        self.assertEqual(cv["headline"], "Backend Engineer")
        titles = [p["title"] for p in cv["projects"]]
        self.assertEqual(titles[0], "Pipeline")
        self.assertIn("Fast Api Thing", titles)
        self.assertEqual(cv["skills"][0]["group"], "Back end")
        self.assertEqual(cv["experience"][0]["bullets"][0], "Ran a Django + Celery platform on Linux")
        # the repo already written up on the site is not listed twice
        self.assertEqual(sum(t == "Pipeline" for t in titles), 1)

    def test_game_cv_leads_with_games(self):
        cv = self._cv("Unity game developer")
        titles = [p["title"] for p in cv["projects"]]
        self.assertEqual(titles[0], "Rocket Game")
        self.assertIn("Star Hop", titles)
        self.assertEqual(cv["skills"][0]["group"], "Games")
        self.assertEqual(cv["experience"][0]["bullets"][0], "Made Unity prototypes")

    def test_linkedin_fills_gaps_without_duplicates(self):
        data, note = sources.parse_linkedin_export(io.BytesIO(EXPORT))
        LinkedInExport.objects.create(data=data, note=note)
        cv = self._cv("Backend Engineer")
        orgs = [w["org"] for w in cv["experience"]]
        self.assertEqual(orgs.count("KICS, UET Lahore"), 1)  # matched, not added again
        self.assertIn("Acme", orgs)
        acme = next(w for w in cv["experience"] if w["org"] == "Acme")
        self.assertEqual(acme["period"], "Jan 2022 - Mar 2023")
        self.assertEqual(acme["bullets"][0], "Built a Django API")
        self.assertIn("Oxford", [e["org"] for e in cv["education"]])
        self.assertIn("PostgreSQL", [i for g in cv["skills"] for i in g["items"]])
        self.assertNotIn("Knitting", [i for g in cv["skills"] for i in g["items"]])
        self.assertEqual(cv["certifications"][0]["name"], "AWS Cloud Practitioner")

    def test_unknown_role_keeps_real_title(self):
        cv = self._cv("Quantum Plumber")
        self.assertEqual(cv["headline"], "Software developer")
        self.assertFalse(cv["role"]["matched"])
        self.assertTrue(cv["projects"])

    # --- the AI summary check

    def test_summary_check(self):
        facts = {
            "target_role": "Backend Engineer", "current_title": "Software developer",
            "projects": [{"title": "Pipeline", "summary": "Django and Celery data pipeline", "tags": "Python · Django"}, {"title": "News Classifier", "summary": "NLP with NLTK", "tags": "NLP"}],
            "experience": [{"role": "Intern", "org": "KICS, UET Lahore", "period": "2023", "points": []}],
            "skills": ["Django", "NLP"],
        }
        ok = "Software developer who built Pipeline, a Django and Celery data pipeline, and a News Classifier using NLP."
        self.assertTrue(is_safe(ok, facts, ""))
        for bad in [
            "Experienced software developer who built Pipeline with Django and Celery for clients.",  # puffery
            "Backend Engineer who built Pipeline, a Django and Celery data pipeline for many clients.",  # claims the title
            "Software developer who built Pipeline with Django, serving 5,000 users every single day.",  # invented number
            "Software developer who built Pipeline with Django and Kubernetes for several clients.",  # tool not in facts
            "Software developer who built Pipeline using NLP and Django for a set of clients.",  # NLP is not Pipeline's
            "Software developer at KICS who built Pipeline with Django and Celery for the team.",  # implies made at KICS
            "Software developer who holds an MS degree and built Pipeline with Django and Celery.",  # education claim
        ]:
            self.assertFalse(is_safe(bad, facts, ""), bad)

    @override_settings(LLM_PROVIDER="groq", CV_AI_SUMMARY=True)
    def test_unsafe_ai_answer_falls_back_to_template(self):
        with mock.patch("cv.summary._ask", return_value="Seasoned expert with 20 years of Kubernetes.") as ask, mock.patch("cv.sources.requests.get", side_effect=self.fake_get):
            cv = engine.build(match_role("Backend Engineer"))
            engine.build(match_role("Backend Engineer"))
        self.assertEqual(cv["summarySource"], "template")
        self.assertTrue(cv["summary"].startswith("Software developer."))
        self.assertEqual(ask.call_count, 1)  # a rejected answer is not asked for again straight away

    @override_settings(LLM_PROVIDER="groq", CV_AI_SUMMARY=True)
    def test_safe_ai_answer_is_used_and_cached(self):
        good = "Software developer who built Pipeline, a Django and Celery data pipeline, and Rocket Game, a Unity physics game."
        with mock.patch("cv.summary._ask", return_value=good) as ask, mock.patch("cv.sources.requests.get", side_effect=self.fake_get):
            a = engine.build(match_role("Backend Engineer"))
            b = engine.build(match_role("Backend Engineer"))
        self.assertEqual((a["summarySource"], a["summary"]), ("ai", good))
        self.assertEqual(b["summary"], good)
        self.assertEqual(ask.call_count, 1)

    # --- API

    def test_json_and_pdf_endpoints(self):
        with mock.patch("cv.sources.requests.get", side_effect=self.fake_get):
            res = self.client.get("/api/cv/", {"role": "Backend Engineer"})
            self.assertEqual(res.status_code, 200)
            body = res.json()
            self.assertEqual(body["role"]["key"], "backend")
            self.assertEqual({s["id"] for s in body["sources"]}, {"portfolio", "github", "linkedin", "itch"})
            pdf = self.client.get("/api/cv/pdf/", {"role": "Backend Engineer", "download": "1"})
        self.assertEqual(pdf.status_code, 200)
        self.assertEqual(pdf["Content-Type"], "application/pdf")
        self.assertTrue(pdf.content.startswith(b"%PDF"))
        self.assertIn('attachment; filename="Ada-Lovelace-CV-Backend-Engineer.pdf"', pdf["Content-Disposition"])

    @override_settings(LLM_PROVIDER="groq", CV_AI_SUMMARY=True)
    def test_page_never_waits_for_the_ai(self):
        good = "Software developer who built Pipeline, a Django and Celery data pipeline, and Rocket Game, a Unity physics game."
        with mock.patch("cv.summary._ask", return_value=good) as ask, mock.patch("cv.sources.requests.get", side_effect=self.fake_get):
            first = self.client.get("/api/cv/", {"role": "backend"}).json()
            self.assertEqual((first["summarySource"], ask.call_count), ("template", 0))
            worded = self.client.get("/api/cv/summary/", {"role": "backend"}).json()
            self.assertEqual((worded["summarySource"], worded["summary"]), ("ai", good))
            again = self.client.get("/api/cv/", {"role": "backend"}).json()
        self.assertEqual((again["summarySource"], again["summary"]), ("ai", good))  # now cached
        self.assertEqual(ask.call_count, 1)

    def test_pdf_handles_odd_characters(self):
        Project.objects.create(slug="odd", title="Odd → “quotes” 日本 & <b>tags</b>", summary="Django thing → done", tags="Django", featured=True)
        with mock.patch("cv.sources.requests.get", side_effect=self.fake_get):
            res = self.client.get("/api/cv/pdf/", {"role": "backend"})
        self.assertEqual(res.status_code, 200)

    def test_linkedin_admin_upload_does_not_store_the_zip(self):
        admin = get_user_model().objects.create_superuser("boss", "b@example.com", "pw-for-tests-only")
        self.client.force_login(admin)
        upload = SimpleUploadedFile("Basic_LinkedInDataExport.zip", EXPORT, content_type="application/zip")
        with self.settings(MEDIA_ROOT=self.tmp_media()):
            res = self.client.post("/admin/cv/linkedinexport/add/", {"export_zip": upload})
            self.assertEqual(res.status_code, 302, res.content[:500])
            import os

            stored = [f for _, _, files in os.walk(self.media) for f in files]
        self.assertEqual(stored, [])
        self.assertEqual(LinkedInExport.latest().data["positions"][0]["Company Name"], "Acme")

    def tmp_media(self):
        import tempfile

        self.media = tempfile.mkdtemp()
        return self.media

