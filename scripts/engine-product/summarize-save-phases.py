"""Bind ordinary save observations; diagnostic wall time is not a 60 Hz gate."""
import hashlib
import json
from pathlib import Path
import statistics
import sys

root = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
after = Path(sys.argv[1]).resolve()
binding = read(after/'build-binding.json')
assert sha(binding['executable']) == binding['executableSha256']
for path, expected in binding['sourceHashes'].items():
    assert sha(path) == expected, path
captures = [Path(p).resolve() for p in sys.argv[2:]]
assert len(captures) == 4, 'three profiled runs followed by one disabled run'
rows = []
for i, path in enumerate(captures):
    report = read(path)
    assert report['status'] == 'PASS_ORDINARY_SAVE_WAIT_MEASURED_NOT_PERFORMANCE', path
    assert report['exit'] == dict(code=0, signal=None) and not report['forced']
    assert report['hashes'][str(root/'target/release/ai-game-player.exe')] == binding['executableSha256']
    assert report['method']['savePhaseObservation'] == (i < 3)
    row = dict(path=str(path), dispatchMs=report['executionWait']['dispatchToReceipt'][1]['totalMs'], saveSha256=report['save']['sha256'])
    if i < 3:
        assert len(report['savePhases']) == 1
        profile = report['savePhases'][0]
        assert profile['status'] == 'saved'
        row['captureTick'] = profile['captureTick']
        row['stagesMs'] = {v['stage']: v['elapsedNs']/1e6 for v in profile['stages']}
        assert sum(v['elapsedNs'] for v in profile['stages']) == profile['totalNs']
        row['saveMs'] = profile['totalNs']/1e6
        row['outsideObservedScopeMs'] = row['dispatchMs']-row['saveMs']
        assert row['outsideObservedScopeMs'] >= 0
    else:
        assert report['savePhaseRecordCount'] == 0
    rows.append(row)
stages = {name: dict(medianMs=statistics.median(row['stagesMs'][name] for row in rows[:3]),
                    samplesMs=[row['stagesMs'][name] for row in rows[:3]]) for name in rows[0]['stagesMs']}
result = dict(status='SAVE_PHASES_MEASURED_NOT_PERFORMANCE_QUALIFICATION', binaryBinding=str(after/'build-binding.json'),
              contract='docs/development/contracts/N08-SAVE-PHASE-OBSERVATION.json', rows=rows,
              stages=stages, descendingMedian=sorted(stages, key=lambda name: stages[name]['medianMs'], reverse=True),
              equalSavedBytes=len({row['saveSha256'] for row in rows}) == 1,
              limitations=['Four sequential short runs; no statistical performance qualification.',
                          'Exclusive wall time; OS preemption can occur within any stage.',
                          'Logging, operation receipt normalization and dispatch wake lie outside the observed save scope.',
                          'No asynchronous save, altered scheduling, or stable 60 Hz claim.'])
target = after.parent/'save-phases.json'
target.write_text(json.dumps(result, indent=2)+'\n', encoding='utf-8')
print(json.dumps(dict(path=str(target), stages=stages, equalSavedBytes=result['equalSavedBytes'])))
