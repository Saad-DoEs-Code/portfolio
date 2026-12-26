"""Django settings. Everything environment-specific comes from backend/.env (see .env.example)."""
import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def env_bool(name: str, default: bool = False) -> bool:
    return os.getenv(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str, default: str = "") -> list[str]:
    return [v.strip() for v in os.getenv(name, default).split(",") if v.strip()]


# Off unless .env turns it on, so a missing setting can never expose debug pages in production.
DEBUG = env_bool("DJANGO_DEBUG", False)
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY") or ("dev-only-insecure-key" if DEBUG else "")
if not SECRET_KEY:
    raise RuntimeError("Set DJANGO_SECRET_KEY when DJANGO_DEBUG is off.")

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")
CSRF_TRUSTED_ORIGINS = env_list("DJANGO_CSRF_TRUSTED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")

# The admin lives at /<ADMIN_URL>. A less obvious path keeps bots off the login page.
ADMIN_URL = os.getenv("DJANGO_ADMIN_URL", "admin/").strip("/") + "/"

# --- Production (behind nginx with HTTPS) ----------------------------------------
# nginx terminates TLS and tells Django the original scheme.
if env_bool("DJANGO_BEHIND_PROXY", False):
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    USE_X_FORWARDED_HOST = True
if not DEBUG:
    SECURE_SSL_REDIRECT = env_bool("DJANGO_SSL_REDIRECT", True)
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    # Start modest; raise to a year (31536000) once HTTPS has run cleanly for a while.
    SECURE_HSTS_SECONDS = int(os.getenv("DJANGO_HSTS_SECONDS", "86400"))
    SECURE_CONTENT_TYPE_NOSNIFF = True
    SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
    # Deliberately off: includeSubDomains would force HTTPS on every other subdomain you might host,
    # and preload lists are very hard to leave. Revisit both once the domain only serves this site.
    SILENCED_SYSTEM_CHECKS = ["security.W005", "security.W021"]

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "showcase",
    "content",
    "cv",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "config.middleware.JsonGZipMiddleware",
    "config.middleware.AdminLoginThrottle",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Game builds are uploaded through the admin; Unity WebGL builds can be large.
FILE_UPLOAD_MAX_MEMORY_SIZE = 10 * 1024 * 1024
# Request bodies other than file uploads (API JSON, admin forms). The public API needs far less.
DATA_UPLOAD_MAX_MEMORY_SIZE = 2 * 1024 * 1024
GAMES_ROOT = MEDIA_ROOT / "games"
GAME_BUILD_MAX_UNCOMPRESSED = int(os.getenv("GAME_BUILD_MAX_UNCOMPRESSED_MB", "1024")) * 1024 * 1024
GAME_BUILD_MAX_FILES = int(os.getenv("GAME_BUILD_MAX_FILES", "5000"))

# Unity's multithreaded builds need the page to be cross-origin isolated.
# The game file view sends these on every response it serves.
GAME_RESPONSE_HEADERS = {
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "credentialless",
    "Cross-Origin-Resource-Policy": "same-origin",
}

# --- Live demos -------------------------------------------------------------
# Site-wide default provider; each demo can override it in the admin.
#   "anthropic": Claude via the official SDK (ANTHROPIC_API_KEY or an `ant auth login` profile)
#   "groq":      Groq via its official SDK (GROQ_API_KEY)
#   "mock":      streams a canned reply and costs nothing, for local work
LLM_PROVIDER = os.getenv("LLM_PROVIDER", "anthropic")
LLM_DEFAULT_MODEL = os.getenv("LLM_DEFAULT_MODEL", "claude-opus-5-5")
GROQ_DEFAULT_MODEL = os.getenv("GROQ_DEFAULT_MODEL", "openai/gpt-oss-20b")

# Per-visitor request budget for each demo, per hour.
DEMO_RATE_LIMIT_PER_HOUR = int(os.getenv("DEMO_RATE_LIMIT_PER_HOUR", "20"))
# Paid model calls per day across all visitors and demos together (0 turns the cap off).
DEMO_GLOBAL_LIMIT_PER_DAY = int(os.getenv("DEMO_GLOBAL_LIMIT_PER_DAY", "300"))
# Behind a reverse proxy, trust the first X-Forwarded-For hop for rate limiting.
TRUST_X_FORWARDED_FOR = env_bool("TRUST_X_FORWARDED_FOR", False)

SCRAPER_TIMEOUT_SECONDS = float(os.getenv("SCRAPER_TIMEOUT_SECONDS", "8"))
# CV engine (backend/cv): how often GitHub and itch.io are re-read, and whether the AI words the summary.
CV_REFRESH_HOURS = float(os.getenv("CV_REFRESH_HOURS", "6"))
CV_SOURCE_TIMEOUT = float(os.getenv("CV_SOURCE_TIMEOUT", "6"))
CV_AI_SUMMARY = env_bool("CV_AI_SUMMARY", True)
CV_SITE_URL = os.getenv("CV_SITE_URL", "").strip().rstrip("/")
SCRAPER_MAX_BYTES = int(os.getenv("SCRAPER_MAX_BYTES", str(2 * 1024 * 1024)))

# Rate limits live in the cache. In production several gunicorn workers must share one count,
# so use a file cache on disk; in development the in-memory cache is enough.
CACHES = {
    "default": (
        {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}
        if DEBUG
        else {"BACKEND": "django.core.cache.backends.filebased.FileBasedCache", "LOCATION": str(BASE_DIR / "cache")}
    )
}

# Server errors: always written to the service log (journalctl -u portfolio). If ADMINS and an
# SMTP server are set in .env, Django also emails each 500 with its traceback.
ADMINS = [("Admin", a) for a in env_list("DJANGO_ADMINS")]
SERVER_EMAIL = os.getenv("DJANGO_SERVER_EMAIL", "portfolio@localhost")
EMAIL_HOST = os.getenv("EMAIL_HOST", "localhost")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS", True)

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "{levelname} {name}: {message}", "style": "{"}},
    "handlers": {
        "console": {"class": "logging.StreamHandler", "formatter": "plain"},
        "mail_admins": {"class": "django.utils.log.AdminEmailHandler", "level": "ERROR"},
    },
    "loggers": {
        "showcase": {"handlers": ["console"], "level": "INFO"},
        "django.request": {"handlers": ["console", "mail_admins"], "level": "ERROR", "propagate": False},
    },
}
