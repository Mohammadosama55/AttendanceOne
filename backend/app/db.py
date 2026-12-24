"""Server-side Supabase client with fast TTL caching & invalidation (service-role key ONLY)."""

from __future__ import annotations

import threading
import time
from functools import lru_cache
from typing import Any, Callable, Optional

from fastapi import HTTPException, status

try:
    from supabase import Client, create_client
except Exception:  # pragma: no cover - graceful handling before pip install
    Client = object  # type: ignore
    create_client = None  # type: ignore

from app.config import settings

EVIDENCE_BUCKET = "enrollment-evidence"

_cache_lock = threading.Lock()
_cache_store: dict[str, tuple[float, Any]] = {}


def cache_get(key: str) -> tuple[bool, Any]:
    now = time.monotonic()
    with _cache_lock:
        entry = _cache_store.get(key)
        if entry is None:
            return False, None
        expires_at, val = entry
        if expires_at < now:
            _cache_store.pop(key, None)
            return False, None
        return True, val


def cache_set(key: str, value: Any, ttl_seconds: float = 20.0) -> Any:
    with _cache_lock:
        _cache_store[key] = (time.monotonic() + ttl_seconds, value)
    return value


def cache_invalidate(*prefixes: str) -> None:
    with _cache_lock:
        if not prefixes:
            _cache_store.clear()
            return
        for k in list(_cache_store.keys()):
            if any(k.startswith(p) for p in prefixes):
                _cache_store.pop(k, None)


def cached_call(key: str, ttl_seconds: float, fn: Callable[[], Any]) -> Any:
    hit, val = cache_get(key)
    if hit:
        return val
    val = fn()
    return cache_set(key, val, ttl_seconds)


@lru_cache(maxsize=1)
def get_supabase() -> Client:
    if create_client is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="supabase-py package is not installed on the server.",
        )
    url = settings.supabase_url
    key = settings.supabase_service_role_key
    if not url or not key or key == "your-service-role-key-here":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Supabase backend credentials are missing. Set SUPABASE_URL and "
                "SUPABASE_SERVICE_ROLE_KEY in environment secrets or .env."
            ),
        )
    return create_client(url, key)


def upload_evidence_bytes(path: str, payload: bytes, content_type: str) -> Optional[str]:
    """Upload thumbnail/evidence bytes to the private enrollment-evidence bucket."""
    try:
        sb = get_supabase()
        sb.storage.from_(EVIDENCE_BUCKET).upload(
            path=path,
            file=payload,
            file_options={"content-type": content_type, "upsert": "true"},
        )
        return path
    except Exception:
        return None


def get_app_setting(key: str, default: dict) -> dict:
    def _load() -> dict:
        sb = get_supabase()
        res = sb.table("app_settings").select("value").eq("key", key).limit(1).execute()
        rows = res.data or []
        if rows and isinstance(rows[0].get("value"), dict):
            merged = dict(default)
            merged.update(rows[0]["value"])
            return merged
        return dict(default)

    return cached_call(f"setting:{key}", 60.0, _load)


def fetch_all(
    table: str,
    columns: str = "*",
    page_size: int = 1000,
    filters: Optional[list] = None,
    cache_ttl: float = 0.0,
) -> list[dict]:
    """Fetch all rows from a Supabase table beyond PostgREST's 1,000-row default page."""
    def _load() -> list[dict]:
        sb = get_supabase()
        out: list[dict] = []
        start = 0
        while True:
            q = sb.table(table).select(columns)
            if filters:
                for op, col, val in filters:
                    if op == "eq":
                        q = q.eq(col, val)
                    elif op == "in":
                        q = q.in_(col, val)
                    elif op == "gte":
                        q = q.gte(col, val)
                    elif op == "lte":
                        q = q.lte(col, val)
            res = q.range(start, start + page_size - 1).execute()
            batch = res.data or []
            out.extend(batch)
            if len(batch) < page_size:
                break
            start += page_size
        return out

    if cache_ttl > 0 and not filters:
        # All writes explicitly call cache_invalidate(), so keeping entries warm for at least 120s
        # avoids unnecessary repeated Supabase round-trips while staying consistent.
        return cached_call(f"table:{table}:{columns}", max(cache_ttl, 120.0), _load)
    return _load()
