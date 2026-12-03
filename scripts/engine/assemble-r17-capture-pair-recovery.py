"""Assemble independently verified12+6 sessions, explicitly retaining interruption.

No source matrix, case status or roadmap is modified by this script.
"""
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def ref(path):
    return {'path': str(Path(path).resolve()), 'sha256': sha(path)}


def bound(value):
    assert ref(value['path']) == value, value['path']


def validate_reports(prefix, suffix, profile):
    assert prefix['identity'] == 'r17-capture-pair-completed-prefix/1'
    assert prefix['status'] == 'SCOPED_COMPLETED_PREFIX_VERIFIED_FULL_COLLECTION_INCOMPLETE'
    assert suffix['identity'] == 'r17-capture-pair-remainder-verification/1'
    assert suffix['status'] == 'SCOPED_REMAINING_SIX_SESSIONS_VERIFIED'
    assert prefix['originalEvidenceUnchanged'] is True and prefix['remainingSessions'] == 6
    assert prefix['originalCellLoopAstSha256'] == suffix['originalCellLoopAstSha256']
    expected_order = [(r, p, mode) for r in profile['repetitions'] for p in profile['presets']
                      for mode in (list(reversed(profile['modes'])) if r == 2 else profile['modes'])]
    assert profile['repetitions'] == [1, 2, 3] and len(expected_order) == 18
    for report, count, repetitions in [(prefix, 12, [1, 2]), (suffix, 6, [3])]:
        assert report['qualification'] == 'NOT_RUN' and report['formalAdmission'] is False
        coverage = report['coverage']
        assert coverage['cells'] == count and len(report['cells']) == count
        assert coverage['forward'] == coverage['verifiedUndos'] == count * 864
        assert coverage['actions'] == count * 6048 and coverage['measuredGroups'] == count * 56
        assert coverage['pilotGroups'] == coverage['requiredSkips'] == 0
        assert coverage['fullCaptureCells'] == coverage['commonOnlyCells'] == count // 2
        assert coverage['unchangedConsoleUndos'] == count * 664
        assert len(report['sourcePairs']) == count // 2
        assert len(report['distributions']) == count * 112
        assert len(report['pairedDescriptiveMetrics']) == count * 176
        assert {c['repetition'] for c in report['cells']} == set(repetitions)
        assert [(c['repetition'], c['preset'], c['captureMode']) for c in report['cells']] == [
            c for c in expected_order if c[0] in repetitions]
    cells = prefix['cells'] + suffix['cells']
    assert len({c['result']['path'] for c in cells}) == 18
    distributions = prefix['distributions'] + suffix['distributions']
    keys = [(d['repetition'], d['preset'], d['captureMode'], d['phase'], d['slot'], d['kind']) for d in distributions]
    assert len(keys) == len(set(keys)) == 2016
    assert sum(d['phase'] == 'measured' for d in distributions) == 1008
    for d in distributions:
        assert d['phase'] in ['warm', 'measured']
        assert all(m['n'] == (8 if d['phase'] == 'warm' else 100) for m in d['metrics'].values())
    source_pairs = prefix['sourcePairs'] + suffix['sourcePairs']
    assert [(p['repetition'], p['preset']) for p in source_pairs] == [
        (r, p) for r in [1, 2, 3] for p in profile['presets']]
    assert all(p['result'] == 'EXACT_SOURCE_AND_OPERATION_EQUIVALENCE' and p['forward'] == p['undos'] == 864
               for p in source_pairs)
    findings = [{k: d[k] for k in ['preset', 'repetition', 'captureMode', 'slot', 'kind']} | {'endpoint': endpoint, **metric}
                for d in distributions if d['phase'] == 'measured' for endpoint, metric in d['metrics'].items()
                if metric['p95'] > profile['referenceTargetMs']]
    assert findings == prefix['aboveReferenceP95'] + suffix['aboveReferenceP95']
    return cells, distributions, source_pairs, findings


def main():
    prefix_path, suffix_path, controls_path = [Path(p).resolve() for p in sys.argv[1:4]]
    prefix, suffix, controls = [read(p) for p in [prefix_path, suffix_path, controls_path]]
    recovery = suffix['recovery']
    assert recovery['prefix'] == ref(prefix_path)
    for r in prefix['inputs'] + suffix['inputs']:
        bound(r)
    for key in ['policy', 'reuseContract', 'prefix', 'originalMatrix', 'interruption', 'originalActor', 'admission']:
        bound(recovery[key])
    reuse = read(recovery['reuseContract']['path'])
    bound(suffix['matrix'])
    original, remaining, interruption = [read(r['path']) for r in [recovery['originalMatrix'], suffix['matrix'], recovery['interruption']]]
    assert original['status'] == 'RUNNING' and 'changedInputs' not in original
    assert remaining['status'] == 'COLLECTED_CAPTURE_PAIR_REMAINDER_REQUIRES_REVIEW'
    assert remaining['changedInputs'] == [] and len(remaining['cells']) == 6
    assert interruption['actualExitCode'] is None and interruption['actualSignal'] is None
    assert not Path(interruption['missingExitRecord']).exists()
    assert interruption['originalMatrix'] == recovery['originalMatrix']
    bound(interruption['evidenceInventory'])
    assert prefix['inventory'] == interruption['evidenceInventory']
    assert original['profile'] == remaining['profile']
    assert original['prerequisite'] == remaining['prerequisite']
    assert original['hardware']['id'] == remaining['hardware']['id'] == recovery['hardware']['id']
    bound(original['profile'])
    profile = read(original['profile']['path'])
    for p, h in original['bindings'].items():
        assert remaining['bindings'].get(p) == h and sha(p) == h, p
    for p, h in remaining['bindings'].items():
        assert sha(p) == h, p
    assert prefix['bindingCount'] == len(original['bindings']) == 7715
    assert controls['identity'] == 'r17-capture-pair-refresh-oracle-controls/2'
    assert controls['status'] == 'SCOPED_REFRESH_ORACLE_CONTROLS_VERIFIED'
    assert controls['pilotVerification'] == original['prerequisite']['pilot']
    assert controls['positiveCases'] == 3 and controls['negativeCases'] == 8
    assert len(controls['checks']) == 11 and all(c['passed'] and c['actual'] == c['expected'] for c in controls['checks'])
    for r in controls['inputs']:
        bound(r)
    cells, distributions, pairs, findings = validate_reports(prefix, suffix, profile)
    expected_cells = original['cells'] + remaining['cells']
    assert [c['result'] for c in cells] == [{'path': c['result'], 'sha256': c['sha256']} for c in expected_cells]
    for c in cells:
        bound(c['result'])
    coverage = {k: prefix['coverage'][k] + suffix['coverage'][k] for k in prefix['coverage']}
    assert coverage['cells'] == 18 and coverage['actions'] == 108864
    assert coverage['forward'] == coverage['verifiedUndos'] == 15552
    assert coverage['measuredGroups'] == 1008 and coverage['requiredSkips'] == 0
    out = Path(tempfile.mkdtemp(prefix='combined-verified-', dir=Path(suffix['matrix']['path']).parent.parent))
    report = {'identity': 'r17-capture-pair-recovered-assembly/1',
              'status': 'SCOPED_INTERRUPTION_RECOVERED_PAIR_VERIFIED', 'assembler': ref(__file__),
              'prefix': ref(prefix_path), 'remainder': ref(suffix_path), 'refreshControls': ref(controls_path),
              'profile': original['profile'], 'recoveryContract': recovery['policy'],
              'interruption': recovery['interruption'], 'originalMatrix': recovery['originalMatrix'],
              'remainderMatrix': suffix['matrix'], 'remainderDriverExit': suffix['driverExit'],
              'wholeDriverExit': None, 'originalInterruptedSessionIncludedInDistributions': False,
              'coverage': coverage, 'cells': cells, 'sourcePairs': pairs, 'distributions': distributions,
              'handlerGroups': prefix['handlerGroups'] + suffix['handlerGroups'],
              'pairedDescriptiveMetrics': prefix['pairedDescriptiveMetrics'] + suffix['pairedDescriptiveMetrics'],
              'aboveReferenceP95': findings,
              'limits': ['Explicit12+6 recovery across a host reboot, not one uninterrupted driver.',
                         'Reference-machine identity and source bindings match; transient OS/cache conditions may differ.',
                         'Every original complete repetition is retained without latency-based selection. Original interruption and all historical failures remain.',
                         'Common instrumentation is not an unobserved product. Pair differences remain descriptive; no causal subtraction, pooled or universal qualification.',
                         'This verifies scoped collection completeness only. Common-observer calibration, internal phases, physical input/compositor, memory and formal dependencies remain separate.'],
              'qualification': 'NOT_RUN', 'formalAdmission': False}
    target = out / 'verification.json'
    target.write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'verification': ref(target), 'coverage': coverage}))


if __name__ == '__main__':
    main()
