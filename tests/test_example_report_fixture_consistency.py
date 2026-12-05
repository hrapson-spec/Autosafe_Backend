"""The /app/example report is synthetic, but every number derived from its
inputs must be the number the live backend would produce for the same inputs.

fixtures/exampleReport.ts is TypeScript, so this test reads its literal
values with narrow regular expressions and recomputes:
  * repair_estimate via prediction_service._build_repair_estimate (the v2 path),
  * each typical_cost_gbp via mot_history.typical_cost_range.
If repair_costs.py is refreshed, this test fails until the fixture follows.
"""
import re
from pathlib import Path

from prediction_service import _build_repair_estimate
from mot_history import typical_cost_range
from report_contract import ComponentRiskItem, ReportComponents
from report_service import _COMPONENT_FIELDS

FIXTURE = Path(__file__).resolve().parent.parent / "fixtures" / "exampleReport.ts"

_ITEM_RE = re.compile(
    r"\{\s*key: '(?P<key>\w+)',\s*label: '[^']*',\s*risk: (?P<risk>[0-9.]+),"
    r"\s*typical_cost_gbp: \{ min: (?P<min>\d+), max: (?P<max>\d+) \}",
)
_FAILURE_RISK_RE = re.compile(r"failure_risk: ([0-9.]+),")
_ESTIMATE_RE = re.compile(
    r"repair_estimate: \{ expected: (\d+), range_low: (\d+), range_high: (\d+) \}"
)


def _fixture():
    text = FIXTURE.read_text(encoding="utf-8")
    items = {m["key"]: m for m in _ITEM_RE.finditer(text)}
    failure_risk = float(_FAILURE_RISK_RE.search(text).group(1))
    estimate = tuple(int(v) for v in _ESTIMATE_RE.search(text).groups())
    return items, failure_risk, estimate


def test_fixture_lists_every_component_once():
    items, _, _ = _fixture()
    assert sorted(items) == sorted(key for key, _label, _field in _COMPONENT_FIELDS)


def test_example_repair_estimate_matches_the_backend_computation():
    items, failure_risk, estimate = _fixture()
    components = ReportComponents(
        available=True,
        items=[
            ComponentRiskItem(key=key, label=label, risk=float(items[key]["risk"]))
            for key, label, _field in _COMPONENT_FIELDS
        ],
    )
    expected = _build_repair_estimate(failure_risk, components)
    assert expected is not None
    assert estimate == (expected.expected, expected.range_low, expected.range_high)


def test_example_price_ranges_match_the_repair_cost_table():
    items, _, _ = _fixture()
    for key, match in items.items():
        table = typical_cost_range(key)
        assert table is not None, key
        assert (int(match["min"]), int(match["max"])) == (table.min, table.max), key
