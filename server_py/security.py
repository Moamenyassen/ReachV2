"""
Security module — authentication, authorization, and audit helpers.

Single source of truth for:
  - Verifying Supabase Auth JWTs on incoming requests
  - Distinguishing regular users from sysadmins
  - Writing to the sysadmin_audit_log and system_error_log tables
  - Rate-limiting login attempts

All FastAPI endpoints should depend on either `require_user` or `require_sysadmin`.
"""
from __future__ import annotations

import os
import time
from datetime import datetime, timezone
from typing import Optional, Dict, Any

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from supabase import Client


# ─────────────────────────────────────────────────────────────────────────────
# JWT verification
# ─────────────────────────────────────────────────────────────────────────────

_bearer = HTTPBearer(auto_error=False)


def _sb_with_user_token(app, token: str) -> Optional[Client]:
    """
    Return a Supabase client whose PostgREST calls forward the user's JWT.
    This makes `auth.uid()` work in RLS policies, so server-side queries
    are evaluated as the calling user (not as the anon role).
    """
    sb: Optional[Client] = getattr(app.state, "supabase", None)
    if sb is None:
        return None
    try:
        sb.postgrest.auth(token)
    except Exception as e:
        print(f"[WARN] could not attach user token to postgrest: {e}")
    return sb

# Cache JWKS client so we don't re-fetch on every request
_jwks_client: Optional["jwt.PyJWKClient"] = None


def _get_jwks_client() -> Optional["jwt.PyJWKClient"]:
    """Lazily build a JWKS client pointed at the Supabase project's well-known endpoint."""
    global _jwks_client
    if _jwks_client is not None:
        return _jwks_client
    url = (os.getenv("SUPABASE_URL") or "").rstrip("/")
    if not url:
        return None
    try:
        _jwks_client = jwt.PyJWKClient(f"{url}/auth/v1/.well-known/jwks.json", cache_keys=True)
    except Exception as e:
        print(f"[WARN] could not build JWKS client: {e}")
        _jwks_client = None
    return _jwks_client


_MIN_SECRET_LEN = 32


def _hs256_secrets() -> list:
    """
    HS256 secrets the backend accepts, as (source, secret) pairs.

    There is deliberately NO hardcoded fallback: if neither env var is set,
    HS256 tokens are rejected (fail closed). A hardcoded secret in a public
    repository lets anyone mint valid tokens.
      - SUPABASE_JWT_SECRET: the project's legacy JWT secret (Supabase users).
      - SYSADMIN_JWT_SECRET: secret for tokens issued by /sysadmin/login.
    """
    out = []
    for source, env_name in (("supabase", "SUPABASE_JWT_SECRET"), ("sysadmin", "SYSADMIN_JWT_SECRET")):
        val = (os.getenv(env_name) or "").strip()
        if not val:
            continue
        if len(val) < _MIN_SECRET_LEN:
            print(f"[WARN] {env_name} is shorter than {_MIN_SECRET_LEN} chars; ignoring it.")
            continue
        out.append((source, val))
    return out


def sysadmin_signing_secret() -> Optional[str]:
    """Secret used to sign sysadmin tokens. None means sysadmin login is not configured."""
    for source, secret in _hs256_secrets():
        if source == "sysadmin":
            return secret
    for source, secret in _hs256_secrets():
        if source == "supabase":
            return secret
    return None


def _verify_jwt_with_source(token: str):
    """
    Verify a JWT and return (payload, source).

    Supports:
      1) Modern asymmetric Supabase signing keys (ES256/RS256/EdDSA) via JWKS
      2) HS256 with SUPABASE_JWT_SECRET (legacy Supabase projects)
      3) HS256 with SYSADMIN_JWT_SECRET (only tokens carrying is_sysadmin=true)
    """
    last_error: Optional[Exception] = None

    # 1) Modern JWKS verification
    jwks = _get_jwks_client()
    if jwks is not None:
        try:
            signing_key = jwks.get_signing_key_from_jwt(token)
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256", "RS256", "EdDSA"],
                audience="authenticated",
                options={"verify_aud": True},
            )
            return payload, "jwks"
        except jwt.ExpiredSignatureError:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired.")
        except Exception as e:
            # Could be an HS256 token (legacy project or sysadmin) — try below.
            last_error = e

    # 2) HS256 — only with secrets that are really configured
    for source, secret in _hs256_secrets():
        try:
            payload = jwt.decode(
                token,
                secret,
                algorithms=["HS256"],
                audience="authenticated",
                options={"verify_aud": True},
            )
        except jwt.ExpiredSignatureError:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired.")
        except jwt.InvalidTokenError as e:
            last_error = e
            continue
        if source == "sysadmin" and payload.get("is_sysadmin") is not True:
            last_error = jwt.InvalidTokenError("sysadmin secret used for a non-sysadmin token")
            continue
        return payload, source

    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token.")


def _verify_jwt(token: str) -> Dict[str, Any]:
    payload, _source = _verify_jwt_with_source(token)
    return payload


# ─────────────────────────────────────────────────────────────────────────────
# Dependencies
# ─────────────────────────────────────────────────────────────────────────────

class AuthContext:
    def __init__(self, payload: Dict[str, Any], is_sysadmin: bool = False):
        self.auth_user_id: str = payload.get("sub", "")
        self.email: str = payload.get("email", "")
        self.payload = payload
        self.is_sysadmin = is_sysadmin
        self.sysadmin_id: Optional[str] = None
        self.sysadmin_role: Optional[str] = None
        self.permissions: Dict[str, bool] = {}

    def has(self, perm: str) -> bool:
        return bool(self.permissions.get(perm))


def require_user(
    request: Request,
    creds: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
) -> AuthContext:
    """Any authenticated Supabase user."""
    if creds is None or creds.scheme.lower() != "bearer":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing bearer token.")
    payload, source = _verify_jwt_with_source(creds.credentials)
    request.state.auth_user_id = payload.get("sub")
    request.state.user_jwt = creds.credentials
    # Forward the user's JWT to the supabase client so RLS evaluates as them
    # only if we are using a real SUPABASE_JWT_SECRET. Sysadmin tokens are
    # signed by this backend, not by Supabase, so PostgREST would reject them.
    if os.getenv("SUPABASE_JWT_SECRET") and source != "sysadmin":
        _sb_with_user_token(request.app, creds.credentials)
    return AuthContext(payload)


# Defaults must mirror db/migration_sysadmin_roles_v2.sql -> sysadmin_role_defaults()
_ROLE_DEFAULTS: Dict[str, Dict[str, bool]] = {
    "owner": {
        "manage_sysadmins": True, "manage_companies": True, "manage_licenses": True,
        "manage_plans": True, "manage_promos": True, "manage_affiliates": True,
        "force_logout": True, "resolve_errors": True, "set_feature_flags": True,
        "view_audit_log": True, "view_usage": True,
    },
    "admin": {
        "manage_sysadmins": True, "manage_companies": True, "manage_licenses": True,
        "manage_plans": True, "manage_promos": True, "manage_affiliates": True,
        "force_logout": True, "resolve_errors": True, "set_feature_flags": True,
        "view_audit_log": True, "view_usage": True,
    },
    "support": {
        "manage_sysadmins": False, "manage_companies": False, "manage_licenses": False,
        "manage_plans": False, "manage_promos": False, "manage_affiliates": False,
        "force_logout": False, "resolve_errors": True, "set_feature_flags": False,
        "view_audit_log": True, "view_usage": True,
    },
    "billing": {
        "manage_sysadmins": False, "manage_companies": False, "manage_licenses": True,
        "manage_plans": True, "manage_promos": True, "manage_affiliates": True,
        "force_logout": False, "resolve_errors": False, "set_feature_flags": False,
        "view_audit_log": False, "view_usage": True,
    },
    "security": {
        "manage_sysadmins": False, "manage_companies": False, "manage_licenses": False,
        "manage_plans": False, "manage_promos": False, "manage_affiliates": False,
        "force_logout": True, "resolve_errors": True, "set_feature_flags": False,
        "view_audit_log": True, "view_usage": True,
    },
}


def _resolve_permissions(role: Optional[str], overrides: Optional[Dict[str, Any]]) -> Dict[str, bool]:
    base = dict(_ROLE_DEFAULTS.get(role or "admin", {}))
    if overrides:
        for k, v in overrides.items():
            if isinstance(v, bool):
                base[k] = v
    return base


def require_sysadmin(
    request: Request,
    ctx: AuthContext = Depends(require_user),
) -> AuthContext:
    """Verified sysadmin only. Loads role + effective permissions into ctx."""
    sb: Optional[Client] = getattr(request.app.state, "supabase", None)
    if sb is None:
        raise HTTPException(status_code=503, detail="DB unavailable; cannot verify sysadmin role.")
    try:
        res = (
            sb.table("system_users")
            .select("id,is_active,role,permissions")
            .eq("id", ctx.auth_user_id)
            .single()
            .execute()
        )
        row = getattr(res, "data", None)
    except Exception:
        row = None
    if not row or not row.get("is_active"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Sysadmin privileges required.")
    ctx.is_sysadmin = True
    ctx.sysadmin_id = row.get("id")
    ctx.sysadmin_role = row.get("role") or "admin"
    ctx.permissions = _resolve_permissions(ctx.sysadmin_role, row.get("permissions") or {})
    return ctx


def require_permission(perm: str):
    """Dependency factory — enforces a specific permission on top of sysadmin."""
    def _dep(ctx: AuthContext = Depends(require_sysadmin)) -> AuthContext:
        if not ctx.has(perm):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing permission: {perm}",
            )
        return ctx
    return _dep


def require_company_access(sb: Optional[Client], ctx: AuthContext, company_id: str) -> None:
    """
    Raise 403 unless the caller belongs to `company_id` (or is an active sysadmin).

    Used by endpoints that read tenant data with the service-role client,
    which bypasses RLS — so the tenant check has to happen here.
    """
    if not company_id:
        raise HTTPException(status_code=400, detail="company_id is required.")
    if sb is None:
        raise HTTPException(status_code=503, detail="DB unavailable; cannot verify company access.")
    uid = ctx.auth_user_id
    try:
        res = sb.table("system_users").select("id,is_active").eq("id", uid).limit(1).execute()
        rows = getattr(res, "data", None) or []
        if rows and rows[0].get("is_active"):
            return
    except Exception:
        pass
    try:
        res = (
            sb.table("app_users")
            .select("company_id,is_active")
            .eq("auth_user_id", uid)
            .execute()
        )
        rows = getattr(res, "data", None) or []
        if not rows and ctx.email:
            # Some users were registered before auth_user_id was linked; the email
            # comes from the verified token, so it is safe to match on.
            res = sb.table("app_users").select("company_id,is_active").eq("email", ctx.email).execute()
            rows = getattr(res, "data", None) or []
    except Exception:
        rows = []
    if any(str(r.get("company_id")) == str(company_id) and r.get("is_active", True) for r in rows):
        return
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No access to this company.")


# ─────────────────────────────────────────────────────────────────────────────
# Logging helpers
# ─────────────────────────────────────────────────────────────────────────────

def log_sysadmin_action(
    sb: Optional[Client],
    *,
    actor: AuthContext,
    action: str,
    target_type: Optional[str] = None,
    target_id: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
    status_val: str = "success",
    error_message: Optional[str] = None,
    request: Optional[Request] = None,
) -> None:
    if sb is None:
        return
    try:
        sb.table("sysadmin_audit_log").insert({
            "actor_id": actor.auth_user_id,
            "actor_email": actor.email,
            "action": action,
            "target_type": target_type,
            "target_id": str(target_id) if target_id else None,
            "ip_address": _client_ip(request) if request else None,
            "user_agent": request.headers.get("user-agent") if request else None,
            "metadata": metadata or {},
            "status": status_val,
            "error_message": error_message,
        }).execute()
    except Exception as e:
        print(f"[WARN] audit log failed: {e}")


def log_system_error(
    sb: Optional[Client],
    *,
    source: str,
    message: str,
    severity: str = "error",
    company_id: Optional[str] = None,
    user_id: Optional[str] = None,
    stack_trace: Optional[str] = None,
    request_path: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
) -> None:
    if sb is None:
        return
    try:
        sb.table("system_error_log").insert({
            "source": source,
            "severity": severity,
            "company_id": company_id,
            "user_id": user_id,
            "message": message[:8000],
            "stack_trace": (stack_trace or "")[:16000],
            "request_path": request_path,
            "metadata": metadata or {},
        }).execute()
    except Exception as e:
        print(f"[WARN] system_error_log failed: {e}")


def log_gemini_usage(
    sb: Optional[Client],
    *,
    company_id: Optional[str],
    user_id: Optional[str],
    surface: str,
    model: str,
    input_tokens: Optional[int] = None,
    output_tokens: Optional[int] = None,
    duration_ms: Optional[int] = None,
    status_val: str = "success",
    error_message: Optional[str] = None,
) -> None:
    if sb is None:
        return
    # Approximate cost — Gemini 2.0 Flash pricing (rough): $0.000125 / 1k input,
    # $0.000375 / 1k output. Adjust as Google updates pricing.
    est = 0.0
    if input_tokens:
        est += (input_tokens / 1000.0) * 0.000125
    if output_tokens:
        est += (output_tokens / 1000.0) * 0.000375
    try:
        sb.table("gemini_usage_logs").insert({
            "company_id": company_id,
            "user_id": user_id,
            "surface": surface,
            "model": model,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "estimated_cost_usd": round(est, 5),
            "duration_ms": duration_ms,
            "status": status_val,
            "error_message": error_message,
        }).execute()
    except Exception as e:
        print(f"[WARN] gemini_usage_logs failed: {e}")


# ─────────────────────────────────────────────────────────────────────────────
# Rate limit — sysadmin login attempts (5 failures / 15 min / IP = lockout)
# ─────────────────────────────────────────────────────────────────────────────

def record_login_attempt(sb: Optional[Client], *, ip: str, email: Optional[str], success: bool) -> None:
    if sb is None:
        return
    try:
        sb.table("sysadmin_login_attempts").insert({
            "ip_address": ip, "email": email, "success": success,
        }).execute()
    except Exception as e:
        print(f"[WARN] login attempts log failed: {e}")


def is_ip_locked(sb: Optional[Client], ip: str) -> bool:
    if sb is None or not ip:
        return False
    try:
        # Failed attempts in last 15 minutes
        from datetime import timedelta
        cutoff = (datetime.now(timezone.utc) - timedelta(minutes=15)).isoformat()
        res = (
            sb.table("sysadmin_login_attempts")
            .select("id", count="exact")
            .eq("ip_address", ip)
            .eq("success", False)
            .gte("created_at", cutoff)
            .execute()
        )
        return (getattr(res, "count", 0) or 0) >= 5
    except Exception:
        return False


def _client_ip(request: Optional[Request]) -> Optional[str]:
    if request is None:
        return None
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else None
