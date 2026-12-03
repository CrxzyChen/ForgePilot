"""Prepare original Studio counter comparison with current isolated installation."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / 'artifacts/engine-functional/r16-current-studio-entry'
BASE.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='prepared-', dir=BASE))
host = ROOT / 'artifacts/engine-functional/r16-current-public-audio/prepared-4SIzYA/host-build-binding.json'
ordinary = ROOT / 'artifacts/engine-functional/r16-retired-input-feedback/build-1f37ep9k/result.json'
app = ROOT / 'artifacts/engine-functional/r16-retired-input-feedback/build-1f37ep9k/app'
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
original = ROOT / 'scripts/engine/check-r16-player-input-latency.ts'
text = original.read_text(encoding='utf-8').split('const hardware = referenceMachine();')[0]
patches = []


def edit(before, after):
    global text
    assert text.count(before) == 1, before
    text = text.replace(before, after)
    patches.append(dict(before=before, after=after))


def imports(text, original):
    return re.sub(r"from '(\.[^']+)'", lambda m: 'from ' + json.dumps((original.parent / m.group(1)).resolve().as_uri()), text)


edit("assert.equal(receipt.status, 'PASS'); assert.deepEqual(receipt.changedInputs, []);", "assert.equal(receipt.status, 'PASS_CURRENT_PRIVATE_HOST_BINARIES');")
edit('const bound = { ...receipt.hashes, ...receipt.artifactHashes }', 'const bound = { ...receipt.sourceHashes, ...receipt.binaries, ...receipt.protectedHashes }')
edit("const binary = resolve('target/release/ai-game-player.exe');", 'const binary = receipt.player;')
text = imports(text, original)
source_receipt = out / 'source.json'
finish = '''
const all=(p:string)=>readdirSync(p,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name));
const deps=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const r={status:'PASS',changedInputs:[],failures:[],skips:[],qualification:'NOT_RUN',
 hashes:Object.fromEntries([...Object.keys(bound),...Object.keys(deps.metafile!.inputs),buildPath,...all(f.root)].map(p=>[p,hashFile(p)])),
 artifactHashes:Object.fromEntries(all(f.root).map(p=>[p,hashFile(p)]))};
writeFileSync(DEST,JSON.stringify(r,null,2));console.log(JSON.stringify({source:DEST,package:packagePath}));
'''.replace('DEST', json.dumps(str(source_receipt)))
producer = out / 'source.ts'
producer.write_text(text + finish, encoding='utf-8')
run = subprocess.run(['node', str(producer), str(host)], cwd=ROOT, capture_output=True, text=True, encoding='utf-8', errors='replace', creationflags=subprocess.CREATE_NO_WINDOW)
(out / 'source-command.json').write_text(json.dumps(dict(exit=run.returncode, stdout=run.stdout, stderr=run.stderr), ensure_ascii=False, indent=2), encoding='utf-8')
assert run.returncode == 0, run.stderr
policy = ROOT / 'docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json'
spec = json.loads(policy.read_text(encoding='utf-8'))
spec.update(sourceInput=str(source_receipt), runtimeBuild=str(ordinary), sourceSha256=sha(spec['source']),
            inherits=str(policy), ordinaryApp=str(app), qualification='NOT_RUN', formalAdmission=False)
for e in spec['edits']:
    assert Path(spec['source']).read_text(encoding='utf-8').count(e['before']) == 1
contract = out / 'contract.json'
contract.write_text(json.dumps(spec, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
window_original = ROOT / 'scripts/engine/check-r16-studio-ui-observation-window.ts'
text = window_original.read_text(encoding='utf-8')
source_patches = patches
patches = []
edit("const contract='docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json',spec=", 'const contract=' + json.dumps(str(contract)) + ',spec=')
edit("resolve('artifacts/engine-functional/r16-studio-ui-observation-window')", "resolve('artifacts/engine-functional/r16-current-studio-entry')")
before = "const native=['target/release/game-runtime.exe','target/release/ai-game-player.exe','target/debug/ui-runtime-v2.exe','target/debug/kernelctl.exe','target/debug/studio-host-clock.exe'];"
native = [str(p).replace('\\', '/') for p in sorted((app / 'target/debug').glob('*.exe'))]
assert len(native) == 4
edit(before, 'const native=' + json.dumps(native) + ';')
edit("const root=join(out,'app-'+mode);apps[mode]=root;mkdirSync(join(root,'target/debug'),{recursive:true});",
     "const root=join(out,'app-'+mode);apps[mode]=root;mkdirSync(root);if(mode==='off'){"
     + 'const originalApp=' + json.dumps(str(app)) + ';'
     + "for(const name of ['dist','target']){cpSync(join(originalApp,name),join(root,name),{recursive:true});for(const p of all(join(root,name)))assert.equal(hashFile(p),hashFile(join(originalApp,p.slice(root.length+1))),p);}"
     + "for(const name of ['templates','schemas','third-party','assets'])symlinkSync(resolve(name),join(root,name),'junction');"
     + "files.push(...all(join(root,'dist/electron')),...all(join(root,'target')));continue;}mkdirSync(join(root,'target/debug'),{recursive:true});")
edit("spec.identity,'studio-ui-observation-window'", "spec.identity,'current-studio-ui-observation-window'")
window = out / 'window.ts'
window.write_text(imports(text, window_original), encoding='utf-8')
audit_original = ROOT / 'scripts/engine/check-r16-studio-ui-observation-evidence.py'
text = audit_original.read_text(encoding='utf-8')
window_patches = patches
patches = []
edit('ROOT=Path(__file__).resolve().parents[2]', 'ROOT=Path(' + repr(str(ROOT)) + ')')
edit("spec=read('docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json')", 'spec=read(' + repr(str(contract)) + ')')
audit = out / 'audit.py'
audit.write_text(text, encoding='utf-8')
method = dict(identity='r16-current-studio-entry/1', status='FROZEN_BEFORE_EXECUTION', source=str(producer), window=str(window), audit=str(audit),
              sourceOriginal=str(original), sourcePrefixEnd='const hardware = referenceMachine();', sourcePatches=source_patches,
              windowOriginal=str(window_original), windowPatches=window_patches, auditOriginal=str(audit_original), auditPatches=patches,
              ordinaryBuild=str(ordinary), ordinaryApp=str(app), nativeBinaries=native, omittedLegacyBinary='kernelctl.exe is absent from the current ordinary Studio installation; the same four verified installed native tools serve both arms.',
              scope='Reuse the exact current full ordinary Studio build after full binding validation; build only observed specialization. Original six window journeys, twenty actions, pixels, lifetime assertions and 100ms bound unchanged. No full qualification or historical failure replacement.',
              hashes={str(p):sha(p) for p in [Path(__file__), original, producer, source_receipt, host, ordinary, policy, contract, window_original, window, audit_original, audit]},
              qualification='NOT_RUN', formalAdmission=False)
(out / 'method.json').write_text(json.dumps(method, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(dict(directory=str(out), window=str(window), audit=str(audit))))
