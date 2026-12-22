from pathlib import Path

from django.core.files import File
from django.core.management.base import BaseCommand, CommandError

from showcase.builds import BuildError, extract_build
from showcase.models import Game


class Command(BaseCommand):
    help = "Attach a WebGL build zip to a game from the terminal (handy for large builds)."

    def add_arguments(self, parser):
        parser.add_argument("slug")
        parser.add_argument("zip_path")

    def handle(self, slug, zip_path, **options):
        game = Game.objects.filter(slug=slug).first()
        if game is None:
            raise CommandError(f"No game with slug {slug!r}. Create it in the admin first.")
        path = Path(zip_path)
        if not path.is_file():
            raise CommandError(f"{zip_path} is not a file.")
        with path.open("rb") as fh:
            game.build_zip.save(path.name, File(fh), save=True)
        try:
            build_dir, entry = extract_build(Path(game.build_zip.path), game.slug)
        except BuildError as exc:
            game.build_error = str(exc)
            game.save(update_fields=["build_error"])
            raise CommandError(f"Build rejected: {exc}") from exc
        game.build_dir, game.entry_file, game.build_error = build_dir, entry, ""
        game.save(update_fields=["build_dir", "entry_file", "build_error"])
        self.stdout.write(self.style.SUCCESS(f"Playable at {game.play_path}"))
