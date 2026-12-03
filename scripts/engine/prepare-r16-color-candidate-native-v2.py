"""Freeze original test bodies compiled against the private unadopted color candidate."""
import copy
import hashlib
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-color-candidate-native'; BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()

def write(p, value):
    with Path(p).open('x', encoding='utf8') as stream: json.dump(value, stream, indent=2)

candidate = ROOT / 'artifacts/engine-functional/r16-color-compact/prepared-mu5tu7cp'
old = read(candidate / 'capture-contract.json'); image = read(candidate / 'audit-result.json')
assert image['preferredLowerMemoryVariant'] == 'source16-target16' and all(r['originalNumericPredicatePassCount'] == 10 for r in image['variantSummaries'])
inputs = {**old['inputs'], str(candidate / 'capture-contract.json'): digest(candidate / 'capture-contract.json'), str(candidate / 'audit-result.json'): digest(candidate / 'audit-result.json')}
for p, h in inputs.items(): assert digest(p) == h, p
assert old['currentProductSourceInputCount'] == 1682 and old['productSourceChanged'] is False
for name in ['prepare-r16-color-candidate-native-v2.py', 'run-r16-color-candidate-native.py', 'check-r16-color-candidate-native.py']:
    p = ROOT / 'scripts/engine' / name; inputs[str(p)] = digest(p)
rustc = subprocess.run(['rustup', 'which', 'rustc'], cwd=ROOT, capture_output=True, text=True, encoding='utf8', check=True).stdout.strip(); inputs[rustc] = digest(rustc)
private_copies=[]
old_workspace=Path(old['main']).parents[3];new_workspace=out/'diagnostic-workspace'
for p in old_workspace.rglob('*'):
    if not p.is_file():continue
    target=new_workspace/p.relative_to(old_workspace);target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,target)
    h=digest(p);assert digest(target)==h;inputs[str(p)]=inputs[str(target)]=h
    private_copies.append(dict(source=str(p),copy=str(target),sha256=h))
for source in (ROOT/'crates/player/src').rglob('*.rs'):
    copied=new_workspace/source.relative_to(ROOT)
    for relative in re.findall(r'include_(?:str|bytes)!\(\s*"([^"]+)"',source.read_text(encoding='utf8')):
        original=(source.parent/relative).resolve();target=(copied.parent/relative).resolve()
        assert original.is_relative_to(ROOT) and target.is_relative_to(new_workspace)
        if target.exists():continue
        assert original.is_file(),str(original);target.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(original,target)
        h=digest(original);assert digest(target)==h;inputs[str(original)]=inputs[str(target)]=h
        private_copies.append(dict(source=str(original),copy=str(target),sha256=h))
old['main']=str(new_workspace/'crates/player/src/main.rs')
compile_environment={'CARGO_MANIFEST_DIR':str(ROOT/'crates/player')}
failure=ROOT/'artifacts/engine-functional/r16-color-candidate-native/prepared-k2qi0dz7/failure-classification.json';inputs[str(failure)]=digest(failure)
test_sources = {}
workspace = Path(old['main']).parent
for name in ['animation_draw.rs', 'animation_node_residency_test.rs']:
    source = ROOT / 'crates/player/src' / name; copied = workspace / name
    assert source.read_bytes() == copied.read_bytes()
    test_sources[name] = dict(source=str(source), copy=str(copied), sha256=digest(source))
actors = []; copies = []

def neutral_copy(source, target):
    source, target = Path(source), Path(target); target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target); h = digest(source); assert digest(target) == h
    inputs[str(source)] = inputs[str(target)] = h; copies.append(dict(source=str(source), copy=str(target), sha256=h))

for gpu in old['actors']:
    for case in ['morph', 'node']:
        folder = out / (gpu['name'] + '-' + case); folder.mkdir(); (folder / 'temp').mkdir()
        selected = {**gpu['environment'], 'R16_PRIVATE_SOURCE_BITS': '16', 'R16_PRIVATE_TARGET_BITS': '16', 'R16_PRIVATE_FLOAT32': '1',
            'R16_PRIVATE_TRANSFER': '1', 'R16_PRIVATE_TEXTURE_DECODE': 'cpu-float32', 'R16_PRIVATE_COST': '0',
            'AIGAME_ANIMATION_PROFILE': '1', 'WGPU_BACKEND': 'vulkan', 'TEMP': str(folder / 'temp'), 'TMP': str(folder / 'temp')}
        if case == 'morph':
            original = ROOT / 'artifacts/engine-functional/r16-original-player-animation-modes-tests/prepared-ff1493rz/case-1'
            resource_root = original / 'resources'; resources = folder / 'resources'
            for p in resource_root.rglob('*'):
                if p.is_file(): neutral_copy(p, resources / p.relative_to(resource_root))
            for name in ['rest', 'morph-motion', 'expression-blink', 'expression-smile', 'expression-jaw-open']:
                neutral_copy(original / (name + '.png'), folder / (name + '.png'))
            fixture = read(original / 'fixture.json'); fixture['root'] = str(resources); write(folder / 'fixture.json', fixture)
            inputs[str(original / 'fixture.json')] = digest(original / 'fixture.json'); inputs[str(folder / 'fixture.json')] = digest(folder / 'fixture.json')
            selected['AIGAME_MORPH_DRAW_FIXTURE'] = str(folder / 'fixture.json'); identity = 'animation_draw::tests::renders_morph'
        else:
            original = ROOT / 'artifacts/engine-functional/r16-original-player-residency-integrity-tests/prepared-k5w1cv1i'
            source_cases = original / 'case-3/native/cases.json'; cases = read(source_cases); inputs[str(source_cases)] = digest(source_cases)
            relocated = copy.deepcopy(cases)
            for i, item in enumerate(cases):
                resource_root = Path(item['root']); resources = folder / 'resources' / str(i)
                for p in resource_root.rglob('*'):
                    if p.is_file():
                        assert p.relative_to(resource_root).parts[0] in ['models', 'assets', 'animations']; neutral_copy(p, resources / p.relative_to(resource_root))
                relocated[i]['root'] = str(resources)
            native = folder / 'native'; native.mkdir(); write(native / 'cases.json', relocated); inputs[str(native / 'cases.json')] = digest(native / 'cases.json')
            baseline = folder / 'baseline'; baseline.mkdir()
            for name in ['case-0.png', 'case-1.png', 'case-2.png', 'node.json']: neutral_copy(original / 'baseline' / name, baseline / name)
            selected['AIGAME_NODE_RESIDENCY_OUTPUT'] = str(native); selected['AIGAME_NODE_RESIDENCY_BASELINE'] = str(baseline)
            identity = 'animation_node_residency_test::node_residency_pixels_work_and_validation'
        actors.append(dict(gpu=gpu['name'], case=case, id=identity, folder=str(folder), expectedAdapter=gpu['expectedAdapter'], environment=selected))
exe = out / 'private-candidate-test.exe'
command = [rustc, old['main'], '--test', '--edition=2024', '--crate-name', 'private_color_candidate', '-C', 'opt-level=3', '-C', 'debuginfo=0', '-C', 'debug-assertions=yes', '-C', 'overflow-checks=yes', '-A', 'dead_code', '-L', 'dependency=' + str(ROOT / 'target/debug/deps')]
for directory in old['nativeSearchDirectories']: command.extend(['-L', 'native=' + directory])
for name, p in old['externs'].items(): command.extend(['--extern', name + '=' + p])
command.extend(['-o', str(exe)])
policy = dict(identity='r16-private-color-candidate-original-test-plan/1', inputs=inputs, candidateCaptureContract=str(candidate / 'capture-contract.json'),
    candidateImageAudit=str(candidate / 'audit-result.json'), candidateMain=old['main'], privateCandidateCopies=private_copies, compileEnvironment=compile_environment, testSources=test_sources, actors=actors, neutralCopies=copies,
    executable=str(exe), compilerCommand=command, compilerProfile=dict(optLevel=3, debugAssertions=True, overflowChecks=True, debuginfo=0, test=True),
    baselineCurrentProductTestExecutable=old['originalTestExecutable'], originalTestIdentitiesExpected=677, originalIgnoredIdentitiesExpected=112,
    removedEnvironment=old['removedEnvironment'], selectedVariant='source16-target16', originalOraclesTolerancesAndBudgetsChanged=False,
    productSourceChanged=False, productCorrectionAdopted=False, publicProjectSdkAdmission=False, qualification='NOT_RUN', formalAdmission=False,
    scope='Original named test bodies run against an independently compiled private copied renderer candidate. Full bodies/assertions and golden bytes retained. '
        'Not the current product executable or default-source acceptance;no product adoption,SDK/presented-host/StudioGPU/RSS qualification.')
write(out / 'precompile-contract.json', policy)
with (out / 'compiler-stdout.txt').open('xb') as stdout, (out / 'compiler-stderr.txt').open('xb') as stderr:
    child = subprocess.Popen(command, cwd=ROOT, env={**os.environ,**compile_environment}, stdout=stdout, stderr=stderr, creationflags=subprocess.CREATE_NO_WINDOW)
    write(out / 'compiler-started.json', dict(pid=child.pid, command=command)); timed_out = False
    try: code = child.wait(timeout=360)
    except subprocess.TimeoutExpired: timed_out = True; child.kill(); code = child.wait()
write(out / 'compiler-outcome.json', dict(pid=child.pid, exitCode=code, timedOut=timed_out)); assert code == 0 and not timed_out, str(out / 'compiler-stderr.txt')
for name in ['precompile-contract.json', 'compiler-started.json', 'compiler-outcome.json', 'compiler-stdout.txt', 'compiler-stderr.txt']:
    inputs[str(out / name)] = digest(out / name)
policy['inputs'] = inputs; policy['executableSha256'] = digest(exe); inputs[str(exe)] = digest(exe)
write(out / 'contract.json', policy)
print(json.dumps(dict(root=str(out), contract=str(out / 'contract.json'), cases=4, neutralCopies=len(copies))))
