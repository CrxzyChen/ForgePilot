"""Execute the unchanged cross-language fixture test on the current core."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
out = Path(sys.argv[1]).resolve()
assert out.is_relative_to(ROOT / 'artifacts/engine-functional/r16-original-ignored-animation-core')
config_path = out / 'contract.json'
policy = json.loads(config_path.read_text(encoding='utf8'))


def digest(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()


hashes = {**policy['inputs'], str(config_path): digest(config_path)}
for p, h in hashes.items(): assert digest(p) == h, p
assert not (out / 'reference-stdout.txt').exists()
reference_code = """import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const {sampleAnimationMachine,sampleAnimationMachineSkin}=await import(pathToFileURL(process.argv[1]));
const fixture=JSON.parse(readFileSync(process.argv[2],'utf8'));
assert.equal(fixture.cases.length,12);let poses=0,palettes=0;
for(const c of fixture.cases){
 assert.equal(c.state.tick,c.tick);
 assert.deepEqual(sampleAnimationMachine(c.source,c.state),c.expected);poses+=c.expected.length;
 assert.deepEqual(c.source.skins.map(s=>({skinId:s.id,values:Object.fromEntries(sampleAnimationMachineSkin(c.source,c.state,s.id))})),c.palettes);palettes+=c.palettes.length;
}
console.log(JSON.stringify({status:'PASS_CURRENT_TS_REFERENCE_EXACT',cases:12,poses,palettes}));"""
print('VERIFY_CURRENT_TYPESCRIPT_REFERENCE', flush=True)
ref = subprocess.run(['node', '--input-type=module', '-e', reference_code, policy['referenceBundle'], policy['fixture']],
                     cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=30)
(out / 'reference-stdout.txt').write_text(ref.stdout, encoding='utf8')
(out / 'reference-stderr.txt').write_text(ref.stderr, encoding='utf8')
assert ref.returncode == 0, 'CURRENT_TYPESCRIPT_REFERENCE_MISMATCH'
reference = json.loads(ref.stdout)
print('BUILD_CURRENT_ORIGINAL_ANIMATION_TEST', flush=True)
with (out / 'build-stdout.jsonl').open('wb') as stdout, (out / 'build-stderr.txt').open('wb') as stderr:
    build = subprocess.run(policy['cargoBuildCommand'], cwd=ROOT, stdout=stdout, stderr=stderr)
(out / 'build-result.json').write_text(json.dumps(dict(command=policy['cargoBuildCommand'], exitCode=build.returncode)), encoding='utf8')
assert build.returncode == 0
rows = [json.loads(x) for x in (out / 'build-stdout.jsonl').read_text(encoding='utf8').splitlines()]
targets = [x['executable'] for x in rows if x.get('reason') == 'compiler-artifact'
           and x['target']['name'] == 'headless' and x['profile']['test'] and x.get('executable')]
assert len(targets) == 1
executable = Path(targets[0]); snapshot = out / 'current-test-target.exe'
shutil.copyfile(executable, snapshot); assert digest(executable) == digest(snapshot)
for p, h in hashes.items(): assert digest(p) == h, p
env = {**os.environ, 'R10_ANIMATION_CORE_FIXTURE': policy['fixture']}
command = [str(snapshot), *policy['testArguments']]
binding = dict(executable=str(executable), snapshot=str(snapshot), sha256=digest(snapshot), command=command,
               selectedEnvironment={'R10_ANIMATION_CORE_FIXTURE': policy['fixture']}, sourceHashes=hashes,
               status='FROZEN_AFTER_BUILD_BEFORE_ORIGINAL_TEST_EXECUTION')
(out / 'test-binding.json').write_text(json.dumps(binding, indent=2) + '\n', encoding='utf8')
with (out / 'test-stdout.txt').open('wb') as stdout, (out / 'test-stderr.txt').open('wb') as stderr:
    test = subprocess.run(command, cwd=ROOT, env=env, stdout=stdout, stderr=stderr, timeout=30)
text = (out / 'test-stdout.txt').read_text(encoding='utf8')
passed = (test.returncode == 0 and text.count('running 1 test') == 1
          and text.count('test ' + policy['originalCase'] + ' ... ') == 1
          and re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out;', text))
changed = [p for p, h in hashes.items() if digest(p) != h]
assert digest(snapshot) == digest(executable) == binding['sha256']
artifacts = {str(p): digest(p) for p in out.iterdir() if p.is_file() and p.name != 'result.json'}
result = dict(identity=policy['identity'], status='PASS_ORIGINAL_CASE_EXECUTION_SCOPE' if passed and not changed else 'FAIL',
              cases=[dict(id=policy['originalCase'], target=policy['originalTarget'], currentCargoTarget=policy['currentCargoTarget'],
                          status='PASS' if passed else 'FAIL', exitCode=test.returncode, reference=reference)],
              hashes=hashes, artifactHashes=artifacts, changedInputs=changed,
              historicalIgnoreLedgerPreserved=True, originalIgnoredCount=112,
              originalAssertionCount=4, scope=policy['scope'], formalAdmission=False, qualification='NOT_RUN')
path = out / 'result.json'; path.write_text(json.dumps(result, indent=2) + '\n', encoding='utf8')
print(json.dumps(dict(status=result['status'], receipt=str(path), originalCase=policy['originalCase'], reference=reference)), flush=True)
assert result['status'] == 'PASS_ORIGINAL_CASE_EXECUTION_SCOPE'
