"""Check a longer ordinary control against the unchanged complete-frame minimum."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
request_path, pipeline_path = [Path(p).resolve() for p in sys.argv[1:]]
folder = request_path.parent
base = ROOT / 'artifacts/engine-functional/r16-completed-frame-window'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
hashes, cases = {}, []


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def bind(path, expected=None):
    actual = sha(path)
    assert expected is None or actual == expected, str(path)
    hashes[str(path.resolve())] = actual


request, pipeline, host = read(request_path), read(pipeline_path), read(folder / 'result.json')


def delta():
    preparation = read(folder / 'preparation.json')
    assert preparation['requestSha256'] == sha(request_path)
    previous = read(Path(preparation['previous']))
    original, candidate = [Path(r['entry']).read_bytes() for r in [previous, request]]
    before, after = b"sample('measured',600,600)", b"sample('measured',720,720)"
    assert original.count(before) == 1 and candidate == original.replace(before, after)
    for label, expected in request['hashes'].items():
        bind(Path(label), expected)
    assert set(previous['hashes']).issubset(request['hashes'])
    assert all(request['hashes'][p] == h for p, h in previous['hashes'].items())
    return {'probeReplacements': 1, 'bindings': len(request['hashes']), 'completeFrameRequirement': 600,
            'measuredCallbackAndTickMinima': 720, 'originalBaseline': '597/600 FAIL preserved'}


def control():
    process = read(folder / 'control-process.json')
    assert process['exit'] == 0 and process['controlMode'] is True
    assert host['status'] == 'PASS' and host['errors'] == []
    assert not any(Path(request['control']).iterdir()), 'CONTROL_MUST_NOT_RECORD'
    assert host['warm']['lastTick'] - host['warm']['firstTick'] >= 120
    assert host['measured']['lastTick'] - host['measured']['firstTick'] >= 720
    assert len(host['measured']['rows']) >= 720
    for block in ['warm', 'measured']:
        assert read(folder / (block + '.json')) == host[block]
        for r in host[block]['rows']:
            assert r['nodes'] == 24 and r['viewport'] == [1280, 720] and r['dpi'] == 1 and r['errors'] == []
            assert r['audio']['starts'] == r['audio']['liveCursors'] == 32 and r['audio']['stops'] == 0
            assert r['audio']['decodes'] == 4 and len(r['audio']['contexts']) == 1
    assert host['retiredAudio']['starts'] == host['retiredAudio']['stops'] == 32
    assert host['retiredAudio']['contexts'] == [] and host['retiredAudio']['liveCursors'] == 0
    natives = [p for p in host['endTree']['processes'] if p['name'] in ['game-runtime.exe', 'ui-runtime-v2.exe', 'studio-host-clock.exe']]
    assert len(natives) == 3
    closed = {(p['pid'], p['birthFileTime100ns']) for p in host['closedTree']['processes']}
    assert all((p['pid'], p['birthFileTime100ns']) not in closed for p in natives)
    return {'host': 'PASS', 'measuredCallbacks': len(host['measured']['rows']), 'measuredTicks': 720,
            'retiredVoices': 32, 'retiredNativeProcesses': 3, 'wprCommands': 0}


def frame_ids():
    assert Path(pipeline['sourceRaw']).resolve() == folder
    assert pipeline['status'] == 'PASS' and all(c['status'] == 'PASS' for c in pipeline['cases'])
    assert not pipeline['collisions'] and not pipeline['measuredUnmatched']
    for label, expected in pipeline['hashes'].items():
        bind(Path(label), expected)
    path = Path(pipeline['frameRows']['path'])
    bind(path, pipeline['frameRows']['sha256'])
    return {'pipelineCases': len(pipeline['cases']), 'boundaries': pipeline['boundaries'],
            'completeStates': pipeline['completeStates'], 'joins': pipeline['presentedJoins']}


def frame_minimum():
    rows = read(Path(pipeline['frameRows']['path']))
    presented = [r for r in rows if r['boundary'] == 'inside' and r['reporter']['state'] == 'STATE_PRESENTED_ALL']
    assert len(presented) == pipeline['completeStates']['STATE_PRESENTED_ALL'] >= 600
    assert all(len(r['drawEventIndices']) == 1 and r['matchingAggregationEventIndices'] for r in presented)
    identities = [(r['reporter']['layer_tree_host_id'], r['reporter']['frame_sequence']) for r in presented]
    assert len(set(identities)) == len(presented)
    return {'completePresentedFrames': len(presented), 'requirement': 600, 'frameCount': 'PASS',
            'selection': 'Every complete presented frame inside markers;no fastest-frame subset',
            'qualification': 'ordinary instrumentedDPR1control only;GPUmainpass and fullR16 NOT_RUN'}


print(json.dumps({'output': str(out)}), flush=True)
for identity, action in [('immutable-baseline-and-single-probe-delta', delta), ('ordinary-control-original-assertions', control),
                         ('exact-compositor-frame-identities', frame_ids), ('at-least600-complete-presented-frames', frame_minimum)]:
    try:
        assert all(c['status'] == 'PASS' for c in cases), 'PREREQUISITE_FAILED'
        cases.append({'id': identity, 'status': 'PASS', 'detail': action()})
    except Exception as error:
        cases.append({'id': identity, 'status': 'FAIL', 'error': str(error)})
    print(json.dumps({'case': identity, 'status': cases[-1]['status']}), flush=True)
for path in [Path(__file__), request_path, pipeline_path, folder / 'result.json', folder / 'control-process.json',
             folder / 'preparation.json', folder / 'trace-transport.json', folder / 'process-observations.json',
             ROOT / 'docs/testing/R16-COMPLETED-FRAME-WINDOW.json']:
    bind(path)
result = {'identity': 'r16-completed-frame-window/1', 'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL',
          'cases': cases, 'qualification': 'NOT_RUN', 'hashes': hashes,
          'limits': 'Control frame count only. ActualWPR,GPUmainpass,physicalDPI/repetitions,RSS/font/devices and formalacceptance remain separate.'}
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps({'result': str(out / 'result.json'), 'status': result['status'], 'cases': cases}), flush=True)
raise SystemExit(result['status'] != 'PASS')
