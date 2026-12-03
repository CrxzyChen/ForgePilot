"""Register a verified current 16+2 assembly without changing formal cases.

Run only after the live collector, independent verifier and assembler finish.
This consumes the assembler's raw-evidence audit; it is not a second raw audit.
"""
import hashlib
import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def ref(path):
    path = Path(path).resolve()
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream, 'sha256').hexdigest()
    return dict(path=str(path), sha256=digest)


def bound(value):
    assert ref(value['path']) == value, value['path']


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def validate_summary(value):
    assert value['identity'] == 'r17-current-capture-assembly/1'
    assert value['status'] == 'SCOPED_CURRENT_18_CELLS_VERIFIED'
    assert value['qualification'] == 'NOT_RUN' and value['formalAdmission'] is False
    assert value['wholeDriverExit'] is None
    expected = dict(cells=18, forward=15552, verifiedUndos=15552, actions=108864,
                    measuredGroups=1008, pilotGroups=0, requiredSkips=0,
                    fullCaptureCells=9, commonOnlyCells=9)
    assert all(value['coverage'][k] == v for k, v in expected.items())
    order = [(r, p, m) for r in (1, 2, 3) for p in ('2d', '3d', 'mixed')
             for m in (('full', 'common') if r == 2 else ('common', 'full'))]
    assert [(c['repetition'], c['preset'], c['captureMode']) for c in value['cells']] == order
    assert len(value['distributions']) == 2016
    assert len(value['pairedDescriptiveMetrics']) == 3168
    measured = [d for d in value['distributions'] if d['phase'] == 'measured']
    assert len(measured) == 1008
    findings = [{k: d[k] for k in ('repetition', 'preset', 'captureMode', 'slot', 'kind')}
                | dict(endpoint=e, **m) for d in measured for e, m in d['metrics'].items()
                if m['p95'] > 1000]
    assert value['aboveReferenceP95'] == findings
    assert value['referenceTimingStatus'] == ('ABOVE_REFERENCE' if findings else 'WITHIN_REFERENCE')
    return measured


def main():
    combined_path, state_path = [Path(p).resolve() for p in sys.argv[1:3]]
    combined, state = read(combined_path), read(state_path)
    measured = validate_summary(combined)
    assert state['identity'] == 'r17-current-capture-qualification/1'
    for key in ('assembler', 'current16', 'retained2', 'profile', 'prepared'):
        bound(combined[key])
    assert combined['assembler'] == state['assemblyPreparation']['script']
    bound(state['assemblyPreparation']['controls'])
    controls = read(state['assemblyPreparation']['controls']['path'])
    assert controls['assembler'] == combined['assembler']
    assert controls['status'] == 'STRUCTURAL_CONTROLS_PASS_FULL_ASSEMBLY_NOT_RUN'
    assert len(controls['negativeControls']) == 15
    assert all(c['rejected'] is True for c in controls['negativeControls'])
    assert controls['inventoryControls']['status'] == 'PASS'
    assert len(controls['inventoryControls']['negativeControls']) == 5
    assert all(c['rejected'] is True for c in controls['inventoryControls']['negativeControls'])
    for failure in state.get('assemblyFailures', []):
        bound(failure)
    for value in combined['rawMatrices'] + combined['driverExits']:
        bound(value)
    full = read(combined['current16']['path'])
    assert full['matrix'] == combined['rawMatrices'][0]
    assert full['driverExit'] == combined['driverExits'][0]
    assert Path(state['matrix']).resolve() == Path(full['matrix']['path']).resolve()
    assert Path(state['driverExit']).resolve() == Path(full['driverExit']['path']).resolve()
    assert Path(state['driver']).resolve() == Path(full['driverRecord']['path']).resolve()
    bound(full['driverRecord'])
    exit_record = read(full['driverExit']['path'])
    assert exit_record['exitCode'] == 0 and exit_record['signal'] is None
    driver = read(full['driverRecord']['path'])
    assert all(exit_record[k] == v for k, v in driver.items())
    status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
    status = read(status_path)
    cases_before = json.dumps(status['cases'], sort_keys=True)
    formal_before = json.dumps(status['formalProgress'], sort_keys=True)
    assert status['formalAdmission'] is False and status['qualification'] == 'NOT_RUN'
    assert read(ROOT / 'docs/design/ENGINE-FUNCTIONAL-PLAN.json')['accepted'] == 33
    protected = {str(ROOT / p): ref(ROOT / p)['sha256'] for p in (
        'lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
        'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json',
        'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json')}
    prior = status['currentMixedCaptureRemainder']['record']
    bound(prior)
    assert read(prior['path'])['verification'] == combined['retained2']
    findings = []
    for preset in ('2d', '3d', 'mixed'):
        for mode in ('common', 'full'):
            groups = [d for d in measured if d['preset'] == preset and d['captureMode'] == mode]
            assert len(groups) == 168
            worst = max(groups, key=lambda d: d['metrics']['secondAnimationFrameMs']['p95'])
            findings.append(dict(preset=preset, captureMode=mode, measuredGroups=len(groups),
                                 aboveReferenceP95=sum(m['p95'] > 1000 for d in groups for m in d['metrics'].values()),
                                 worstSecondFrameP95={k: worst[k] for k in ('repetition', 'slot', 'kind')}
                                 | worst['metrics']['secondAnimationFrameMs']))
    out = Path(tempfile.mkdtemp(prefix='registration-', dir=state_path.parent))
    write(out / 'state-before.json', state)
    report = dict(identity='r17-current-capture-registration/1',
                  status='SCOPED_CURRENT_18_CELLS_REGISTERED', registrar=ref(__file__),
                  assembly=ref(combined_path), assemblyControls=state['assemblyPreparation']['controls'],
                  stateBefore=ref(out / 'state-before.json'), retainedMixedRegistration=prior,
                  priorAssemblyFailures=state.get('assemblyFailures', []),
                  coverage=combined['coverage'], findings=findings,
                  referenceTimingStatus=combined['referenceTimingStatus'],
                  aboveReferenceP95=combined['aboveReferenceP95'],
                  protectedSources=protected, qualification='NOT_RUN', formalAdmission=False,
                  formalProgress=status['formalProgress'],
                  limits=combined['limits'] + [
                      'Registration consumes the independent raw-evidence audit, not a new workload.',
                      'Historical failures, all original formal cases and round dependencies are unchanged.',
                      'GPU capture and second physical audio output remain owner-deferred.'])
    report_path = out / 'record.json'
    write(report_path, report)
    entry = dict(record=ref(report_path), status=report['status'], coverage=report['coverage'],
                 qualification='NOT_RUN', formalAdmission=False)
    status['currentCaptureQualification'].update(entry)
    status['next'] = ('Current 18 GUI capture cells are independently verified on matching source/build and hardware: '
                      '16 new cells plus the retained current mixed pair. Reuse this measured scope; preserve all slow '
                      'samples and historical failed batches. Continue original functional closeout, bounded memory '
                      'and remaining qualification. GPU capture and second audio output remain owner-deferred; '
                      'R16 dependencies and formal33/48 are unchanged.')
    assert json.dumps(status['cases'], sort_keys=True) == cases_before
    assert json.dumps(status['formalProgress'], sort_keys=True) == formal_before
    for path, digest in protected.items():
        assert ref(path)['sha256'] == digest
    write(status_path, status)
    state.update(status=report['status'], terminal=True, driverExitCode=0,
                 verification=combined['current16'], assembly=ref(combined_path), registration=ref(report_path),
                 qualification='NOT_RUN', formalAdmission=False, next=status['next'])
    write(state_path, state)
    print(json.dumps(dict(record=ref(report_path), coverage=report['coverage'], findings=findings)))


if __name__ == '__main__':
    main()
