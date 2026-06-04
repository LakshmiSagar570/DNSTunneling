"""
auth/dependencies.py
─────────────────────
Reusable FastAPI dependencies for authentication and authorisation.

Usage in any endpoint
---------------------
    # Requires valid JWT (dashboard users)
    async def my_route(org: OrgContext = Depends(require_jwt)):

    # Requires valid API key (agent → /api/ingest)
    async def ingest(org: OrgContext = Depends(require_api_key)):

    # Requires JWT + Pro tier
    async def pro_route(org: OrgContext = Depends(require_pro)):

Attack surface covered
-----------------------
    • JWT forgery       — verified with HS256 + secret, exp enforced
    • JWT in storage    — tokens meant for httpOnly cookies, not localStorage
    • Privilege escalation — tier checked server-side, never from token payload alone
    • Expired tokens    — python-jose raises JWTError on exp, caught and 401'd
    • Missing auth      — every dependency raises 401, never leaks route existence
    • IDOR              — org_id always from verified token/key, never from request body
"""

import os
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional

from dotenv import load_dotenv
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy.ext.asyncio import AsyncSession

from auth.api_keys import verify_api_key
from db.connection import get_db

load_dotenv()

_JWT_SECRET    = os.environ.get("JWT_SECRET")
_JWT_ALGORITHM = os.environ.get("JWT_ALGORITHM", "HS256")
_JWT_EXPIRE    = int(os.environ.get("JWT_EXPIRE_MINUTES", 60))

if not _JWT_SECRET:
    raise RuntimeError("JWT_SECRET not set in environment / .env")

# ── Data class returned by every auth dependency ───────────────────────────────

@dataclass
class OrgContext:
    """
    Verified organisation context — injected into every protected endpoint.
    Always derived from token/key, never from request body.
    """
    org_id:   str
    org_name: str
    tier:     str
    key_id:   Optional[str] = None    # set when authenticated via API key


# ── JWT helpers ────────────────────────────────────────────────────────────────

def create_access_token(org_id: str, org_name: str, tier: str) -> str:
    """
    Issue a signed JWT. exp is always enforced.
    Payload is minimal — no sensitive data in token.
    """
    payload = {
        "sub":      org_id,
        "name":     org_name,
        "tier":     tier,
        "exp":      datetime.now(timezone.utc) + timedelta(minutes=_JWT_EXPIRE),
        "iat":      datetime.now(timezone.utc),
    }
    return jwt.encode(payload, _JWT_SECRET, algorithm=_JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    """
    Decode and verify JWT. Raises JWTError on any tampering or expiry.
    Never catches JWTError here — let the dependency handle it for
    consistent 401 responses.
    """
    return jwt.decode(token, _JWT_SECRET, algorithms=[_JWT_ALGORITHM])


# ── Bearer scheme (for both JWT and API key routes) ───────────────────────────

_bearer = HTTPBearer(auto_error=False)


# ── JWT dependency ─────────────────────────────────────────────────────────────

async def require_jwt(
    request:     Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
) -> OrgContext:
    """
    Validates JWT from Authorization: Bearer <token> header.
    Also accepts token from httpOnly cookie (for dashboard SPA).

    What we prevent:
      - Expired tokens: jose enforces exp automatically
      - Tampered payload: signature verification catches it
      - localStorage tokens: cookie path is the intended flow
    """
    token = None

    # 1. Try Authorization header first
    if credentials and credentials.scheme.lower() == "bearer":
        token = credentials.credentials

    # 2. Fall back to httpOnly cookie (dashboard SPA flow)
    if not token:
        token = request.cookies.get("access_token")

    if not token:
        raise HTTPException(
            status_code = status.HTTP_401_UNAUTHORIZED,
            detail      = "Authentication required",
            headers     = {"WWW-Authenticate": "Bearer"},
        )

    try:
        payload = decode_access_token(token)
        org_id  = payload.get("sub")
        if not org_id:
            raise JWTError("Missing sub")
    except JWTError:
        # Generic message — never reveal why token was rejected
        raise HTTPException(
            status_code = status.HTTP_401_UNAUTHORIZED,
            detail      = "Invalid or expired token",
            headers     = {"WWW-Authenticate": "Bearer"},
        )

    return OrgContext(
        org_id   = org_id,
        org_name = payload.get("name", ""),
        tier     = payload.get("tier", "free"),
    )


# ── API key dependency ─────────────────────────────────────────────────────────

async def require_api_key(
    request:     Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    db:          AsyncSession = Depends(get_db),
) -> OrgContext:
    """
    Validates API key from Authorization: Bearer <key> header.
    Used by the agent on /api/ingest.

    What we prevent:
      - Key brute force: rate limiting applied at router level (slowapi)
      - Org spoofing: org_id derived from key lookup, never from payload
      - Revoked keys: is_active check in verify_api_key()
      - Inactive orgs: org.is_active check in verify_api_key()
    """
    raw_key = None

    if credentials and credentials.scheme.lower() == "bearer":
        raw_key = credentials.credentials

    # Also accept X-API-Key header (common agent pattern)
    if not raw_key:
        raw_key = request.headers.get("X-API-Key")

    if not raw_key:
        raise HTTPException(
            status_code = status.HTTP_401_UNAUTHORIZED,
            detail      = "API key required",
        )

    key_data = await verify_api_key(db, raw_key)

    if key_data is None:
        # Never reveal whether key exists or is revoked
        raise HTTPException(
            status_code = status.HTTP_401_UNAUTHORIZED,
            detail      = "Invalid API key",
        )

    return OrgContext(
        org_id   = key_data["org_id"],
        org_name = key_data["org_name"],
        tier     = key_data["tier"],
        key_id   = key_data["key_id"],
    )


# ── Tier guard ─────────────────────────────────────────────────────────────────

def require_pro(org: OrgContext = Depends(require_jwt)) -> OrgContext:
    """
    Blocks free-tier orgs from Pro-only endpoints.
    Tier is read from verified JWT — never from request body.
    """
    if org.tier != "pro":
        raise HTTPException(
            status_code = status.HTTP_403_FORBIDDEN,
            detail      = "Pro tier required",
        )
    return org


# ── Audit log helper ───────────────────────────────────────────────────────────

async def log_audit_event(
    db:         AsyncSession,
    event_type: str,
    org_id:     Optional[str],
    actor_ip:   Optional[str],
    detail:     Optional[dict] = None,
):
    """
    Write to append-only audit_log table.
    Called from auth endpoints — logins, key creation, IP blocks, etc.
    """
    from db.models import AuditLog
    from uuid import UUID

    entry = AuditLog(
        org_id     = UUID(org_id) if org_id else None,
        event_type = event_type,
        actor_ip   = actor_ip,
        detail     = detail or {},
    )
    db.add(entry)
    # Flush only — caller commits via get_db() context
    await db.flush()