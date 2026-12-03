"""Birth-validated ownership tests and an actual owned Win32 parent/child sample."""
import ast
import ctypes
from ctypes import wintypes as w
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

helper = Path('scripts/engine/owned-process-tree.py').resolve()
base = Path('artifacts/engine-functional/r16-owned-process-tree-identity-checks')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
report = {'identity': 'r16-owned-process-tree-identity-checks/1', 'status': 'FAIL', 'qualification': 'NOT_RUN', 'cases': [], 'hashes': {}}


def digest(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


try:
    baseline_path = Path('artifacts/engine-functional/r16-owned-process-tree-identity/run-nqgdz96x/result.json')
    baseline = json.loads(baseline_path.read_text())
    assert baseline['status'] == 'FAIL'
    for p, h in baseline['hashes'].items():
        actual = Path(baseline['sourceSnapshot']) if Path(p).resolve() == helper else Path(p)
        assert digest(actual) == h
        report['hashes'][str(actual)] = h
    report['hashes'].update({str(helper): digest(helper), __file__: digest(__file__), str(baseline_path): digest(baseline_path),
                             'docs/testing/R16-OWNED-PROCESS-TREE-IDENTITY.json': digest('docs/testing/R16-OWNED-PROCESS-TREE-IDENTITY.json')})
    tree = ast.parse(helper.read_text())
    definition = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'select_owned_processes')
    namespace = {}
    exec(compile(ast.Module(body=[definition], type_ignores=[]), str(helper), 'exec'), namespace)
    select = namespace['select_owned_processes']
    discovery_path = Path('artifacts/engine-functional/r16-studio-input-latency/run-aaaYyL/dpi-2-rep-0/pid-reuse-discovery.json')
    discovery = json.loads(discovery_path.read_text())
    raw = json.loads(Path('artifacts/engine-functional/r16-studio-input-latency/run-aaaYyL/dpi-2-rep-0/result.json').read_text())
    old = json.loads(raw['treeAttempts'][0]['stdout'])
    entries = [{'pid': r['pid'], 'parent': r['parent'], 'snapshotBirth': r['birthFileTime100ns']} for r in old['processes'] if r['status'] == 'MEASURED']
    original_measured = {r['pid'] for r in entries}
    entries += [{'pid': r['pid'], 'parent': r['parent'], 'snapshotBirth': r['birth']} for r in discovery['rejectedCandidates']]
    assert all(int(r['birth']) < int(old['rootBirth']) for r in discovery['rejectedCandidates'])
    owned, rejected = select(entries, old['rootPid'], -1)
    assert {r['pid'] for r in owned} == original_measured
    assert len(rejected) == 2 and all(r['reason'] == 'PARENT_PID_REUSED' for r in rejected)
    report['cases'].append({'id': 'actual-four-system-processes-predating-reused-parent-are-not-owned', 'status': 'PASS',
                            'directRejectedEdges': rejected, 'excludedDescendants': 4, 'originalInputWindow': 'NOT_RUN'})
    entries = [{'pid': 1, 'parent': 0, 'snapshotBirth': '100'}, {'pid': 2, 'parent': 1, 'snapshotBirth': '200'},
               {'pid': 3, 'parent': 2, 'snapshotBirth': '150'}, {'pid': 4, 'parent': 3, 'snapshotBirth': '180'},
               {'pid': 5, 'parent': 2, 'snapshotBirth': '300'}, {'pid': 6, 'parent': 5, 'snapshotBirth': '400'},
               {'pid': 7, 'parent': 2, 'snapshotBirth': '350'}, {'pid': 8, 'parent': 7, 'snapshotBirth': '450'}]
    owned, rejected = select(entries, 1, 7)
    assert [r['pid'] for r in owned] == [1, 2, 5, 6] and [r['pid'] for r in rejected] == [3]
    report['cases'].append({'id': 'reused-intermediate-parent-normal-children-and-observer-subtree-exclusion', 'status': 'PASS'})
    for rows in [entries + [entries[0]], entries[1:], [{**entries[0], 'snapshotBirth': '0'}]]:
        try:
            select(rows, 1, 7)
        except AssertionError:
            continue
        raise AssertionError('Invalid root/duplicate identity accepted')
    report['cases'].append({'id': 'missing-zero-birth-and-duplicate-root-reject', 'status': 'PASS'})
    child = subprocess.Popen([sys.executable, '-c', 'import sys; sys.stdout.write("ready\\n"); sys.stdout.flush(); sys.stdin.read()'],
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
    try:
        assert child.stdout.readline() in [b'ready\n', b'ready\r\n']
        k = ctypes.WinDLL('kernel32', use_last_error=True)
        k.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
        times = [w.FILETIME() for _ in range(4)]
        assert k.GetProcessTimes(child._handle, *[ctypes.byref(t) for t in times])
        birth = str(times[0].dwHighDateTime << 32 | times[0].dwLowDateTime)
        run = subprocess.run([sys.executable, '-X', 'utf8', str(helper), str(os.getpid())], capture_output=True, text=True, timeout=10, creationflags=subprocess.CREATE_NO_WINDOW)
        (out / 'live-process.json').write_text(json.dumps({'args': run.args, 'exit': run.returncode, 'stdout': run.stdout, 'stderr': run.stderr}, indent=2))
        assert run.returncode == 0, run.stderr + run.stdout
        actual = json.loads(run.stdout)
        assert actual['version'] == 'owned-process-tree/2' and actual['status'] == 'MEASURED' and not actual['uncertainAncestry']
        assert actual['rootPid'] == os.getpid()
        row = next(r for r in actual['processes'] if r['pid'] == child.pid)
        assert row['snapshotBirth'] == row['birthFileTime100ns'] == birth and row['parent'] == os.getpid()
        assert int(birth) >= int(actual['rootBirth'])
        assert actual['rssBytes'] == sum(r['rssBytes'] for r in actual['processes'])
        assert all(r['pid'] != actual['excludedObserverPid'] for r in actual['processes'])
        report['hashes'][str(out / 'live-process.json')] = digest(out / 'live-process.json')
        report['cases'].append({'id': 'actual-owned-parent-child-Nt-metadata-matches-independent-Win32-handle', 'status': 'PASS',
                                'rootPid': actual['rootPid'], 'rootBirth': actual['rootBirth'], 'childPid': child.pid, 'childBirth': birth})
    finally:
        child.communicate(timeout=5)
    report['status'] = 'PASS'
except Exception:
    report['error'] = traceback.format_exc()
(out / 'result.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
print(json.dumps({'status': report['status'], 'cases': len(report['cases']), 'path': str(out / 'result.json')}))
sys.exit(0 if report['status'] == 'PASS' else 1)
