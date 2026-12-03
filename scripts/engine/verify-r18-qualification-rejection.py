"""Verify saved rejection controls and the executable CLI; register only C2 scope."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('record', type=Path)
    parser.add_argument('--register', action='store_true')
    args = parser.parse_args()
    bindings = {}

    def bind(path, digest=None):
        path = Path(path).resolve()
        actual = sha(path)
        assert digest is None or digest == actual, str(path)
        bindings[str(path)] = actual
        return path

    record_path = bind(args.record)
    record = read(record_path)
    assert record['status'] == 'PASS_REJECTION_PREFLIGHT_SCOPE'
    assert record['failures'] == record['skips'] == []
    assert record['qualification'] == 'NOT_RUN' and record['formalAdmission'] is False
    for path, digest in record['bindings'].items():
        bind(path, digest)
    contract = read(ROOT / 'docs/design/R18-COMBINED-CONTRACT-v1.json')
    original = next(row for row in contract['originalCases'] if row['id'] == 'P91-02-C2')
    assert record['originalCase'] == original and record['dimensions'] == ['functional', 'evidence']
    cases = record['cases']
    assert len(cases) == 50 and len({row['id'] for row in cases}) == 50
    artifacts = {}
    for case in cases:
        assert case['status'] == 'PASS' and case['error'] is None
        raw = read(bind(case['artifact']['path'], case['artifact']['sha256']))
        assert raw['id'] == case['id'] and raw['status'] == 'PASS' and raw['failure'] is None
        result = raw['result']
        assert result['qualification'] == 'NOT_RUN' and result['formalAdmission'] is False
        codes = {row['code'] for row in result['issues']}
        if raw['expectedIssueCodes']:
            assert result['status'] == 'REJECTED' and set(raw['expectedIssueCodes']) <= codes
        else:
            assert case['id'] == 'complete-control-remains-unqualified'
            assert result['status'] == 'READY_FOR_DOMAIN_REVIEW' and not codes
            assert len(result['reductions']) == 486 and len(result['remaining']) == 4
        artifacts[case['id']] = raw
    required = {'missing-gpu', 'missing-input', 'required-failure', 'required-skip',
                'smaller-content', 'relaxed-budget', 'dropped-tick',
                'missing-raw-frames-average-only', 'fast-average-does-not-hide-slow-tail',
                'simulation-p99-remains-blocking'}
    required.update('over-budget-' + name for name in contract['budgets']['capacities'])
    required.update('over-budget-' + name for name in contract['budgets']['workload'])
    required.update('over-budget-' + name for name in
                    ['coldReadyMaxMs', 'closeMaxMs', 'runtimePeakRssMiB',
                     'playerPeakRssMiB', 'studioViewportPeakRssMiB'])
    assert required <= set(artifacts)
    tail = artifacts['fast-average-does-not-hide-slow-tail']['patches']
    assert len(tail) == 3600 and sum(row['value'] for row in tail) / 3600 == 2.9
    tail_metric = next(row for row in artifacts['fast-average-does-not-hide-slow-tail']['result']['reductions']
                       if row['cell'] == ['Studio', '2d', 1] and row['metric'] == 'frameProcessingP95Ms')
    assert tail_metric['value'] == 20 and tail_metric['limit'] == 16.7
    positive = artifacts['complete-control-remains-unqualified']['result']['reductions']
    assert all(row['value'] == 1.8 for row in positive if row['metric'] == 'meanProcessCpuMsPerTick')
    assert all(not row['blocking'] and row['value'] == 9 for row in positive if row['metric'] == 'gpuMainPassP95Ms')

    control_path = bind(record['controlInput']['path'], record['controlInput']['sha256'])
    control = read(control_path)
    assert control['kind'] == record['controlInput']['kind'] == 'CONTROL'
    assert len(control['cells']) == 18 and sum(len(row['frames']) for row in control['cells']) == 64800
    output = Path(tempfile.mkdtemp(prefix='verified-', dir=record_path.parent.parent))
    executable = bind(ROOT / 'scripts/engine/r18_qualification_preflight.py')
    cli = []
    negative = read(control_path)
    negative['cells'][0]['frames'][0]['gpu'] = None
    negative['cells'][0]['inputs'] = []
    negative_path = output / 'missing-gpu-and-input.json'
    negative_path.write_text(json.dumps(negative, separators=(',', ':')), encoding='utf-8')
    malformed_path = output / 'malformed.json'
    malformed_path.write_text('{', encoding='utf-8')
    for name, path, expected_exit, required_codes in [
            ('complete-control', control_path, 0, set()),
            ('missing-gpu-and-input', negative_path, 1, {'MISSING_GPU_FRAME_ASSOCIATION', 'MISSING_PHYSICAL_INPUT'}),
            ('malformed-json', malformed_path, 1, {'UNREADABLE_OR_INVALID_PROFILE'})]:
        bind(path)
        process = subprocess.run([sys.executable, '-X', 'utf8', str(executable), str(path)],
                                 capture_output=True, text=True, encoding='utf-8', timeout=30)
        assert process.returncode == expected_exit and not process.stderr
        result = json.loads(process.stdout)
        assert result['qualification'] == 'NOT_RUN' and result['formalAdmission'] is False
        assert required_codes <= {row['code'] for row in result['issues']}
        assert result['status'] == ('REJECTED' if required_codes else 'READY_FOR_DOMAIN_REVIEW')
        target = output / (name + '-result.json')
        target.write_text(process.stdout, encoding='utf-8')
        bind(target)
        cli.append({'id': name, 'exitCode': process.returncode, 'result': str(target)})
    protected = {str(ROOT / name): sha(ROOT / name) for name in
                 ['lib/roadmap.ts', 'docs/design/ENGINE-FUNCTIONAL-PLAN.json',
                  'docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json',
                  'docs/testing/R16-MEMORY-ACCEPTANCE-AMENDMENT.json']}
    bind(__file__)
    for path, digest in bindings.items():
        assert sha(path) == digest, path
    result = {'identity': 'r18-qualification-rejection-case/1', 'status': 'PASS_REJECTION_EVIDENCE_SCOPE',
              'case': {**original, 'dimensions': {'functional': 'PASS', 'evidence': 'PASS'}},
              'controls': {'path': str(record_path), 'sha256': sha(record_path), 'passed': 50, 'total': 50},
              'cliChecks': cli, 'bindings': bindings, 'failures': [], 'skips': [],
              'qualification': 'NOT_RUN', 'formalAdmission': False, 'formalTasksPromoted': 0,
              'scope': 'Only P91-02-C2 refusal behavior. CONTROL vectors are not measurements; full domain admission remains mandatory.'}
    path = output / 'record.json'
    path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    if args.register:
        ref = {'path': str(path), 'sha256': sha(path)}
        status_path = ROOT / 'docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json'
        status = read(status_path)
        case = next(row for row in status['originalCases'] if row['id'] == original['id'])
        case['currentExecution'] = {'status': 'PASS_REJECTION_EVIDENCE_SCOPE', 'evidence': [ref],
            'remaining': 'None within rejection behavior. Positive reference-hardware qualification, independent memory method and observer admission remain in their original cases.',
            'qualification': 'NOT_RUN', 'formalAdmission': False}
        status['currentQualificationRejectionCase'] = {**ref, 'controls': 50, 'cliChecks': 3,
            'qualification': 'NOT_RUN', 'formalAdmission': False}
        summary = status['currentOriginalCriteriaSummary']
        executed = [row['id'] for row in status['originalCases']
                    if row.get('currentExecution', {}).get('status', '').startswith('PASS_')]
        assert len(executed) == 15
        summary['executedOriginalCriteria'] = len(executed)
        summary['rejectionCriteriaExecuted'] = 1
        summary['executedRejectionCaseIds'] = [original['id']]
        summary['sourceApplicability'] = '14 prior criteria retain their recorded source scopes; P91-02-C2 now has current executable refusal evidence (50 controls and 3 CLI checks). No whole-host performance or formal admission.'
        status['currentExecutedScope']['qualificationRejectionControls'] = 50
        status['next'].insert(0, 'P91-02-C2 refusal behavior is verified independently of positive performance qualification. Reuse its 50 controls and 3 CLI checks; complete P90-02-C4, P91-01-C3, P91-02-C1/C3 and P92-01-C4 on their own criteria.')
        status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        queue_path = ROOT / 'docs/testing/ENGINE-DELIVERY-QUEUE-v1.json'
        queue = read(queue_path)
        queue['currentQualificationRejectionCase'] = status['currentQualificationRejectionCase']
        queue['rules'].append('P91-02-C2 is functional/evidence refusal behavior, not positive performance qualification. Its 50 controls and 3 CLI checks passed; keep reference-hardware, observer and memory qualification separate. R18 scoped criteria15/24; formal33/48 unchanged.')
        queue_path.write_text(json.dumps(queue, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        assert all(sha(name) == digest for name, digest in protected.items())
    print(json.dumps({'path': str(path), 'sha256': sha(path), 'status': result['status'],
                      'controls': 50, 'cliChecks': 3, 'registered': args.register}))


if __name__ == '__main__':
    main()
