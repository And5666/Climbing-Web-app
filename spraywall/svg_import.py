"""Parse and validate an uploaded spray-wall SVG.

Admin resets only need an SVG: every generated hold is a
<g class="hold" data-hold-id="N"> whose first hold-shape path gives the
silhouette. We derive the ring centre and radius from that path's bounding
box, so a new build can be uploaded without a separate coordinates file.
"""

import re

MAX_SVG_BYTES = 5 * 1024 * 1024

_NUMBER = re.compile(r"[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?")
_VIEWBOX = re.compile(
    r'viewBox\s*=\s*"\s*([-+\d.]+)[ ,]+([-+\d.]+)[ ,]+'
    r'([-+\d.]+)[ ,]+([-+\d.]+)\s*"')
_GROUP = re.compile(
    r'<g\b[^>]*\bclass\s*=\s*"[^"]*\bhold\b[^"]*"[^>]*>.*?</g>',
    re.IGNORECASE | re.DOTALL)
_PATH = re.compile(r'<path\b[^>]*>', re.IGNORECASE | re.DOTALL)
_DATA_ID = re.compile(r'data-hold-id\s*=\s*"(\d+)"')
_HEX = re.compile(r'data-hex\s*=\s*"#[0-9a-fA-F]{3,8}"')


class SvgImportError(ValueError):
    pass


def _attr(tag, name):
    match = re.search(
        r'\b' + re.escape(name) + r'\s*=\s*"([^"]*)"', tag, re.I)
    return match.group(1) if match else ""


def _bbox(path_data):
    numbers = _NUMBER.findall(path_data)
    if len(numbers) < 6:
        return None
    values = [float(value) for value in numbers]
    xs = values[0::2]
    ys = values[1::2]
    if not xs or not ys:
        return None
    return min(xs), min(ys), max(xs), max(ys)


def parse_svg(text):
    """Return {width, height, holds: [{key,cx,cy,r,fill}]} or raise
    SvgImportError. Raises for scriptable or malformed SVG."""
    if not text or len(text.encode("utf-8")) > MAX_SVG_BYTES:
        raise SvgImportError("SVG is empty or larger than 5 MB.")
    lower = text.lower()
    for token in ("<script", "<foreignobject", "<!doctype", "<!entity",
                  "javascript:"):
        if token in lower:
            raise SvgImportError("SVG contains unsafe markup.")
    if re.search(r"\son[a-z]+\s*=", lower):
        raise SvgImportError("SVG contains event-handler attributes.")

    view_box = _VIEWBOX.search(text)
    if view_box:
        width = float(view_box.group(3))
        height = float(view_box.group(4))
    else:
        width_match = re.search(r'\bwidth\s*=\s*"([\d.]+)', text)
        height_match = re.search(r'\bheight\s*=\s*"([\d.]+)', text)
        width = float(width_match.group(1)) if width_match else 0
        height = float(height_match.group(1)) if height_match else 0
    if width < 100 or height < 100:
        raise SvgImportError("SVG needs a viewBox at least 100 x 100.")

    holds = []
    seen = set()
    for group in _GROUP.findall(text):
        id_match = _DATA_ID.search(group)
        if not id_match:
            continue
        key = int(id_match.group(1))
        if key in seen:
            raise SvgImportError(f"Duplicate hold id {key}.")
        shape = None
        for tag in _PATH.findall(group):
            if "hold-shape" in _attr(tag, "class"):
                shape = tag
                break
        if shape is None:
            continue
        box = _bbox(_attr(shape, "d"))
        if box is None:
            continue
        min_x, min_y, max_x, max_y = box
        hold_width = max_x - min_x
        hold_height = max_y - min_y
        if hold_width < 2 or hold_height < 2:
            continue
        fill = ""
        hex_match = _HEX.search(group)
        if hex_match:
            fill = hex_match.group(0).split("=", 1)[1].strip('" ')
        else:
            fill_attr = _attr(shape, "fill")
            if fill_attr.startswith("#"):
                fill = fill_attr
        holds.append({
            "key": key,
            "cx": round((min_x + max_x) / 2, 2),
            "cy": round((min_y + max_y) / 2, 2),
            "r": round(max(hold_width, hold_height) / 2, 2),
            "fill": fill[:7],
        })
        seen.add(key)
    if len(holds) < 2:
        raise SvgImportError(
            "No hold groups found. Expected <g class=\"hold\" data-hold-id=\"N\">.")
    holds.sort(key=lambda row: row["key"])
    return {
        "width": int(round(width)),
        "height": int(round(height)),
        "holds": holds,
    }
