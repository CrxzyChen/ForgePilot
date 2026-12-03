"""Preserve all original worker assertions and add native clock identity checks."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
build_path = Path(sys.argv[1]).resolve()
receipt = json.loads(build_path.read_text(encoding='utf8'))
assert receipt['identity'] == 'n08-studio-commit-clock-build/1' and receipt['status'] == 'PASS'
assert receipt['changedInputs'] == [] and len(receipt['runs']) == 3
for p, h in {**receipt['hashes'], **receipt['binaries']}.items():
    assert sha(ROOT/p) == h, p
logs = {}
for run in receipt['runs']:
    assert run['status'] == 'PASS' and sha(run['log']) == run['logHash']
    logs[run['log']] = run['logHash']
out = Path(tempfile.mkdtemp(prefix='studio-commit-clock-worker-method-', dir=ROOT/'artifacts/engine-product/N08'))
adapter = out/'build.json'
adapter.write_text(json.dumps(dict(executables=[dict(name='game-runtime', path=p, sha256=h) for p, h in receipt['binaries'].items() if p.endswith('game-runtime.exe')]), indent=2), encoding='utf8')
base = ROOT/'scripts/engine/check-r18-studio-commit-ledger.mjs'
source = original = base.read_text(encoding='utf8')
edits = []


def change(before, after):
    global source
    assert source.count(before) == 1, before
    source = source.replace(before, after); edits.append(dict(before=before, after=after))


for module in re.findall(r"from '(\.[^']+)'", original):
    change("from '"+module+"'", 'from '+json.dumps((base.parent/module).resolve().as_uri()))
change("const binding='artifacts/engine-functional/r18-controller-field-schema/admission-1xkiniva/reviewed-build-binding.json';", 'const binding='+json.dumps(str(adapter))+';')
change("const base=resolve('artifacts/engine-functional/r18-studio-commit-ledger');", "const base=resolve('artifacts/engine-product/N08/studio-commit-clock-workers');")
change("await runEngineGate('R18','r18-engine-qualification/1','studio-commit-ledger',", "await runEngineGate('N08','engine-product-development/1','studio-commit-clock-workers',")
change('entryPoints:[process.argv[1],', 'entryPoints:['+json.dumps(str(base))+',')
extra = [Path(__file__).resolve(), base, build_path, out/'method.json', ROOT/'docs/development/contracts/N08-STUDIO-COMMIT-CLOCK.json']
extra += [ROOT/p for p in receipt['hashes']] + [Path(p) for p in receipt['binaries']] + [Path(p) for p in logs]
change('const artifacts=[];', 'inputs.push(...'+json.dumps([str(p) for p in extra])+');\nconst artifacts=[];')
helper = '''function inspectClock(value) {
 if (!value || typeof value !== 'object') return;
 if (value.version === 'studio-native-commit-ledger/1') {
  const clock=value.completionClock;assert(clock);assert.equal(clock.version,'studio-native-commit-clock/1');
  assert.equal(clock.sourceVersion,'native-session-timing-clock/1');assert.equal(clock.received,true);
  assert.equal(clock.status,value.status);assert.equal(clock.failure,value.failure);
  assert.equal(clock.commits.length,value.commits.length);assert.equal(clock.omitted,value.omitted);
  let previous=BigInt(0);for(let i=0;i<clock.commits.length;i++) {
   const row=clock.commits[i];assert.equal(row.tick,value.commits[i].tick);assert.match(row.completedAtNs,/^(0|[1-9]\\d*)$/u);
   const at=BigInt(row.completedAtNs);assert(at>=previous&&at<=BigInt('18446744073709551615'));previous=at;
  }return;
 }
 for(const item of Object.values(value))inspectClock(item);
}
'''
change('const put=(name,d)=>{const p=', helper+'const put=(name,d)=>{inspectClock(d);const p=')
marker="      assert.deepEqual(row.ledger.commits,row.receipts.flatMap(r=>r.timing.records.map(t=>({tick:t.tick+1,simulationMs:t.elapsed_ms}))));"
change(marker, marker+"\n      assert.deepEqual(row.ledger.completionClock.commits,row.receipts.flatMap(r=>r.timing.records.filter(t=>t.committed).map(t=>({tick:t.tick+1,completedAtNs:t.completed_at_ns}))));")
reverse = source
for edit in reversed(edits):
    assert reverse.count(edit['after']) == 1
    reverse = reverse.replace(edit['after'], edit['before'])
assert reverse == original
entry = out/'driver.mjs'; entry.write_text(source, encoding='utf8')
(out/'method.json').write_text(json.dumps(dict(identity='studio-commit-clock-worker-method/1', original=str(base), originalSha256=sha(base), generatedSha256=sha(entry), edits=edits, originalAssertionsUnchanged=True, qualification='NOT_RUN'), indent=2), encoding='utf8')
run = subprocess.run(['node', str(entry)], cwd=ROOT, capture_output=True, text=True, encoding='utf8', timeout=240, creationflags=subprocess.CREATE_NO_WINDOW)
(out/'output.txt').write_text(run.stdout+'\n'+run.stderr, encoding='utf8')
print(run.stdout, end=''); print(run.stderr, end='', file=sys.stderr)
(out/'process.json').write_text(json.dumps(dict(exit=run.returncode, qualification='NOT_RUN')), encoding='utf8')
sys.exit(run.returncode)
