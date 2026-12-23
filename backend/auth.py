from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
from typing import Any, Dict, Optional

from fastapi import Header, HTTPException

from db import (
    create_session,
    create_user,
    delete_session,
    get_user_by_email,
    get_user_by_id,
    get_user_by_session_token,
    migrate_local_data_to_user,
    update_user_password,
)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return f"scrypt${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_b64, dk_b64 = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(dk_b64)
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=16384,
            r=8,
            p=1,
            dklen=len(expected),
        )
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def _extract_token(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return None


def get_optional_user(authorization: Optional[str] = Header(default=None)) -> Optional[Dict[str, Any]]:
    token = _extract_token(authorization)
    if not token:
        return None
    return get_user_by_session_token(token)


def get_effective_user_id(authorization: Optional[str] = Header(default=None)) -> str:
    """Return authenticated user's ID, or 'local' for guest/offline usage."""
    user = get_optional_user(authorization)
    return str(user["id"]) if user else "local"


def require_user(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    user = get_optional_user(authorization)
    if not user:
        raise HTTPException(status_code=401, detail="Please sign in to access this account feature.")
    return user


def register_account(
    email: str,
    password: str,
    display_name: str,
    import_local: bool = True,
) -> Dict[str, Any]:
    clean_email = email.strip().lower()
    if not clean_email or "@" not in clean_email or "." not in clean_email.split("@")[-1]:
        raise ValueError("Please enter a valid email address.")
    if len(password) < 6:
        raise ValueError("Password must be at least 6 characters.")
    clean_name = display_name.strip() or clean_email.split("@")[0]

    if get_user_by_email(clean_email):
        raise ValueError("An account with this email already exists. Try signing in.")

    user = create_user(clean_email, clean_name, hash_password(password))
    if import_local:
        migrate_local_data_to_user(user["id"])

    token = secrets.token_urlsafe(32)
    create_session(user["id"], token)
    return {"token": token, "user": user}


def login_account(email: str, password: str) -> Dict[str, Any]:
    clean_email = email.strip().lower()
    row = get_user_by_email(clean_email)
    if not row or not verify_password(password, row["password_hash"]):
        raise ValueError("Invalid email or password.")

    token = secrets.token_urlsafe(32)
    create_session(row["id"], token)
    public_user = {
        "id": row["id"],
        "email": row["email"],
        "displayName": row["display_name"],
        "createdAt": row["created_at"],
    }
    return {"token": token, "user": public_user}


def logout_account(authorization: Optional[str]) -> None:
    token = _extract_token(authorization)
    if token:
        delete_session(token)


def change_account_password(user_id: str, email: str, old_password: str, new_password: str) -> None:
    if len(new_password) < 6:
        raise ValueError("New password must be at least 6 characters.")
    row = get_user_by_email(email)
    if not row or not verify_password(old_password, row["password_hash"]):
        raise ValueError("Current password is incorrect.")
    update_user_password(user_id, hash_password(new_password))
