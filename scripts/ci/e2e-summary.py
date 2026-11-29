#!/usr/bin/env python3
"""Playwright JSON report -> GitHub annotations. Usage: e2e-summary.py <json>"""
import json, re, sys
d = json.load(open(sys.argv[1]))
ansi = re.compile(r"\x1b\[[0-9;]*m")
tot = {"expected": 0, "unexpected": 0, "skipped": 0, "flaky": 0}
tot.update({k: v for k, v in d.get("stats", {}).items() if k in tot})
print(f"::notice title=e2e::passed={tot['expected']} failed={tot['unexpected']} skipped={tot['skipped']} flaky={tot['flaky']}")
def walk(suite):
    for s in suite.get("specs", []):
        for t in s["tests"]:
            r = t["results"][-1] if t["results"] else {}
            line = f"{s['title'][:80]} -> {r.get('status')} ({r.get('duration', 0)} ms)"
            if r.get("status") == "passed":
                print(f"::notice title=e2e spec::{line}")
            else:
                msg = ansi.sub("", (r.get("error") or {}).get("message", ""))[:600].replace("%", "%25").replace("\n", "%0A")
                print(f"::error title=e2e FAILED::{line}%0A{msg}")
    for c in suite.get("suites", []):
        walk(c)
for s in d.get("suites", []):
    walk(s)
sys.exit(1 if tot["unexpected"] else 0)
