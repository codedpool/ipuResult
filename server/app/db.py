"""SQLAlchemy engine/session against the Prisma-managed database.

The schema itself is still owned by client/prisma/schema.prisma (Prisma CLI
runs the migrations); this module only connects to the resulting tables.
"""
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.config import DATABASE_URL, DB_CONNECT_ARGS

# pool_pre_ping revalidates stale connections after a managed TiDB/MySQL
# service has been idle or a network path has been refreshed.
engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_size=5,
    max_overflow=10,
    pool_recycle=280,
    connect_args=DB_CONNECT_ARGS,
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db():
    """FastAPI dependency: one session per request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
