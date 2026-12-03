"""Original three complete UI/audio lifetimes through the production bootstrap."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import traceback

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(Path(p).read_text(encoding='utf8'))
sha = lambda p: hashlib.sha256(Path(p).read_bytes()).hexdigest()
candidate_path, build_path = map(lambda p: Path(p).resolve(), sys.argv[1:3])
candidate, build = read(candidate_path), read(build_path)
assert build['status'] == 'BUILT_NOT_QUALIFIED'
for p, h in build['hashes'].items(): assert sha(p) == h, p
assert sha(build['executable']) == build['binarySha256']
out = Path(tempfile.mkdtemp(prefix='startup-workbench-', dir=ROOT / 'artifacts/engine-product/N08'))
def failed(kind, value, trace):
    (out/'failure.json').write_text(json.dumps(dict(status='FAIL',error=''.join(traceback.format_exception(kind,value,trace))),indent=2),encoding='utf8')
    sys.__excepthook__(kind,value,trace)
sys.excepthook = failed
subprocess.run([candidate['node'],'scripts/engine-product/prepare-studio-isolated-observer.mjs',str(candidate_path),str(out),'--diagnostic-three'],cwd=ROOT,check=True)
method_path = out/'specialization.json'
method = read(method_path)
(out/'specialization-before.json').write_bytes(method_path.read_bytes())
entry = Path(method['entry'])
before_entry = entry.read_text(encoding='utf8')
(out/'entry-before.mjs').write_text(before_entry,encoding='utf8')
prefix = "import {writeFileSync} from 'node:fs';import {app} from 'electron';import {getHeapStatistics} from 'node:v8';\nwriteFileSync(" + json.dumps(str(out/'startup-policy.json')) + ",JSON.stringify({pid:process.pid,parent:process.ppid,bootstrapPid:process.env.AIGAME_STUDIO_BOOTSTRAP_PID,flags:app.commandLine.getSwitchValue('js-flags'),heap:getHeapStatistics(),versions:process.versions}));\n"
entry.write_text(prefix+before_entry,encoding='utf8')
original_path = ROOT/'scripts/engine-product/check-studio-observer-isolate.mjs'
original = original_path.read_text(encoding='utf8')
source, edits = original, []
def change(before, after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))
change("'../engine/evidence.ts'",json.dumps((ROOT/'scripts/engine/evidence.ts').as_uri()))
change("'../engine/lifecycle-record-writes.ts'",json.dumps((ROOT/'scripts/engine/lifecycle-record-writes.ts').as_uri()))
change("'studio-observer-isolate-preflight', 'DIAGNOSTIC_NOT_QUALIFICATION'", "'studio-startup-workbench', 'ACTUAL_BOOTSTRAP_WORKBENCH_FUNCTIONAL_NOT_MEMORY_QUALIFICATION'")
change("const child = spawn(method.electron, [method.entry],", "const child = spawn(method.bootstrap, ['--development',method.electron,method.entry],")
change("timedOut = true; child.kill();", "timedOut = true; spawnSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});")
change("const cycles = read(join(out, 'cycles.json'));", """const startup=read(join(out,'startup-policy.json'));
    assert.equal(startup.flags,'--max-semi-space-size=4');assert.equal(startup.parent,child.pid);assert.equal(startup.bootstrapPid,String(child.pid));assert.notEqual(startup.pid,child.pid);
    assert.equal(read(join(out,'observer-isolate-start.json')).pid,startup.pid);
    const cycles = read(join(out, 'cycles.json'));""")
change("assert.equal(row.parent.pid, child.pid); assert.equal(row.afterCloseTree.rootPid, child.pid);", """assert.equal(row.parent.pid,startup.pid);assert.equal(row.afterCloseTree.rootPid,startup.pid);
      const nativeMain=row.afterCloseTree.processes.find(p=>p.pid===startup.pid&&p.birthFileTime100ns===row.afterCloseTree.rootBirth);
      assert(nativeMain);assert.equal(nativeMain.status,'MEASURED');assert.equal(nativeMain.parent,child.pid);""")
change("counters, transport, originalAssertions: method.originalAssertions, qualification: 'NOT_RUN'", "counters,transport,startup,bootstrapPid:child.pid,originalAssertions:method.originalAssertions,qualification:'NOT_RUN',memoryScope:'Functional capture rooted at actual Electron child; bootstrap-inclusive numeric collection remains NOT_RUN'")
reverse=source
for edit in reversed(edits):
    assert reverse.count(edit['after'])==1
    reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
checker=out/'check.mjs';checker.write_text(source,encoding='utf8')
specialization=out/'startup-method.json'
specialization.write_text(json.dumps(dict(identity='studio-startup-workbench-method/1',original=str(original_path),originalSha256=sha(original_path),checker=str(checker),checkerSha256=sha(checker),edits=edits,entryPrefix=prefix,
    originalEntrySha256=sha(out/'entry-before.mjs'),build=str(build_path),buildSha256=sha(build_path),
    originalWorkAndPixelsUnchanged=True,identityChange='Runtime remains the functional subtree root; direct native parent must be the production bootstrap.',qualification='NOT_RUN'),indent=2),encoding='utf8')
method['bootstrap']=build['executable']
method['hashes'][str(entry)]=sha(entry)
for p in [Path(__file__).resolve(),build_path,Path(build['executable']),checker,original_path,specialization,out/'entry-before.mjs',out/'specialization-before.json',ROOT/'docs/development/contracts/N08-STUDIO-STARTUP-CAPACITY.md']:
    method['hashes'][str(p)]=sha(p)
method['hashes'].update(build['hashes'])
method_path.write_text(json.dumps(method,indent=2),encoding='utf8')
run=subprocess.run([candidate['node'],str(checker),str(method_path)],cwd=ROOT,capture_output=True,text=True,encoding='utf8',errors='replace',creationflags=subprocess.CREATE_NO_WINDOW)
(out/'check-process.json').write_text(json.dumps(dict(exit=run.returncode,stdout=run.stdout,stderr=run.stderr),indent=2),encoding='utf8')
print(run.stdout);print(run.stderr,file=sys.stderr);print(json.dumps(dict(output=str(out),exit=run.returncode)))
sys.exit(run.returncode)
