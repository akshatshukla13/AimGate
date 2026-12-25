"""List maths glyphs that glyphs.json does not know yet, for one subject.

    python tools/label_glyphs.py --subject "Operating System"

Writes unknown_glyphs.png (numbered pictures) and unknown_glyphs.json. Fill in
"char" and "style" (italic, roman, bold, sans, bolditalic or symbol) for each entry
in the JSON, then run again with --merge to add them to glyphs.json.
"""
import argparse
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from extract import ROOT, Book, locate  # noqa: E402

HERE = Path(__file__).resolve().parent
STYLES = {"italic", "roman", "bold", "sans", "bolditalic", "textit", "symbol"}


def save(glyphs):
    rows = (f" {json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in glyphs.items())
    (HERE / "glyphs.json").write_text("{\n" + ",\n".join(rows) + "\n}\n", "utf-8")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--subject")
    ap.add_argument("--merge", action="store_true")
    ap.add_argument("--pdfs", default=ROOT / "pdfs", type=Path)
    a = ap.parse_args()
    glyphs = json.loads((HERE / "glyphs.json").read_text("utf-8"))
    todo = ROOT / "unknown_glyphs.json"
    if a.merge:
        new = json.loads(todo.read_text("utf-8"))
        for k, v in new.items():
            if not v["char"] or v["style"] not in STYLES:
                sys.exit(f"entry {v['n']} is not filled in")
            glyphs[k] = {"char": v["char"], "style": v["style"]}
        save(glyphs)
        print(f"added {len(new)} glyphs")
        return
    if not a.subject:
        ap.error("--subject is required unless --merge is given")
    for pdf in sorted(a.pdfs.glob("*.pdf")):
        book = Book(pdf, glyphs)
        loc = locate(book, a.subject)
        if loc:
            break
    else:
        sys.exit(f"No chapter called {a.subject!r}")
    found = {}
    for n in range(loc[0], loc[1] + 1):
        for xref, b, _w, _h in book.images.placements(book.doc[n]):
            key, pm, masked = book.images.shape(xref)
            if key not in glyphs and masked and b.width <= 30 and b.height <= 22:
                found.setdefault(key, [pm, 0, n + 1])[1] += 1
    order = sorted(found, key=lambda k: -found[k][1])
    cols, w, h = 12, 120, 110
    sheet = Image.new("RGB", (cols * w, h * max(1, -(-len(order) // cols))), "white")
    draw = ImageDraw.Draw(sheet)
    for i, k in enumerate(order):
        pm, count, page = found[k]
        g = Image.frombytes("L", (pm.w, pm.h), bytes(pm.samples), "raw", "L", pm.stride)
        g = Image.eval(g, lambda v: 255 - v)
        g.thumbnail((100, 78))
        x, y = i % cols * w, i // cols * h
        draw.rectangle((x, y, x + w, y + h), outline="#bbb")
        draw.text((x + 3, y + 3), f"{i}  x{count} p{page}", fill="red")
        sheet.paste(g, (x + 8, y + 22))
    sheet.save(ROOT / "unknown_glyphs.png")
    todo.write_text(json.dumps({k: dict(n=i, char="", style="") for i, k in enumerate(order)},
                               indent=1), "utf-8")
    print(f"{len(order)} unknown glyphs -> unknown_glyphs.png, unknown_glyphs.json")


if __name__ == "__main__":
    main()
