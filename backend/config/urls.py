from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path

admin.site.site_header = "Orbital Portfolio · Mission Control"
admin.site.site_title = "Orbital Portfolio admin"
admin.site.index_title = "Games and live demos"

urlpatterns = [
    path(settings.ADMIN_URL, admin.site.urls),
    path("", include("showcase.urls")),
]

handler404 = "config.errors.not_found"
handler500 = "config.errors.server_failure"

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
