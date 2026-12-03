"""The printed keyword line and its declaration in package.json.

`package.json.metadata.keywordsPrinted` declares the exact body of
`\\keywords{...}` in `main.tex`; `package.json.keywords` is the catalog list
for `CITATION.cff` and `.zenodo.json`.  The two lists serve different
consumers and may legitimately differ (the catalog can be richer, the printed
line is manuscript).  What must never drift is the printed line against its
declaration: the comparison is verbatim after whitespace collapsing — no case
folding, no TeX unescaping — so any divergence fails loudly instead of being
papered over by a normalisation heuristic.
"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def keywords_body(tex: str) -> str:
    """The balanced-brace body of `\\keywords{...}`, whitespace-collapsed.

    Brace counting is required: sibling keyword lines carry inline math such
    as `$\\mathbb{F}_1$`, which a non-greedy regex would truncate at the
    first closing brace.
    """
    start = tex.index("\\keywords{") + len("\\keywords{")
    depth, i = 1, start
    while depth:
        if tex[i] == "{":
            depth += 1
        elif tex[i] == "}":
            depth -= 1
        i += 1
    return re.sub(r"\s+", " ", tex[start : i - 1]).strip()


def test_printed_keywords_match_their_package_json_declaration():
    pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    declared = pkg["metadata"]["keywordsPrinted"]
    printed = keywords_body((ROOT / "main.tex").read_text(encoding="utf-8"))
    assert printed == declared, (
        "main.tex \\keywords{...} drifted from package.json.metadata.keywordsPrinted; "
        "the declaration is the owner — update it (or the line) so both read the same"
    )


def test_the_catalog_keywords_are_declared_for_the_derived_metadata():
    pkg = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
    assert isinstance(pkg.get("keywords"), list) and pkg["keywords"], (
        "package.json.keywords feeds CITATION.cff and .zenodo.json; an absent "
        "catalog silently demotes CITATION.cff to owner of the keywords"
    )
