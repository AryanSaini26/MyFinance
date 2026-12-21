"""Measure minified suite entry and every static import in the Vinext output."""
import gzip
import json
import re
import sys
from pathlib import Path


def measure(root):
    path = Path(root) / "_next/static/chunks"
    entry, = path.glob("suite-*.js")
    sizes = {}

    def visit(file):
        if file.name in sizes:
            return
        raw = file.read_bytes()
        sizes[file.name] = [len(raw), len(gzip.compress(raw, compresslevel=9, mtime=0))]
        for name in re.findall(r'(?:from|import)\s*["\']\./([\w.-]+\.js)["\']', raw.decode()):
            visit(path / name)

    visit(entry)
    runtime, = path.glob("index-*.js")
    visit(runtime)
    if not any(k.startswith("framework-") for k in sizes):
        raise ValueError("Unrecognized bundler output")
    return dict(chunks=sizes, total=sum(v[0] for v in sizes.values()),
                gzip=sum(v[1] for v in sizes.values()))


if __name__ == "__main__":
    print(json.dumps([measure(p) for p in sys.argv[1:]], indent=2))
