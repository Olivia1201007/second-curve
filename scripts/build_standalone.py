#!/usr/bin/env python3
"""Build a self-contained index.html for hosts that only serve one HTML file.

Some published SECOND CURVE instances expose only ``index.html`` (no sibling
css/ or js/ paths). This script inlines the region-fix assets into a single
file so the fix works on those hosts too. The multi-file build stays the
default; this is an alternative delivery artifact.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
DIST = ROOT / "dist"

CSS_LINK = '<link rel="stylesheet" href="./css/region-ui.css">'
JS_TAGS = [
    '<script src="./js/regions-data.js"></script>',
    '<script src="./js/region-engine.js"></script>',
    '<script src="./js/region-ui.js"></script>',
    '<script src="./js/region-integration.js"></script>',
]
ASSETS = [
    ("css", PUBLIC / "css" / "region-ui.css", CSS_LINK),
    ("js", PUBLIC / "js" / "regions-data.js", JS_TAGS[0]),
    ("js", PUBLIC / "js" / "region-engine.js", JS_TAGS[1]),
    ("js", PUBLIC / "js" / "region-ui.js", JS_TAGS[2]),
    ("js", PUBLIC / "js" / "region-integration.js", JS_TAGS[3]),
]


def main() -> int:
    html = (PUBLIC / "index.html").read_text(encoding="utf-8")
    if CSS_LINK not in html:
        print("ERROR: css link anchor missing from public/index.html", file=sys.stderr)
        return 1

    for kind, path, tag in ASSETS:
        body = path.read_text(encoding="utf-8")
        lowered = body.lower()
        if "</script" in lowered or "</style" in lowered or "<!--" in lowered:
            print(f"ERROR: unsafe inline sequence in {path.name}", file=sys.stderr)
            return 1
        if tag not in html:
            print(f"ERROR: anchor missing for {path.name}", file=sys.stderr)
            return 1
        inline = f"<style>\n{body}\n</style>" if kind == "css" else f"<script>\n{body}\n</script>"
        html = html.replace(tag, inline, 1)

    # No external region asset should remain.
    for _, _, tag in ASSETS:
        if tag in html:
            print(f"ERROR: external tag still present: {tag}", file=sys.stderr)
            return 1

    DIST.mkdir(parents=True, exist_ok=True)
    out = DIST / "index.html"
    out.write_text(html, encoding="utf-8")
    print(f"Wrote {out} ({len(html.encode('utf-8'))} bytes, fully self-contained)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
