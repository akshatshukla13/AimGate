"""Sanity-check data/<subject>/questions.json against itself and the PDF's key links.

    python tools/validate.py compiler-design
"""
import collections
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent / "data" / sys.argv[1]
doc = json.loads((root / "questions.json").read_text("utf-8"))
qs = doc["questions"]
errors, notes = [], []


def err(q, msg):
    errors.append(f"{q['id']}: {msg}")


if len(qs) != doc["declared_count"]:
    errors.append(f"{len(qs)} questions, chapter declares {doc['declared_count']}")
for name in ("id", "url"):
    for v, n in collections.Counter(q[name] for q in qs).items():
        if n > 1:
            errors.append(f"duplicate {name} {v}")
for q in qs:
    labels = [o["label"] for o in q["options"]]
    if not q["question"].strip():
        err(q, "empty question")
    if not q["answer_raw"]:
        err(q, "no entry in answer key")
    if q["answer_url"] and int(re.search(r"\.in/(\d+)", q["answer_url"]).group(1)) != q["go_id"]:
        err(q, f"answer key links to another question: {q['answer_url']}")
    if labels != sorted(labels):
        err(q, f"options out of order {labels}")
    for o in q["options"]:
        if not o["text"].strip():
            err(q, f"option {o['label']} empty")
    if q["type"] in ("mcq", "msq"):
        for x in q["answer"] if isinstance(q["answer"], list) else []:
            if x not in labels and not q["options_in_image"]:
                err(q, f"answer {x} not among options {labels}")
    blob = json.dumps(q, ensure_ascii=False)
    if "⟦" in blob:
        err(q, "unlabelled glyph")
    if "\ufffd" in blob:
        err(q, "undecodable character")
    if not q.get("corrected") and (q["exam"]["year"] is None or q["exam"]["question"] is None):
        err(q, f"title not parsed: {q['title']}")
    for f in [q["question_image"]] + [i["file"] for i in q["images"]]:
        if not (root / f).is_file():
            err(q, f"missing file {f}")
    for part in [q["question"]] + [o["text"] for o in q["options"]]:
        text = re.sub(r"```.*?```", "", part, flags=re.S)
        if len(re.findall(r"(?<!\\)\$", text)) % 2:
            err(q, "unbalanced $")
print("types  ", dict(collections.Counter(q["type"] for q in qs)))
print("options", dict(collections.Counter(len(q["options"]) for q in qs)))
print("answers", sum(q["answer"] is not None for q in qs), "usable;",
      dict(collections.Counter(q["answer_raw"] for q in qs if q["answer"] is None or q["answer_raw"] == "X")))
print("key links verified", sum(bool(q["answer_url"]) for q in qs),
      "| figures", sum(len(q["images"]) for q in qs),
      "| with code", sum(bool(q["code_blocks"]) for q in qs),
      "| tables", sum(len(q["tables"]) for q in qs))
print(f"{len(errors)} problems")
print("\n".join(errors))
sys.exit(bool(errors))
