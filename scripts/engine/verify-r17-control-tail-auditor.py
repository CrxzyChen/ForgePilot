"""Challenge the independent auditor with copies of one completed real cell."""
import argparse
import copy
import hashlib
import json
from pathlib import Path
import tempfile

from r17_control_tail_audit import reconcile_events

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('receipt')
args = parser.parse_args()


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


receipt = (ROOT / args.receipt).resolve()
gate = json.loads(receipt.read_text(encoding='utf8'))
assert all(c['status'] == 'PASS' for c in gate['cases'][:2])
sample_path = next(ROOT / p for p in gate['artifactHashes'] if p.endswith('samples.json'))
assert sha(sample_path) == gate['artifactHashes'][str(sample_path)]
raw = json.loads(sample_path.read_text(encoding='utf8'))
pre = json.loads((sample_path.parent / 'preactor.json').read_text(encoding='utf8'))
wire_path = sample_path.parent / (pre['selectedPreset'] + '-wire.jsonl')
assert sha(wire_path) == gate['artifactHashes'][str(wire_path)]
original_replies = [json.loads(line) for line in wire_path.read_text(encoding='utf8').splitlines()]
requests = [s for s in raw['samples'] if s['kind'] == 'request']
read_index = next(i for i, s in enumerate(requests) if s['name'] == 'change.read')
inverse_index = next(i for i, s in enumerate(requests) if s['name'] == 'change.read' and s['slot'] == 0)
apply_indices = [i for i, s in enumerate(requests) if s['name'] == 'change.apply']
cases = []


def value(replies, index):
    replies[index] = copy.deepcopy(replies[index])
    return replies[index]['result']['structuredContent']


def verify(name, mutate=None):
    samples = [dict(s) for s in raw['samples']]
    replies = list(original_replies)
    if mutate:
        mutate(samples, replies)
    try:
        result = reconcile_events(samples, replies, pre['selectedPreset'], pre['repetition'])
    except AssertionError as error:
        assert mutate is not None, str(error)
        cases.append(dict(id=name, status='PASS', corruptEvidenceRejected=True, reason=str(error)))
    else:
        assert mutate is None, 'Corrupt evidence accepted: ' + name
        cases.append(dict(id=name, status='PASS', result=result))


verify('real-completed-cell')
verify('missing-event', lambda s, r: s.pop(3))
verify('wrong-wire-id', lambda s, r: r.__setitem__(1, {**r[1], 'id': 1}))
verify('negative-duration', lambda s, r: s[3].__setitem__('ms', -1))
verify('wrong-operation-order', lambda s, r: s[3].__setitem__('ordinal', 2))
verify('review-for-other-proposal', lambda s, r: value(r, read_index).__setitem__('proposalHash', '0' * 64))
verify('apply-unreviewed-file', lambda s, r: value(r, apply_indices[0])['files'][0].__setitem__('afterHash', '0' * 64))
verify('inverse-addresses-other-original', lambda s, r: value(r, inverse_index)['operations'][0]['input'].__setitem__('id', 'changeset:other'))
verify('reused-approval-grant', lambda s, r: value(r, apply_indices[1])['approval']['authority'].__setitem__('grantId', original_replies[apply_indices[0]]['result']['structuredContent']['approval']['authority']['grantId']))
verify('end-to-end-omits-work', lambda s, r: next(v for v in s if v['kind'] == 'forward').__setitem__('ms', 0))
verify('overlapping-serial-request', lambda s, r: s[2].__setitem__('start', 0))

bindings = [receipt, sample_path, wire_path, Path(__file__).resolve(), ROOT / 'scripts/engine/r17_control_tail_audit.py', ROOT / 'scripts/engine/record-r17-control-tail-matrix.py']
base = ROOT / 'artifacts/engine-functional/r17-control-tail-auditor-verification'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)) / 'result.json'
out.write_text(json.dumps(dict(identity='r17-control-tail-auditor-verification/1', status='PASS',
                              hashes={str(p): sha(p) for p in bindings}, cases=cases,
                              scope='Offline auditor only; no timing qualification or formal admission.'), indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out), status='PASS', cases=len(cases))))
