"""
mot_history -- recorded MOT history, mileage analytics and per-component
evidence for the v2 report (SITE_SPEC_20261205 WP4, rulings R4/R5/R11).

Pure functions over ``dvsa_client.VehicleHistory`` / ``MOTTest``: no I/O, no
logging, no web or database imports. Nothing here reads, stores or returns
the registration, the DVSA test number or any other identifier.

Null-means-unknown (report_contract.py "No fabricated defaults"): anything
that cannot be established from READ odometer readings or recorded defects is
``None``, never ``0`` or a plausible value.

Mileage rules
-------------
* Only readings with a numeric value > 0, a unit of exactly ``'mi'``/``'km'``,
  a test date, and (when the DVSA result type is available) result type READ
  are used. Unreadable / NO_ODOMETER / unit-less / undated readings are
  ignored for analytics (they still appear verbatim in the test list).
* km is converted to miles with ``MILES_PER_KM`` (0.621371).
* ``mileage_anomaly``: a reading lower than the highest earlier reading by
  more than ``ANOMALY_TOLERANCE_MILES`` (50 mi). The tolerance absorbs
  same-day retests and km rounding. Same-day pairs are compared in
  recorded order (list is newest-first, so later in the list = earlier).
* ``avg_annual_miles``: (latest READ - earliest READ) over the elapsed
  years between them (365.25 d/yr), only when the span is at least one year,
  the delta is not negative and no anomaly was found; otherwise None.
"""
import re
from datetime import datetime
from typing import Any, Dict, Iterable, List, Optional, Tuple

import repair_costs
from report_contract import (
    ComponentRiskItem,
    CostRange,
    MOT_DEFECT_TEXT_MAX,
    MOT_HISTORY_MAX_TESTS,
    MotDefect,
    MotHistory,
    MotTestRecord,
    ReportComponents,
)
from report_service import MILES_PER_KM, _COMPONENT_FIELDS, _REPAIR_COST_KEY_MAP

ANOMALY_TOLERANCE_MILES = 50
MAX_DEFECTS_PER_TEST = 50
MAX_RECENT_ADVISORIES = 5
MAX_ADVISORY_CHARS = 200
_MIN_SPAN_DAYS_FOR_AVERAGE = 365
_DAYS_PER_YEAR = 365.25

# DVSA defect types that mean the item failed the test (PRS = failed, then
# rectified at the station).
FAILURE_DEFECT_TYPES = frozenset({"MAJOR", "DANGEROUS", "FAIL", "PRS"})

_READ_RESULT_TYPE = "READ"


# ---------------------------------------------------------------------------
# Defect text -> component key (conservative keyword mapper)
# ---------------------------------------------------------------------------

# Texts about the emissions test (exhaust gas content, smoke, the engine
# malfunction indicator lamp, catalytic converter) belong to no report
# component: they are unmapped whatever other words they contain.
_NO_COMPONENT = re.compile(
    r"emissions?|carbon monoxide|hydrocarbons?|\bco content\b|\blambda\b|smoke|"
    r"particulates?|\bdpf\b|\bmil\b|malfunction indicator|\bobd\b|opacity|"
    r"catalytic|adblue|exhaust gas recirculation|\begr\b|"
    # Items the report has no category for, or that the DVSA manual files
    # under a different section than a keyword suggests (measured against
    # the DVSA item lookups, SITE_SPEC_20261205 mapper check): a tyre
    # retaining ring is a road-wheel item; a bonnet latch sits under the
    # driver's-view section; a sub-frame is filed under suspension about as
    # often as under body.
    r"retaining ring|tyre ring|\bbonnet\b|sub-?frames?|"
    # Not-tested items say nothing about the condition of the item.
    r"\bnot tested\b|do not use failure"
)

# Phrases removed before matching, so they cannot create a false hit:
#  - "brake/stop lamp|light" is a lamp, not a brake item;
#  - "<x> warning lamp|light|indicator" says nothing about lamps themselves
#    (ABS / tyre pressure / steering warning lamps are classified by the
#    other words in the text, or not at all). "Hazard warning lamp" is the
#    exception: that phrase names a lamp circuit;
#  - "<pressure|fuel|oil|...> indicator" is a dashboard gauge, not a lamp.
_STRIP_PATTERNS = [
    # The engine malfunction indicator is an emissions item (manual 8.2), not a lamp.
    re.compile(r"\b(?:engine management|malfunction indicator|engine warning)\s+(?:lamps?|lights?)"
               r"(?:\s+(?:is\s+)?(?:flashing|illuminated|lit|on|inoperative))?\b"),
    # A ball-joint (dust) boot is part of the joint, not a car boot (body).
    re.compile(r"\b(?:ball joint\s+(?:dust\s+)?|dust\s+)boots?\b"),
    re.compile(r"\b(?:brake|stop)\s+(?:lamps?|lights?)\b"),
    re.compile(r"(?<!hazard )\bwarning\s+(?:lamps?|lights?|indicators?)\b"),
    re.compile(r"\b(?:pressure|monitoring|fuel|oil|temperature|service)\s+indicators?\b"),
    # "(found during steering lock to lock check)" says where a defect was
    # noticed, not which system it belongs to.
    re.compile(r"\(?found during [^)]*\)?"),
    # "attached to chassis or axle", "movement to chassis/bodywork": the
    # chassis is a place of attachment for another component, not the item.
    re.compile(r"\b(?:to|in|on|from|with)\s+(?:the\s+)?chassis(?:/body(?:work)?)?(?:\s+or\s+axle)?"),
    # A towbar coupling indicator and a gauge-or-indicator are not lamps; the
    # body of a steering ram is not bodywork.
    re.compile(r"\b(?:coupling|tow ?bar)\s+indicators?\b"),
    re.compile(r"\bgauges?\s+or\s+indicators?\b|\bindicators?\s+or\s+gauges?\b"),
    re.compile(r"\brams?\s+body\b|\bram\b"),
]
_BRAKE_LAMP = re.compile(r"\b(?:brake|stop)\s+(?:lamps?|lights?)\b")

# Strong keywords: one component only -> mapped. Weak keywords are used only
# when there is no strong hit. Two different components at the same strength
# -> unmapped (conservative). Bare "light", "lamp", "strut", "spring" and
# "wheel" are deliberately NOT keywords: they occur in unrelated defects
# ("light surface corrosion", "tailgate gas strut", "spring washer").
_LAMP_NOUN = r"(?:lamps?|lights?|lens(?:es)?)"
_STRONG: Dict[str, "re.Pattern[str]"] = {
    "brakes": re.compile(
        r"brak(?:e|es|ing)|\babs\b|caliper|\bservos?\b|stability control|"
        r"anti-?lock|decelerometer"
    ),
    "suspension": re.compile(
        r"suspension|shock ?absorbers?|\bdampers?\b|coil springs?|road springs?|"
        r"leaf springs?|anti-?roll|stabili[sz]er|drop link|wishbone|"
        r"(?:mc ?pherson|macpherson)\s+struts?|"
        r"(?:upper|lower|control|trailing|radius)\s+arms?|"
        r"torsion bars?|stub axles?|shackles?|axle beam|king pins?"
    ),
    "tyres": re.compile(
        r"\btyres?\b|\btires?\b|tyre tread|tread depth|\btread\b|side ?wall|"
        r"ply or cords|valve stem"
    ),
    "steering": re.compile(
        r"steering|track rod|tie rod|power steering|drop arm|drag link"
    ),
    "visibility": re.compile(
        r"windscreen|windshield|wipers?\b|windscreen wash|screen ?wash|"
        r"washer (?:bottle|jets?|pump|system)|\bmirrors?\b|view of the road|"
        r"driver'?s? view|indirect vision|washer (?:liquid|fluid)"
    ),
    "lamps": re.compile(
        r"head ?" + _LAMP_NOUN + r"|"
        r"\b(?:tail|stop|brake|fog|side|rear|reversing|reverse|position|marker|"
        r"number ?plate|registration ?plate|plate|daytime running|running|cornering)\s+"
        + _LAMP_NOUN + r"|"
        r"\bsidelights?\b|\b(?:dipped|main) beam|"
        r"hazard\s+(?:warning\s+)?" + _LAMP_NOUN + r"|"
        r"\bindicators?\b|\bflashers?\b|reflectors?\b|\bbulbs?\b|"
        r"electrical|\bwiring\b|side repeaters?|\brepeaters?\b|\bhorn\b|"
        r"tell-?tales?|flashing|\bbatter(?:y|ies)\b|\bsirens?\b"
    ),
    "body": re.compile(
        r"exhaust|chassis|\bbumpers?\b|\bsill\b|bodywork|\bbody\b|tow ?bar|"
        r"tailgates?|dropsides?|\bboot\b|pillars?|structural rigidity"
    ),
}
_WEAK: Dict[str, "re.Pattern[str]"] = {
    "suspension": re.compile(r"\bbush(?:es)?\b|\bbushing\b"),
    # "Underside corroded" is a common tester-typed advisory (not a standard
    # DVSA text, so absent from the scoring corpus). Only with a corrosion
    # word: "Under-trays fitted obscuring some underside components" and
    # "Oil leak on underside of engine" name no body defect. Weak: any
    # specific component noun ("brake pipes on underside corroded") wins.
    "body": re.compile(r"\bunderside\b.*\bcorro|\bcorro.*\bunderside\b"),
}


def _normalise_text(text: str) -> str:
    return re.sub(r"\s+", " ", text.lower()).strip()


def map_defect_to_component(text: Optional[str]) -> Optional[str]:
    """Map a DVSA defect/advisory text to one of the seven report component
    keys (brakes, suspension, tyres, steering, visibility, lamps, body), or
    None when it is unmapped or ambiguous. Pure; never guesses.
    """
    if not text or not isinstance(text, str):
        return None
    lowered = _normalise_text(text)
    if _NO_COMPONENT.search(lowered):
        return None
    # A brake/stop lamp is a lamp item.
    brake_lamp = bool(_BRAKE_LAMP.search(lowered))
    cleaned = lowered
    for pattern in _STRIP_PATTERNS:
        cleaned = pattern.sub(" ", cleaned)

    strong = {key for key, pat in _STRONG.items() if pat.search(cleaned)}
    if brake_lamp:
        strong.add("lamps")
    if len(strong) == 1:
        return next(iter(strong))
    if len(strong) > 1:
        return None
    weak = {key for key, pat in _WEAK.items() if pat.search(cleaned)}
    if len(weak) == 1:
        return next(iter(weak))
    return None


# ---------------------------------------------------------------------------
# Component key -> repair_costs key (via the existing report_service mapping)
# ---------------------------------------------------------------------------

_FIELD_BY_KEY = {key: field for key, _label, field in _COMPONENT_FIELDS}
_REPAIR_KEY_BY_FIELD = {field: api_key for api_key, field in _REPAIR_COST_KEY_MAP}


def typical_cost_range(component_key: str) -> Optional[CostRange]:
    """repair_costs.REPAIR_COSTS min/max for a report component key, or None
    for an unknown key. Table values are used as-is (no age adjustment)."""
    field = _FIELD_BY_KEY.get(component_key)
    if field is None:
        return None
    entry = repair_costs.REPAIR_COSTS.get(
        repair_costs.normalise_component_name(_REPAIR_KEY_BY_FIELD[field])
    )
    if not entry:
        return None
    return CostRange(min=int(entry["min"]), max=int(entry["max"]))


# ---------------------------------------------------------------------------
# History -> MotHistory
# ---------------------------------------------------------------------------

def _tests_of(history: Any) -> List[Any]:
    return list(getattr(history, "mot_tests", None) or []) if history is not None else []


def _date_iso(value: Any) -> Optional[str]:
    if isinstance(value, datetime):
        return value.date().isoformat()
    iso = getattr(value, "isoformat", None)
    if callable(iso):  # datetime.date
        return iso()[:10]
    return None


def _upper(value: Any) -> Optional[str]:
    if not isinstance(value, str):
        return None
    value = value.strip()
    return value.upper() if value else None


def _clip(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit].rstrip()


def _defect_records(raw_defects: Any) -> List[MotDefect]:
    out: List[MotDefect] = []
    if not isinstance(raw_defects, (list, tuple)):
        return out
    for raw in raw_defects:
        if not isinstance(raw, dict):
            continue
        text = raw.get("text")
        dtype = _upper(raw.get("type"))
        if not isinstance(text, str) or not text.strip() or dtype is None:
            continue
        out.append(
            MotDefect(
                type=dtype,
                text=_clip(re.sub(r"\s+", " ", text).strip(), MOT_DEFECT_TEXT_MAX),
                dangerous=bool(raw.get("dangerous")),
            )
        )
        if len(out) >= MAX_DEFECTS_PER_TEST:
            break
    return out


def _dated_tests_newest_first(history: Any) -> List[Any]:
    """Tests that carry a calendar date, newest first. Stable: tests sharing
    a date keep DVSA's recorded order. A test with no parseable date cannot be
    placed on a timeline and is excluded from counts and list alike."""
    tests = [t for t in _tests_of(history) if _date_iso(getattr(t, "test_date", None))]
    return sorted(tests, key=lambda t: _date_iso(t.test_date), reverse=True)


def _is_read_reading(test: Any) -> bool:
    value = getattr(test, "odometer_value", None)
    if not isinstance(value, int) or isinstance(value, bool) or value <= 0:
        return False
    if getattr(test, "odometer_unit", None) not in ("mi", "km"):
        return False
    result_type = getattr(test, "odometer_result_type", None)
    if result_type is not None and _upper(result_type) != _READ_RESULT_TYPE:
        return False
    return True


def _miles(test: Any) -> float:
    value = test.odometer_value
    return value * MILES_PER_KM if test.odometer_unit == "km" else float(value)


def analyse_mileage(
    tests_newest_first: Iterable[Any],
) -> Tuple[Optional[int], Optional[str], Optional[int], bool]:
    """(latest_odometer, latest_unit, avg_annual_miles, mileage_anomaly) from
    READ readings only. latest_* is the verbatim reading of the most recent
    READ test (original unit, not converted)."""
    reads = [t for t in tests_newest_first if _is_read_reading(t)]
    if not reads:
        return None, None, None, False

    latest = reads[0]
    latest_odometer, latest_unit = int(latest.odometer_value), latest.odometer_unit

    # Chronological: oldest first. Same-date ties keep reverse recorded order
    # (recorded newest-first), i.e. the later-recorded test is processed first.
    chronological = list(reversed(reads))
    anomaly = False
    running_max = None
    for test in chronological:
        miles = _miles(test)
        if running_max is not None and miles < running_max - ANOMALY_TOLERANCE_MILES:
            anomaly = True
            break
        running_max = miles if running_max is None else max(running_max, miles)

    avg = None
    if not anomaly:
        earliest, last = chronological[0], chronological[-1]
        span_days = (
            datetime.fromisoformat(_date_iso(last.test_date))
            - datetime.fromisoformat(_date_iso(earliest.test_date))
        ).days
        delta = _miles(last) - _miles(earliest)
        if span_days >= _MIN_SPAN_DAYS_FOR_AVERAGE and delta >= 0:
            avg = int(round(delta / (span_days / _DAYS_PER_YEAR)))

    return latest_odometer, latest_unit, avg, anomaly


def build_mot_history(history: Any) -> MotHistory:
    """MotHistory for a retrieved DVSA history (zero tests -> available True,
    total_tests 0, tests []). The caller must not call this for demo data."""
    tests = _dated_tests_newest_first(history)
    latest_odometer, latest_unit, avg, anomaly = analyse_mileage(tests)

    records: List[MotTestRecord] = []
    for test in tests[:MOT_HISTORY_MAX_TESTS]:
        value = getattr(test, "odometer_value", None)
        records.append(
            MotTestRecord(
                completed_date=_date_iso(test.test_date),
                result=_upper(getattr(test, "test_result", None)) or "UNKNOWN",
                odometer_value=value if isinstance(value, int) and not isinstance(value, bool) and value >= 0 else None,
                odometer_unit=getattr(test, "odometer_unit", None) if isinstance(getattr(test, "odometer_unit", None), str) else None,
                odometer_result_type=_upper(getattr(test, "odometer_result_type", None)),
                expiry_date=_date_iso(getattr(test, "expiry_date", None)),
                defects=_defect_records(getattr(test, "defects", None)),
            )
        )

    results = [_upper(getattr(t, "test_result", None)) for t in tests]
    return MotHistory(
        available=True,
        total_tests=len(tests),
        passed=sum(1 for r in results if r == "PASSED"),
        failed=sum(1 for r in results if r == "FAILED"),
        latest_odometer=latest_odometer,
        latest_odometer_unit=latest_unit,
        avg_annual_miles=avg,
        mileage_anomaly=anomaly,
        tests=records,
    )


# ---------------------------------------------------------------------------
# Per-component evidence
# ---------------------------------------------------------------------------

def _advisory_key(text: str) -> str:
    return _normalise_text(text)


def _advisories(test: Any) -> List[str]:
    return [d.text for d in _defect_records(getattr(test, "defects", None)) if d.type == "ADVISORY"]


def component_evidence(history: Any) -> Dict[str, Dict[str, Any]]:
    """{component_key: {'recent_advisories': [...], 'failed_before': bool}}
    for every component key, or {} when there are no dated tests (unknown,
    not "none found")."""
    tests = _dated_tests_newest_first(history)
    if not tests:
        return {}

    latest = tests[0]
    previous_keys = (
        {_advisory_key(t) for t in _advisories(tests[1])} if len(tests) > 1 else set()
    )

    advisories: Dict[str, List[Tuple[bool, str]]] = {key: [] for key, _l, _f in _COMPONENT_FIELDS}
    seen = set()
    for text in _advisories(latest):
        norm = _advisory_key(text)
        component = map_defect_to_component(text)
        if component is None or (component, norm) in seen:
            continue
        seen.add((component, norm))
        advisories[component].append((norm in previous_keys, text))

    failed_before = {key: False for key, _l, _f in _COMPONENT_FIELDS}
    for test in tests:
        for defect in _defect_records(getattr(test, "defects", None)):
            if defect.type in FAILURE_DEFECT_TYPES:
                component = map_defect_to_component(defect.text)
                if component is not None:
                    failed_before[component] = True

    evidence = {}
    for key in advisories:
        # Recurring across the last two tests first (stable within groups).
        ordered = sorted(advisories[key], key=lambda pair: not pair[0])
        evidence[key] = {
            "recent_advisories": [
                _clip(text, MAX_ADVISORY_CHARS) for _rec, text in ordered[:MAX_RECENT_ADVISORIES]
            ],
            "failed_before": failed_before[key],
        }
    return evidence


def enrich_components(components: ReportComponents, history: Any, with_history: bool) -> ReportComponents:
    """A copy of ``components`` whose items carry typical_cost_gbp (always)
    and recent_advisories / failed_before (only when ``with_history``: real
    DVSA history with at least one dated test). ``components.available``
    False is returned unchanged."""
    if not components.available or not components.items:
        return components
    evidence = component_evidence(history) if with_history else {}
    items = []
    for item in components.items:
        extra = evidence.get(item.key, {})
        items.append(
            ComponentRiskItem(
                key=item.key,
                label=item.label,
                risk=item.risk,
                typical_cost_gbp=typical_cost_range(item.key),
                recent_advisories=extra.get("recent_advisories"),
                failed_before=extra.get("failed_before"),
            )
        )
    return ReportComponents(available=True, items=items)
