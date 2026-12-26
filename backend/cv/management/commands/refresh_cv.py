from django.core.management.base import BaseCommand

from cv import sources


class Command(BaseCommand):
    help = "Re-read GitHub and itch.io for the CV now (a cron job can run this; the site also refreshes on its own)."

    def handle(self, *args, **options):
        for name in sources.FETCHERS:
            snap = sources.refresh(name, force=True)
            if snap is None:
                self.stdout.write(f"{name}: no account set, skipped")
            elif snap.error:
                self.stdout.write(self.style.WARNING(f"{name}: {snap.error}"))
            else:
                self.stdout.write(self.style.SUCCESS(f"{name}: {len(snap.data)} items from {snap.account}"))
