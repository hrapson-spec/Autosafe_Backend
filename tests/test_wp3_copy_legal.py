"""WP3 (SITE_SPEC_20261205): footer, legal routes, methodology copy, jargon,
link styles, measurement notice and cookie banner guards."""
import re
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from main import app  # noqa: E402
import seo_pages  # noqa: E402


def read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


# --- legal routes (spec 1.4.4, R9) -------------------------------------------

@pytest.mark.parametrize(
    "old,new",
    [("/app/terms", "/terms"), ("/app/terms/", "/terms"), ("/app/privacy", "/privacy"), ("/app/privacy/", "/privacy")],
)
def test_old_spa_legal_paths_301_to_the_static_pages(client, old, new):
    resp = client.get(old, follow_redirects=False)
    assert resp.status_code == 301
    assert resp.headers["location"] == new


def test_canonical_legal_pages_are_static_html_not_the_spa_shell(client):
    for path, heading in (("/terms", "Terms of Use"), ("/privacy", "Privacy Notice")):
        resp = client.get(path)
        assert resp.status_code == 200
        assert f"<h1>{heading}</h1>" in resp.text
        assert 'id="root"' not in resp.text


def test_no_surface_still_links_the_old_react_legal_routes():
    surfaces = [ROOT / "App.tsx", ROOT / "index.html", *(ROOT / "components").rglob("*.tsx"),
                *(ROOT / "templates").glob("*.html"), *(ROOT / "static").glob("*.html"),
                *(ROOT / "static" / "guides").glob("*.html")]
    for path in surfaces:
        if ".test." in path.name:
            continue
        text = path.read_text(encoding="utf-8")
        # App.tsx keeps the two redirect routes that send old links onward.
        if path.name == "App.tsx":
            text = text.replace('path="/app/privacy"', "").replace('path="/app/terms"', "")
        assert "/app/terms" not in text and "/app/privacy" not in text, path.name


def test_duplicate_react_legal_pages_are_gone():
    assert not (ROOT / "components" / "TermsPage.tsx").exists()
    assert not (ROOT / "components" / "PrivacyPage.tsx").exists()


# --- footer on every SPA route (spec 1.3D) -----------------------------------

def test_site_footer_is_rendered_once_at_app_level_after_the_routes():
    app_src = read("App.tsx")
    assert app_src.count("<SiteFooter />") == 1
    assert app_src.index("</Routes>") < app_src.index("<SiteFooter />")
    footer = read("components/SiteFooter.tsx")
    assert "Contains public sector information licensed under the" in footer
    assert "Open Government Licence v3.0" in footer and "Data from DVSA" in footer
    for needle in ('href="/terms"', 'href="/privacy"', "CONTACT_MAILTO", "Measurement choices"):
        assert needle in footer
    # the home page lost its own inline footer
    assert "Footer Links in bottom area" not in app_src


def test_report_route_serves_the_spa_shell_that_mounts_the_footer(client):
    resp = client.get("/app/report/0123456789abcdef0123456789abcdef")
    assert resp.status_code == 200
    assert 'id="root"' in resp.text


# --- contact email (R6) ------------------------------------------------------

def test_contact_email_is_centralised_and_consistent():
    email = seo_pages.CONTACT_EMAIL
    assert email == "autosafehq@gmail.com"
    assert f"CONTACT_EMAIL = '{email}'" in read("utils/siteConfig.ts")
    assert seo_pages.jinja_env.globals["contact_email"] == email
    base = read("templates/seo_base.html")
    assert "{{ contact_email }}" in base and "autosafehq@gmail.com" not in base
    for path in (ROOT / "templates").glob("*.html"):
        assert "autosafehq@gmail.com" not in path.read_text(encoding="utf-8"), path.name
    # no unreviewed alternative address (autosafe.one has no MX record)
    for rel in ("App.tsx", "components/SiteFooter.tsx", "static/privacy.html", "static/terms.html"):
        assert "@autosafe.one" not in read(rel), rel


def test_seo_pages_render_the_contact_address_from_the_global(client):
    resp = client.get("/will-my-car-pass-mot/")
    assert f'href="mailto:{seo_pages.CONTACT_EMAIL}"' in resp.text
    assert "data-measurement-choices" in resp.text


# --- methodology copy (spec 1.4.2, R7) and jargon (1.4.3) ---------------------

def test_methodology_page_describes_the_live_product(client):
    html = client.get("/will-my-car-pass-mot/").text
    text = " ".join(re.sub(r"<[^>]+>", " ", html).split())
    assert "It does not calculate a pass probability" not in text
    assert "reliability score or next-MOT prediction" not in text
    assert "model estimate" in text and "historical group comparison" in text and "dataset reference" in text
    assert "not an inspection" in text.lower() or "not an inspection or a diagnosis" in text
    assert "guarantee" in text
    # mileage now comes only from recorded MOT readings: no user-entered mileage line
    assert "came from your entry" not in text and "user-entered" not in text.lower()
    # no accuracy, calibration or uplift claim
    for banned in ("accurate", "accuracy", "calibrat", "validated", "uplift"):
        assert banned not in text.lower(), banned


JARGON = [
    r"checked-in", r"comparison artifact", r"primary artifact", r"current artifact",
    r"configured vehicle-data", r"PostgreSQL", r"SQLite", r"fallback", r"prod_data_clean", r"claim sweep",
]


def _public_copy_files():
    files = [ROOT / "index.html", *(ROOT / "templates").glob("*.html"), *(ROOT / "static" / "guides").glob("*.html"),
             ROOT / "static" / "terms.html", ROOT / "static" / "privacy.html"]
    files += [p for p in (ROOT / "components" / "guides").glob("*.tsx")]
    return files


@pytest.mark.parametrize("pattern", JARGON)
def test_no_developer_jargon_in_public_copy(pattern):
    for path in _public_copy_files():
        assert not re.search(pattern, path.read_text(encoding="utf-8"), re.IGNORECASE), (path.name, pattern)


def test_rendered_public_pages_carry_no_developer_jargon(client):
    for path in ("/", "/mot-check/", "/mot-check/ford/", "/mot-check/ford/fiesta/", "/will-my-car-pass-mot/"):
        resp = client.get(path)
        assert resp.status_code == 200, path
        for pattern in (r"checked-in", r"artifact", r"PostgreSQL", r"SQLite"):
            visible = re.sub(r"<(script|style)\b.*?</\1>", "", resp.text, flags=re.S | re.I)
            assert not re.search(pattern, visible, re.IGNORECASE), (path, pattern)


def test_dataset_revision_label_is_plain_and_does_not_invent_coverage(client):
    text = client.get("/mot-check/ford/fiesta/").text
    assert "Dataset revision:" in text and "source coverage date is not encoded" in text


# --- link styles (spec 1.4.3) -------------------------------------------------

def test_static_pages_use_design_system_links_not_browser_blue():
    css = read("static/style.css")
    assert re.search(r"(?m)^a \{[^}]*color: var\(--primary-charcoal\)", css)
    assert "a:hover" in css and "a:focus-visible" in css and ".back-link" in css
    for path in [*(ROOT / "static" / "guides").glob("*.html"), ROOT / "static" / "terms.html", ROOT / "static" / "privacy.html"]:
        text = path.read_text(encoding="utf-8")
        assert "static/style.css" in text, path.name
        assert not re.search(r"\.back-link\s*\{[^}]*#e5c07b", text), path.name
        assert not re.search(r"(?:content a|\ba)\s*\{\s*color:\s*#(?:1d4ed8|1e40af)", text), path.name
    base = read("templates/seo_base.html")
    assert re.search(r"\ba \{[^}]*color: var\(--primary-accent\)", base)
    assert "a:focus-visible" in base and ".back-link" in base


# --- measurement notice (R8) and cookie banner -------------------------------

def test_measurement_notice_is_dismissible_without_new_storage_and_reopenable_from_footers():
    code = read("static/acquisition-landing.js")
    assert "var dismissed = false;" in code and "openControl" in code
    # dismissal state is memory only: the only storage keys are the LIA ones
    assert re.findall(r"(?:session|local)Storage\.(?:set|get|remove)Item\(\s*([A-Z_]+)", code)
    keys = set(re.findall(r"var ([A-Z_]+_KEY) = '", code))
    assert keys == {"CONTEXT_KEY", "PREFERENCE_KEY", "TAB_OFF_KEY"}
    assert "dismiss" not in " ".join(sorted(keys)).lower()
    assert "document.cookie" not in code
    for rel in ["templates/seo_base.html", *(f"static/guides/{p.name}" for p in (ROOT / "static" / "guides").glob("*.html"))]:
        assert "data-measurement-choices" in read(rel), rel
    privacy = read("static/privacy.html")
    assert "Measurement choices" in privacy and "switch at the top of the page" not in privacy


def test_cookie_banner_is_compact_and_identical_across_the_three_gates():
    blocks = []
    for rel in ("static/consent.js", "index.html", "templates/seo_base.html"):
        text = read(rel)
        m = re.search(r"textContent = '(#consent-banner\{.*?)';", text, re.S)
        assert m, rel
        blocks.append(m.group(1))
        assert "padding:14px 16px" not in text, rel
        assert "{#" not in text or rel != "templates/seo_base.html"  # Jinja comment opener
    assert len(set(blocks)) == 1
    css = blocks[0]
    assert "@media (min-width:900px)" in css and "right:16px;bottom:16px" in css  # desktop toast
    # B1 (QA F1): no short-viewport top bar any more. At the old breakpoint it sat over the sticky
    # site header, so the menu could not be opened before a cookie choice. The banner stays at the
    # bottom at every size and reserves its height (--consent-h) instead.
    assert "max-height:700px" not in css and "top:0" not in css
    for rel in ("static/consent.js", "index.html", "templates/seo_base.html"):
        text = read(rel)
        assert "We use optional cookies to measure advertising conversions. None are set unless you accept." in text
        assert "autosafe_consent" in text


def test_cookie_banner_reserves_space_and_steps_aside_for_modals_and_the_measurement_panel():
    """SITE_SPEC QA fixes A1-A3: the banner publishes --consent-h on <html> (and removes it on a
    choice), pads the page by it, hides while an aria-modal dialog is open, and the measurement
    panel sits above it. None of this touches the consent decision or the tag-loading path."""
    for rel in ("static/consent.js", "index.html", "templates/seo_base.html"):
        text = read(rel)
        assert "body{padding-bottom:var(--consent-h,0px)}" in text, rel
        assert "html[data-as-modal-open] #consent-banner{visibility:hidden}" in text, rel
        assert "setProperty('--consent-h'" in text and "removeProperty('--consent-h')" in text, rel
        assert "new ResizeObserver(update)" in text, rel
    landing = read("static/acquisition-landing.js")
    assert "bottom:calc(12px + var(--consent-h,0px))" in landing
    assert "@media (min-width:900px){#autosafe-measurement-control{--consent-h:0px}}" in landing
    assert "data-as-modal-open" in read("components/GarageFinderModal.tsx")


# --- banner script identity (QA F4) ------------------------------------------

def _compact(code: str) -> str:
    """Strip comments and all whitespace so formatting never decides identity."""
    code = re.sub(r"/\*.*?\*/", "", code, flags=re.S)
    code = re.sub(r"(?m)(?<![:'\"])//.*$", "", code)
    return re.sub(r"\s+", "", code)


def _banner_body(rel: str, unify: bool = False) -> str:
    """The banner builder: from creating the element to the end of the Decline handler."""
    text = read(rel)
    start = text.index("document.createElement('div')")
    m = re.search(r"'declined'\);\s*\}\s*catch\s*\(\w+\)\s*\{\s*\}\s*release\(\);\s*\}", text[start:])
    assert m, rel
    block = text[start : start + m.end()]
    return _compact(_unify_names(block) if unify else block)


def _unify_names(code: str) -> str:
    """static/consent.js uses long local names; index.html and seo_base.html short ones. Same code otherwise."""
    for long, short in (("banner", "b"), ("style", "st"), ("loadGtag", "autosafeLoadGtag")):
        code = re.sub(rf"(?<![\w'#.-]){long}(?![\w'-])", short, code)
    return re.sub(r"catch \(_\)", "catch (e)", code)


def test_cookie_banner_script_is_identical_across_the_three_copies():
    """QA F4: test_cookie_banner_is_compact_and_identical_across_the_three_gates pins only the CSS. A
    behaviour edit (placement, --consent-h reservation, the Accept/Decline handlers, the listeners)
    made in one copy must fail CI. Only what genuinely differs is normalised: comments, whitespace,
    local variable names, and the gate in index.html that keeps analytics off /app/report/ pages."""
    index = _banner_body("index.html")
    seo = _banner_body("templates/seo_base.html")
    assert index == seo
    assert _banner_body("static/consent.js", unify=True) == index
    # Sanity: the compared block really covers the behaviour (guards a regex that matches too little).
    for needle in (
        "setProperty('--consent-h'", "removeProperty('--consent-h')", "newResizeObserver(update)",
        "localStorage.setItem('autosafe_consent','accepted')", "localStorage.setItem('autosafe_consent','declined')",
        "'autosafe-measurement-render'", "autosafeLoadGtag();release();",
    ):
        assert needle in index, needle


def test_cookie_banner_loader_and_choice_dispatch_are_identical_in_the_two_inline_copies():
    """Before the banner appears: the tag loader (a tag loads only via autosafeLoadGtag) and the
    stored-choice dispatch are the same in index.html and templates/seo_base.html, apart from
    index.html's /app/report/ analytics gate."""
    def loader(rel: str) -> str:
        text = read(rel)
        m = re.search(r"function autosafeLoadGtag\(\) \{.*?\n      \}\n", text, re.S)
        assert m, rel
        return _compact(m.group(0).replace("if (!window.autosafeAnalyticsAllowed) return;", ""))

    def dispatch(rel: str) -> str:
        text = read(rel)
        m = re.search(r"var choice = null;.*?var show = function", text, re.S)
        assert m, rel
        return _compact(m.group(0))

    assert loader("index.html") == loader("templates/seo_base.html")
    assert dispatch("index.html") == dispatch("templates/seo_base.html")
    # The gate that is allowed to differ must still be present where it belongs.
    assert "if (!window.autosafeAnalyticsAllowed) return;" in read("index.html")
    # Nothing but an explicit Accept (or a stored 'accepted') reaches the loader.
    for rel in ("index.html", "templates/seo_base.html"):
        assert len(re.findall(r"autosafeLoadGtag\(\)", read(rel))) == 3, rel  # definition + stored accept + Accept click
