"""Current-source save optimization evidence; full host refactor remains open."""
import hashlib
import json
import math
from pathlib import Path

root = Path(__file__).resolve().parents[2]
base = root/'artifacts/engine-product/N08/host-services-verification-97j9d5ny'
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
n08 = root/'artifacts/engine-product/N08'
paths = dict(playerTests=n08/'immutable-mesh-checks-9kblsw0u/result.json',
             runtimeTests=n08/'save-encoding-runtime-checks-yto1yl55/result.json',
             host=n08/'native-game-host-lifecycle-TIBIsc/result.json',
             studioEntry=n08/'native-preview-input-persistence-H2CvdY/result.json',
             input=n08/'native-mixed-input-NzBZ8V/capture-yr8y7yx2/result.json',
             frames=base/'after/window/result.json', commits=base/'after/commit-window/result.json',
             comparison=base/'save-encoding-comparison.json', phases=base/'save-phases.json')
e = {name: read(path) for name, path in paths.items()}
binding = read(base/'after/build-binding.json')
for p, h in {**binding['sourceHashes'], **binding['protectedHashes']}.items():
    assert sha(p) == h, p
assert sha(root/'target/release/ai-game-player.exe') == binding['executableSha256']
for key in ['playerTests', 'runtimeTests']:
    assert e[key]['status'] == 'PASS_TARGETED_NOT_PERFORMANCE'
    for p, h in e[key]['sourceHashes'].items():
        if p in binding['sourceHashes']:
            assert h == binding['sourceHashes'][p], p
assert sum(c['passed'] for c in e['playerTests']['cases']) == 46
assert all(c['failed'] == 0 and c['ignored'] == 0 for c in e['playerTests']['cases'])
assert (e['runtimeTests']['passed'], e['runtimeTests']['failed'], e['runtimeTests']['ignored']) == (3, 0, 0)
for key, count in [('host',6), ('studioEntry',4)]:
    assert len(e[key]['cases']) == count and all(c['status'] == 'PASS' for c in e[key]['cases'])
assert e['input']['qualification'] == 'PASS_POSTED_COMPOSED_PIXEL'
assert len(e['input']['repetitions']) == 3 and all(r['samples'] == 120 and r['budget'] == 'PASS' for r in e['input']['repetitions'])
assert e['comparison']['savedBytesIdentical'] and e['comparison']['captureTick'] == 121
assert e['commits']['status'] == 'PASS_COMMIT_ENDPOINT_COLLECTION'
assert len(e['commits']['checks']) == 11 and len(e['commits']['measurement']['negativeControls']) == 14
assert e['frames']['status'] == 'PASS_4200_ORDINARY_PRESENTATION_COLLECTION'
assert len(e['frames']['negativeControls']) == 6 and len(e['frames']['cliControls']) == 5
records = [json.loads(line) for line in (base/'after/window/stdout.txt').read_text(encoding='utf-8').splitlines() if line.startswith('{')]
frames = [r for r in records if r.get('kind') == 'ai-game-player/window-smoke']; assert len(frames) == 1
frame = frames[0]; cpu = frame['completeFrameTimings']; gpu = frame['gpuFrameTimings']
assert cpu['completedPresentations'] == 4200 and cpu['pendingCallbacks'] == 0 and cpu['discardedIntervals'] == 0
assert gpu['status'] == 'MEASURED' and gpu['queryPairs'] == 4200 and not gpu['scopeErrors'] and not gpu['omittedSubmissions']
values = sorted(r['hostCompletePresentationMs'] for r in cpu['rows'][600:]); assert len(values) == 3600
p95 = lambda rows: sorted(rows)[math.ceil(len(rows)*.95)-1]
assert p95(values) <= 16.7
events = [json.loads(line) for line in (base/'after/window/stderr.txt').read_text(encoding='utf-8').splitlines() if line.startswith('{')]
presents = [r for r in events if r.get('stage') == 'present-submitted']; assert len(presents) == 4200
duplicates = sum(a['tick'] == b['tick'] for a,b in zip(presents,presents[1:]))
distinct = sum(a['tick'] != b['tick'] for a,b in zip(presents[599:],presents[600:]))
elapsed = (presents[-1]['atMicros']-presents[599]['atMicros'])/1e6
report = dict(identity='save-encoding-progress/1', status='SAVE_ENCODING_SLICE_VERIFIED_HOST_REFACTOR_OPEN', task='N08-07',
              sourceBinding=str(base/'after/build-binding.json'), evidence={k:dict(path=str(p),sha256=sha(p)) for k,p in paths.items()},
              tests=dict(passed=49, failed=0, ignored=0, ordinaryLifecycleCases=10,
                         priorIgnoredCases='Four earlier GPU/exported-fixture ignores remain recorded; this targeted run does not reclassify them.'),
              observations=dict(completeCpuFrameP95Ms=p95(values), completeCpuFrameMeanMs=sum(values)/len(values), completeCpuFrameMaxMs=max(values),
                                gpuMainRenderPassP95Ms=p95([r['renderPassMs'] for r in gpu['samples'][600:]]), gpuScope=gpu['scope'],
                                newStatesPerSecond=distinct/elapsed, duplicateTickPresentations=duplicates,
                                commitClock=e['commits']['measurement']['measurement']['fixedWindow'], input=e['input']['repetitions'],
                                saveComparison=e['comparison']),
              qualification=dict(shortPlayerCpuAndPostedPixelBudgets='PASS', ordinaryStudioServiceLifecycle='PASS',
                                 ordinaryStudioFullPerformance='NOT_RUN', inputDuringSave='NOT_RUN', dedicatedAnimationInput='NOT_RUN',
                                 physicalInputToPhoton='NOT_RUN', sustained60Hz='NOT_COMPLETE'),
              remaining=['Freeze asynchronous capture/encoding/IO/completion boundaries and implement in ordinary host; synchronous save remains a Tick barrier.',
                         'Separate write-save input admission from world replacement; current Flight::Save rejects both.',
                         'Retain captureTick, receipt admission tick, same-slot order, generation, bounded work and cancellation/close failure semantics.',
                         'Complete N08-07, then N08-08/09 and N08-02/03 including applicable 60-minute qualification.'],
              retainedFailures=['M39kID missing save ack; 122.267635ms and Tick3305 overload baselines remain open.',
                                'immutable-mesh-checks-xg_ewp87: first test invocation selected nonexistent native_player::save::tests; corrected module ran 13 cases.',
                                'After optimization total save wait still ranged 16.0612–29.0853ms; IO sync variability is not removed.'])
(base/'progress.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(base/'progress.json'), tests=report['tests'], observations=report['observations'], qualification=report['qualification'])))
