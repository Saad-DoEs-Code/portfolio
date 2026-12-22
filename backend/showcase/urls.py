from django.urls import path, re_path

from content.views import content as content_view

from . import game_files, leaderboard, views

urlpatterns = [
    path("api/health/", views.health),
    path("api/showcase/", views.showcase),
    path("api/content/", content_view),
    path("api/demos/<slug:slug>/chat/", views.demo_chat),
    path("api/demos/<slug:slug>/scrape/", views.demo_scrape),
    path("api/leaderboard/", leaderboard.leaderboard),
    path("play/<slug:slug>/", game_files.serve_game_file),
    re_path(r"^play/(?P<slug>[-\w]+)/(?P<path>.+)$", game_files.serve_game_file),
]
