"""Render independently decoded research PES for geometry review.

Usage: PYTHONPATH=<pyembroidery source> python3 scripts/render-rail-review.py PES REPORT PREFIX
The paths show needle travel, not thread width or physical sewability.
"""

import json
import sys
from html import escape

import pyembroidery
from pyembroidery.EmbConstant import COMMAND_MASK, JUMP, STITCH, TRIM


def number(value):
    return f"{value:.2f}"


def svg_for(view, runs, jumps, trims, openings, title):
    min_x, min_y, width, height = view
    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{round(width * 12)}" height="{round(height * 12)}" '
        f'viewBox="{min_x} {min_y} {width} {height}">',
        '<rect x="-500" y="-500" width="1000" height="1000" fill="white"/>',
        f'<title>{escape(title)} — analysis only; needle paths do not show thread width</title>',
    ]
    for run in runs:
        if not run:
            continue
        path = " ".join(("M" if index == 0 else "L") + number(x) + "," + number(y)
                        for index, (x, y) in enumerate(run))
        lines.append(f'<path d="{path}" fill="none" stroke="#17212b" stroke-width="0.17"/>' )
    for start, end in jumps:
        lines.append(f'<path d="M{number(start[0])},{number(start[1])} '
                     f'L{number(end[0])},{number(end[1])}" fill="none" '
                     'stroke="#c97916" stroke-width="0.12" stroke-dasharray="0.5 0.4" opacity="0.6"/>')
    for opening in openings:
        polygon = " ".join(f'{number(point["x"])},{number(point["y"])}'
                           for point in opening["polygon"])
        lines.append(f'<polygon points="{polygon}" fill="#00b8c7" fill-opacity="0.22" '
                     'stroke="#00818c" stroke-width="0.14"/>')
    for x, y in trims:
        lines.append(f'<circle cx="{number(x)}" cy="{number(y)}" r="0.28" fill="#c62232"/>')
    lines.append('</svg>')
    return "\n".join(lines)


def main():
    if len(sys.argv) != 4:
        raise SystemExit("Usage: render-rail-review.py PES REPORT PREFIX")
    pattern = pyembroidery.read(sys.argv[1])
    report = json.load(open(sys.argv[2], encoding="utf-8"))
    openings = (report["railSlice"]["fittedOpenings"] if "railSlice" in report
                else report.get("protectedOpenings", report.get("fittedOpenings")))
    runs = []
    current_run = []
    jumps = []
    trims = []
    previous = None
    for x, y, raw_command in pattern.stitches:
        point = (x / 10, y / 10)
        command = raw_command & COMMAND_MASK
        if command == STITCH:
            current_run.append(point)
        else:
            if current_run:
                runs.append(current_run)
                current_run = []
            if command == JUMP and previous is not None:
                jumps.append((previous, point))
            if command == TRIM:
                trims.append(point)
        previous = point
    if current_run:
        runs.append(current_run)

    if "railSlice" in report:
        views = {
            "overview": (20, 25, 90, 130),
            "front-steeple": (69, 25, 17, 58),
            "rear-steeple": (31, 68, 17, 42),
            "windows": (25, 108, 81, 34),
            "front-arch": (76, 132, 20, 23),
        }
    else:
        sewn = [point for run in runs for point in run]
        all_points = [(x / 10, y / 10) for x, y, _ in pattern.stitches]

        def padded_view(points):
            min_x = min(x for x, _ in points) - 3
            min_y = min(y for _, y in points) - 3
            return (min_x, min_y,
                    max(x for x, _ in points) - min_x + 3,
                    max(y for _, y in points) - min_y + 3)

        views = {"detail": padded_view(sewn), "travel": padded_view(all_points)}
    for name, view in views.items():
        filename = f"{sys.argv[3]}-{name}.svg"
        with open(filename, "w", encoding="utf-8") as handle:
            handle.write(svg_for(view, runs, jumps, trims, openings, name))
        print(filename)


if __name__ == "__main__":
    main()
