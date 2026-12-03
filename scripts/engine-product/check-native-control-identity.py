"""Identity admission only; actual native control collection remains separate."""
import copy
import ctypes
from ctypes import wintypes as w
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
source = ROOT / 'scripts/engine-product/native-control-identity.py'
spec = importlib.util.spec_from_file_location('control_identity', source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
out = Path(tempfile.mkdtemp(prefix='native-control-identity-', dir=ROOT / 'artifacts/engine-product/N08'))
cases = []


def record_failure(kind, error, trace):
    path = out / 'failure.json'
    path.write_text(json.dumps(dict(identity='engine-native-control-identity-check/1', status='FAIL',
        cases=cases, error=''.join(traceback.format_exception(kind, error, trace)), qualification='NOT_RUN'), indent=2), encoding='utf8')
    print(json.dumps(dict(result=str(path), status='FAIL')))
    sys.__excepthook__(kind, error, trace)


sys.excepthook = record_failure


def fixture():
    roots, live, owners = {}, {}, {}
    for i, preset in enumerate(['2d', '3d', 'mixed']):
        pid, birth = 100 + i * 10, str(1000 + i * 10)
        key, child_key = f'{pid}:{birth}', f'{pid + 1}:{int(birth) + 1}'
        roots[key] = dict(pid=pid, birth=birth, cwd=str(out / preset / 'mcp'))
        live[key] = dict(pid=pid, birthFileTime100ns=birth, parent=10, name='aigame-mcp.exe')
        live[child_key] = dict(pid=pid + 1, birthFileTime100ns=str(int(birth) + 1), parent=pid, name=Path(sys.executable).name)
        owners[child_key] = dict(pid=pid + 1, birth=str(int(birth) + 1), parent=pid)
    return roots, live, owners


def query(pid, birth):
    return dict(pid=pid, birth=birth, image=sys.executable)


def rejects(code, fn):
    try:
        fn()
    except ValueError as error:
        assert str(error) == code, str(error)
        cases.append(dict(id=code, status='PASS'))
    else:
        raise AssertionError('Expected ' + code)


roots, live, owners = fixture()
queries = []
def observed_query(pid, birth):
    queries.append((pid, birth))
    return query(pid, birth)
identity = module.NativeControlIdentity(sys.executable, observed_query)
identity.observe(roots, live, 0)
identity.observe(roots, live, 1)
assert len(queries) == 3
assert len(identity.complete(roots, owners)) == 3
assert all(not b['syntheticSpawnEvent'] for b in identity.bindings.values())
cases.append(dict(id='three-preset-bindings-query-once-per-birth', status='PASS'))

rejects('CONTROL_CHILD_COVERAGE', lambda: module.NativeControlIdentity(sys.executable, query).complete(roots, owners))
wrong = module.NativeControlIdentity(sys.executable, lambda pid, birth: dict(pid=pid, birth=birth, image=str(out / 'other' / Path(sys.executable).name)))
rejects('CONTROL_CHILD_WRONG_IMAGE', lambda: wrong.observe(roots, live, 0))
wrong = module.NativeControlIdentity(sys.executable, lambda pid, birth: dict(pid=pid, birth=str(int(birth) + 1), image=sys.executable))
rejects('CONTROL_IMAGE_IDENTITY', lambda: wrong.observe(roots, live, 0))
changed = copy.deepcopy(live)
changed['101:1001']['birthFileTime100ns'] = '999'
rejects('CONTROL_CHILD_PREDATES_PARENT', lambda: module.NativeControlIdentity(sys.executable, query).observe(roots, changed, 0))
changed = copy.deepcopy(live)
changed['102:1002'] = dict(pid=102, birthFileTime100ns='1002', parent=100, name=Path(sys.executable).name)
rejects('CONTROL_CHILD_AMBIGUOUS', lambda: module.NativeControlIdentity(sys.executable, query).observe(roots, changed, 0))
del changed['101:1001']
rejects('CONTROL_CHILD_REPLACED', lambda: identity.observe(roots, changed, 2))
changed_roots = copy.deepcopy(roots)
changed_roots['100:1000']['cwd'] = '.'
rejects('CONTROL_PROJECT_CWD', lambda: module.NativeControlIdentity(sys.executable, query).observe(changed_roots, live, 0))
changed_owners = copy.deepcopy(owners)
changed_owners['101:1001']['parent'] = 999
rejects('CONTROL_CHILD_OWNER_MISMATCH', lambda: identity.complete(roots, changed_owners))
changed_roots = copy.deepcopy(roots)
changed_roots['100:1000']['pid'] = 999
rejects('CONTROL_LAUNCHER_IDENTITY', lambda: module.NativeControlIdentity(sys.executable, query).observe(changed_roots, live, 0))
changed_roots = copy.deepcopy(roots)
changed_roots['110:1010']['cwd'] = roots['100:1000']['cwd']
duplicate = module.NativeControlIdentity(sys.executable, query)
duplicate.observe(changed_roots, live, 0)
rejects('CONTROL_PRESET_COVERAGE', lambda: duplicate.complete(changed_roots, owners))

# Real limited-query handle against this checker only; no foreign user process.
kernel = ctypes.WinDLL('kernel32', use_last_error=True)
kernel.GetCurrentProcess.restype = w.HANDLE
kernel.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
kernel.GetProcessTimes.restype = w.BOOL
times = [w.FILETIME() for _ in range(4)]
assert kernel.GetProcessTimes(kernel.GetCurrentProcess(), *[ctypes.byref(t) for t in times])
birth = str(times[0].dwHighDateTime << 32 | times[0].dwLowDateTime)
actual = module.process_image(os.getpid(), birth)
assert os.path.normcase(os.path.realpath(actual['image'])) == os.path.normcase(os.path.realpath(sys.executable))
cases.append(dict(id='actual-own-process-image-and-birth', status='PASS', observation=actual))
rejects('CONTROL_PROCESS_BIRTH_CHANGED', lambda: module.process_image(os.getpid(), str(int(birth) + 1)))

inputs = [Path(__file__), source, Path(sys.executable), ROOT / 'docs/development/contracts/N08-NATIVE-CONTROL-MEMORY.md']
result = dict(identity='engine-native-control-identity-check/1', status='PASS', cases=cases,
              scope='IDENTITY_ADMISSION_ONLY_NOT_CONTROL_COLLECTION', qualification='NOT_RUN',
              hashes={str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs})
(out / 'result.json').write_text(json.dumps(result, indent=2), encoding='utf8')
print(json.dumps(dict(result=str(out / 'result.json'), status=result['status'], cases=len(cases))))
