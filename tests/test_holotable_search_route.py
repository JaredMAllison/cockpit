"""/api/holotable/search through a real cockpit server; only Marlin's HTTP fetches are stood in for."""
from tests.test_holotable_route import dead_marlin, get, server, status_of  # noqa: F401 (fixtures)


def test_search_finds_a_task_by_its_body(server):
    r = get(server + "/api/holotable/search?q=first")
    assert r["query"] == "first"
    assert [x["id"] for x in r["results"]] == ["Tasks/a"]
    assert r["results"][0]["where"] == "body"


def test_query_is_url_decoded_and_literal(server):
    # The fixture body holds "a+b & c": an encoded + must not become a space,
    # and an encoded & must not split the query.
    r = get(server + "/api/holotable/search?q=a%2Bb")
    assert r["query"] == "a+b"
    assert [x["id"] for x in r["results"]] == ["Tasks/a"]
    r = get(server + "/api/holotable/search?q=b%20%26%20c")
    assert r["query"] == "b & c"
    assert [x["id"] for x in r["results"]] == ["Tasks/a"]
    assert get(server + "/api/holotable/search?q=%5Bx%5D")["results"] == []


def test_missing_query_returns_no_results(server):
    assert get(server + "/api/holotable/search")["results"] == []


def test_marlin_unreachable_returns_empty_not_an_error(dead_marlin):
    assert status_of(dead_marlin + "/api/holotable/search?q=first") == 200
    assert get(dead_marlin + "/api/holotable/search?q=first")["results"] == []
