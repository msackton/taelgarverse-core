"""Native Photoshop coordinates and square addresses.

Kept equivalent to src/map-square-grid.mjs, with shared crop fixtures.
"""
import json
import math
import re
from pathlib import Path

GEOMETRY = json.loads((Path(__file__).resolve().parents[2] / "src/map-geometry.json").read_text(encoding="utf-8"))
SQUARE_GRID = GEOMETRY["squareGrid"]
LATITUDE = GEOMETRY["latitude"]


def square_cell(value):
    """Return the native x, y, and side length of a global or atlas square."""
    text = value.strip() if isinstance(value, str) else ""
    global_match = re.fullmatch(r"([0-9]{3})\.([0-9]{3})(?:/([0-3])([0-3]))?", text)
    atlas_match = re.fullmatch(r"([0-9]{2})\.([0-9]{2})\.([0-9])([0-9])(?:/([0-3])([0-3]))?", text)
    if global_match:
        row, column = (int(v)-1 for v in global_match.groups()[:2])
    elif atlas_match:
        box_row, box_column, inner_row, inner_column = map(int, atlas_match.groups()[:4])
        row = (box_row-1)*SQUARE_GRID["atlasCells"]+inner_row
        column = (box_column-1)*SQUARE_GRID["atlasCells"]+inner_column
    else:
        raise ValueError("Square locator must use RRR.CCC or RR.CC.rc, optionally followed by /rc with digits 0-3")
    fine_row, fine_column = (global_match or atlas_match).groups()[-2:]
    pixels = SQUARE_GRID["cellPixels"]
    x, y = column*pixels, row*pixels
    if not (0 <= x < SQUARE_GRID["width"] and 0 <= y < SQUARE_GRID["height"]):
        raise ValueError("Square locator is outside the map canvas")
    if fine_row is not None:
        pixels //= SQUARE_GRID["fineDivisions"]
        x += int(fine_column)*pixels
        y += int(fine_row)*pixels
    origin_x, origin_y = SQUARE_GRID["origin"]
    return x+origin_x, y+origin_y, pixels


def point_for_square(address):
    """Return the native x, y center of a square."""
    x, y, size = square_cell(address)
    return x + size/2, y + size/2


def square_at(x, y, fine=False):
    """Return the global and atlas addresses enclosing a native x, y point."""
    if not all(isinstance(value, (int, float)) and not isinstance(value, bool) for value in (x, y)):
        raise ValueError("Point must use numeric x,y coordinates")
    origin_x, origin_y = SQUARE_GRID["origin"]
    dx, dy = x-origin_x, y-origin_y
    if not (0 <= dx < SQUARE_GRID["width"] and 0 <= dy < SQUARE_GRID["height"]):
        raise ValueError("Point is outside the map canvas")
    pixels = SQUARE_GRID["cellPixels"]
    row, column = math.floor(dy/pixels), math.floor(dx/pixels)
    box_row, inner_row = divmod(row, SQUARE_GRID["atlasCells"])
    box_column, inner_column = divmod(column, SQUARE_GRID["atlasCells"])
    suffix = ""
    if fine:
        divisions = SQUARE_GRID["fineDivisions"]
        size = pixels/divisions
        suffix = f"/{math.floor(dy/size) % divisions}{math.floor(dx/size) % divisions}"
    return {"global": f"{row+1:03d}.{column+1:03d}{suffix}",
            "atlas": f"{box_row+1:02d}.{box_column+1:02d}.{inner_row}{inner_column}{suffix}"}


def latitude_at_y(y):
    return (LATITUDE["equatorY"]-y)/LATITUDE["pixelsPerDegree"]


def y_at_latitude(degrees):
    return LATITUDE["equatorY"]-degrees*LATITUDE["pixelsPerDegree"]


def square_range_bounds(top_left, bottom_right):
    x, y, first_pixels = square_cell(top_left)
    last_x, last_y, last_pixels = square_cell(bottom_right)
    if first_pixels != last_pixels:
        raise ValueError("Use two square locators at the same subdivision level for a crop")
    if last_x < x or last_y < y:
        raise ValueError("Bottom-right square must be below and right of the top-left square")
    return [x, y, last_x+last_pixels, last_y+last_pixels]


def pixel_bounds(top_left=None, bottom_right=None, *, rect=None):
    """Return Pillow-style exclusive pixel bounds, or None for the full canvas."""
    if rect is not None:
        if top_left is not None or bottom_right is not None:
            raise ValueError("Choose either --rect or square endpoints")
        text = rect.strip() if isinstance(rect, str) else ""
        match = re.fullmatch(r"([0-9]+)\s*,\s*([0-9]+)\s*,\s*([0-9]+)\s*,\s*([0-9]+)", text)
        if not match:
            raise ValueError("Pixel rectangle must use non-negative integers in x,y,width,height order")
        x, y, width, height = map(int, match.groups())
        if width == 0 or height == 0:
            raise ValueError("Pixel rectangle width and height must be positive")
        return [x, y, x+width, y+height]
    if top_left is None:
        if bottom_right is not None:
            raise ValueError("Pass --top-left with --bottom-right")
        return None
    return square_range_bounds(top_left, top_left if bottom_right is None else bottom_right)
