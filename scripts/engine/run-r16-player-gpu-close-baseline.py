"""Current ordinary explicit-close baseline with exact native build admission."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
BINDING = ROOT / 'artifacts/engine-functional/r16-current-public-audio/prepared-Ak33UA/build-binding.json'
ORIGINAL = ROOT / 'artifacts/engine-functional/R16/player-input-latency/run-eRylwR/result.json'
PROFILE = ROOT / 'docs/testing/R16-PLAYER-GPU-CLOSE-PROFILE-v1.json'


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


binding, original, profile = read(BINDING), read(ORIGINAL), read(PROFILE)
assert binding['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
binary = Path(binding['executable'])
assert sha(binary) == binding['executableSha256']
depfile = Path(binding['cargoOutputExecutable']).with_suffix('.d')
dependency_text = depfile.read_text(encoding='utf8')
prefix = str(Path(binding['cargoOutputExecutable'])) + ': '
assert dependency_text.startswith(prefix)
# All paths in this frozen Windows depfile have no spaces; reject a different
# format rather than interpreting an incomplete compile dependency list.
dependencies = [Path(p).resolve() for p in dependency_text[len(prefix):].strip().split(' ')]
assert dependencies and all(p.is_file() for p in dependencies)
known = {Path(p).resolve(): h for p, h in binding['sourceHashes'].items()}
allowed = ROOT / 'studio/contracts/commands/changesets.ts'
assert allowed.resolve() not in dependencies
drift = []
hashes = {}
for p, old in known.items():
    current = sha(p)
    if current != old:
        assert p == allowed.resolve(), p
        drift.append(dict(path=str(p), recorded=old, current=current,
                          reason='Studio changeset authoring contract; absent from the actual native Cargo depfile. No general TypeScript exemption.'))
    hashes[str(p)] = current
assert len(drift) == 1
extra = [p for p in dependencies if p not in known]
expected_extra = [ROOT / p for p in ['third-party/ai-game-sans-sc/AIGameSansSC.ttf',
    'third-party/noto-sans-sc/NotoSansSC.ttf', 'third-party/noto-sans-sc/OFL.txt']]
assert set(extra) == {p.resolve() for p in expected_extra}
embedded, executable_bytes = [], binary.read_bytes()
for p in extra:
    content = p.read_bytes()
    offset = executable_bytes.find(content)
    assert offset >= 0 and content, p
    embedded.append(dict(path=str(p), sha256=sha(p), bytes=len(content), exactBinaryOffset=offset))
    hashes[str(p)] = sha(p)
del executable_bytes
package = Path(next(p for p in original['hashes'] if p.endswith('input-latency.player.json')))
fixture = {str(Path(p).resolve()): h for p, h in original['hashes'].items() if Path(p).resolve().is_relative_to(package.parent.resolve())}
assert set(fixture) == {str(p.resolve()) for p in package.parent.rglob('*') if p.is_file()}
for p, h in fixture.items():
    assert sha(p) == h, p
hashes.update(fixture)
helper = 'scripts/engine/measure-r16-player-input-latency.py'
wrapper = 'scripts/engine/measure-r16-player-frame-observation.py'
historical = read(ROOT / profile['historicalEvidence'])
for p in [helper, wrapper]:
    expected = next(h for key, h in historical['hashes'].items() if Path(key).resolve() == (ROOT / p).resolve())
    assert sha(ROOT / p) == expected, p
for p in [BINDING, ORIGINAL, PROFILE, depfile, binary, ROOT / profile['policy'], ROOT / helper, ROOT / wrapper, Path(__file__), Path(sys.executable)]:
    hashes[str(p.resolve())] = sha(p)
base = ROOT / 'artifacts/engine-functional/r16-player-gpu-close-baseline'
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base))
folder = out / 'journey'
folder.mkdir()
snapshots = {}
for name in ['main.rs', 'window_gpu_profile.rs', 'complete_frame_profile.rs']:
    source = ROOT / 'crates/player/src' / name
    snapshot = out / name
    shutil.copyfile(source, snapshot)
    snapshots[str(source)] = dict(path=str(snapshot), sha256=sha(snapshot))
before = hardware()
command = [sys.executable, '-X', 'utf8', wrapper, helper, str(binary), str(package), str(folder), 'on']
report = dict(identity=profile['identity'], status='RUNNING', command=command, hashes=hashes,
              nativeBuild=str(BINDING), depfile=str(depfile), nativeDependencyCount=len(dependencies),
              scopedBuildDrift=drift, exactEmbeddedInputs=embedded, sourceSnapshots=snapshots,
              hardwareBefore=before, fixtureFiles=len(fixture), qualification='NOT_RUN', formalAdmission=False)
(out / 'preactor.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf8')
try:
    env = os.environ.copy()
    env.pop('AI_GAME_PLAYER_OBSERVE_UI_WORK', None)
    process = subprocess.run(command, cwd=ROOT, env=env, capture_output=True, text=True,
                             encoding='utf8', timeout=90, creationflags=subprocess.CREATE_NO_WINDOW)
    (out / 'process.json').write_text(json.dumps(dict(command=command, exitCode=process.returncode,
        stdout=process.stdout, stderr=process.stderr), indent=2) + '\n', encoding='utf8')
    raw = read(folder / 'result.json')
    report['originalJourney'] = dict(status=raw['status'], exitCode=process.returncode,
        failures=raw['failures'], actions=len(raw['actions']), dpi=raw.get('dpi'), clientPhysical=raw.get('clientPhysical'))
    assert process.returncode == 0 and raw['status'] == 'PASS' and len(raw['actions']) == 20, report['originalJourney']
    ended = [r for r in raw['trace'] if r['stage'] == 'window-loop-ended']
    assert len(ended) == 1
    cpu = ended[0]['details']['completeFrameTimings']
    assert cpu['status'] == 'MEASURED' and 0 < cpu['completedPresentations'] < 3600 and cpu['pendingCallbacks'] == 0
    assert 'gpuFrameTimings' not in ended[0]['details']
    report.update(status='BASELINE_CONFIRMED_GPU_EXPORT_MISSING', functional='PASS_ORIGINAL_JOURNEY_SCOPED',
        gpuExport='FAIL_MISSING', cpuPresentations=cpu['completedPresentations'],
        missing='No GPU timestamp report or explicit GPU/CPU/presentation identity on ordinary explicit close.',
        closeMs=raw['close']['close']['completedMs'])
except Exception:
    report.update(status='BASELINE_COLLECTION_FAILED', error=traceback.format_exc())
report['hardwareAfter'] = hardware()
report['changedInputs'] = [p for p, h in hashes.items() if sha(p) != h]
if report['hardwareAfter'] != before or report['changedInputs']:
    report['status'] = 'BASELINE_IDENTITY_CHANGED'
report['artifactHashes'] = {str(p): sha(p) for p in out.rglob('*') if p.is_file()}
(out / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(result=str(out / 'result.json'), status=report['status'], gpuExport=report.get('gpuExport'),
                     qualification='NOT_RUN', formalProgress='33/48')))
sys.exit(0 if report['status'] == 'BASELINE_CONFIRMED_GPU_EXPORT_MISSING' else 1)
