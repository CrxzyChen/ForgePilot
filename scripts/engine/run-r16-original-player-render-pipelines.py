"""Run unchanged GPU tests; protect their original PID-derived artifact paths."""
import ctypes
from ctypes import wintypes
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
config = Path(sys.argv[1]).resolve()
assert config.is_relative_to(ROOT / 'artifacts/engine-functional/r16-original-player-render-pipeline-tests')
out = config.parent
policy = json.loads(config.read_text(encoding='utf8'))
assert len(policy['cases']) == 6
resume = ctypes.windll.ntdll.NtResumeProcess
resume.argtypes = [wintypes.HANDLE]
resume.restype = ctypes.c_long


def digest(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(path, value):
    assert not path.exists(), path
    path.write_text(json.dumps(value, indent=2) + '\n', encoding='utf8')


def original_output(item, text, child):
    if item['outputKind'] == 'NONE':
        return []
    match = re.search(r'(?:^|\.\.\. )' + re.escape(item['outputMarker']) + r'([^\r\n]+)', text, re.M)
    assert match, item['id']
    raw = match.group(1).split('; darkened pixels:')[0]
    path = Path(raw).resolve()
    if item['outputKind'] == 'FIXED_PID_SKIN':
        assert path == ROOT / 'artifacts' / f'p48-native-skin-{child.pid}'
    elif item['outputKind'] == 'OWNED_TEMP':
        assert path.parent == Path(item['environment']['TEMP']).resolve()
        assert re.fullmatch(re.escape(item['outputPrefix']) + str(child.pid) + r'-\d+', path.name)
    else:
        assert path.parent == ROOT / item['outputParent']
        assert re.fullmatch('run-' + str(child.pid) + r'-\d+', path.name)
    assert path.is_dir()
    return [str(path)]


hashes = {**policy['inputs'], str(config): digest(config)}
for path, expected in hashes.items():
    assert digest(path) == expected, path
assert digest(policy['testExecutable']) == policy['testExecutableSha256']
cases = []
for index, item in enumerate(policy['cases']):
    folder = out / f'case-{index}'
    command = [policy['testExecutable'], '--exact', item['id'], '--ignored', '--nocapture', '--test-threads=1']
    print('EXECUTE ' + item['id'], flush=True)
    assert not (folder / 'stdout.txt').exists()
    with (folder / 'stdout.txt').open('xb') as stdout, (folder / 'stderr.txt').open('xb') as stderr:
        # Only the owned CLI actor is suspended. Its original fixed-PID output must be unused.
        child = subprocess.Popen(command, cwd=ROOT, env={**os.environ, **item['environment']},
                                 stdout=stdout, stderr=stderr, creationflags=0x00000004)
        fixed = ROOT / 'artifacts' / f'p48-native-skin-{child.pid}' if item['outputKind'] == 'FIXED_PID_SKIN' else None
        write(out / f'case-{index}-started.json', dict(id=item['id'], pid=child.pid, command=command,
            createdSuspended=True, fixedOutput=str(fixed) if fixed else None, fixedOutputAlreadyExists=fixed.exists() if fixed else False))
        if fixed and fixed.exists():
            child.kill()
            child.wait()
            write(out / f'case-{index}-collision.json', dict(status='FAIL_EXISTING_ARTIFACT_PATH_PRESERVED', pid=child.pid, path=str(fixed)))
            raise AssertionError('ORIGINAL_PID_ARTIFACT_ALREADY_EXISTS')
        status = resume(wintypes.HANDLE(int(child._handle)))
        if status != 0:
            child.kill()
            child.wait()
            write(out / f'case-{index}-resume-failure.json', dict(status='FAIL_OWNED_CLI_RESUME', pid=child.pid, ntstatus=status))
            raise AssertionError('OWNED_CLI_RESUME_FAILED')
        write(out / f'case-{index}-resumed.json', dict(pid=child.pid, ntstatus=status))
        timed_out = False
        try:
            exit_code = child.wait(timeout=90)
        except subprocess.TimeoutExpired:
            timed_out = True
            child.kill()
            exit_code = child.wait()
    text = (folder / 'stdout.txt').read_text(encoding='utf8')
    stderr = (folder / 'stderr.txt').read_text(encoding='utf8')
    name = item['id']
    passed = (exit_code == 0 and text.count('running 1 test') == 1
              and text.count('test ' + name + ' ... ') == 1
              and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
    adapter = (['skin adapter: ' + row for row in re.findall(r'(?:^|\.\.\. )skin adapter: ([^\r\n]+)', text, re.M)]
               if item['adapterLog'] == 'SKIN_STDOUT' else
               [line for line in stderr.splitlines() if line.startswith('animation-profile-adapter ')])
    adapter_ok = bool(adapter) and all((re.fullmatch(r'skin adapter: .+ (Vulkan|Dx12|Gl|Metal) (DiscreteGpu|IntegratedGpu)', row) if item['adapterLog'] == 'SKIN_STDOUT' else re.search(r'device_type: (DiscreteGpu|IntegratedGpu)(?:,| })', row)) for row in adapter)
    changed = [path for path, expected in hashes.items() if digest(path) != expected]
    roots = original_output(item, text, child) if passed else []
    row = dict(id=name, target='player', status='PASS' if passed and adapter_ok and not changed and not timed_out else 'FAIL',
        pid=child.pid, exitCode=exit_code, timedOut=timed_out, command=command, selectedEnvironment=item['environment'],
        artifactDirectory=str(folder), nativeOutputRoots=roots, actualAdapterRaw=adapter, adapterLog=item['adapterLog'],
        hardwareAdapterAccepted=adapter_ok, changedInputs=changed, processMetadata='RECORDED_BY_DURABLE_COLLECTOR')
    write(out / f'case-{index}.json', row)
    cases.append(row)
    print(json.dumps(dict(id=name, status=row['status'], exitCode=exit_code)), flush=True)
artifacts = {str(p): digest(p) for p in out.rglob('*') if p.is_file()}
for case in cases:
    for path in case['nativeOutputRoots']:
        for file in Path(path).rglob('*'):
            if file.is_file():
                artifacts[str(file)] = digest(file)
result = dict(identity=policy['identity'], status='PASS_SIX_ORIGINAL_RENDER_PIPELINE_IDENTITIES_ONLY' if all(c['status'] == 'PASS' for c in cases) else 'FAIL_ORIGINAL_PIPELINE_BATCH',
    cases=cases, hashes=hashes, artifactHashes=artifacts,
    changedInputs=sorted(set(p for c in cases for p in c['changedInputs'])), formalAdmission=False, qualification='NOT_RUN',
    productRebuilt=False, currentTestExecutableReused=True, scope=policy['scope'])
write(out / 'result.json', result)
print(json.dumps(dict(status=result['status'], receipt=str(out / 'result.json'))), flush=True)
sys.exit(0 if all(c['status'] == 'PASS' for c in cases) else 1)
