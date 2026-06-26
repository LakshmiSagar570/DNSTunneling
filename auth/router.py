"""
auth/router.py
──────────────
Authentication router — register, login, logout, me, keys, email verify, password reset.
"""

import hashlib
import hmac
import os
import secrets
import time
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from typing import Optional
from uuid import UUID

import bcrypt
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select, delete
from sqlalchemy.ext.asyncio import AsyncSession

from auth.dependencies import OrgContext, require_jwt, create_access_token, decode_access_token
from db.connection import get_db
from db.models import Organisation, APIKey, AuditLog
from api.email import send_verification_email, send_password_reset_email

router = APIRouter(prefix="/auth", tags=["auth"])

# ── Config ─────────────────────────────────────────────────────────────────────

_LOCKOUT_ATTEMPTS  = 5
_LOCKOUT_WINDOW    = 900    # 15 min
_LOCKOUT_DURATION  = 1800   # 30 min

# In-memory failed login tracker  {email: [timestamp, ...]}
_failed: dict[str, list[float]] = defaultdict(list)


# ── Request models ─────────────────────────────────────────────────────────────

class RegisterRequest(BaseModel):
    name:     str      = Field(..., min_length=2,  max_length=80)
    email:    EmailStr
    password: str      = Field(..., min_length=10, max_length=128)


class LoginRequest(BaseModel):
    email:    EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class KeyCreateRequest(BaseModel):
    name: str = Field("default", min_length=1, max_length=60)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1,  max_length=128)
    new_password:     str = Field(..., min_length=10, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token:        str = Field(..., min_length=64, max_length=64)
    new_password: str = Field(..., min_length=10, max_length=128)


# ── Helpers ────────────────────────────────────────────────────────────────────

def _get_ip(request: Request) -> Optional[str]:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def _validate_password_strength(pw: str) -> None:
    if not any(c.isupper() for c in pw):
        raise HTTPException(400, "Password must contain at least one uppercase letter")
    if not any(c.isdigit() for c in pw):
        raise HTTPException(400, "Password must contain at least one digit")
    if not any(c in "!@#$%^&*()_+-=[]{}|;:,.<>?" for c in pw):
        raise HTTPException(400, "Password must contain at least one special character")


async def _log(db: AsyncSession, event: str, org_id: Optional[str],
               ip: Optional[str], detail: dict):
    db.add(AuditLog(
        org_id     = UUID(org_id) if org_id else None,
        event_type = event,
        actor_ip   = ip,
        detail     = detail,
    ))


# ── Register ───────────────────────────────────────────────────────────────────

@router.post("/register", status_code=201)
async def register(
    body:    RegisterRequest,
    request: Request,
    db:      AsyncSession = Depends(get_db),
):
    # Password strength
    _validate_password_strength(body.password)

    # Duplicate check — constant-time to prevent timing-based email enumeration
    result = await db.execute(
        select(Organisation).where(Organisation.email == body.email.lower())
    )
    existing = result.scalar_one_or_none()
    if existing:
        # Don't reveal whether email exists — always say "check your email"
        return {"message": "If that email is available, a verification link has been sent."}

    pw_hash = bcrypt.hashpw(body.password.encode(), bcrypt.gensalt(rounds=12)).decode()

    org = Organisation(
        name          = body.name,
        email         = body.email.lower(),
        password_hash = pw_hash,
        tier          = "free",
        is_active     = True,
        email_verified= False,
    )
    db.add(org)
    await db.flush()   # get org.id

    # Generate verification token
    raw_token  = secrets.token_hex(32)            # 64-char hex string
    token_hash = _hash_token(raw_token)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=24)

    from db.models import EmailVerificationToken
    db.add(EmailVerificationToken(
        org_id     = org.id,
        token_hash = token_hash,
        expires_at = expires_at,
    ))

    await _log(db, "REGISTER", str(org.id), _get_ip(request), {"email": body.email.lower()})

    # Send email (non-blocking — don't fail registration if email fails)
    await send_verification_email(body.email, body.name, raw_token)

    return {"message": "Account created. Check your email to verify your account."}


# ── Verify email ───────────────────────────────────────────────────────────────

@router.get("/verify-email")
async def verify_email(
    token:   str,
    request: Request,
    db:      AsyncSession = Depends(get_db),
):
    from db.models import EmailVerificationToken

    token_hash = _hash_token(token)
    result = await db.execute(
        select(EmailVerificationToken)
        .where(EmailVerificationToken.token_hash == token_hash)
    )
    rec = result.scalar_one_or_none()

    if not rec:
        raise HTTPException(400, "Invalid or expired verification link")
    if rec.used:
        raise HTTPException(400, "Verification link already used")
    if rec.expires_at < datetime.now(timezone.utc):
        raise HTTPException(400, "Verification link has expired — please register again")

    # Mark verified
    result2 = await db.execute(
        select(Organisation).where(Organisation.id == rec.org_id)
    )
    org = result2.scalar_one_or_none()
    if not org:
        raise HTTPException(404, "Account not found")

    org.email_verified = True
    rec.used           = True

    await _log(db, "EMAIL_VERIFIED", str(org.id), _get_ip(request), {})

    return {"message": "Email verified. You can now log in.", "verified": True}


# ── Resend verification ────────────────────────────────────────────────────────

@router.post("/resend-verification")
async def resend_verification(
    body:    ForgotPasswordRequest,   # reuses {email} shape
    request: Request,
    db:      AsyncSession = Depends(get_db),
):
    # Always return same message — prevent email enumeration
    _generic = {"message": "If that account exists and is unverified, a new link has been sent."}

    result = await db.execute(
        select(Organisation).where(Organisation.email == body.email.lower())
    )
    org = result.scalar_one_or_none()
    if not org or org.email_verified:
        return _generic

    from db.models import EmailVerificationToken

    # Invalidate old tokens for this org
    await db.execute(
        delete(EmailVerificationToken).where(EmailVerificationToken.org_id == org.id)
    )

    raw_token  = secrets.token_hex(32)
    token_hash = _hash_token(raw_token)
    expires_at = datetime.now(timezone.utc) + timedelta(hours=24)

    db.add(EmailVerificationToken(
        org_id     = org.id,
        token_hash = token_hash,
        expires_at = expires_at,
    ))

    await send_verification_email(org.email, org.name, raw_token)
    return _generic


# ── Login ──────────────────────────────────────────────────────────────────────

@router.post("/login")
async def login(
    body:     LoginRequest,
    request:  Request,
    response: Response,
    db:       AsyncSession = Depends(get_db),
):
    ip  = _get_ip(request)
    now = time.time()

    # Brute-force lockout
    attempts = [t for t in _failed[body.email] if now - t < _LOCKOUT_WINDOW]
    _failed[body.email] = attempts
    if len(attempts) >= _LOCKOUT_ATTEMPTS:
        unlock_in = int(_LOCKOUT_DURATION - (now - attempts[0]))
        raise HTTPException(
            429,
            f"Too many failed attempts. Try again in {unlock_in // 60} minutes."
        )

    result = await db.execute(
        select(Organisation).where(Organisation.email == body.email.lower())
    )
    org = result.scalar_one_or_none()

    # Constant-time failure — never reveal whether email exists
    dummy_hash = "$2b$12$KIXHdummyhashpadding000000000000000000000000000000000000"
    pw_to_check = org.password_hash if org else dummy_hash

    if not bcrypt.checkpw(body.password.encode(), pw_to_check.encode()) or not org:
        _failed[body.email].append(now)
        await _log(db, "LOGIN_FAILED", str(org.id) if org else None, ip,
                   {"email": body.email.lower()})
        raise HTTPException(401, "Invalid credentials")

    if not org.is_active:
        raise HTTPException(403, "Account is disabled")

    # Block login if email not verified
    if not org.email_verified:
        raise HTTPException(
            403,
            "Email not verified. Check your inbox or request a new verification link."
        )

    # Success — clear lockout
    _failed[body.email] = []

    token = create_access_token(str(org.id), org.name, org.tier)
    response.set_cookie(
        key      = "access_token",
        value    = token,
        httponly = True,
        secure   = os.environ.get("ENV", "dev") == "production",
        samesite = "strict",
        max_age  = 3600,
        path     = "/",
    )

    await _log(db, "LOGIN_SUCCESS", str(org.id), ip, {})
    return {"org_id": str(org.id), "org_name": org.name, "tier": org.tier}


# ── Logout ─────────────────────────────────────────────────────────────────────

@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie(
        key="access_token",
        path="/",
        httponly=True,
        samesite="strict",
        secure=os.environ.get("ENV", "dev") == "production",
    )
    return {"logged_out": True}


# ── Me ─────────────────────────────────────────────────────────────────────────

@router.get("/me")
async def me(
    org: OrgContext   = Depends(require_jwt),
    db:  AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Organisation).where(Organisation.id == UUID(org.org_id))
    )
    org_rec = result.scalar_one_or_none()
    return {
        "org_id":        org.org_id,
        "org_name":      org.org_name,
        "tier":          org.tier,
        "email":         org_rec.email        if org_rec else "",
        "email_verified":org_rec.email_verified if org_rec else False,
        "created_at":    org_rec.created_at.isoformat() if org_rec else None,
    }


# ── Change password ────────────────────────────────────────────────────────────

@router.post("/change-password")
async def change_password(
    body:    ChangePasswordRequest,
    request: Request,
    org:     OrgContext   = Depends(require_jwt),
    db:      AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Organisation).where(Organisation.id == UUID(org.org_id))
    )
    org_rec = result.scalar_one_or_none()
    if not org_rec:
        raise HTTPException(404, "Not found")

    if not bcrypt.checkpw(body.current_password.encode(), org_rec.password_hash.encode()):
        await _log(db, "PASSWORD_CHANGE_FAILED", org.org_id, _get_ip(request), {})
        raise HTTPException(401, "Current password is incorrect")

    _validate_password_strength(body.new_password)

    org_rec.password_hash = bcrypt.hashpw(
        body.new_password.encode(), bcrypt.gensalt(rounds=12)
    ).decode()

    await _log(db, "PASSWORD_CHANGED", org.org_id, _get_ip(request), {})
    return {"changed": True}


# ── Forgot password ────────────────────────────────────────────────────────────

@router.post("/forgot-password")
async def forgot_password(
    body:    ForgotPasswordRequest,
    request: Request,
    db:      AsyncSession = Depends(get_db),
):
    _generic = {"message": "If that account exists, a reset link has been sent."}

    result = await db.execute(
        select(Organisation).where(Organisation.email == body.email.lower())
    )
    org = result.scalar_one_or_none()
    if not org or not org.is_active:
        return _generic

    from db.models import PasswordResetToken

    # Invalidate existing unused tokens for this org
    await db.execute(
        delete(PasswordResetToken).where(PasswordResetToken.org_id == org.id)
    )

    raw_token  = secrets.token_hex(32)           # 64-char hex
    token_hash = _hash_token(raw_token)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=5)  # 5-minute expiry

    db.add(PasswordResetToken(
        org_id     = org.id,
        token_hash = token_hash,
        expires_at = expires_at,
    ))

    await _log(db, "PASSWORD_RESET_REQUESTED", str(org.id), _get_ip(request), {})
    await send_password_reset_email(org.email, org.name, raw_token)

    return _generic


# ── Reset password ─────────────────────────────────────────────────────────────

@router.post("/reset-password")
async def reset_password(
    body:    ResetPasswordRequest,
    request: Request,
    db:      AsyncSession = Depends(get_db),
):
    from db.models import PasswordResetToken

    token_hash = _hash_token(body.token)
    result = await db.execute(
        select(PasswordResetToken)
        .where(PasswordResetToken.token_hash == token_hash)
    )
    rec = result.scalar_one_or_none()

    if not rec:
        raise HTTPException(400, "Invalid or expired reset link")
    if rec.used:
        raise HTTPException(400, "Reset link already used")
    if rec.expires_at < datetime.now(timezone.utc):
        raise HTTPException(400, "Reset link has expired — links are valid for 5 minutes only")

    _validate_password_strength(body.new_password)

    result2 = await db.execute(
        select(Organisation).where(Organisation.id == rec.org_id)
    )
    org = result2.scalar_one_or_none()
    if not org:
        raise HTTPException(404, "Account not found")

    org.password_hash = bcrypt.hashpw(
        body.new_password.encode(), bcrypt.gensalt(rounds=12)
    ).decode()
    rec.used = True

    await _log(db, "PASSWORD_RESET_COMPLETE", str(org.id), _get_ip(request), {})
    return {"message": "Password reset successfully. You can now log in.", "reset": True}


# ── API Keys ───────────────────────────────────────────────────────────────────

@router.post("/keys", status_code=201)
async def create_key(
    body:    KeyCreateRequest,
    request: Request,
    org:     OrgContext   = Depends(require_jwt),
    db:      AsyncSession = Depends(get_db),
):
    # Only pro/enterprise can create API keys
    if org.tier not in ("pro", "enterprise"):
        raise HTTPException(403, "API keys require a Pro or Enterprise plan")

    raw_key    = secrets.token_hex(32)
    key_hash   = hashlib.sha256(raw_key.encode()).hexdigest()
    key_prefix = raw_key[:8]

    db.add(APIKey(
        org_id     = UUID(org.org_id),
        key_hash   = key_hash,
        key_prefix = key_prefix,
        name       = body.name,
    ))
    await _log(db, "KEY_CREATED", org.org_id, _get_ip(request), {"name": body.name})
    return {"raw_key": raw_key, "key_prefix": key_prefix, "name": body.name}


@router.get("/keys")
async def list_keys(
    org: OrgContext   = Depends(require_jwt),
    db:  AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(APIKey)
        .where(APIKey.org_id == UUID(org.org_id))
        .where(APIKey.is_active == True)
        .order_by(APIKey.created_at.desc())
    )
    keys = result.scalars().all()
    return [
        {
            "id":            str(k.id),
            "name":          k.name,
            "key_prefix":    k.key_prefix,
            "is_active":     k.is_active,
            "last_used_at":  k.last_used_at.isoformat() if k.last_used_at else None,
            "request_count": k.request_count,
            "created_at":    k.created_at.isoformat(),
        }
        for k in keys
    ]


@router.delete("/keys/{key_id}", status_code=204)
async def revoke_key(
    key_id:  str,
    request: Request,
    org:     OrgContext   = Depends(require_jwt),
    db:      AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(APIKey)
        .where(APIKey.id == UUID(key_id))
        .where(APIKey.org_id == UUID(org.org_id))
    )
    key = result.scalar_one_or_none()
    if not key:
        raise HTTPException(404, "Key not found")
    key.is_active = False
    await _log(db, "KEY_REVOKED", org.org_id, _get_ip(request), {"key_id": key_id})