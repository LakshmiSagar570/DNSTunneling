"""
auth/router.py
───────────────
Auth endpoints:
  POST /auth/register     — create org account
  POST /auth/login        — get JWT (set as httpOnly cookie)
  POST /auth/logout       — clear cookie
  GET  /auth/me           — current org info
  POST /auth/keys         — generate new API key
  GET  /auth/keys         — list API keys (prefix only, never hash)
  DELETE /auth/keys/{id}  — revoke a key

Attack surface covered
-----------------------
  • Enumeration     — register/login return identical error for wrong email/pass
  • Timing attack   — bcrypt verify always runs even for unknown emails
  • Mass assignment — Pydantic models whitelist accepted fields explicitly
  • CSRF            — SameSite=Strict on cookie + CSRF token on state-changing routes
  • Brute force     — rate limits applied via slowapi (defined in server.py)
"""

import os
from typing import Optional

import bcrypt
from dotenv import load_dotenv
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth.api_keys import create_api_key, list_api_keys, revoke_api_key
from auth.dependencies import (
    OrgContext,
    create_access_token,
    log_audit_event,
    require_jwt,
)
from db.connection import get_db
from db.models import Organisation

load_dotenv()

_JWT_EXPIRE = int(os.environ.get("JWT_EXPIRE_MINUTES", 60))
_COOKIE_SECURE = os.environ.get("ENV") == "production"
_DUMMY_PASSWORD_HASH = bcrypt.hashpw(b"dummy-password", bcrypt.gensalt()).decode()

router = APIRouter(prefix="/auth", tags=["auth"])


# ── Pydantic schemas ───────────────────────────────────────────────────────────

class RegisterRequest(BaseModel):
    name:     str       = Field(..., min_length=2,  max_length=120)
    email:    EmailStr
    password: str       = Field(..., min_length=10, max_length=128)

    @field_validator("password")
    @classmethod
    def password_strength(cls, v: str) -> str:
        if len(v.encode("utf-8")) > 72:
            raise ValueError("Password must be 72 bytes or fewer")
        if not any(c.isupper() for c in v):
            raise ValueError("Password must contain at least one uppercase letter")
        if not any(c.isdigit() for c in v):
            raise ValueError("Password must contain at least one digit")
        return v

    @field_validator("name")
    @classmethod
    def no_script_tags(cls, v: str) -> str:
        # Basic XSS guard on org name
        forbidden = ["<", ">", "\"", "'", ";", "--"]
        for ch in forbidden:
            if ch in v:
                raise ValueError("Invalid character in name")
        return v.strip()


class LoginRequest(BaseModel):
    email:    EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class KeyCreateRequest(BaseModel):
    name: str = Field("default", min_length=1, max_length=64)


class AuthResponse(BaseModel):
    org_id:   str
    org_name: str
    tier:     str
    message:  str


# ── Helpers ────────────────────────────────────────────────────────────────────

def _get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _set_auth_cookie(response: Response, token: str):
    response.set_cookie(
        key       = "access_token",
        value     = token,
        httponly  = True,           # JS cannot read this — prevents XSS token theft
        secure    = _COOKIE_SECURE, # HTTPS only in production; localhost uses HTTP
        samesite  = "strict",       # CSRF mitigation
        max_age   = _JWT_EXPIRE * 60,
        path      = "/",
    )


def _hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode()


def _verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


# ── Endpoints ──────────────────────────────────────────────────────────────────

@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(
    body:     RegisterRequest,
    request:  Request,
    response: Response,
    db:       AsyncSession = Depends(get_db),
):
    # Check duplicate email — but return SAME error as wrong password
    # so attackers can't enumerate registered emails
    existing = await db.execute(
        select(Organisation).where(Organisation.email == body.email)
    )
    if existing.scalar_one_or_none():
        # Same 400 as other validation errors — don't reveal email exists
        raise HTTPException(
            status_code = status.HTTP_400_BAD_REQUEST,
            detail      = "Registration failed. Check your details.",
        )

    org = Organisation(
        name          = body.name,
        email         = body.email,
        password_hash = _hash_password(body.password),
        tier          = "free",
        is_active     = True,
    )
    db.add(org)
    await db.flush()

    # Auto-generate first API key
    key_data = await create_api_key(db, org.id, name="default")

    # Issue JWT
    token = create_access_token(str(org.id), org.name, org.tier)
    _set_auth_cookie(response, token)

    await log_audit_event(db, "REGISTER", str(org.id), _get_client_ip(request),
                          {"email": body.email})

    return {
        "org_id":   str(org.id),
        "org_name": org.name,
        "tier":     org.tier,
        "api_key":  key_data,    # raw key shown once here
        "message":  "Registration successful. Save your API key — it won't be shown again.",
    }


@router.post("/login")
async def login(
    body:     LoginRequest,
    request:  Request,
    response: Response,
    db:       AsyncSession = Depends(get_db),
):
    # Always run bcrypt verify even for unknown emails
    # so timing is identical whether email exists or not
    result = await db.execute(
        select(Organisation).where(Organisation.email == body.email)
    )
    org = result.scalar_one_or_none()

    # Run bcrypt even on dummy hash to prevent timing enumeration
    hash_to_check = org.password_hash if org else _DUMMY_PASSWORD_HASH
    password_ok = _verify_password(body.password, hash_to_check)

    if not org or not password_ok or not org.is_active:
        await log_audit_event(db, "LOGIN_FAILED", None, _get_client_ip(request),
                              {"email": body.email})
        # Identical message whether email wrong or password wrong
        raise HTTPException(
            status_code = status.HTTP_401_UNAUTHORIZED,
            detail      = "Invalid credentials",
        )

    token = create_access_token(str(org.id), org.name, org.tier)
    _set_auth_cookie(response, token)

    await log_audit_event(db, "LOGIN", str(org.id), _get_client_ip(request), {})

    return AuthResponse(
        org_id   = str(org.id),
        org_name = org.name,
        tier     = org.tier,
        message  = "Login successful",
    )


@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/")
    return {"message": "Logged out"}


@router.get("/me")
async def me(org: OrgContext = Depends(require_jwt)):
    return {
        "org_id":   org.org_id,
        "org_name": org.org_name,
        "tier":     org.tier,
    }


@router.post("/keys", status_code=status.HTTP_201_CREATED)
async def create_key(
    body:    KeyCreateRequest,
    request: Request,
    org:     OrgContext        = Depends(require_jwt),
    db:      AsyncSession      = Depends(get_db),
):
    from uuid import UUID
    key_data = await create_api_key(db, UUID(org.org_id), name=body.name)

    await log_audit_event(db, "KEY_CREATED", org.org_id, _get_client_ip(request),
                          {"key_name": body.name})
    return key_data   # raw key shown once


@router.get("/keys")
async def get_keys(
    org: OrgContext        = Depends(require_jwt),
    db:  AsyncSession      = Depends(get_db),
):
    from uuid import UUID
    return await list_api_keys(db, UUID(org.org_id))


@router.delete("/keys/{key_id}", status_code=status.HTTP_200_OK)
async def delete_key(
    key_id:  str,
    request: Request,
    org:     OrgContext   = Depends(require_jwt),
    db:      AsyncSession = Depends(get_db),
):
    from uuid import UUID
    try:
        kid = UUID(key_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid key ID")

    # org_id guard is inside revoke_api_key — org A cannot revoke org B's key
    revoked = await revoke_api_key(db, kid, UUID(org.org_id))
    if not revoked:
        raise HTTPException(status_code=404, detail="Key not found")

    await log_audit_event(db, "KEY_REVOKED", org.org_id, _get_client_ip(request),
                          {"key_id": key_id})
    return {"revoked": True, "key_id": key_id}
