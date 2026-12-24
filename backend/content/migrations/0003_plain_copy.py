"""Replace dot-joined labels with plain wording.

Only rows that still hold the original seeded text are changed, so anything
edited in the admin since is left alone.
"""
from django.db import migrations

PROFILE = {
    "title": ("Python Automation Engineer · Software Developer", "Python automation engineer and software developer"),
    "location": ("Multan, Pakistan · remote", "Multan, Pakistan, working remotely"),
}
PROJECT_ROLES = {
    "Sole developer · scraping, back end, deployment": "Sole developer: scraping, back end and deployment",
    "Sole developer · data pipeline, OCR, dashboard": "Sole developer: data pipeline, OCR and dashboard",
    "Sole developer · build and deployment": "Sole developer, from build to deployment",
    "Lead developer · with DevInfantry, for a US client": "Lead developer with DevInfantry, for a US client",
    "University · Analysis of Algorithms": "University project for Analysis of Algorithms",
    "University · Graph Theory": "University project for Graph Theory",
}


def forwards(apps, schema_editor):
    SiteProfile = apps.get_model("content", "SiteProfile")
    Project = apps.get_model("content", "Project")
    for field, (old, new) in PROFILE.items():
        SiteProfile.objects.filter(**{field: old}).update(**{field: new})
    for old, new in PROJECT_ROLES.items():
        Project.objects.filter(role=old).update(role=new)


def backwards(apps, schema_editor):
    SiteProfile = apps.get_model("content", "SiteProfile")
    Project = apps.get_model("content", "Project")
    for field, (old, new) in PROFILE.items():
        SiteProfile.objects.filter(**{field: new}).update(**{field: old})
    for old, new in PROJECT_ROLES.items():
        Project.objects.filter(role=new).update(role=old)


class Migration(migrations.Migration):
    dependencies = [("content", "0002_project_type_choices")]
    operations = [migrations.RunPython(forwards, backwards)]
