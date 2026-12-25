"""Fold the one-question chapter "Programming and DS: Programming" into Data Structures.

Run again after extracting either chapter. The folder and question ids of Data Structures stay
as they are, so saved progress keeps working; only the subject's name changes."""
import json
import shutil
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
SMALL, BIG = DATA / "programming-and-ds-programming", DATA / "programming-and-ds-data-structures"

big = json.loads((BIG / "questions.json").read_text("utf-8"))
big["subject"] = "Programming and DS"
if SMALL.exists():
    small = json.loads((SMALL / "questions.json").read_text("utf-8"))
    new = {q["id"] for q in small["questions"]}
    kept = [q for q in big["questions"] if q["id"] not in new]
    big["questions"] = kept + small["questions"]
    big["declared_count"] = big["count"] = len(big["questions"])
    big["source"]["pages"] = [big["source"]["pages"][0], small["source"]["pages"][1]]
    shutil.copytree(SMALL / "images", BIG / "images", dirs_exist_ok=True)
(BIG / "questions.json").write_text(json.dumps(big, ensure_ascii=False, indent=2), "utf-8")
if SMALL.exists():
    shutil.rmtree(SMALL)
print(big["subject"], big["count"], "questions")
