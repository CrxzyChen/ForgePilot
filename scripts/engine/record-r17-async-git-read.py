import argparse
import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
COUNTS = dict(reads=7, controls=5, ui=1, originals=2, scope=6, architecture=4, resources=1)
for key in [*COUNTS, 'methods']:
    parser.add_argument('--' + key, required=True)
args = vars(parser.parse_args())

def read(path):
    return json.loads((ROOT / path).read_text(encoding='utf8'))

def sha(path):
    return hashlib.sha256((ROOT / path).read_bytes()).hexdigest()

def ref(path):
    return dict(path=str((ROOT / path).resolve()), sha256=sha(path))

reports = {key: read(path) for key, path in args.items()}
for key, report in reports.items():
    assert report['status'] == 'PASS', key
    for path, digest in {**report['hashes'], **report.get('artifactHashes', {})}.items():
        assert sha(path) == digest, (key, path)
    if key == 'methods':
        assert report['diagnostics'] == report['lintExitCode'] == 0
        assert len(report['sharedChecks']) == 2 and all(c['exitCode'] == 0 for c in report['sharedChecks'])
    else:
        assert report['failures'] == report['skips'] == report['changedInputs'] == []
        assert len(report['cases']) == COUNTS[key]
        assert all(c['status'] == 'PASS' for c in report['cases'])

ui = reports['ui']['cases'][0]['details']
assert ui['errors'] == [] and len(ui['cases']) == 2
assert all(c['status'] == 'PASS' for c in ui['cases'])
assert all(c['method'] in ['spawn', 'execFile'] for c in ui['calls'])
assert ui['cases'][1]['details']['visibleDiff']
resources = reports['resources']['cases'][0]['details']
assert resources['sourceUnchanged'] and resources['errors'] == []
assert len(resources['cases']) == 8 and len(resources['formatCases']) == 4
assert all(c['status'] == 'PASS' for c in resources['cases'] + resources['formatCases'])
for case in reports['originals']['cases']:
    assert len(case['details']['runs']) == 2
    assert all(r['originalSuiteStatus'] == 'FAIL' for r in case['details']['runs'])
overrides = [p for p in reports['originals']['artifactHashes'] if p.endswith('-override.json')]
assert len(overrides) == 2 and all(read(p)['hits'] > 0 for p in overrides)

baseline_path = Path('artifacts/engine-functional/R17/P88-01-async-git-read/run-cIiAjM/result.json')
baseline = read(baseline_path)
assert baseline['status'] == 'FAIL' and len(baseline['failures']) == 7
assert baseline['skips'] == baseline['changedInputs'] == []
assert [c['id'] for c in baseline['cases']] == [c['id'] for c in reports['reads']['cases']]
for path, snapshot in baseline['sourceSnapshots'].items():
    assert sha(baseline_path.parent / snapshot) == baseline['hashes'][path]
for path, digest in baseline['artifactHashes'].items():
    assert sha(path) == digest

parent = ROOT / 'artifacts/engine-functional/r17-async-git-read-record'
parent.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='record-', dir=parent))
lint_sources = ['scripts/engine/check-r17-async-git-ui.mjs', 'scripts/engine/r17-async-git-ui-probe.mjs', 'scripts/engine/check-r17-git-original-regressions.mjs']
lint_args = [shutil.which('node'), 'node_modules/oxlint/bin/oxlint', *lint_sources]
lint = subprocess.run(lint_args, cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=60)
lint_path = out / 'additional-lint.json'
lint_path.write_text(json.dumps(dict(command=lint_args, exitCode=lint.returncode, stdout=lint.stdout, stderr=lint.stderr,
                                   sources={p: sha(p) for p in lint_sources}), ensure_ascii=False, indent=2), encoding='utf8')
assert lint.returncode == 0, lint.stderr
record = dict(
    identity='r17-async-git-read-record/1', status='SCOPED_ASYNC_READ_AND_DESKTOP_FUNCTION_VERIFIED',
    contract=ref(Path('docs/design/R17-ASYNC-GIT-READ-CONTRACT-v1.json')),
    priorCpuDiagnostic=ref(Path('artifacts/engine-functional/r17-workbench-capacity-cpu-record/record-kd57p70l/record.json')),
    frozenFailure=ref(baseline_path), recorder=ref(Path(__file__)),
    receipts={key: ref(Path(path)) for key, path in args.items()}, additionalLint=ref(lint_path),
    cases=dict(readParityAndFanout=7, realGitAndDeclaredProcessControls=5, actualDesktop=2, originalGitScope=6, resourceReview=12, dependencyGuard=4),
    originalSuites=dict(status='FAIL', attributionCases=2,
                        findings=['p16 retains its project.references source-text assertion failure on both revisions.',
                                  'p26 retains missing discovered test fixture (0 versus 1) on both revisions before its Git workflow assertions.'],
                        overrideVerified=True, assertionsUnmodified=True),
    changes=[
        'Six ordinary read-only source-control commands now use asynchronous Git subprocesses through the existing registry and desktop IPC.',
        'Six active queries, no queue, bounded stdout/stderr and child deadlines; request cancellation and workspace disposal wait for actual child close before releasing slots.',
        'Real Git status failure is distinct from missing/unborn HEAD content. Original ordinary data/message parity and staged/unstaged Diff content are verified.',
    ],
    limitations=[
        'Original synchronous execute and mutating Git commands remain synchronous. File inventory, text reads and snapshot construction still perform synchronous work.',
        'Desktop probes prove asynchronous Git dispatch and actual final views, not input latency, whole-command CPU or complete memory/performance qualification.',
        'Controlled timeout test accelerates the trusted timer; process fault children are not Git semantic evidence.',
        'Initial UI observer incorrectly required spawn only; actual asynchronous execFile calls from querySnapshot are valid. Its failed receipt remains at P88-01-async-git-ui/run-BMdTaQ. Final observer also waits for computed +1/-1 and both rendered Monaco panes before screenshot.',
        'Original p16/p26 suites remain failed; this record only attributes their unchanged failures. R16 deferred second physical output and formal dependencies remain unchanged.',
    ],
    next='Continue independent R17 policy-v2 control-plane latency and whole process-tree memory qualification on the ordinary delivery path, preserving the fixed three presets, eight changes and three journeys. Async Git is only one measured blocking source; transaction/history and durable validation costs remain to assess.',
    formalAdmission=False, qualification='NOT_RUN', formalProgress=dict(accepted=33, total=48),
)
target = out / 'record.json'
target.write_text(json.dumps(record, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
status_path = ROOT / 'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'
before = status_path.read_bytes(); (out / 'status-before.json').write_bytes(before)
status = json.loads(before)
status['currentAsyncGitRead'] = ref(target)
status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(record=str(target), functionalCases=14, originalSuites='FAIL_UNCHANGED', formalProgress='33/48')))
