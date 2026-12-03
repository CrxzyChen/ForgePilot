"""Run all original-body candidate checks, preserving failures and exact harness coverage."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve(); out = config.parent; assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-color-deterministic-resolve')
read = lambda p: json.loads(Path(p).read_text(encoding='utf8')); policy = read(config)

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

def write(p, value):
    with Path(p).open('x', encoding='utf8') as stream: json.dump(value, stream, indent=2)

inputs = {**policy['inputs'], str(config): digest(config)}
for p, h in inputs.items(): assert digest(p) == h, p
scope_file=out/'inventory-scope-proof.json';inputs[str(scope_file)]=digest(scope_file)
for name in ['run-r16-color-deterministic-resolve.py','check-r16-color-deterministic-resolve.py']:
    p=ROOT/'scripts/engine'/name;inputs[str(p)]=digest(p)
lists={}
for name in ['product','candidate']:
    for mode in ['all','ignored']:
        file=out/(name+'-'+mode+'-list.txt');inputs[str(file)]=digest(file)
        lists[name+'-'+mode]=[line[:-6]for line in file.read_text(encoding='utf8').splitlines()if line.endswith(': test')]
assert lists['product-all'] == lists['candidate-all'] and len(lists['candidate-all']) == 412
assert lists['product-ignored'] == lists['candidate-ignored'] and len(lists['candidate-ignored']) == 110
write(out / 'test-list-identity-proof.json', dict(lists=lists, originalTestIdentities=412, originalIgnoredIdentities=110, inventoryScope="Compiled Player binary only;source-wide677/global112not reclassified"))
env = {k: v for k, v in os.environ.items() if k not in policy['removedEnvironment'] and not k.startswith(('AIGAME_', 'R10_', 'R13_', 'R16_'))}
actors = []
for item in policy['actors']:
    folder = Path(item['folder']); command = [policy['executable'], '--exact', item['id'], '--ignored', '--nocapture', '--test-threads=1']
    with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
        child = subprocess.Popen(command, cwd=ROOT, env={**env, **item['environment']}, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
        write(folder / 'started.json', dict(id=item['id'], pid=child.pid, command=command)); timed_out = False
        try: code = child.wait(timeout=180)
        except subprocess.TimeoutExpired: timed_out = True; child.kill(); code = child.wait()
    text = (folder / 'stdout.txt').read_text(encoding='utf8'); stderr = (folder / 'stderr.txt').read_text(encoding='utf8')
    passed = code == 0 and text.count('running 1 test') == text.count('test ' + item['id'] + ' ... ') == 1 and bool(re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
    adapters = [s for s in stderr.splitlines() if s.startswith('animation-profile-adapter ')]
    adapter_ok = bool(adapters) and all(item['expectedAdapter'] in s and 'backend: Vulkan' in s for s in adapters)
    row = dict(gpu=item['gpu'], case=item['case'], id=item['id'], pid=child.pid, exitCode=code, timedOut=timed_out, command=command, selectedEnvironment=item['environment'],
        nativeHarnessStatus='PASS' if passed else 'FAIL', actualAdapterRaw=adapters, hardwareAdapterAccepted=adapter_ok, diagnosticOnly=True, currentProductOriginalExecution=False)
    write(folder / 'outcome.json', row); actors.append(row)
    print(json.dumps(dict(gpu=row['gpu'], case=row['case'], pid=child.pid, exitCode=code, status=row['nativeHarnessStatus'], contexts=len(adapters))), flush=True)
changed = [p for p, h in inputs.items() if digest(p) != h]
result = dict(identity='r16-private-color-candidate-original-body-execution/1', status='COMPLETE_PRIVATE_ORIGINAL_BODY_OUTCOMES_RECORDED' if len(actors) == 4 and not changed and all(not a['timedOut'] and a['exitCode'] in [0, 101] and a['hardwareAdapterAccepted'] for a in actors) else 'INVALID_OR_INCOMPLETE_PRIVATE_ORIGINAL_BODY_EXECUTION',
    actors=actors, hashes=inputs, artifactHashes={str(p): digest(p) for p in out.rglob('*') if p.is_file()}, changedInputs=changed,
    candidateOriginalBodyExecutions=4, currentProductOriginalExecutions=0, productSourceChanged=False, productCorrectionAdopted=False,
    originalOraclesTolerancesAndBudgetsChanged=False, qualification='NOT_RUN', formalAdmission=False)
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], outcomes=[dict(gpu=a['gpu'], case=a['case'], status=a['nativeHarnessStatus']) for a in actors], receipt=str(out / 'result.json'))))
sys.exit(0 if result['status'].startswith('COMPLETE') else 1)
