"""Audit raw input admission and current delivery regressions without RSS claims."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
paths = dict(
    baseline='artifacts/engine-functional/R17/P88-02-mcp-input-framing/run-FYlY1A/result.json',
    framing='artifacts/engine-functional/R17/P88-02-mcp-input-framing/run-2mBlUf/result.json',
    owner='artifacts/engine-functional/R17/P88-02-mcp-input-owner/run-ltSc37/result.json',
    metadata='artifacts/engine-functional/R17/P88-02-mcp-wire/run-hLvxUr/result.json',
    write='artifacts/engine-functional/r17-mcp-output-native/run-meha50z9/result.json',
    active='artifacts/engine-functional/r17-mcp-output-native/run-sl_vfwl9/result.json',
    guard='artifacts/r10-architecture/P68-01/run-O2xYmu/result.json',
    static='artifacts/engine-functional/r17-mcp-input-verification/run-xiwdnypx/result.json',
)


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def rows(p): return [json.loads(line) for line in Path(p).read_text(encoding='utf8').splitlines()]


data = {k: read(ROOT / p) for k, p in paths.items()}
for label in ['write', 'active']:
    paths[label + 'Gate'] = data[label]['actorReceipt']
    data[label + 'Gate'] = read(paths[label + 'Gate'])
old_server = (ROOT / paths['baseline']).parent / 'engine-mcp-server-before.ts'
for label, report in data.items():
    for p, h in report.get('hashes', {}).items():
        target = Path(p)
        if label == 'baseline' and target.resolve() == ROOT / 'studio/server/engine-mcp-server.ts': target = old_server
        assert sha(target) == h, (label, p)
    for p, h in report.get('artifactHashes', {}).items(): assert sha(p) == h, p
actor = str(ROOT / 'scripts/engine/check-r17-mcp-input-framing.mjs')
assert data['baseline']['hashes'][actor] == data['framing']['hashes'][actor]
prepared_path = next(p for p in data['framing']['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items(): assert sha(p) == h, p
for label in ['baseline', 'framing']:
    data[label + 'Raw'] = []
    for case in data[label]['cases']:
        p = next(p for p in data[label]['artifactHashes'] if p.endswith(case['id'] + '.json'))
        value = read(p)
        assert value['replies'] == rows(Path(p).with_name(case['id'] + '-wire.jsonl'))
        data[label + 'Raw'].append(value)
for label in ['active', 'write']:
    parent = (ROOT / paths[label]).parent
    for case in data[label + 'Gate']['cases']:
        assert case['details'] == read(parent / (case['id'] + '.json'))
        if label == 'active': assert case['details']['nativeEvents'] == rows(parent / (case['id'] + '-native.jsonl'))


def audit(d):
    b = d['baseline']
    assert b['status'] == 'FAIL' and len(b['cases']) == len(b['failures']) == 2
    assert not b['skips'] and not b['changedInputs']
    assert all('Oversized ping was dispatched' in c['error'] for c in b['cases'])
    for i, raw in enumerate(d['baselineRaw']):
        assert raw['code'] == 0 and not raw['killed'] and raw['sourceUnchanged']
        assert any(r['id'] == 2 and r['result'] == {} for r in raw['replies'])
        if i == 1: assert raw['beforeDelimiter'] == []
    for label, count in [('framing', 2), ('owner', 7), ('metadata', 3), ('writeGate', 3), ('activeGate', 3), ('guard', 4)]:
        r = d[label]
        assert r['status'] == 'PASS' and len(r['cases']) == count
        assert r['failures'] == r['skips'] == r['changedInputs'] == [] and all(c['status'] == 'PASS' for c in r['cases'])
    bound = 16 * 4194304 + 262144 + 8192
    for i, raw in enumerate(d['framingRaw']):
        assert raw['code'] == 0 and not raw['killed'] and raw['sourceUnchanged']
        assert raw['sentBytes'] == (134758444 if i == 0 else 67379243)
        assert not any(r['id'] == 2 for r in raw['replies'])
        assert next(r for r in raw['replies'] if r['id'] == 3)['result'] == {}
        errors = [r for r in raw['replies'] if r['id'] is None]
        assert len(errors) == 1 and errors[0]['error']['code'] == -32600
        assert errors[0]['error']['data'] == dict(code='MCP_INPUT_FRAME_LIMIT', maxFrameBytes=bound, operationStatus='NOT_DISPATCHED')
        assert raw['performanceQualification'] == 'NOT_RUN'
        if i == 0: assert next(r for r in raw['replies'] if r['id'] == 1)['result'] == {}
        else: assert raw['beforeDelimiter'] == errors
    owner = d['owner']['cases']
    assert owner[1]['details'] == dict(oneByteChunks=65539, slabs=2, originalChunkNotRetained=True)
    assert owner[4]['details'] == dict(eofVariants=4, closeOnce=True)
    assert owner[5]['details']['synchronousCloseStopsDispatch'] and owner[6]['details']['errorPreserved']
    for c in d['metadata']['cases']:
        v = c['details']; assert v['rejectedBeforeExecution'] and v['beforeRecoveryReports'] == 0 and v['recoveryPassed']
    for i, c in enumerate(d['activeGate']['cases']):
        v = c['details']; assert 1 <= v['triggerExpectedTick'] < 3600
        assert v['nativeClosed'] and v['sourceUnchanged'] and v['reportUnchanged'] and not v['killed']
        assert v['code'] == (1 if i == 2 else 0)
        assert not any(r['path'] == 'tests/active.test.json' for r in v['reports'])
        events = v['nativeEvents']
        assert any(e['event'] == 'advance' and e['pid'] == v['nativePid'] and e['expectedTick'] >= 1 for e in events)
        assert any(e['event'] == 'native-close' and e['pid'] == v['nativePid'] for e in events)
        assert v['cancellationPerformanceQualification'] == v['activeMutationQualification'] == 'NOT_RUN'
        if i == 0: assert v['replyIds'] == [1, 3]
    for i, c in enumerate(d['writeGate']['cases']):
        v = c['details']; assert v['restored'] and v['reportUnchanged'] and v['fullReviewPreserved']
        assert v['initialTransactionCount'] == (0 if i == 2 else 1) and v['lostApplyReplyAbsent'] and not v['originalKilled']
        assert v['expiredProofRejected'] if i == 2 else v['duplicateApplyNoNewTransaction']
        assert not v['automaticRollback'] and v['performanceQualification'] == v['inFlightTransactionInterruption'] == 'NOT_RUN'
    for label in ['write', 'active']:
        r = d[label]; assert r['status'] == 'PASS_SCOPED_DELIVERY' and not r['changedInputs'] and not r['formalAdmission']
        assert r['coverage']['unavailable'] == r['coverage']['late'] == [] and r['retirement']['consecutiveEmptySamples'] == 5
        assert r['qualification'] == r['retentionQualification'] == 'NOT_RUN'
    assert len(d['static']['checks']) == 2 and all(c['exitCode'] == 0 for c in d['static']['checks'])


audit(data)
controls = []
mutations = {
    'oversized-frame-dispatched': lambda d: d['framingRaw'][0]['replies'].append(dict(id=2, result={})),
    'exact-frame-rejected': lambda d: d['framingRaw'][0]['replies'][0].update(result=None),
    'no-early-rejection': lambda d: d['framingRaw'][1].update(beforeDelimiter=[]),
    'wrong-budget': lambda d: d['framingRaw'][0]['replies'][1]['error']['data'].update(maxFrameBytes=65536),
    'unbounded-slab-metadata': lambda d: d['owner']['cases'][1]['details'].update(slabs=65539),
    'missing-eof-case': lambda d: d['owner']['cases'][4]['details'].update(eofVariants=3),
    'active-native-not-closed': lambda d: d['activeGate']['cases'][1]['details'].update(nativeClosed=False),
    'lost-write-receipt': lambda d: d['writeGate']['cases'][0]['details'].update(initialTransactionCount=0),
    'false-retention-qualification': lambda d: d['write'].update(retentionQualification='PASS'),
    'sample-gap': lambda d: d['active']['coverage']['unavailable'].append(1),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(data); mutate(damaged)
    try: audit(damaged)
    except (AssertionError, StopIteration): controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
base = ROOT / 'artifacts/engine-functional/r17-mcp-input-record'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = dict(identity='r17-mcp-input-framing/1', status='PASS_SCOPED_INPUT_FRAMING', reports=paths, prepared=prepared_path,
              productChange='Count raw UTF8 frame bytes before JSON.parse; fixed slabs, one immediate rejection, discard oversized suffix through delimiter, then recover. Existing dispatch and cancellation remain.',
              baseline='Both real private Rust/Electron cases dispatched oversized requests before repair; identical actor retained with old server snapshot.',
              checks=dict(framing=2, storageAndLifecycle=7, originalMetadata=3, actualNativeWriteJourney=3, actualActiveNativeRetirement=3, dependencyGuard=4, total=22, lint='PASS', targetedTypecheck='PASS'),
              negativeControls=controls, qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48; R16 3/6; R17 0/6',
              limitations=['67,379,200 is raw frame capacity; domain budgets still apply', 'Arbitrary whitespace/escape expansion consumes wire capacity', 'At accepted-frame decode, Buffer.concat makes one temporary contiguous copy; strings/JSON objects and already dispatched async work are separate allocations', 'No RSS, progress/media capacity, cancellation latency, full installed delivery or round qualification'],
              hashes={str(ROOT / p): sha(ROOT / p) for p in [*paths.values(), prepared_path, str(old_server), str(Path(__file__).resolve()), 'docs/design/R17-MCP-INPUT-FRAMING-v1.json']})
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), checks=22, negativeControls=len(controls))))
