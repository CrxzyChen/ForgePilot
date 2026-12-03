"""Freeze one full original SDK window on the freshly built private Player."""
import hashlib, json, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
PARENT = ROOT / 'artifacts/engine-functional/r16-player-audio-cursor-numeric100/prepared-n62_se_b'
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def write(p, value):
    Path(p).write_bytes((json.dumps(value, indent=2)+'\n').encode('utf8'))

binding_path = BASE / 'build-binding.json'
binding = read(binding_path)
assert binding['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
assert sha(binding['executable']) == binding['executableSha256']
for p, h in binding['sourceHashes'].items():
    assert sha(p) == h, p
out = BASE / 'sdk-window-v2'
assert not out.exists(), 'ONE_SHOT_ALREADY_PREPARED'
out.mkdir()
previous = read(PARENT / 'contract.json')
python_edits = [["    assert binary == ROOT / 'target/release/ai-game-player.exe'",
    "    binding = json.loads(Path("+repr(str(binding_path))+").read_text(encoding='utf8'))\n    assert binding['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'\n    assert binary == Path(binding['executable']).resolve()\n    assert digest(binary) == binding['executableSha256']"]]
ts_edits = [["from '../../../../scripts/engine/evidence.ts'", "from '../../../../../scripts/engine/evidence.ts'"], ["  assert.equal(resolve(binary), resolve('target/release/ai-game-player.exe'));",
    "  const binding = JSON.parse(readFileSync("+json.dumps(str(binding_path))+", 'utf8'));\n  assert.equal(binding.status, 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY');\n  assert.equal(resolve(binary), resolve(binding.executable));\n  assert.equal(hashFile(binary), binding.executableSha256);"],
    [json.dumps(str(PARENT))[1:-1], json.dumps(str(out))[1:-1]]]
for name, edits in [('owned-audio-startup.py', python_edits), ('owned-audio-startup.ts', ts_edits)]:
    text = (PARENT / name).read_text(encoding='utf8')
    for before, after in edits:
        assert text.count(before) == 1, before
        text = text.replace(before, after)
    if name.endswith('.py'):
        compile(text, str(out / name), 'exec')
    (out / name).write_bytes(text.encode('utf8'))
text = (PARENT / 'collector.ts').read_text(encoding='utf8')
patches = []

def patch(before, after):
    global text
    count = text.count(before)
    assert count > 0, before
    text = text.replace(before, after)
    patches.append(dict(before=before, after=after, count=count))

patch(json.dumps(str(PARENT))[1:-1], json.dumps(str(out))[1:-1])
patch("from '../../../../", "from '../../../../../")
patch("const base = 'artifacts/engine-functional/r16-player-audio-cursor-numeric100';", "const base = 'artifacts/engine-functional/r16-current-release-sdk-window';")
patch("'player-audio-cursor-numeric100',", "'current-release-sdk-window',")
patch('ACTUAL96DPI_AUDIO_CURSOR_OPTION_OFF_ON_ORIGINAL600_FRAME_NUMERIC_ONLY', 'CURRENT_SOURCE_PRIVATE_RELEASE_ONE_ORIGINAL_SDK_WINDOW_NOT_FULL_QUALIFICATION')
patch('[0, 1, 2].flatMap', '[0].flatMap')
patch('[false, true].map', '[true].map')
patch('current100-full600-frame-audio-cursor-', 'current-source-Release-full-original-sdk-window-')
patch("const binary = resolve('target/release/ai-game-player.exe');", 'const binary = resolve(receipt.executable);')
marker = "assert.equal(compiled.payload.runtime.native.version, 'native-player/15');"
proof = """const projectSelection = JSON.parse(readFileSync(join(fixture.root, 'scripts/runtime.json'), 'utf8'));
const installedManifest = JSON.parse(readFileSync(join(fixture.root, 'project.aigame.json'), 'utf8'));
const installedGameSdk = installedManifest.templates.find((t: {id:string;version:string}) => t.id === 'core:game-sdk');
assert.equal(projectSelection.version, 'game-project/10');
assert.equal(installedGameSdk.version, '2.0.0-preview.10');
save('actual-installed-sdk-contract', {projectVersion:projectSelection.version,installedGameSdk:installedGameSdk.version,nativeProtocol:compiled.payload.runtime.native.version});"""
patch(marker, marker+'\n'+proof)
start, end = text.index('const receipt = JSON.parse'), text.index('const base = ')
old_guard = text[start:end]
new_guard = """const receipt = JSON.parse(readFileSync(buildPath, 'utf8'));
assert.equal(receipt.status, 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY');
const policy = JSON.parse(readFileSync(POLICY_PATH, 'utf8'));
assert.equal(policy.status, 'FROZEN_BEFORE_FIRST_NATIVE_ACTOR');
const bound = { ...receipt.sourceHashes, [receipt.executable]:receipt.executableSha256, [buildPath]:hashFile(buildPath) } as Record<string,string>;
for(const[p,h]of Object.entries(bound))assert.equal(hashFile(p),h,p);
for(const[p,h]of Object.entries(policy.inputs))assert.equal(hashFile(p),h,p);
""".replace('POLICY_PATH', json.dumps(str(out / 'contract.json')))
patch(old_guard, new_guard)
(out / 'collector.ts').write_bytes(text.encode('utf8'))
write(out / 'method.json', dict(identity='r16-current-source-release-sdk-window-method/1',
    previousCollector=str(PARENT / 'collector.ts'), previousCollectorSha256=sha(PARENT / 'collector.ts'),
    generatedCollector=str(out / 'collector.ts'), generatedSha256=sha(out / 'collector.ts'), patches=patches,
    pythonHelperOriginal=str(PARENT / 'owned-audio-startup.py'), pythonHelperEdits=python_edits,
    tsHelperOriginal=str(PARENT / 'owned-audio-startup.ts'), tsHelperEdits=ts_edits))
inputs = dict(binding['sourceHashes'])
for p in [binding_path, Path(binding['executable']), Path(__file__), PARENT / 'collector.ts',
          PARENT / 'owned-audio-startup.py', PARENT / 'owned-audio-startup.ts',
          out / 'collector.ts', out / 'owned-audio-startup.py', out / 'owned-audio-startup.ts', out / 'method.json']:
    inputs[str(p)] = sha(p)
spec = dict(previous)
spec.update(identity='r16-current-source-release-sdk-window/1', out=str(out), build=str(binding_path),
    method=str(out / 'method.json'), inputs=inputs, sourceAliases=[], work=previous['work'] | dict(nativeWindows=1,pairs=0),
    selection='One enabled original SDK window. UI work absent; audio cursor/frame/input instrumentation present. This is current-source runtime admission, not a recorder off/on comparison.',
    failurePolicy='One shot and one Native window. Preserve any original failure; no retry or favorable-window substitution.',
    originalAssertions='All original1320sampled-frame/600selected-frame, five OS brackets,32start/32stop/live-set, source Tick/CPU/RSS/GPU budget and terminal Native identity assertions retained.',
    preservedPreparationFailure=str(BASE / 'sdk-window/preparation-admission-failure.json'), currentReleaseBinding=str(binding_path), originalCursorAudit=previous['originalCursorAudit'],
    scope='One original1320sampled-frame/600selected-window/32voice/4clip current-source ordinary Release Player at actual96DPI, using actual installed GameSDK2.0.0-preview.10 and project10. Selected UI work absent/audio cursor and frame/input instrumentation present. Not off/on comparison,allDPI/three-repetition performance,full visual or formal R16 admission.',
    productChanged=False, qualification='NOT_RUN', formalAdmission=False)
spec['limits'] = spec['scope']
write(out / 'contract.json', spec)
print(json.dumps(dict(root=str(out), status=spec['status'], sourceBindings=len(inputs), windows=1, currentSourceAliases=0)))
