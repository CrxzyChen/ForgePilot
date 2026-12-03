"""Freeze one alternative-adapter diagnostic using the original failing binary and bytes."""
import copy
import hashlib
import json
from pathlib import Path
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-morph-gpu-isolation'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))
original = ROOT / 'artifacts/engine-functional/r16-original-player-animation-modes-tests/prepared-ff1493rz'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


def write(p, value):
    with Path(p).open('x', encoding='utf8') as stream: json.dump(value, stream, indent=2)


old = read(original / 'contract.json'); binding = read(old['testBuildBinding']); inputs = {}; aliases = []
assert binding['sha256'] == 'b32fb874ac2cf4d5ce73b657d919c610a3015242ac16c2a5745a370bc08d3c74'
assert old['testExecutable'] == binding['snapshot'] and digest(binding['snapshot']) == binding['sha256']
main = ROOT / 'crates/player/src/main.rs'
before_main = ROOT / 'artifacts/engine-functional/r16-model-read-diagnostic/fix-9a1hbcbd/main-before.rs'
for p, h in binding['sourceHashes'].items():
    if Path(p).resolve() == main and h == '0abf0a6c45c1eb6bafd5e77fcf7ad2fd7dbfdae74c7641cfd38cc1ceff199172':
        assert digest(before_main) == h
        inputs[str(before_main)] = h; inputs[str(main)] = digest(main)
        aliases.append(dict(source=p, sha256=h, snapshot=str(before_main)))
    else:
        assert digest(p) == h, p
        inputs[p] = h
assert len(aliases) == 1 and len(binding['sourceHashes']) == 1682
for p in [Path(old['testBuildBinding']), Path(binding['snapshot']), original / 'contract.json', original / 'result.json', original / 'case-1.json', original / 'case-1/stdout.txt', original / 'case-1/stderr.txt']:
    inputs[str(p)] = digest(p)
assert read(original / 'case-1.json')['nativeHarnessStatus'] == 'FAIL'
source_root = original / 'case-1/resources'; resources = out / 'resources'; resources.mkdir()
copies = []
files = [p for p in source_root.rglob('*') if p.is_file()]
files += [original / 'case-1' / name for name in ['rest.png', 'morph-motion.png', 'expression-blink.png', 'expression-smile.png', 'expression-jaw-open.png']]
for p in files:
    target = resources / p.relative_to(source_root) if p.is_relative_to(source_root) else out / p.name
    assert target.is_relative_to(out)
    target.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(p, target)
    h = digest(p); assert digest(target) == h
    inputs[str(p)] = inputs[str(target)] = h; copies.append(dict(source=str(p), copy=str(target), sha256=h))
fixture_source = original / 'case-1/fixture.json'; fixture = read(fixture_source); relocated = copy.deepcopy(fixture)
relocated['root'] = str(resources); write(out / 'fixture.json', relocated)
inputs[str(fixture_source)] = digest(fixture_source); inputs[str(out / 'fixture.json')] = digest(out / 'fixture.json')
driver = Path(r'C:\WINDOWS\System32\DriverStore\FileRepository\iigd_dch.inf_amd64_38e51a298b862feb\igvk64.json')
assert driver.is_file(); inputs[str(driver)] = digest(driver)
for name in ['prepare-r16-morph-gpu-isolation.py', 'run-r16-morph-gpu-isolation.py', 'check-r16-morph-gpu-isolation.py']:
    p = ROOT / 'scripts/engine' / name; inputs[str(p)] = digest(p)
(out / 'temporary').mkdir()
policy = dict(identity='r16-morph-gpu-isolation/1', id='animation_draw::tests::renders_morph',
              executable=binding['snapshot'], executableSha256=binding['sha256'], buildBinding=old['testBuildBinding'],
              explicitPriorSourceAliases=aliases, fixtureSource=str(fixture_source), fixture=str(out / 'fixture.json'), copies=copies,
              inputs=inputs, originalNvidiaReceipt=str(original / 'result.json'), originalNvidiaCase=str(original / 'case-1.json'),
              originalNvidiaOutput=str(original / 'case-1'),
              environment=dict(AIGAME_MORPH_DRAW_FIXTURE=str(out / 'fixture.json'), AIGAME_ANIMATION_PROFILE='1',
                               WGPU_BACKEND='vulkan', VK_DRIVER_FILES=str(driver), TEMP=str(out / 'temporary'), TMP=str(out / 'temporary')),
              removedEnvironment=['VK_ICD_FILENAMES', 'VK_ADD_DRIVER_FILES', 'VK_LOADER_DRIVERS_SELECT', 'VK_LOADER_DRIVERS_DISABLE'],
              originalTolerance=dict(meanAbsoluteChannelError=0.1, fractionOverTwo=0.005), expectedExpressionNames=['expression-blink', 'expression-smile', 'expression-jaw-open'],
              fixtureOracleAndNativeTestBodyUnchanged=True, historicalProjectSdkAdmission=False, formalAdmission=False,
              qualification='DIAGNOSTIC_GPU_VARIABLE_ONLY_NO_DEFAULT_CASE_ADMISSION',
              scope='Same original failing Debugopt3 binary and all17 neutral resource/reference image bytes, root-only private fixture relocation. '
                    'Only owned child Vulkan driver selection changes from original NVIDIA to Intel Iris Xe. Main source epoch explicitly archived; '
                    'no current-source/default-adapter/formal/StudioGPU/RSS/Release qualification and no oracle/tolerance/budget change.')
write(out / 'contract.json', policy)
print(json.dumps(dict(root=str(out), contract=str(out / 'contract.json'), independentByteIdenticalCopies=len(copies), explicitPriorSourceAliases=1)))
