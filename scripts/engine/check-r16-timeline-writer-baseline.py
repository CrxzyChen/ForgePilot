"""Preserve real skipped-slot evidence and reproduce synchronous publication blocking."""
import hashlib
import json
from pathlib import Path
import tempfile
import threading
import time

ROOT = Path(__file__).resolve().parents[2]
source_path = ROOT / 'scripts/engine/observe-r16-owned-memory-timeline.py'
source = source_path.read_text(encoding='utf-8')
old = "            stream.write(json.dumps(row) + '\\n')\n            stream.flush()\n            summary.add(row)"
assert source.count(old) == 1
namespace = {'json': json}
exec('def publish(stream, summary, row):\n' + '\n'.join('    ' + line[12:] for line in old.splitlines()), namespace)
entered, release, done = threading.Event(), threading.Event(), threading.Event()
class BlockedStream:
    def write(self, text): pass
    def flush(self):
        entered.set()
        assert release.wait(5)
class Summary:
    def __init__(self): self.rows = []
    def add(self, row): self.rows.append(row)
summary = Summary()
def producer():
    namespace['publish'](BlockedStream(), summary, {'kind': 'fixture'})
    done.set()
thread = threading.Thread(target=producer)
thread.start()
assert entered.wait(2)
try:
    blocked = not done.wait(.25)
    assert blocked and summary.rows == []
finally:
    release.set()
    thread.join(5)
assert not thread.is_alive() and done.is_set() and len(summary.rows) == 1
matrix = ROOT / 'artifacts/engine-functional/r16-bounded-calibration-observer/prepared-Fi5u2e'
raw = matrix / 'pair-1-idle/timeline/samples.jsonl'
rows = [json.loads(line) for line in raw.read_text(encoding='utf-8').splitlines()]
gaps = []
for i, row in enumerate(rows):
    if row['kind'] != 'skipped': continue
    before, after = rows[i-1], rows[i+1]
    gaps.append({'firstSlot': row['firstSlot'], 'count': row['count'],
        'priorReadMs': (before['endedNs']-before['startedNs'])/1e6,
        'afterReadToNextReadMs': (after['startedNs']-before['endedNs'])/1e6})
failed = json.loads((matrix / 'result.json').read_text(encoding='utf-8'))
assert failed['status'] == 'FAIL' and len(failed['notRunArms']) == 4
assert len(gaps) == 10 and sum(r['count'] for r in gaps) == 24
assert failed['changedInputs'] == []
base = ROOT / 'artifacts/engine-functional/r16-timeline-writer'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='baseline-', dir=base))
bound = [Path(__file__).resolve(), source_path, raw, matrix / 'result.json',
         matrix / 'pair-1-idle/timeline/final.json', ROOT / 'docs/testing/R16-OWNED-MEMORY-TIMELINE-V4.json']
result = {'status': 'FAIL_SYNCHRONOUS_PUBLICATION_BLOCKS_SAMPLING',
    'controlledBlockedDurationAtLeastMs': 250, 'realSkippedSlots': 24, 'realGaps': gaps,
    'uniqueRealGapCause': 'UNPROVEN', 'notRunArms': failed['notRunArms'],
    'qualification': 'NOT_RUN', 'formalAdmission': False,
    'hashes': {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in bound}}
(out / 'result.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'], 'realSkippedSlots': 24}))
