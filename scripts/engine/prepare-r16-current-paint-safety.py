"""Bind the unchanged native paint-failure cases to current private hosts."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import tempfile

ROOT = Path(__file__).resolve().parents[2]


def read(p):
    return json.loads(Path(p).read_text(encoding='utf-8'))


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def write(p, value):
    Path(p).write_text(json.dumps(value, indent=2) + '\n', encoding='utf-8')


release_path = ROOT / 'artifacts/engine-functional/r18-controller-field-schema/admission-1xkiniva/reviewed-build-binding.json'
release = read(release_path)
assert release['status'] == 'PASS_CURRENT_PRIVATE_RELEASE_BUILD_ONLY'
bindings = {str(release_path): sha(release_path)}
for field in ['sourceHashes', 'protectedHashes']:
    for p, h in release[field].items():
        assert sha(p) == h, p
        bindings[p] = h
review = release['currentSourceApplicability']
for field in ['originalBuild', 'testBefore', 'testAfter', 'cfgModule', 'testExecution']:
    row = review[field]
    assert sha(row['path']) == row['sha256']
    bindings[row['path']] = row['sha256']
for row in review['productionDepInfo']:
    assert sha(row['path']) == row['sha256']
    bindings[row['path']] = row['sha256']
ui_baseline = ROOT / 'artifacts/engine-functional/R16/ui-session-v2/run-M8H8YY/result.json'
ui = read(ui_baseline)
bindings[str(ui_baseline)] = sha(ui_baseline)
for p, h in ui['hashes'].items():
    if p.replace('\\', '/').startswith('crates/ui/'):
        assert sha(p) == h, p
        bindings[str((ROOT / p).resolve())] = h
previous_path = ROOT / 'artifacts/engine-functional/r16-mixed-ui-capacity/prepared-a7Nud3/prepared.json'
previous = read(previous_path)
bindings[str(previous_path)] = sha(previous_path)
base = ROOT / 'artifacts/engine-functional/r16-current-paint-safety'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=base))
binary_dir = out / 'bin'
binary_dir.mkdir()
binaries = {}
for name in ['game-runtime', 'ai-game-player', 'ui-runtime-v2', 'studio-host-clock', 'kernelctl']:
    if name in ['game-runtime', 'ai-game-player']:
        item = next(x for x in release['executables'] if x['name'] == name)
        source, expected = Path(item['path']), item['sha256']
    else:
        source = Path(previous['applicationRoot']) / 'target/debug' / (name + '.exe')
        expected = previous['hashes'][str(source)]
    assert sha(source) == expected
    if name == 'ui-runtime-v2':
        assert expected == ui['cases'][0]['details']['processBinary']['sha256']
    destination = binary_dir / (name + '.exe')
    shutil.copyfile(source, destination)
    assert sha(destination) == expected
    bindings[str(source)] = expected
    bindings[str(destination)] = expected
    binaries[str(destination)] = expected
binding_path = out / 'host-binding.json'
write(binding_path, {'identity': 'r16-current-paint-host/1', 'status': 'PASS_EXACT_HOST_BINDINGS',
                    'release': str(release_path), 'hashes': bindings, 'binaries': binaries,
                    'qualification': 'NOT_RUN', 'formalAdmission': False,
                    'scope': 'Current Release runtime/Player and unchanged original UI/clock helpers. Binary/source admission only; no whole Rust regression or full Release Studio claim.'})
original = ROOT / 'scripts/engine/check-r16-ui2-paint-reuse-safety.ts'
code = original.read_bytes().decode('utf-8')
patches = []


def patch(before, after, count=1):
    global code
    assert code.count(before) == count, before
    positions = [m.start() for m in re.finditer(re.escape(before), code)]
    code = code.replace(before, after)
    patches.append({'before': before, 'after': after, 'count': count, 'positions': positions})


patch('import { verifiedRustRegression } from "../r10/architecture-rust-regression.ts";', '')
patch('const rust = verifiedRustRegression();', f'''const bindingPath = {json.dumps(str(binding_path))};
const binding = JSON.parse(readFileSync(bindingPath,'utf8'));
assert.equal(binding.status,'PASS_EXACT_HOST_BINDINGS');
for(const [p,h] of Object.entries(binding.hashes))assert.equal(hashFile(p),h,p);
const rust = {{report:bindingPath,binaries:binding.binaries,hashes:Object.fromEntries(Object.entries(binding.hashes).map(([p,h])=>[p.startsWith(process.cwd())?p.slice(process.cwd().length+1).replaceAll('\\\\','/'):p,h]))}};''')
for name in ['game-runtime', 'ai-game-player', 'ui-runtime-v2', 'kernelctl']:
    for quote in ["'", '"']:
        old = quote + 'target/debug/' + name + '.exe' + quote
        if old in code:
            patch(old, json.dumps(str(binary_dir / (name + '.exe'))), code.count(old))
old_output = 'artifacts/engine-functional/r16-ui2-paint-reuse-safety'
patch(old_output, 'artifacts/engine-functional/r16-current-paint-safety/collection', code.count(old_output))
patch('"ui2-paint-reuse-safety",', '"current-ui2-paint-reuse-safety",')
patch('  [...hashes],', '  [...hashes, process.argv[1]!, bindingPath, ...Object.keys(binding.hashes)],')
# Resolve only executable imports; generated template contents retain their original source.
for match in list(re.finditer(r'from ([\'\"])(\.[^\'\"]+)\1;', code)):
    before = match.group(0)
    patch(before, 'from ' + json.dumps((original.parent / match.group(2)).resolve().as_uri()) + ';')
reversed_code = code
for edit in reversed(patches):
    for index in reversed(range(len(edit['positions']))):
        offset = edit['positions'][index] + index * (len(edit['after']) - len(edit['before']))
        assert reversed_code[offset:offset+len(edit['after'])] == edit['after'], 'Undo span'
        reversed_code = reversed_code[:offset] + edit['before'] + reversed_code[offset+len(edit['after']):]
assert reversed_code == original.read_bytes().decode('utf-8'), 'Byte-exact patch undo'
collector = out / 'collector.ts'
collector.write_text(code, encoding='utf-8', newline='')
write(out / 'method.json', {'identity': 'r16-current-paint-safety/1', 'status': 'FROZEN_BEFORE_EXECUTION',
                           'original': str(original), 'originalSha256': sha(original),
                           'collector': str(collector), 'collectorSha256': sha(collector),
                           'hostBinding': str(binding_path), 'hostBindingSha256': sha(binding_path),
                           'patches': patches, 'scope': 'Original wrapper and3native IPC/renderer failure assertions retained. Only current-host admission, exact private executable paths, output and imports change.',
                           'originalCases': ['P86-02-C1', 'P86-02-C2', 'P91-01-C3'],
                           'qualification': 'NOT_RUN', 'formalAdmission': False})
print(json.dumps({'collector': str(collector), 'method': str(out / 'method.json')}))
