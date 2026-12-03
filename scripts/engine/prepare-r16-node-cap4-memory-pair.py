"""Freeze one source-current paired memory diagnostic, not qualification."""
import hashlib,json,shutil,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
PREFIX=ROOT/'artifacts/engine-functional/r16-node-cap4-workbench-prefix/prepared-5w9w9A'
TASKS=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))

def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

task_audit=read(TASKS/'audit-result.json');prefix_audit=read(PREFIX/'audit-result.json');old=read(PREFIX/'contract.json')
assert task_audit['status']=='PASS_EIGHT_ELECTRON_BROWSER_SOURCE_TASK_PARENTS_ONLY'
assert prefix_audit['status']=='PASS_CURRENT_WORKBENCH_FUNCTIONAL_PREFIX_ONLY'
hashes=task_audit['hashes']|prefix_audit['hashes']
for p,h in hashes.items():assert sha(p)==h,p
parent=ROOT/'artifacts/engine-functional/r16-node-cap4-memory-pair';parent.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='prepared-',dir=parent));actors=[]
for mode in ['default','cap4']:
    actor=out/mode;actor.mkdir();project=actor/'project';shutil.copytree(old['sourceProject'],project)
    text=Path(old['probe']).read_text(encoding='utf8');edits=[]
    def patch(a,b):
        global text
        assert text.count(a)==1,a;text=text.replace(a,b);edits.append(dict(before=a,after=b))
    patch(next(l for l in text.splitlines()if l.startswith('const out=')),f'const out={json.dumps(str(actor))},root={json.dumps(str(project))},appRoot={json.dumps(old["app"])};')
    patch("assert.equal(startup,'--max-semi-space-size=4');",f"assert.equal(startup,{json.dumps('--max-semi-space-size=4'if mode=='cap4'else'')});")
    patch('for(let cycle=0;cycle<3;cycle++){','for(let cycle=0;cycle<39;cycle++){')
    patch('total:3,ticks:','total:39,ticks:')
    patch('current-source-cap4-three-original-full-Workbench-cycles',f'current-source-{mode}-39-original-full-Workbench-cycles')
    patch('CAP4 FUNCTIONAL PREFIX ONLY;','CURRENT DEFAULT/CAP4 SINGLE-PAIR MEMORY DIAGNOSTIC;9fixed warm+30fixed measured cycles,one parent per arm. No memory qualification or policy adoption;')
    probe=actor/'probe.mjs';probe.write_bytes(text.encode('utf8'))
    for p in [probe,*[p for p in project.rglob('*')if p.is_file()]]:hashes[str(p)]=sha(p)
    actors.append(dict(mode=mode,actor=str(actor),project=str(project),probe=str(probe),edits=edits))
runner=ROOT/'scripts/engine/run-r16-node-cap4-memory-pair.py'
for p in [Path(__file__).resolve(),runner,PREFIX/'audit-result.json',TASKS/'audit-result.json',TASKS/'record-hqewsm2e/record.json']:
    hashes[str(p)]=sha(p)
spec=dict(identity='r16-current-source-cap4-single-memory-pair/1',status='FROZEN_BEFORE_MEMORY_ACTORS',out=str(out),actors=actors,
    electron=old['electron'],flag='--js-flags=--max-semi-space-size=4',app=old['app'],buildRoot=old['buildRoot'],originalProbe=old['probe'],hashes=hashes,
    originalWorkbenchPrefix=str(PREFIX/'audit-result.json'),actualElectronColdTaskAudit=str(TASKS/'audit-result.json'),
    priorRecord=str(TASKS/'record-hqewsm2e/record.json'),
    work=dict(parents=2,order=['default','cap4'],cyclesPerParent=39,fixedWarmCycles=9,fixedMeasuredCycles=30,distinctFramesPerCycle=120,voices=32,dpis=[1,1.5,2],originalPerCycleAssertionsChanged=False),
    hypothesis='Observed Main new_space16->8MiB can limit capacity residency while native8MiB-limited sourceWorker stays within its original bound and renderer startup switch is removed. Four other Worker option cases can change;not main-only. Actual source cold-task semantics pass in both Electron modes;bundled/perWorkerheap/statisticalthroughput unqualified.',
    analysis='Retain every original OS close sample and all original frame/audio/native/font/observer retirements. All9warm+30measured cycles counted. For each final DPI,report first3/last3 measured medians and Theil-Sen slopes of whole owned treeRSS/private bytes and individually identified Main/Renderer/GPU OS bytes;natural Mainspace snapshots follow originalRSS reads. No overlapping counters added/subtracted as physical attribution.',
    screen='One pair can reveal incompatibility or a worse candidate and bound observed capacity;cannot establish causation,stable16MiB memory qualification or defaultpolicy. Report every result with fixed windows;no favorable replay or adaptive warmup/delayed samples. No numerical performance acceptance newly invented.',
    admission='Both39cycle parents must preserve every original assertion. Stop later actor starts after first original failure. Observation waits do not restart actors. This is one pair with chronological/default-first confounding;not three independent qualification repetitions.',
    disallowed=['forcedGC','heapProfiler','GCtracing','memoryPressure','workingSetTrimming','humanWindowActivation','systemDpiChange','originalOracleBudgetChange','productFlagAdoption'],
    actualOtherWorkerHeapSizing='NOT_RUN',bundledWorkerColdTaskPerformance='NOT_RUN',productChanged=False,productConfigurationAdopted=False,qualification='NOT_RUN',formalAdmission=False)
with(out/'contract.json').open('x',encoding='utf8')as f:json.dump(spec,f,indent=2)
print(json.dumps(dict(out=str(out),status=spec['status'],actors=2,cycles=78,bindings=len(hashes))))
