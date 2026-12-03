"""Verify unchanged media bytes, actual chunk callbacks and failure regressions."""
import copy
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
paths = dict(
    baseline='artifacts/engine-functional/R17/P88-02-mcp-media-chunks/run-PsDy6A/result.json',
    chunks='artifacts/engine-functional/R17/P88-02-mcp-media-chunks/run-rs0nPX/result.json',
    frame='artifacts/engine-functional/R17/P88-02-mcp-media-frame/run-6xdpSR/result.json',
    owner='artifacts/engine-functional/R17/P88-02-mcp-output-owner/run-In2ngp/result.json',
    media='artifacts/engine-functional/R17/P88-02-mcp-media-envelope/run-Y23gQg/result.json',
    wire='artifacts/engine-functional/R17/P88-02-mcp-wire-boundary/run-EVNXiQ/result.json',
    package='artifacts/engine-functional/R17/P88-02-mcp-package-media/run-SGerPg/result.json',
    model='artifacts/engine-functional/R17/P88-02-mcp-observation-progress/run-JyiBx1/result.json',
    guard='artifacts/r10-architecture/P68-01/run-3Nl3v6/result.json',
    static='artifacts/engine-functional/r17-media-chunks-verification/run-1_44uz_s/result.json',
    write=sys.argv[1], active=sys.argv[2], memory=sys.argv[3],
)


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def rows(p): return [json.loads(line) for line in Path(p).read_text(encoding='utf8').splitlines()]


data = {k: read(ROOT / p) for k, p in paths.items()}
for label in ['write', 'active']:
    paths[label + 'Gate'] = data[label]['actorReceipt']
    data[label + 'Gate'] = read(paths[label + 'Gate'])
paths['memoryProcess'] = data['memory']['processReceipt']
paths['memoryGate'] = data['memory']['actorReceipt']
data['memoryProcess'] = read(paths['memoryProcess'])
data['memoryGate'] = read(paths['memoryGate'])
prior_memory = read(ROOT / 'artifacts/engine-functional/r17-media-memory/run-bmgbdspy/result.json')
for name in ['scripts/engine/check-r17-media-memory.mjs', 'scripts/engine/measure-r17-media-memory.py', 'docs/testing/R17-MEDIA-MEMORY-BASELINE-v1.json']:
    key = str(ROOT / name)
    assert prior_memory['hashes'][key] == data['memoryProcess']['hashes'][key]
old_sources = {ROOT / ('studio/server/' + n + '.ts'): (ROOT / paths['baseline']).parent / (n + '-before.ts')
               for n in ['engine-mcp-server', 'mcp-output', 'mcp-media-admission']}
bindings = 0
for label, report in data.items():
    for p, h in report.get('hashes', {}).items():
        target = Path(p).resolve()
        if label == 'baseline': target = old_sources.get(target, target)
        assert sha(target) == h, (label, p)
        bindings += 1
    for p, h in report.get('artifactHashes', {}).items():
        assert sha(p) == h, p
        bindings += 1
actor = str(ROOT / 'scripts/engine/check-r17-mcp-media-chunks.mjs')
assert data['baseline']['hashes'][actor] == data['chunks']['hashes'][actor]
prepared_path = next(p for p in data['chunks']['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items():
    assert sha(p) == h, p
    bindings += 1
wire_hashes = {}
for label in ['baseline', 'chunks']:
    raw = []
    wire_hashes[label] = {}
    for case in data[label]['cases']:
        name = case['id']
        p = next(p for p in data[label]['artifactHashes'] if p.endswith(name + '.json'))
        v = read(p)
        v['events'] = rows(Path(p).with_name(name + '-transport.jsonl'))
        wire_path = Path(p).with_name(name + '-wire.jsonl')
        wire_hashes[label][name] = sha(wire_path)
        assert v['wireBytes'] == wire_path.stat().st_size
        raw.append(v)
    data[label + 'Raw'] = raw
assert wire_hashes['baseline'] == wire_hashes['chunks']
for label in ['active', 'write']:
    parent = (ROOT / paths[label]).parent
    for case in data[label + 'Gate']['cases']:
        assert case['details'] == read(parent / (case['id'] + '.json'))
        if label == 'active': assert case['details']['nativeEvents'] == rows(parent / (case['id'] + '-native.jsonl'))


def audit(d):
    b = d['baseline']
    assert b['status'] == 'FAIL' and len(b['cases']) == 2 and len(b['failures']) == 1
    assert 'Transport chunk exceeds64KiB' in b['failures'][0]['error']
    assert b['skips'] == b['changedInputs'] == []
    for label, count in [('chunks', 2), ('frame', 8), ('owner', 5), ('media', 7), ('wire', 5),
                         ('package', 2), ('model', 4), ('guard', 4), ('writeGate', 3), ('activeGate', 3), ('memoryGate', 3)]:
        r = d[label]
        assert r['status'] == 'PASS' and len(r['cases']) == count
        assert r['failures'] == r['skips'] == r['changedInputs'] == []
        assert all(c['status'] == 'PASS' for c in r['cases'])
    for label in ['baseline', 'chunks']:
        for i, v in enumerate(d[label + 'Raw']):
            assert v['exitCode'] == 0 and not v['killed'] and v['sourceUnchanged'] and v['artifactUnchanged']
            assert v['qualification'] == v['packageExecution'] == 'NOT_RUN'
            if i == 0:
                assert v['imageCount'] == 1 and not v['toolError'] and v['returnedBytes'] == 33554432
                assert v['returnedHash'] == v['expectedHash']
            else: assert v['imageCount'] == 0 and v['toolError'] and v['code'] == 'PACKAGE_FILE_BUDGET'
            writes = [e for e in v['events'] if e['event'] == 'submit']
            serial = [e for e in v['events'] if e['event'] == 'large-json']
            assert v['transportWrites'] == len(writes) and sum(e['bytes'] for e in writes) == v['wireBytes']
            assert v['maxTransportChunkBytes'] == max(e['bytes'] for e in writes)
            assert v['largeSerializationCount'] == len(serial)
            if label == 'chunks': assert v['maxTransportChunkBytes'] <= 65536 and not serial
            elif i == 0: assert len(serial) == 1 and len(writes) == 1 and writes[0]['bytes'] > 3153920
            pending = None
            for e in v['events']:
                if e['event'] == 'submit':
                    assert pending is None
                    pending = e['id']
                elif e['event'] == 'callback':
                    assert pending == e['id'] and not e['error']
                    pending = None
            assert pending is None
    for i, c in enumerate(d['writeGate']['cases']):
        v = c['details']
        assert v['restored'] and v['reportUnchanged'] and v['fullReviewPreserved']
        assert v['initialTransactionCount'] == (0 if i == 2 else 1) and v['lostApplyReplyAbsent'] and not v['originalKilled']
        assert v['expiredProofRejected'] if i == 2 else v['duplicateApplyNoNewTransaction']
        assert not v['automaticRollback'] and v['performanceQualification'] == v['inFlightTransactionInterruption'] == 'NOT_RUN'
    for i, c in enumerate(d['activeGate']['cases']):
        v = c['details']
        assert 1 <= v['triggerExpectedTick'] < 3600
        assert v['nativeClosed'] and v['sourceUnchanged'] and v['reportUnchanged'] and not v['killed']
        assert v['code'] == (1 if i == 2 else 0)
        assert not any(r['path'] == 'tests/active.test.json' for r in v['reports'])
        assert any(e['event'] == 'advance' and e['pid'] == v['nativePid'] and e['expectedTick'] >= 1 for e in v['nativeEvents'])
        assert any(e['event'] == 'native-close' and e['pid'] == v['nativePid'] for e in v['nativeEvents'])
        if i == 0: assert v['replyIds'] == [1, 3]
    for label in ['write', 'active']:
        r = d[label]
        assert r['status'] == 'PASS_SCOPED_DELIVERY' and not r['changedInputs'] and not r['formalAdmission']
        assert r['coverage']['unavailable'] == r['coverage']['late'] == []
        assert r['retirement']['consecutiveEmptySamples'] == 5
        assert r['qualification'] == r['retentionQualification'] == 'NOT_RUN'
    assert len(d['static']['checks']) == 2 and all(c['exitCode'] == 0 for c in d['static']['checks'])
    m = d['memory']
    assert m['prepared'] == prepared_path and len(m['cohorts']) == 3
    assert m['requests'] == dict(warm=24, measured=72, total=96, completeWireHashVerified=96)
    assert m['qualification'] == m['retentionQualification'] == 'NOT_RUN' and not m['formalAdmission']
    assert len(m['negativeControls']) == 8 and all(c['rejected'] for c in m['negativeControls'])


audit(data)
controls = []
mutations = {
    'missing-case': lambda d: d['frame']['cases'].pop(),
    'hidden-skip': lambda d: d['owner']['skips'].append('lost'),
    'source-drift': lambda d: d['chunks']['changedInputs'].append('lost'),
    'false-byte-count': lambda d: d['chunksRaw'][0].update(wireBytes=1),
    'overlapping-chunks': lambda d: d['chunksRaw'][0]['events'].insert(1, dict(event='submit', id=-1, bytes=1)),
    'callback-error': lambda d: next(e for e in d['chunksRaw'][0]['events'] if e['event'] == 'callback').update(error=True),
    'lost-write-reconciliation': lambda d: d['writeGate']['cases'][0]['details'].update(duplicateApplyNoNewTransaction=False),
    'lost-retirement': lambda d: d['active']['retirement'].update(consecutiveEmptySamples=4),
    'reduced-memory-workload': lambda d: d['memory']['requests'].update(total=95),
    'fabricated-qualification': lambda d: d['memory'].update(qualification='PASS'),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(data)
    mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
base = ROOT / 'artifacts/engine-functional/r17-media-chunks-record'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = dict(identity='r17-mcp-media-chunks/1', status='PASS_SCOPED_MEDIA_TRANSPORT', receipts=paths,
              prepared=prepared_path, bindings=bindings, functionalChecks=46, negativeControls=controls,
              wireHashes=wire_hashes, before={k: data['baselineRaw'][0][k] for k in ['wireBytes', 'maxTransportChunkBytes', 'transportWrites', 'largeSerializationCount']},
              after={k: data['chunksRaw'][0][k] for k in ['wireBytes', 'maxTransportChunkBytes', 'transportWrites', 'largeSerializationCount']},
              memoryReceipt=paths['memory'], qualification='NOT_RUN', retentionQualification='NOT_RUN', formalAdmission=False,
              formalProgress='33/48; R16 3/6; R17 0/6',
              preservedHistory=['Original real1PASS/1FAIL baseline and3 product snapshots retained.',
                                'First scoped buildZ92jwI passes retained as superseded after sparse-slot/omitted-property compatibility repair; serializer and actor snapshots retained.',
                                'Initial lint failure run-jfq4qiij retained; two test-style repairs, no weakened assertions.'],
              limitations=['Resident PNG/Base64 still exists; no full streaming-file guarantee.',
                           'Synthetic archived receipt is not real package execution.',
                           'Memory samples are diagnostic, not paired causal performance qualification.',
                           'Partial failed frames require reconnect/reconciliation; no automatic rollback.'],
              hashes={str(p): sha(p) for p in [Path(__file__).resolve(), *[ROOT / p for p in paths.values()]]})
target = out / 'record.json'
target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), functionalChecks=46, negativeControls=len(controls), bindings=bindings)))
