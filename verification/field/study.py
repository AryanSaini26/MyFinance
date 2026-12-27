"""Local only. Produce a blank observation sheet and summarize coded outcomes."""
import argparse
import csv
from collections import Counter
from pathlib import Path
import re
from statistics import median

TASKS = {
    "gap": "Find the transfer",
    "split": "Compare purchases",
    "budget": "Restore the plan",
    "undo": "Undo one decision",
    "revisit": "Recheck a revision",
}
COLUMNS = ("revision", "session", "position", "task", "result",
           "seconds", "help_requests", "first_error", "false_match")
RESULTS = {"unaided", "assisted", "unsuccessful"}
ERRORS = {"none", "amount", "date", "equal_total", "budget", "decision", "other"}
SESSIONS = 5


def schedule():
    # Rotate the first four tasks. The last always revisits the split case.
    tasks = list(TASKS)[:-1]
    for i in range(SESSIONS):
        start = i % len(tasks)
        order = tasks[start:] + tasks[:start] + ["revisit"]
        for position, task in enumerate(order, 1):
            yield (f"S{i + 1}", str(position), task)


def validate_revision(value):
    if not re.fullmatch("[0-9a-f]{40}", value or ""):
        raise ValueError("Supply the 40-character revision of the build being tested.")


def prepare(path, revision):
    validate_revision(revision)
    with path.open("x", encoding="utf-8", newline="") as out:
        fields = csv.writer(out)
        fields.writerow(COLUMNS)
        for slot in schedule():
            fields.writerow((revision, *slot, "", "", "", "", ""))


def number(value, first, last):
    return bool(re.fullmatch(r"0|[1-9][0-9]{0,2}", value)) and first <= int(value) <= last


def read(path):
    with path.open(encoding="utf-8-sig", newline="") as source:
        rows = csv.reader(source, strict=True)
        if next(rows, None) != list(COLUMNS):
            raise ValueError("Expected the original nine columns. Do not add personal notes.")
        expected = set(schedule())
        revision, observations = None, []
        for line, values in enumerate(rows, 2):
            if len(values) != len(COLUMNS):
                raise ValueError(f"Row {line} must have nine columns.")
            rev, session, position, task, result, seconds, help_count, error, false_match = values
            validate_revision(rev)
            if revision and rev != revision:
                raise ValueError("Keep a separate sheet for each build.")
            revision = rev
            slot = (session, position, task)
            if slot not in expected:
                raise ValueError(f"Row {line} has a duplicate or unknown task slot.")
            expected.remove(slot)
            if not any(values[4:]):
                continue  # Scheduled but unobserved. Never count blank rows as attempts.
            if result not in RESULTS or error not in ERRORS or false_match not in {"yes", "no"}:
                raise ValueError(f"Row {line} has a missing or invalid outcome code.")
            if not number(help_count, 0, 999):
                raise ValueError(f"Row {line} requires a whole number of requests for help.")
            if false_match == "yes" and error == "none":
                raise ValueError(f"Row {line} records a false match without a first error.")
            if result == "unsuccessful":
                if seconds:
                    raise ValueError(f"Row {line} has no time to a correct explanation.")
            elif not number(seconds, 1, 120):
                raise ValueError(f"Row {line} requires the first correct time in 1–120 seconds.")
            observations.append(dict(zip(COLUMNS, values)))
        if expected:
            raise ValueError("Restore all missing task slots. Leave unobserved outcomes blank.")
    return revision, observations


def summarize(revision, observations):
    sessions = Counter(row["session"] for row in observations)
    complete = sum(n == len(TASKS) for n in sessions.values())
    lines = [
        "# MyFinance · moderated study", "",
        f"Build `{revision}`", "",
        f"{len(sessions)} sessions started, {complete} of {SESSIONS} complete. "
        f"{len(observations)} of {SESSIONS * len(TASKS)} tasks observed.", "",
    ]
    if not observations:
        return "\n".join(lines + ["No observations. No usability conclusions."])
    lines.extend([
        "| Task | Unaided | Assisted | Unsuccessful | Unobserved | Requests for help | Median unaided seconds | Confident false matches |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ])
    for key, label in TASKS.items():
        task = [r for r in observations if r["task"] == key]
        outcomes = Counter(r["result"] for r in task)
        times = [int(r["seconds"]) for r in task if r["result"] == "unaided"]
        cells = (
            label, outcomes["unaided"], outcomes["assisted"], outcomes["unsuccessful"],
            SESSIONS - len(task), sum(int(r["help_requests"]) for r in task),
            f"{median(times):g}" if times else "—",
            sum(r["false_match"] == "yes" for r in task),
        )
        lines.append("| " + " | ".join(map(str, cells)) + " |")
    lines.extend(["", "## First wrong inference by task", ""])
    for key, label in TASKS.items():
        wrong = Counter(r["first_error"] for r in observations if r["task"] == key and r["first_error"] != "none")
        if wrong:
            lines.append("- " + label + " — " + ", ".join(f"{k} ({n})" for k, n in sorted(wrong.items())))
    if not any(r["first_error"] != "none" for r in observations):
        lines.append("No first error was recorded in the observed tasks.")
    if any(r["false_match"] == "yes" for r in observations):
        lines.extend(["", "**Revise and retest.** A participant confidently accepted a false match."])
    if complete < SESSIONS:
        lines.extend(["", "**Incomplete study.** Unobserved tasks have no outcome."])
    lines.extend(["", "Timings include only unaided completions. Counts describe these sessions. "
                  "Tasks share participants, and the revision task follows earlier exposure."])
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    init = commands.add_parser("prepare", help="Create a private blank sheet with 25 scheduled tasks.")
    init.add_argument("path", type=Path)
    init.add_argument("revision")
    report = commands.add_parser("report", help="Validate the sheet and print an aggregate report.")
    report.add_argument("path", type=Path)
    options = parser.parse_args()
    checkout = Path(__file__).resolve().parents[2]
    if options.path.resolve().is_relative_to(checkout):
        parser.error("Keep study data outside the repository.")
    try:
        if options.command == "prepare":
            prepare(options.path, options.revision)
            print("Blank private sheet created. No observations recorded.")
        else:
            print(summarize(*read(options.path)))
    except FileExistsError:
        parser.error("This file exists. Choose a new path to keep existing observations.")
    except (csv.Error, UnicodeError, OSError):
        parser.error("Check the path and UTF-8 CSV format.")
    except ValueError as problem:
        parser.error(str(problem))


if __name__ == "__main__":
    main()
