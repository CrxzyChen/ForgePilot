"""Freeze coupled Browser Node-isolate nursery intervention and original work."""
import hashlib,json,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
PAIR=ROOT/'artifacts/engine-functional/r16-ui-main-allocation-pair/prepared-jfjdlyoi'
STARTUP=ROOT/'artifacts/engine-functional/r16-ui-main-allocation-pair/startup-v4-gqnslbwv'
ORIGINAL=ROOT/'artifacts/engine-functional/r16-ui-audio-workbench-lifecycle/run-V3Vd31'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
pair=read(PAIR/'analysis.json');gate=read(pair['gate']);assert pair['status']==gate['status']=='PASS'
for mapping in [gate['hashes'],gate['artifactHashes']]:
    for p,h in mapping.items():assert sha(p)==h,p
capability=read(STARTUP/'result.json');assert capability['status']=='PASS_MAIN_CAP_AND_UNCAPPED_RENDERER_OBSERVED'
assert capability['distribution']=='WORKER_NURSERY_CHANGED_BY_PROCESS_FLAG'
parent=ROOT/'artifacts/engine-functional/r16-node-nursery-lifecycle';parent.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=parent))
app=read(PAIR/'contract.json')['arms']['C']['app']
original=(ORIGINAL/'probe.mjs').read_text(encoding='utf8');runs=[]
for index,mode,count in [(0,'cap1',3),(1,'default',39),(2,'cap1',39)]:
    run=out/('parent-'+str(index+1)+'-'+mode);run.mkdir();probe=original;edits=[]
    def replace(before,after):
        global probe
        assert probe.count(before)==1,before
        probe=probe.replace(before,after);edits.append(dict(before=before,after=after))
    replace(next(l for l in probe.splitlines() if l.startswith('const out=')), 'const out='+json.dumps(str(run))+',root='+json.dumps(str(run/'project'))+',appRoot='+json.dumps(app)+';')
    replace("import assert from 'node:assert/strict';", "import assert from 'node:assert/strict';import {getHeapSpaceStatistics} from 'node:v8';")
    anchor="const write=(name,value)=>writeFileSync(out+'/'+name+'.json',JSON.stringify(value,null,2));"
    replace(anchor,anchor+"\nconst nurseryStartup=app.commandLine.getSwitchValue('js-flags');assert.equal(nurseryStartup,"+json.dumps('--max-semi-space-size=1' if mode=='cap1' else '')+");app.commandLine.removeSwitch('js-flags');write('nursery-startup',{pid:process.pid,arg:nurseryStartup,rendererArg:app.commandLine.getSwitchValue('js-flags'),versions:process.versions,workerEffect:'Browser Node Workers can also have2MiB nursery; actual worker capacities unmeasured here.'});")
    replace('for(let cycle=0;cycle<30;cycle++){','for(let cycle=0;cycle<'+str(count)+';cycle++){')
    replace("write('cycle-'+cycle,sample);console.log", "write('cycle-'+cycle,sample);write('main-spaces-'+cycle,{cycle,pid:process.pid,at:performance.now(),main:process.memoryUsage(),spaces:getHeapSpaceStatistics(),sampling:false,forcedGc:false});console.log")
    replace('total:30,ticks:','total:'+str(count)+',ticks:')
    replace('same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement','diagnostic-'+str(count)+'-original-full-cycles-node-nursery-'+mode)
    replace("scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.", "scope:'NATURAL MEMORY DIAGNOSTIC coupled Browser main and Node Worker nursery startup setting; renderer switch removed; no profiler,forcedGC or RSS qualification. Mixed UI200/audio32 actual complete Workbench lifecycle.")
    (run/'probe.mjs').write_bytes(probe.encode('utf8'))
    runs.append(dict(index=index,mode=mode,cycles=count,out=str(run),root=str(run/'project'),probe=str(run/'probe.mjs'),edits=edits))
spec=dict(identity='r16-coupled-node-nursery-natural-lifecycle/1',status='FROZEN_BEFORE_STUDIO_ACTORS',out=str(out),app=app,buildRoot=str(Path(app)/'dist/electron'),sourceBuildGate=pair['gate'],startupCapability=str(STARTUP/'result.json'),originalProbe=str(ORIGINAL/'probe.mjs'),sourceProject=str(ORIGINAL/'project'),runs=runs,
    admission='Only after cap1 original3-cycle functional prefix and observed main nursery<=2MiB pass, run one fixed default39 then cap1-39 pair. Prefix retained separately. All scheduled failures retained; never restart a failed actor.',
    work=dict(warmupCycles=9,measuredCycles=30,dpis=[1,1.5,2],transitionFrame=60,distinctFramesPerCycle=120,voices=32,originalCycleAssertionsChanged=False),
    hypothesis='Browser-process RSS growth may include retained V8 nursery capacity in main and/or Node Worker isolates. A1MiB semi-space startup setting changes both; cannot separate their effects or explain renderer/GPU/root retention.',
    metrics=['all closed-boundary owned Browser RSS/private bytes','main heapUsed/heapTotal and every V8 space used,size,physical','same final DPI first3/last3 measured medians and Theil-Sen slopes','all other process cohorts separately','all actual ticks,frames,close durations and retirements'],
    interventionDecision=dict(mainNurseryMaximumBytes=2097152,mainRssGrowthReductionForFurtherInvestigationMiB=16,rule='For each finalDPI compare default39 versus cap1-39 closed Browser RSS last3 minus first3 measured medians. Report all3 differences; follow-up only if2of3 growth reductions>=16MiB and no per-cycle hard resource/close breach. Engineering mechanism screen only, no replacement R16 RSS tolerance or statistical qualification.'),
    limits='Exactly one39pair, not original required3qualification repetitions. Boundary memory is not complete peak coverage. Current product source identical in both arms; V8 startup flag also changes Node Worker nursery despite existing8MiB resourceLimits. Renderer flag removed before its initialization. No forced GC,tracing,HeapProfiler,adaptive warmup,delayed favorable reads or product config change.',
    priorRecord=str(PAIR/'record-d8h9imoq/record.json'),protectedHashes=read(PAIR/'record-d8h9imoq/record.json')['protectedHashes'],productChanged=False,qualification='NOT_RUN',memoryLeakRootCause='UNRESOLVED')
(out/'contract.json').write_text(json.dumps(spec,indent=2)+'\n',encoding='utf8')
files=[Path(__file__),ROOT/'scripts/engine/run-r16-node-nursery-lifecycle.ts',ROOT/'scripts/engine/evidence.ts',ROOT/'scripts/engine/lifecycle-record-writes.ts',ROOT/'scripts/engine/owned-process-tree.py',ORIGINAL/'probe.mjs',Path(pair['gate']),STARTUP/'result.json',STARTUP/'contract.json',STARTUP/'probe.mjs',STARTUP/'run.mjs',out/'contract.json',Path(spec['priorRecord'])]
bindings={str(p):sha(p) for p in files};bindings.update(gate['hashes']);bindings.update(gate['artifactHashes'])
bindings.update({str(p):sha(p) for p in out.rglob('*') if p.is_file()})
(out/'input-bindings.json').write_text(json.dumps(bindings,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(out=str(out),inputs=len(bindings))))
