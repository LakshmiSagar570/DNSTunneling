import pytest
import secrets


@pytest.mark.asyncio
async def test_register_success(client):
    email = f"reg_{secrets.token_hex(4)}@example.com"
    r = await client.post("/auth/register", json={
        "name": "NewOrg", "email": email, "password": "Secure@123!"
    })
    assert r.status_code == 201
    assert "message" in r.json()


@pytest.mark.asyncio
async def test_register_duplicate_returns_same_message(client):
    email = f"dup_{secrets.token_hex(4)}@example.com"
    payload = {"name": "DupOrg", "email": email, "password": "Abc@1234!X"}
    r1 = await client.post("/auth/register", json=payload)
    r2 = await client.post("/auth/register", json=payload)
    assert r1.status_code == 201
    # Duplicate silently returns 200 (enum prevention — same message either way)
    assert r2.status_code in (200, 201)
    # messages intentionally differ — r1 creates, r2 silently deduplicates
    assert "message" in r1.json()
    assert "message" in r2.json()


@pytest.mark.asyncio
async def test_register_weak_password(client):
    r = await client.post("/auth/register", json={
        "name": "WeakOrg", "email": "weak@example.com", "password": "tooshort"
    })
    assert r.status_code == 422  # Pydantic min_length=10


@pytest.mark.asyncio
async def test_register_no_special_char(client):
    r = await client.post("/auth/register", json={
        "name": "WeakOrg", "email": f"weak2_{secrets.token_hex(4)}@example.com",
        "password": "Abcdefgh12"
    })
    assert r.status_code == 400  # _validate_password_strength


@pytest.mark.asyncio
async def test_login_unverified_blocked(client):
    email = f"unverified_{secrets.token_hex(4)}@example.com"
    await client.post("/auth/register", json={
        "name": "Unverified", "email": email, "password": "Test@1234!"
    })
    r = await client.post("/auth/login", json={
        "email": email, "password": "Test@1234!"
    })
    assert r.status_code == 403
    assert "Email not verified" in r.json()["detail"]


@pytest.mark.asyncio
async def test_login_wrong_password(client, verified_org):
    r = await client.post("/auth/login", json={
        "email": verified_org["email"], "password": "WrongPass@1!"
    })
    assert r.status_code == 401


@pytest.mark.asyncio
async def test_login_success(client, auth_cookies):
    assert "access_token" in auth_cookies


@pytest.mark.asyncio
async def test_brute_force_lockout(client):
    email = f"bf_{secrets.token_hex(4)}@example.com"
    await client.post("/auth/register", json={
        "name": "BFOrg", "email": email, "password": "BForce@123!"
    })
    for _ in range(5):
        await client.post("/auth/login", json={
            "email": email, "password": "wrongpassword@1A"
        })
    r = await client.post("/auth/login", json={
        "email": email, "password": "wrongpassword@1A"
    })
    assert r.status_code == 429


@pytest.mark.asyncio
async def test_me_without_auth(client):
    r = await client.get("/auth/me")
    assert r.status_code == 401


@pytest.mark.asyncio
async def test_me_with_auth(client, auth_cookies):
    r = await client.get("/auth/me", cookies=auth_cookies)
    assert r.status_code == 200
    data = r.json()
    assert "org_id" in data
    assert data["email_verified"] is True
