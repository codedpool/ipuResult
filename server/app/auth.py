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
import os
import time
from dataclasses import dataclass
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
from app.db import SessionLocal
from app.models import AdminUser

router = APIRouter(prefix="/api/auth", tags=["auth"])

SUPER_ADMIN = "super_admin"
COLLEGE_ADMIN = "college_admin"


@dataclass(frozen=True)
class AdminPrincipal:
    username: str
    role: str
    college_id: Optional[int] = None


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


def _principal(username: str) -> Optional[AdminPrincipal]:
    # The deployment's environment credential is the bootstrap super admin.
    if username == ADMIN_USERNAME:
        return AdminPrincipal(username=username, role=SUPER_ADMIN)
    db = SessionLocal()
    try:
        user = db.query(AdminUser).filter(AdminUser.username == username).first()
        if user is None:
            return None
        return AdminPrincipal(user.username, user.role, user.collegeId)
    finally:
        db.close()


def require_admin(request: Request) -> AdminPrincipal:
    username = verify_token(request.cookies.get(SESSION_COOKIE))
    principal = _principal(username) if username else None
    if principal is None:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return principal


def require_super_admin(request: Request) -> AdminPrincipal:
    principal = require_admin(request)
    if principal.role != SUPER_ADMIN:
        raise HTTPException(status_code=403, detail="Super admin access is required")
    return principal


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
    principal = AdminPrincipal(body.username, SUPER_ADMIN) if user_ok and pass_ok else None
    if principal is None:
        db = SessionLocal()
        try:
            user = db.query(AdminUser).filter(AdminUser.username == body.username).first()
            if user and hmac.compare_digest(user.passwordHash, _password_hash(body.password)):
                principal = AdminPrincipal(user.username, user.role, user.collegeId)
        finally:
            db.close()
    if principal is None:
        raise HTTPException(status_code=401, detail="Invalid username or password")

    response.set_cookie(
        key=SESSION_COOKIE,
        value=make_token(principal.username),
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        secure=COOKIE_SECURE,
        path="/",
    )
    return {"ok": True, "username": principal.username, "role": principal.role}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


@router.get("/me")
def me(request: Request):
    username = verify_token(request.cookies.get(SESSION_COOKIE))
    principal = _principal(username) if username else None
    if principal is None:
        return {"authenticated": False}
    return {
        "authenticated": True,
        "username": principal.username,
        "role": principal.role,
        "collegeId": principal.college_id,
    }


def _password_hash(password: str) -> str:
    """Deterministic server-side hash for DB-managed administrator passwords.

    AUTH_SECRET acts as the deployment-specific pepper. Environment credentials
    remain supported for bootstrap and are never stored in the database.
    """
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode(), AUTH_SECRET.encode(), 310_000
    ).hex()
