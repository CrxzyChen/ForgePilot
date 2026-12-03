"""Fixed three off/on pairs at each available required DPI; original journeys."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback
from r16_gpu_close_audit import audit

ROOT = Path(__file__).resolve().parents[2]


def read(p):
    return json.loads(Path(p).read_text(encoding='utf8'))


def sha(p):
    with Path(p).open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def hardware():
    script = "$ErrorActionPreference='Stop'; $os=Get-CimInstance Win32_OperatingSystem; [ordered]@{os=$os|Select-Object Caption,Version,BuildNumber,TotalVisibleMemorySize;cpu=@(Get-CimInstance Win32_Processor|Select-Object Name,NumberOfCores,NumberOfLogicalProcessors);gpu=@(Get-CimInstance Win32_VideoController|Select-Object Name,DriverVersion,CurrentHorizontalResolution,CurrentVerticalResolution,CurrentRefreshRate);power=@(powercfg /getactivescheme)}|ConvertTo-Json -Depth 6 -Compress"
    return json.loads(subprocess.check_output(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
        '[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); ' + script],
        text=True, encoding='utf8', timeout=30, creationflags=subprocess.CREATE_NO_WINDOW).lstrip('\ufeff'))


binding_path = Path(sys.argv[1]).resolve()
binding = read(binding_path)
assert binding['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY' and binding['productSourceChanged']
hashes = {**binding['sourceHashes'], **binding['protectedHashes']}
binary = Path(binding['executable'])
hashes[str(binary)] = binding['executableSha256']
for p, h in hashes.items():
    assert sha(p) == h, p
depfile = Path(binding['cargoOutputExecutable']).with_suffix('.d')
prefix = str(Path(binding['cargoOutputExecutable'])) + ': '
dependencies = depfile.read_text(encoding='utf8')
assert dependencies.startswith(prefix)
dependencies = [Path(p).resolve() for p in dependencies[len(prefix):].strip().split(' ')]
known = {Path(p).resolve() for p in hashes}
assert dependencies and all(p in known and p.is_file() for p in dependencies), 'UNBOUND_NATIVE_INPUT'
baseline_path = ROOT/'artifacts/engine-functional/r16-player-gpu-close-baseline/run-lfxlgftl/result.json'
baseline = read(baseline_path)
assert baseline['status'] == 'BASELINE_CONFIRMED_GPU_EXPORT_MISSING'
original_path = ROOT/'artifacts/engine-functional/R16/player-input-latency/run-eRylwR/result.json'
original = read(original_path)
package = Path(next(p for p in original['hashes'] if p.endswith('input-latency.player.json')))
fixture = {str(Path(p).resolve()): h for p, h in original['hashes'].items() if Path(p).resolve().is_relative_to(package.parent.resolve())}
assert set(fixture) == {str(p.resolve()) for p in package.parent.rglob('*') if p.is_file()}
for p, h in fixture.items():
    assert sha(p) == h, p
hashes.update(fixture)
helpers = {1:'scripts/engine/measure-r16-player-input-latency.py', 2:'scripts/engine/measure-r16-player-input-latency-dpi200.py'}
wrapper = 'scripts/engine/measure-r16-player-frame-observation.py'
historical = read(ROOT/'artifacts/engine-functional/r16-player-frame-observation-window/run-093w1u9z/result.json')
for p in [*helpers.values(), wrapper]:
    expected = next(h for key, h in historical['hashes'].items() if Path(key).resolve() == (ROOT/p).resolve())
    assert sha(p) == expected, p
for p in [binding_path, baseline_path, original_path, depfile, Path(__file__), Path(sys.executable),
          *helpers.values(), wrapper, 'scripts/engine/r16_gpu_close_audit.py',
          'scripts/engine/check-r16-player-frame-observation-window-evidence.py',
          'scripts/engine/check-r16-player-input-latency-evidence.py',
          'scripts/engine/check-r16-mixed-player-dpi150-input-window.py',
          'docs/design/R16-MEASUREMENT-CONTRACT.json']:
    hashes[str(Path(p).resolve())] = sha(p)
base = ROOT/'artifacts/engine-functional/r16-player-gpu-close'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
before = hardware()
report = dict(identity='r16-player-gpu-close-profile/1', status='RUNNING', hashes=hashes,
    nativeBuild=str(binding_path), hardwareBefore=before, cases=[], failures=[], skips=[],
    qualification='NOT_RUN', formalAdmission=False, formalProgress='33/48',
    scope='Ordinary explicit-close main-pass timestamp export and exact CPU/present association; no compositor, scanout, Studio GPU or full R16 qualification.')
(out/'preactor.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
for dpi in [1, 2]:
    for repetition in range(3):
        for observed in [False, True]:
            case = dict(id=f'dpi-{dpi}-rep-{repetition}-observed-{observed}', dpi=dpi,
                        repetition=repetition, observed=observed, status='FAIL')
            folder = out/case['id']
            folder.mkdir()
            case['destination'] = str(folder)
            report['cases'].append(case)
            try:
                env = os.environ.copy()
                env.pop('AI_GAME_PLAYER_OBSERVE_UI_WORK', None)
                command = [sys.executable, '-X', 'utf8', wrapper, helpers[dpi], str(binary), str(package), str(folder), 'on' if observed else 'off']
                process = subprocess.run(command, cwd=ROOT, env=env, capture_output=True, text=True,
                    encoding='utf8', timeout=90, creationflags=subprocess.CREATE_NO_WINDOW)
                (folder/'process.json').write_text(json.dumps(dict(command=command, exit=process.returncode,
                    stdout=process.stdout, stderr=process.stderr, profileFrames=3600 if observed else None,
                    uiObservation=env.get('AI_GAME_PLAYER_OBSERVE_UI_WORK')), indent=2)+'\n', encoding='utf8')
                raw = read(folder/'result.json')
                assert process.returncode == 0 and raw['status'] == 'PASS' and not raw['failures'], 'ORIGINAL_JOURNEY_FAILED'
                assert raw['dpi'] == dpi and len(raw['actions']) == 20
                measured = audit(raw, observed, read(package)['project']['id'])
                case.update(status='PASS', pid=raw['pid'], birth=raw['birthFileTime100ns'],
                    actions=len(raw['actions']), p95UpperBoundMs=raw['p95UpperBoundMs'], gpuAudit=measured)
            except Exception:
                case['error'] = traceback.format_exc()
                report['failures'].append(case['id'])
            print(json.dumps(case), flush=True)
            (out/'progress.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
report['hardwareAfter'] = hardware()
report['changedInputs'] = [p for p, h in hashes.items() if sha(p) != h]
report['artifactHashes'] = {str(p):sha(p) for p in out.rglob('*') if p.is_file()}
report['status'] = 'PASS_SCOPED_COLLECTION' if not report['failures'] and not report['changedInputs'] and report['hardwareAfter'] == before else 'FAIL'
(out/'result.json').write_text(json.dumps(report, indent=2)+'\n', encoding='utf8')
print(json.dumps(dict(path=str(out/'result.json'), status=report['status'])), flush=True)
sys.exit(report['status'] != 'PASS_SCOPED_COLLECTION')
