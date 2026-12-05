"""Truthfulness and shared-report coverage for outbound email paths."""

import asyncio
import os
import sys
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from email_templates import (  # noqa: E402
    generate_lead_email,
    generate_mot_reminder_confirmation,
    generate_mot_reminder_28d,
    generate_report_email,
    normalise_fault_labels,
)
from main import app  # noqa: E402
from send_mot_reminders import get_due_reminders  # noqa: E402


client = TestClient(app)


def _all_copy(message: dict[str, str]) -> str:
    return "\n".join(message.values()).lower()


def _assert_comparison_truth(message: dict[str, str]) -> None:
    copy = _all_copy(message)
    assert "comparable" in copy
    for misleading in (
        "reliability score",
        "pass probability",
        "mot prediction",
        "predicted failure",
        "looks healthy",
        "no major concerns",
    ):
        assert misleading not in copy


def test_report_email_uses_one_comparable_rate_and_non_diagnostic_copy():
    message = generate_report_email(
        email="owner@example.com",
        registration="AB12CDE",
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=2018,
        failure_risk=0.27,
        match_scope="exact_band",
        common_faults=[{"component": "Brakes", "risk_level": "12%"}],
    )

    _assert_comparison_truth(message)
    assert "not a diagnosis" in _all_copy(message)


def test_garage_lead_email_does_not_present_the_rate_as_a_vehicle_diagnosis():
    message = generate_lead_email(
        garage_name="Example Garage",
        lead_name=None,
        lead_email="owner@example.com",
        lead_phone=None,
        lead_postcode="SW1A 1AA",
        distance_miles=2.0,
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=2018,
        failure_risk=0.27,
        match_scope="exact_band",
        top_risks=["brakes"],
        assignment_id="assignment-1",
        risk_percentages={"brakes": 0.12},
    )

    _assert_comparison_truth(message)
    assert "not a diagnosis" in _all_copy(message)


def test_28_day_reminder_keeps_the_saved_rate_non_diagnostic():
    message = generate_mot_reminder_28d(
        email="owner@example.com",
        registration="AB12CDE",
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=2018,
        mot_expiry_date="2026-08-08",
        failure_risk=0.27,
        match_scope="exact_band",
    )

    _assert_comparison_truth(message)
    assert "not a diagnosis" in _all_copy(message)


def test_reminder_confirmation_keeps_the_saved_rate_non_diagnostic():
    message = generate_mot_reminder_confirmation(
        email="owner@example.com",
        registration="AB12CDE",
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=2018,
        mot_expiry_date="2026-08-08",
        failure_risk=0.27,
        match_scope="exact_band",
    )

    _assert_comparison_truth(message)
    assert "not a diagnosis" in _all_copy(message)


def test_population_default_emails_call_the_number_a_dataset_wide_reference():
    message = generate_report_email(
        email="owner@example.com",
        registration="AB12CDE",
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=2018,
        failure_risk=0.28,
        match_scope="population_default",
        common_faults=[],
    )
    copy = _all_copy(message)
    assert "dataset-wide reference mot failure rate" in copy
    assert "comparable-vehicle mot failure rate" not in copy


def test_unknown_year_and_missing_rate_are_not_fabricated_in_garage_email():
    message = generate_lead_email(
        garage_name="Example Garage",
        lead_name=None,
        lead_email="owner@example.com",
        lead_phone=None,
        lead_postcode="SW1A 1AA",
        distance_miles=2.0,
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=None,
        failure_risk=None,
        top_risks=[],
        assignment_id="assignment-1",
    )
    copy = _all_copy(message)
    assert "0 ford" not in copy
    assert "none ford" not in copy
    assert "failure rate: 0%" not in copy
    assert "estimated job value" not in copy


def test_shared_report_can_be_emailed_without_a_postcode():
    with (
        patch("main.db.is_postgres_available", AsyncMock(return_value=True)),
        patch("main.db.save_report_email_lead", AsyncMock(return_value="lead-1")) as save_lead,
        patch("main.email_configured", return_value=False),
    ):
        response = client.post(
            "/api/email-report",
            json={
                "email": "owner@example.com",
                "registration": "AB12CDE",
                "failure_risk": 0.27,
                "common_faults": [],
            },
        )

    assert response.status_code == 200, response.text
    assert save_lead.await_args.args[0]["postcode"] is None


def test_shared_report_can_set_a_reminder_without_a_postcode():
    with (
        patch("main.db.is_postgres_available", AsyncMock(return_value=True)),
        patch(
            "main.db.save_mot_reminder",
            AsyncMock(return_value={"success": True, "already_subscribed": False}),
        ) as save_reminder,
        patch("main.email_configured", return_value=False),
    ):
        response = client.post(
            "/api/mot-reminder",
            json={
                "email": "owner@example.com",
                "registration": "AB12CDE",
                "failure_risk": 0.27,
            },
        )

    assert response.status_code == 200, response.text
    assert save_reminder.await_args.args[0]["postcode"] is None


def test_reminder_query_preserves_a_real_zero_percent_rate():
    class Connection:
        async def fetch(self, *_args):
            return [{
                "id": "lead-1",
                "email": "owner@example.com",
                "registration": "AB12CDE",
                "vehicle_make": "FORD",
                "vehicle_model": "FIESTA",
                "vehicle_year": 2018,
                "mot_expiry_date": None,
                "failure_risk": 0.0,
                "comparison_scope": "exact_band",
            }]

    class Acquire:
        async def __aenter__(self):
            return Connection()

        async def __aexit__(self, *_args):
            return False

    class Pool:
        def acquire(self):
            return Acquire()

    with patch("send_mot_reminders.db.get_pool", AsyncMock(return_value=Pool())):
        reminders = asyncio.run(get_due_reminders())

    assert reminders[0]["failure_risk"] == 0.0


# ---------------------------------------------------------------------------
# Prediction (match_scope='model_prediction') emails: prediction framing with
# a non-guarantee, and no borrowed comparison/cohort claims.
# ---------------------------------------------------------------------------

def _assert_prediction_truth(message: dict[str, str]) -> None:
    copy = _all_copy(message)
    assert "predict" in copy
    assert "not a guarantee" in copy
    for borrowed_claim in (
        "comparable",
        "comparison",
        "group rate",
        "dataset-wide",
    ):
        assert borrowed_claim not in copy, borrowed_claim
    for misleading in (
        "reliability score",
        "pass probability",
        "predicted failure risk",
        "looks healthy",
        "no major concerns",
    ):
        assert misleading not in copy, misleading


def test_report_email_prediction_uses_prediction_framing():
    message = generate_report_email(
        email="owner@example.com",
        registration="AB12CDE",
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=2018,
        failure_risk=0.31,
        match_scope="model_prediction",
        common_faults=[{"component": "Brakes", "risk_level": "18%"}],
        repair_cost_min=80,
        repair_cost_max=200,
    )
    copy = _all_copy(message)
    _assert_prediction_truth(message)
    assert "predicted chance of failing the next mot" in copy
    assert "inspection priorities" in copy
    assert "diagnos" in copy  # still explicitly not a diagnosis


def test_garage_lead_email_prediction_labels_inspection_priorities():
    message = generate_lead_email(
        garage_name="Example Garage",
        lead_name=None,
        lead_email="owner@example.com",
        lead_phone=None,
        lead_postcode="SW1A 1AA",
        distance_miles=2.0,
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=2018,
        failure_risk=0.31,
        match_scope="model_prediction",
        top_risks=["brakes", "tyres"],
        assignment_id="assignment-1",
        risk_percentages={"brakes": 0.18, "tyres": 0.09},
    )
    copy = _all_copy(message)
    _assert_prediction_truth(message)
    assert "inspection priorit" in copy
    assert "not a diagnosis" in copy


def test_reminder_emails_prediction_keep_prediction_label():
    for factory in (generate_mot_reminder_confirmation, generate_mot_reminder_28d):
        message = factory(
            email="owner@example.com",
            registration="AB12CDE",
            vehicle_make="FORD",
            vehicle_model="FIESTA",
            vehicle_year=2018,
            mot_expiry_date="2026-08-08",
            failure_risk=0.31,
            match_scope="model_prediction",
        )
        copy = _all_copy(message)
        assert "predicted chance of failing the next mot" in copy
        assert "not a guarantee" in copy
        assert "comparable" not in copy
        assert "group rate" not in copy
        assert "comparison report" not in copy


def test_comparison_emails_unchanged_by_prediction_support():
    message = generate_report_email(
        email="owner@example.com",
        registration="AB12CDE",
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=2018,
        failure_risk=0.27,
        match_scope="exact_band",
        common_faults=[{"component": "Brakes", "risk_level": "12%"}],
    )
    copy = _all_copy(message)
    assert "comparable-vehicle mot failure rate" in copy
    assert "predict" not in copy


# --- R4: no per-component percentage in any email or stored lead ------------

def test_report_email_renders_rank_labels_for_component_rows():
    message = generate_report_email(
        email="owner@example.com",
        registration="AB12CDE",
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=2018,
        failure_risk=0.31,
        match_scope="model_prediction",
        common_faults=[
            {"component": "Brakes", "risk_level": "Top priority"},
            {"component": "Tyres", "risk_level": "Worth checking"},
        ],
    )
    text = message["text"]
    assert "Brakes: Top priority" in text
    assert "Tyres: Worth checking" in text
    assert "priority priority" not in text.lower()
    assert "Top priority" in message["html"]
    assert "Worth checking" in message["html"]


def test_report_email_replaces_a_legacy_percentage_with_the_rank_label():
    message = generate_report_email(
        email="owner@example.com",
        registration="AB12CDE",
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=2018,
        failure_risk=0.31,
        match_scope="model_prediction",
        common_faults=[
            {"component": "Brakes", "risk_level": "18%"},
            {"component": "Tyres", "risk_level": "9%"},
        ],
    )
    assert "18%" not in message["text"] and "18%" not in message["html"]
    assert "9%" not in message["text"] and "9%" not in message["html"]
    assert "Brakes: Top priority" in message["text"]
    assert "Tyres: Worth checking" in message["text"]


def test_legacy_percentages_are_ranked_by_value_not_by_category_order():
    # An old cached frontend sends components in fixed category order.
    faults = [
        {"component": "Brakes", "risk_level": "5%"},
        {"component": "Suspension", "risk_level": "18%"},
        {"component": "Tyres", "risk_level": "18%"},
        {"component": "Steering", "risk_level": "9%"},
    ]
    cleaned = normalise_fault_labels(faults, "model_prediction")
    assert [f["component"] for f in cleaned] == ["Suspension", "Tyres", "Steering", "Brakes"]  # stable ties
    assert cleaned[0]["risk_level"] == "Top priority"
    assert all(f["risk_level"] == "Worth checking" for f in cleaned[1:])
    assert all(set(f) == {"component", "risk_level"} for f in cleaned)

    message = generate_report_email(
        email="owner@example.com", registration="AB12CDE", vehicle_make="FORD", vehicle_model="FIESTA",
        vehicle_year=2018, failure_risk=0.31, match_scope="model_prediction", common_faults=faults,
    )
    assert "Brakes: Top priority" not in message["text"]
    assert "Suspension: Top priority" in message["text"]
    assert "18%" not in message["text"] and "18%" not in message["html"]


def test_rank_labels_without_percentages_keep_their_given_order():
    faults = [
        {"component": "Brakes", "risk_level": "Worth checking"},
        {"component": "Tyres", "risk_level": "Top priority"},
    ]
    assert normalise_fault_labels(faults, "model_prediction") == faults


def test_comparison_email_uses_comparison_labels():
    message = generate_report_email(
        email="owner@example.com",
        registration="AB12CDE",
        vehicle_make="FORD",
        vehicle_model="FIESTA",
        vehicle_year=2018,
        failure_risk=0.27,
        match_scope="exact_band",
        common_faults=[{"component": "Brakes", "risk_level": "12%"}],
    )
    assert "Brakes: Most common pattern" in message["text"]


def test_email_report_endpoint_stores_labels_not_percentages():
    with (
        patch("main.db.is_postgres_available", AsyncMock(return_value=True)),
        patch("main.db.save_report_email_lead", AsyncMock(return_value="lead-1")) as save_lead,
        patch("main.email_configured", return_value=False),
    ):
        response = client.post(
            "/api/email-report",
            json={
                "email": "owner@example.com",
                "registration": "AB12CDE",
                "failure_risk": 0.27,
                "match_scope": "model_prediction",
                "common_faults": [
                    {"component": "Brakes", "risk_level": "Top priority"},
                    {"component": "Tyres", "risk_level": "9%"},
                ],
            },
        )

    assert response.status_code == 200, response.text
    stored = save_lead.await_args.args[0]["common_faults"]
    assert stored == [
        {"component": "Brakes", "risk_level": "Top priority"},
        {"component": "Tyres", "risk_level": "Worth checking"},
    ]
