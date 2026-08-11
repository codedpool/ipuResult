"""SQLAlchemy engine/session against the Prisma-managed database.

The schema itself is still owned by client/prisma/schema.prisma (Prisma CLI
runs the migrations); this module only connects to the resulting tables.
"""
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.config import DATABASE_URL

# pool_pre_ping revalidates connections — Neon auto-suspends when idle and
# kills server-side connections, so a stale pooled connection is common.
engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_size=5,
    max_overflow=10,
    pool_recycle=280,
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db():
    """FastAPI dependency: one session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
