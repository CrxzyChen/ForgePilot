"""Bind each ordinary host/services candidate to sources and a preserved baseline."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import sys

root = Path(__file__).resolve().parents[2]
base = Path(tempfile.mkdtemp(prefix='host-services-verification-', dir=root/'artifacts/engine-product/N08'))
after = base/'after'
after.mkdir()
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8'))
write = lambda p, v: Path(p).write_text(json.dumps(v, indent=2), encoding='utf-8')
previous = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root/'artifacts/engine-product/N08/native-presentation-coalescing-9fz99pk2/after'
assert previous.is_relative_to(root/'artifacts/engine-product/N08')
prior = read(previous/'build-binding.json')
assert sha(prior['executable']) == prior['executableSha256']
paths = [root/p for p in subprocess.check_output(['rg', '--files', 'crates', 'third-party'], cwd=root, text=True, encoding='utf-8').splitlines()
         if Path(p).suffix in {'.rs', '.wgsl', '.toml', '.lock'}]
paths += [root/'Cargo.toml', root/'Cargo.lock', Path(__file__).resolve(),
          root/'docs/development/contracts/N08-HOST-SERVICE-BOUNDARY.json',
          root/'docs/development/contracts/N08-SAVE-PHASE-OBSERVATION.json',
          root/'docs/development/contracts/N08-SAVE-BORROWED-ENCODING.json',
          root/'docs/development/contracts/N08-HOST-ASYNC-SAVE.json',
          root/'docs/development/contracts/N08-HOST-ASYNC-SAVE-WAIT.json',
          root/'docs/development/contracts/N08-NATIVE-HOST-OBSERVATION.json',
          root/'docs/development/contracts/N08-FRAME-PROFILE-RETIREMENT.json',
          root/'docs/development/contracts/N08-GPU-CAPACITY-PROBE-REPAIR.json',
          root/'docs/development/contracts/N08-RENDER-RESOURCE-SERVICES.json',
          root/'docs/development/contracts/N08-PLATFORM-BACKENDS.json',
          root/'docs/development/contracts/N08-PREVIEW-TERMINAL-ORDER.json',
          root/'docs/development/contracts/N08-POSE-INPUT-ADMISSION-TRACE.json',
          root/'docs/development/contracts/N08-TICK-PREPARATION-BOUNDARIES.json',
          root/'docs/development/contracts/N08-CONSUMER-PRESENTATION-ORDER.json',
          root/'docs/development/contracts/N08-TRACE-OUTPUT-BOUNDARY.json',
          root/'docs/development/contracts/N08-TRACE-OUTPUT-ASYNC.json',
          root/'docs/development/contracts/N08-DETACHED-POSE-PREPARATION.json',
          root/'docs/development/contracts/N08-SIMULATION-OWNER-SCHEDULE.json',
          root/'docs/development/contracts/N08-BACKGROUND-PRESENTATION-PREPARATION.json',
          root/'docs/development/contracts/N08-INDEPENDENT-DISPLAY-SCHEDULE.json',
          root/'docs/development/contracts/N08-INDEPENDENT-AUDIO-CONTROL.json',
          root/'docs/development/contracts/N08-DISPLAY-READY-BOUNDARY.json',
          root/'docs/development/contracts/N08-INTERACTIVE-POSE-INVALIDATION.json',
          root/'docs/development/contracts/N08-RENDER-OWNER.json',
          root/'docs/development/contracts/N08-GAME-HOST-EVENT-LOOP.json',
          root/'docs/development/contracts/N08-ASYNC-RENDER-STARTUP.json',
          root/'docs/development/contracts/N08-RENDER-PUBLICATION-TIMELINE.json',
          root/'docs/development/contracts/N08-GPU-SUBMIT-ATTRIBUTION.json',
          root/'docs/development/contracts/N08-TRANSIENT-RENDER-ATTACHMENTS.json',
          root/'docs/development/contracts/N08-LATE-SURFACE-ACQUIRE.json',
          root/'docs/development/contracts/N08-DISPLAY-BUSY-RETRY.json',
          root/'docs/development/contracts/N08-DIRECT-VISUAL-DELIVERY.json',
          root/'docs/development/contracts/N08-DIRECT-CAPTURE-RETIREMENT.json',
          root/'docs/development/contracts/N08-SERVICE-AUTONOMY.json',
          root/'docs/development/contracts/N08-DIRECT-AUDIO-OWNER.json',
          root/'docs/development/contracts/N08-AUDIO-REPLACEMENT-PLAYBACK-FENCE.json',
          root/'docs/development/contracts/N08-DISPLAY-PROJECTION-OWNER.json',
          root/'docs/development/contracts/N08-BACKGROUND-REPLACEMENT-PREPARATION.json',
          root/'docs/development/contracts/N08-REPLACEMENT-SCHEDULE-WAIT.json',
          root/'docs/architecture/0032-asynchronous-game-host-services.md',
          root/'studio/contracts/native-game-host.ts',
          root/'studio/runtime-host/adapters/native-game-host-client.ts',
          root/'studio/workspace/native-preview-observation.ts',
          root/'studio/workspace/native-preview-service.ts',
          root/'studio/workspace/studio-command-registry.ts',
          root/'docs/architecture/0031-host-services-platform-boundaries.md']
hashes = {str(p): sha(p) for p in paths}
command = ['cargo', 'build', '--locked', '--release', '-p', 'ai-game-player', '--bin', 'ai-game-player']
write(after/'build-start.json', dict(command=command, hashes=hashes, previous=str(previous)))
print(json.dumps(dict(base=str(base), status='BUILDING')), flush=True)
with (after/'build.log').open('xb') as log:
    result = subprocess.run(command, cwd=root, stdout=log, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
assert result.returncode == 0, 'BUILD_FAILED'
for path, expected in hashes.items():
    assert sha(path) == expected, path
    target = after/'sources'/Path(path).relative_to(root)
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(path, target)
binary = after/'ai-game-player.exe'
shutil.copyfile(root/'target/release/ai-game-player.exe', binary)
write(after/'build-binding.json', dict(executable=str(binary), executableSha256=sha(binary), sourceHashes=hashes, protectedHashes={}))
shutil.copyfile(previous/'baseline.json', after/'baseline.json')
hardware = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', "import {referenceMachine} from './scripts/engine/reference-machine.ts'; console.log(JSON.stringify(referenceMachine()));"], cwd=root, encoding='utf-8', creationflags=subprocess.CREATE_NO_WINDOW))
assert hardware['id'] == read(previous/'hardware.json')['id'], 'REFERENCE_HARDWARE_CHANGED'
write(after/'hardware.json', hardware)
write(base/'baseline.json', dict(previous=str(previous), previousBinarySha256=prior['executableSha256'],
      failureBaseline='artifacts/engine-product/N08/host-services-baseline-b8ddlmyd/baseline.json'))
print(json.dumps(dict(status='BUILT_NOT_RUN', after=str(after))))
