# Game builds

Games are now uploaded through the Django admin (Games → Playable build) or with
`python manage.py import_build <slug> path/to/build.zip` in `backend/`. The back end serves
them at `/play/<slug>/` with the headers Unity WebGL needs.

This folder is only a fallback for hosting a build statically without the back end.
