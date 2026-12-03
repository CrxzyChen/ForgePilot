"""Add bounded transport ownership to the retained ordinary Studio diagnostic."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
base=ROOT/'scripts/engine-product/diagnose-studio-host-overload.mjs'
out=Path(tempfile.mkdtemp(prefix='studio-transport-method-',dir=ROOT/'artifacts/engine-product/N08'))
source=original=base.read_text(encoding='utf8');edits=[]
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))
for relative in ['./studio-observer-async-io.mjs','../engine/evidence.ts','../engine/lifecycle-record-writes.ts']:
    change("'"+relative+"'",json.dumps((base.parent/relative).resolve().as_uri()))
change("const hashes = { ...candidate.sources, ...candidate.binaries, ...candidate.fixture, ...build.hashes, ...matrix.hashes, ...preflight.hashes, ...preflight.artifactHashes, [preflightPath]: hashFile(preflightPath), [build.executable]: build.binarySha256 };", """
const snapshotPath=resolve('artifacts/engine-product/N08/history-stream-before/inputs.json'),snapshots=read(snapshotPath),historicalBindings={};
const replacements=[];
for(const [p,h] of Object.entries(matrix.hashes)){
  if(hashFile(p)===h){historicalBindings[p]=h;continue;}
  const old=Object.entries(snapshots).find(([name])=>resolve(name)===resolve(p))?.[1];
  assert(old&&old.sha256===h&&hashFile(old.snapshot)===h,'Unbound historical source change: '+p);
  historicalBindings[old.snapshot]=h;replacements.push({source:p,snapshot:old.snapshot,sha256:h});
}
const transportProofPath=resolve(process.argv[5]),transportProof=read(transportProofPath);
assert.equal(transportProof.status,'PASS');assert.equal(transportProof.cases.length,2);assert(transportProof.cases.every(c=>c.status==='PASS'));
for(const k of ['failures','skips','changedInputs'])assert.deepEqual(transportProof[k],[]);
const transportHelper=resolve('scripts/engine-product/studio-transport-attribution.mjs');
const transportContract=resolve('docs/development/contracts/N08-STUDIO-TRANSPORT-ATTRIBUTION.md');
const runtimeExecutable=join(candidate.appRoot,'target/debug/game-runtime.exe');
assert.equal(hashFile(runtimeExecutable),candidate.sources[resolve('target/debug/game-runtime.exe')]);
const hashes={...historicalBindings,...candidate.sources,...candidate.binaries,...candidate.fixture,...build.hashes,...preflight.hashes,...preflight.artifactHashes,
 ...transportProof.hashes,...transportProof.artifactHashes,[transportProofPath]:hashFile(transportProofPath),[transportHelper]:hashFile(transportHelper),
 [transportContract]:hashFile(transportContract),[snapshotPath]:hashFile(snapshotPath),[preflightPath]:hashFile(preflightPath),[build.executable]:build.binarySha256};
""")
change("mkdtempSync(resolve('artifacts/engine-product/N08/studio-host-attribution-'))","mkdtempSync(resolve('artifacts/engine-product/N08/studio-transport-attribution-'))")
needle='assert.deepEqual(observerAssertions(source), observerAssertions(original));'
change(needle,"""
change("import {writeFileSync as writeStartup} from 'node:fs';", "import {writeFileSync as writeStartup} from 'node:fs';import {startStudioTransportAttribution} from "+JSON.stringify(pathToFileURL(transportHelper).href)+';');
const outLine=source.split('\\n').find(l=>l.startsWith('const out='));
change(outLine,outLine+'\\nconst transport=startStudioTransportAttribution('+JSON.stringify(runtimeExecutable)+',out+"/transport.json");');
change('await attribution.stop();win?.destroy();','await attribution.stop();await transport.stop();win?.destroy();');
"""+needle)
change("writeFileSync(join(out, 'prepared.json'), JSON.stringify({ identity: 'studio-host-attribution/1', hashes, qualification: 'NOT_RUN' }, null, 2));", "writeFileSync(join(out, 'prepared.json'), JSON.stringify({ identity: 'studio-host-attribution/1', hashes, historicalSourceReplacements:replacements, qualification: 'NOT_RUN' }, null, 2));")
change('const valid = !timedOut',"const transport=existsSync(join(out,'transport.json'))?read(join(out,'transport.json')):null;\nconst transportCovered=transport?.status==='COLLECTED_DIAGNOSTIC' && transport.children.some(c=>c.mode==='scheduler'&&(c.counts['schedule-reply']??0)>0)&&transport.children.some(c=>c.mode==='runtime'&&(c.counts['runtime-reply']??0)>0);\nconst valid = transportCovered && !timedOut")
change("baseline: join(baseline, 'result.json'), exit, timedOut,", "baseline: join(baseline, 'result.json'), historicalSourceReplacements:replacements, transport:join(out,'transport.json'), transportCovered, exit, timedOut,")
change("'scripts/engine-product/studio-observer-async-io.mjs', 'scripts/engine-product/studio-observer-async-writer.mjs', 'docs/development/contracts/N08-STUDIO-OVERLOAD-ATTRIBUTION.md'", "'scripts/engine-product/studio-observer-async-io.mjs', 'scripts/engine-product/studio-observer-async-writer.mjs', 'docs/development/contracts/N08-STUDIO-OVERLOAD-ATTRIBUTION.md', 'scripts/engine-product/diagnose-studio-transport.py', 'scripts/engine-product/diagnose-studio-host-overload.mjs'")
reverse=source
for e in reversed(edits):
    assert reverse.count(e['after'])==1
    reverse=reverse.replace(e['after'],e['before'])
assert reverse==original
driver=out/'driver.mjs';driver.write_text(source,encoding='utf8',newline='\n')
subprocess.run(['node','--check',str(driver)],cwd=ROOT,check=True)
(out/'method.json').write_text(json.dumps(dict(identity='studio-transport-diagnostic-method/1',original=str(base),originalSha256=sha(base),generated=str(driver),generatedSha256=sha(driver),edits=edits,qualification='NOT_RUN'),indent=2),encoding='utf8')
print(json.dumps(dict(method=str(out/'method.json'),status='PREPARED_NOT_QUALIFIED')),flush=True)
run=subprocess.Popen(['node',str(driver),*sys.argv[1:5]],cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,encoding='utf8',creationflags=subprocess.CREATE_NO_WINDOW)
with (out/'output.txt').open('w',encoding='utf8') as log:
    for line in run.stdout:log.write(line);log.flush();print(line,end='',flush=True)
code=run.wait();(out/'process.json').write_text(json.dumps(dict(exit=code,qualification='NOT_RUN'),indent=2),encoding='utf8');sys.exit(code)
