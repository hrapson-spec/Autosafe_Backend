"""
Tests for mot_history.py and the additive v2 contract fields (SITE_SPEC_20261205
WP4, ruling R11): MotHistory, CostRange and the three ComponentRiskItem
evidence fields. Unit tests are pure; the route tests drive POST/GET with
DVSA and the database mocked (no live API, no real database).
"""
import json
import logging
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from fastapi.testclient import TestClient  # noqa: E402
from pydantic import ValidationError  # noqa: E402

import mot_history  # noqa: E402
import repair_costs  # noqa: E402
from dvsa_client import MOTTest, VehicleHistory  # noqa: E402
from main import app  # noqa: E402
from report_contract import (  # noqa: E402
    ComponentRiskItem,
    CostRange,
    MotHistory,
    ReportComponents,
    ReportResponse,
)

client = TestClient(app)
VRM = "AB12CDE"
PRE_WP4_PAYLOADS = Path(__file__).parent / "data" / "report_payloads_2_0_pre_wp4.json"


def _test(date, value=None, unit="mi", result="PASSED", defects=None, expiry=None,
          number="SECRETTESTNO1", result_type=None):
    t = MOTTest(
        test_date=datetime.strptime(date, "%Y-%m-%d") if date else None,
        test_result=result,
        expiry_date=datetime.strptime(expiry, "%Y-%m-%d") if expiry else None,
        odometer_value=value,
        odometer_unit=unit,
        test_number=number,
        defects=defects if defects is not None else [],
    )
    if result_type is not None:
        t.odometer_result_type = result_type  # not a dataclass field today; see getattr in mot_history
    return t


def _history(tests, make="FORD", model="FIESTA"):
    return VehicleHistory(
        registration=VRM, make=make, model=model, fuel_type="PETROL", colour="BLUE",
        registration_date=datetime(2018, 1, 1), manufacture_date=datetime(2018, 1, 1),
        engine_size=1200, mot_tests=tests,
    )


def _d(text, type_="ADVISORY", dangerous=False):
    return {"text": text, "type": type_, "dangerous": dangerous}


# ---------------------------------------------------------------------------
# Defect text -> component mapper
# ---------------------------------------------------------------------------

class TestMapper(unittest.TestCase):

    def test_clear_mappings(self):
        cases = {
            "Nearside Front Brake pad(s) wearing thin (1.1.13 (a) (ii))": "brakes",
            "Parking brake lever has excessive travel": "brakes",
            "Offside Front Tyre worn close to the legal limit (5.2.3 (e))": "tyres",
            "Nearside Front Suspension arm pin or bush worn": "suspension",
            "Shock absorber has a slight leak": "suspension",
            "Steering rack gaiter damaged": "steering",
            "Windscreen has damage, not in zone A": "visibility",
            "Wiper blade damaged": "visibility",
            "Headlamp aim too high": "lamps",
            "Number plate lamp inoperative": "lamps",
            "Exhaust has a minor leak": "body",
            # "prescribed area" appears under suspension, steering, body and
            # seat-belt items alike, so a bare corrosion text is ambiguous.
            "Excessive corrosion in a prescribed area": None,
        }
        for text, expected in cases.items():
            self.assertEqual(mot_history.map_defect_to_component(text), expected, text)

    def test_reviewed_false_matches_are_unmapped(self):
        # Verified false matches of the earlier mapper (bare light/strut/CO).
        # Corrosion alone names no component (DVSA corrosion texts are
        # spread across brakes, suspension, steering and body); "light" here
        # is not a lamp. With "underside" named it is body (see the underside test).
        self.assertIsNone(mot_history.map_defect_to_component("Light surface corrosion"))
        self.assertEqual(
            mot_history.map_defect_to_component("Underside has light surface corrosion"), "body"
        )
        self.assertIsNone(
            mot_history.map_defect_to_component(
                "Exhaust emissions carbon monoxide content exceeds the manufacturer's specified limit"
            )
        )
        # A tailgate is a DVSA "Body, chassis, structure" item.
        self.assertEqual(mot_history.map_defect_to_component("Tailgate gas struts weak"), "body")
        self.assertIsNone(mot_history.map_defect_to_component("Spring washer missing from seat mounting"))
        self.assertIsNone(mot_history.map_defect_to_component("Wheel nut missing"))
        self.assertIsNone(mot_history.map_defect_to_component("Light fitting inside cabin loose"))

    def test_realistic_dvsa_strings_across_seven_categories(self):
        cases = [
            # brakes
            ("Nearside Rear Brake disc worn, pitted or scored, but not seriously weakened (1.1.14 (b) (i))", "brakes"),
            ("Brake hose slightly deteriorated", "brakes"),
            ("ABS warning lamp indicates a fault", "brakes"),
            ("Parking brake binding", "brakes"),
            # suspension
            ("Offside Front Suspension arm ball joint has slight play (2.4.A.1)", "suspension"),
            ("Nearside Rear Coil spring corroded but not seriously weakened", "suspension"),
            ("Anti-roll bar linkage ball joint dust cover deteriorated", "suspension"),
            ("Nearside Front Suspension strut leaking oil", "suspension"),
            ("Offside Rear Shock absorber has a slight oil leak", "suspension"),
            ("Road spring fractured", "suspension"),
            # tyres
            ("Nearside Front Tyre has a cut in the sidewall (5.2.3 (b))", "tyres"),
            ("Offside Rear Tyre tread depth approaching the legal limit", "tyres"),
            ("Tyre pressure monitoring system warning light on", "tyres"),
            # steering
            ("Steering linkage ball joint dust cover deteriorated", "steering"),
            ("Power steering fluid level low", "steering"),
            ("Offside Front Track rod end has slight play", "steering"),
            # visibility
            ("Windscreen wiper blade deteriorated", "visibility"),
            ("Windscreen washer bottle empty or washers not working", "visibility"),
            ("Nearside door mirror cracked", "visibility"),
            # lamps
            ("Nearside Headlamp lens cracked but not affecting the beam", "lamps"),
            ("Offside Rear Brake lamp not working", "lamps"),
            ("Registration plate lamp inoperative", "lamps"),
            ("Offside Front Direction indicator lens cracked", "lamps"),
            ("Nearside Fog lamp bulb blown", "lamps"),
            ("Hazard warning lamps not working", "lamps"),
            # body
            ("Exhaust system has a minor leak of exhaust gases", "body"),
            ("Offside Sill has some corrosion", "body"),
            ("Front bumper insecure but not likely to cause injury", "body"),
            ("Front bumpers insecure", "body"),
            # negatives: must stay unmapped
            ("Exhaust smoke excessive", None),
            ("Malfunction indicator lamp inoperative", None),
            ("Catalytic converter missing", None),
            ("Oil leak, not excessive", None),
            # DVSA files seat belts in their own section, not under body.
            ("Seat belt webbing frayed", None),
            ("Boot lid release not working", "body"),
            ("Engine mount light play", None),
            ("Tyre near the brake pipe", None),
            ("Clutch slave cylinder leaking", None),
            ("Wheel bearing noisy", None),
            # The horn is a DVSA "Lamps, reflectors and electrical equipment" item.
            ("Horn not working", "lamps"),
        ]
        self.assertGreaterEqual(len(cases), 20)
        for text, expected in cases:
            self.assertEqual(mot_history.map_defect_to_component(text), expected, text)

    def test_brake_lamp_is_a_lamp_not_a_brake(self):
        self.assertEqual(mot_history.map_defect_to_component("Brake lamp not working"), "lamps")
        self.assertEqual(mot_history.map_defect_to_component("Stop light inoperative"), "lamps")

    def test_warning_lamps_are_classified_by_the_other_words(self):
        self.assertEqual(mot_history.map_defect_to_component("ABS warning lamp on"), "brakes")
        self.assertIsNone(mot_history.map_defect_to_component("SRS warning lamp inoperative"))

    def test_weak_terms_only_without_a_strong_hit(self):
        self.assertEqual(
            mot_history.map_defect_to_component("Track rod end ball joint has excessive play"), "steering"
        )
        self.assertEqual(
            mot_history.map_defect_to_component("Lower arm ball joint worn"), "suspension"
        )
        # Brake pipe corrosion: strong brakes beats weak corrosion.
        self.assertEqual(mot_history.map_defect_to_component("Brake pipe corroded"), "brakes")

    def test_tester_typed_underside_corrosion_is_body_unless_a_component_is_named(self):
        self.assertEqual(mot_history.map_defect_to_component("Underside corroded"), "body")
        self.assertEqual(
            mot_history.map_defect_to_component("Corrosion to underside of vehicle"), "body"
        )
        self.assertEqual(
            mot_history.map_defect_to_component("Brake pipes on underside corroded"), "brakes"
        )
        self.assertEqual(
            mot_history.map_defect_to_component("Underside: rear suspension bushes perished"), "suspension"
        )
        # Underside without corrosion names no body defect.
        for text in (
            "Under-trays fitted obscuring some underside components",
            "Under trays fitted obscuring some underside components",
            "Oil leak on underside of engine",
        ):
            self.assertIsNone(mot_history.map_defect_to_component(text), text)

    def test_engine_management_light_is_not_a_lamp_item(self):
        self.assertIsNone(mot_history.map_defect_to_component("Engine management light flashing"))
        self.assertIsNone(
            mot_history.map_defect_to_component("Malfunction indicator lamp inoperative")
        )
        self.assertEqual(mot_history.map_defect_to_component("Headlamp lens slightly damaged"), "lamps")

    def test_ball_joint_boot_is_not_the_car_boot(self):
        self.assertEqual(
            mot_history.map_defect_to_component("Nearside Track rod end ball joint boot split"), "steering"
        )
        self.assertEqual(
            mot_history.map_defect_to_component("Offside Front Lower arm ball joint dust boot split"), "suspension"
        )
        self.assertIsNone(mot_history.map_defect_to_component("Ball joint boot split"))
        self.assertEqual(mot_history.map_defect_to_component("Boot lid hinge insecure"), "body")

    def test_ambiguous_or_unknown_is_unmapped(self):
        self.assertIsNone(mot_history.map_defect_to_component("Oil leak, not excessive"))
        self.assertIsNone(mot_history.map_defect_to_component("Tyre near the brake pipe"))
        for empty in (None, "", "   ", 42):
            self.assertIsNone(mot_history.map_defect_to_component(empty))


# ---------------------------------------------------------------------------
# Mapper regression cases taken from the real DVSA item lookups
# (03_reference/lookups/dft_item_detail_extract.csv + dft_item_group_extract.csv,
# test class 4) -- SITE_SPEC_20261205 mapper check. Expected category is the
# DVSA top-level inspection section of the item (Brakes, Steering, Suspension,
# Tyres, Visibility / Driver's View, Lamps+Electrical, Body+Chassis); texts in
# any other section (seat belts, wheels, emissions, towing-free tricycles,
# not-tested items) must map to None. Each text is also run with a location
# prefix and a section reference, the way the DVSA API renders them.
# ---------------------------------------------------------------------------

_REAL_POSITIVE = [
    ("Service brake efficiency below minimum requirement", "brakes"),
    ("Brakes imbalance across an axle such that the braking effort from any wheel is less than 70% of the maximum effort recorded from the other wheel on the same axle.", "brakes"),
    ("Brake servo defective or ineffective", "brakes"),
    ("Electronic stability control wheel speed sensor excessively damaged", "brakes"),
    ("Air and vacuum systems Servos defective or ineffective", "brakes"),
    ("Steering box has relative movement to chassis/bodywork", "steering"),
    ("Steering rams body damaged", "steering"),
    ("Drag link end ball joint has excessive play", "steering"),
    ("Steering box drop arm likely to become detached", "steering"),
    ("A shock absorber damaged to the extent that it does not function or showing signs of severe leakage", "suspension"),
    ("Torsion bar insecure at an end fixing", "suspension"),
    ("Axle has excessive vertical movement between stub axle and axle beam", "suspension"),
    ("Swivel pins and bushes swivel pin and/or bush excessively worn", "suspension"),
    ("Valve stem seriously misaligned", "tyres"),
    ("Condition has a cut in excess of the requirements deep enough to reach the ply or cords", "tyres"),
    ("A tyre not fitted in compliance with the manufacturers sidewall instruction", "tyres"),
    ("Tread depth tread depth below requirements of 1.6mm", "tyres"),
    ("Windscreen or window damaged or seriously discoloured and affecting the driver's view of the road or of an obligatory external mirror", "visibility"),
    ("Wiper blade defective", "visibility"),
    ("Indirect vision devices missing", "visibility"),
    ("Washers provides insufficient washer liquid", "visibility"),
    ("Headlamp reflector or lens seriously defective or missing", "lamps"),
    ("Side repeaters missing", "lamps"),
    ("Horn not working properly", "lamps"),
    ("Battery(ies) insecure but not likely to fall from carrier", "lamps"),
    ("Reflector not securely attached", "lamps"),
    ("Chassis condition is deformed and structural rigidity is significantly reduced", "body"),
    ("A towbar component damaged, defective or fractured", "body"),
    ("A bootlid, tailgate, dropside, loading door or access panel cannot be secured in the closed position", "body"),
    ("Exhaust system has a major leak of exhaust gases", "body"),
    ("Pillar pillar insecure", "body"),
]

# Texts that the mapper used to put in a WRONG category (or that have no
# report category) and must now stay unmapped.
_REAL_NEGATIVE = [
    # ball joint alone: steering and suspension items both use the words.
    "Ball joint has excessive play",
    "Ball joint dust cover missing",
    # sub-frame defects are filed under suspension and body about equally.
    "Sub-frame corroded and seriously weakened",
    "Sub-frame condition is fractured and structural rigidity is significantly reduced",
    # a bare corrosion / prescribed-area text names no component.
    "Prescribed areas prescribed area is excessively corroded",
    "Linkage excessively corroded and seriously weakened",
    "Pipes and hoses excessively corroded",
    "Full power hydraulic systems has minor corrosion",
    # the chassis is only the place the component is attached to.
    "A spring insecurely attached to chassis or axle",
    "Clearance has inadequate clearance with the chassis",
    # the bonnet latch is a driver's-view item, not body.
    "Bonnet cannot be secured in the closed position",
    "Bonnet primary retaining device insecure",
    # seat-belt and emissions-section items have no report category.
    "Anchorages does not use the standard seat belt mounting bolts and washers",
    "The strength or continuity of the load bearing structure within 30cm of any seat belt anchorage (a 'prescribed area') is significantly reduced or inadequately repaired",
    "Exhaust gas recirculation valve obviously defective",
    # wheel (not tyre) items, items not tested, and gauge/coupling indicators.
    "Condition tyre retaining ring not correctly fitted",
    "Headlamp aim not tested",
    "Brake performance not tested",
    "Coupling coupling indicator not working",
    "Low pressure warning gauge or indicator malfunctioning or defective",
    # wiring shared by two systems.
    "Electrical wiring connectors for braking disconnected",
    "Electrical wiring connectors for steering disconnected",
    # the phrase says where the defect was noticed, not what it is.
    "Pipes stretched (found during steering lock to lock check)",
]

_LOCATIONS = ("", "Nearside Front ", "Offside Rear ")
_REFS = ("", " (1.1.14 (a) (ii))", " (5.2.3 (e))")


class TestMapperRealDvsaTexts(unittest.TestCase):

    def test_real_texts_map_to_their_dvsa_section_with_prefix_and_reference(self):
        self.assertGreaterEqual(len(_REAL_POSITIVE), 30)
        for text, expected in _REAL_POSITIVE:
            for loc in _LOCATIONS:
                for ref in _REFS:
                    shown = f"{loc}{text}{ref}"
                    self.assertEqual(mot_history.map_defect_to_component(shown), expected, shown)

    def test_previously_wrong_or_categoryless_real_texts_are_unmapped(self):
        for text in _REAL_NEGATIVE:
            for loc in _LOCATIONS:
                for ref in _REFS:
                    shown = f"{loc}{text}{ref}"
                    self.assertIsNone(mot_history.map_defect_to_component(shown), shown)

    def test_wiring_naming_two_systems_is_unmapped_but_plain_electrical_is_lamps(self):
        self.assertEqual(mot_history.map_defect_to_component("Electrical wiring damaged"), "lamps")
        self.assertIsNone(mot_history.map_defect_to_component("Steering wiring excessively damaged"))


# ---------------------------------------------------------------------------
# Mileage analytics
# ---------------------------------------------------------------------------

class TestMileage(unittest.TestCase):

    def _analyse(self, tests):
        return mot_history.analyse_mileage(mot_history._dated_tests_newest_first(_history(tests)))

    def test_miles_only_two_year_span(self):
        latest, unit, avg, anomaly = self._analyse([
            _test("2026-03-01", 40000), _test("2025-03-01", 30000), _test("2024-03-01", 20000),
        ])
        self.assertEqual((latest, unit, anomaly), (40000, "mi", False))
        self.assertEqual(avg, 10007)  # 20,000 mi over 730 d / 365.25 = 1.9986 yr

    def test_span_under_one_year_gives_no_average(self):
        latest, _unit, avg, anomaly = self._analyse([_test("2026-03-01", 40000), _test("2025-06-01", 30000)])
        self.assertEqual(latest, 40000)
        self.assertIsNone(avg)
        self.assertFalse(anomaly)

    def test_km_miles_mix_is_converted_before_comparing(self):
        # 80,000 km = 49,710 mi: a later 50,500 mi reading is NOT a decrease.
        latest, unit, avg, anomaly = self._analyse([
            _test("2026-03-01", 50500, "mi"), _test("2024-03-01", 80000, "km"),
        ])
        self.assertEqual((latest, unit), (50500, "mi"))  # verbatim, not converted
        self.assertFalse(anomaly)
        self.assertEqual(avg, round((50500 - 80000 * 0.621371) / (730 / 365.25)))

    def test_latest_reading_is_verbatim_in_its_own_unit(self):
        latest, unit, _avg, _an = self._analyse([_test("2026-03-01", 90000, "km")])
        self.assertEqual((latest, unit), (90000, "km"))

    def test_decrease_beyond_tolerance_is_an_anomaly_and_blocks_average(self):
        latest, _u, avg, anomaly = self._analyse([
            _test("2026-03-01", 30000), _test("2025-03-01", 40000), _test("2024-03-01", 20000),
        ])
        self.assertEqual(latest, 30000)
        self.assertTrue(anomaly)
        self.assertIsNone(avg)

    def test_decrease_within_tolerance_is_not_an_anomaly(self):
        _l, _u, _a, anomaly = self._analyse([_test("2026-03-01", 40000 - 50), _test("2025-03-01", 40000)])
        self.assertFalse(anomaly)
        _l, _u, _a, anomaly = self._analyse([_test("2026-03-01", 40000 - 51), _test("2025-03-01", 40000)])
        self.assertTrue(anomaly)

    def test_unreadable_and_unitless_readings_are_ignored(self):
        latest, unit, avg, anomaly = self._analyse([
            _test("2026-03-01", None, "mi", result="FAILED"),        # no value (NO_ODOMETER/UNREADABLE)
            _test("2025-09-01", 99999, None),                         # unit absent
            _test("2025-03-01", 0, "mi"),                             # zero placeholder
            _test("2024-03-01", 30000, "mi"),
        ])
        self.assertEqual((latest, unit), (30000, "mi"))
        self.assertIsNone(avg)
        self.assertFalse(anomaly)

    def test_declared_non_read_result_type_is_ignored(self):
        _l, _u, _a, anomaly = self._analyse([
            _test("2026-03-01", 100, "mi", result_type="UNREADABLE"),
            _test("2025-03-01", 40000, "mi", result_type="READ"),
        ])
        self.assertFalse(anomaly)

    def test_same_day_retest_does_not_flag_or_distort(self):
        # Failed then retested same day, same reading; list is newest-first.
        latest, _u, avg, anomaly = self._analyse([
            _test("2026-03-01", 40000), _test("2026-03-01", 40000, result="FAILED"),
            _test("2025-03-01", 30000),
        ])
        self.assertEqual(latest, 40000)
        self.assertFalse(anomaly)
        self.assertEqual(avg, round(10000 / (365 / 365.25)))

    def test_no_readings_is_all_none(self):
        self.assertEqual(self._analyse([_test("2026-03-01", None)]), (None, None, None, False))
        self.assertEqual(self._analyse([]), (None, None, None, False))


# ---------------------------------------------------------------------------
# build_mot_history
# ---------------------------------------------------------------------------

class TestBuildMotHistory(unittest.TestCase):

    def test_empty_history_is_available_with_zero_tests(self):
        h = mot_history.build_mot_history(_history([]))
        self.assertEqual(h.model_dump(), {
            "available": True, "total_tests": 0, "passed": 0, "failed": 0,
            "latest_odometer": None, "latest_odometer_unit": None,
            "avg_annual_miles": None, "mileage_anomaly": False, "tests": [],
        })

    def test_counts_order_shape_and_no_identifiers(self):
        tests = [
            _test("2025-03-01", 30000, "mi", "PASSED", [_d("Brake pad(s) wearing thin"), _d("Light", "minor")],
                  expiry="2026-02-28"),
            _test("2024-03-01", 20000, "mi", "FAILED", [_d("Tyre worn", "major", True)]),
            _test("2026-03-01", 41000, "mi", "passed"),   # out of order input, lower-case result
            _test(None, 1, "mi"),                          # undated: excluded
        ]
        h = mot_history.build_mot_history(_history(tests))
        self.assertEqual((h.total_tests, h.passed, h.failed), (3, 2, 1))
        self.assertEqual([t.completed_date for t in h.tests], ["2026-03-01", "2025-03-01", "2024-03-01"])
        self.assertEqual(h.tests[0].result, "PASSED")
        self.assertEqual(h.tests[1].expiry_date, "2026-02-28")
        self.assertEqual([d.type for d in h.tests[1].defects], ["ADVISORY", "MINOR"])
        self.assertTrue(h.tests[2].defects[0].dangerous)
        self.assertEqual(h.latest_odometer, 41000)
        dumped = json.dumps(h.model_dump(mode="json"))
        self.assertNotIn("SECRETTESTNO1", dumped)
        self.assertNotIn(VRM, dumped)

    def test_cap_defect_length_and_junk_defects(self):
        tests = [_test("2026-03-01", 1000, defects=[
            _d("x" * 500), {"type": "ADVISORY"}, {"text": "no type"}, "junk", None, _d("  "),
        ])]
        h = mot_history.build_mot_history(_history(tests))
        self.assertEqual(len(h.tests[0].defects), 1)
        self.assertEqual(len(h.tests[0].defects[0].text), 300)

    def test_list_capped_at_40_but_counts_cover_all(self):
        base = datetime(2000, 1, 1)
        tests = [
            MOTTest(test_date=base + timedelta(days=400 * i), test_result="PASSED", expiry_date=None,
                    odometer_value=1000 + i, odometer_unit="mi", test_number="T", defects=[])
            for i in range(45)
        ]
        h = mot_history.build_mot_history(_history(tests))
        self.assertEqual(h.total_tests, 45)
        self.assertEqual(len(h.tests), 40)
        self.assertGreater(h.tests[0].completed_date, h.tests[-1].completed_date)

    def test_none_history(self):
        h = mot_history.build_mot_history(None)
        self.assertTrue(h.available)
        self.assertEqual(h.total_tests, 0)


# ---------------------------------------------------------------------------
# Component evidence
# ---------------------------------------------------------------------------

def _components():
    from report_service import _COMPONENT_FIELDS
    return ReportComponents(available=True, items=[
        ComponentRiskItem(key=k, label=l, risk=0.1) for k, l, _f in _COMPONENT_FIELDS
    ])


class TestComponentEvidence(unittest.TestCase):

    def test_typical_cost_matches_repair_costs_table_exactly(self):
        table = repair_costs.REPAIR_COSTS
        expect = {
            "brakes": "Brakes", "suspension": "Suspension", "tyres": "Tyres", "steering": "Steering",
            "visibility": "Visibility", "lamps": "Lamps_Reflectors_And_Electrical_Equipment",
            "body": "Body_Chassis_Structure",
        }
        for key, table_key in expect.items():
            self.assertEqual(
                mot_history.typical_cost_range(key),
                CostRange(min=table[table_key]["min"], max=table[table_key]["max"]),
            )
        self.assertIsNone(mot_history.typical_cost_range("nope"))

    def test_enrichment_with_history(self):
        hist = _history([
            _test("2026-03-01", 40000, defects=[
                _d("Nearside Front Brake pad(s) wearing thin"),
                _d("Brake disc worn", "ADVISORY"),
                _d("Oil leak"),
                _d("Rear tyre worn", "MINOR"),
            ]),
            _test("2025-03-01", 30000, "mi", "FAILED", [
                _d("Nearside Front Brake pad(s) wearing thin"),
                _d("Steering rack gaiter split", "MAJOR"),
                _d("Wiper blade damaged", "PRS"),
                _d("Suspension arm bush worn", "MINOR"),
            ]),
        ])
        out = mot_history.enrich_components(_components(), hist, with_history=True)
        by_key = {i.key: i for i in out.items}
        brakes = by_key["brakes"]
        # Recurring across the last two tests first.
        self.assertEqual(brakes.recent_advisories,
                         ["Nearside Front Brake pad(s) wearing thin", "Brake disc worn"])
        self.assertFalse(brakes.failed_before)
        self.assertTrue(by_key["steering"].failed_before)
        self.assertTrue(by_key["visibility"].failed_before)      # PRS counts as a failure
        self.assertFalse(by_key["suspension"].failed_before)     # MINOR does not
        self.assertEqual(by_key["tyres"].recent_advisories, [])  # MINOR is not an advisory
        self.assertEqual(by_key["body"].recent_advisories, [])
        self.assertEqual(brakes.typical_cost_gbp, mot_history.typical_cost_range("brakes"))
        self.assertEqual([i.risk for i in out.items], [0.1] * 7)  # ordering inputs untouched

    def test_advisories_capped_at_5_and_200_chars(self):
        advisories = [_d("Brake pad worn %d %s" % (i, "y" * 300)) for i in range(8)]
        out = mot_history.enrich_components(
            _components(), _history([_test("2026-03-01", 1000, defects=advisories)]), with_history=True)
        brakes = next(i for i in out.items if i.key == "brakes")
        self.assertEqual(len(brakes.recent_advisories), 5)
        self.assertTrue(all(len(a) <= 200 for a in brakes.recent_advisories))

    def test_without_history_costs_only_and_zero_tests_are_unknown(self):
        for hist, flag in ((None, False), (_history([]), True)):
            out = mot_history.enrich_components(_components(), hist, with_history=flag)
            for item in out.items:
                self.assertIsNotNone(item.typical_cost_gbp)
                self.assertIsNone(item.recent_advisories)
                self.assertIsNone(item.failed_before)

    def test_unavailable_components_pass_through(self):
        comps = ReportComponents(available=False)
        self.assertIs(mot_history.enrich_components(comps, _history([]), True), comps)


# ---------------------------------------------------------------------------
# Contract: validation, round trip, old-payload replay
# ---------------------------------------------------------------------------

class TestContract(unittest.TestCase):

    def test_old_persisted_2_0_payloads_still_replay(self):
        payloads = json.loads(PRE_WP4_PAYLOADS.read_text())
        self.assertEqual(set(payloads), {"comparison", "vehicle_prediction"})
        for name, payload in payloads.items():
            self.assertNotIn("mot_history", payload)
            self.assertNotIn("typical_cost_gbp", payload["components"]["items"][0])
            report = ReportResponse.model_validate(payload)
            self.assertEqual(report.contract_version, "2.0")
            self.assertIsNone(report.mot_history)
            self.assertTrue(all(i.typical_cost_gbp is None and i.recent_advisories is None
                                and i.failed_before is None for i in report.components.items))

    def test_round_trip_with_new_fields(self):
        payload = json.loads(PRE_WP4_PAYLOADS.read_text())["comparison"]
        hist = _history([_test("2026-03-01", 40000, defects=[_d("Brake pad worn")]),
                         _test("2024-03-01", 20000)])
        payload["mot_history"] = mot_history.build_mot_history(hist).model_dump(mode="json")
        payload["components"] = mot_history.enrich_components(
            ReportResponse.model_validate(payload).components, hist, True).model_dump(mode="json")
        report = ReportResponse.model_validate(payload)
        again = ReportResponse.model_validate(json.loads(json.dumps(report.model_dump(mode="json"))))
        self.assertEqual(report.model_dump(mode="json"), again.model_dump(mode="json"))
        self.assertEqual(report.contract_version, "2.0")

    def test_extra_keys_forbidden_on_new_models(self):
        with self.assertRaises(ValidationError):
            CostRange(min=1, max=2, extra=1)
        with self.assertRaises(ValidationError):
            MotHistory(available=True, total_tests=0, passed=0, failed=0, surprise=1)
        with self.assertRaises(ValidationError):
            ComponentRiskItem(key="brakes", label="Brakes", risk=0.1, surprise=1)

    def test_validators(self):
        with self.assertRaises(ValidationError):
            CostRange(min=10, max=5)
        with self.assertRaises(ValidationError):
            CostRange(min=-1, max=5)
        with self.assertRaises(ValidationError):
            MotHistory(available=True, total_tests=1, passed=1, failed=1)
        with self.assertRaises(ValidationError):
            MotHistory(available=True, total_tests=1, passed=0, failed=0, latest_odometer=5)
        with self.assertRaises(ValidationError):
            MotHistory(available=False, total_tests=1, passed=0, failed=0)
        with self.assertRaises(ValidationError):
            ComponentRiskItem(key="b", label="B", risk=0.1, recent_advisories=["a"] * 6)
        with self.assertRaises(ValidationError):
            ComponentRiskItem(key="b", label="B", risk=0.1, recent_advisories=["a" * 201])
        with self.assertRaises(ValidationError):
            MotHistory(available=True, total_tests=50, passed=0, failed=0, latest_odometer_unit="mi",
                       latest_odometer=1,
                       tests=[dict(completed_date="2026-01-01", result="PASSED")] * 41)


# ---------------------------------------------------------------------------
# Routes: population on both result kinds, demo/None, persistence, privacy
# ---------------------------------------------------------------------------

V55_PREDICTION = {
    "failure_risk": 0.31, "raw_probability": 0.29, "confidence_level": "Medium",
    "risk_components": {"brakes": 0.18, "suspension": 0.07, "tyres": 0.09, "steering": 0.02,
                        "visibility": 0.03, "lamps": 0.05, "body": 0.02},
}


def _route_history():
    return _history([
        _test("2025-03-01", 41000, defects=[_d("Nearside Front Brake pad(s) wearing thin")], expiry="2026-02-28"),
        _test("2024-03-01", 36000, result="FAILED", defects=[_d("Steering rack gaiter split", "MAJOR")]),
    ])


def _fake_client(history):
    fake = MagicMock()
    fake.is_configured = True
    fake.fetch_vehicle_history = AsyncMock(return_value=history)
    return fake


class RouteCase(unittest.TestCase):
    def setUp(self):
        app.state.limiter.reset()
        self.save = AsyncMock(return_value="row-id")
        patchers = [
            patch.dict(os.environ, {"PREDICTIONS_ENABLED": "true"}),
            patch("report_routes.get_dvsa_client", return_value=_fake_client(_route_history())),
            patch("prediction_service.model_v55.is_model_loaded", return_value=True),
            patch("prediction_service.model_v55.engineer_features_with_stats", return_value={"f": 1}),
            patch("prediction_service.model_v55.predict_risk", return_value=dict(V55_PREDICTION)),
            patch("report_routes.db.save_report", new=self.save),
        ]
        self.mocks = [p.start() for p in patchers]
        for p in patchers:
            self.addCleanup(p.stop)

    def _post(self):
        return client.post("/api/v2/reports", json={"registration": VRM})

    def _assert_populated(self, body):
        mh = body["mot_history"]
        self.assertTrue(mh["available"])
        self.assertEqual((mh["total_tests"], mh["passed"], mh["failed"]), (2, 1, 1))
        self.assertEqual(mh["tests"][0]["completed_date"], "2025-03-01")
        self.assertEqual(mh["tests"][0]["expiry_date"], "2026-02-28")
        self.assertEqual(mh["latest_odometer"], 41000)
        items = {i["key"]: i for i in body["components"]["items"]}
        self.assertEqual(items["brakes"]["recent_advisories"], ["Nearside Front Brake pad(s) wearing thin"])
        self.assertTrue(items["steering"]["failed_before"])
        self.assertEqual(items["brakes"]["typical_cost_gbp"],
                         {"min": repair_costs.REPAIR_COSTS["Brakes"]["min"],
                          "max": repair_costs.REPAIR_COSTS["Brakes"]["max"]})

    def test_vehicle_prediction_path(self):
        body = self._post().json()
        self.assertEqual(body["result_kind"], "vehicle_prediction")
        self._assert_populated(body)
        record = self.save.call_args[0][0]
        self.assertEqual(body, record["report_payload"])  # persisted byte-identically

    def test_comparison_path(self):
        from report_contract import (ConfidenceLevel, MatchScope, MileageSource, PredictionSource,
                                     ReportEvidence, ReportMileage, ReportMot, ReportRisk, ReportVehicle)
        import report_service
        assessment = report_service.Assessment(
            vehicle=ReportVehicle(make="FORD", model="FIESTA", year=2018),
            mot=ReportMot(), mileage=ReportMileage(effective_value=41000, source=MileageSource.OBSERVED_MOT),
            evidence=ReportEvidence(match_scope=MatchScope.EXACT_BAND, age_band="6-10", mileage_band="30k-60k",
                                    total_tests=500, total_failures=100),
            risk=ReportRisk(failure_risk=0.2, confidence=ConfidenceLevel.HIGH),
            components=_components(), repair_estimate=None,
            prediction_source=PredictionSource.SQLITE, note=None)
        with patch("prediction_service.model_v55.is_model_loaded", return_value=False), \
             patch("report_routes.report_service.build_assessment", new=AsyncMock(return_value=assessment)):
            body = self._post().json()
        self.assertEqual(body["result_kind"], "comparison")
        self._assert_populated(body)

    def test_get_replays_persisted_payload_with_mot_history(self):
        payload = self._post().json()
        row = {"report_payload": payload, "expires_at": datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(days=1),
               "pseudonymised_at": None}
        with patch("report_routes.db.get_report_by_token", new=AsyncMock(return_value=row)):
            got = client.get("/api/v2/reports/" + payload["report_token"])
        self.assertEqual(got.status_code, 200)
        self.assertEqual(got.json(), payload)

    def test_zero_tests_is_available_with_empty_list(self):
        with patch("report_routes.get_dvsa_client", return_value=_fake_client(_history([]))):
            body = self._post().json()
        mh = body["mot_history"]
        self.assertTrue(mh["available"])
        self.assertEqual((mh["total_tests"], mh["tests"]), (0, []))
        for item in body["components"].get("items") or []:
            self.assertIsNone(item["recent_advisories"])
            self.assertIsNone(item["failed_before"])

    def test_demo_data_has_no_mot_history_or_evidence(self):
        with patch("report_routes.get_dvsa_client", return_value=MagicMock(is_configured=False)):
            body = self._post().json()
        self.assertEqual(body["vehicle_data_source"], "demo")
        self.assertIsNone(body["mot_history"])
        for item in body["components"].get("items") or []:
            self.assertIsNone(item["recent_advisories"])
            self.assertIsNone(item["failed_before"])

    def _assert_history_enrichment_dropped(self, body):
        """The report is still served; history/evidence are absent, not partial."""
        self.assertIsNone(body["mot_history"])
        self.assertEqual(body["result_kind"], "vehicle_prediction")
        for item in body["components"]["items"]:
            self.assertIsNone(item["recent_advisories"])
            self.assertIsNone(item["failed_before"])
            self.assertIsNone(item["typical_cost_gbp"])

    def test_lone_surrogate_defect_text_does_not_turn_the_report_into_a_500(self):
        history = _history([
            _test("2025-03-01", 41000, defects=[_d("Brake pad worn \ud800 (lone surrogate)")]),
        ])
        with patch("report_routes.get_dvsa_client", return_value=_fake_client(history)), \
             self.assertLogs("report_routes", level="WARNING") as logs:
            resp = self._post()
        self.assertEqual(resp.status_code, 200, resp.text[:200])
        self.save.assert_called_once()
        self._assert_history_enrichment_dropped(resp.json())
        joined = "\n".join(logs.output)
        self.assertIn("mot_history_enrichment outcome=dropped", joined)
        self.assertNotIn(VRM, joined)
        self.assertNotIn("Brake pad", joined)

    def test_forced_enrichment_exception_keeps_the_report_and_logs_type_only(self):
        with patch("report_routes.mot_history.build_mot_history", side_effect=ValueError(f"boom {VRM} SECRETTEXT")), \
             self.assertLogs("report_routes", level="WARNING") as logs:
            resp = self._post()
        self.assertEqual(resp.status_code, 200, resp.text[:200])
        self._assert_history_enrichment_dropped(resp.json())
        joined = "\n".join(logs.output)
        self.assertIn("ValueError", joined)
        self.assertNotIn(VRM, joined)
        self.assertNotIn("SECRETTEXT", joined)

    def test_forced_enrich_components_exception_also_drops_history(self):
        with patch("report_routes.mot_history.enrich_components", side_effect=RuntimeError("x")), \
             self.assertLogs("report_routes", level="WARNING"):
            resp = self._post()
        self.assertEqual(resp.status_code, 200, resp.text[:200])
        self._assert_history_enrichment_dropped(resp.json())

    def test_privacy_no_new_identifiers_and_no_plate_in_logs(self):
        history = _route_history()
        history.mot_tests[0].test_number = "SECRETTESTNO1"
        with patch("report_routes.get_dvsa_client", return_value=_fake_client(history)), \
             self.assertLogs(level=logging.DEBUG) as logs:
            logging.getLogger("probe").debug("probe")
            body = self._post().json()
        blob = json.dumps({k: v for k, v in body.items() if k != "registration"})
        mh_blob = json.dumps(body["mot_history"]) + json.dumps(body["components"])
        self.assertNotIn("SECRETTESTNO1", blob)
        self.assertNotIn(VRM, mh_blob)
        self.assertNotIn(VRM, json.dumps(body["mot_history"]))
        self.assertEqual(set(body["mot_history"]),
                         {"available", "total_tests", "passed", "failed", "latest_odometer",
                          "latest_odometer_unit", "avg_annual_miles", "mileage_anomaly", "tests"})
        self.assertEqual(set(body["mot_history"]["tests"][0]),
                         {"completed_date", "result", "odometer_value", "odometer_unit",
                          "odometer_result_type", "expiry_date", "defects"})
        for line in logs.output:
            self.assertNotIn(VRM, line)
            self.assertNotIn("SECRETTESTNO1", line)


if __name__ == "__main__":
    unittest.main()
