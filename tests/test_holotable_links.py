from holotable.links import build_link_index, extract_links, load_notes


def test_alias_and_heading_are_stripped():
    assert extract_links("[[Projects/lmf|LMF]] and [[note#Part]]") == ["Projects/lmf", "note"]


def test_embeds_and_fenced_links_are_excluded():
    text = "![[img.png]]\n```\n[[code]]\n```\n[[real]]"
    assert extract_links(text) == ["real"]


def test_duplicates_collapse_in_order():
    assert extract_links("[[a]] [[b]] [[a]]") == ["a", "b"]


def test_index_resolves_by_stem_and_builds_backlinks():
    index = build_link_index({"Tasks/a": "[[b]]", "Projects/b": "x"})
    assert index["Tasks/a"]["out"] == ["Projects/b"]
    assert index["Projects/b"]["in"] == ["Tasks/a"]


def test_index_resolves_exact_path_and_is_case_insensitive_on_stem():
    index = build_link_index({"Tasks/a": "[[Projects/b]] [[B]]", "Projects/b": ""})
    assert index["Tasks/a"]["out"] == ["Projects/b"]


def test_unresolved_target_is_marked_not_crashing():
    index = build_link_index({"Tasks/a": "[[ghost]]"})
    assert index["Tasks/a"]["out"] == ["?ghost"]


def test_ambiguous_stem_is_unresolved():
    index = build_link_index({"Tasks/a": "[[b]]", "Projects/b": "", "Notes/b": ""})
    assert index["Tasks/a"]["out"] == ["?b"]


def test_load_notes_skips_backup_and_dot_folders(tmp_path):
    (tmp_path / "_backup").mkdir()
    (tmp_path / "_backup" / "x.md").write_text("old")
    (tmp_path / ".obsidian").mkdir()
    (tmp_path / ".obsidian" / "z.md").write_text("cfg")
    (tmp_path / "Tasks").mkdir()
    (tmp_path / "Tasks" / "y.md").write_text("[[a]]")
    assert load_notes(tmp_path) == {"Tasks/y": "[[a]]"}
