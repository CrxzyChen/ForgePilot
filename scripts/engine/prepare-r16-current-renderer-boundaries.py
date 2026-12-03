"""Freeze one current natural precision observation, preserving original work."""
import hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
PAIR=ROOT/'artifacts/engine-functional/r16-ui-main-allocation-pair/prepared-jfjdlyoi'
PRIOR=ROOT/'artifacts/engine-functional/r16-node-nursery-lifecycle/prepared-kb0rcq6l'
HISTORICAL=ROOT/'artifacts/engine-functional/r16-existing-renderer-gc/review-ircjd9dd'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
gate=read(read(PAIR/'analysis.json')['gate'])
assert gate['status']=='PASS'and not gate['changedInputs']and not gate['skips']
for p,h in(gate['hashes']|gate['artifactHashes']).items():assert sha(p)==h,p
old=read(PRIOR/'contract.json');source=next(r for r in old['runs']if r['mode']=='default')
text=Path(source['probe']).read_text(encoding='utf8')
for e in reversed(source['edits']):
    assert text.count(e['after'])==1
    text=text.replace(e['after'],e['before'])
assert text==Path(old['originalProbe']).read_text(encoding='utf8')
base=ROOT/'artifacts/engine-functional/r16-current-renderer-boundaries';base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=base));actor=out/'actor';actor.mkdir();edits=[]
def change(before,after):
    global text
    assert text.count(before)==1,before
    text=text.replace(before,after);edits.append(dict(before=before,after=after))
change(next(l for l in text.splitlines()if l.startswith('const out=')),
       'const out='+json.dumps(str(actor))+',root='+json.dumps(str(actor/'project'))+',appRoot='+json.dumps(old['app'])+';')
change("import assert from 'node:assert/strict';","import assert from 'node:assert/strict';import {getHeapSpaceStatistics} from 'node:v8';")
anchor="const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));"
change(anchor,anchor+"\nassert.equal(app.commandLine.getSwitchValue('js-flags'),'','Default startup only');write('startup',{pid:process.pid,jsFlags:app.commandLine.getSwitchValue('js-flags'),versions:process.versions});const preciseClosed=[];const precision=async(cycle)=>{const startedAt=performance.now();const heap=await win.webContents.debugger.sendCommand('Runtime.getHeapUsage');const dom=await win.webContents.debugger.sendCommand('Memory.getDOMCounters');return{cycle,startedAt,completedAt:performance.now(),heap,dom,main:process.memoryUsage(),spaces:getHeapSpaceStatistics(),forcedGc:false,sampling:false,tracing:false}};")
change('for(let cycle=0;cycle<30;cycle++){',"write('initial-precision',await precision(-1));for(let cycle=0;cycle<39;cycle++){")
change("write('cycle-'+cycle,sample);console.log", "write('cycle-'+cycle,sample);const precise=await precision(cycle);write('precise-'+cycle,precise);preciseClosed.push(precise);write('precise-closed',preciseClosed);console.log")
change('total:30,ticks:','total:39,ticks:')
change('same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement','current-natural-renderer-precision-39-original-full-cycles')
change("scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.","scope:'CURRENT NATURAL RENDERER PRECISION DIAGNOSTIC. Each original close-boundary process sample is retained before CDP heap/DOM reads. All9warm+30measured records included; one parent, no RSS qualification. Mixed UI200/audio32 actual complete Workbench lifecycle.")
probe=actor/'probe.mjs';probe.write_bytes(text.encode('utf8'))
assert not any(s in text for s in ['HeapProfiler','Tracing.','collectGarbage','max-semi-space-size'])
spec=dict(identity='r16-current-renderer-natural-boundaries/1',status='FROZEN_BEFORE_STUDIO_ACTOR',out=str(out),actor=str(actor),probe=str(probe),project=str(actor/'project'),sourceProject=old['sourceProject'],originalProbe=old['originalProbe'],edits=edits,app=old['app'],sourceBuildGate=str(PAIR/'analysis.json'),historicalReview=str(HISTORICAL/'analysis.json'),
    hypothesis='Current Renderer RSS growth can include heap/embedder/backing capacity rather than accumulating live JS. Historical trace shows184 natural GC pairs with stable post-major live sizes; its6 changed Studio bindings prevent reuse as current proof. Observe current default startup, not the rejected coupled cap.',
    work=dict(warmupCycles=9,measuredCycles=30,originalDistinctFramesPerCycle=120,voices=32,transitionFrame=60,dpis=[1,1.5,2],originalCycleAssertionsChanged=False),
    analysis='Report all samples,per-final-DPI first3/last3 measured medians and Theil-Sen slopes for RSS,usedSize,totalSize,embedderHeapUsedSize,backingStorageSize and DOM counters. Keep separate main spaces. Never add overlapping counters or subtract them from RSS; chronological association is not exclusive attribution.',
    limits='One current parent, not three qualification repetitions. CDP observation adds cost and can change later timing. Original immediate RSS samples selected before added precision reads. Heap usage does not expose all V8 spaces or retaining paths. No forced GC,trace,HeapProfiler,pressure,trimming,adaptive warmup,delayed favorable sample,product change or nursery flag.',
    priorRecord=str(PRIOR/'record-v4fgx0wn/record.json'),productChanged=False,configurationChanged=False,qualification='NOT_RUN',formalAdmission=False)
(out/'contract.json').write_text(json.dumps(spec,indent=2)+'\n',encoding='utf8')
files=[Path(__file__),ROOT/'scripts/engine/run-r16-current-renderer-boundaries.ts',ROOT/'scripts/engine/evidence.ts',ROOT/'scripts/engine/lifecycle-record-writes.ts',ROOT/'scripts/engine/owned-process-tree.py',out/'contract.json',probe,Path(old['originalProbe']),PRIOR/'contract.json',Path(source['probe']),HISTORICAL/'analysis.json',HISTORICAL/'contract.json',Path(spec['priorRecord'])]
bindings=gate['hashes']|gate['artifactHashes']|{str(p):sha(p)for p in files}
(out/'input-bindings.json').write_text(json.dumps(bindings,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(root=str(out),inputs=len(bindings),cycles=39,newActorsScheduled=1,qualification='NOT_RUN')))
