"""Run exactly one owned alternative-adapter diagnostic and preserve terminal evidence."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
assert config.is_relative_to(ROOT / 'artifacts/engine-functional/r16-morph-gpu-isolation')
policy = json.loads(config.read_text(encoding='utf8')); out = config.parent


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    with Path(p).open('x', encoding='utf8') as stream: json.dump(value, stream, indent=2)


inputs = {**policy['inputs'], str(config): digest(config)}
for p, h in inputs.items(): assert digest(p) == h, p
environment = {k: v for k, v in os.environ.items() if k not in policy['removedEnvironment'] and not k.startswith(('AIGAME_', 'R10_', 'R13_', 'VK_DRIVER_FILES'))}
command = [policy['executable'], '--exact', policy['id'], '--ignored', '--nocapture', '--test-threads=1']
with (out / 'stdout.txt').open('xb') as stdout, (out / 'stderr.txt').open('xb') as stderr:
    child = subprocess.Popen(command, cwd=ROOT, env={**environment, **policy['environment']}, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
    write(out / 'started.json', dict(id=policy['id'], pid=child.pid, command=command)); timed_out = False
    try: code = child.wait(timeout=180)
    except subprocess.TimeoutExpired: timed_out = True; child.kill(); code = child.wait()
text = (out / 'stdout.txt').read_text(encoding='utf8'); name = policy['id']
passed = (code == 0 and text.count('running 1 test') == 1 and text.count('test ' + name + ' ... ') == 1
          and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
adapters = [s for s in (out / 'stderr.txt').read_text(encoding='utf8').splitlines() if s.startswith('animation-profile-adapter ')]
adapter_ok = bool(adapters) and all('Intel(R) Iris(R) Xe Graphics' in s and 'device_type: IntegratedGpu' in s and 'backend: Vulkan' in s for s in adapters)
changed = [p for p, h in inputs.items() if digest(p) != h]
case = dict(id=name, target='player', status='PASS' if passed else 'FAIL', nativeHarnessStatus='PASS' if passed else 'FAIL',
            pid=child.pid, exitCode=code, timedOut=timed_out, command=command, selectedEnvironment=policy['environment'],
            actualAdapterRaw=adapters, gpuEvidenceAccepted=bool(adapter_ok), changedInputs=changed, diagnosticOnly=True)
files = {str(p): digest(p) for p in out.rglob('*') if p.is_file() and p.name != 'result.json'}
result = dict(identity=policy['identity'], status='PASS_ALTERNATE_ADAPTER_ORIGINAL_MORPH_DIAGNOSTIC_ONLY' if passed and adapter_ok and not timed_out and not changed else 'FAILED_ALTERNATE_ADAPTER_ORIGINAL_MORPH_DIAGNOSTIC',
              cases=[case], hashes=inputs, artifactHashes=files, changedInputs=changed, skips=[],
              originalNvidiaFailurePreserved=True, qualification=policy['qualification'], formalAdmission=False, scope=policy['scope'])
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], pid=child.pid, exitCode=code, actualGpuContexts=len(adapters), receipt=str(out / 'result.json'))))
sys.exit(0 if result['status'].startswith('PASS') else 1)
