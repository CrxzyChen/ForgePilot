"""Current shared-host evidence; short windows do not grant long-run qualification."""
import hashlib
import json
import math
from pathlib import Path

root = Path(__file__).resolve().parents[2]
n08 = root/'artifacts/engine-product/N08'
base = n08/'host-services-verification-5wgj6r0x'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding_path = base/'after/build-binding.json'
binding = read(binding_path)
for path, expected in binding['sourceHashes'].items():
    archived = base/'after/sources'/Path(path).relative_to(root)
    assert sha(archived) == expected, path
assert sha(binding['executable']) == sha(root/'target/release/ai-game-player.exe') == binding['executableSha256']
previous = read(n08/'host-services-verification-l5ej049q/after/build-binding.json')
assert previous['executableSha256'] == binding['executableSha256']
auxiliary = str(root/'crates/player/src/bin/window-gpu-profile-probe.rs')
assert [p for p, h in previous['sourceHashes'].items() if binding['sourceHashes'].get(p) != h] == [auxiliary]
rows = read(base/'ordinary-revalidation.json')
assert len(rows) == 11 and all(r['exit'] == 0 for r in rows)
runs = {r['name']: json.loads(r['stdout'].strip().splitlines()[-1]) for r in rows}
evidence = {}


def record(name, path):
    path = Path(path)
    evidence[name] = dict(path=str(path), sha256=sha(path))
    return read(path)


def prepared(path):
    data = read(path)
    for p, h in data['hashes'].items():
        assert sha(p) == h, p


def pixels(path, pose, warmup_tick=None):
    data = read(path)
    assert not data['failures'] and not data['skips'] and not data.get('forced') and not data.get('closeError')
    assert len(data['samples']) == 120
    assert data.get('actualSourceTicks', warmup_tick) is not None
    assert data.get('actualSourceTicks', warmup_tick) >= 720
    assert data['inputP95Ms'] == sorted(s['elapsedMs'] for s in data['samples'])[113] <= 100
    if pose:
        assert data['status'] == 'MEASURED' and data['qualification'] == 'PASS_IK_POSE_INPUT'
        assert len(data['holds']) == 2
        for i, hold in enumerate(data['holds']):
            assert hold['value'] == i and hold['observations'] >= 100
            assert hold['correct'] / hold['observations'] >= .9 and not hold['opposite']
        assert all(s['value'] == s['pose']['state'] for s in data['samples'])
        for p, h in data['methodHashes'].items():
            assert sha(p) == h, p
    else:
        assert data['status'] == 'PASS'
    return dict(inputP95Ms=data['inputP95Ms'], inputMaxMs=data['inputMaxMs'], closeMs=data['closeMs'], samples=120)


inputs = dict(nativePose=[], studioPose=[], nativeMaterial=[], studioMaterial=[])
native_pose = n08/'native-pose-input-hZIXbP'
prepared(native_pose/'prepared.json')
for i, path in enumerate([native_pose/'pose-input-hb3ud1jv/result.json'] + [Path(runs[f'native-pose-{i}']['out'])/'result.json' for i in [2, 3]]):
    data = record(f'native-pose-{i+1}', path)
    construction = data['construction']
    assert construction['residentOutputsAfterClose'] == 0
    assert construction['presentation']['cadence']['lastFrameActors'] == 32 and construction['presentation']['outputs'] == 128
    inputs['nativePose'].append(pixels(path, True))
for kind, folder, pose in [('studioPose', 'studio-pose-input-vxmBsu', True), ('studioMaterial', 'studio-ordinary-input-kj45Ch', False)]:
    prepared(n08/folder/'prepared.json')
    for i in range(1, 4):
        name = f'studio-{"pose" if pose else "material"}-{i}'
        path = Path(runs[name]['out'])/'result.json'
        data = record(name, path)
        assert data['status'] == ('PASS_ORDINARY_STUDIO_POSE_INPUT' if pose else 'PASS_ORDINARY_STUDIO_POSTED_PIXEL')
        assert data['qualification'] == 'PASS_POSTED_COMPOSED_PIXEL'
        assert sha(data['prepared']) == data['preparedSha256'] and sha(data['harness']['path']) == data['harness']['sha256']
        assert data['beforeInput']['tick'] >= 720 and not data['beforeInput']['overloadObserved']
        assert data['exit'] == dict(code=0, signal=None) and not data.get('forcedCleanup') and not data['retirement']['alive']
        stopped = data['stopped']
        assert stopped['processRetired'] and not stopped['forced'] and not stopped['error']
        assert all(stopped['terminal'][k] for k in ['workerReleased','audioReleased','rendererReleased','windowReleased'])
        assert sha(data['input']['path']) == data['input']['sha256']
        inputs[kind].append(pixels(data['input']['path'], pose, data['beforeInput']['tick']))
prepared(n08/'native-mixed-input-FU973t/prepared.json')
native = record('native-material', n08/'native-mixed-input-FU973t/capture-xjmx32xw/result.json')
assert native['status'] == 'MEASURED' and native['qualification'] == 'PASS_POSTED_COMPOSED_PIXEL'
assert len(native['repetitions']) == 3
for rep in native['repetitions']:
    assert sha(rep['path']) == rep['sha256'] and rep['budget'] == 'PASS'
    inputs['nativeMaterial'].append(pixels(rep['path'], False))

targeted = record('targeted', n08/'immutable-mesh-checks-3mg_ub9i/result.json')
assert targeted['status'] == 'PASS_TARGETED_NOT_PERFORMANCE'
assert all(c['status'] == 'ok' and c['failed'] == c['exitCode'] == 0 for c in targeted['cases'])
assert sum(c['passed'] for c in targeted['cases']) == 93 and sum(c['ignored'] for c in targeted['cases']) == 1
def candidate_hash(path):
    archived = base/'after/sources'/Path(path).relative_to(root)
    return sha(archived if archived.exists() else path)
assert [p for p,h in targeted['sourceHashes'].items() if candidate_hash(p) != h] == [auxiliary]
integration = record('integration', n08/'native-preview-integration-qrtxPB/result.json')
assert integration['status'] == 'PASS_INTEGRATION_NOT_PERFORMANCE' and len(integration['cases']) == 6
assert all(c['status'] == 'PASS' for c in integration['cases'])
assert sum(len(c['coverage']) for c in integration['cases']) == 32
architecture = record('architecture', root/'artifacts/r10-architecture/P68-01/run-DhiwH0/result.json')
assert architecture['status'] == 'PASS' and len(architecture['cases']) == 4 and all(c['status'] == 'PASS' for c in architecture['cases'])
selector = record('native-host-observation', n08/'native-host-observation-check-tkQdYe/result.json')
assert selector['status'] == 'PASS_SELECTION_AND_OBSERVED_HOST_NOT_PERFORMANCE' and len(selector['cases']) == 16
gpu = record('gpu-capacity', n08/'native-host-observation-baseline-o778wftr/gpu-capacity-identity-result.json')
assert gpu['version'] == 'player-gpu-query-capacity/2' and gpu['status'] == 'PASS' and len(gpu['reports']) == 8
assert gpu['invalidCapacitiesRejected'] == [0, 4201] and gpu['emptyRejected']
for case in gpu['reports']:
    measured = case['measured']
    assert measured['status'] == 'INCOMPLETE' and measured['reason'] == 'CAPACITY_OR_UNPRESENTED_SUBMISSION'
    assert measured['queryPairs'] == len(measured['samples']) == case['submitted']
    assert not measured['scopeErrors'] and measured['omittedSubmissions'] == 0

studio = record('studio-frame', n08/'native-preview-studio-UzvxFy/capture-uNEuAN/result.json')
assert studio['status'] == 'PASS_ORDINARY_STUDIO_FRAME_COLLECTION' and studio['retirement']['alive'] == []
archive = n08/'native-host-observation-baseline-o778wftr/cdp-close-baseline/check-studio-host-observation.mjs'
assert sha(archive) == studio['harness']['sha256']
joined = record('studio-frame-joined', Path(studio['measurement']['path']).with_suffix('.verified.json'))
assert joined['status'] == 'PASS_JOINED_HOST_FRAME_RECORDS' and len(joined['negativeControls']) == 12
assert joined['sha256'] == studio['measurement']['sha256'] == sha(studio['measurement']['path'])
assert joined['completeCpuP95Ms'] <= 16.7
frame = record('player-frame', base/'after/window/result.json')
assert frame['status'] == 'PASS_4200_ORDINARY_PRESENTATION_COLLECTION'
assert len(frame['negativeControls']) == 6 and len(frame['cliControls']) == 5
data = read(base/'after/window/stdout.txt')
cpu = data['completeFrameTimings']
assert cpu['status'] == 'MEASURED' and cpu['completedPresentations'] == 4200 and cpu['pendingCallbacks'] == 0
values = sorted(r['hostCompletePresentationMs'] for r in cpu['rows'][600:])
assert len(values) == 3600 and values[math.ceil(len(values)*.95)-1] <= 16.7
commit = record('player-commits', base/'after/commit-window/result.json')
assert commit['status'] == 'PASS_COMMIT_ENDPOINT_COLLECTION' and len(commit['checks']) == 11
assert len(commit['measurement']['negativeControls']) == 14
images_summary = json.loads((base/'actual-device-lifecycle.stdout').read_text(encoding='utf-8').strip().splitlines()[-1])
images = record('actual-device-lifecycle', Path(images_summary['out'])/'result.json')
assert images['status'] == 'PASS_EXACT_IMAGE_AND_DEVICE_LIFECYCLE' and len(images['cases']) == 3
assert len({c['pngSha256'] for c in images['cases']}) == 1
report = dict(identity='shared-host-acceptance/1', status='INPUT_AND_STUDIO_FRAME_PASS_PLAYER_PROFILE_TAIL_OPEN', task='N08-07',
              sourceBinding=str(binding_path), executableSha256=binding['executableSha256'], evidence=evidence,
              inputs=inputs, inputSamples=1440, tests=dict(targetedPassed=93, ignored=1, integrationCases=32, dependencyCases=4),
              studio=dict(metrics=studio['metrics'], joined=joined),
              player=dict(fullCpuP95Ms=values[math.ceil(len(values)*.95)-1], fullCpuMeanMs=sum(values)/len(values),
                          frameCommitLedgerStatus=data['commitLedger']['status'], frameCommitLedgerFailure=data['commitLedger']['failure'],
                          independentCommitClock=commit['measurement']['measurement']['fixedWindow']),
              sourceReuse=dict(onlyChangedAuxiliary=auxiliary, scope='The 93 cases target --bin ai-game-player. Only the separately compiled GPU probe changed; release ai-game-player bytes and every other test source are identical.'),
              remaining=dict(N08_07_A3='PLAYER_PROFILE_RETIREMENT_FIX_UNDER_VERIFICATION', N08_08='NOT_STARTED', N08_09='NOT_STARTED', N08_02='NOT_COMPLETE', N08_03='NOT_RUN', physicalInputToPhoton='NOT_RUN'),
              retainedFailures=[
                  'Prior SDK save M39kID, 122.267635ms scheduler stall and Tick3305 overload remain historical failures; current short windows do not erase them.',
                  'Previous 2k39l4lc frame-window commit ledger INVALID/STEP_FAILED at shutdown; its CPU/GPU rows and separate commit endpoint are distinct evidence, not a valid frame-window commit ledger.',
                  'This 5wgj6r0x Player frame window also ended with INVALID/STEP_FAILED at tick4211. Retained as the ordered frame-retirement fix baseline; not claimed as a valid commit ledger.',
                  'Full package check exposed stale auxiliary probe imports/signatures; corrected, initial compiler log retained.',
                  'GPU capacity probe initial current API run failed GPU_PROFILE_IDENTITY; added explicit unique scope/device/tick identity, production validation unchanged.',
                  'First Studio observer teardown waited for a vanished CDP response; all processes had exited normally. Harness now rejects pending requests on WebSocket close; original passing capture retained.',
                  'Initial observation configuration test cleanup used rmSync on a directory; corrected to rmdirSync, no production weakening.',
              ])
out = base/'progress.json'
out.write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps(dict(path=str(out), status=report['status'], inputs={k:[r['inputP95Ms'] for r in v] for k,v in inputs.items()}, player=report['player'], studio=studio['metrics'])))
