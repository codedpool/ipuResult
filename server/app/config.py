"""Environment configuration for the API server.

Loads server/.env. Required keys:

  DATABASE_URL     postgres connection string (same one Prisma uses)
  ADMIN_USERNAME   credential for the /admin console
  ADMIN_PASSWORD   credential for the /admin console
  AUTH_SECRET      HMAC key for session cookies — must match the client's
                   AUTH_SECRET so Next.js middleware can verify the cookie
"""
import os
from pathlib import Path

from dotenv import load_dotenv

SERVER_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(SERVER_ROOT / ".env")


def _database_url() -> str:
    url = os.environ.get("DATABASE_URL", "")
    if not url:
        raise RuntimeError("DATABASE_URL is not set — put it in server/.env")
    # SQLAlchemy resolves postgresql:// to psycopg2; we ship psycopg (v3).
    if url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)
    # channel_binding is a libpq parameter psycopg passes through, fine as-is.
    return url


DATABASE_URL = _database_url()

ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "")
AUTH_SECRET = os.environ.get("AUTH_SECRET", "")

# Natural Language SQL Academic Assistant (Groq)
GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")
GROQ_MODEL = os.environ.get("GROQ_MODEL", "openai/gpt-oss-120b")

# Session cookie: name + lifetime. The Next.js middleware reads the same name.
SESSION_COOKIE = "ipu_admin_session"
SESSION_TTL_SECONDS = 7 * 24 * 3600

# Set to "1" in production so the cookie is HTTPS-only.
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "0") == "1"

# Origin allowed to call this API directly (CORS). Through the Next.js rewrite
# proxy requests are same-origin and CORS never applies; this only matters for
# direct browser calls to :8000 during development.
FRONTEND_ORIGIN = os.environ.get("FRONTEND_ORIGIN", "http://localhost:3000")
