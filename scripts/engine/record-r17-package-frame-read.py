"""Count real file reads and verify byte-identical replies, without claiming RSS."""
import base64
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
paths = dict(
    baseline='artifacts/engine-functional/R17/P88-02-package-frame-read/run-ylagJd/result.json',
    current='artifacts/engine-functional/R17/P88-02-package-frame-read/run-VO6fVN/result.json',
    api='artifacts/engine-functional/R17/P88-02-package-frame-api/run-LMdeJL/result.json',
    uninstrumented='artifacts/engine-functional/R17/P88-02-mcp-package-media/run-H7Cnbv/result.json',
    static='artifacts/engine-functional/r17-package-frame-verification/run-ns1s5wyg/result.json',
)


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def rows(p): return [json.loads(line) for line in Path(p).read_text(encoding='utf8').splitlines()]


data = {k: read(ROOT / p) for k, p in paths.items()}
old_sources = {ROOT / p: (ROOT / paths['baseline']).parent / (Path(p).stem + '-before.ts') for p in ['studio/server/engine-mcp-server.ts', 'studio/workspace/game-package-verification.ts']}
for label, report in data.items():
    for p, h in report.get('hashes', {}).items():
        target = Path(p)
        if label == 'baseline': target = old_sources.get(target.resolve(), target)
        assert sha(target) == h, (label, p)
    for p, h in report.get('artifactHashes', {}).items(): assert sha(p) == h, p
actor = str(ROOT / 'scripts/engine/check-r17-package-frame-read.mjs')
assert data['baseline']['hashes'][actor] == data['current']['hashes'][actor]
prepared_path = next(p for p in data['current']['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items(): assert sha(p) == h, p
wire_hashes = {}
for label in ['baseline', 'current']:
    report = data[label]
    raw_path = next(p for p in report['artifactHashes'] if p.endswith('observations.json'))
    raw = read(raw_path); data[label + 'Raw'] = raw
    log = rows(next(p for p in report['artifactHashes'] if p.endswith('reads.jsonl')))
    assert log == [e for row in raw['observations'] for e in row['reads']]
    wire_hashes[label] = {}
    for i, row in enumerate(raw['observations']):
        p = next(p for p in report['artifactHashes'] if p.endswith(f'{i}-wire.jsonl'))
        wire_hashes[label][i] = sha(p)
        reply, = rows(p); assert reply['id'] == i + 1
        images = [c for c in reply['result']['content'] if c['type'] == 'image']
        assert bool(images) == bool(row['imageBytes']) and reply['result']['isError'] == row['isError']
        if images:
            image = base64.b64decode(images[0]['data'], validate=True)
            assert len(image) == row['imageBytes'] and hashlib.sha256(image).hexdigest() == row['imageHash']
            assert reply['result']['structuredContent'] == row['metadata']
            assert row['imageHash'] == row['metadata']['frame']['sha256']
            assert 'SYNTHETIC_RECEIPT_NOT_REAL_PACKAGE_EXECUTION' in row['metadata']['limitation']
        else: assert reply['result']['structuredContent']['code'] == row['code']
        assert row['wireBytes'] == Path(p).stat().st_size
        assert row['frameReads'] == len([e for e in row['reads'] if e['kind'] == 'frame'])
        assert row['receiptReads'] == len([e for e in row['reads'] if e['kind'] == 'receipt'])
assert wire_hashes['baseline'] == wire_hashes['current']


def audit(d):
    b = d['baseline']; assert b['status'] == 'FAIL' and len(b['cases']) == len(b['failures']) == 1
    assert '2 !== 1' in b['failures'][0]['error'] and not b['skips'] and not b['changedInputs']
    for label, count in [('current', 1), ('api', 5), ('uninstrumented', 2)]:
        r = d[label]; assert r['status'] == 'PASS' and len(r['cases']) == count
        assert r['failures'] == r['skips'] == r['changedInputs'] == [] and all(c['status'] == 'PASS' for c in r['cases'])
    for label in ['baseline', 'current']:
        raw = d[label + 'Raw']; assert raw['code'] == 0 and not raw['killed'] and raw['sourceUnchanged'] and raw['archivedBytesRestored']
        assert raw['qualification'] == raw['packageExecution'] == 'NOT_RUN'
        obs = raw['observations']; assert len(obs) == 5
        assert [r['frameReads'] for r in obs] == ([3, 1, 3, 0, 0] if label == 'baseline' else [1, 1, 1, 0, 0])
        assert [r['receiptReads'] for r in obs] == ([2, 1, 2, 1, 1] if label == 'baseline' else [1, 1, 1, 1, 1])
        assert [r['code'] for r in obs] == [None, 'PACKAGE_VERIFICATION_TAMPERED', None, 'PACKAGE_VERIFICATION_TAMPERED', 'PACKAGE_FILE_BUDGET']
        for i, row in enumerate(obs):
            assert row['isError'] == (i not in [0, 2]) and row['imageBytes'] == (33554432 if i in [0, 2] else 0)
            assert all(e['bytes'] == 33554432 for e in row['reads'] if e['kind'] == 'frame')
    api = d['api']['cases']
    assert api[0]['details'] == dict(frameReads=1, receiptReads=1)
    assert api[1]['details']['exactHash'] and api[2]['details']['stableOwnedSnapshot'] and api[2]['details']['laterReadersRevalidate'] == 3
    assert api[3]['details']['noFrameRead'] and api[3]['details']['invalidFramePath']
    assert api[4]['details']['imageBudgetBytes'] == 33554432 and api[4]['details']['receiptBudgetBytes'] == 1048576
    for i, case in enumerate(d['uninstrumented']['cases']):
        r = case['details']; assert r['exitCode'] == 0 and not r['killed'] and r['sourceUnchanged'] and r['artifactUnchanged']
        assert r['packageExecution'] == r['qualification'] == 'NOT_RUN'
        if i == 0: assert r['returnedBytes'] == 33554432 and r['returnedHash'] == r['expectedHash']
        else: assert r['code'] == 'PACKAGE_FILE_BUDGET' and r['imageCount'] == 0
    assert len(d['static']['checks']) == 2 and all(c['exitCode'] == 0 for c in d['static']['checks'])


audit(data)
controls = []
mutations = {
    'repeated-image-read': lambda d: d['currentRaw']['observations'][0].update(frameReads=3),
    'repeated-receipt-read': lambda d: d['currentRaw']['observations'][2].update(receiptReads=2),
    'stale-cross-request-cache': lambda d: d['currentRaw']['observations'][1].update(code=None),
    'missing-restoration': lambda d: d['currentRaw'].update(archivedBytesRestored=False),
    'missing-capacity-rejection': lambda d: d['currentRaw']['observations'][4].update(code=None),
    'image-hash-not-tested': lambda d: d['api']['cases'][1]['details'].update(exactHash=False),
    'cross-request-reader-not-tested': lambda d: d['api']['cases'][2]['details'].update(laterReadersRevalidate=2),
    'uninstrumented-wire-truncated': lambda d: d['uninstrumented']['cases'][0]['details'].update(returnedBytes=1),
    'false-package-run': lambda d: d['currentRaw'].update(packageExecution='PASS'),
    'false-qualification': lambda d: d['currentRaw'].update(qualification='PASS'),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(data); mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
base = ROOT / 'artifacts/engine-functional/r17-package-frame-record'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = dict(identity='r17-package-frame-read/1', status='PASS_SCOPED_FILE_READ_REUSE', reports=paths, prepared=prepared_path,
              baseline='Actual private MCP normal read3PNG/2receipt, same-length tamper rejected. Original0/1 failure and2product source snapshots retained; identical actor passes after fix.',
              productChange='One validated per-request receipt+PNG snapshot feeds metadata and Base64. Independent public receipt/image helpers validate once per call. No persistent cache. Both MCP package branches use the same final-delivery reader.',
              checks=dict(actualFiveRequestFlow=1, publicAPI=5, uninstrumentedWire=2, total=8, lint='PASS', targetedTypecheck='PASS'),
              work=dict(normalFrameReadBytesBefore=100663296, normalFrameReadBytesAfter=33554432, normalFrameReadsBefore=3, normalFrameReadsAfter=1, normalReceiptReadsBefore=2, normalReceiptReadsAfter=1),
              byteIdenticalReplies=wire_hashes, negativeControls=controls, qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48; R16 3/6; R17 0/6',
              limitations=['Counts returned bytes of instrumented fs.readFileSync, not physical disk I/O or peak/live RSS', 'Synthetic archived receipt; no fresh native build.verify_package execution qualification', 'Per-request immutable byte snapshot, not a multi-file filesystem transaction', 'Pre-read stat race, Base64/JSON allocation and retention qualification remain separate', 'Private bundle only; no installation or publication'],
              hashes={str(ROOT / p): sha(ROOT / p) for p in [*paths.values(), prepared_path, *map(str, old_sources.values()), str(Path(__file__).resolve()), 'docs/design/R17-PACKAGE-FRAME-READ-v1.json']})
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), checks=8, negativeControls=len(controls))))
