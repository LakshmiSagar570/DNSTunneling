# tests/conftest.py
"""
Uses subprocess psql to flip email_verified — completely sidesteps
asyncpg loop-binding issues for the DB setup step.
"""
import os
import secrets
import subprocess

import pytest
import pytest_asyncio
from dotenv import load_dotenv
from httpx import AsyncClient, ASGITransport
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy import text

load_dotenv()


def _make_engine():
    url = os.environ["DATABASE_URL"]
    return create_async_engine(url, pool_pre_ping=True, pool_size=2, max_overflow=2)


def _psql_verify_email(email: str) -> str:
    """Flip email_verified and return org_id — runs via subprocess psql, zero asyncpg."""
    url = os.environ["DATABASE_URL"]
    # asyncpg URL → psql URL
    psql_url = url.replace("postgresql+asyncpg://", "postgresql://")
    result = subprocess.run(
        ["psql", psql_url, "-t", "-c",
         f"UPDATE organisations SET email_verified=TRUE WHERE email='{email}' RETURNING id;"],
        capture_output=True, text=True
    )
    return result.stdout.strip()


@pytest_asyncio.fixture
async def client():
    """Fresh ASGI client with fresh DB engine per test."""
    from api.server import app
    from db.connection import get_db

    engine = _make_engine()
    TestSession = async_sessionmaker(
        bind=engine, class_=AsyncSession,
        expire_on_commit=False, autocommit=False, autoflush=False,
    )

    async def override_get_db():
        async with TestSession() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db

    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as ac:
        yield ac

    app.dependency_overrides.clear()
    await engine.dispose()


@pytest_asyncio.fixture
async def verified_org(client):
    """Register unique org, verify email via psql subprocess (no asyncpg loop conflict)."""
    email = f"test_{secrets.token_hex(4)}@example.com"
    await client.post("/auth/register", json={
        "name": "TestOrg", "email": email, "password": "Test@1234!"
    })
    org_id = _psql_verify_email(email)
    return {"email": email, "org_id": org_id}


@pytest_asyncio.fixture
async def auth_cookies(client, verified_org):
    resp = await client.post("/auth/login", json={
        "email": verified_org["email"], "password": "Test@1234!"
    })
    assert resp.status_code == 200, f"Login failed: {resp.text}"
    return resp.cookies
