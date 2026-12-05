"""B2B landing page (/business) and enquiry endpoint (POST /api/b2b-enquiries).

SITE_SPEC_20261205 WP8, rulings R6, R13 and R14.

Design notes
------------
* The page is server-rendered Jinja (templates/business.html extends
  templates/seo_base.html), so the shared consent gate and measurement control
  apply exactly as on the other SEO pages.
* The endpoint is a progressive enhancement: a plain urlencoded form POST gets a
  server-rendered page back; a JSON POST (the page's own script) gets JSON.
* Storage is PostgreSQL only. If PostgreSQL is not available the request is
  refused with 503; the SQLite fallback is never written to (the repo's
  documented rule for lead writes, docs/PRE_LAUNCH_READINESS_REPORT.md).
* No IP address, User-Agent or Referer is stored. Logs carry the enquiry id
  only; never a name, email, company or notes.
* The notification email is best effort. The row is committed first; an email
  failure cannot lose or roll back the enquiry.
* The router is attached with ``register_b2b_routes`` from main.py. The routes
  are hidden from the OpenAPI schema: this is a page-form endpoint, not a public
  API (no public API exists).
"""
from __future__ import annotations

import html
import json
import logging
import os
import re
import unicodedata
import uuid
from typing import Annotated, Any, Dict, List, Literal, Optional, Tuple
from urllib.parse import parse_qs, urlsplit

from fastapi import FastAPI
from fastapi.responses import HTMLResponse, JSONResponse, Response
from markupsafe import Markup
from pydantic import BaseModel, ConfigDict, StringConstraints, ValidationError, field_validator
from slowapi.errors import RateLimitExceeded
from starlette.requests import Request

import database as db
from report_contract import (
    ConfidenceLevel,
    ComponentRiskItem,
    MatchScope,
    MileageSource,
    PredictionSource,
    ReportComponents,
    ReportEvidence,
    ReportMileage,
    ReportMot,
    ReportPersistence,
    ReportRepairEstimate,
    ReportResponse,
    ReportRisk,
    ReportVehicle,
    ResultKind,
    VehicleDataSource,
)

logger = logging.getLogger(__name__)

# R6: the one site contact address for this surface. The switch to a dedicated
# mailbox is a one-line change here (or B2B_ENQUIRY_NOTIFY_EMAIL in the env).
SITE_CONTACT_EMAIL = "autosafehq@gmail.com"

TABLE = "b2b_enquiries"
RATE_LIMIT = "5/hour"
MAX_BODY_BYTES = 16 * 1024
# Lead-enquiry retention in the published notice is 12 months (static/privacy.html,
# "How long we keep your data"); the sweep in scripts/retention_sweep.py uses it.
RETENTION_MONTHS = 12
_SCHEMA_LOCK_KEY = 80_050_820  # arbitrary, distinct from the acquisition lock

SEGMENTS: Dict[str, str] = {
    "dealer_auction": "Dealer or auction",
    "insurance_warranty": "Insurance or warranty",
    "fleet_leasing": "Fleet or leasing",
    "other": "Other",
}
VOLUMES: Dict[str, str] = {
    "lt_1k": "Fewer than 1,000",
    "1k_10k": "1,000 to 10,000",
    "10k_100k": "10,000 to 100,000",
    "gt_100k": "More than 100,000",
}

# ---------------------------------------------------------------------------
# Storage
# ---------------------------------------------------------------------------

POSTGRES_DDL: List[str] = [
    f"""CREATE TABLE IF NOT EXISTS {TABLE} (
        id UUID PRIMARY KEY,
        created_at TIMESTAMP NOT NULL DEFAULT (NOW() AT TIME ZONE 'UTC'),
        name VARCHAR(100) NOT NULL,
        work_email VARCHAR(254) NOT NULL,
        company VARCHAR(150) NOT NULL,
        segment VARCHAR(20) NOT NULL
            CHECK (segment IN ('dealer_auction', 'insurance_warranty', 'fleet_leasing', 'other')),
        monthly_volume VARCHAR(10) NOT NULL
            CHECK (monthly_volume IN ('lt_1k', '1k_10k', '10k_100k', 'gt_100k')),
        notes TEXT,
        notified_at TIMESTAMP
    )""",
    f"CREATE INDEX IF NOT EXISTS idx_{TABLE}_created_at ON {TABLE} (created_at)",
]

_schema_ready = False


class StorageUnavailable(RuntimeError):
    """PostgreSQL is not available; the enquiry must not be written anywhere else."""


async def _ensure_schema(conn: Any) -> None:
    """CREATE ... IF NOT EXISTS under an advisory lock (safe for concurrent workers)."""
    global _schema_ready
    if _schema_ready:
        return
    async with conn.transaction():
        await conn.execute("SELECT pg_advisory_xact_lock($1)", _SCHEMA_LOCK_KEY)
        for stmt in POSTGRES_DDL:
            await conn.execute(stmt)
    _schema_ready = True


async def store_enquiry(enquiry_id: uuid.UUID, enquiry: "EnquiryInput") -> None:
    """Insert one enquiry. Raises StorageUnavailable unless PostgreSQL is up."""
    if not await db.is_postgres_available():
        raise StorageUnavailable()
    pool = await db.get_pool()
    if pool is None:
        raise StorageUnavailable()
    async with pool.acquire() as conn:
        await _ensure_schema(conn)
        await conn.execute(
            f"INSERT INTO {TABLE} (id, name, work_email, company, segment, monthly_volume, notes) "
            "VALUES ($1, $2, $3, $4, $5, $6, $7)",
            enquiry_id,
            enquiry.name,
            enquiry.work_email,
            enquiry.company,
            enquiry.segment,
            enquiry.monthly_volume,
            enquiry.notes,
        )


async def _mark_notified(enquiry_id: uuid.UUID) -> None:
    pool = await db.get_pool()
    if pool is None:
        return
    async with pool.acquire() as conn:
        await conn.execute(
            f"UPDATE {TABLE} SET notified_at = (NOW() AT TIME ZONE 'UTC') WHERE id = $1",
            enquiry_id,
        )


def notify_address() -> str:
    return (os.environ.get("B2B_ENQUIRY_NOTIFY_EMAIL") or "").strip() or SITE_CONTACT_EMAIL


async def notify_enquiry(enquiry_id: uuid.UUID, enquiry: "EnquiryInput") -> bool:
    """Send the owner notification. Never raises; never loses the stored row."""
    try:
        import email_service

        sent = await email_service.send_b2b_enquiry_notification(
            to_email=notify_address(),
            enquiry_id=str(enquiry_id),
            name=enquiry.name,
            work_email=enquiry.work_email,
            company=enquiry.company,
            segment=SEGMENTS[enquiry.segment],
            monthly_volume=VOLUMES[enquiry.monthly_volume],
            notes=enquiry.notes,
        )
    except Exception as exc:  # noqa: BLE001 - log the type only
        logger.error("b2b_enquiry_notify_failed id=%s exception_type=%s", enquiry_id, type(exc).__name__)
        return False
    if not sent:
        logger.error("b2b_enquiry_notify_failed id=%s exception_type=send_returned_false", enquiry_id)
        return False
    try:
        await _mark_notified(enquiry_id)
    except Exception as exc:  # noqa: BLE001
        logger.error("b2b_enquiry_mark_notified_failed id=%s exception_type=%s", enquiry_id, type(exc).__name__)
    return True


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------

_EMAIL_RE = re.compile(
    r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@"
    r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?"
    r"(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$"
)

FIELD_ERRORS: Dict[str, str] = {
    "name": "Enter your name (up to 100 characters).",
    "work_email": "Enter a valid work email address.",
    "company": "Enter your company (up to 150 characters).",
    "segment": "Choose the option that best describes your business.",
    "monthly_volume": "Choose your estimated monthly volume.",
    "notes": "Notes can be up to 2,000 characters.",
}
_FIELDS = tuple(FIELD_ERRORS)


def _has_control_chars(value: str, allow_newlines: bool) -> bool:
    for ch in value:
        if unicodedata.category(ch) == "Cc" and not (allow_newlines and ch in "\n\t"):
            return True
    return False


class EnquiryInput(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    work_email: Annotated[str, StringConstraints(strip_whitespace=True, max_length=254)]
    company: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]
    segment: Literal["dealer_auction", "insurance_warranty", "fleet_leasing", "other"]
    monthly_volume: Literal["lt_1k", "1k_10k", "10k_100k", "gt_100k"]
    notes: Optional[Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]] = None

    @field_validator("notes", mode="before")
    @classmethod
    def _normalise_notes(cls, v: Any) -> Any:
        if isinstance(v, str):
            v = v.replace("\r\n", "\n").replace("\r", "\n")
        return v

    @field_validator("name", "company")
    @classmethod
    def _single_line(cls, v: str) -> str:
        if _has_control_chars(v, allow_newlines=False):
            raise ValueError("control characters are not allowed")
        return v

    @field_validator("work_email")
    @classmethod
    def _valid_email(cls, v: str) -> str:
        local = v.rsplit("@", 1)[0] if "@" in v else ""
        if not _EMAIL_RE.match(v) or len(local) > 64 or ".." in v:
            raise ValueError("invalid email")
        return v.lower()

    @field_validator("notes")
    @classmethod
    def _notes_text(cls, v: Optional[str]) -> Optional[str]:
        if v is None or v == "":
            return None
        if _has_control_chars(v, allow_newlines=True):
            raise ValueError("control characters are not allowed")
        return v


def validate_payload(raw: Dict[str, Any]) -> Tuple[Optional[EnquiryInput], Dict[str, str]]:
    """Return (model, {}) or (None, {field: fixed message}). Never echoes input."""
    try:
        return EnquiryInput.model_validate({k: raw.get(k) for k in _FIELDS if raw.get(k) is not None}), {}
    except ValidationError as exc:
        errors: Dict[str, str] = {}
        for err in exc.errors():
            loc = err.get("loc") or ()
            field = loc[0] if loc and loc[0] in FIELD_ERRORS else None
            if field:
                errors.setdefault(field, FIELD_ERRORS[field])
        return None, errors or {"form": "Check the form and try again."}


# ---------------------------------------------------------------------------
# Same-origin check
# ---------------------------------------------------------------------------

def _allowed_netlocs(request: Request) -> set:
    """BASE_URL's host, optional extra hosts, and the request's own Host header.

    Comparing the browser-sent Origin with the Host the browser connected to is
    the standard same-origin test: a cross-site page cannot make a victim's
    browser send an Origin equal to our Host.
    """
    allowed = set()
    base = urlsplit(os.environ.get("BASE_URL", "https://www.autosafe.one"))
    if base.netloc:
        allowed.add(base.netloc.lower())
    for extra in (os.environ.get("B2B_ENQUIRY_ALLOWED_HOSTS") or "").split(","):
        if extra.strip():
            allowed.add(extra.strip().lower())
    host = (request.headers.get("host") or "").strip().lower()
    if host:
        allowed.add(host)
    return allowed


def same_origin(request: Request) -> bool:
    origin = request.headers.get("origin")
    candidate = origin if origin is not None else request.headers.get("referer")
    if not candidate:
        return False
    parts = urlsplit(candidate)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        return False  # includes the literal "null" origin
    return parts.netloc.lower() in _allowed_netlocs(request)


# ---------------------------------------------------------------------------
# Example response (real v2 ReportResponse shape, synthetic values)
# ---------------------------------------------------------------------------

def build_example_report() -> ReportResponse:
    """A synthetic, validated ReportResponse. Not a real vehicle or real output."""
    components = [
        ComponentRiskItem(key="brakes", label="Brakes", risk=0.12),
        ComponentRiskItem(key="suspension", label="Suspension", risk=0.09),
        ComponentRiskItem(key="tyres", label="Tyres", risk=0.07),
        ComponentRiskItem(key="steering", label="Steering", risk=0.03),
        ComponentRiskItem(key="visibility", label="Visibility", risk=0.05),
        ComponentRiskItem(key="lamps", label="Lamps & Electrical", risk=0.06),
        ComponentRiskItem(key="body", label="Body & Chassis", risk=0.04),
    ]
    return ReportResponse(
        result_kind=ResultKind.VEHICLE_PREDICTION,
        created_at="2026-01-01T09:00:00+00:00",
        registration="EXAMPLE",
        vehicle=ReportVehicle(make="EXAMPLE MAKE", model="SAMPLE MODEL", year=2016, fuel_type="PETROL", colour="SILVER"),
        mot=ReportMot(expiry_date="2026-03-13", last_test_date="2025-03-14", last_result="PASSED"),
        mileage=ReportMileage(
            effective_value=62000,
            source=MileageSource.OBSERVED_MOT,
            observed_at="2025-03-14",
            unit_converted=False,
            anomaly=False,
            original_value=62000,
            original_unit="mi",
        ),
        evidence=ReportEvidence(
            match_scope=MatchScope.MODEL_PREDICTION,
            age_band=None,
            mileage_band=None,
            total_tests=None,
            total_failures=None,
        ),
        risk=ReportRisk(failure_risk=0.31, confidence=ConfidenceLevel.MEDIUM),
        components=ReportComponents(available=True, items=components),
        repair_estimate=ReportRepairEstimate(expected=300, range_low=120, range_high=650),
        persistence=ReportPersistence(saved=False, share_available=False),
        prediction_source=PredictionSource.MODEL_V55,
        vehicle_data_source=VehicleDataSource.DVSA,
        note=None,
    )


_JSON_TOKEN = re.compile(
    r'("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)'
)


def highlight_json(text: str) -> Markup:
    """CSS-class syntax highlighting; every character is HTML-escaped."""
    out: List[str] = []
    pos = 0
    for m in _JSON_TOKEN.finditer(text):
        out.append(html.escape(text[pos:m.start()]))
        if m.group(1) is not None:
            cls = "j-key" if m.group(2) else "j-str"
            out.append(f'<span class="{cls}">{html.escape(m.group(1))}</span>{html.escape(m.group(2) or "")}')
        elif m.group(3) is not None:
            out.append(f'<span class="j-lit">{m.group(3)}</span>')
        else:
            out.append(f'<span class="j-num">{m.group(4)}</span>')
        pos = m.end()
    out.append(html.escape(text[pos:]))
    return Markup("".join(out))


def example_json_html() -> Markup:
    payload = json.loads(build_example_report().model_dump_json())
    return highlight_json(json.dumps(payload, indent=2))


# ---------------------------------------------------------------------------
# Rendering
# ---------------------------------------------------------------------------

def _render(*, status: int = 200, view: str = "page", errors: Optional[Dict[str, str]] = None,
            values: Optional[Dict[str, str]] = None, notice_title: str = "", notice_text: str = "") -> HTMLResponse:
    from seo_pages import jinja_env

    page = view == "page" and not errors
    html_text = jinja_env.get_template("business.html").render(
        view=view,
        noindex=not page,
        errors=errors or {},
        values=values or {},
        notice_title=notice_title,
        notice_text=notice_text,
        contact_email=SITE_CONTACT_EMAIL,
        segments=SEGMENTS,
        volumes=VOLUMES,
        example_json=example_json_html(),
    )
    headers = {"Cache-Control": "public, max-age=3600" if page else "no-store"}
    return HTMLResponse(content=html_text, status_code=status, headers=headers)


def _json(status: int, body: dict) -> JSONResponse:
    return JSONResponse(status_code=status, content=body, headers={"Cache-Control": "no-store"})


def _failure(is_form: bool, status: int, code: str, title: str, text: str,
             errors: Optional[Dict[str, str]] = None, values: Optional[Dict[str, str]] = None) -> Response:
    if is_form:
        if errors:
            return _render(status=status, errors=errors, values=values)
        return _render(status=status, view="notice", notice_title=title, notice_text=text)
    body: Dict[str, Any] = {"status": "error", "error": code, "message": text}
    if errors:
        body["errors"] = errors
    return _json(status, body)


def _success(is_form: bool) -> Response:
    if is_form:
        return _render(
            view="notice",
            notice_title="Thank you. Your enquiry has been received.",
            notice_text="We will reply to the work email address you gave. We make no commitment on API availability or timing.",
        )
    return _json(201, {"status": "received"})


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

def _parse_body(raw: bytes, is_json: bool) -> Optional[Dict[str, Any]]:
    try:
        if is_json:
            data = json.loads(raw)
            return data if isinstance(data, dict) else None
        parsed = parse_qs(raw.decode("utf-8"), keep_blank_values=True, max_num_fields=50)
        return {k: v[0] for k, v in parsed.items() if v}
    except (ValueError, UnicodeDecodeError):
        return None


def register_b2b_routes(app: FastAPI, limiter) -> None:
    @limiter.limit(RATE_LIMIT)
    async def _consume_rate_limit(request: Request):
        return None

    @app.get("/business", response_class=HTMLResponse, include_in_schema=False)
    def business_page():
        return _render()

    @app.post("/api/b2b-enquiries", include_in_schema=False)
    async def submit_b2b_enquiry(request: Request):
        ctype = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
        is_json = ctype == "application/json"
        is_form = ctype == "application/x-www-form-urlencoded"
        if not (is_json or is_form):
            return _json(415, {"status": "error", "error": "unsupported_media_type",
                               "message": "Send application/json or a form post."})

        if not same_origin(request):
            return _failure(is_form, 403, "forbidden", "This request could not be accepted.",
                            f"Please submit the form from the AutoSafe website, or email {SITE_CONTACT_EMAIL}.")

        try:
            await _consume_rate_limit(request)
        except RateLimitExceeded:
            return _failure(is_form, 429, "rate_limited", "Too many enquiries.",
                            f"You have sent several enquiries recently. Please try again later or email {SITE_CONTACT_EMAIL}.")

        declared = request.headers.get("content-length")
        if declared and declared.isdigit() and int(declared) > MAX_BODY_BYTES:
            return _failure(is_form, 413, "payload_too_large", "Enquiry too large.", "Please shorten your message.")
        raw = await request.body()
        if len(raw) > MAX_BODY_BYTES:
            return _failure(is_form, 413, "payload_too_large", "Enquiry too large.", "Please shorten your message.")

        data = _parse_body(raw, is_json)
        if data is None:
            return _failure(is_form, 400, "invalid_body", "We could not read that enquiry.",
                            "Please check the form and try again.")

        # Honeypot: a filled hidden field means automation. Answer as success and store
        # nothing. The field has a non-semantic name so browser autofill does not fill it;
        # one PII-free log line keeps drops countable.
        honeypot = data.get("hp_field")
        if (isinstance(honeypot, str) and honeypot.strip()) or (
            honeypot not in (None, "") and not isinstance(honeypot, str)
        ):
            logger.info("b2b_enquiry honeypot_hit")
            return _success(is_form)

        enquiry, errors = validate_payload(data)
        if enquiry is None:
            values = {k: str(data.get(k) or "")[:2000] for k in _FIELDS}
            return _failure(is_form, 422, "validation_error", "Check the form.",
                            "Some fields need attention.", errors=errors, values=values)

        enquiry_id = uuid.uuid4()
        try:
            await store_enquiry(enquiry_id, enquiry)
        except StorageUnavailable:
            logger.error("b2b_enquiry_rejected reason=postgres_unavailable")
            return _failure(is_form, 503, "storage_unavailable", "We could not save your enquiry.",
                            f"The service is temporarily unavailable. Please try again shortly or email {SITE_CONTACT_EMAIL}.")
        except Exception as exc:  # noqa: BLE001 - type name only; never the enquiry
            logger.error("b2b_enquiry_store_failed exception_type=%s", type(exc).__name__)
            return _failure(is_form, 503, "storage_unavailable", "We could not save your enquiry.",
                            f"Please try again shortly or email {SITE_CONTACT_EMAIL}.")

        logger.info("b2b_enquiry_stored id=%s", enquiry_id)
        await notify_enquiry(enquiry_id, enquiry)
        return _success(is_form)
