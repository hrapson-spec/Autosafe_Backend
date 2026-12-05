"""The synthetic /app/example report is served with a noindex header."""
import pytest
from fastapi.testclient import TestClient

from main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


@pytest.mark.parametrize("path", ["/app/example", "/app/example/", "/app/Example"])
def test_example_report_shell_is_noindex(client, path):
    response = client.get(path)
    assert response.status_code == 200
    assert response.headers.get("X-Robots-Tag") == "noindex"


@pytest.mark.parametrize("path", ["/", "/app", "/app/examples"])
def test_other_app_paths_are_not_marked_noindex_by_the_example_rule(client, path):
    response = client.get(path)
    assert "X-Robots-Tag" not in response.headers or path.startswith("/app/report")
