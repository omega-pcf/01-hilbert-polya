"""``generate:claims`` — this repository's own claims, schema ``omega-pcf/claims@1``.

SPEC-002 §7 (the registry-first swimlane): every repo owns its claims and
emits them; the ledger consumes REGISTRIES, never sibling prose.  This task
serialises what THIS repository's sources already say — it parses the
manuscript ``main.tex`` following ``\\input`` (skipping ``build/``) under
SPEC-001 §2's counting rules:

* a **statement node** is an environment of ``definition, lemma,
  proposition, theorem, corollary, conjecture, imported, assumption`` or
  their Spanish names ``definicion, lema, proposicion, teorema,
  corolario, conjetura, importado, supuesto`` (case-INSENSITIVE) carrying
  at least one ``\\label`` directly inside it —
  COUNT ENVS, not labels; a label inside a nested equation belongs to the
  statement and creates no node;
* an **equation node** is a ``\\label`` inside ``equation, align, gather,
  eqnarray, multline`` whose stack holds NO statement environment — COUNT
  LABELS (one env may carry two);
* comments are stripped with ``(?<!\\\\)%`` and the walk is a nesting-aware
  scanner, never a line-regex.

``estado`` translates the mark the manuscript itself carries
(``\\tierP…``/``\\tier{X}``/``\\witness{X}`` → ``traducido`` via SPEC-001 §8's
table, the raw mark kept in ``marca_original``, its file/line in ``attest``)
and is never deduced: no mark → ``sin_declarar``.  This repository is
tag-free (WD-17), so the declared overlay ``claims.declared.json`` is read
for the nodes the manuscript does not mark: a mark, where present, still
wins; otherwise the overlay's ``estados`` entry gives ``traducido``, its
own line in the overlay is the ``attest``, and — for ``lean`` entries —
``evidencia`` fills ``capa_E.lean_propio`` (a declaration of the overlay,
never something the extractor deduces).  No entry either → ``sin_declarar``.
``capa_E.lean_nombrado`` collects the Lean names the statement prints
(``\\LeanInline{…}``, ``\\witness[ids]``).  ``counts`` is computed in the
same pass, never copied.

Output: ``claims.json`` at the repository root (this repo carries no
``data/``), written with sorted keys, fixed UTF-8 and no timestamps — two
runs over an unchanged tree are byte-identical.  The registry ``id`` is
``<repository>:<etiqueta>``; the ledger's artifact id is
``W<n>:<etiqueta>`` (SPEC-002 §3: registry id ≠ artifact id).  No
``facetas`` field: this repository declares none — the classification
owner is the author (INSTR §6/§11).

Run: ``pnpm run generate:claims``.  The contract test
``tests/test_claims.py`` asserts schema validity, id stability across
double runs, ``counts`` == a fresh recount of the sources, and byte
identity of two runs.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
ROOT = "main.tex"
OUT_PATH = REPO / "claims.json"
DECLARED_REL = "claims.declared.json"
DECLARED_PATH = REPO / DECLARED_REL
PACKAGE_PATH = REPO / "package.json"
SCHEMA = "omega-pcf/claims@1"
GENERATOR = "scripts/generate/claims.py"
GENERATOR_VERSION = "1.1.0"

STMT = frozenset({"definition", "lemma", "proposition", "theorem", "corollary",
                  "conjecture", "imported", "assumption", "definicion", "lema",
                  "proposicion", "teorema", "corolario", "conjetura",
                  "importado", "supuesto"})
EQ = frozenset({"equation", "align", "gather", "eqnarray", "multline"})

# The delivered vocabulary of the ledger's graphs (INSTR §4), so a registry
# node needs no translation on the consuming side.
TIPO = {"definition": "definicion", "lemma": "lema", "proposition": "proposicion",
        "theorem": "teorema", "corollary": "corolario", "conjecture": "conjetura",
        "assumption": "supuesto", "imported": "importado", "equation": "ecuacion",
        "definicion": "definicion", "lema": "lema", "proposicion": "proposicion",
        "teorema": "teorema", "corolario": "corolario", "conjetura": "conjetura",
        "importado": "importado", "supuesto": "supuesto"}

# SPEC-001 §8: the mark is translated, never deduced; marca_original kept.
MARK_MAP = {"P": "lean", "P*": "lean", "N": "numerico", "Nc": "numerico",
            "T": "literatura", "C": "abierto", "O": "abierto"}
TIER_MACROS = {"tierP": "P", "tierPnew": "P*", "tierC": "C", "tierN": "N",
               "tierNc": "Nc", "tierO": "O", "tierT": "T"}

# SPEC-001 §8's states — the same vocabulary the ledger's counts tally.
STATES = ("abierto", "lean", "literatura", "numerico", "sin_declarar")

TIER_RE = re.compile(r"\\(tierPnew|tierNc|tierP|tierC|tierN|tierO|tierT)(?![a-zA-Z])")
TIER_BARE_RE = re.compile(r"\\tier\{([^{}]*)\}")
WITNESS_RE = re.compile(r"\\witness(?:\[[^\]]*\])?\{([^{}]*)\}")
WITNESS_IDS_RE = re.compile(r"\\witness\[([^\]]*)\]")
LEAN_RE = re.compile(r"\\(?:LeanInline|LeanStar|LeanCW|LeanTally|Lean|lean)\{([^{}]*)\}")
TESTREF_RE = re.compile(r"\\testref\{([^{}]*)\}")
NEWLABEL_RE = re.compile(r"\\newlabel\{([^{}]+)\}\{\{([^{}]*)\}\{([^{}]*)\}")
TOKEN_RE = re.compile(r"\\(begin|end|input|label)\{([^{}]*)\}")
COMMENT_RE = re.compile(r"(?<!\\)%[^\n]*")


def sha256_file(path: Path) -> str:
    """sha256 of the bytes on disk (chunked; no text decoding)."""
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 16), b""):
            digest.update(block)
    return digest.hexdigest()


def payload(doc: dict) -> str:
    """The exact serialization written to ``claims.json`` (sorted, UTF-8)."""
    return json.dumps(doc, ensure_ascii=False, indent=1, sort_keys=True) + "\n"


def repository_name() -> str:
    """This repository's identity, from its own ``package.json`` (never typed)."""
    url = json.loads(PACKAGE_PATH.read_text(encoding="utf-8"))["repository"]["url"]
    return url.rstrip("/").removesuffix(".git").rsplit("/", 1)[-1]


class _File:
    """Comment-stripped text of one manuscript file with line offsets."""

    __slots__ = ("rel", "text", "starts")

    def __init__(self, rel: str, text: str):
        self.rel = rel
        self.text = text
        self.starts = []
        pos = 0
        for line in text.split("\n"):
            self.starts.append(pos)
            pos += len(line) + 1


class Walker:
    """The manuscript tree of THIS checkout, walked from ``ROOT``.

    Reads only files this repository owns (its own working tree — the
    sibling rule «never read another repo's working tree» binds the
    consumer, not the owner).  ``inputs`` records every file actually read,
    path → sha256, for the header.
    """

    def __init__(self):
        self.files: dict[str, _File] = {}
        self.inputs: dict[str, str] = {}
        self.visited: set[str] = set()
        self.stack: list[dict] = []
        self.nodes: list[dict] = []
        self.sin_etiqueta: list[dict] = []
        self.counter = [0]

    # ------------------------------------------------------------- reading
    def load(self, rel: str) -> _File | None:
        if rel in self.files:
            return self.files[rel]
        path = REPO / rel
        if not path.is_file():
            return None
        self.inputs[rel] = sha256_file(path)
        handle = _File(rel, COMMENT_RE.sub("", path.read_text(encoding="utf-8")))
        self.files[rel] = handle
        return handle

    def resolve(self, cur: str, target: str) -> str | None:
        """Map an ``\\input`` target to a tree path; None for ``build/`` or missing."""
        target = target.strip()
        if not target:
            return None
        parts = [p for p in target.replace("\\", "/").split("/") if p not in ("", ".")]
        if not parts or parts[0] == "build":
            return None                       # build/ is never followed (SPEC-001 §2)
        base = Path(*parts)
        names = [str(base) if base.suffix == ".tex" else str(base) + ".tex", str(base)]
        curdir = Path(cur).parent
        names += [str(curdir / n) for n in list(names)]
        for name in names:
            norm = os.path.normpath(name).replace(os.sep, "/")
            if (REPO / norm).is_file():
                return norm
        return None

    # ------------------------------------------------------------- scanning
    def owner(self) -> dict | None:
        """Nearest enclosing statement frame, if any."""
        for frame in reversed(self.stack):
            if frame["env"] in STMT:
                return frame
        return None

    def close(self, frame: dict) -> None:
        env, labels = frame["env"], frame["labels"]
        loc = {"archivo": frame["archivo"],
               "lineas": [frame["start_line"], frame["end_line"]]}
        if env in STMT:
            if labels:
                self.nodes.append({"kind": "stmt", "env": env,
                                   "etiqueta": frame["own"] or labels[0][0],
                                   "localizacion": loc, "body": frame["body"],
                                   "key": (frame["seq"], 0)})
            else:
                self.sin_etiqueta.append({"env": frame["raw"], "localizacion": loc})
        elif env in EQ:
            owner = self.owner()
            if owner is not None:
                owner["labels"].extend(labels)     # belongs to the statement
            else:
                for idx, (etiqueta, archivo, linea) in enumerate(labels):
                    self.nodes.append({"kind": "eq", "env": env,
                                       "etiqueta": etiqueta, "localizacion": loc,
                                       "body": frame["body"],
                                       "key": (frame["seq"], idx),
                                       "label_linea": linea,
                                       "label_archivo": archivo})
        else:
            owner = self.owner()
            if labels and owner is not None:
                owner["labels"].extend(labels)   # proof/enumerate inside it

    def walk(self, rel: str) -> None:
        handle = self.load(rel)
        if handle is None or rel in self.visited:
            return
        self.visited.add(rel)
        for line_no, line in enumerate(handle.text.split("\n"), 1):
            for frame in self.stack:                # open at line start
                frame["body"].append((rel, line_no, line))
            for match in TOKEN_RE.finditer(line):
                kind, name = match.group(1), match.group(2)
                if kind == "input":
                    target = self.resolve(rel, name)
                    if target:
                        self.walk(target)
                elif kind == "label":
                    if self.stack:
                        self.stack[-1]["labels"].append((name, rel, line_no))
                        if (self.stack[-1]["archivo"] == rel
                                and self.stack[-1]["start_line"] == line_no):
                            self.stack[-1]["own"] = name   # label on the \\begin line
                elif kind == "begin":
                    self.stack.append({"env": name.lower(), "raw": name,
                                       "labels": [], "own": None, "archivo": rel,
                                       "start_line": line_no, "end_line": line_no,
                                       "body": [(rel, line_no, line)],
                                       "seq": self.counter[0]})
                    self.counter[0] += 1
                else:                                  # end
                    index = None
                    for pos in range(len(self.stack) - 1, -1, -1):
                        if self.stack[pos]["env"] == name.lower():
                            index = pos
                            break
                    if index is None:
                        continue                       # stray \end
                    while len(self.stack) > index:
                        frame = self.stack.pop()
                        if frame["env"] == name.lower():
                            frame["end_line"] = line_no
                            self.close(frame)

    def run(self) -> None:
        self.walk(ROOT)
        if self.stack:                                 # unclosed at EOF: malformed
            raise SystemExit("%s: %d env(s) sin cerrar al fin del archivo"
                             % (ROOT, len(self.stack)))


# --------------------------------------------------------------- the marks
def find_mark(body: list) -> dict | None:
    """First class mark inside the node's own text (never deduced).

    Returns ``{marca, archivo, linea}`` — the family macros this manuscript
    actually carries (old ``\\tierP…`` tiers, bare ``\\tier{X}``,
    ``\\witness{X}``).
    """
    for archivo, line_no, line in body:
        found = []
        for match in TIER_RE.finditer(line):
            found.append((match.start(), TIER_MACROS[match.group(1)]))
        for match in TIER_BARE_RE.finditer(line):
            found.append((match.start(), match.group(1).strip()))
        for match in WITNESS_RE.finditer(line):
            found.append((match.start(), match.group(1).strip()))
        if found:
            found.sort()
            return {"marca": found[0][1], "archivo": archivo, "linea": line_no}
    return None


def lean_names(body: list) -> list:
    """``capa_E.lean_nombrado``: Lean names from ``\\LeanInline{…}`` and
    ``\\witness[ids]``.  ``lean_propio`` stays empty: whether a name is THIS
    repository's own declaration is a certificate claim (SPEC-002 §2 certs),
    never something the extractor may deduce from printed text."""
    names = set()
    for _, _, line in body:
        for match in LEAN_RE.finditer(line):
            names.add(match.group(1))
        for match in WITNESS_IDS_RE.finditer(line):
            names.add(match.group(1))
    out = set()
    for blob in names:
        for part in blob.split(","):
            part = part.strip()
            wrap = TESTREF_RE.match(part)
            if wrap:
                part = wrap.group(1)
            part = part.replace("\\_", "_").strip()
            if part:
                out.add(part)
    return sorted(out)


def extracto(body: list) -> str:
    """First ≤200 chars of the node's body — evidence only (SPEC-001 §3)."""
    text = " ".join(" ".join(line.split()) for _, _, line in body).strip()
    text = re.sub(r"^\\begin\{[^{}]*\}", "", text)
    text = re.sub(r"^\[[^\]]*\]", "", text)
    text = re.sub(r"^\\label\{[^{}]*\}", "", text)
    text = re.sub(r"\\end\{[^{}]*\}$", "", text)
    return " ".join(text.split())[:200]


def aux_pages() -> dict:
    """``{etiqueta: (pagina, aux)}`` from this repository's own ``.aux`` files.

    Page numbers come from a committed/working ``\\newlabel`` — never
    regex'd from a PDF (SPEC-001 §3).  A repository with no ``.aux`` next
    to its root simply carries no page data: ``pagina_fuente`` stays
    ``sin fuente``.
    """
    pages: dict = {}
    for aux in sorted(REPO.glob("*.aux")):
        rel = str(aux.relative_to(REPO))
        text = COMMENT_RE.sub("", aux.read_text(encoding="utf-8"))
        for match in NEWLABEL_RE.finditer(text):
            pages.setdefault(match.group(1), (match.group(2), rel))
    return pages


def load_declared() -> tuple[dict, dict]:
    """The declared overlay (``claims.declared.json``): entries and line index.

    Returns ``(entries, lines)`` — the overlay's ``estados`` map keyed by
    node id, and the line of each id in the overlay text (the attest).  A
    repository without the file returns two empty dicts: every unmarked node
    stays ``sin_declarar``.
    """
    if not DECLARED_PATH.exists():
        return {}, {}
    text = DECLARED_PATH.read_text(encoding="utf-8")
    entries = json.loads(text).get("estados", {})
    lines = {}
    for line_no, line in enumerate(text.splitlines(), 1):
        for node_id in entries:
            if node_id not in lines and ('"%s"' % node_id) in line:
                lines[node_id] = line_no
    missing = [node_id for node_id in entries if node_id not in lines]
    if missing:
        raise SystemExit("%s: %d id(s) without a line in the text: %s"
                         % (DECLARED_REL, len(missing), missing[:3]))
    return entries, lines


# ----------------------------------------------------------------- records
def build_record(repository: str, node: dict, pages: dict,
                 declared: dict | None = None, declared_lines: dict | None = None) -> dict:
    """One ``omega-pcf/claims@1`` node record (SPEC-001 §3 shape)."""
    etiqueta = node["etiqueta"]
    node_id = "%s:%s" % (repository, etiqueta)
    mark = find_mark(node["body"])
    lean_propio: list = []
    if mark:
        estado = {"attest": {"archivo": mark["archivo"], "linea": mark["linea"]},
                  "marca_original": mark["marca"],
                  "traducido": MARK_MAP.get(mark["marca"], mark["marca"])}
    elif declared and node_id in declared:
        entry = declared[node_id]
        translated = entry.get("estado", "sin_declarar")
        if translated not in STATES:
            raise SystemExit("%s: %s: estado %r fuera de %s"
                             % (DECLARED_REL, node_id, translated, STATES))
        estado = {"attest": {"archivo": DECLARED_REL, "linea": (declared_lines or {})[node_id]},
                  "marca_original": None,
                  "traducido": translated}
        if translated == "lean":
            lean_propio = sorted(entry.get("evidencia", []))
    else:
        estado = {"attest": None, "marca_original": None,
                  "traducido": "sin_declarar"}
    page = pages.get(etiqueta)
    if page:
        pagina = int(page[0]) if page[0].isdigit() else None
        pagina_fuente = page[1]
    else:
        pagina, pagina_fuente = None, "sin fuente"
    tipo = "ecuacion" if node["kind"] == "eq" else TIPO[node["env"]]
    return {"capa_E": {"lean_propio": lean_propio, "lean_nombrado": lean_names(node["body"])},
            "estado": estado,
            "etiqueta": etiqueta,
            "extracto": extracto(node["body"]),
            "id": "%s:%s" % (repository, etiqueta),
            "localizacion": node["localizacion"],
            "pagina": pagina,
            "pagina_fuente": pagina_fuente,
            "titulo": None,
            "tipo_de_nodo": tipo}


def build() -> dict:
    """The ``claims.json`` document — computed from the sources, writes nothing."""
    walker = Walker()
    walker.run()
    pages = aux_pages()
    repository = repository_name()
    declared, declared_lines = load_declared()
    nodes = [build_record(repository, node, pages, declared, declared_lines)
             for node in sorted(walker.nodes, key=lambda item: item["key"])]
    inputs = dict(walker.inputs)
    inputs["package.json"] = sha256_file(PACKAGE_PATH)   # read for the repository name
    if declared:
        inputs[DECLARED_REL] = sha256_file(DECLARED_PATH)  # the declared overlay, when present

    equations = sum(1 for node in nodes if node["tipo_de_nodo"] == "ecuacion")
    imported = sum(1 for node in nodes if node["tipo_de_nodo"] == "importado")
    statements = len(nodes) - equations
    per_state = {state: 0 for state in STATES}
    for node in nodes:
        per_state[node["estado"]["traducido"]] += 1
    counts = {"equations": equations,
              "imported": imported,
              "nodes": len(nodes),
              "own": statements - imported,
              "per_state": per_state,
              "sin_declarar": per_state["sin_declarar"],
              "sin_etiqueta": len(walker.sin_etiqueta),
              "statements": statements}
    return {"counts": counts,
            "header": {"generated_by": "%s@%s" % (GENERATOR, GENERATOR_VERSION),
                       "inputs": inputs,
                       "schema": SCHEMA},
            "nodes": nodes,
            "repository": repository,
            "root": ROOT,
            "sin_etiqueta": walker.sin_etiqueta}


def main(argv=None) -> int:
    """Write ``claims.json`` (the only file this task writes)."""
    doc = build()
    OUT_PATH.write_text(payload(doc), encoding="utf-8", newline="\n")
    counts = doc["counts"]
    print("claims: schema %s, %d inputs, %d nodes (%d statements, %d equations), "
          "%d sin_etiqueta"
          % (doc["header"]["schema"], len(doc["header"]["inputs"]),
             counts["nodes"], counts["statements"], counts["equations"],
             counts["sin_etiqueta"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
