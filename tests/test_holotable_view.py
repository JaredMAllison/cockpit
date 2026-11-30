"""What the holotable reports as on screen: ids only, validated (invented data only)."""
from holotable.view import clean_view


def test_keeps_the_four_fields():
    v = clean_view({"reader": "Tasks/a b — c", "selected": "Tasks/x", "focus": "garden", "hero": "reader"})
    assert v == {"reader": "Tasks/a b — c", "selected": "Tasks/x", "focus": "garden", "hero": "reader"}


def test_missing_fields_are_null_and_extra_fields_dropped():
    assert clean_view({"hero": "battle", "secret": "x"}) == {"reader": None, "selected": None, "focus": None, "hero": "battle"}


def test_rejects_ids_that_leave_the_vault_or_carry_control_characters():
    for bad in ["../etc/passwd", "Tasks/../../x", "/etc/passwd", "Tasks/a\nb", "x" * 301]:
        assert clean_view({"reader": bad}) is None, bad
        assert clean_view({"selected": bad}) is None, bad


def test_rejects_non_strings_and_unknown_heroes():
    assert clean_view({"reader": 3}) is None
    assert clean_view({"hero": "panels"}) is None
    assert clean_view(["reader"]) is None
