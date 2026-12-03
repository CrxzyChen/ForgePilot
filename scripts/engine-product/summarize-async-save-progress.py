"""Bind the asynchronous save slice to actual ordinary-path evidence, not final acceptance."""
import hashlib
import json
import math
from pathlib import Path

root = Path(__file__).resolve().parents[2]
n08 = root / 'artifacts/engine-product/N08'
base = n08 / 'host-services-verification-2k39l4lc'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
p95 = lambda values: sorted(values)[math.ceil(len(values) * .95) - 1]
paths = dict(
    tests=n08/'immutable-mesh-checks-9p0jrwsd/result.json',
    integration=n08/'native-preview-integration-sQomju/result.json',
    dependencies=root/'artifacts/r10-architecture/P68-01/run-RQ5wPe/result.json',
    input=n08/'native-mixed-input-E99z05/capture-7lgp4mg6/result.json',
    saveInput=n08/'native-save-input-67qEpK/capture-livwjv0t/result.json',
    close=n08/'async-save-close-LzseoT/result.json',
    image=n08/'native-path-image-lifecycle-oaqxsqpu/result.json',
    frames=base/'after/window/result.json',
    commits=base/'after/commit-window/result.json',
)
binding = read(base/'after/build-binding.json')
for path, expected in {**binding['sourceHashes'], **binding['protectedHashes']}.items():
    assert sha(path) == expected, path
assert sha(root/'target/release/ai-game-player.exe') == binding['executableSha256']
e = {key: read(path) for key, path in paths.items()}
tests = e['tests']
assert tests['status'] == 'PASS_TARGETED_NOT_PERFORMANCE'
assert sum(c['passed'] for c in tests['cases']) == 76
assert sum(c['ignored'] for c in tests['cases']) == 1
assert all(c['failed'] == 0 for c in tests['cases'])
for path, expected in tests['sourceHashes'].items():
    if path in binding['sourceHashes']:
        assert expected == binding['sourceHashes'][path], path
assert e['integration']['status'] == 'PASS_INTEGRATION_NOT_PERFORMANCE'
assert len(e['integration']['cases']) == 6
assert sum(len(c['coverage']) for c in e['integration']['cases']) == 32
assert all(c['status'] == 'PASS' for c in e['integration']['cases'])
for path, expected in e['integration']['hashes'].items():
    assert sha(path) == expected, path
for case in e['integration']['cases']:
    assert sha(case['path']) == case['sha256']
    actual = read(case['path'])
    assert len(actual['cases']) == len(case['coverage'])
    assert all(c['status'] == 'PASS' for c in actual['cases'])
assert e['dependencies']['status'] == 'PASS'
assert len(e['dependencies']['cases']) == 4
assert not e['dependencies']['failures'] and not e['dependencies']['skips']
assert not e['dependencies']['changedInputs']
for key in ['input', 'saveInput']:
    actual = e[key]
    assert actual['qualification'] == 'PASS_POSTED_COMPOSED_PIXEL'
    prepared = read(actual['prepared'])
    assert prepared['hashes'][str(root/'target/release/ai-game-player.exe')] == binding['executableSha256']
    assert len(actual['repetitions']) == 3
    for rep in actual['repetitions']:
        assert sha(rep['path']) == rep['sha256']
        detail = read(rep['path'])
        assert detail['status'] == 'PASS' and not detail['failures'] and not detail['skips']
        assert len(detail['samples']) == rep['samples'] == 120
        assert detail['actualSourceTicks'] >= 720 and rep['inputP95Ms'] <= 100
        if key == 'saveInput':
            assert rep['asyncSave']['completedIo'] >= 20
            assert rep['asyncSave']['acceptedInputsDuringIo'] > 0
            assert rep['asyncSave']['pending'] is None
close = e['close']
assert close['status'] == 'PASS_ORDINARY_CLOSE_DURING_ACCEPTED_SAVE'
assert close['pendingAtClose']['asyncSave']['pending']['stage'] == 'io'
assert not close['forced'] and close['exit'] == dict(code=0, signal=None)
assert all(close['terminal'][key] for key in ['workerReleased', 'audioReleased', 'rendererReleased', 'windowReleased'])
assert close['hashes'][str(root/'target/release/ai-game-player.exe')] == binding['executableSha256']
assert e['image']['status'] == 'PASS_EXACT_IMAGE_AND_DEVICE_LIFECYCLE'
assert e['image']['actualSettledPngBytesEqual'] and e['image']['actualDeviceRecreation']
assert len(e['image']['cases']) == 3 and all(c['status'] == 'PASS' for c in e['image']['cases'])
assert len({c['pngSha256'] for c in e['image']['cases']}) == 1
assert e['commits']['status'] == 'PASS_COMMIT_ENDPOINT_COLLECTION'
assert len(e['commits']['checks']) == 11 and len(e['commits']['measurement']['negativeControls']) == 14
assert e['frames']['status'] == 'PASS_4200_ORDINARY_PRESENTATION_COLLECTION'
assert len(e['frames']['negativeControls']) == 6 and len(e['frames']['cliControls']) == 5
records = [json.loads(line) for line in (base/'after/window/stdout.txt').read_text(encoding='utf-8').splitlines() if line.startswith('{')]
frame = [r for r in records if r.get('kind') == 'ai-game-player/window-smoke']
assert len(frame) == 1
cpu, gpu = frame[0]['completeFrameTimings'], frame[0]['gpuFrameTimings']
assert cpu['completedPresentations'] == 4200 and cpu['pendingCallbacks'] == cpu['discardedIntervals'] == 0
assert gpu['status'] == 'MEASURED' and gpu['queryPairs'] == 4200 and not gpu['scopeErrors'] and not gpu['omittedSubmissions']
values = [row['hostCompletePresentationMs'] for row in cpu['rows'][600:]]
assert len(values) == 3600 and p95(values) <= 16.7
events = [json.loads(line) for line in (base/'after/window/stderr.txt').read_text(encoding='utf-8').splitlines() if line.startswith('{')]
presents = [r for r in events if r.get('stage') == 'present-submitted']
assert len(presents) == 4200
duplicates = sum(a['tick'] == b['tick'] for a, b in zip(presents, presents[1:]))
distinct = sum(a['tick'] != b['tick'] for a, b in zip(presents[599:], presents[600:]))
elapsed = (presents[-1]['atMicros'] - presents[599]['atMicros']) / 1e6
waits = []
for name in ['xHAeHc', 'ive87I', '9Nw5V4', 'TiqxEk']:
    path = n08 / ('async-save-wait-' + name) / 'result.json'
    r = read(path)
    assert r['status'] == 'PASS_ORDINARY_ASYNC_SAVE_WAIT_MEASURED_NOT_PERFORMANCE'
    assert r['savedBytesMatchSynchronousBaseline'] and r['save']['sha256'] == close['savedSha256']
    assert not r['forced'] and r['exit'] == dict(code=0, signal=None)
    assert r['executionWait']['version'] == 'native-host-wait/2'
    owner = next(c for c in r['executionWait']['dispatchToReceipt'] if c['kind'] == 'persistence')
    assert owner['count'] == 2 and r['asyncSave']['completedIo'] == 1 and r['asyncSave']['pending'] is None
    waits.append(dict(path=str(path), sha256=sha(path), ownerWait=owner, overlappingIo=r['asyncSave'], profiled=r['method']['savePhaseObservation']))

report = dict(
    identity='async-save-progress/1', status='ASYNC_SAVE_SLICE_VERIFIED_HOST_REFACTOR_OPEN', task='N08-07',
    sourceBinding=str(base/'after/build-binding.json'), binarySha256=binding['executableSha256'],
    evidence={key: dict(path=str(path), sha256=sha(path)) for key, path in paths.items()},
    tests=dict(passed=76, failed=0, ignored=1, ordinaryIntegrationCases=32, dependencyCases=4,
               priorIgnores='Earlier GPU/exported-fixture ignores remain recorded; this targeted run does not reclassify them.'),
    observations=dict(saveWaits=waits, closeDuringSaveMs=close['closeAckMs'],
                      completeCpuFrameP95Ms=p95(values), completeCpuFrameMeanMs=sum(values)/len(values), completeCpuFrameMaxMs=max(values),
                      gpuMainRenderPassP95Ms=p95([r['renderPassMs'] for r in gpu['samples'][600:]]), gpuScope=gpu['scope'],
                      newStatesPerSecond=distinct/elapsed, duplicateTickPresentations=duplicates,
                      commitClock=e['commits']['measurement']['measurement']['fixedWindow'],
                      input=e['input']['repetitions'], saveInput=e['saveInput']['repetitions']),
    qualification=dict(shortPlayerCpuAndPostedPixelBudgets='PASS', ordinaryStudioLifecycle='PASS',
                       inputDuringPendingSave='PASS', closeDuringAcceptedSave='PASS', actualDeviceRecreation='PASS',
                       ordinaryStudioFullPerformance='NOT_RUN', dedicatedAnimationInput='NOT_RUN',
                       physicalInputToPhoton='NOT_RUN', sustained60Hz='NOT_COMPLETE', capturedHeapAndLongRunMemory='NOT_RUN'),
    scope=['Owner waits are capture plus completion command elapsed times; IO elapsed overlaps Ticks and must not be added as serial blocked CPU time.',
           'acceptedInputsDuringIo counts pending IO/completion admission, not exclusively disk syscalls.',
           'One owned checkpoint and one storage job; existing serialized size limits do not prove a new hard captured-heap bound.',
           'Native-game-host CLI diagnostic combinations remain rejected; ordinary host overlap uses readonly state plus posted composed pixel input.'],
    retainedFailures=['M39kID missing save ack; 122.267635ms and Tick3305 overload remain historical failure baselines.',
                      'native-save-input-i0Eayz/capture-ojh_gir9: harness used forbidden native-host/window-trace CLI combination; fixed harness, unchanged guard.',
                      'async-save-close-7b9k42: harness read lastState instead of terminal; real save and normal exit occurred, corrected capture passed.',
                      'native-preview-studio-DiLjNi/capture-U5XhrF: test status poll collided with UI poll; bounded readonly BUSY retry added, operation assertions unchanged.',
                      'Initial image-lifecycle invocation passed the after directory instead of its parent and failed before launching a child; corrected invocation recorded separately.'],
    remaining=['Complete ordinary Studio performance and dedicated pose input evidence for the shared host boundary.',
               'Proceed N08-08 render/resource services, N08-09 platform isolation, then N08-02/03 including applicable 60-minute stability and memory qualification.'])
(base/'progress.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(base/'progress.json'), tests=report['tests'], qualification=report['qualification'],
                      cpuP95Ms=p95(values), gpuP95Ms=report['observations']['gpuMainRenderPassP95Ms'],
                      newStatesPerSecond=distinct/elapsed, duplicates=duplicates)))
