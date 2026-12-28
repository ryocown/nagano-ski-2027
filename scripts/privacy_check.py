#!/usr/bin/env python3
"""Scan the entire public repo for personal names, emails, phone numbers, or private leaks."""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

FORBIDDEN_PATTERNS = [
    r"\brico\b",
    r"\bfez\b",
    r"\bdexter\b",
    r"\byusuke\b",
    r"\bpoh\b",
    r"\bururu\b",
    r"\bfuchida\b",
    r"\bkhan\b",
    r"\bomori\b",
    r"\bota city\b",
    r"\bmessenger\.com\b",
    r"\bfacebook\.com\b",
    r"\bairbnb\.com/rooms/1000376509014144344\b",
    r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}",
]

# Allowed generic email-like strings or domains if any
SKIP_DIRS = {".git", "__pycache__"}
TEXT_EXTS = {".html", ".css", ".js", ".json", ".md", ".py", ".txt", ".svg"}


def main() -> int:
    hits = []
    regexes = [re.compile(p, re.IGNORECASE) for p in FORBIDDEN_PATTERNS]

    for path in sorted(ROOT.rglob("*")):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.parts):
            continue
        if path.name == "privacy_check.py":
            continue
        if path.suffix.lower() not in TEXT_EXTS:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        for pat, rx in zip(FORBIDDEN_PATTERNS, regexes):
            for m in rx.finditer(text):
                # Allow github url or attribution? None contain @ or names except maybe ryocown.
                hits.append((str(path.relative_to(ROOT)), pat, m.group(0)))

    if hits:
        print("PRIVACY CHECK FAILED:")
        for rel, pat, match in hits:
            print(f"  {rel}: matched {pat!r} -> {match!r}")
        return 1

    print("PRIVACY CHECK PASSED: zero personal names, emails, or private references found.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
