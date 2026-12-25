"""Two-dimensional maths: turns positioned glyphs and rules into LaTeX nodes.

structure() is given the glyphs of one question. Whatever needs more than one line of
layout (fractions, roots, overlines, matrices, limits, nested scripts) is replaced by a
single "node" item carrying (latex, plain); simple glyphs are returned untouched, and
extract.py strings them together with the surrounding text.
"""
import re

OPEN = {"(": "(", "[": "[", "{": r"\{", "⌈": r"\lceil", "⌊": r"\lfloor", "|": "|", "∥": r"\|"}
CLOSE = {")": ")", "]": "]", "}": r"\}", "⌉": r"\rceil", "⌋": r"\rfloor", "|": "|", "∥": r"\|"}
PIECES = {**dict.fromkeys("⎛⎜⎝", "("), **dict.fromkeys("⎞⎟⎠", ")"), **dict.fromkeys("⎡⎢⎣", "["),
          **dict.fromkeys("⎤⎥⎦", "]"), **dict.fromkeys("⎧⎨⎩", "{"), **dict.fromkeys("⎫⎬⎭", "}")}
MATRIX = {"(": "pmatrix", "[": "bmatrix", "|": "vmatrix", "∥": "Vmatrix", "{": "Bmatrix"}
BIGOPS = {"∑": r"\sum", "∏": r"\prod", "⋃": r"\bigcup", "∫": r"\int"}
WORDOPS = ("limsup", "liminf", "argmax", "argmin", "lim", "max", "min", "sup", "inf")


class Layout:
    """Item is extract.Item; run(seq) and plain(seq) render one flat, sorted sequence."""

    def __init__(self, Item, run, plain):
        self.Item, self.run, self.plain = Item, run, plain

    # ------------------------------------------------------------ helpers
    def node(self, x0, x1, y0, y1, base, tex, plain, script=False, floating=False):
        it = self.Item("node", x0, x1, y0, y1, base, (tex, plain), "", script)
        it.size = "float" if floating else 9.8  # float: main or script size, not known yet
        return it

    def settle(self, els, extra=()):
        """Decide whether small nodes sit on the line or are super/subscripts of it."""
        for n in els:
            if n.size != "float":
                continue
            near = [o for o in list(els) + list(extra) if o is not n and not o.script
                    and o.size != "float" and abs(o.base - n.base) < 13
                    and -60 < o.x0 - n.x1 < 60 + n.x1 - n.x0]
            n.script = bool(near) and min(abs(o.base - n.base) for o in near) > 2.5
            n.size = 9.8

    def flat(self, els):
        """(latex, plain) of elements forming one line."""
        els = self.pieces(els)
        els = self.delimiters(els)
        els = self.limits(els)
        els = self.corners(els)
        self.settle(els)
        els = self.nested(els)
        els.sort(key=lambda e: e.x0)
        main = [e for e in els if not e.script] or None
        if main is None:  # everything is small: the first element sets the line
            base = els[0].base
        else:
            bases = sorted(e.base for e in main)
            base = bases[len(bases) // 2]
        for e in els:
            up = base - e.base
            e.level = 0
            if e.script and (main or abs(up) > 1.7):
                e.level = 1 if up > 1.5 else -1 if up < -0.6 else 0
        return self.run(els), self.plain(els)

    def lines(self, els):
        """Split stacked elements into lines by baseline; scripts join the nearest line."""
        main = [e for e in els if not e.script and e.size != "float"]
        step = 7.5
        if not main:
            main, step = list(els), 5.6
        else:
            main += [e for e in els if e.size == "float"]
        out = []
        for e in sorted(main, key=lambda e: e.base):
            if out and e.base - out[-1][-1].base < step:
                out[-1].append(e)
            else:
                out.append([e])
        ids = set(map(id, main))
        bases = [sorted(e.base for e in l)[len(l) // 2] for l in out]
        for e in els:
            if id(e) not in ids:
                k = min(range(len(out)), key=lambda k: abs(bases[k] - e.base) + (2 if e.base > bases[k] else 0))
                out[k].append(e)
        return out

    # ------------------------------------------------------------ passes
    def pieces(self, els):
        """Join the stacked parts that tall brackets are drawn with."""
        parts = [e for e in els if e.kind == "glyph" and (e.s in PIECES or e.s == "⎪")]
        if not parts:
            return els
        ids = set(map(id, parts))
        rest = [e for e in els if id(e) not in ids]
        groups = []
        for e in sorted(parts, key=lambda e: e.y0):
            for g in groups:
                ended = e.s in "⎛⎞⎡⎤⎧⎫" and any(p.s in "⎝⎠⎣⎦⎩⎭" for p in g)
                if not ended and e.x0 < g[0].x1 + 1.5 and e.x1 > g[0].x0 - 1.5 and e.y0 - max(p.y1 for p in g) < 4 \
                        and (e.s == "⎪" or g[0].s == "⎪" or PIECES[e.s] == PIECES.get(g[0].s)):
                    g.append(e)
                    break
            else:
                groups.append([e])
        for g in groups:
            ch = next((PIECES[p.s] for p in g if p.s in PIECES), "|")
            y0, y1 = min(p.y0 for p in g), max(p.y1 for p in g)
            n = self.Item("glyph", min(p.x0 for p in g), max(p.x1 for p in g), y0, y1,
                          (y0 + y1) / 2 + 3, ch, "symbol", False)
            rest.append(n)
        return rest

    def bars(self, els):
        """Overline fragments -> [(x0, x1, y)] and the other elements."""
        parts = sorted((e for e in els if e.kind == "glyph" and e.s == "¯"), key=lambda e: (e.y0, e.x0))
        ids = set(map(id, parts))
        out = []
        for e in parts:
            for b in out:
                if abs(b[2] - e.y0) < 0.6 and e.x0 < b[1] + 1.2 and e.x1 > b[0] - 1.2:
                    b[0], b[1] = min(b[0], e.x0), max(b[1], e.x1)
                    break
            else:
                out.append([e.x0, e.x1, e.y0])
        return out, [e for e in els if id(e) not in ids]

    def underlines(self, els):
        """Rows of touching minus shapes right under some letters are an underline."""
        runs = []
        for e in sorted((e for e in els if e.kind == "glyph" and e.s in "−–"), key=lambda e: e.x0):
            for r in runs:
                if abs(r[-1].y0 - e.y0) < 0.5 and -4 < e.x0 - r[-1].x1 < 0.8:
                    r.append(e)
                    break
            else:
                runs.append([e])
        for r in runs:
            x0, x1, y = r[0].x0, max(e.x1 for e in r), r[0].y0
            if len(r) < 2:
                continue
            above = [e for e in els if all(e is not o for o in r) and x0 - 1 <= e.xc <= x1 + 1
                     and -3 < y - e.y1 < 4.5 and e.yc < y - 1]
            if not above:
                continue
            base = self.baseline(above)
            above = [e for e in els if all(e is not o for o in r) and x0 - 1 <= e.xc <= x1 + 1
                     and abs(e.base - base) < (8 if e.script else 2.5) and e.yc < y]
            els = self.drop(els, r + above)
            t, p = self.flat(above)
            els.append(self.node(x0, x1, min(e.y0 for e in above), y + 0.5, base,
                                 r"\underline{%s}" % t, "_%s_" % p))
        return els

    def rules(self, els, rules):
        """Fractions, roots and overlines, innermost first. -> elements, unused rules."""
        bars, els = self.bars(els)
        els = self.underlines(els)
        vert = [r for r in rules if r.width < 2]
        todo = [(b[1] - b[0], -b[2], b[0], b[1], b[2], None) for b in bars]
        for r in rules:
            touching = any(abs(v.x0 - x) < 2 and v.y0 - 2 <= r.y0 <= v.y1 + 2 for v in vert
                           for x in (r.x0, r.x1)) or \
                any(r.x0 < v.x0 < r.x1 and v.y0 - 2 <= r.y0 <= v.y1 + 2 for v in vert)
            if r.height < 2 and r.width >= 2 and not touching:
                todo.append((r.width, -r.y0, r.x0, r.x1, r.y0, r))
        used = set()
        for _w, _y, x0, x1, y, r in sorted(todo, key=lambda t: t[:2]):
            root = next((e for e in els if e.kind == "glyph" and e.s == "√"
                         and abs(e.x1 - x0) < 2 and abs(e.y0 - y) < 2), None)
            below = self.reach(els, x0, x1, y, +1, 0.2 if r is None or root else 1.5)
            if root:
                inner = [e for e in below if e is not root and e.y0 < root.y1 + 1]
                if not inner:
                    continue
                index = [e for e in els if e.kind == "glyph" and e.script and e not in inner
                         and root.x0 - 3 < e.xc < root.x0 + 5 and e.yc < root.yc
                         and e.y1 > root.y0 - 2 and e.s.isdigit()] if root.y1 - root.y0 > 8 else []
                els = self.drop(els, inner + index + [root])
                small = all(e.script for e in inner)
                base = self.baseline(inner)
                t, p = self.flat(inner)
                deg = "[%s]" % "".join(e.s for e in index) if index else ""
                els.append(self.node(min([root.x0] + [e.x0 for e in index]), max(x1, max(e.x1 for e in inner)),
                                     root.y0, root.y1, base, r"\sqrt%s{%s}" % (deg, t), "√(%s)" % p, small))
            else:
                above = self.reach(els, x0, x1, y, -1) if r is not None else []
                if above and below:
                    span = [min(e.x0 for e in above + below), max(e.x1 for e in above + below)]
                    if min(span[0] - x0, x1 - span[1]) > 3 or max(span[0] - x0, x1 - span[1]) > 7.5:
                        continue  # a table line, not a fraction bar
                    els = self.drop(els, above + below)
                    small = all(e.script or e.size == "float" for e in above + below)
                    y0, y1 = min(e.y0 for e in above), max(e.y1 for e in below)
                    (a, pa), (b, pb) = self.stack(above), self.stack(below)
                    els.append(self.node(x0, x1, y0, y1, y + (2.1 if small and self.raised(els, x0, y) else 2.9),
                                         r"\%s{%s}{%s}" % ("frac" if small else "dfrac", a, b),
                                         f"({pa})/({pb})" if len(pa) + len(pb) > 2 else f"{pa}/{pb}",
                                         floating=small))
                elif below and (r is None or not above and x1 - x0 < 200 and
                                abs(min(e.x0 for e in below) - x0) < 2 and
                                abs(max(e.x1 for e in below) - x1) < 2):
                    inner = [e for e in below if e.y0 - y < (6 if r is None else 3)]
                    if not inner:
                        continue
                    els = self.drop(els, below)
                    small = all(e.script for e in below)
                    base = self.baseline(below)
                    t, p = self.flat(below)
                    els.append(self.node(x0, x1, y, max(e.y1 for e in below), base,
                                         r"\overline{%s}" % t, "%s̅" % p if len(p) == 1 else "¯(%s)" % p, small))
                elif r is None:  # a lone piece is a minus sign after all
                    els.append(self.Item("glyph", x0, x1, y, y + 0.4, y + 3, "−", "symbol", x1 - x0 < 5.5))
                    continue
                else:
                    continue
            if r is not None:
                used.add(id(r))
        return els, [r for r in rules if id(r) not in used]

    @staticmethod
    def raised(els, x, y):
        return False

    @staticmethod
    def baseline(els):
        main = [e for e in els if not e.script] or els
        b = sorted(e.base for e in main)
        return b[len(b) // 2]

    @staticmethod
    def drop(els, gone):
        ids = set(map(id, gone))
        return [e for e in els if id(e) not in ids]

    @staticmethod
    def reach(els, x0, x1, y, side, slack=1.5):
        """Elements stacked directly above (side -1) or below (+1) a bar."""
        near = [e for e in els if x0 - slack <= e.xc <= x1 + slack and side * (e.yc - y) > 0
                and e.x0 > x0 - 4 and e.x1 < x1 + 4]
        start = lambda e: e.y0 if side > 0 else e.y1
        near.sort(key=lambda e: side * start(e))
        if not near or side * (start(near[0]) - y) > (4.4 if near[0].script else 6.5):
            return []
        # the line nearest to the bar; whatever belongs to a line further away is left alone
        head = near[0]
        for e in near:
            if side * (start(e) - start(head)) < 6 and e.script <= head.script and \
                    (e.script < head.script or side * (e.base - head.base) > 0 and side > 0):
                head = e
        got, edge = [], y
        for e in near:
            if side * (start(e) - edge) > (6.5 if not got else 1.2):
                break
            if abs(e.base - head.base) > ((8 if e.script else 6) if e.script == head.script else 9):
                continue
            got.append(e)
            end = e.y1 if side > 0 else e.y0
            edge = max(edge, end) if side > 0 else min(edge, end)
        if side < 0 and got and all(e.kind == "glyph" and e.s in "_√" for e in got):
            return []
        return got

    def stack(self, els):
        rows = self.lines(els)
        if len(rows) == 1:
            return self.flat(els)
        got = [self.flat(r) for r in rows]
        return (r"\begin{gathered}%s\end{gathered}" % r" \\ ".join(g[0] for g in got),
                " ".join(g[1] for g in got))

    def delimiters(self, els):
        """Tall brackets: \\left..\\right, binomials, matrices and cases."""
        tall = lambda e: e.kind == "glyph" and e.y1 - e.y0 > (9.4 if e.script else 13.3)
        done = set()
        while True:
            opens = sorted((e for e in els if tall(e) and e.s in OPEN and id(e) not in done),
                           key=lambda e: (-e.x0))
            if not opens:
                return els
            a = opens[0]
            done.add(id(a))
            h = a.y1 - a.y0
            ends = [e for e in els if tall(e) and e.s in CLOSE and e.x0 > a.x0 + 1
                    and abs(e.yc - a.yc) < 3 and abs(e.y1 - e.y0 - h) < 5
                    and (a.s not in "|∥" or e.s == a.s)]
            b = min(ends, key=lambda e: e.x0) if ends else None
            if b is None and a.s != "{":
                continue
            inside = [e for e in els if e is not a and e is not b and e.xc > a.xc
                      and a.y0 - 3 < e.yc < a.y1 + 3 and (b is None or e.xc < b.xc)]
            if b is None:  # cases run to the right while things stay close together
                inside.sort(key=lambda e: e.x0)
                keep, edge = [], a.x1
                for e in inside:
                    if e.x0 - edge > 45:
                        break
                    keep.append(e)
                    edge = max(edge, e.x1)
                inside = keep
            if not inside:
                continue
            rows = self.lines(inside)
            els = self.drop(els, inside + [a] + ([b] if b else []))
            small = all(e.script or e.size == "float" for e in inside) and (h < 13 or False)
            x1 = b.x1 if b else max(e.x1 for e in inside)
            if len(rows) == 1 and b:
                t, p = self.flat(inside)
                tex = r"\left%s %s \right%s" % (OPEN[a.s], t, CLOSE[b.s])
                plain = a.s + p + b.s
            else:
                tex, plain = self.grid(rows, a.s, b.s if b else "")
            els.append(self.node(a.x0, x1, a.y0, a.y1, a.yc + 2.9, tex, plain, floating=small))

    def grid(self, rows, left, right):
        chunks = []
        for r in rows:
            cells = []
            for e in sorted(r, key=lambda e: e.x0):
                if cells and e.x0 - max(o.x1 for o in cells[-1]) < 6.6:
                    cells[-1].append(e)
                else:
                    cells.append([e])
            chunks.append(cells)
        cols = []  # x intervals shared by the rows
        for lo, hi in sorted((min(e.x0 for e in c), max(e.x1 for e in c)) for r in chunks for c in r):
            if cols and lo < cols[-1][1] + 1:
                cols[-1][1] = max(cols[-1][1], hi)
            else:
                cols.append([lo, hi])
        table = []
        for r in chunks:
            line = [[] for _ in cols]
            for c in r:
                x = min(e.x0 for e in c)
                line[max(k for k, (lo, _hi) in enumerate(cols) if lo <= x + 0.01)] += c
            table.append([self.flat(c) if c else ("", "") for c in line])
        plain = (left or "") + "; ".join(" ".join(c[1] for c in r if c[1]) for r in table) + (right or "")
        if len(cols) == 1 and len(rows) == 2 and left == "(" and right == ")" and \
                abs(self.baseline(rows[1]) - self.baseline(rows[0])) < 16.5:
            return r"\%s{%s}{%s}" % ("binom" if all(e.script for r in rows for e in r) else "dbinom", table[0][0][0], table[1][0][0]), \
                "C(%s, %s)" % (table[0][0][1], table[1][0][1])
        body = r" \\ ".join(" & ".join(c[0] for c in r) for r in table)
        same = (left, right) in (("(", ")"), ("[", "]"), ("|", "|"), ("∥", "∥"), ("{", "}"))
        if not right:
            env = "cases"
            if len(cols) > 2:
                return r"\left\{\begin{array}{%s}%s\end{array}\right." % ("l" * len(cols), body), plain
        elif same:
            env = MATRIX[left]
        else:
            return r"\left%s\begin{matrix}%s\end{matrix}\right%s" % (OPEN[left], body, CLOSE[right]), plain
        return r"\begin{%s}%s\end{%s}" % (env, body, env), plain

    def limits(self, els):
        """Limits set directly above and below sums, products, lim, max ..."""
        ops = [([e], BIGOPS[e.s], e.s) for e in els if e.kind == "glyph" and e.s in BIGOPS
               and not e.script and e.s != "∫"]
        letters = sorted((e for e in els if e.kind == "glyph" and e.style == "roman" and not e.script),
                         key=lambda e: e.x0)
        for i, e in enumerate(letters):
            word = [e]
            for o in letters[i + 1:]:
                if abs(o.base - e.base) < 1.5 and -1 < o.x0 - word[-1].x1 < 3.2:
                    word.append(o)
            text = "".join(o.s for o in word)
            before = [o for o in letters[:i] if abs(o.base - e.base) < 1.5 and -1 < e.x0 - o.x1 < 1.5]
            if before:
                continue
            for w in WORDOPS:
                if text.startswith(w) and (len(word) == len(w) or word[len(w)].x0 - word[len(w) - 1].x1 > 1):
                    ops.append((word[:len(w)], r"\operatorname*{%s}" % w if w.startswith("arg") else "\\" + w, w))
                    break
        for op in [e for e in els if e.kind == "glyph" and e.s == "∫"]:
            els = self.integral(els, op)
        for op, tex, plain in ops:
            if any(all(o is not e for e in els) for o in op):
                continue
            x0, x1 = min(o.x0 for o in op), max(o.x1 for o in op)
            y0, y1 = min(o.y0 for o in op), max(o.y1 for o in op)
            got = {}
            for side in (-1, 1):
                if side < 0 and len(op) > 1:
                    continue
                near = [e for e in els if (e.script or e.size == "float") and all(e is not o for o in op) and
                        (y1 - 1 < e.yc < y1 + 9 and e.y0 > y1 - 2.2 if side > 0 else y0 - 9 < e.yc < y0 + 1)]
                near.sort(key=lambda e: e.x0)
                seed = [e for e in near if x0 - 1 < e.xc < x1 + 1]
                if not seed:
                    continue
                run, grew = list(seed), True
                while grew:
                    grew = False
                    lo, hi = min(e.x0 for e in run), max(e.x1 for e in run)
                    for e in near:
                        if all(e is not r for r in run) and e.x0 < hi + 3 and e.x1 > lo - 3:
                            run.append(e)
                            grew = True
                got[side] = run
            # scripts set beside the sign reach further right than left of it
            allx = [e for r in got.values() for e in r]
            if not allx:
                continue
            lower = got.get(1)
            if lower and len(op) == 1 and min(e.x0 for e in lower) > (x0 + x1) / 2:
                continue
            els = self.drop(els, allx + op)
            s, p = tex + r"\limits", plain
            for side, mark in ((1, "_"), (-1, "^")):
                if side in got:
                    a, b = self.stack(got[side])
                    s += "%s{%s}" % (mark, a)
                    p += "%s(%s)" % (mark, b)
            els.append(self.node(min([x0] + [e.x0 for e in allx]), max([x1] + [e.x1 for e in allx]),
                                 min([y0] + [e.y0 for e in allx]), max([y1] + [e.y1 for e in allx]),
                                 self.baseline(op), s, p))
        return els

    def integral(self, els, op):
        """The bounds of an integral sign sit to its right, far above and below the line."""
        got = {}
        for side in (1, -1):
            near = [e for e in els if (e.script or e.size == "float") and e is not op and e.x0 > op.x0 - 0.5
                    and (op.y1 - 7 < e.yc < op.y1 + 6 if side > 0 else op.y0 - 6 < e.yc < op.y0 + 7)]
            run, edge = [], op.x1 + 1.5
            for e in sorted(near, key=lambda e: e.x0):
                if e.x0 > edge + 2.6:
                    break
                run.append(e)
                edge = max(edge, e.x1)
            if run:
                got[side] = run
        if not got:
            return els
        gone = [e for r in got.values() for e in r]
        els = self.drop(els, gone + [op])
        tex, plain = r"\int", "∫"
        for side, mark in ((1, "_"), (-1, "^")):
            if side in got:
                a, b = self.flat(got[side])
                tex += "%s{%s}" % (mark, a)
                plain += "%s(%s)" % (mark, b)
        if op.y1 - op.y0 > 20:
            tex = r"{\displaystyle%s}" % tex
        els.append(self.node(op.x0, max(e.x1 for e in gone), min([op.y0] + [e.y0 for e in gone]),
                             max([op.y1] + [e.y1 for e in gone]), op.base, tex, plain))
        return els

    def corners(self, els):
        """Scripts at the corners of tall brackets and fractions, too far off for the line."""
        for n in [e for e in els if e.kind == "node" and e.y1 - e.y0 > 17]:
            for side, mark in ((1, "_"), (-1, "^")):
                run, edge = [], n.x1
                for e in sorted(els, key=lambda e: e.x0):
                    if e is n or not (e.script or e.size == "float") or e.x0 < n.x1 - 3 or e.x0 > edge + (4.6 if side < 0 and not run else 2.2):
                        continue
                    if n.y1 - 9 < e.yc < n.y1 + 5 if side > 0 else n.y0 - 5 < e.yc < n.y0 + 9:
                        run.append(e)
                        edge = max(edge, e.x1)
                if run:
                    els = self.drop(els, run)
                    t, p = self.flat(run)
                    n.s = (n.s[0] + "%s{%s}" % (mark, t), n.s[1] + "%s(%s)" % (mark, p))
                    n.x1 = max(n.x1, edge)
        return els

    def nested(self, els):
        """Scripts of scripts: x^{n^2}, 2^{\\frac{n}{2}+1}. Plain scripts are left alone."""
        small = sorted((e for e in els if e.script), key=lambda e: e.x0)
        main = [e for e in els if not e.script]
        if not main or len(small) < 2:
            return els
        groups = []
        for e in small:
            left = [m for m in main if m.x0 < e.x0 and -5 < m.base - e.base < 6 + (m.y1 - m.y0) / 2]
            ref = min(left, key=lambda m: abs(e.x0 - m.x1) + abs(m.base - e.base) / 2) if left \
                else min(main, key=lambda m: abs(m.x0 - e.x0) + 3 * abs(m.base - e.base))
            side = ref.base - e.base > 0.6 if e.kind == "glyph" else ref.base - e.base > 0
            g = next((g for g in reversed(groups) if g[0] == side and -4 < e.x0 - max(o.x1 for o in g[1]) < 3.2
                      and (g[2] is ref or abs(g[2].base - ref.base) < 1.5)), None)
            if g:
                g[1].append(e)
            else:
                groups.append((side, [e], ref))
        for side, g, ref in groups:
            bases = [e.base for e in g]
            if len(g) < 2 or max(bases) - min(bases) < 1.7:
                continue
            axis_only = [e for e in g if e.kind == "glyph" and e.s in "−+=·*′"]
            if len(axis_only) == len(g):
                continue
            els = self.drop(els, g)
            first = next((e for e in g if e not in axis_only), g[0])
            for e in g:  # elements on the first one's line are its peers
                e.script = abs(e.base - first.base) > 1.7
            t, p = self.flat(g)
            n = self.node(min(e.x0 for e in g), max(e.x1 for e in g), min(e.y0 for e in g),
                          max(e.y1 for e in g), first.base, t, p, True)
            els.append(n)
        return els

    def structure(self, items, rules, cell=lambda y: 0):
        """-> (items with maths nodes, rules that are not part of maths).

        cell(y) tells apart tightly stacked answer options, which are laid out one by one."""
        texts = [i for i in items if i.kind == "text"]
        maths = [i for i in items if i.kind != "text"]
        whole = self.pieces(maths)
        tall = [i for i in whole if i.kind == "glyph" and i.y1 - i.y0 > 13.3]
        pairs = []
        for a in tall:
            ends = [b for b in tall if a.s in OPEN and b.s in CLOSE and b.x0 > a.x0 + 1
                    and abs(a.yc - b.yc) < 2]
            if ends:
                b = min(ends, key=lambda b: b.x0)
                pairs.append((a.x0 - 0.1, b.x1 + 0.1, a.y0, a.y1, cell(a.yc)))

        def home(i):  # a bracket keeps its contents; an overline belongs to what is under it
            for x0, x1, y0, y1, k in pairs:
                if x0 <= i.x0 and i.x1 <= x1 and y0 <= i.yc <= y1:
                    return k
            return cell(i.y0 + 5 if i.s == "¯" else i.base - 3)
        groups = {}
        for i in maths:
            groups.setdefault(home(i), []).append(i)
        out, left = [], []
        lines = {}
        for r in rules:
            root = next((i for i in maths if i.s == "√" and abs(i.x1 - r.x0) < 2 and abs(i.y0 - r.y0) < 2), None)
            lines.setdefault((home(root) if root else cell(r.y0)) if r.height < 2 and r.width < 200 else None, []).append(r)
        tall = lines.pop(None, [])
        for k, glyphs in groups.items():
            glyphs = self.pieces(glyphs)
            glyphs, rest = self.rules(glyphs, lines.pop(k, []) + tall)
            left += [r for r in rest if all(r is not t for t in tall)]
            glyphs = self.delimiters(glyphs)
            glyphs = self.limits(glyphs)
            glyphs = self.corners(glyphs)
            self.settle(glyphs, texts)
            out += self.nested(glyphs)
        return texts + out, left + tall + [r for rs in lines.values() for r in rs]


def join_scripts(seq):
    """Reorder runs of scripts so everything lowered comes first, then everything raised."""
    out, i = [], 0
    while i < len(seq):
        if not seq[i].level:
            out.append(seq[i])
            i += 1
            continue
        j = i + 1
        while j < len(seq) and seq[j].level and seq[j].x0 - max(o.x1 for o in seq[i:j]) < 4:
            j += 1
        run = seq[i:j]
        first = -1 if any(e.level < 0 for e in run) else 1
        # an x_1^2 pair starts at the same place; a^2_b typed one after the other does too
        out += [e for e in run if e.level == first] + [e for e in run if e.level != first]
        i = j
    return out


def tidy(tex):
    return re.sub(r"\s{2,}", " ", tex).strip()
