"""Attribute complete input RPCs using identity-bound, owner-local durations."""
import copy
import hashlib
import json
import math
import pathlib
import sys
from analyze_input_worker_support import validate, summarize


def read(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf8'))


path = pathlib.Path(sys.argv[1])
raw = read(path)
rpc_path = path.parent/'input-worker-stages.json'
rpc = read(rpc_path)
assert rpc == raw['workerInputStages']
rows = validate(rpc, raw)
negative = []
mutations = [
    ('missing-input', lambda r: r['rows'].pop()),
    ('wrong-main-owner', lambda r: r.__setitem__('pid', -1)),
    ('wrong-worker-owner', lambda r: r['rows'][0]['worker'].__setitem__('pid', -1)),
    ('worker-on-main', lambda r: r['rows'][0]['worker'].__setitem__('threadId', 0)),
    ('wrong-request-id', lambda r: r['rows'][0]['worker'].__setitem__('id', -1)),
    ('wrong-input-tick', lambda r: r['rows'][0].__setitem__('tick', -1)),
    ('missing-native-stage', lambda r: r['rows'][0]['worker']['native'].pop()),
    ('duplicate-main-stage', lambda r: r['rows'][0]['main'][1].__setitem__(0, 'send')),
    ('backwards-worker-clock', lambda r: r['rows'][0]['worker']['stages'][1].__setitem__(1, 0)),
    ('nonfinite-main-clock', lambda r: r['rows'][0]['main'][1].__setitem__(1, math.nan)),
    ('native-outside-worker', lambda r: r['rows'][0]['worker']['native'][0].__setitem__(1, 0)),
    ('overflow', lambda r: r.__setitem__('overflow', 1)),
]
for name, mutation in mutations:
    broken = copy.deepcopy(rpc)
    mutation(broken)
    try:
        validate(broken, raw)
    except (AssertionError, KeyError):
        negative.append(name)
    else:
        raise AssertionError(name)
summary = summarize(rows)
files = [path, rpc_path, pathlib.Path(__file__), pathlib.Path(__file__).with_name('analyze_input_worker_support.py')]
record = dict(identity='n08-input-worker-stages-analysis/1', status='FULL120_RPC_AND_NATIVE_STAGES_VALIDATED',
              qualification='NOT_RUN', summary=summary, cohort=rows, negativeControls=negative,
              limitations=[
                  'Each duration uses timestamps from one owner. Transport remainder subtracts complete durations, never absolute main/worker timestamps; it includes queueing, serialization, transport and deserialization.',
                  'Native request duration includes pipe transport, native execution, pose encoding and response parsing; it is not pure simulation time.',
                  'Instrumented input P95 is diagnostic evidence. No production optimization or repeatable ordinary-input qualification is claimed.',
              ], hashes={str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in files})
out = path.parent/'input-worker-stages-analysis.json'
assert not out.exists()
out.write_text(json.dumps(record, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(result=str(out), summary=summary, negativeControls=negative)))
