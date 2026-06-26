import pytest

@pytest.mark.asyncio
async def test_stats_no_auth(client):
    r = await client.get("/api/stats")
    assert r.status_code == 401

@pytest.mark.asyncio
async def test_timeline_no_auth(client):
    r = await client.get("/api/timeline")
    assert r.status_code == 401

@pytest.mark.asyncio
async def test_ips_no_auth(client):
    r = await client.get("/api/ips")
    assert r.status_code == 401

@pytest.mark.asyncio
async def test_stats_with_auth(client, auth_cookies):
    r = await client.get("/api/stats", cookies=auth_cookies)
    assert r.status_code == 200
    data = r.json()
    assert "total_events" in data
    assert "open_alerts" in data
    assert "ip_summary" in data

@pytest.mark.asyncio
async def test_timeline_with_auth(client, auth_cookies):
    r = await client.get("/api/timeline", cookies=auth_cookies)
    assert r.status_code == 200
    assert isinstance(r.json(), list)

@pytest.mark.asyncio
async def test_ips_with_auth(client, auth_cookies):
    r = await client.get("/api/ips", cookies=auth_cookies)
    assert r.status_code == 200
    assert isinstance(r.json(), list)

@pytest.mark.asyncio
async def test_alerts_with_auth(client, auth_cookies):
    r = await client.get("/api/alerts", cookies=auth_cookies)
    assert r.status_code == 200
    assert isinstance(r.json(), list)

@pytest.mark.asyncio
async def test_health(client):
    r = await client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"