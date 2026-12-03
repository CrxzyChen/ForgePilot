"""Independent native ownership/retirement observation of actual launcher cases."""
import ctypes
from ctypes import wintypes as w
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
PROFILE = ROOT / 'docs/testing/R17-MEDIA-MEMORY-BASELINE-v1.json'
OWNERSHIP_PROFILE = ROOT / 'docs/testing/R17-MCP-OUTPUT-NATIVE-OWNERSHIP-v2.json'
READER = ROOT / 'scripts/engine/owned-process-native-snapshot-v2.py'
ACTOR = ROOT / 'scripts/engine/check-r17-media-memory.mjs'
prepared = Path(sys.argv[1]).resolve()
profile = json.loads(PROFILE.read_text(encoding='utf8'))
spec = importlib.util.spec_from_file_location('native_output_reader', READER)
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)
parent = ROOT / 'artifacts/engine-functional/r17-media-memory'
parent.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=parent))


def sha(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
def put(name, value):
    p = out / name
    p.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    return p


hashes = {str(p): sha(p) for p in [Path(__file__).resolve(), ACTOR, PROFILE, OWNERSHIP_PROFILE, prepared,
          READER, READER.with_name('owned-process-native-snapshot.py'), Path(sys.executable), Path(shutil.which('node'))]}
put('preactor.json', dict(hashes=hashes, actorStarted=False))
child = subprocess.Popen([shutil.which('node'), str(ACTOR), str(prepared), str(out)], cwd=ROOT,
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         text=True, encoding='utf8', creationflags=subprocess.CREATE_NO_WINDOW)
ready, done = threading.Event(), threading.Event()
messages = []


def consume(stream, filename):
    with (out / filename).open('w', encoding='utf8') as f:
        for line in stream:
            f.write(line); f.flush()
            try:
                value = json.loads(line)
                if value.get('phase') == 'observer-actor-ready': ready.set()
                if value.get('phase') == 'observer-actor-done': messages.append(value); done.set()
            except (ValueError, AttributeError): pass


threads = [threading.Thread(target=consume, args=(child.stdout, 'actor-stdout.txt'), daemon=True),
           threading.Thread(target=consume, args=(child.stderr, 'actor-stderr.txt'), daemon=True)]
for thread in threads: thread.start()
result = dict(identity=profile['identity'], status='FAIL', hashes=hashes, qualification='NOT_RUN', formalAdmission=False)
owners, roots, electron_roots = {}, {}, set()
product_keys = set()
rows, unavailable, late = [], [], []
try:
    assert ready.wait(30), 'Actor did not become ready'
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.GetProcessTimes.argtypes = [w.HANDLE, *([ctypes.POINTER(w.FILETIME)] * 4)]
    times = [w.FILETIME() for _ in range(4)]
    assert kernel.GetProcessTimes(child._handle, *[ctypes.byref(t) for t in times])
    birth = str(times[0].dwHighDateTime << 32 | times[0].dwLowDateTime)
    reader = native.NativeSnapshotReader(child.pid, birth)
    put('owner.json', dict(pid=child.pid, birth=birth))
    started, retirement_start, empty_count = False, None, 0
    start = time.perf_counter_ns()
    interval = 100 * 1_000_000
    with (out / 'samples.jsonl').open('w', encoding='utf8') as stream:
        for slot in range(1200):
            due = start + slot * interval
            remaining = due - time.perf_counter_ns()
            if remaining > 0: time.sleep(remaining / 1e9)
            began = time.perf_counter_ns(); sample = reader.read(); ended = time.perf_counter_ns()
            row = dict(slot=slot, dueNs=due, startedNs=began, endedNs=ended, sample=sample)
            stream.write(json.dumps(row) + '\n'); stream.flush(); rows.append(row)
            assert child.poll() is None, 'Actor exited before ownership observation completed'
            if began - due > interval: late.append(slot)
            if sample['status'] != 'MEASURED': unavailable.append(slot); empty_count = 0; continue
            live = {f"{p['pid']}:{p['birthFileTime100ns']}": p for p in sample['observation']['processes']}
            for key, p in live.items():
                if p['pid'] != child.pid: owners[key] = p
            launches = [json.loads(line) for line in (out / 'process-events.jsonl').read_text(encoding='utf8').splitlines() if line.strip()]
            for e in (e for e in launches if e['kind'] == 'mcp-spawn'):
                for key, p in live.items():
                    unix_ms = (int(p['birthFileTime100ns']) - 116444736000000000) / 10000
                    if p['pid'] == e['pid'] and e['beforeUnixMs'] - 1 <= unix_ms <= e['afterUnixMs'] + 1:
                        roots[key] = dict(**e, birth=p['birthFileTime100ns'])
                        product_keys.add(key)
            for _ in range(128):
                added = {key for key, p in live.items() if key not in product_keys and any(
                    parent in product_keys and pp['pid'] == p['parent'] and
                    int(pp['birthFileTime100ns']) <= int(p['birthFileTime100ns'])
                    for parent, pp in owners.items())}
                if not added: break
                product_keys.update(added)
            for key, root in roots.items():
                if any(p['parent'] == root['pid'] and p['name'].lower() == 'electron.exe' and int(p['birthFileTime100ns']) >= int(root['birth']) for p in live.values()):
                    electron_roots.add(key)
            if not started:
                child.stdin.write('{"command":"run"}\n'); child.stdin.flush(); started = True
            if done.is_set():
                if retirement_start is None: retirement_start = time.perf_counter_ns()
                products = [p for key, p in live.items() if key in product_keys]
                empty_count = empty_count + 1 if not products else 0
                if empty_count == 5:
                    result['retirement'] = dict(status='OBSERVED_OWNERS_RETIRED', elapsedMs=(time.perf_counter_ns()-retirement_start)/1e6, consecutiveEmptySamples=empty_count)
                    break
                assert time.perf_counter_ns() - retirement_start <= profile['limits']['retirementMs'] * 1_000_000, 'Owned descendants remain'
        else: raise AssertionError('Observation exceeded 120 seconds')
    assert len(messages) == 1 and messages[0]['exitCode'] == 0, messages
    receipt = read(messages[0]['receipt'])
    assert receipt['status'] == 'PASS' and [c['id'] for c in receipt['cases']] == profile['cases']
    assert receipt['failures'] == receipt['skips'] == receipt['changedInputs'] == []
    assert len(roots) == len(electron_roots) == 3, (roots, electron_roots)
    child.stdin.write('{"command":"stop"}\n'); child.stdin.flush(); assert child.wait(timeout=15) == 0
    result.update(status='PASS_SCOPED_DELIVERY', actorReceipt=messages[0]['receipt'], roots=roots,
                  electronRootKeys=sorted(electron_roots), observedOwners=owners,
                  productOwnerKeys=sorted(product_keys), harnessOwnerKeys=sorted(set(owners)-product_keys),
                  coverage=dict(samples=len(rows), unavailable=unavailable, late=late,
                                status='COMPLETE_SAMPLED_WINDOW' if not (unavailable or late) else 'INCOMPLETE'),
                  activeMutationQuiescence='NOT_RUN', mediaMemoryCollection='RECORDED', observerEquivalence='NOT_RUN', retentionQualification='NOT_RUN')
except Exception:
    result['error'] = traceback.format_exc()
finally:
    if child.poll() is None:
        try:
            if done.is_set(): child.stdin.write('{"command":"stop"}\n'); child.stdin.flush(); child.wait(timeout=15)
            else:
                subprocess.run([str(Path(__import__('os').environ['SystemRoot']) / 'System32/taskkill.exe'), '/PID', str(child.pid), '/T', '/F'], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW, timeout=15)
                child.wait(timeout=15)
        except Exception: child.kill(); child.wait(timeout=15)
    for thread in threads: thread.join(5)
    result['changedInputs'] = [p for p, h in hashes.items() if sha(p) != h]
    result['artifactHashes'] = {str(p): sha(p) for p in out.iterdir() if p.is_file()}
    put('result.json', result)
print(json.dumps(dict(result=str(out / 'result.json'), status=result['status'], error=result.get('error'), coverage=result.get('coverage')), ensure_ascii=False), flush=True)
sys.exit(0 if result['status'] == 'PASS_SCOPED_DELIVERY' and not result['changedInputs'] else 1)
