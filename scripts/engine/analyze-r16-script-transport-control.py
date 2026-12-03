"""Audit the observer control; preserve the original product RSS failure."""
import hashlib
import json
from pathlib import Path


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


root = Path('artifacts/engine-functional/r16-script-transport-control/run-PibB21').resolve()
runner = Path('scripts/engine/check-r16-script-transport-control.ts').resolve()
recorded = root / 'recorded-runner.ts'
old = recorded.read_bytes().decode('utf8')
block = """if (count !== 30) {
  change('for(let cycle=0;cycle<30;cycle++){', `for(let cycle=0;cycle<${count};cycle++){`);
  change('total:30,ticks:', `total:${count},ticks:`);
  change('same-real-Workbench-parent-30-cycles120-', `same-real-Workbench-parent-${count}-cycles120-`);
}
"""
block = block.replace('\n', '\r\n')
assert old.count(block) == 1
assert runner.read_bytes().decode('utf8') == old.replace(block, '')
bindings = {str(recorded): sha(recorded), str(runner): sha(runner)}
historical = []


def read(path):
    path = Path(path).resolve()
    bindings[str(path)] = sha(path)
    return json.loads(path.read_text(encoding='utf8'))


def verify(binding_map):
    for path, digest in binding_map.items():
        if sha(path) != digest:
            assert Path(path).resolve() == runner and sha(recorded) == digest, path
            historical.append({'path': str(runner), 'recorded': digest, 'current': sha(runner), 'archive': str(recorded)})
        bindings[str(Path(path).resolve())] = sha(path)


source = Path('artifacts/engine-functional/R16/ui-audio-workbench-lifecycle-repetition-1/run-wBBkEx/result.json')
control = Path('artifacts/engine-functional/R16/script-transport-control/run-N4B8FN/result.json')
results = []
for gate_path in [source, control]:
    gate = read(gate_path)
    assert not gate['changedInputs'] and not gate['skips']
    assert [case['status'] for case in gate['cases']] == ['PASS', 'FAIL']
    verify({**gate['hashes'], **gate['artifactHashes']})
    directory = Path(gate['cases'][0]['details']['receipt']).parent
    workload = read(directory / 'workbench-result.json')
    assert workload['status'] == 'PASS' and workload['cycles'] == 30 and not workload['errors']
    assert not [event for event in workload['consoleErrors'] if event['level'] >= 3]
    growth = read(directory / 'process-growth-analysis.json')
    assert growth['status'] == 'PASS' and len(growth['rows']) == 30
    verify(growth['bindings'])
    rows = read(directory / 'cycles.json')
    assert sum(len(row['frames']) for row in rows) == 3600
    results.append({
        'gate': str(gate_path), 'ticks': sum(row['committedTicks'] for row in rows),
        'treePeakMiB': growth['peak']['growthMiB'], 'treeFinalMiB': growth['final']['growthMiB'],
        'mainPeakMiB': max(row['byRoleMiB']['Browser'] for row in growth['rows']),
        'mainFinalMiB': growth['final']['byRoleMiB']['Browser'],
        'mainHeapTotalMiB': [row['afterCloseMain']['heapTotal']/1048576 for row in rows],
        'mainHeapUsedMiB': [row['afterCloseMain']['heapUsed']/1048576 for row in rows],
        'rendererFinalMiB': growth['final']['byRoleMiB']['Tab'],
    })
specialization = read(root / 'specialization.json')
original = Path(specialization['originalPath']).read_bytes().decode('utf8')
probe = Path(specialization['candidateProbe']).read_bytes().decode('utf8')
for edit in reversed(specialization['probeEdits']):
    assert probe.count(edit['after']) == 1
    probe = probe.replace(edit['after'], edit['before'])
assert probe == original
preflight = read(root / 'transport-preflight.json')
assert len(preflight['plainDataParity']) == 4 and all(row['matched'] for row in preflight['plainDataParity'])
assert preflight['errorRejectedBoth'] is True
audit = read('artifacts/engine-functional/r16-lifecycle-current-evidence/run-q8cp8gh_/result.json')
assert audit['status'] == 'PASS' and len(audit['cases']) == 5
verify(audit['hashes'])
bindings[str(Path(__file__).resolve())] = sha(__file__)
report = {
    'identity': 'r16-script-transport-analysis/1', 'status': 'PASS', 'qualification': 'NOT_RUN',
    'cases': [
        {'id': 'current-product-build-and-recorded-runner-bindings', 'status': 'PASS'},
        {'id': 'exact-probe-reversal-and-plain-result-parity', 'status': 'PASS'},
        {'id': 'original-five-workload-audits-and-zero-severe-console-errors', 'status': 'PASS'},
        {'id': 'all-thirty-original-boundary-role-comparisons-and-failures-preserved', 'status': 'PASS'},
    ],
    'original': results[0], 'control': results[1],
    'decision': 'NOT_ADOPTED. Main process growth persists and the full diagnostic still exceeds32MiB. No support for replacing the original observer transport as a remedy.',
    'limits': 'One run per arm, not statistical equivalence or proof that all observer work is negligible. CDP uses an undefined-preserving envelope and has different serialization/timing/allocation. Shared screenshots, worker transport and product work remain. The127.7890625MiB diagnostic peak does not replace the original84.30859375MiB product failure.',
    'runnerMaintenance': {'change': 'Removed an unreachable count!==30 template branch after completion to fix lint; recorded runner is preserved byte-for-byte. No executed probe or original assertion changed.', 'historicalBindings': historical},
    'bindings': bindings,
}
out = root / 'script-transport-analysis.json'
out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
print(json.dumps({'output': str(out), 'cases': 4, 'bindings': len(bindings), 'original': results[0], 'control': results[1]}))
