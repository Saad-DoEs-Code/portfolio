"""Error pages: JSON for the API, Django's plain pages everywhere else."""
from django.http import JsonResponse
from django.views.defaults import page_not_found, server_error


def not_found(request, exception=None):
    if request.path.startswith("/api/"):
        return JsonResponse({"error": "Not found."}, status=404)
    return page_not_found(request, exception)


def server_failure(request):
    if request.path.startswith("/api/"):
        return JsonResponse({"error": "The server hit an error. It has been logged."}, status=500)
    return server_error(request)
