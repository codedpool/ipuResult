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
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import (
    ADMIN_PASSWORD,
    ADMIN_USERNAME,
    AUTH_SECRET,
    COOKIE_SECURE,
    SESSION_COOKIE,
    SESSION_TTL_SECONDS,
)
from app.db import SessionLocal, get_db
from app.models import AdminUser, College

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


def require_college_access(principal: AdminPrincipal, college_id: int) -> None:
    """Reject a college administrator trying to access another college."""
    if principal.role == COLLEGE_ADMIN and principal.college_id != college_id:
        raise HTTPException(status_code=403, detail="Access is limited to your college")


class LoginBody(BaseModel):
    username: str
    password: str


class CollegeAdminBody(BaseModel):
    username: str
    password: str
    college_id: int


@router.get("/admin-management-options")
def admin_management_options(
    db: Session = Depends(get_db),
    _super_admin: AdminPrincipal = Depends(require_super_admin),
):
    colleges = db.query(College).order_by(College.name).all()
    admins = (
        db.query(AdminUser, College.name)
        .outerjoin(College, AdminUser.collegeId == College.id)
        .order_by(AdminUser.username)
        .all()
    )
    return {
        "colleges": [{"id": c.id, "name": c.name, "code": c.code} for c in colleges],
        "admins": [{
            "username": user.username,
            "role": user.role,
            "college_id": user.collegeId,
            "college_name": college_name,
        } for user, college_name in admins],
    }


@router.post("/college-admins")
def create_college_admin(
    body: CollegeAdminBody,
    db: Session = Depends(get_db),
    _super_admin: AdminPrincipal = Depends(require_super_admin),
):
    username = body.username.strip()
    password = body.password
    if len(username) < 3 or any(ch.isspace() for ch in username):
        raise HTTPException(status_code=400, detail="Username must be at least 3 characters without spaces")
    if len(password) < 12:
        raise HTTPException(status_code=400, detail="Password must be at least 12 characters")
    if not AUTH_SECRET:
        raise HTTPException(status_code=500, detail="Admin authentication is not configured")
    if username == ADMIN_USERNAME or db.query(AdminUser.id).filter(
        AdminUser.username == username
    ).first():
        raise HTTPException(status_code=409, detail="That username is already in use")
    college = db.query(College).filter(College.id == body.college_id).first()
    if college is None:
        raise HTTPException(status_code=404, detail="College not found")
    user = AdminUser(
        username=username,
        passwordHash=_password_hash(password),
        role=COLLEGE_ADMIN,
        collegeId=college.id,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        # Keep database detail out of the response; the username may have raced.
        raise HTTPException(status_code=409, detail="Could not create this admin account") from exc
    return {
        "ok": True,
        "admin": {
            "username": user.username,
            "role": user.role,
            "college_id": college.id,
            "college_name": college.name,
        },
    }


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
