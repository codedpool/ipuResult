"""Admin authentication.

Single admin credential from env (ADMIN_USERNAME / ADMIN_PASSWORD). A login
issues an HMAC-signed session cookie:

    token = base64url(username) . expiry_unix . hex(hmac_sha256(AUTH_SECRET, payload))

where payload is "base64url(username).expiry_unix". The Next.js middleware
verifies the same signature (same AUTH_SECRET) to gate the /admin pages;
this module's require_admin dependency gates the API routes.
"""
import base64
import hashlib
import hmac
import time
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from app.config import (
    ADMIN_PASSWORD,
    ADMIN_USERNAME,
    AUTH_SECRET,
    COOKIE_SECURE,
    SESSION_COOKIE,
    SESSION_TTL_SECONDS,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _b64url_decode(s: str) -> Optional[bytes]:
    try:
        return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
    except Exception:
        return None


def _sign(payload: str) -> str:
    return hmac.new(AUTH_SECRET.encode(), payload.encode(), hashlib.sha256).hexdigest()


def make_token(username: str) -> str:
    payload = f"{_b64url(username.encode())}.{int(time.time()) + SESSION_TTL_SECONDS}"
    return f"{payload}.{_sign(payload)}"


def verify_token(token: Optional[str]) -> Optional[str]:
    """Return the username if the token is valid and unexpired, else None."""
    if not token or not AUTH_SECRET:
        return None
    parts = token.split(".")
    if len(parts) != 3:
        return None
    user_b64, expiry, sig = parts
    payload = f"{user_b64}.{expiry}"
    if not hmac.compare_digest(_sign(payload), sig):
        return None
    try:
        if int(expiry) < time.time():
            return None
    except ValueError:
        return None
    raw = _b64url_decode(user_b64)
    return raw.decode() if raw is not None else None


def require_admin(request: Request) -> str:
    username = verify_token(request.cookies.get(SESSION_COOKIE))
    if username is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return username


class LoginBody(BaseModel):
    username: str
    password: str


@router.post("/login")
def login(body: LoginBody, response: Response):
    if not ADMIN_USERNAME or not ADMIN_PASSWORD or not AUTH_SECRET:
        raise HTTPException(
            status_code=500,
            detail="Server auth is not configured (ADMIN_USERNAME / ADMIN_PASSWORD / AUTH_SECRET)",
        )
    user_ok = hmac.compare_digest(body.username, ADMIN_USERNAME)
    pass_ok = hmac.compare_digest(body.password, ADMIN_PASSWORD)
    if not (user_ok and pass_ok):
        raise HTTPException(status_code=401, detail="Invalid username or password")

    response.set_cookie(
        key=SESSION_COOKIE,
        value=make_token(body.username),
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        secure=COOKIE_SECURE,
        path="/",
    )
    return {"ok": True, "username": body.username}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


@router.get("/me")
def me(request: Request):
    username = verify_token(request.cookies.get(SESSION_COOKIE))
    if username is None:
        return {"authenticated": False}
    return {"authenticated": True, "username": username}
