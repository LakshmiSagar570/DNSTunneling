"""
db/connection.py
─────────────────
Async SQLAlchemy engine + session factory.
All DB access goes through get_db() dependency — never instantiate
sessions directly elsewhere.
"""

import os
from contextlib import asynccontextmanager
from typing import AsyncGenerator

from dotenv import load_dotenv
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

load_dotenv()

DATABASE_URL = os.environ.get("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL not set in environment / .env")

# ── Engine ─────────────────────────────────────────────────────────────────────
# pool_pre_ping=True — drops stale connections silently (important for Supabase)
# pool_size / max_overflow — tune based on your Postgres max_connections
engine = create_async_engine(
    DATABASE_URL,
    pool_pre_ping   = True,
    pool_size       = 10,
    max_overflow    = 20,
    pool_timeout    = 30,
    echo            = False,   # set True only for query debugging
    connect_args={
        "server_settings": {
            "statement_timeout": "30000",    # 30s max per query
            "lock_timeout": "10000",         # 10s max waiting for locks
        }
    }
)

# ── Session factory ────────────────────────────────────────────────────────────
AsyncSessionLocal = async_sessionmaker(
    bind          = engine,
    class_        = AsyncSession,
    expire_on_commit = False,
    autocommit    = False,
    autoflush     = False,
)

# ── Base for ORM models ────────────────────────────────────────────────────────
class Base(DeclarativeBase):
    pass


# ── FastAPI dependency ─────────────────────────────────────────────────────────
async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """
    Yields a DB session per request, always closes it after.
    Usage in endpoint:
        async def my_route(db: AsyncSession = Depends(get_db)):
    """
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


# ── Startup / shutdown helpers (called from server lifespan) ───────────────────
async def init_db():
    """Verify connection is alive at startup."""
    from sqlalchemy import text
    async with engine.begin() as conn:
        await conn.execute(text("SELECT 1"))
    print("[db] PostgreSQL connection OK")


async def close_db():
    await engine.dispose()
    print("[db] PostgreSQL connection pool closed")