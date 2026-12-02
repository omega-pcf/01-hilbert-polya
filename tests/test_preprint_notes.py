"""The preprint note of ``citation.csl.json`` is the release's version.

``scripts/tasks/preprint-notes.ts`` writes ``Preprint, version X`` into the
one record that *is* this repository's paper (its ``DOI`` equals
``package.json``'s concept DOI).  Three properties are part of the contract
and are pinned here:

* the note is a pure function of the previous note and the version, so a
  second run writes nothing (``f(f(x)) = f(x)``);
* the rest of the note survives — the clause is appended, never a replacement
  for a sentence that says which version/DOI was read;
* a sibling's record is never stamped with this repository's version.

Each case runs the real CLI in a temporary directory, as
``tests/test_csl_schema.py`` does, so the assertion is on the file a human
reads.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPT = REPO_ROOT / "scripts" / "tasks" / "preprint-notes.ts"

OWN_DOI = "10.5281/zenodo.19492791"


def run(root: Path, *flags: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["pnpm", "exec", "tsx", str(SCRIPT), *flags, str(root)],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        stdin=subprocess.DEVNULL,
        timeout=120,
    )


def write_case(root: Path, items: list[dict], version: str = "2.0.2") -> Path:
    (root / "citation.csl.json").write_text(json.dumps(items, indent=2) + "\n", encoding="utf-8")
    (root / "package.json").write_text(
        json.dumps({"version": version, "metadata": {"doi": OWN_DOI}}, indent=2) + "\n",
        encoding="utf-8",
    )
    return root / "citation.csl.json"


def note_of(source: Path, key: str) -> str | None:
    for item in json.loads(source.read_text(encoding="utf-8")):
        if item.get("id") == key:
            return item.get("note")
    raise AssertionError(f"{key} not in {source}")


def test_empty_note_becomes_the_clause(tmp_path: Path) -> None:
    source = write_case(tmp_path, [{"id": "gonzalez26oddzeta", "DOI": OWN_DOI, "type": "article"}])
    result = run(tmp_path)

    assert result.returncode == 0, result.stdout + result.stderr
    assert note_of(source, "gonzalez26oddzeta") == "Preprint, version 2.0.2"


def test_existing_prose_survives_and_closes_its_sentence(tmp_path: Path) -> None:
    source = write_case(
        tmp_path,
        [{"id": "gonzalez26oddzeta", "DOI": OWN_DOI, "type": "article", "note": "Concept DOI; this-version 10.5281/zenodo.19562532."}],
    )
    run(tmp_path)

    assert note_of(source, "gonzalez26oddzeta") == (
        "Concept DOI; this-version 10.5281/zenodo.19562532. Preprint, version 2.0.2"
    )


def test_a_second_run_writes_nothing(tmp_path: Path) -> None:
    source = write_case(
        tmp_path,
        [{"id": "gonzalez26oddzeta", "DOI": OWN_DOI, "type": "article", "note": "Concept DOI."}],
    )
    assert run(tmp_path).returncode == 0
    first = source.read_bytes()
    second_run = run(tmp_path)

    assert second_run.returncode == 0, second_run.stderr
    assert source.read_bytes() == first
    assert "already state version 2.0.2" in second_run.stdout


def test_the_version_follows_package_json(tmp_path: Path) -> None:
    source = write_case(
        tmp_path,
        [{"id": "gonzalez26oddzeta", "DOI": OWN_DOI, "type": "article", "note": "Preprint, version 1.9.9"}],
        version="3.1.4",
    )
    run(tmp_path)

    assert note_of(source, "gonzalez26oddzeta") == "Preprint, version 3.1.4"


def test_a_siblings_record_is_not_stamped(tmp_path: Path) -> None:
    source = write_case(
        tmp_path,
        [
            {"id": "gonzalez26oddzeta", "DOI": OWN_DOI, "type": "article"},
            {"id": "CW6", "DOI": "10.5281/zenodo.21343602", "type": "article", "note": "Preprint, version 1.3.0"},
            {"id": "unlisted", "DOI": OWN_DOI, "type": "article", "note": "not a self-citation key"},
        ],
    )
    run(tmp_path)

    assert note_of(source, "gonzalez26oddzeta") == "Preprint, version 2.0.2"
    # Another paper's preprint, another version: untouched.
    assert note_of(source, "CW6") == "Preprint, version 1.3.0"
    # The key list is the licence to edit, even at our own DOI.
    assert note_of(source, "unlisted") == "not a self-citation key"


def test_check_fails_when_stale_and_passes_when_fresh(tmp_path: Path) -> None:
    write_case(tmp_path, [{"id": "gonzalez26oddzeta", "DOI": OWN_DOI, "type": "article"}])

    stale = run(tmp_path, "--check")
    assert stale.returncode != 0, stale.stdout + stale.stderr
    assert "out of sync" in stale.stderr

    run(tmp_path)
    fresh = run(tmp_path, "--check")
    assert fresh.returncode == 0, fresh.stderr
    assert "up to date" in fresh.stdout


def test_a_malformed_version_is_refused(tmp_path: Path) -> None:
    write_case(tmp_path, [{"id": "gonzalez26oddzeta", "DOI": OWN_DOI, "type": "article"}], version="2.0.2-dev")

    result = run(tmp_path)
    assert result.returncode != 0
    assert "clean X.Y.Z" in result.stderr