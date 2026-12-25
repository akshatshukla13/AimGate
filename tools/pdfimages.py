"""Reliable image placement for GATE Overflow PDFs.

PyMuPDF's get_image_info(xrefs=True) matches images by the digest of their *base*
image. Every maths glyph in these PDFs is a solid black base plus a transparency
mask that holds the shape, so same-sized glyphs ('+' and '⊕') collide. We instead
read the "/Name Do" operators, which are in the same order as get_image_info().
"""
import hashlib
import re

import pymupdf

_DO = re.compile(rb"/([^\s/<>\[\]()]+)\s+Do\b")


class Images:
    def __init__(self, doc):
        self.doc = doc
        self._memo = {}

    def placements(self, page):
        """[(xref, bbox, width_px, height_px)] in paint order."""
        info = page.get_image_info()
        if not info:
            return []
        names = {}
        for xref, smask, w, h, _bpc, _cs, _alt, name, *_ in page.get_images(full=True):
            names[name] = (xref, w, h)
        order = [names[n.decode()] for n in _DO.findall(page.read_contents())
                 if n.decode() in names]
        if len(order) != len(info):
            raise RuntimeError(f"page {page.number}: {len(order)} Do vs {len(info)} images")
        out = []
        for (xref, w, h), im in zip(order, info):
            if (w, h) != (im["width"], im["height"]):
                raise RuntimeError(f"page {page.number}: image order mismatch at xref {xref}")
            out.append((xref, pymupdf.Rect(im["bbox"]), w, h))
        return out

    def shape(self, xref):
        """(hash, gray pixmap of the visible shape, has_mask)."""
        if xref not in self._memo:
            smask = self.doc.extract_image(xref).get("smask", 0)
            pm = pymupdf.Pixmap(self.doc, smask or xref)
            if pm.colorspace is None or pm.colorspace.n != 1:
                pm = pymupdf.Pixmap(pymupdf.csGRAY, pm)
            h = hashlib.sha1(b"%d,%d," % (pm.w, pm.h) + bytes(pm.samples)).hexdigest()[:16]
            self._memo[xref] = (h, pm, bool(smask))
        return self._memo[xref]
