"""Guard: every file the SPA build reaches must be COPYed into the Dockerfile
frontend stage.

The Docker frontend stage copies an explicit allow-list of sources. A relative
import that escapes that list (e.g. ``../fixtures/exampleReport``) builds fine
locally but fails the production image build. This test parses the frontend
stage's COPY lines and walks relative imports from the Vite entry points.
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENTRY_POINTS = ("index.tsx", "vite.config.ts")
EXTENSIONS = (".ts", ".tsx", ".js", ".jsx", ".css")

# import x from './y' | import './y' | export ... from './y' | import('./y')
_IMPORT_RES = (
    re.compile(r"""(?:^|[\s;])import\s+(?:[^'"()]*?\sfrom\s+)?['"]([^'"]+)['"]""", re.M),
    re.compile(r"""\bexport\s+[^'"();]*?\sfrom\s+['"]([^'"]+)['"]"""),
    re.compile(r"""\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)"""),
)
_CSS_IMPORT_RE = re.compile(r"""@import\s+(?:url\()?['"]([^'"]+)['"]""")


def frontend_copy_sources(dockerfile_text: str) -> list[str]:
    """Return COPY sources (relative to repo root) of the first stage that
    builds the SPA (the stage whose FROM line is named ``frontend``)."""
    stage: list[str] | None = None
    sources: list[str] = []
    for raw in dockerfile_text.splitlines():
        line = raw.strip()
        if re.match(r"FROM\s", line, re.I):
            if stage is not None:
                break
            if re.search(r"\sAS\s+frontend\b", line, re.I):
                stage = []
            continue
        if stage is None or not re.match(r"COPY\s", line, re.I):
            continue
        parts = line.split()[1:]
        parts = [p for p in parts if not p.startswith("--")]
        if "--from" in line:
            continue
        sources.extend(parts[:-1])  # last token is the destination
    return [s.removeprefix("./") or "." for s in sources]


def is_covered(rel_path: str, sources: list[str]) -> bool:
    for src in sources:
        if src in (".", "./"):
            return True
        if src.endswith("/"):
            if rel_path.startswith(src):
                return True
        elif rel_path == src or rel_path.startswith(src + "/"):
            return True
    return False


def _resolve(base: Path, spec: str, root: Path) -> Path | None:
    target = (base.parent / spec).resolve()
    candidates = [target]
    candidates += [target.with_name(target.name + ext) for ext in EXTENSIONS]
    candidates += [target / f"index{ext}" for ext in EXTENSIONS]
    for cand in candidates:
        if cand.is_file():
            return cand
    return None


def reachable_files(root: Path, entries: tuple[str, ...] = ENTRY_POINTS) -> set[str]:
    seen: set[str] = set()
    stack = [root / e for e in entries if (root / e).is_file()]
    while stack:
        path = stack.pop()
        rel = path.relative_to(root).as_posix()
        if rel in seen:
            continue
        seen.add(rel)
        if path.suffix not in EXTENSIONS:
            continue
        text = path.read_text(encoding="utf-8")
        specs: list[str] = []
        if path.suffix == ".css":
            specs = _CSS_IMPORT_RE.findall(text)
        else:
            for rx in _IMPORT_RES:
                specs.extend(rx.findall(text))
        for spec in specs:
            if not spec.startswith("."):
                continue  # bare package import
            resolved = _resolve(path, spec, root)
            if resolved is not None and root in resolved.parents:
                stack.append(resolved)
    return seen


def uncovered(root: Path, sources: list[str]) -> list[str]:
    return sorted(f for f in reachable_files(root) if not is_covered(f, sources))


def test_frontend_stage_copies_everything_the_spa_imports() -> None:
    sources = frontend_copy_sources((ROOT / "Dockerfile").read_text(encoding="utf-8"))
    assert "components/" in sources, "frontend-stage COPY parsing found nothing"
    missing = uncovered(ROOT, sources)
    assert not missing, (
        "Files reachable from the SPA entry points are not COPYed in the "
        f"Dockerfile frontend stage: {missing}"
    )


def test_guard_catches_a_missing_directory() -> None:
    sources = frontend_copy_sources((ROOT / "Dockerfile").read_text(encoding="utf-8"))
    without_fixtures = [s for s in sources if s != "fixtures/"]
    assert "fixtures/" in sources
    missing = uncovered(ROOT, without_fixtures)
    assert any(m.startswith("fixtures/") for m in missing)


def test_guard_walker_follows_reexports_and_dynamic_imports(tmp_path: Path) -> None:
    (tmp_path / "index.tsx").write_text(
        "import './a';\nexport { x } from './b';\nconst m = import('./sub/c');\n"
        "import tw from 'tailwindcss';\n"
    )
    (tmp_path / "a.ts").write_text("export const a = 1;")
    (tmp_path / "b.ts").write_text("export const x = 1;")
    (tmp_path / "sub").mkdir()
    (tmp_path / "sub" / "c.tsx").write_text("import '../outside/d';")
    (tmp_path / "outside").mkdir()
    (tmp_path / "outside" / "d.ts").write_text("export {};")
    files = reachable_files(tmp_path, ("index.tsx",))
    assert files == {"index.tsx", "a.ts", "b.ts", "sub/c.tsx", "outside/d.ts"}
    assert uncovered_in(tmp_path, ["index.tsx", "a.ts", "b.ts", "sub/"]) == ["outside/d.ts"]


def uncovered_in(root: Path, sources: list[str]) -> list[str]:
    return sorted(f for f in reachable_files(root, ("index.tsx",)) if not is_covered(f, sources))
