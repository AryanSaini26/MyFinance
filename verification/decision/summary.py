"""Nearest rank p95. No dropped outliers."""
import json
import math
import statistics
from pathlib import Path
data = [json.loads(line) for line in Path(__file__).with_name('samples.jsonl').read_text().splitlines()]
for n in [10000,100000]:
    for readers in [1,4,16]:
        row = [str(n),str(readers)]
        for suffix in [False,True]:
            ms = sorted(t for d in data if d['n']==n and d.get('readers')==readers and d['suffix']==suffix for t in d['ms'])
            assert len(ms)==readers*5
            row.extend([f'{statistics.median(ms):.2f}',f'{ms[math.ceil(.95*len(ms))-1]:.2f}'])
        print('| '+' | '.join(row)+' |')
