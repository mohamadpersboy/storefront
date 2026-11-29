#!/usr/bin/env python3
"""Print a vitest JSON report as GitHub annotations (counts + failed names). Usage: test-summary.py <json> <label>"""
import json, sys
path, label = sys.argv[1], sys.argv[2]
d = json.load(open(path))
total, passed, failed = d["numTotalTests"], d["numPassedTests"], d["numFailedTests"]
skipped = d.get("numPendingTests", 0) + d.get("numTodoTests", 0)
files = d["testResults"]
print(f"::notice title=tests {label}::files={len(files)} tests={total} passed={passed} failed={failed} skipped={skipped}")
for f in files:
    for t in f["assertionResults"]:
        if t["status"] == "failed":
            print(f"::error title=FAILED {label}::{f['name'].split('/src/')[-1]} :: {t['fullName'][:150]}")
        elif t["status"] in ("skipped", "pending", "todo"):
            print(f"::warning title=SKIPPED {label}::{f['name'].split('/src/')[-1]} :: {t['fullName'][:150]}")
sys.exit(1 if failed else 0)
