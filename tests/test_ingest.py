# tests/test_ingest.py
import json
import hmac
import hashlib
import pytest


def _make_body(org_id: str, domains: list) -> dict:
    queries = [{"domain": d, "src_ip": "1.2.3.4", "query_type": "A"} for d in domains]
    payload = {"queries": queries, "agent_version": "1.0.0"}
    body_bytes = json.dumps(payload, separators=(",", ":")).encode()
    sig = hmac.new(org_id.encode(), body_bytes, hashlib.sha256).hexdigest()
    payload["hmac_signature"] = sig
    return payload


@pytest.mark.asyncio
async def test_ingest_no_api_key(client):
    """No X-API-Key header → 401."""
    body = _make_body("fake-org-id", ["evil.tunnel.io"])
    r = await client.post("/api/ingest", json=body)
    assert r.status_code == 401


@pytest.mark.asyncio
async def test_ingest_invalid_api_key(client):
    """Garbage API key → 401."""
    body = _make_body("fake-org-id", ["evil.tunnel.io"])
    r = await client.post("/api/ingest", json=body,
                          headers={"X-API-Key": "notarealkey"})
    assert r.status_code == 401
