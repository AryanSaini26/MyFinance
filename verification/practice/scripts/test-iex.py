"""Test the local adapter with an offline response and a disposable output file."""
import json, runpy, tempfile
from pathlib import Path

adapter = runpy.run_path('public/myfinance/iex.py.txt')
sample = {"quotes": {"AAPL": {"ap": 12, "bp": 11, "t": "2026-12-24T11:12:11Z","x": 14}, "other": {}}}
with tempfile.TemporaryDirectory() as folder:
    f = Path(folder) / 'myfinance-iex.json'
    adapter['save'](sample, f)
    assert json.loads(f.read_text()) == {'feed': 'iex','quotes':{'AAPL':{'ap':12,'bp':11,'t':'2026-12-24T11:12:11Z'}}}
    adapter['save']({},f)
    assert json.loads(f.read_text())['quotes'] == {}
print('Personal feed quote filtering and replacement passed offline.')
