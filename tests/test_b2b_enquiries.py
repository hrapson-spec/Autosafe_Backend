"""WP8: /business page and POST /api/b2b-enquiries (mocked DB and email only)."""
import asyncio
import json
import logging
import os
import re
import sys
from datetime import datetime
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.append(str(ROOT / "scripts"))

from fastapi.testclient import TestClient  # noqa: E402

import b2b_enquiries  # noqa: E402
import database  # noqa: E402
import email_service  # noqa: E402
from main import app, limiter  # noqa: E402
from report_contract import ReportResponse  # noqa: E402

ORIGIN = {"Origin": "http://testserver"}
GOOD = {
    "name": "Pat Example",
    "work_email": "Pat.Example@Example-Corp.co.uk",
    "company": "Example Motors Ltd",
    "segment": "dealer_auction",
    "monthly_volume": "1k_10k",
    "notes": "Interested in part-exchange appraisal.",
}


class FakeTx:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False


class FakeConn:
    def __init__(self, log):
        self.log = log

    def transaction(self):
        return FakeTx()

    async def execute(self, sql, *args):
        self.log.append((sql, args))


class FakeAcquire:
    def __init__(self, log):
        self.log = log

    async def __aenter__(self):
        return FakeConn(self.log)

    async def __aexit__(self, *exc):
        return False


class FakePool:
    def __init__(self):
        self.log = []

    def acquire(self):
        return FakeAcquire(self.log)

    @property
    def inserts(self):
        return [c for c in self.log if c[0].startswith("INSERT INTO b2b_enquiries")]

    @property
    def updates(self):
        return [c for c in self.log if c[0].startswith("UPDATE b2b_enquiries")]


@pytest.fixture
def env(monkeypatch):
    pool = FakePool()
    sent = []

    async def pg_up():
        return True

    async def get_pool():
        return pool

    async def fake_send(**kwargs):
        sent.append(kwargs)
        return True

    monkeypatch.setattr(database, "is_postgres_available", pg_up)
    monkeypatch.setattr(database, "get_pool", get_pool)
    monkeypatch.setattr(email_service, "send_b2b_enquiry_notification", fake_send)
    monkeypatch.setattr(b2b_enquiries, "_schema_ready", False)
    monkeypatch.delenv("B2B_ENQUIRY_NOTIFY_EMAIL", raising=False)
    limiter.reset()
    yield type("Env", (), {"pool": pool, "sent": sent, "client": TestClient(app)})
    limiter.reset()


def visible_text(html: str) -> str:
    html = re.sub(r"(?is)<(script|style).*?</\1>", " ", html)
    return " ".join(re.sub(r"<[^>]+>", " ", html).split())


# ---------------------------------------------------------------------------
# Page
# ---------------------------------------------------------------------------

def test_business_page_renders_server_side_with_key_sections(env):
    r = env.client.get("/business")
    assert r.status_code == 200
    assert "text/html" in r.headers["content-type"]
    html = r.text
    assert "Request API access" in html and 'href="#enquiry"' in html
    assert 'href="/app/example"' in html and "See an example report" in html
    for card in ("Dealers and auctions", "Insurers and warranty providers", "Fleets and leasing"):
        assert card in html
    for comp in ("Brakes", "Suspension", "Tyres", "Steering", "Visibility", "Lamps &amp; electrical", "Body &amp; chassis"):
        assert comp in html
    assert "148,509,908 MOT test records" in html
    assert "Example response" in html and "Synthetic values for a fictitious vehicle" in html
    assert 'action="/api/b2b-enquiries"' in html and 'name="hp_field"' in html
    assert 'name="website"' not in html
    assert 'rel="canonical"' in html and "https://www.autosafe.one/business" in html
    assert 'name="robots"' not in html  # indexable
    assert "no public API yet" in html
    # shared chrome: consent gate and measurement script come from seo_base
    assert "autosafe_consent" in html and "acquisition-landing.js" in html
    assert "b2b_enquiry_submitted" in html


def test_business_page_has_no_forbidden_claims(env):
    text = visible_text(env.client.get("/business").text).lower()
    for banned in ("sub-second", "accuracy", "accurate", "calibrat", "%", "loss ratio", "uplift", "guaranteed accuracy"):
        assert banned not in text, banned
    # only the approved dataset figure appears as a count of records
    assert not re.search(r"\b\d{2,3}m\+", text)
    assert "hello@autosafe.one" not in env.client.get("/business").text


def test_example_payload_is_the_real_v2_contract(env):
    html = env.client.get("/business").text
    block = re.search(r'<code>(.*?)</code>', html, re.S).group(1)
    import html as html_lib
    raw = html_lib.unescape(re.sub(r"<[^>]+>", "", block))
    payload = json.loads(raw)
    report = ReportResponse.model_validate(payload)
    assert report.contract_version == "2.0"
    assert set(payload) == set(ReportResponse.model_fields)
    assert payload["persistence"] == {"saved": False, "share_available": False}
    assert payload["report_token"] is None and payload["share_url"] is None
    assert payload["registration"] == "EXAMPLE"


def test_for_business_redirects_and_sitemap_lists_business(env):
    r = env.client.get("/for-business", follow_redirects=False)
    assert r.status_code == 301 and r.headers["location"] == "/business"
    sm = env.client.get("/sitemap-content.xml").text
    assert "<loc>https://www.autosafe.one/business</loc>" in sm


def test_routes_are_not_in_the_public_openapi_schema():
    paths = app.openapi()["paths"]
    assert "/business" not in paths and "/api/b2b-enquiries" not in paths


# ---------------------------------------------------------------------------
# Submission: success paths
# ---------------------------------------------------------------------------

def test_json_submission_stores_row_and_notifies_default_address(env):
    r = env.client.post("/api/b2b-enquiries", json=GOOD, headers=ORIGIN)
    assert r.status_code == 201 and r.json() == {"status": "received"}
    assert len(env.pool.inserts) == 1
    args = env.pool.inserts[0][1]
    assert args[1:] == ("Pat Example", "pat.example@example-corp.co.uk", "Example Motors Ltd",
                        "dealer_auction", "1k_10k", "Interested in part-exchange appraisal.")
    assert any(sql.startswith("CREATE TABLE IF NOT EXISTS b2b_enquiries") for sql, _ in env.pool.log)
    assert len(env.sent) == 1
    assert env.sent[0]["to_email"] == "autosafehq@gmail.com"
    assert env.sent[0]["segment"] == "Dealer or auction"
    assert len(env.pool.updates) == 1  # notified_at stamped


def test_notify_address_env_override(env, monkeypatch):
    monkeypatch.setenv("B2B_ENQUIRY_NOTIFY_EMAIL", "sales@example.org")
    env.client.post("/api/b2b-enquiries", json=GOOD, headers=ORIGIN)
    assert env.sent[0]["to_email"] == "sales@example.org"


def test_plain_form_post_gets_server_rendered_thank_you_page(env):
    r = env.client.post("/api/b2b-enquiries", data=GOOD, headers=ORIGIN)
    assert r.status_code == 200 and "text/html" in r.headers["content-type"]
    assert "Your enquiry has been received" in r.text
    assert 'content="noindex, nofollow"' in r.text
    assert r.headers["cache-control"] == "no-store"
    assert len(env.pool.inserts) == 1 and len(env.sent) == 1


def test_form_crlf_in_notes_does_not_consume_the_length_budget(env):
    notes = "\r\n".join(["x"] * 900)  # 900 chars + 899 newlines = 1,799 after normalisation, 2,698 raw
    r = env.client.post("/api/b2b-enquiries", data={**GOOD, "notes": notes}, headers=ORIGIN)
    assert r.status_code == 200 and len(env.pool.inserts) == 1


def test_referer_is_accepted_when_origin_is_absent(env):
    r = env.client.post("/api/b2b-enquiries", json=GOOD, headers={"Referer": "http://testserver/business"})
    assert r.status_code == 201


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------

@pytest.mark.parametrize("field,value", [
    ("name", ""), ("name", "x" * 101), ("name", "Bad\x00Name"),
    ("work_email", "not-an-email"), ("work_email", "a@b"), ("work_email", "a" * 250 + "@example.com"),
    ("company", ""), ("company", "c" * 151),
    ("segment", "banana"), ("monthly_volume", "lots"),
    ("notes", "n" * 2001),
])
def test_validation_errors_json(env, field, value):
    r = env.client.post("/api/b2b-enquiries", json={**GOOD, field: value}, headers=ORIGIN)
    assert r.status_code == 422
    body = r.json()
    assert body["status"] == "error" and field in body["errors"]
    assert value not in json.dumps(body) or value == ""
    assert env.pool.inserts == [] and env.sent == []


def test_boundary_lengths_are_accepted(env):
    ok = {**GOOD, "name": "n" * 100, "company": "c" * 150, "notes": "z" * 2000,
          "work_email": "a" * 64 + "@" + "d" * 60 + ".example.com"}
    assert env.client.post("/api/b2b-enquiries", json=ok, headers=ORIGIN).status_code == 201


def test_missing_required_fields_and_optional_notes(env):
    bad = {k: v for k, v in GOOD.items() if k != "company"}
    assert env.client.post("/api/b2b-enquiries", json=bad, headers=ORIGIN).status_code == 422
    no_notes = {k: v for k, v in GOOD.items() if k != "notes"}
    assert env.client.post("/api/b2b-enquiries", json=no_notes, headers=ORIGIN).status_code == 201
    assert env.pool.inserts[-1][1][-1] is None


def test_form_validation_error_rerenders_page_with_messages_and_kept_values(env):
    r = env.client.post("/api/b2b-enquiries", data={**GOOD, "work_email": "nope"}, headers=ORIGIN)
    assert r.status_code == 422 and "text/html" in r.headers["content-type"]
    assert "Enter a valid work email address." in r.text
    assert "Pat Example" in r.text  # values retained
    assert 'content="noindex, nofollow"' in r.text
    assert env.pool.inserts == []


def test_form_values_are_html_escaped_on_rerender(env):
    r = env.client.post("/api/b2b-enquiries",
                        data={**GOOD, "work_email": "x", "name": '"><script>alert(1)</script>'}, headers=ORIGIN)
    assert "<script>alert(1)</script>" not in r.text


def test_unsupported_content_type_and_bad_json_and_oversize(env):
    assert env.client.post("/api/b2b-enquiries", content=b"x", headers={**ORIGIN, "Content-Type": "text/plain"}).status_code == 415
    assert env.client.post("/api/b2b-enquiries", content=b"{not json", headers={**ORIGIN, "Content-Type": "application/json"}).status_code == 400
    assert env.client.post("/api/b2b-enquiries", content=b"[1,2]", headers={**ORIGIN, "Content-Type": "application/json"}).status_code == 400
    big = {**GOOD, "notes": "n" * 20000}
    assert env.client.post("/api/b2b-enquiries", json=big, headers=ORIGIN).status_code == 413
    assert env.pool.inserts == []


# ---------------------------------------------------------------------------
# Honeypot, rate limit, origin, storage, email
# ---------------------------------------------------------------------------

def test_honeypot_json_and_form_answer_success_but_store_nothing(env, caplog):
    caplog.set_level(logging.INFO)
    r = env.client.post("/api/b2b-enquiries", json={**GOOD, "hp_field": "https://spam.example"}, headers=ORIGIN)
    assert r.status_code == 201 and r.json() == {"status": "received"}
    r = env.client.post("/api/b2b-enquiries", data={**GOOD, "hp_field": "spam"}, headers=ORIGIN)
    assert r.status_code == 200 and "Your enquiry has been received" in r.text
    # even an otherwise invalid honeypot submission is silently accepted
    r = env.client.post("/api/b2b-enquiries", json={"hp_field": "x"}, headers=ORIGIN)
    assert r.status_code == 201
    assert env.pool.log == [] and env.sent == [] and env.pool.inserts == []
    # one countable, PII-free line per drop
    lines = [rec.getMessage() for rec in caplog.records if "honeypot_hit" in rec.getMessage()]
    assert lines == ["b2b_enquiry honeypot_hit"] * 3
    assert "spam" not in "\n".join(rec.getMessage() for rec in caplog.records)


def test_honeypot_field_is_not_semantic_and_hidden_from_autofill_and_assistive_tech(env):
    html = env.client.get("/business").text
    m = re.search(r'<div class="b2b-hp"[^>]*>(.*?)</div>', html, re.S)
    assert m, "honeypot wrapper missing"
    wrapper = re.search(r'<div class="b2b-hp"[^>]*>', html).group(0)
    assert 'aria-hidden="true"' in wrapper
    field = re.search(r'<input[^>]*name="hp_field"[^>]*>', m.group(1)).group(0)
    assert 'autocomplete="off"' in field and 'tabindex="-1"' in field
    assert ".b2b-hp { position: absolute; left: -10000px" in html
    assert "'hp_field'" in html and "'website'" not in html  # the JS submit path sends the renamed field


def test_autofilled_legacy_website_field_is_not_a_honeypot_hit(env):
    """A real lead whose browser fills a field called `website` is stored, not dropped."""
    r = env.client.post("/api/b2b-enquiries", json={**GOOD, "website": "https://example.com"}, headers=ORIGIN)
    assert r.status_code == 201 and len(env.pool.inserts) == 1


def _hex_luminance(hex_colour: str) -> float:
    hex_colour = hex_colour.lstrip("#")
    if len(hex_colour) == 3:
        hex_colour = "".join(c * 2 for c in hex_colour)
    channels = []
    for i in (0, 2, 4):
        c = int(hex_colour[i:i + 2], 16) / 255
        channels.append(c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]


def _contrast(fg: str, bg: str) -> float:
    a, b = sorted((_hex_luminance(fg), _hex_luminance(bg)), reverse=True)
    return (a + 0.05) / (b + 0.05)


def test_business_buttons_keep_readable_text_on_hover_and_focus(env):
    """seo_base's a:hover (0,1,1) must not outrank the button colours (review fix 3)."""
    html = env.client.get("/business").text
    block = next(b for b in re.findall(r"<style>(.*?)</style>", html, re.S) if ".b2b-btn-primary" in b)
    css = re.sub(r"\s+", " ", re.sub(r"/\*.*?\*/", "", block, flags=re.S))

    def rule(selector: str) -> dict:
        found = {}
        for sel_list, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
            if selector in [x.strip() for x in sel_list.split(",")]:
                for prop, val in re.findall(r"([a-z-]+)\s*:\s*([^;]+)", body):
                    found[prop] = val.strip()
        return found

    for state in (":hover", ":focus"):
        primary = rule(f".b2b-btn-primary{state}")
        assert primary.get("color") == "#fff", state
        assert _contrast(primary["color"], primary["background"]) >= 4.5, state
        secondary = rule(f".b2b-btn-secondary{state}")
        assert _contrast(secondary["color"], secondary["background"]) >= 4.5, state
    # Selectors carry a pseudo-class, so they outrank the global `a:hover`.
    base = (ROOT / "templates" / "seo_base.html").read_text()
    assert re.search(r"a:hover\s*\{\s*color:\s*#111827", base)


def test_rate_limit_five_per_hour_json_and_form(env):
    for _ in range(5):
        assert env.client.post("/api/b2b-enquiries", json=GOOD, headers=ORIGIN).status_code == 201
    r = env.client.post("/api/b2b-enquiries", json=GOOD, headers=ORIGIN)
    assert r.status_code == 429 and r.json()["error"] == "rate_limited"
    r = env.client.post("/api/b2b-enquiries", data=GOOD, headers=ORIGIN)
    assert r.status_code == 429 and "text/html" in r.headers["content-type"] and "Too many enquiries" in r.text
    assert len(env.pool.inserts) == 5


@pytest.mark.parametrize("headers", [
    {"Origin": "https://evil.example"},
    {"Origin": "null"},
    {},
    {"Referer": "https://evil.example/business"},
])
def test_cross_origin_or_missing_origin_is_refused_on_both_paths(env, headers):
    r = env.client.post("/api/b2b-enquiries", json=GOOD, headers=headers)
    assert r.status_code == 403 and r.json()["error"] == "forbidden"
    r = env.client.post("/api/b2b-enquiries", data=GOOD, headers=headers)
    assert r.status_code == 403 and "text/html" in r.headers["content-type"]
    assert env.pool.log == [] and env.sent == []


def test_base_url_origin_is_allowed(env, monkeypatch):
    monkeypatch.setenv("BASE_URL", "https://www.autosafe.one")
    r = env.client.post("/api/b2b-enquiries", json=GOOD, headers={"Origin": "https://www.autosafe.one"})
    assert r.status_code == 201


def test_origin_refusal_does_not_consume_rate_limit(env):
    for _ in range(10):
        env.client.post("/api/b2b-enquiries", json=GOOD, headers={"Origin": "https://evil.example"})
    assert env.client.post("/api/b2b-enquiries", json=GOOD, headers=ORIGIN).status_code == 201


def test_sqlite_only_environment_is_refused_with_503_and_nothing_written(env, monkeypatch):
    async def pg_down():
        return False

    monkeypatch.setattr(database, "is_postgres_available", pg_down)
    r = env.client.post("/api/b2b-enquiries", json=GOOD, headers=ORIGIN)
    assert r.status_code == 503 and r.json()["error"] == "storage_unavailable"
    r = env.client.post("/api/b2b-enquiries", data=GOOD, headers=ORIGIN)
    assert r.status_code == 503 and "text/html" in r.headers["content-type"]
    assert env.pool.log == [] and env.sent == []


@pytest.mark.parametrize("mode", ["false", "raise"])
def test_email_failure_keeps_the_stored_row(env, monkeypatch, mode):
    async def bad_send(**kwargs):
        if mode == "raise":
            raise RuntimeError("resend down")
        return False

    monkeypatch.setattr(email_service, "send_b2b_enquiry_notification", bad_send)
    r = env.client.post("/api/b2b-enquiries", json=GOOD, headers=ORIGIN)
    assert r.status_code == 201
    assert len(env.pool.inserts) == 1 and env.pool.updates == []


def test_no_pii_in_logs_on_any_path(env, monkeypatch, caplog):
    caplog.set_level(logging.DEBUG)
    secret = {"name": "Zebediah Quux", "work_email": "zeb.quux@zzcorp-unique.example",
              "company": "Quuxington Holdings", "segment": "other", "monthly_volume": "lt_1k",
              "notes": "private-notes-token-8841"}

    async def bad_send(**kwargs):
        raise RuntimeError("zeb.quux@zzcorp-unique.example failed")

    monkeypatch.setattr(email_service, "send_b2b_enquiry_notification", bad_send)
    env.client.post("/api/b2b-enquiries", json=secret, headers=ORIGIN)          # success + email failure
    env.client.post("/api/b2b-enquiries", json={**secret, "work_email": "bad"}, headers=ORIGIN)  # 422
    env.client.post("/api/b2b-enquiries", data=secret, headers={"Origin": "https://evil.example"})  # 403

    async def pg_down():
        return False

    monkeypatch.setattr(database, "is_postgres_available", pg_down)
    env.client.post("/api/b2b-enquiries", json=secret, headers=ORIGIN)          # 503
    log_text = "\n".join(rec.getMessage() for rec in caplog.records)
    for token in ("Zebediah", "Quux", "zzcorp-unique", "Quuxington", "private-notes-token-8841"):
        assert token not in log_text
    assert "b2b_enquiry_stored id=" in log_text


def test_stored_row_has_no_ip_or_header_columns():
    ddl = " ".join(b2b_enquiries.POSTGRES_DDL).lower()
    for col in ("ip", "user_agent", "referer", "referrer", "origin"):
        assert not re.search(rf"\b{col}\b", ddl), col


def test_email_template_escapes_html_and_subject_has_no_newline():
    from email_templates import generate_b2b_enquiry_notification
    out = generate_b2b_enquiry_notification("id1", "<b>N</b>", "a@b.co", "Co <i>x</i>", "Other", "Fewer than 1,000", "<script>x</script>")
    assert "<script>" not in out["html"] and "&lt;script&gt;" in out["html"]
    assert "\n" not in out["subject"]


# ---------------------------------------------------------------------------
# Privacy notice and retention
# ---------------------------------------------------------------------------

def test_privacy_section_present_in_the_canonical_notice():
    # The static /privacy page is the single canonical notice (the React
    # duplicate was removed so the two copies cannot drift).
    static = (ROOT / "static" / "privacy.html").read_text(encoding="utf-8")
    for source in (static,):
        text = " ".join(re.sub(r"<[^>]+>", " ", source).split())
        assert 'id="business-enquiries"' in source
        assert "Business enquiries" in text
        for fact in ("Data we collect", "Why we use it", "Lawful basis", "legitimate interests",
                     "steps taken at your request before entering a contract",
                     "up to 12 months", "Railway", "Resend"):
            assert fact in text, fact


def test_retention_sweep_deletes_b2b_rows_by_id_only_and_tolerates_missing_table():
    import retention_sweep

    class Conn:
        def __init__(self, exists=True, batches=(2, 0), remaining=0):
            self.exists, self.batches, self.remaining, self.sql = exists, list(batches), remaining, []

        async def fetchval(self, sql, *args):
            self.sql.append(sql)
            if "to_regclass" in sql:
                return self.exists
            if "WITH doomed" in sql:
                return self.batches.pop(0)
            return self.remaining

    cutoff = datetime(2025, 12, 5)
    c = Conn(exists=False)
    assert asyncio.run(retention_sweep.sweep_b2b_enquiries(c, cutoff, 500, True)) == 0
    assert len(c.sql) == 1

    c = Conn()
    assert asyncio.run(retention_sweep.sweep_b2b_enquiries(c, cutoff, 500, True)) == 2
    joined = " ".join(c.sql).lower()
    assert "delete from b2b_enquiries" in joined
    for pii in ("work_email", "name,", "company", "notes"):
        assert pii not in joined

    c = Conn()
    asyncio.run(retention_sweep.sweep_b2b_enquiries(c, cutoff, 500, False))
    assert "delete" not in " ".join(c.sql).lower()

    with pytest.raises(RuntimeError):
        asyncio.run(retention_sweep.sweep_b2b_enquiries(Conn(remaining=3), cutoff, 500, True))
    assert retention_sweep.B2B_ENQUIRY_RETENTION_MONTHS == 12
