"""Run the original Release/Iris Xe 100-cycle test and observe its owned process."""
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
assert config.is_relative_to(ROOT / 'artifacts/engine-functional/r16-original-player-long-lifecycle')
out = config.parent
policy = json.loads(config.read_text(encoding='utf8'))


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    with path.open('x', encoding='utf8') as stream:
        stream.write(json.dumps(value, indent=2) + '\n')


class ProcessMemoryCountersEx(ctypes.Structure):
    _fields_ = [('cb', wintypes.DWORD), ('PageFaultCount', wintypes.DWORD)] + [
        (name, ctypes.c_size_t) for name in ['PeakWorkingSetSize', 'WorkingSetSize',
            'QuotaPeakPagedPoolUsage', 'QuotaPagedPoolUsage', 'QuotaPeakNonPagedPoolUsage',
            'QuotaNonPagedPoolUsage', 'PagefileUsage', 'PeakPagefileUsage', 'PrivateUsage']]


assert os.name == 'nt' and ctypes.sizeof(ctypes.c_void_p) == 8
get_memory = ctypes.WinDLL('kernel32', use_last_error=True).K32GetProcessMemoryInfo
get_memory.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD]
get_memory.restype = wintypes.BOOL
hashes = {**policy['inputs'], str(config): digest(config)}
for path, expected in hashes.items():
    assert digest(path) == expected, path
binding = json.loads(Path(policy['testBuildBinding']).read_text(encoding='utf8'))
assert binding['profile'] == 'release' and binding['compilerProfile']['opt_level'] == '3'
assert digest(policy['testExecutable']) == binding['sha256'] == policy['testExecutableSha256']
assert policy['frozenParameters'] == dict(cycles=100, warmupSeconds=10, baselineWindowSeconds=60,
    settleSecondsPerCycle=5, finalWindowSeconds=60, drawables=8, requiredGpu='Iris Xe', requiredBackend='Vulkan')
assert policy['sampleIntervalSeconds'] == 0.5 and policy['nativeTimeoutSeconds'] == 1200
command = [policy['testExecutable'], '--exact', policy['test'], '--ignored', '--nocapture', '--test-threads=1']
env = {k: v for k, v in os.environ.items() if k not in policy['removedEnvironment']}
env.update(policy['environment'])
assert not (out / 'stdout.txt').exists()
samples = 0
timed_out = False
sampling_error = None
last_progress = None
start = time.monotonic_ns()
with (out / 'stdout.txt').open('xb') as stdout, (out / 'stderr.txt').open('xb') as stderr, (out / 'process-memory.jsonl').open('x', encoding='utf8') as stream:
    child = subprocess.Popen(command, cwd=ROOT, env=env, stdout=stdout, stderr=stderr,
                             creationflags=subprocess.CREATE_NO_WINDOW)
    write(out / 'native-started.json', dict(pid=child.pid, command=command, selectedEnvironment=policy['environment']))
    print(json.dumps(dict(status='STARTED_ORIGINAL_FROZEN_RELEASE_LIFECYCLE', pid=child.pid, cycles=100)), flush=True)
    while child.poll() is None:
        if (time.monotonic_ns() - start) / 1e9 > policy['nativeTimeoutSeconds']:
            timed_out = True
            child.kill()
            break
        phase = None
        try:
            phase = json.loads((out / 'native/phase.json').read_text(encoding='utf8'))
        except (FileNotFoundError, PermissionError, json.JSONDecodeError):
            pass
        counters = ProcessMemoryCountersEx()
        counters.cb = ctypes.sizeof(counters)
        if get_memory(wintypes.HANDLE(int(child._handle)), ctypes.byref(counters), counters.cb):
            row = dict(sequence=samples, pid=child.pid, monotonicNs=time.monotonic_ns(), phase=phase,
                       workingSetBytes=int(counters.WorkingSetSize), privateCommitBytes=int(counters.PrivateUsage),
                       peakWorkingSetBytes=int(counters.PeakWorkingSetSize), pageFaultCount=int(counters.PageFaultCount))
            stream.write(json.dumps(row) + '\n')
            stream.flush()
            samples += 1
        elif child.poll() is None:
            sampling_error = dict(winError=ctypes.get_last_error(), observation='OWNED_PROCESS_MEMORY_QUERY_FAILED')
        if phase:
            key = (phase['phase'], phase['cycle'])
            if key != last_progress and (phase['phase'] in ['warmup', 'baseline', 'final', 'complete']
                                        or phase['phase'] == 'settle' and phase['cycle'] % 10 == 0):
                print(json.dumps(dict(status='OBSERVED_ORIGINAL_PHASE', phase=phase['phase'], cycle=phase['cycle'], samples=samples)), flush=True)
                last_progress = key
        try:
            child.wait(timeout=policy['sampleIntervalSeconds'])
        except subprocess.TimeoutExpired:
            pass
    exit_code = child.wait()
text = (out / 'stdout.txt').read_text(encoding='utf8')
raw = (out / 'stderr.txt').read_text(encoding='utf8')
name = policy['test']
passed = (exit_code == 0 and text.count('running 1 test') == 1
          and text.count('test ' + name + ' ... ') == 1
          and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
adapter = [line for line in raw.splitlines() if line.startswith('animation-profile-adapter ')]
hardware_ok = len(adapter) == 1 and 'Iris' in adapter[0] and 'device_type: IntegratedGpu' in adapter[0] and 'backend: Vulkan' in adapter[0]
changed = [path for path, expected in hashes.items() if digest(path) != expected]
case = dict(id=name, target='player', status='PASS' if passed and hardware_ok and not changed and not timed_out and sampling_error is None else 'FAIL',
            nativeHarnessStatus='PASS' if passed else 'FAIL', pid=child.pid, exitCode=exit_code,
            timedOut=timed_out, samplingError=sampling_error, samples=samples, command=command,
            selectedEnvironment=policy['environment'], actualAdapterRaw=adapter, hardwareAdapterAccepted=hardware_ok,
            elapsedSeconds=(time.monotonic_ns() - start) / 1e9, processMetadata='RECORDED_BY_DURABLE_COLLECTOR')
write(out / 'native-outcome.json', case)
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_FROZEN_RELEASE_LIFECYCLE_ONLY' if case['status'] == 'PASS' else 'FAIL_ORIGINAL_FROZEN_RELEASE_LIFECYCLE',
    cases=[case], hashes=hashes, artifactHashes={str(p): digest(p) for p in out.rglob('*') if p.is_file()},
    changedInputs=changed, failures=[] if case['status'] == 'PASS' else [name], skips=[],
    formalAdmission=False, qualification='NOT_RUN', scope=policy['scope'],
    memoryMeasurement='OBSERVATION_ONLY_NO_NUMERIC_RSS_ACCEPTANCE_OR_STUDIO_TRANSFER',
    productSourceChanged=False, protectedReleasePlayerUnchanged=True)
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], pid=child.pid, exitCode=exit_code, samples=samples, elapsedSeconds=case['elapsedSeconds'])), flush=True)
sys.exit(0 if case['status'] == 'PASS' else 1)
