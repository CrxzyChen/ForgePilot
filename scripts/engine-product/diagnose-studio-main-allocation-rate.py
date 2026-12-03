"""Three full lifetimes, inclusive main allocation sampling, never memory qualification."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
candidate_path=Path(sys.argv[1]).resolve();candidate=read(candidate_path)
out=Path(tempfile.mkdtemp(prefix='main-allocation-rate-',dir=ROOT/'artifacts/engine-product/N08'))
subprocess.run([candidate['node'],'scripts/engine-product/prepare-studio-isolated-observer.mjs',str(candidate_path),str(out),'--diagnostic-three'],cwd=ROOT,check=True)
method_path=out/'specialization.json';method=read(method_path)
(out/'specialization-before.json').write_bytes(method_path.read_bytes())
host=ROOT/'scripts/engine-product/studio-observer-isolate-main.mjs';original=host.read_text(encoding='utf8');source=original;edits=[]
def change(before,after):
    global source
    assert source.count(before)==1,before
    source=source.replace(before,after);edits.append(dict(before=before,after=after))
change("import assert from 'node:assert/strict';", """import assert from 'node:assert/strict';
import {Session} from 'node:inspector';
const mainInspector=new Session();mainInspector.connect();
const mainCommand=(method,params={})=>new Promise((yes,no)=>mainInspector.post(method,params,(error,value)=>error?no(error):yes(value)));
const sampling={samplingInterval:32768,stackDepth:64,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};
let samplingStarted;
""")
change("worker = new Worker(pathToFileURL(job.workerEntry),", """samplingStarted=performance.now();
      const before=process.memoryUsage();await mainCommand('HeapProfiler.startSampling',sampling);
      write('main-allocation-start',{sampling,started:samplingStarted,memory:before,versions:process.versions,forcedGc:false});
      worker = new Worker(pathToFileURL(job.workerEntry),""")
change("assert(args[0] === 0 || args[0] === 1); write('observer-isolate-counters', args[1]); finishing = true;", """assert(args[0] === 0 || args[0] === 1);
      const sampled=await mainCommand('HeapProfiler.stopSampling');mainInspector.disconnect();
      assert(sampled.profile.head&&Array.isArray(sampled.profile.samples));
      write('main-allocation-profile',{sampling,started:samplingStarted,completed:performance.now(),memory:process.memoryUsage(),reply:sampled,versions:process.versions,qualification:'NOT_RUN',forcedGc:false});
      write('observer-isolate-counters', args[1]); finishing = true;""")
reverse=source
for edit in reversed(edits):reverse=reverse.replace(edit['after'],edit['before'])
assert reverse==original
diagnostic_host=out/'diagnostic-main.mjs';diagnostic_host.write_text(source,encoding='utf8')
entry=Path(method['entry']);before=entry.read_text(encoding='utf8');assert before.count(host.as_uri())==1
(out/'entry-before.mjs').write_text(before,encoding='utf8');entry.write_text(before.replace(host.as_uri(),diagnostic_host.as_uri()),encoding='utf8')
checker_original=ROOT/'scripts/engine-product/check-studio-observer-isolate.mjs';checker_source=checker_original.read_text(encoding='utf8')
for before,after in [("'../engine/evidence.ts'",json.dumps((ROOT/'scripts/engine/evidence.ts').as_uri())),
    ("'../engine/lifecycle-record-writes.ts'",json.dumps((ROOT/'scripts/engine/lifecycle-record-writes.ts').as_uri())),
    ("'studio-observer-isolate-preflight', 'DIAGNOSTIC_NOT_QUALIFICATION'","'studio-main-allocation-rate', 'ALLOCATION_RATE_DIAGNOSTIC_NOT_QUALIFICATION'")]:
    assert checker_source.count(before)==1,before
    checker_source=checker_source.replace(before,after)
checker=out/'check.mjs';checker.write_text(checker_source,encoding='utf8')
specialization=out/'allocation-method.json';specialization.write_text(json.dumps(dict(identity='studio-main-allocation-rate/1',edits=edits,
    originalHost=str(host),originalSha256=sha(host),diagnosticHost=str(diagnostic_host),diagnosticSha256=sha(diagnostic_host),
    gateWrapper=str(checker_original),originalGateSha256=sha(checker_original),qualification='NOT_RUN'),indent=2),encoding='utf8')
method['hashes'][str(entry)]=sha(entry)
for p in [Path(__file__).resolve(),diagnostic_host,checker,specialization,out/'specialization-before.json',out/'entry-before.mjs',checker_original,
    ROOT/'docs/development/contracts/N08-STUDIO-MAIN-ALLOCATION-RATE.md']:
    method['hashes'][str(p)]=sha(p)
method['diagnostic']='inclusive-main-allocation-rate-only';method_path.write_text(json.dumps(method,indent=2),encoding='utf8')
print(json.dumps(dict(method=str(specialization),output=str(out))),flush=True)
result=subprocess.run([candidate['node'],str(checker),str(method_path)],cwd=ROOT,capture_output=True,text=True,encoding='utf8')
(out/'check-process.json').write_text(json.dumps(dict(exitCode=result.returncode,stdout=result.stdout,stderr=result.stderr),indent=2),encoding='utf8')
print(result.stdout);print(result.stderr,file=sys.stderr)
status='FAILED_DIAGNOSTIC'
if result.returncode==0:
    profile=read(out/'main-allocation-profile.json');assert profile['reply']['profile']['samples'] and profile['forcedGc'] is False
    assert profile['sampling']==dict(samplingInterval=32768,stackDepth=64,includeObjectsCollectedByMajorGC=True,includeObjectsCollectedByMinorGC=True)
    status='COLLECTED_ALLOCATION_RATE_DIAGNOSTIC'
(out/'result.json').write_text(json.dumps(dict(identity='studio-main-allocation-rate/1',status=status,qualification='NOT_RUN',
    exitCode=result.returncode,method=str(specialization),profile=str(out/'main-allocation-profile.json')),indent=2),encoding='utf8')
print(json.dumps(dict(output=str(out),status=status)))
sys.exit(result.returncode)
