"""Extract one subject of a GATE Overflow PDF volume to JSON + images.

    python tools/extract.py --subject "Compiler Design"

See README.md. Everything comes from the PDF; the website is never contacted.
"""
import argparse
import collections
import hashlib
import json
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pymupdf
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mathlayout import Layout, join_scripts  # noqa: E402
from pdfimages import Images  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
BODY = (56, 786)  # top and bottom of the text area
PAGE = 1000  # virtual height of a page: y on canvas = page * PAGE + y
WHITE, SIZE_CODE, SIZE_LABEL, SIZE_TAG = 0xFFFFFF, 7.5, 9.0, 5.2
MARKER = re.compile(r"^(?:[A-F]|[a-f]|[ivx]+|[IVX]+|\d{1,2})\.(?:\s+(?=\S)|\s*$)")
QID = re.compile(r"^\d+\.\d+\.\d+$")

LATEX = {"→": r"\to", "↔": r"\leftrightarrow", "⇒": r"\Rightarrow", "↑": r"\uparrow",
         "↓": r"\downarrow", "−": "-", "_": r"\_", "×": r"\times", "÷": r"\div",
         "≥": r"\geq", "≤": r"\leq", "≠": r"\neq", "∈": r"\in", "∪": r"\cup", "∩": r"\cap",
         "⊂": r"\subset", "⊃": r"\supset", "⊕": r"\oplus", "∅": r"\varnothing",
         "ϵ": r"\epsilon", "ε": r"\varepsilon", "α": r"\alpha", "β": r"\beta",
         "λ": r"\lambda", "ω": r"\omega", "Σ": r"\Sigma", "Θ": r"\Theta", "⟨": r"\langle",
         "⟩": r"\rangle", "…": r"\ldots", "·": r"\cdot", "•": r"\bullet", "′": "'",
         "{": r"\{", "}": r"\}", "$": r"\$", "#": r"\#", "%": r"\%", "&": r"\&",
         "^": r"\hat{}", "|": r"\mid", "\\": r"\backslash", "√": r"\surd", "¯": "-",
         "∧": r"\wedge", "∨": r"\vee", "¬": r"\neg", "∀": r"\forall", "∃": r"\exists",
         "∑": r"\sum", "∏": r"\prod", "∫": r"\int", "⋃": r"\bigcup", "π": r"\pi", "σ": r"\sigma",
         "∞": r"\infty", "≡": r"\equiv", "←": r"\leftarrow", "Π": r"\Pi", "⟹": r"\Longrightarrow",
         "⟺": r"\Longleftrightarrow", "⟶": r"\longrightarrow", "⇔": r"\Leftrightarrow",
         "⇐": r"\Leftarrow", "↠": r"\twoheadrightarrow", "δ": r"\delta", "θ": r"\theta",
         "∼": r"\sim", "≈": r"\approx", "⊆": r"\subseteq", "⊇": r"\supseteq", "⊊": r"\subsetneq",
         "ϕ": r"\phi", "φ": r"\varphi", "∘": r"\circ", "⋯": r"\cdots", "⋮": r"\vdots",
         "⋈": r"\bowtie", "Ω": r"\Omega", "μ": r"\mu", "Δ": r"\Delta", "±": r"\pm", "Γ": r"\Gamma",
         "χ": r"\chi", "γ": r"\gamma", "ρ": r"\rho", "κ": r"\kappa", "τ": r"\tau", "ν": r"\nu",
         "ξ": r"\xi", "ψ": r"\psi", "Φ": r"\Phi", "ℓ": r"\ell", "⌈": r"\lceil", "⌉": r"\rceil",
         "⌊": r"\lfloor", "⌋": r"\rfloor", "∥": r"\|", "∤": r"\nmid", "∠": r"\angle",
         "⪯": r"\preceq", "≼": r"\preccurlyeq", "≺": r"\prec", "⪰": r"\succeq", "⩽": r"\leqslant",
         "⩾": r"\geqslant", "⊙": r"\odot", "⊗": r"\otimes", "□": r"\square", "⋄": r"\diamond",
         "∴": r"\therefore", "∉": r"\notin", "⊥": r"\perp", "⊤": r"\top", "∝": r"\propto",
         **{c: r"\mathbb{%s}" % n for c, n in zip("ℝℕ𝔼ℤℚℂ", "RNEZQC")},
         **{c: r"\mathcal{%s}" % n for c, n in zip("ℱℰℒ𝒫𝒞𝒪ℛℬ𝒜", "FELPCORBA")}}
LIGATURES = {0xFB00: "ff", 0xFB01: "fi", 0xFB02: "fl", 0xFB03: "ffi", 0xFB04: "ffl"}
TEXTCMD = {"roman": "text", "bold": "textbf", "sans": "textsf", "bolditalic": "boldsymbol",
           "textit": "textit"}
PLAIN_OK = set("0123456789.,:;?!()[]/-’‘“”@ ")


# ---------------------------------------------------------------- page items
class Item:
    """A positioned piece: kind is text | glyph | node (pre-rendered maths)."""
    __slots__ = ("kind", "x0", "x1", "y0", "y1", "base", "s", "style", "script", "size", "level")

    def __init__(self, kind, x0, x1, y0, y1, base, s, style="", script=False, size=9.8):
        self.kind, self.x0, self.x1, self.y0, self.y1 = kind, x0, x1, y0, y1
        self.base, self.s, self.style, self.script, self.size = base, s, style, script, size
        self.level = 0

    @property
    def xc(self):
        return (self.x0 + self.x1) / 2

    @property
    def yc(self):
        return (self.y0 + self.y1) / 2


def glyph_baseline(ch, style, y0, y1, k):
    """Baseline of a glyph from its ink box; k is 1 for full size, 0.7 for scripts."""
    if ch in "→↔⇒=+−–-×÷<>≥≤≠*⊕∈⊂⊃•·…←⟹⟺⟶⇔⇐↠≡∼≈⊆⊇⊊∘⋯⋮⋈⪯≼≺⪰⩽⩾±⊗⊙∝⋄∧∨¬∑∏∫⋃¯∉∴□":
        return (y0 + y1) / 2 + 3.0 * k
    if ch in "‘’“”′^":
        return y0 + 8.3 * k
    depth = 0.0
    if ch in "()[]{}|/⟨⟩⌈⌉⌊⌋∥∤\\":
        depth = 2.9 + max(0, (y1 - y0) - 11.7) / 2
    elif ch in "gpqyj,;Qβ#↑↓√μφϕρχγξψ" or (ch == "f" and style == "italic"):
        depth = 2.3
    elif ch in "$%∅":
        depth = 0.7
    return y1 - depth * k


class Book:
    def __init__(self, path, glyphs):
        self.doc = pymupdf.open(path)
        self.images = Images(self.doc)
        self.glyphs = glyphs
        self.unknown = collections.Counter()
        self._pages = {}

    def page(self, n):
        if n not in self._pages:
            self._pages[n] = self._load(n)
        return self._pages[n]

    def _load(self, n):
        page, off = self.doc[n], n * PAGE
        items, figs, rules, greys, codeboxes, white, tags = [], [], [], [], [], [], []
        for b in page.get_text("rawdict")["blocks"]:
            for line in b.get("lines", []):
                for s in line["spans"]:
                    x0, y0, x1, y1 = s["bbox"]
                    s["text"] = "".join(c["c"] for c in s["chars"])
                    if not s["text"].strip("\u200b "):
                        continue
                    it = Item("text", x0, x1, y0 + off, y1 + off, s["origin"][1] + off,
                              s["text"].replace("\u200b", ""), s["font"], size=round(s["size"], 1))
                    mark = MARKER.match(s["text"])
                    if mark and it.size in (9.0, 9.8) and s["color"] != WHITE and \
                            s["font"].endswith("Regular"):
                        if mark.end() == len(s["chars"]):
                            it.size = SIZE_LABEL
                        else:  # marker merged with its text: give each its own item
                            x = s["chars"][mark.end()]["bbox"][0]
                            items.append(Item("text", x0, x, it.y0, it.y1, it.base,
                                              mark.group(), s["font"], size=SIZE_LABEL))
                            it.x0, it.s, it.size = x, it.s[mark.end():], 9.8
                    elif it.size == SIZE_LABEL:
                        it.size = 9.8  # body text of a grid cell
                    if s["color"] != WHITE and it.size == 9.8:
                        # a span can run across a hole that holds inline maths
                        ch = s["chars"][mark.end():] if mark else s["chars"]
                        cut = [k for k in range(1, len(ch))
                               if ch[k]["bbox"][0] - ch[k - 1]["bbox"][2] > 1]
                        for a, b in zip([0] + cut, cut + [len(ch)]):
                            t = "".join(c["c"] for c in ch[a:b]).replace("\u200b", "")
                            if t.strip():
                                lead = len(t) - len(t.lstrip())
                                items.append(Item("text", ch[a + lead]["bbox"][0],
                                                  ch[b - 1]["bbox"][2], it.y0, it.y1, it.base,
                                                  t.lstrip().translate(LIGATURES), s["font"]))
                        continue
                    if s["color"] == WHITE:
                        white.append(it)
                    elif it.size == SIZE_TAG:
                        tags.append(it)
                    else:
                        items.append(it)
        sizes = []
        for xref, b, w, h in self.images.placements(page):
            if b.y0 > BODY[1] - 2:
                continue  # a sliver of the next page's first line, cut by the page break
            key, pm, masked = self.images.shape(xref)
            g = self.glyphs.get(key)
            if g is None and not masked and w == h and b.width < 45 and b.x0 > 500:
                continue  # QR code of the question link
            if g is None and (not masked or b.width > 30 or b.height > 22):
                figs.append((pymupdf.Rect(b.x0, b.y0 + off, b.x1, b.y1 + off), xref))
                continue
            if g is None:
                self.unknown[key] += 1
                g = {"char": f"⟦{key}⟧", "style": "symbol"}
            fine = max(pm.w, pm.h) / max(b.width, b.height)
            k = 0.7 if fine > 7.2 else 1.0
            if 6.3 < fine <= 7.2:  # a script of maths that is set larger than usual
                beside = [(abs(b.x0 - o.x1), i) for o, f, i in sizes if -1 < b.x0 - o.x1 < 1
                          and f < fine / 1.12 and i.s not in "()[]{}|"]
                if beside:
                    up = min(beside, key=lambda t: t[0])[1].base - off - \
                        glyph_baseline(g["char"], g["style"], b.y0, b.y1, 0.8)
                    k = 0.8 if 2 < abs(up) < 7 else 1.0
            items.append(Item("glyph", b.x0, b.x1, b.y0 + off, b.y1 + off,
                              glyph_baseline(g["char"], g["style"], b.y0, b.y1, k) + off,
                              g["char"], g["style"], k < 1))
            sizes.append((b, fine, items[-1]))
        for d in page.get_drawings():
            r = pymupdf.Rect(d["rect"].x0, d["rect"].y0 + off, d["rect"].x1, d["rect"].y1 + off)
            fill = tuple(round(c, 2) for c in (d.get("fill") or ()))
            thin = r.width < 2 or r.height < 2
            if d["type"] in ("fs", "s") and r.width < 4 and r.height < 4:
                items.append(Item("text", r.x0, r.x1, r.y0 - 3, r.y1 + 3, r.y1 + 2.2, "• "))
            elif thin and max(r.width, r.height) >= 2:
                if fill == (0, 0, 0):
                    rules.append(r)
                elif fill in ((0.5,) * 3, (0.17,) * 3):
                    greys.append(r)
                elif fill == (0.53,) * 3:
                    codeboxes.append(r)
        vs = [r for r in codeboxes if r.width < 2]
        boxes = []
        while vs:
            a = vs.pop(0)
            for b in vs:
                if abs(a.y0 - b.y0) < 1.5 and abs(a.y1 - b.y1) < 1.5:
                    vs.remove(b)
                    # a box split by a page break is drawn whole on both pages: clip it
                    boxes.append(pymupdf.Rect(min(a.x0, b.x0), max(a.y0, off + BODY[0]),
                                              max(a.x1, b.x1), min(a.y1, off + BODY[1])))
                    break
        return dict(items=items, figs=figs, rules=rules, greys=greys, boxes=boxes,
                    white=white, tags=tags)


# ---------------------------------------------------------------- rows -> text
def make_rows(items):
    """Group items sharing a baseline; attach sub/superscripts to their row."""
    rows = []
    floating = [i for i in items if not i.script and i.kind == "glyph" and i.s in "*′^…•–_"]
    solid = [i for i in items if not i.script and not any(i is f for f in floating)]
    if not solid:
        solid, floating = floating, []
    for it in sorted(solid, key=lambda i: i.base):
        if rows and it.base - rows[-1]["last"] < 2.6:
            rows[-1]["items"].append(it)
            rows[-1]["last"] = it.base
        else:
            rows.append({"items": [it], "last": it.base})
    for r in rows:
        texts = [i.base for i in r["items"] if i.kind == "text" and i.s != "• "]
        bs = sorted(texts or [i.base for i in r["items"]])
        r["base"] = bs[len(bs) // 2]
    for it in floating:
        near = [r for r in rows if abs(r["base"] - it.base) < (10 if it.s in "–_" else 7)]
        if near:
            row = min(near, key=lambda r: abs(r["base"] - it.base))
            row["items"].append(it)
            if it.s == "–":  # one shape serves as underscore and as minus
                it.s = "_" if it.yc > row["base"] - 0.5 else "−"
        else:
            rows.append({"items": [it], "last": it.base, "base": it.base})
    orphans = []
    for it in sorted((i for i in items if i.script), key=lambda i: i.x0):
        best = None
        for r in rows:
            up = r["base"] - it.base
            if not -5 < up < 11:
                continue
            left = [it.x0 - o.x1 for o in r["items"] if o.x0 < it.x0 and it.x0 - o.x1 > -4]
            score = (abs(min(left)) if left else 40) + abs(up) * 0.5
            if best is None or score < best[0]:
                best = (score, r, up)
        if best:
            it.level = 1 if best[2] > 1.5 else -1 if best[2] < -0.6 else 0
            best[1]["items"].append(it)
        else:
            orphans.append(it)
    if orphans:
        for it in orphans:
            it.script = False
        rows += make_rows(orphans)
    for r in rows:
        r["items"].sort(key=lambda i: i.x0)
        r["x0"], r["x1"] = r["items"][0].x0, max(i.x1 for i in r["items"])
    return sorted(rows, key=lambda r: r["base"])


def gap_before(seq, i, limit=1.6):
    return i > 0 and seq[i].x0 - seq[i - 1].x1 > limit


def math_plain(seq):
    out, i = "", 0
    while i < len(seq):
        lv, j = seq[i].level, i
        while j < len(seq) and seq[j].level == lv:
            j += 1
        part = ""
        for k in range(i, j):
            if gap_before(seq, k) and not (k == i and lv):
                part += "  " if gap_before(seq, k, 5.3) else " "
            part += seq[k].s[1] if seq[k].kind == "node" else seq[k].s
        if lv:
            part = part.strip()
            part = ("^" if lv > 0 else "_") + (part if len(part) == 1 else f"({part})")
        out += part
        i = j
    return out


def wordy(g):
    return g.kind == "glyph" and g.s.isalnum()


def tex_run(seq):
    out, i = "", 0
    neutral = lambda g: g.kind == "glyph" and (g.style == "symbol" and g.s in PLAIN_OK)
    while i < len(seq):
        g = seq[i]
        operator = i and any(o.kind == "glyph" and o.s in "+−=→<>≤≥≠∈∪∩∧∨×⟹⟺⇔⇒≡∼∣⋈·⊕⊙⊆⊂" for o in (g, seq[i - 1]))
        if gap_before(seq, i, 8 if operator else 5.3):
            out += r"\quad "
        elif gap_before(seq, i) and wordy(g) and wordy(seq[i - 1]):
            out += r"\ "
        if g.kind == "glyph" and g.style in TEXTCMD:
            end = i + 1
            j = i + 1
            while j < len(seq) and (neutral(seq[j]) or
                                    (seq[j].kind == "glyph" and seq[j].style == g.style)):
                j += 1
                if gap_before(seq, j - 1, 5.3):
                    break
                word = seq[j - 1].style == g.style or \
                    (seq[j - 1].s.isdigit() and end == j - 1 and not gap_before(seq, j - 1))
                if word:
                    end = j
            opened = [k for k in range(i, end) if seq[k].s in "[("]
            closed = [k for k in range(i, end) if seq[k].s in "])"]
            if len(opened) > len(closed) and end < len(seq) and seq[end].s in "])":
                end += 1
            s = "".join((" " if k > i and gap_before(seq, k) else "") + seq[k].s
                        for k in range(i, end))
            s = re.sub(r"[_%&#${}]", r"\\\g<0>", s.replace("\\", r"\textbackslash "))
            out += "\\%s{%s}" % (TEXTCMD[g.style], s)
            i = end
            continue
        t = g.s[0] if g.kind == "node" else LATEX.get(g.s, g.s)
        if g.s == "|" and not (gap_before(seq, i) and gap_before(seq, i + 1 if i + 1 < len(seq) else 0)):
            t = "|"  # |x|, not "such that"
        out += t + (" " if re.search(r"\\[A-Za-z]+$", t) else "")
        i += 1
    return out


def math_latex(seq):
    if all(g.kind == "glyph" and not g.level and
           (g.style == "roman" or (g.style == "symbol" and g.s in PLAIN_OK)) for g in seq):
        return math_plain(seq)  # just words set in a maths font
    return "$" + tex_body(seq) + "$"


def tex_body(seq):
    out, i = "", 0
    seq = join_scripts(seq)
    while i < len(seq):
        j = i
        while j < len(seq) and seq[j].level == seq[i].level:
            j += 1
        part = tex_run(seq[i:j]).strip()
        lv = seq[i].level
        if lv:
            out = out.rstrip() + ("^" if lv > 0 else "_") + "{" + part + "}"
        else:
            out += (" " if out else "") + part
        i = j
    out = re.sub(r"\^\{('+)\}", r"\1", out).replace(r"\Rightarrow^{+}", r"\overset{+}{\Rightarrow}")
    out = re.sub(r"(?<!\\)\\sqrt (\S)", r"\\sqrt{\1}", out.replace("√", r"\sqrt "))
    return out.strip()


LAYOUT = Layout(Item, tex_body, math_plain)


def row_text(row):
    """(latex, plain) of one row."""
    tex = plain = ""
    seq = row["items"]
    i, prev = 0, None
    while i < len(seq):
        j = i + 1
        if seq[i].kind == "text":
            a, b = seq[i].s.replace("$", r"\$"), seq[i].s
        else:
            while j < len(seq) and seq[j].kind != "text" and seq[j].x0 - seq[j - 1].x1 < 14:
                j += 1
            a, b = math_latex(seq[i:j]), math_plain(seq[i:j])
        if prev is not None:
            gap = seq[i].x0 - prev
            both = seq[i].kind == seq[i - 1].kind == "text"
            sep = "    " if gap >= (40 if both else 14) else " " if gap > (1.8 if both else 1.2) else ""
            if sep == " " and (tex.endswith(" ") or a.startswith(" ")):
                sep = ""
            tex, plain = tex + sep, plain + sep
        tex, plain = tex + a, plain + b
        prev = max(k.x1 for k in seq[i:j])
        i = j
    squeeze = lambda s: re.sub(r" {4,}", "\0", s.strip()).replace("  ", " ").replace("\0", "    ")
    return squeeze(tex), squeeze(plain)


def paragraphs(rows):
    """Join wrapped rows; returns (latex, plain)."""
    out = ["", ""]
    prev = None
    for r in rows:
        t = row_text(r)
        if prev is not None:
            dy = r["base"] - prev["base"]
            across = int(r["base"] // PAGE) != int(prev["base"] // PAGE)
            marker = r["items"][0].kind == "text" and (
                r["items"][0].size == SIZE_LABEL or r["items"][0].s == "• ")
            full = prev["x1"] > (330 if r.get("narrow") else 505)
            first = r["items"][0]
            runon = first.kind == "text" and first.s[:1].islower() and prev["x0"] <= r["x0"] + 16 \
                and prev["items"][-1].kind == "text" and r.get("narrow")
            tail = prev["items"][-1]
            runon = runon or (r.get("narrow") and first.kind == "glyph" and tail.kind == "text"
                              and tail.s.strip()[-1:].islower())
            sep = " " if (full or runon) and not marker and (dy < 15 or across) else \
                "\n" if dy < 19 or across else "\n\n"
            if sep == " " and re.search(r"[A-Za-z$]-$", out[0]):
                sep = ""  # wrapped at an existing hyphen
            out = [o + sep for o in out]
        out = [o + x for o, x in zip(out, t)]
        prev = r
    return tuple(out)


# ---------------------------------------------------------------- structures
def take(items, pred):
    yes = [i for i in items if pred(i)]
    ids = set(map(id, yes))
    return yes, [i for i in items if id(i) not in ids]


def boxed_nodes(items, rules):
    """Turn little squares drawn around a symbol into \\boxed."""
    used = set()
    v = [r for r in rules if r.width < 2 and 8 < r.height < 20]
    for a in v:
        for b in v:
            if 5 < b.x0 - a.x0 < 22 and abs(a.y0 - b.y0) < 1 and abs(a.y1 - b.y1) < 1:
                if not any(r.height < 2 and abs(r.x0 - a.x0) < 1.5 and abs(r.x1 - b.x1) < 1.5
                           and abs(r.y0 - a.y0) < 1.5 for r in rules):
                    continue
                box = pymupdf.Rect(a.x0, a.y0, b.x1, a.y1)
                inner, rest = take(items, lambda i: i.kind == "glyph" and box.contains(
                    pymupdf.Point(i.xc, i.yc)))
                if not inner:
                    continue
                inner.sort(key=lambda i: i.x0)
                s = (r"\boxed{%s}" % tex_run(inner).strip(), "[%s]" % math_plain(inner))
                items = rest + [Item("node", box.x0, box.x1, box.y0, box.y1, inner[0].base, s)]
                used |= {id(r) for r in rules if box.x0 - 1 <= r.x0 and r.x1 <= box.x1 + 1
                         and box.y0 - 1 <= r.y0 and r.y1 <= box.y1 + 1}
    return items, [r for r in rules if id(r) not in used]


def find_tables(rules):
    """Cluster rules that touch vertically into table areas."""
    areas = []
    for r in sorted(rules, key=lambda r: r.y0):
        for a in areas:
            if r.y0 <= a["y1"] + 2 and r.x0 <= a["x1"] + 3 and r.x1 >= a["x0"] - 3:
                a["r"].append(r)
                a["x0"], a["x1"] = min(a["x0"], r.x0), max(a["x1"], r.x1)
                a["y1"] = max(a["y1"], r.y1)
                break
        else:
            areas.append({"r": [r], "x0": r.x0, "x1": r.x1, "y0": r.y0, "y1": r.y1})
    # horizontally ruled tables: consecutive full-width rules with the same extent
    merged = []
    for a in areas:
        m = merged[-1] if merged else None
        if m and abs(m["x0"] - a["x0"]) < 2 and abs(m["x1"] - a["x1"]) < 2 and \
                a["x1"] - a["x0"] > 60 and a["y0"] - m["y1"] < 40 and not (
                    any(r.width < 2 for r in m["r"]) and any(r.width < 2 for r in a["r"])):
            m["r"] += a["r"]
            m["y1"] = max(m["y1"], a["y1"])
        else:
            merged.append(a)
    return [part for a in merged for part in split_stacked(a)]


def split_stacked(area):
    """Tables stacked directly on each other: a double rule that no vertical rule crosses."""
    ys = sorted({r.y0 for r in area["r"] if r.height < 2 and r.width > 8})
    walls = [r for r in area["r"] if r.width < 2]
    cuts = [(a + b) / 2 for a, b in zip(ys, ys[1:]) if 0.8 < b - a < 2.6
            and walls and not any(r.y0 < a - 1 and r.y1 > b + 1 for r in walls)]
    parts = [[] for _ in range(len(cuts) + 1)]
    for r in area["r"]:
        parts[sum((r.y0 + r.y1) / 2 > c for c in cuts)].append(r)
    if not cuts or any(len(uniq([r.y0 for r in p if r.height < 2])) < 3 for p in parts):
        return [area]
    return [dict(r=p, x0=min(r.x0 for r in p), x1=max(r.x1 for r in p),
                 y0=min(r.y0 for r in p), y1=max(r.y1 for r in p)) for p in parts]


def uniq(vals, tol=3):
    out = []
    for v in sorted(vals):
        if not out or v - out[-1] > tol:
            out.append(v)
    return out


def table_block(area, items):
    """-> (block, remaining items) or (None, items) if it holds no text."""
    vx = uniq([r.x0 for r in area["r"] if r.width < 2])
    hy = uniq([r.y0 for r in area["r"] if r.height < 2 and r.width > 8])
    x0, x1, y0, y1 = area["x0"], area["x1"], area["y0"], area["y1"]
    if x1 - x0 < 5:  # a lone vertical rule between two columns
        x0, x1 = 60, 540
    if not vx:
        y0 -= 14
        y1 += 14 if len(hy) < 4 else 0
    cells, rest = take(items, lambda i: x0 - 2 <= i.xc <= x1 + 2 and y0 - 1 <= i.yc <= y1 + 1)
    if not cells or all(i.kind == "text" and i.size == SIZE_LABEL for i in cells):
        return None, items
    if not any(i.kind == "text" for i in cells):
        hi, extra = None, []
        for i in sorted(cells, key=lambda i: i.x0):
            if hi is not None and i.x0 - hi > 7 and not any(hi - 1 <= v <= i.x0 + 1 for v in vx):
                extra.append((hi + i.x0) / 2)
            hi = max(hi or 0, i.x1)
        vx = sorted(vx + extra)
    rows = make_rows(cells)
    html = any(i.kind == "text" for i in cells)
    lines = []
    for r in rows:
        cols = [[] for _ in range(len(vx) + 1)]
        for i in r["items"]:
            cols[sum(i.xc > v for v in vx)].append(i)
        got = [row_text({"items": c}) if c else ("", "") for c in cols]
        band = sum(r["base"] - 3 > h for h in hy)
        if html and lines and lines[-1][0] == band:
            lines[-1][1][:] = [tuple((p + " " + q).strip() for p, q in zip(a, b))
                               for a, b in zip(lines[-1][1], got)]
        else:
            lines.append((band, got))
    keep = [c for c in range(len(vx) + 1) if any(l[1][c][0] for l in lines)]
    grid = [[l[1][c] for c in keep] for l in lines]
    md = []
    for k in (0, 1):
        t = ["| " + " | ".join(c[k].replace("|", r"\|") for c in row) + " |" for row in grid]
        t.insert(1, "|" + " --- |" * len(keep))
        md.append("\n".join(t))
    return dict(kind="table", x0=x0, y0=min(c.y0 for c in cells), y1=max(c.y1 for c in cells),
                tex=md[0], plain=md[1], rows=[[c[0] for c in row] for row in grid]), rest


def code_text(items, left=None):
    lines = []
    for it in sorted(items, key=lambda i: (i.base, i.x0)):
        if lines and abs(it.base - lines[-1][0]) < 3:
            lines[-1][1].append(it)
        else:
            lines.append((it.base, [it]))
    left = min(i.x0 for i in items) if left is None else left
    pitch = 9.4
    out, prev = [], None
    for base, its in lines:
        if prev is not None and int(prev // PAGE) == int(base // PAGE):
            out += [""] * max(0, round((base - prev) / pitch) - 1)
        s, x = "", left
        for it in sorted(its, key=lambda i: i.x0):
            n = round((it.x0 - x) / 2.085)
            s += " " * (n if not s else max(0, n)) + it.s
            x = it.x1
        out.append(s.rstrip())
        prev = base
    return "\n".join(out)


def option_rows(items):
    """cell(y): which of several closely stacked rows of options a height belongs to."""
    marks = sorted((i for i in items if i.kind == "text" and i.size == SIZE_LABEL
                    and re.fullmatch(r"[A-F]\.\s*", i.s)), key=lambda i: i.base)
    rows = []  # labels side by side can sit at different heights: a new row starts below another
    for m in marks:
        if rows and all(abs(m.x0 - o.x0) > 20 for o in rows[-1]):
            rows[-1].append(m)
        else:
            rows.append([m])
    ends = [(max(m.base for m in a), min(m.base for m in b)) for a, b in zip(rows, rows[1:])]
    cuts = [(a + b) / 2 - 3 for a, b in ends if 4 < b - a < 20]
    return lambda y: sum(y > c for c in cuts)


def build_blocks(items, figs, rules, greys, boxes):
    """Everything between two bars as ordered blocks with canvas positions."""
    blocks = []
    code, items = take(items, lambda i: i.kind == "text" and i.size == SIZE_CODE)
    groups = []
    order = reading_order([dict(x0=b.x0, y0=b.y0, y1=b.y1, box=b) for b in boxes])
    for b in (o["box"] for o in order):
        inside, code = take(code, lambda i: b.x0 - 1 <= i.xc <= b.x1 + 1 and
                            b.y0 - 1 <= i.yc <= b.y1 + 1)
        if not inside:
            continue
        prev = next((g for g in groups if b.y0 % PAGE == BODY[0] and abs(g["x0"] - b.x0) < 2
                     and g["y1"] == b.y0 - BODY[0] - PAGE + BODY[1]), None)
        if prev:
            prev["items"] += inside  # one listing split by a page break
            prev["y1"] = b.y1
        else:
            groups.append(dict(x0=b.x0, y0=b.y0, y1=b.y1, items=inside))
    if code:  # code font outside any box
        groups.append(dict(x0=min(i.x0 for i in code), y0=min(i.y0 for i in code),
                           y1=max(i.y1 for i in code), items=code))
    for g in groups:
        t = code_text(g["items"])
        blocks.append(dict(kind="code", x0=g["x0"], y0=g["y0"], y1=g["y1"], code=t,
                           tex=f"```\n{t}\n```", plain=f"```\n{t}\n```"))
    ends = [(i.x1, i.y0) for i in items if i.s == "√"]
    while ends:  # the bar of a root sign can be drawn with (several) minus shapes
        x, y = ends.pop()
        for i in items:
            if i.kind == "glyph" and i.s in "–−" and -4 < i.x0 - x < 2 and i.x1 > x + 0.5 \
                    and abs(i.yc - y) < 1.2:
                i.s = "¯"
                ends.append((i.x1, y))
    items, rules = boxed_nodes(items, rules)
    items, rules = LAYOUT.structure(items, rules, option_rows(items))
    for src in (rules, greys):
        for area in find_tables(src):
            blk, items = table_block(area, items)
            if blk:
                blocks.append(blk)
    for rect, xref in figs:
        blocks.append(dict(kind="figure", x0=rect.x0, y0=rect.y0, y1=rect.y1, xref=xref,
                           tex="", plain=""))
    return blocks, items


def reading_order(blocks):
    """Top to bottom, but left to right for blocks that sit side by side."""
    out, band = [], []
    for b in sorted(blocks, key=lambda b: b["y0"]):
        if band and b["y0"] > min(o["y1"] for o in band) - 5:
            out += sorted(band, key=lambda o: o["x0"])
            band = []
        band.append(b)
    return out + sorted(band, key=lambda o: o["x0"])


def join_blocks(blocks, rows):
    """Merge rows and blocks in reading order into (latex, plain)."""
    seq = [(b["y0"], b["x0"], b) for b in blocks] + [(r["base"] - 7, r["x0"], r) for r in rows]
    # A lone list marker sits beside its code box; put it first.
    seq = [((min([b["y0"] for b in blocks if b["y0"] - 4 <= r["base"] <= b["y1"]
                  and r["x1"] <= b["x0"] + 2] + [y]) - 0.5) if "items" in r and "kind" not in r
            else y, x, r) for y, x, r in seq]
    seq.sort(key=lambda t: (t[0], t[1]))
    rank = {id(b): k for k, b in enumerate(reading_order(blocks))}
    slots = [k for k, t in enumerate(seq) if "kind" in t[2]]
    for k, b in zip(slots, sorted((seq[k] for k in slots), key=lambda t: rank[id(t[2])])):
        seq[k] = b
    out, run = [], []

    def flush():
        if run:
            out.append(paragraphs(run))
            run.clear()
    for _, _, o in seq:
        if "kind" in o:
            flush()
            out.append((o["tex"], o["plain"]))
        else:
            run.append(o)
    flush()
    return tuple("\n\n".join(o[k] for o in out if o[k]).strip() for k in (0, 1))


# ---------------------------------------------------------------- book parsing
def find_questions(book, first, last):
    """Question header bars, each with its span on the canvas."""
    heads = []
    for n in range(first, last + 1):
        page = book.doc[n]
        links = [l for l in page.get_links() if (l.get("uri") or "").startswith(
            "https://gateoverflow.in/")]
        for w in book.page(n)["white"]:
            m = w.s.strip()
            if not QID.match(m):
                continue
            title = "".join(t.s for t in sorted(book.page(n)["white"], key=lambda t: t.x0)
                            if t is not w and abs(t.base - w.base) < 2)
            url = [l["uri"] for l in links
                   if l["from"].y0 - 2 < w.base - n * PAGE < l["from"].y1 + 4
                   and re.search(r"\.in/\d+/", l["uri"])]
            heads.append(dict(id=m, title=title.strip(), url=url[0] if url else None,
                              page=n, y=w.base))
    return heads


def locate(book, subject):
    """(first page, last page, chapter number, declared count) from the outline."""
    chapters = [(t, p) for lvl, t, p in book.doc.get_toc() if lvl == 1]
    for k, (title, page) in enumerate(chapters):
        m = re.match(r"(\d+)\s+(.*?)\s*\((\d+)\)$", title.strip())
        if m and m.group(2).lower() == subject.lower():
            end = chapters[k + 1][1] - 2 if k + 1 < len(chapters) else book.doc.page_count - 1
            return page - 1, end, m.group(1), int(m.group(3))
    return None


def answer_keys(book, first, last, chap):
    """{question id: (answer, link)} read by position, not text order."""
    keys, active = {}, False
    for n in range(first, last + 1):
        items = book.page(n)["items"]
        top = 0
        for i in items:
            if i.s.strip() == "Answer Keys" and i.size > 12:
                active, top = True, i.base
        if not active:
            continue
        links = [l for l in book.doc[n].get_links() if re.match(
            r"https://gateoverflow\.in/\d+", l.get("uri") or "")]
        ids = [i for i in items if i.base > top and i.size < 12 and QID.match(i.s.strip())
               and i.s.startswith(chap + ".")]
        for i in ids:
            nxt = min((o.x0 for o in ids if abs(o.base - i.base) < 4 and o.x0 > i.x0), default=600)
            cell = [o for o in items if abs(o.base - i.base) < 4 and i.x1 < o.x0 < nxt]
            text = "".join(o.s for o in sorted(cell, key=lambda o: o.x0)).strip()
            if not text:  # a long range is wrapped onto two lines around the id's height
                cell = [o for o in items if abs(o.yc - i.yc) < 10 and i.x1 < o.x0 < nxt
                        and not QID.match(o.s.strip())]
                text = "".join(o.s for o in sorted(cell, key=lambda o: (o.base, o.x0))).strip()
            y = i.yc - n * PAGE
            uri = [l["uri"] for l in links if l["from"].y0 - 2 <= y <= l["from"].y1 + 2
                   and i.x0 - 4 <= l["from"].x0 < nxt - 4]
            keys[i.s.strip()] = (text, sorted(uri, key=len)[-1] if uri else None)
    return keys


def parse_exam(title):
    topic, _, rest = title.partition(":")
    parts = [p.strip() for p in rest.split("|")]
    exam = dict(name=None, year=None, set=None, question=None)
    if topic.startswith("GATE") and not re.search(r"\d{4}", rest):  # no topic in the title
        topic, parts = "", [p.strip() for p in title.split("|")]
    m = re.match(r"(.*?)\s*((?:19|20)\d\d)\b\s*([A-Z]{2}\b)?(?:\s*(?:-|:)\s*(.+))?", parts[0])
    if m:
        exam["name"], exam["year"] = " ".join(filter(None, (m.group(1).strip(), m.group(3)))), int(m.group(2))
        exam["question"] = (m.group(4) or "").strip() or None
    for p in parts[1:]:
        if re.match(r"Set\s*\d+", p):
            exam["set"] = int(re.search(r"\d+", p).group())
        elif p.startswith("Question"):
            exam["question"] = p.partition(":")[2].strip()
    return topic.strip(), exam


def parse_answer(raw):
    """Structured view of the key's cell. `raw` is always kept alongside."""
    if not raw or raw in ("N/A", "TBA"):
        return None
    if re.fullmatch(r"[A-E](;[A-E])*", raw):
        return raw.split(";")
    if re.fullmatch(r"-?[\d.]+\s*:\s*-?[\d.]+", raw):
        lo, hi = (float(x) for x in raw.split(":"))
        lo, hi = (int(x) if x == int(x) else x for x in (lo, hi))
        return lo if lo == hi else {"min": lo, "max": hi}
    if re.fullmatch(r"-?\d+(\.\d+)?", raw):
        return float(raw) if "." in raw else int(raw)
    if raw in ("True", "False"):
        return raw == "True"
    return raw


def question_type(answer, raw, tags, options):
    if "descriptive" in tags:
        return "descriptive"
    if "fill-in-the-blanks" in tags:
        return "fill_in_the_blank"
    if isinstance(answer, bool) or "true-false" in tags:
        return "true_false"
    if isinstance(answer, list):
        return "msq" if len(answer) > 1 or "multiple-selects" in tags else "mcq"
    if isinstance(answer, (int, float, dict)) or "numerical-answers" in tags:
        return "nat"
    return "mcq" if len(options) >= 3 and raw == "X" else "unspecified"


def split_options(items, blocks, style="ABCDEF"):
    """Find the last A., B., C. ... marker list. -> labels or []."""
    marks = [i for i in items if i.kind == "text" and i.size == SIZE_LABEL
             and re.fullmatch("[%s]\\.\\s*" % style, i.s)]
    runs = []
    for a in sorted((m for m in marks if m.s[0] == style[0]), key=lambda m: m.base):
        run = [a]
        while True:
            last = run[-1]
            nxt = [m for m in marks if ord(m.s[0]) == ord(last.s[0]) + 1 and
                   (m.base > last.base + 4 or (m.base > last.base - 14 and m.x0 > last.x0 + 20))]
            if not nxt:
                break
            run.append(min(nxt, key=lambda m: m.base))
        if len(run) >= 2:
            runs.append(run)
    return runs[-1] if runs else []


def inline_options(tex, plain):
    """Options typed as '(a) ...' paragraphs instead of a list."""
    for pattern in (r"(?m)^\(([a-e])\) ", r"(?:^|(?<=\s))\(([A-Ea-e])\)\s*"):
        cut = [re.split(pattern, t) for t in (tex, plain)]
        if "".join(cut[0][1::2]).lower() == "abcde"[:len(cut[0]) // 2] and len(cut[0]) >= 7 \
                and len(cut[0]) == len(cut[1]):
            break
    else:
        return tex, plain, []
    opts = [dict(label=l.upper(), text=t.strip(), text_plain=u.strip(), images=[])
            for l, t, u in zip(cut[0][1::2], cut[0][2::2], cut[1][2::2])]
    return cut[0][0].strip(), cut[1][0].strip(), opts


def code_options(blocks, tex, plain):
    """Options written as 'A. ...' inside code boxes. -> stem and options, or None."""
    code = [b for b in reading_order(blocks) if b["kind"] == "code"]
    found = [b for b in code if re.match(r"\s*[A-E]\.\s", b["code"])]
    if len(found) < 3 or "".join(b["code"].strip()[0] for b in found) != "ABCDE"[:len(found)]:
        return None
    options = []
    for b in found:
        tex, plain = tex.replace(b["tex"], "").strip(), plain.replace(b["plain"], "").strip()
        body = re.sub(r"^(\s*)[A-E]\.\s", r"\1   ", b["code"])
        lines = body.split("\n")
        pad = min(len(l) - len(l.lstrip()) for l in lines if l.strip())
        body = "```\n%s\n```" % "\n".join(l[pad:] for l in lines)
        options.append(dict(label=b["code"].strip()[0], text=body, text_plain=body, images=[]))
    return tex, plain, options


def owner(labels, x, y):
    """The option whose cell contains point (x, y), or None."""
    line = [l for l in labels if l.base <= y + 4]
    if not line:
        return None
    row = max(l.base for l in line)
    cand = [l for l in line if abs(l.base - row) < 4 and l.x0 - 2 <= x]
    return max(cand, key=lambda l: l.x0) if cand else None


def save_figure(book, xref, path):
    doc = book.doc
    info = doc.extract_image(xref)
    pm = pymupdf.Pixmap(doc, xref)
    if pm.colorspace is None or pm.colorspace.n > 3:
        pm = pymupdf.Pixmap(pymupdf.csRGB, pm)
    if pm.alpha:
        pm = pymupdf.Pixmap(pm, 0)
    mode = "L" if pm.n == 1 else "RGB"
    im = Image.frombytes(mode, (pm.w, pm.h), bytes(pm.samples), "raw", mode, pm.stride)
    if info.get("smask"):
        mk = pymupdf.Pixmap(doc, info["smask"])
        mask = Image.frombytes("L", (mk.w, mk.h), bytes(mk.samples), "raw", "L", mk.stride)
        bg = Image.new("RGB", im.size, "white")
        bg.paste(im.convert("RGB"), mask=mask.resize(im.size))
        im = bg
    im.save(path, optimize=True)
    return im.size


def render(book, y0, y1, path, dpi=150):
    """Faithful picture of canvas strip y0..y1, stitched over page breaks."""
    parts = []
    for n in range(int(y0 // PAGE), int(y1 // PAGE) + 1):
        a = y0 - n * PAGE if n == int(y0 // PAGE) else 54
        b = y1 - n * PAGE if n == int(y1 // PAGE) else 786
        if b - a < 4:
            continue
        pm = book.doc[n].get_pixmap(dpi=dpi, clip=(38, a, 558, b))
        parts.append(Image.frombytes("RGB", (pm.w, pm.h), pm.samples))
    out = Image.new("RGB", (max(p.width for p in parts), sum(p.height for p in parts)), "white")
    y = 0
    for p in parts:
        out.paste(p, (0, y))
        y += p.height
    out.quantize(32).save(path, optimize=True)


def extract_question(book, head, y_end, key, outdir, draw=None):
    y0 = head["y"] + 4
    pages = range(head["page"], int(y_end // PAGE) + 1)
    g = lambda k: [o for n in pages for o in book.page(n)[k]]
    ends = [w.y0 for w in g("white") if w.s.startswith("Answer key") and y0 < w.y0 < y_end]
    if len(ends) > 1:
        raise RuntimeError(f"{head['id']}: {len(ends)} 'Answer key' buttons")
    # a question without an answer has no button: it ends at the next heading
    end = ends[0] if ends else min([w.y0 for w in g("white") if w.y0 > y0 + 4] + [y_end]) - 3
    tagspans = sorted((t for t in g("tags") if y0 < t.y0 < end), key=lambda t: (round(t.base), t.x0))
    tags = [w for t in tagspans for w in t.s.split()]
    stop = min((t.y0 for t in tagspans), default=end) - 1
    inside = lambda o: y0 < (o.y0 + o.y1) / 2 < stop
    items = [i for i in g("items") if inside(i)]
    figs = [f for f in g("figs") if inside(f[0])]
    blocks, items = build_blocks(items, figs, *([r for r in g(k) if inside(r)]
                                               for k in ("rules", "greys", "boxes")))
    images = []
    for b in reading_order([b for b in blocks if b["kind"] == "figure"]):
        name = f"images/{head['id']}-fig{len(images) + 1}.png"
        w, h = save_figure(book, b["xref"], outdir / name)
        images.append(dict(file=name, width=w, height=h))
        b["file"] = name
        b["tex"] = b["plain"] = f"![figure]({name})"

    descriptive = "descriptive" in tags
    raw, alink = key
    ans = parse_answer(raw)
    numeric = isinstance(ans, (int, float, dict)) and not isinstance(ans, bool)
    labels = [] if descriptive or numeric else split_options(items, blocks)
    for style in ("abcdef", "123456"):
        if not labels and isinstance(ans, list) and not inline_options(
                *join_blocks([], make_rows(list(items)) if items else []))[2]:
            labels = split_options(items, blocks, style)
    parts = {id(l): ([], []) for l in labels}
    stem_i, stem_b = [], []
    lab_ids = set(map(id, labels))
    first = min((l.base for l in labels), default=9e9)
    last = max((l.base for l in labels), default=9e9)
    rows = make_rows([i for i in items if id(i) not in lab_ids])
    left = min((l.x0 for l in labels), default=0)
    trailing = False
    for r in rows:
        if labels and r["base"] > last + 6 and r["x0"] < left + 8:
            trailing = True  # paragraph after the option list
        if trailing or r["base"] < first - 5:
            stem_i += r["items"]
            continue
        for i in r["items"]:
            o = owner(labels, i.x0, r["base"])
            if i.kind == "node" and i.y1 - i.y0 > 17:  # tall maths belongs to the label beside it
                beside = [l for l in labels if i.y0 < l.base < i.y1 + 2 and l.x0 < i.x0]
                if beside:
                    x = max(l.x0 for l in beside)
                    o = min((l for l in beside if l.x0 == x), key=lambda l: abs(l.base - 3 - i.yc))
            (parts[id(o)][0] if o else stem_i).append(i)
    for b in blocks:
        o = None
        if labels:
            hit = [l for l in labels if b["y0"] - 4 <= l.base <= b["y1"] + 8 and l.x0 <= b["x0"]]
            o = max(hit, key=lambda l: (round(l.x0 / 9), -min(abs(l.base - b["y1"]), abs(
                l.base - (b["y0"] + b["y1"]) / 2)))) if hit else owner(labels, b["x0"], b["y0"])
        (parts[id(o)][1] if o else stem_b).append(b)
    options = []
    for k, l in enumerate(labels):
        its, blk = parts[id(l)]
        rs = make_rows(its) if its else []
        for r in rs:
            r["narrow"] = True
        tex, plain = join_blocks(blk, rs)
        options.append(dict(label="ABCDEF"[k], text=tex, text_plain=plain,
                            images=[b["file"] for b in blk if b["kind"] == "figure"]))
    tex, plain = join_blocks(stem_b, make_rows(stem_i) if stem_i else [])
    shot = f"images/{head['id']}-question.png"
    if draw is not None:
        draw.append((y0 + 1, stop, str(outdir / shot)))

    topic, exam = parse_exam(head["title"])
    if not options and isinstance(ans, list):
        tex, plain, options = code_options(blocks, tex, plain) or inline_options(tex, plain)
    qid = re.search(r"\.in/(\d+)", head["url"]).group(1)
    marks = 1 if "one-mark" in tags else 2 if "two-marks" in tags else None
    return dict(
        id=head["id"], go_id=int(qid), title=head["title"], topic=topic, exam=exam,
        type=question_type(ans, raw, tags, options), marks=marks,
        question=tex, question_plain=plain, options=options,
        options_in_image=isinstance(ans, list) and not options and bool(images),
        answer=ans, answer_raw=raw,
        images=images, question_image=shot,
        code_blocks=[b["code"] for b in reading_order(blocks)
                     if b["kind"] == "code"],
        tables=[b["rows"] for b in sorted(blocks, key=lambda b: b["y0"]) if b["kind"] == "table"],
        tags=tags, url=head["url"], answer_url=alink,
        pdf_page=head["page"] + 1)


def plain_of(tex):
    """A readable plain version of corrected text."""
    s = re.sub(r"\\(?:text|textbf|mathbb|underline|overline)\{([^{}]*)\}", r"\1", tex)
    s = re.sub(r"\\d?frac\{([^{}]*)\}\{([^{}]*)\}", r"(\1)/(\2)", s)
    s = re.sub(r"\\(?:left|right|limits|displaystyle|quad|,|;)", " ", s)
    s = re.sub(r"\\([A-Za-z]+)", r"\1", s)
    return re.sub(r" {2,}", " ", re.sub(r"\\(.)", r"\1", s.replace("$", "")))


def correct(q, fix):
    """Apply one entry of corrections.json, checked by eye against the PDF.

    replace: [[field, old, new], ...]; set: {field: text}; field is "question" or an option label;
    options: {label: text} supplies a list the PDF only has inside other text;
    show_original: the app shows the picture of the question next to the text."""
    def put(field, text):
        o = q if field == "question" else next(o for o in q["options"] if o["label"] == field)
        name = "question" if field == "question" else "text"
        o[name], o[name + "_plain"] = text, plain_of(text)
    get = lambda field: q["question"] if field == "question" else \
        next(o["text"] for o in q["options"] if o["label"] == field)
    if "options" in fix:
        q["options"] = [dict(label=k, text=v, text_plain=plain_of(v), images=[])
                        for k, v in fix["options"].items()]
    for field, old, new in fix.get("replace", []):
        if get(field).count(old) != 1:
            raise RuntimeError(f"{q['id']} {field}: correction {old!r} fits {get(field).count(old)} times")
        put(field, get(field).replace(old, new))
    for field, text in fix.get("set", {}).items():
        put(field, text)
    for name in ("title", "topic", "exam", "type"):
        if name in fix:
            q[name] = fix[name]
    q["show_original"] = bool(fix.get("show_original"))
    q["corrected"] = True


def apply_corrections(slug, questions):
    fixes = json.loads((Path(__file__).parent / "corrections.json").read_text("utf-8"))
    for q in questions:
        q["show_original"] = False
        fix = fixes.get(f"{slug}:{q['id']}")
        if fix:
            correct(q, fix)
    missing = {k for k in fixes if k.startswith(slug + ":")} - {f"{slug}:{q['id']}" for q in questions}
    if missing:
        raise RuntimeError(f"corrections for unknown questions: {sorted(missing)}")


def render_batch(pdf, jobs):
    book = Book(pdf, {})
    for y0, y1, path in jobs:
        render(book, y0, y1, path)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--subject", required=True, help='chapter title, e.g. "Compiler Design"')
    ap.add_argument("--pdfs", default=ROOT / "pdfs", type=Path)
    ap.add_argument("--out", default=ROOT / "data", type=Path)
    ap.add_argument("--no-render", action="store_true",
                    help="skip the question screenshots (much faster while iterating)")
    a = ap.parse_args()
    glyphs = json.loads((Path(__file__).parent / "glyphs.json").read_text("utf-8"))
    for pdf in sorted(a.pdfs.glob("*.pdf")):
        book = Book(pdf, glyphs)
        loc = locate(book, a.subject)
        if loc:
            break
    else:
        sys.exit(f"No chapter called {a.subject!r} in {a.pdfs}")
    first, last, chap, count = loc
    print(f"{pdf.name}: chapter {chap}, pages {first + 1}-{last + 1}, {count} questions declared")
    slug = re.sub(r"[^a-z0-9]+", "-", a.subject.lower()).strip("-")
    out = a.out / slug
    (out / "images").mkdir(parents=True, exist_ok=True)
    heads = [h for h in find_questions(book, first, last) if h["id"].startswith(chap + ".")]
    keys = answer_keys(book, first, last, chap)
    qs, shots = [], []
    for h, nxt in zip(heads, heads[1:] + [None]):
        y_end = nxt["y"] if nxt else (last + 1) * PAGE - 1
        qs.append(extract_question(book, h, y_end, keys.get(h["id"], ("", None)), out,
                                   shots))
    apply_corrections(slug, qs)
    doc = dict(subject=a.subject, exam="GATE CSE 2027 edition",
               source=dict(pdf=pdf.name, sha256=hashlib.sha256(pdf.read_bytes()).hexdigest(),
                           release="https://github.com/GATEOverflow/GO-PDFs/releases/tag/gatecse-2027",
                           pages=[first + 1, last + 1]),
               declared_count=count, count=len(qs), questions=qs)
    (out / "questions.json").write_text(json.dumps(doc, ensure_ascii=False, indent=2), "utf-8")
    if not a.no_render:
        n = 4  # processes
        with ProcessPoolExecutor(n) as pool:
            size = -(-len(shots) // n)
            for f in [pool.submit(render_batch, str(pdf), shots[k:k + size])
                      for k in range(0, len(shots), size)]:
                f.result()
    print(f"wrote {len(qs)} questions to {out}")
    if book.unknown:
        print(f"WARNING: {len(book.unknown)} unlabelled glyphs, shown as ⟦hash⟧. "
              "Run tools/label_glyphs.py")


if __name__ == "__main__":
    main()
