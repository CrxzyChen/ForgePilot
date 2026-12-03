"""Review actual ordinary cases and samples; never promote short windows to N08 qualification."""
import hashlib
import json
from pathlib import Path
import sys

root = Path(__file__).resolve().parents[2]
base = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
collection = Path(sys.argv[2]).resolve() if len(sys.argv)>2 else base/'service-ordinary-results.json'
assert collection.parent == base
state = read(collection)
assert state['status'] == 'PASS_COLLECTION_REQUIRES_ACCEPTANCE_REVIEW'
assert len(state['steps']) == 25 and all(s['exit'] == 0 for s in state['steps'])
steps = {s['name']: s for s in state['steps']}
assert len(steps) == 25
evidence = []

def bound(path):
    path = Path(path)
    evidence.append(dict(path=str(path), sha256=sha(path)))
    return read(path)

def summary(name):
    return json.loads(Path(steps[name]['stdout']).read_text(encoding='utf8').strip().splitlines()[-1])

def result(name):
    return bound(Path(summary(name)['out'])/'result.json')

binding = read(base/'after/build-binding.json')
for path, expected in binding['sourceHashes'].items():
    assert sha(path) == expected, path
assert sha(binding['executable']) == binding['executableSha256']
assert sha(root/'target/release/ai-game-player.exe') == binding['executableSha256']

frames = {}
def presentation_rate(rows):
    assert len(rows) == 4200
    pairs = list(zip(rows[599:-1], rows[600:]))
    assert len(pairs) == 3600 and all(b[1] > a[1] and b[0] >= a[0] for a, b in pairs)
    seconds = (rows[-1][1] - rows[599][1]) / 1e6
    changed = sum(b[0] != a[0] for a, b in pairs)
    return dict(presentSubmissionsPerSecond=3600/seconds, newStateSubmissionsPerSecond=changed/seconds,
                repeatedTickSubmissions=3600-changed, scope='Host post-present timestamps; not physical scanout')
commits = bound(base/'after/commit-window/result.json')
assert commits['status'] == 'PASS_COMMIT_ENDPOINT_COLLECTION'
assert len(commits['checks']) == 11 and len(commits['measurement']['negativeControls']) == 14
for host in ['player', 'studio']:
    joined = bound(steps[host+'-frame-join']['stdout'])
    assert joined['status'] == 'PASS_JOINED_HOST_FRAME_RECORDS'
    assert joined['matchedCpuGpuPresentationRows'] == 4200
    assert joined['completeCpuP95Ms'] <= 16.7
    assert len(joined['negativeControls']) == 12
    assert joined['frameProfileRetirement']['status'] == 'DRAINED'
    frames[host] = {k: joined[k] for k in ['completeCpuP95Ms', 'gpuMainRenderP95Ms',
        'commitsPerSecond', 'commitGapP95Ms', 'commitGapMaxMs', 'matchedCpuGpuPresentationRows']}
    if host == 'studio':
        assert sha(joined['path']) == joined['sha256']
        frames[host]['presentation'] = presentation_rate(bound(joined['path'])['observation']['presentationRows'])

inputs = {}
def input_row(data, path):
    assert data['failures'] == [] and data.get('skips', []) == []
    assert len(data['samples']) == 120 and data['inputP95Ms'] <= 100
    assert not data.get('forced', False)
    return dict(path=str(path), samples=120, inputP95Ms=data['inputP95Ms'],
                inputMaxMs=data['inputMaxMs'], closeMs=data['closeMs'])

for group in ['native-pose', 'studio-pose', 'studio-material']:
    rows = []
    for i in range(1, 4):
        path = Path(summary(f'{group}-{i}')['out'])/'result.json'
        data = bound(path)
        if group == 'native-pose':
            assert data['status'] == 'MEASURED' and data['qualification'] == 'PASS_IK_POSE_INPUT'
            assert data['construction']['residentOutputsAfterClose'] == 0
            raw, raw_path = data, path
        else:
            assert data['status'] == ('PASS_ORDINARY_STUDIO_POSE_INPUT' if group == 'studio-pose' else 'PASS_ORDINARY_STUDIO_POSTED_PIXEL')
            assert data['retirement']['alive'] == [] and not data.get('forcedCleanup', False)
            assert data['exit'] == dict(code=0, signal=None)
            for key in ['workerReleased', 'audioReleased', 'rendererReleased', 'windowReleased']:
                assert data['stopped']['terminal'][key] is True
            raw_path = data['input']['path']; assert sha(raw_path) == data['input']['sha256']
            raw = bound(raw_path)
        rows.append(input_row(raw, raw_path))
    inputs[group] = rows
material = result('native-material-3')
assert material['status'] == 'MEASURED' and material['qualification'] == 'PASS_POSTED_COMPOSED_PIXEL'
assert len(material['repetitions']) == 3
inputs['native-material'] = []
for row in material['repetitions']:
    assert sha(row['path']) == row['sha256'] and row['budget'] == 'PASS'
    inputs['native-material'].append(input_row(bound(row['path']), row['path']))
assert sum(r['samples'] for rows in inputs.values() for r in rows) == 1440

images = result('actual-image-device')
assert images['status'] == 'PASS_EXACT_IMAGE_AND_DEVICE_LIFECYCLE' and len(images['cases']) == 3
assert all(c['status'] == 'PASS' and sha(c['png']) == c['pngSha256'] for c in images['cases'])
assert len({c['pngSha256'] for c in images['cases']}) == 1
integration = bound(state['links']['integration'])
assert integration['status'] == 'PASS_INTEGRATION_NOT_PERFORMANCE' and len(integration['cases']) == 6
coverage = []
for case in integration['cases']:
    assert case['status'] == 'PASS' and case['coverage'] and sha(case['path']) == case['sha256']
    data = bound(case['path'])
    assert data['cases'] and all(c['status'] == 'PASS' for c in data['cases'])
    assert case['coverage'] == [c['name'] for c in data['cases']]
    coverage.append(dict(group=case['name'], cases=case['coverage']))

trace = [json.loads(line) for line in (base/'after/window/stderr.txt').read_text(encoding='utf8').splitlines() if line.startswith('{')]
outputs = [r for r in trace if r.get('kind') == 'native-window-trace-output/1']
assert len(outputs) == 1 and outputs[0]['deliveryStatus'] == 'COMPLETE'
assert outputs[0]['droppedRecords'] == outputs[0]['retainedBytesAfterJoin'] == 0
assert not any(r.get('stage') == 'trace-truncated' for r in trace)
frames['player']['presentation'] = presentation_rate([[r['tick'], r['atMicros']] for r in trace if r.get('stage') == 'present-submitted'])

report = dict(identity='tick-preparation-candidate-review/1',
    status='PASS_ORDINARY_CANDIDATE_VALIDATION_NOT_FULL_QUALIFICATION',
    method=dict(path=str(Path(__file__).resolve()), sha256=sha(__file__)),
    build=str(base/'after/build-binding.json'), collection=dict(path=str(collection),sha256=sha(collection)),
    originalFailure=state.get('originalFailure'),frames=frames, inputs=inputs,
    totalInputSamples=1440, lifecycleCoverage=coverage, exactImageAndActualDeviceRecreation=True,
    traceDelivery=outputs[0], evidence=evidence,
    retainedFailures=['host-services-verification-mhas2fei ordinary Player post-present stall: historical cause unassigned',
                      'studio-pose-input-Gyq4IV/capture-TYLMIN held-pose failure: historical cause unassigned'],
    qualification=dict(ordinaryMixedWindowBudgets='PASS', fullN08ProfileMatrix='NOT_RUN',
                       sustained60Hz='NOT_QUALIFIED', sixtyMinuteStability='NOT_RUN', physicalInputToPhoton='NOT_RUN'))
path = base/'tick-preparation-review.json'
assert not path.exists()
path.write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(path=str(path), status=report['status'], frames=frames,
    inputP95Ms={k:[r['inputP95Ms'] for r in rows] for k, rows in inputs.items()},
    lifecycleCases=sum(len(c['cases']) for c in coverage), qualification=report['qualification'])))
