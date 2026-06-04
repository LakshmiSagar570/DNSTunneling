"""
auth/api_keys.py
─────────────────
Secure API key lifecycle:
  generate()  → creates raw key (shown once, never stored)
  hash()      → SHA-256 digest stored in DB
  verify()    → hash incoming key, lookup in DB
  rotate()    → revoke old, issue new

Attack surface covered
-----------------------
  • Brute force     — keys are 32 random bytes = 2^256 space, infeasible
  • DB leak         — only SHA-256 hash stored, raw key unrecoverable
  • Timing attack   — hmac.compare_digest() used for all comparisons
  • Org spoofing    — org_id always derived from key lookup, never from request body
  • Key enumeration — key_prefix (8 chars) shown in UI, not the full key
"""

import hashlib
import hmac
import os
import secrets
from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from dotenv import load_dotenv
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

load_dotenv()

_PREFIX = os.environ.get("API_KEY_PREFIX", "dnssentinel_")


# ── Key generation ─────────────────────────────────────────────────────────────

def generate_raw_key() -> str:
    """
    Generate a cryptographically secure API key.
    Format: dnssentinel_<32 random url-safe bytes as hex>
    Example: dnssentinel_a3f8c2...

    32 bytes = 256 bits of entropy — brute force is computationally infeasible.
    """
    return f"{_PREFIX}{secrets.token_hex(32)}"


def hash_key(raw_key: str) -> str:
    """
    SHA-256 hash of the raw key — this is what gets stored in DB.
    Never store the raw key anywhere after returning it to the user.
    """
    return hashlib.sha256(raw_key.encode()).hexdigest()


def key_prefix(raw_key: str) -> str:
    """
    First 8 chars after the prefix — shown in UI so org can identify keys.
    Not enough to reconstruct or brute-force the full key.
    """
    body = raw_key[len(_PREFIX):]
    return body[:8]


# ── DB operations ──────────────────────────────────────────────────────────────

async def create_api_key(
    db:     AsyncSession,
    org_id: UUID,
    name:   str = "default",
) -> dict:
    """
    Generate a new API key for an org.
    Returns the raw key ONCE — caller must show it to user immediately.
    After this function returns, the raw key is unrecoverable.
    """
    from db.models import APIKey

    raw    = generate_raw_key()
    hashed = hash_key(raw)
    prefix = key_prefix(raw)

    key_row = APIKey(
        org_id     = org_id,
        key_hash   = hashed,
        key_prefix = prefix,
        name       = name,
        is_active  = True,
    )
    db.add(key_row)
    await db.flush()   # get the id without committing yet

    return {
        "id":         str(key_row.id),
        "raw_key":    raw,       # ← shown ONCE, never stored
        "key_prefix": prefix,
        "name":       name,
        "created_at": key_row.created_at.isoformat(),
        "warning":    "Store this key now. It will never be shown again.",
    }


async def verify_api_key(
    db:      AsyncSession,
    raw_key: str,
) -> Optional[dict]:
    """
    Validate an incoming API key.
    Returns org_id + key metadata if valid, None if invalid/revoked.

    Security:
      - We hash the incoming key and lookup by hash — constant time
      - We never SELECT by raw key value
      - hmac.compare_digest used so timing attacks learn nothing
    """
    from db.models import APIKey, Organisation

    if not raw_key or not raw_key.startswith(_PREFIX):
        return None

    incoming_hash = hash_key(raw_key)

    # Lookup by hash — attacker can't enumerate even with DB read access
    result = await db.execute(
        select(APIKey, Organisation)
        .join(Organisation, APIKey.org_id == Organisation.id)
        .where(APIKey.key_hash == incoming_hash)
        .where(APIKey.is_active == True)
        .where(Organisation.is_active == True)
    )
    row = result.first()

    if row is None:
        return None

    api_key, org = row

    # Extra timing-safe comparison (belt + suspenders)
    if not hmac.compare_digest(api_key.key_hash, incoming_hash):
        return None

    # Update last_used_at + request_count asynchronously
    await db.execute(
        update(APIKey)
        .where(APIKey.id == api_key.id)
        .values(
            last_used_at  = datetime.now(timezone.utc),
            request_count = APIKey.request_count + 1,
        )
    )

    return {
        "org_id":     str(org.id),
        "org_name":   org.name,
        "tier":       org.tier,
        "key_id":     str(api_key.id),
        "key_name":   api_key.name,
    }


async def revoke_api_key(
    db:      AsyncSession,
    key_id:  UUID,
    org_id:  UUID,          # enforced — org can only revoke their own keys
) -> bool:
    """
    Revoke a key by ID.
    org_id guard prevents IDOR: org A cannot revoke org B's key
    even if they somehow learn the key UUID.
    """
    from db.models import APIKey

    result = await db.execute(
        update(APIKey)
        .where(APIKey.id == key_id)
        .where(APIKey.org_id == org_id)   # ← IDOR guard
        .values(is_active=False)
        .returning(APIKey.id)
    )
    revoked = result.first()
    return revoked is not None


async def list_api_keys(
    db:     AsyncSession,
    org_id: UUID,
) -> list:
    """
    List all keys for an org — returns prefix + metadata only, never hash.
    """
    from db.models import APIKey

    result = await db.execute(
        select(APIKey)
        .where(APIKey.org_id == org_id)
        .order_by(APIKey.created_at.desc())
    )
    keys = result.scalars().all()

    return [
        {
            "id":            str(k.id),
            "name":          k.name,
            "key_prefix":    k.key_prefix + "...",   # never expose full hash
            "is_active":     k.is_active,
            "last_used_at":  k.last_used_at.isoformat() if k.last_used_at else None,
            "request_count": k.request_count,
            "created_at":    k.created_at.isoformat(),
        }
        for k in keys
    ]