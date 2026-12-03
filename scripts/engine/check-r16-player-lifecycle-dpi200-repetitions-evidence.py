"""Audit all three designated repetitions, retaining individual failures."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

assert len(sys.argv) == 4, 'three-repetition gate,current Release build,current Rust ledger'
driver_path, build_path, rust_path = map(Path, sys.argv[1:])
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
digest = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
driver = read(driver_path)
base = Path('artifacts/engine-functional/r16-player-lifecycle-dpi200-repetitions-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
cases = []; audited = []; hashes = {str(Path(__file__)): digest(__file__), str(driver_path): digest(driver_path)}


def case(name, function):
    try: cases.append({'id': name, 'status': 'PASS', 'details': function()})
    except Exception: cases.append({'id': name, 'status': 'FAIL', 'error': traceback.format_exc()})


def closure():
    assert driver['status'] == 'PASS' and len(driver['cases']) == 3 and not driver['failures'] and not driver['skips'] and not driver['changedInputs']
    for p, h in (driver['hashes'] | driver['artifactHashes']).items():
        assert digest(p) == h, p; hashes[p] = h
    previous_end = 0; identities = set(); gates = []
    for index, item in enumerate(driver['cases'], 1):
        assert item['status'] == 'PASS' and item['details']['repetition'] == index
        process = read(item['details']['process'])
        assert process['exit'] == 0 and not process.get('error') and process['repetition'] == index
        assert len(process['discovered']) == 1 and process['receipt'] == item['details']['gate']
        assert process['startedUnixMs'] >= previous_end and process['endedUnixMs'] > process['startedUnixMs']
        previous_end = process['endedUnixMs']
        gate = read(item['details']['gate']); assert gate['status'] == 'PASS' and len(gate['cases']) == 1
        raw = read(gate['cases'][0]['details']['receipt'])
        identity = (raw['pid'], raw['birthFiletime100ns']); assert identity not in identities; identities.add(identity)
        assert len(raw['cycles']) == 30 and all((c['pid'], c['birthFiletime100ns']) == identity for c in raw['cycles'])
        gates.append(item['details']['gate'])
    return {'designatedRepetitions': 3, 'independentParentIdentities': [list(i) for i in identities], 'eachParentSurvivesThirtyCycles': True, 'sequential': True, 'gates': gates}
case('three-designated-sequential-repetitions-and-current-source', closure)

for index, item in enumerate(driver['cases'], 1):
    def audit_one(index=index, item=item):
        assert item['status'] == 'PASS', 'Designated repetition failed;not replaced'
        command = [sys.executable, '-X', 'utf8', 'scripts/engine/check-r16-player-lifecycle-dpi200-evidence.py', item['details']['gate'], str(build_path), str(rust_path)]
        result = subprocess.run(command, capture_output=True, text=True, encoding='utf8', timeout=300)
        process_path = out/f'audit-{index}.json'
        process_path.write_text(json.dumps({'command': command, 'exit': result.returncode, 'stdout': result.stdout, 'stderr': result.stderr}, indent=2), encoding='utf8')
        hashes[str(process_path)] = digest(process_path)
        assert result.returncode == 0, result.stdout + result.stderr
        summary = json.loads(result.stdout.strip().splitlines()[-1])
        path = Path(summary['output'])/'result.json'; audit = read(path)
        hashes[str(path)] = digest(path)
        assert audit['status'] == 'PASS' and len(audit['cases']) == 6 and all(c['status'] == 'PASS' for c in audit['cases'])
        assert summary['passed'] == summary['total'] == 6
        audited.append({'repetition': index, 'receipt': str(path), 'cases': audit['cases']})
        print(json.dumps({'repetition': index, 'status': audit['status'], 'receipt': str(path)}), flush=True)
        return {'repetition': index, 'receipt': str(path), 'actualCasesPassed': 6}
    case(f'all-original-and-DPI-evidence-repetition-{index}', audit_one)


def totals():
    assert len(audited) == 3
    summaries = []
    for item in audited:
        by_id = {c['id']: c['details'] for c in item['cases']}
        life = by_id['raw-scenes-completed-composition-and-UI-retirement']
        audio = by_id['real-device-cursor-retirement-order-and-endpoint-brackets']
        memory = by_id['every-closed-owned-process-working-set-within-frozen-budget']
        assert life['actualDpi'] == 2 and life['sameParentCycles'] == 30 and life['distinctComposedFrames'] == 3600
        assert audio['matchedCursorPairs'] == 960 and memory['samples'] == 60
        summaries.append({'repetition': item['repetition'], **memory})
    return {'cycles': 90, 'completedDistinctFrames': 10800, 'zeroGlyphRetirements': 90, 'matchedCursorPairs': 2880, 'actualDpi': 2, 'repetitions': summaries, 'rotatingDpiQualification': 'NOT_RUN'}
case('ninety-cycles-and-every-repetition-budget-without-selection', totals)

report = {'status': 'PASS' if all(c['status'] == 'PASS' for c in cases) else 'FAIL', 'scope': 'Three fixed actual192DPI Player repetitions;not full rotating-DPI R16qualification', 'cases': cases, 'hashes': hashes, 'qualification': 'NOT_RUN'}
(out/'result.json').write_text(json.dumps(report, indent=2), encoding='utf8')
print(json.dumps({'status': report['status'], 'passed': sum(c['status'] == 'PASS' for c in cases), 'total': len(cases), 'output': str(out)}))
sys.exit(0 if report['status'] == 'PASS' else 1)
