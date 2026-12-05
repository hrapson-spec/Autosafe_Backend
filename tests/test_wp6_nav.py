"""WP6 (SITE_SPEC_20261205 3.1): one header and one footer on every surface,
the /guides/ index, and every header/footer link resolving.

Surfaces: server-rendered Jinja pages (templates/seo_base.html), static guide
and legal HTML, and the React app (checked at source level here and with
vitest in components/SiteHeader.test.tsx / SiteFooter.test.tsx; the SPA shell
is client-rendered)."""
import html as html_lib
import json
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


GUIDE_SLUGS = sorted(p.stem for p in (ROOT / "static" / "guides").glob("*.html"))
HEADER = [("Check a car", "/"), ("Car reliability", "/mot-check/"), ("MOT guides", "/guides/"), ("For business", "/business")]
FOOTER = {
    "Tools": [
        ("Check a car", "/"),
        ("Car make &amp; model data", "/mot-check/"),
        ("Methodology", "/will-my-car-pass-mot/"),
        ("For business &amp; API", "/business"),
    ],
    "Popular guides": [
        ("10-minute MOT checklist", "/guides/mot-checklist"),
        ("Common MOT failures", "/guides/common-mot-failures"),
        ("MOT rules 2026", "/guides/mot-rules-2026"),
        ("MOT cost guide", "/guides/mot-cost"),
    ],
    "Legal &amp; contact": [
        ("Terms", "/terms"),
        ("Privacy", "/privacy"),
        ("Contact", f"mailto:{seo_pages.CONTACT_EMAIL}"),
        ("Measurement choices", "/privacy#website-measurement"),
    ],
}

# one representative page per surface, plus every static page
PAGES = [
    "/mot-check/",
    "/mot-check/ford/fiesta/",
    "/mot-check/problems/brakes/",
    "/will-my-car-pass-mot/",
    "/business",
    "/guides/",
    "/terms",
    "/privacy",
    *(f"/guides/{slug}" for slug in GUIDE_SLUGS),
]


def _block(text: str, tag: str, attr: str) -> str:
    m = re.search(rf"<{tag}\b[^>]*{attr}[^>]*>(.*?)</{tag}>", text, re.S)
    assert m, f"no <{tag} {attr}>"
    return m.group(1)


def _links(fragment: str) -> list[tuple[str, str]]:
    return [(re.sub(r"<[^>]+>", "", label).strip(), href) for href, label in re.findall(r'<a [^>]*href="([^"]+)"[^>]*>(.*?)</a>', fragment, re.S)]


def _header_links(text: str) -> list[tuple[str, str]]:
    nav = _block(text, "nav", 'aria-label="Main"')
    desktop = re.search(r'<ul class="sc-links">(.*?)</ul>', nav, re.S).group(1)
    menu = re.search(r'<ul class="sc-menu-list"[^>]*>(.*?)</ul>', nav, re.S).group(1)
    assert _links(desktop) == _links(menu)  # the no-JS menu offers the same links
    return _links(desktop)


@pytest.mark.parametrize("path", PAGES)
def test_every_static_and_server_rendered_page_has_the_one_header_and_footer(client, path):
    resp = client.get(path)
    assert resp.status_code == 200, path
    text = resp.text
    assert text.count('<header class="sc-header">') == 1 and text.count('<footer class="sc-footer">') == 1
    assert "app-header" not in text and "app-footer" not in text and 'class="site-nav"' not in text
    assert _header_links(text) == HEADER
    # logo to /, nav landmark labelled, no-JS menu is a <details> with a summary button
    assert '<a class="sc-logo" href="/"><img src="/static/logo_clean.png" alt="AutoSafe"' in text
    assert '<details class="sc-menu">' in text and '<summary aria-controls="sc-menu-list">' in text
    assert "/static/site-chrome.css" in text and "/static/site-chrome.js" in text
    footer_nav = _block(text, "nav", 'aria-label="Footer"')
    columns = re.findall(r'<p class="sc-footer-title"[^>]*>(.*?)</p>\s*<ul[^>]*>(.*?)</ul>', footer_nav, re.S)
    assert {title: [(re.sub(r"\s+", " ", l), h) for l, h in _links(items)] for title, items in columns} == FOOTER
    assert "data-measurement-choices" in footer_nav
    footer = _block(text, "footer", 'class="sc-footer"')
    assert "Contains public sector information licensed under the" in footer
    assert "Open Government Licence v3.0</a>. Data from DVSA." in footer
    assert "licence/version/3/" in footer or "open-government-licence/version/3/" in footer


@pytest.mark.parametrize(
    "path,current",
    [
        ("/guides/", ("/guides/", "page")),
        ("/mot-check/", ("/mot-check/", "page")),
        ("/mot-check/ford/fiesta/", ("/mot-check/", "true")),
        ("/business", ("/business", "page")),
        ("/guides/mot-cost", ("/guides/", "true")),
    ],
)
def test_current_page_is_marked_in_the_header(client, path, current):
    nav = _block(client.get(path).text, "nav", 'aria-label="Main"')
    marked = {(href, value) for href, value in re.findall(r'href="([^"]+)"[^>]*aria-current="(\w+)"', nav)}
    assert marked == {current}


def test_header_and_footer_links_all_resolve(client):
    targets = {href for _, href in HEADER}
    for links in FOOTER.values():
        targets.update(href for _, href in links)
    checked = 0
    for href in sorted(targets):
        if href.startswith("mailto:"):
            continue
        path = href.split("#")[0]
        resp = client.get(path, follow_redirects=False)
        assert resp.status_code == 200, (href, resp.status_code)
        checked += 1
    assert checked == 12  # 4 header + 4 tools (3 new) + 4 guides + terms/privacy, de-duplicated


def test_header_footer_lists_match_the_react_constants():
    ts = read("utils/siteNav.ts")
    labels_hrefs = re.findall(r"\{ label: '([^']+)', href: '([^']+)' \}", ts)
    expected = HEADER + FOOTER["Tools"] + FOOTER["Popular guides"]
    assert [(html_lib.unescape(l), h) for l, h in expected] == [(html_lib.unescape(l), h) for l, h in labels_hrefs]
    app_src = read("App.tsx")
    assert app_src.count("<SiteHeader />") == 1 and app_src.index("<SiteHeader />") < app_src.index("<Routes>")
    assert "Main navigation" not in app_src  # no second, per-page logo header


def test_the_spa_shell_is_served_for_the_routes_that_mount_the_react_header(client):
    for path in ("/", "/app", "/app/example"):
        resp = client.get(path)
        assert resp.status_code == 200 and 'id="root"' in resp.text, path


def test_static_contact_address_is_the_centralised_one():
    for rel in ["static/terms.html", "static/privacy.html", *(f"static/guides/{s}.html" for s in GUIDE_SLUGS)]:
        assert f'href="mailto:{seo_pages.CONTACT_EMAIL}">Contact</a>' in read(rel), rel
    assert 'mailto:{{ contact_email }}">Contact</a>' in read("templates/seo_base.html")


# --- /guides/ index ---------------------------------------------------------

def _guide_head(slug: str) -> tuple[str, str]:
    source = read(f"static/guides/{slug}.html")
    title = re.search(r"<title>(.*?)</title>", source, re.S).group(1)
    desc = re.search(r'<meta name="description"\s+content="(.*?)"', source, re.S).group(1)
    clean = lambda s: " ".join(html_lib.unescape(s).split())
    return clean(title).removesuffix(" | AutoSafe"), clean(desc)


def test_guides_index_lists_all_guides_with_their_own_title_and_description(client):
    assert len(GUIDE_SLUGS) == 9
    resp = client.get("/guides/")
    assert resp.status_code == 200 and "text/html" in resp.headers["content-type"]
    text = resp.text
    assert '<link rel="canonical"\n        href="https://www.autosafe.one/guides/">' in text or 'href="https://www.autosafe.one/guides/"' in text
    assert "noindex" not in text
    cards = re.findall(r'<li class="guide-card">\s*<h2><a href="/guides/([^"]+)">(.*?)</a></h2>\s*<p>(.*?)</p>', text, re.S)
    assert sorted(slug for slug, _, _ in cards) == GUIDE_SLUGS
    for slug, title, desc in cards:
        want_title, want_desc = _guide_head(slug)
        assert html_lib.unescape(title) == want_title, slug
        assert html_lib.unescape(desc) == want_desc, slug
    # popular guides lead, in the footer order
    assert [slug for slug, _, _ in cards][:4] == ["mot-checklist", "common-mot-failures", "mot-rules-2026", "mot-cost"]


def test_guides_without_slash_redirects_and_existing_slugs_still_serve(client):
    resp = client.get("/guides", follow_redirects=False)
    assert resp.status_code == 301 and resp.headers["location"] == "/guides/"
    for slug in GUIDE_SLUGS:
        assert client.get(f"/guides/{slug}", follow_redirects=False).status_code == 200, slug
    assert client.get("/guides/no-such-guide").status_code == 404


def test_guides_index_is_in_the_sitemap_and_the_revision_manifest(client):
    sitemap = client.get("/sitemap-content.xml").text
    assert "<loc>https://www.autosafe.one/guides/</loc>" in sitemap
    manifest = json.loads(read("page_revisions.json"))["files"]
    assert "templates/guides_index.html" in manifest
    assert manifest["templates/guides_index.html"]["last_change"]["significant"] is True


def test_anchor_jumps_clear_the_sticky_header_on_every_surface():
    """QA F4/F7: the sticky header is 61px tall, so in-page fragment jumps used to land under it.
    Both the SPA stylesheet and the shared static/SEO stylesheet carry the same scroll-padding."""
    spa = read("styles.css")
    chrome = read("static/site-chrome.css")
    # QA F3: the fixed cookie bar needs the matching bottom offset (--consent-h, 0 once a choice is made).
    pad = re.compile(r"html\s*\{\s*scroll-padding-top:\s*(\d+)px;\s*scroll-padding-bottom:\s*var\(--consent-h,\s*0px\);\s*\}")
    assert pad.search(spa) and pad.search(chrome)
    assert pad.search(spa).group(1) == pad.search(chrome).group(1) == "69"  # 61px header + 8px
