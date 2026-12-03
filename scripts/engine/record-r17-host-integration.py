"""Reconcile real four-path component parity and shared MCP trace selection."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT = Path(__file__).resolve().parents[2]
paths = dict(
    baseline='artifacts/engine-functional/R17/P89-01-host-integration/run-5BHIkA/result.json',
    hosts='artifacts/engine-functional/R17/P89-01-host-integration/run-mc36ms/result.json',
    selection='artifacts/engine-functional/R17/P89-01-mcp-component-trace/run-FUWndc/result.json',
    live='artifacts/engine-functional/R17/P89-01-mcp-component-trace-live/run-V6OA4Q/result.json',
    wire='artifacts/engine-functional/R17/P88-02-mcp-wire-boundary/run-QxumpY/result.json',
    guard='artifacts/r10-architecture/P68-01/run-YEwroz/result.json',
    bridge='artifacts/r10-live-runtime-bridge-failures-v1/run-biCdRI/result.json',
    static='artifacts/engine-functional/r17-host-integration-verification/run-y1s66c01/result.json',
)


def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def normalize(entries): return sorted([(key['object'], key['component'], value) for key, value in entries], key=lambda v: v[:2])
def observed(v): return normalize([(r['key'], r['component']) for r in v['components']])


data = {k: read(ROOT / p) for k, p in paths.items()}
bdir = (ROOT / paths['baseline']).parent
historical = {
    ROOT / 'studio/server/engine-mcp-server.ts': bdir / 'engine-mcp-server-before.ts',
    ROOT / 'scripts/engine/check-r17-host-integration.ts': bdir / 'actor-before.ts',
    ROOT / 'studio/server/native-runtime-tool-view.ts': ROOT / 'artifacts/engine-functional/R17/P89-01-host-integration/run-uIceh3/native-runtime-tool-view-before.ts',
}
bindings = 0
for label, report in data.items():
    for p, h in {**report.get('hashes', {}), **report.get('sources', {})}.items():
        target = Path(p).resolve()
        if label == 'baseline': target = historical.get(target, target)
        assert sha(target) == h, (label, p)
        bindings += 1
    for p, h in report.get('artifactHashes', {}).items():
        assert sha(p) == h, p
        bindings += 1
prepared_path = next(p for p in data['hosts']['hashes'] if p.endswith('prepared.json'))
prepared = read(prepared_path)
for p, h in {**prepared['sources'], **prepared['copied'], **prepared['hashes']}.items():
    assert sha(p) == h, p
    bindings += 1
for label in ['baseline', 'hosts']:
    data[label + 'Raw'] = [read(next(p for p in data[label]['artifactHashes'] if p.endswith(preset + '-observations.json'))) for preset in ['2d', '3d', 'mixed']]
data['liveRaw'] = read(next(p for p in data['live']['artifactHashes'] if p.endswith('observations.json')))
preactor = read(next(p for p in data['hosts']['artifactHashes'] if p.endswith('preactor.json')))
assert preactor['actorsStarted'] == 0 and len(preactor['frames']) == 24 and preactor['frames'][0] == []
assert len(preactor['drift']) == 2
assert {Path(v['path']).name for v in preactor['drift']} == {'animation_revision_test.rs', 'game-sdk-description.ts'}
assert all(sha(p) == h for p, h in preactor['sourceRows'])
for v in data['hostsRaw']:
    for p, h in v['build']['files'].items():
        original = Path(v['build']['outputDirectory']) / p
        assert sha(original) == h
        candidates = [q for q, digest in data['hosts']['artifactHashes'].items() if digest == h and '/'+v['preset']+'/portable/' in q.replace('\\', '/')]
        assert candidates, (v['preset'], p)
        assert not p.lower().endswith(('.ts', '.js', '.mjs', '.cjs'))
        assert not any(token in p.lower() for token in ['node_modules', 'electron', '.aigame'])


def audit(d):
    b = d['baseline']
    assert b['status'] == 'FAIL' and len(b['failures']) == len(b['cases']) == 3
    assert b['skips'] == b['changedInputs'] == []
    assert [c['id'] for c in b['cases']] == [c['id'] for c in d['hosts']['cases']]
    for label, count in [('hosts', 3), ('selection', 4), ('live', 1), ('wire', 5), ('guard', 4)]:
        r = d[label]
        assert r['status'] == 'PASS' and len(r['cases']) == count
        assert r['failures'] == r['skips'] == r['changedInputs'] == []
        assert all(c['status'] == 'PASS' for c in r['cases'])
    for i, count in enumerate([13, 17, 19]):
        old, v = d['baselineRaw'][i], d['hostsRaw'][i]
        assert old['mcp']['observation']['components'] == []
        assert observed(old['sdk']) == observed(old['studio']['observation'])
        expected = observed(v['sdk'])
        assert expected == observed(old['sdk']) and len(expected) == count
        assert expected == observed(v['studio']['observation']) == observed(v['mcp']['observation']) == normalize(v['player']['components'])
        assert v['sdk']['tick'] == v['studio']['tick'] == v['mcp']['tick'] == v['player']['tick'] == 24
        assert not v['sdk']['failed'] and not v['studio']['observation']['failed'] and not v['mcp']['observation']['failed']
        assert v['sourceChanges'] == 24 and len(v['frames']) == 24 and v['frames'][0] == []
        assert all(v['frames'][tick] == [dict(action='input:neutral', phase='value', value=tick % 5)] for tick in range(1, 24))
        assert v['sdkClosed'] and v['mcpClosed'] and v['studioStaleRejected'] and v['mcpStaleRejected']
        assert v['mcpSelectionNegatives'] == 3 and v['statusOnlyPreserved'] and v['projectionQuerySeparated']
        assert v['studioStopped']['status'] == 'stopped' and v['mcpStopped']['structuredContent']['status'] == 'stopped'
        assert v['playerProcess']['exitCode'] == 0 and v['playerProcess']['error'] is None and v['playerProcess']['sourceUnavailable']
        assert v['sourceUnchanged'] and v['player']['status'] == 'completed'
        assert v['dimensions'] == dict(functional='PASS_SCOPED_COMPONENT_HOST_PARITY', workloadCapacity='NOT_RUN', performance='NOT_RUN', diagnostic='RECORDED')
        assert not v['formalAdmission'] and v['qualification'] == 'NOT_RUN'
    live = d['liveRaw']
    assert live['connectedSchema']['properties']['components'] == live['standaloneSchema']['properties']['components']
    schema = live['connectedSchema']['properties']['components']
    assert schema['maxItems'] == 256 and schema['items']['properties']['object']['maxLength'] == 256
    assert live['selected']['observation']['components'] == live['direct']['observation']['components']
    assert len(live['maximum']['observation']['components']) == 256
    assert live['invalidNoNetwork'] == 3 and live['staleRejected'] and live['sourceUnchanged']
    assert live['statusOnly']['observation']['components'] == [] and live['statusOnly']['tick'] == 1
    assert live['stop']['status'] == 'stopped' and live['qualification'] == 'NOT_RUN' and not live['formalAdmission']
    bridge = d['bridge']
    assert bridge['result'] == 'PASS' and len(bridge['cases']) == 10 and bridge['performance'] == 'NOT_RUN'
    assert len(d['static']['checks']) == 2 and all(c['exitCode'] == 0 for c in d['static']['checks'])


audit(data)
controls = []
mutations = {
    'missing-preset': lambda d: d['hosts']['cases'].pop(),
    'hidden-skip': lambda d: d['hosts']['skips'].append('lost'),
    'source-drift': lambda d: d['live']['changedInputs'].append('lost'),
    'empty-mcp-components': lambda d: d['hostsRaw'][0]['mcp']['observation'].update(components=[]),
    'wrong-player-tick': lambda d: d['hostsRaw'][1]['player'].update(tick=23),
    'reduced-journey': lambda d: d['hostsRaw'][2].update(sourceChanges=8),
    'source-still-available': lambda d: d['hostsRaw'][0]['playerProcess'].update(sourceUnavailable=False),
    'invalid-query-dispatched': lambda d: d['liveRaw'].update(invalidNoNetwork=0),
    'query-advanced-world': lambda d: d['liveRaw']['statusOnly'].update(tick=2),
    'fabricated-performance': lambda d: d['hostsRaw'][0]['dimensions'].update(performance='PASS'),
}
for name, mutate in mutations.items():
    damaged = copy.deepcopy(data); mutate(damaged)
    try: audit(damaged)
    except AssertionError: controls.append(dict(id=name, rejected=True))
    else: raise AssertionError(name)
base = ROOT / 'artifacts/engine-functional/r17-host-integration-record'; base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=base))
record = dict(identity='r17-host-integration/1', status='PASS_SCOPED_HOST_COMPONENT_PARITY', receipts=paths, prepared=prepared_path,
              scopedChecks=27, bindings=bindings, negativeControls=controls,
              workload=dict(presets=3, priorAuthoringChangesPerPreset=24, hostPathsPerPreset=4, committedTicksPerHost=24, totalCommittedTicks=288, selectedComponents=[13, 17, 19], inputEventsPerHost=23),
              dimensions=dict(functional='PASS_SCOPED_COMPONENT_HOST_PARITY_AND_TRACE_SELECTION', workloadCapacity='SCOPED_COMPONENT_SELECTION_LIMIT_ONLY', performance='NOT_RUN', diagnostic='RECORDED'),
              binaryApplicability=preactor['drift'], originalFailuresPreserved=True,
              qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48; R16 3/6; R17 0/6',
              limitations=['Source SDK/Studio controller and Worker semantics are not GUI/GPU/physical input/audio qualification.',
                           'Component equality does not establish private script checkpoints or solver/external-I/O rollback.',
                           'P89 C2 approvals and C3 template initialization and P89 closing remain separately incomplete.',
                           'World binary identity is from prepared delivery; no fresh Rust test or full device qualification.'],
              hashes={str(p): sha(p) for p in [Path(__file__).resolve(), *[ROOT / p for p in paths.values()], *historical.values()]})
target = out / 'record.json'; target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), sha256=sha(target), scopedChecks=27, negativeControls=len(controls), bindings=bindings)))
