"""Safe extraction of uploaded WebGL game builds."""
from __future__ import annotations

import shutil
import stat
import zipfile
from pathlib import Path, PurePosixPath

from django.conf import settings


class BuildError(Exception):
    pass


def _safe_member_path(name: str) -> PurePosixPath | None:
    """Return a normalised relative path for a zip member, or None for entries to skip. Raises on traversal."""
    name = name.replace("\\", "/")
    if name.endswith("/"):
        return None
    p = PurePosixPath(name)
    if p.is_absolute() or name.startswith("/") or (p.parts and ":" in p.parts[0]):
        raise BuildError(f"Absolute path in zip: {name}")
    if any(part == ".." for part in p.parts):
        raise BuildError(f"Path traversal in zip: {name}")
    if p.parts and p.parts[0] in {"__MACOSX"}:
        return None
    return p


def _common_root(paths: list[PurePosixPath]) -> PurePosixPath | None:
    """If every file sits under one top-level folder (typical for zipped Unity builds), return that folder."""
    tops = {p.parts[0] for p in paths if len(p.parts) > 1}
    if len(tops) == 1 and all(len(p.parts) > 1 for p in paths):
        return PurePosixPath(next(iter(tops)))
    return None


def extract_build(zip_path: Path, slug: str) -> tuple[str, str]:
    """
    Extract a build zip into GAMES_ROOT/<slug>/, replacing any previous build.
    Returns (build_dir relative to GAMES_ROOT, entry file relative to the build dir).
    """
    games_root: Path = settings.GAMES_ROOT
    games_root.mkdir(parents=True, exist_ok=True)
    target = (games_root / slug).resolve()
    staging = (games_root / f".{slug}.staging").resolve()
    if games_root.resolve() not in target.parents:
        raise BuildError("Invalid slug.")

    try:
        zf = zipfile.ZipFile(zip_path)
    except zipfile.BadZipFile as exc:
        raise BuildError("That file is not a valid zip.") from exc

    with zf:
        members: list[tuple[zipfile.ZipInfo, PurePosixPath]] = []
        total = 0
        for info in zf.infolist():
            rel = _safe_member_path(info.filename)
            if rel is None:
                continue
            mode = info.external_attr >> 16
            if stat.S_ISLNK(mode):
                raise BuildError(f"Symlinks are not allowed in builds: {info.filename}")
            total += info.file_size
            members.append((info, rel))
        if not members:
            raise BuildError("The zip is empty.")
        if len(members) > settings.GAME_BUILD_MAX_FILES:
            raise BuildError(f"Too many files ({len(members)}).")
        if total > settings.GAME_BUILD_MAX_UNCOMPRESSED:
            raise BuildError(f"Build is too large when extracted ({total // (1024 * 1024)} MB).")

        root = _common_root([rel for _, rel in members])
        if staging.exists():
            shutil.rmtree(staging)
        staging.mkdir(parents=True)
        written = 0
        for info, rel in members:
            if root is not None:
                rel = PurePosixPath(*rel.parts[1:])
            dest = (staging / Path(*rel.parts)).resolve()
            if staging not in dest.parents:
                raise BuildError(f"Path escapes build folder: {info.filename}")
            dest.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info) as src, open(dest, "wb") as out:
                while chunk := src.read(1024 * 1024):
                    written += len(chunk)
                    # The declared sizes can lie; enforce the cap on bytes actually written.
                    if written > settings.GAME_BUILD_MAX_UNCOMPRESSED:
                        raise BuildError("Build is too large when extracted.")
                    out.write(chunk)

    entry = find_entry(staging)
    if entry is None:
        shutil.rmtree(staging, ignore_errors=True)
        raise BuildError("No index.html found in the build.")

    if target.exists():
        shutil.rmtree(target)
    staging.rename(target)
    return slug, entry


def find_entry(build_dir: Path) -> str | None:
    """Prefer a top-level index.html, else the shallowest one."""
    if (build_dir / "index.html").is_file():
        return "index.html"
    candidates = sorted(build_dir.rglob("index.html"), key=lambda p: len(p.relative_to(build_dir).parts))
    return candidates[0].relative_to(build_dir).as_posix() if candidates else None


def remove_build(build_dir: str) -> None:
    if not build_dir:
        return
    path = (settings.GAMES_ROOT / build_dir).resolve()
    if settings.GAMES_ROOT.resolve() in path.parents and path.exists():
        shutil.rmtree(path)
