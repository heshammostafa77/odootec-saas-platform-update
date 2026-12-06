#!/usr/bin/env python3
"""Turn Semgrep JSON output into a Markdown summary (counts by severity and a findings table).

Usage: semgrep-summary.py semgrep.json  (prints Markdown to stdout; the workflow appends it to
the job summary). Never fails the job: a missing or unreadable file prints a note instead.
"""
import collections
import json
import sys

ORDER = ["ERROR", "WARNING", "INFO"]
LABEL = {"ERROR": "High", "WARNING": "Medium", "INFO": "Low"}


def main(path):
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError) as exc:
        print(f"## Semgrep\n\nNo results to summarise ({exc.__class__.__name__}).")
        return
    results = data.get("results", [])
    print("## Semgrep code scan\n")
    errors = data.get("errors", [])
    if errors:
        print(f"**Scan errors: {len(errors)}**\n")
        for err in errors[:20]:
            text = " ".join(str(err.get("message") or err.get("type") or err).split())
            print(f"- {err.get('level', 'error')}: {text[:400]}")
        print()
    if not results:
        print("No findings.")
        return
    counts = collections.Counter(r["extra"].get("severity", "INFO") for r in results)
    print("| Severity | Findings |\n|---|---|")
    for sev in ORDER:
        print(f"| {LABEL[sev]} ({sev}) | {counts.get(sev, 0)} |")
    print(f"\n**Total: {len(results)}**\n")
    rank = {sev: i for i, sev in enumerate(ORDER)}
    results.sort(key=lambda r: (rank.get(r["extra"].get("severity"), 9), r["path"], r["start"]["line"]))
    print("| Severity | Rule | Location |\n|---|---|---|")
    for r in results[:300]:
        rule = r["check_id"].rsplit(".", 1)[-1]
        print(f"| {LABEL.get(r['extra'].get('severity'), '?')} | `{rule}` | `{r['path']}:{r['start']['line']}` |")
    if len(results) > 300:
        print(f"\n…and {len(results) - 300} more in the semgrep-results artifact.")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "semgrep.json")
