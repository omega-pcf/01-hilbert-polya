"""CSL-JSON input validation — the gate on ``citation.csl.json``.

The bibliography is generated from ``citation.csl.json`` by citation-js, which
does not validate: a foreign work type or field degrades silently (a
``posted-content`` item becomes ``@unpublished`` and never fails the build).
``scripts/tasks/csl-validate.ts`` closes that hole against the vendored
official schema (``citation-style-language/schema`` v1.0.2).

The severity policy is part of the contract, so it is pinned here:

* ``enum`` and ``additionalProperties`` are **errors** — an invented type or a
  key CSL does not define;
* every other keyword is a **warning** — the item is still consumable;
* ``--strict`` promotes warnings to errors, which is how ``pnpm run csl:check``
  and the release ``before:init`` hook invoke it.

Each case runs the real CLI in a temporary directory, so the assertion is on
the message a human would read in CI, not on an internal function.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPT = REPO_ROOT / "scripts" / "tasks" / "csl-validate.ts"


def run_csl(tmp_path: Path, items: list[dict], *flags: str) -> subprocess.CompletedProcess:
    """Run ``csl-validate.ts`` on ``items`` and return the process result."""
    source = tmp_path / "citation.csl.json"
    source.write_text(json.dumps(items), encoding="utf-8")
    return subprocess.run(
        ["pnpm", "exec", "tsx", str(SCRIPT), *flags, str(source)],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        stdin=subprocess.DEVNULL,
        timeout=120,
    )


def output_of(result: subprocess.CompletedProcess) -> str:
    """Both streams: findings may be printed to either one."""
    return result.stdout + result.stderr


VALID_ITEM = {
    "id": "doe2026",
    "type": "article",
    "title": "A valid CSL item",
    "author": [{"family": "Doe", "given": "Jane"}],
    "issued": {"date-parts": [[2026]]},
    "page": "123-130",
}


def test_posted_content_fails_on_the_type_enum(tmp_path: Path) -> None:
    """A Crossref work type must fail, naming the item and the keyword."""
    item = dict(VALID_ITEM, type="posted-content")
    result = run_csl(tmp_path, [item])

    assert result.returncode != 0, output_of(result)
    report = output_of(result)
    assert "/0/type" in report
    assert "enum" in report
    assert "posted-content" in report


def test_foreign_field_fails_on_additional_properties(tmp_path: Path) -> None:
    """A JATS/Crossref field CSL does not define must fail the gate."""
    item = dict(VALID_ITEM, **{"article-number": "045007"})
    result = run_csl(tmp_path, [item])

    assert result.returncode != 0, output_of(result)
    report = output_of(result)
    assert "/0/article-number" in report
    assert "additionalProperties" in report


def test_valid_file_passes_even_under_strict(tmp_path: Path) -> None:
    """The 45-type vocabulary and a clean item must pass ``--strict``."""
    result = run_csl(tmp_path, [VALID_ITEM], "--strict")

    assert result.returncode == 0, output_of(result)
    assert "0 error(s), 0 warning(s)" in output_of(result)


def test_warning_passes_but_strict_promotes_it(tmp_path: Path) -> None:
    """A field of the wrong shape is tolerated until ``--strict``."""
    item = dict(VALID_ITEM, **{"publisher-place": ["Berkeley", "Los Angeles"]})

    tolerant = run_csl(tmp_path, [item])
    assert tolerant.returncode == 0, output_of(tolerant)
    assert "1 warning(s)" in output_of(tolerant)
    assert "/0/publisher-place" in output_of(tolerant)

    strict = run_csl(tmp_path, [item], "--strict")
    assert strict.returncode != 0, output_of(strict)
    assert "promoted by --strict" in output_of(strict)


def test_repository_csl_is_clean() -> None:
    """The shipped file must pass the same gate the build runs."""
    result = subprocess.run(
        ["pnpm", "run", "csl:check"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        stdin=subprocess.DEVNULL,
        timeout=180,
    )
    assert result.returncode == 0, output_of(result)
    assert "0 error(s), 0 warning(s)" in output_of(result)