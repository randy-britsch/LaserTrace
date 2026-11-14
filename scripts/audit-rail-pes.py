"""Independently check a research PES against fitted protected openings.

Usage: PYTHONPATH=<pyembroidery source> python3 scripts/audit-rail-pes.py file.pes report.json
This diagnostic does not establish physical sewability.
"""

import collections
import json
import sys

import pyembroidery
from pyembroidery.EmbConstant import COMMAND_MASK, STITCH


def cross(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def intersects(a, b, c, d):
    if max(a[0], b[0]) < min(c[0], d[0]) or max(c[0], d[0]) < min(a[0], b[0]):
        return False
    if max(a[1], b[1]) < min(c[1], d[1]) or max(c[1], d[1]) < min(a[1], b[1]):
        return False
    return cross(a, b, c) * cross(a, b, d) <= 0 and cross(c, d, a) * cross(c, d, b) <= 0


def inside(point, polygon):
    result = False
    for a, b in zip(polygon, polygon[1:] + polygon[:1]):
        if (a[1] > point[1]) != (b[1] > point[1]):
            edge_x = (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]
            if point[0] < edge_x:
                result = not result
    return result


def crosses(a, b, polygon):
    return inside(a, polygon) or inside(b, polygon) or any(
        intersects(a, b, c, d) for c, d in zip(polygon, polygon[1:] + polygon[:1])
    )


def main():
    if len(sys.argv) != 3:
        raise SystemExit("Usage: audit-rail-pes.py file.pes report.json")
    pattern = pyembroidery.read(sys.argv[1])
    report = json.load(open(sys.argv[2], encoding="utf-8"))
    openings = (report["railSlice"]["fittedOpenings"] if "railSlice" in report
                else report.get("protectedOpenings", report.get("fittedOpenings")))
    polygons = {
        opening["id"]: [(round(p["x"] * 10) / 10, round(p["y"] * 10) / 10)
                        for p in opening["polygon"]]
        for opening in openings
    }
    counts = collections.Counter()
    violations = collections.Counter()
    previous = None
    for x, y, command in pattern.stitches:
        command &= COMMAND_MASK
        counts[command] += 1
        current = (x / 10, y / 10)
        if command == STITCH and previous is not None:
            for opening_id, polygon in polygons.items():
                if crosses(previous, current, polygon):
                    violations[opening_id] += 1
        previous = current if command == STITCH else None
    result = {
        "reader": "pyembroidery",
        "records": len(pattern.stitches),
        "threads": len(pattern.threadlist),
        "boundsTenthsMm": pattern.bounds(),
        "commandCounts": dict(counts),
        "openingCrossings": dict(violations),
    }
    print(json.dumps(result, indent=2))
    if violations:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
