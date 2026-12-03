"""Freeze one full private candidate build and original three-cycle Workbench."""
import hashlib,json,re,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
spec=read(BASE/'contract.json')
for mode in spec['modes']:
    r=read(BASE/mode/'result.json');assert r['status']=='PASS'and len(r['cases'])==4 and all(c['status']=='PASS'for c in r['cases'])
assert sha(spec['source'])==spec['beforeSha256']
out=BASE/'workbench-v2';out.mkdir();app=out/'app'
original=ROOT/'artifacts/engine-functional/r16-ui-audio-workbench-lifecycle/run-V3Vd31/probe.mjs'
text=original.read_text(encoding='utf8');edits=[]
def change(before,after):
    global text
    assert text.count(before)==1,before
    text=text.replace(before,after);edits.append(dict(before=before,after=after))
change(next(l for l in text.splitlines()if l.startswith('const out=')),'const out='+json.dumps(str(out))+',root='+json.dumps(str(out/'project'))+',appRoot='+json.dumps(str(app))+';')
change('for(let cycle=0;cycle<30;cycle++){','for(let cycle=0;cycle<3;cycle++){')
change('total:30,ticks:','total:3,ticks:')
change('same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement','private-scalar-header-three-original-full-Workbench-cycles')
(out/'probe.mjs').write_bytes(text.encode('utf8'))
build=(ROOT/'scripts/build-electron.mjs').read_text(encoding='utf8');build_edits=[]
for match in list(re.finditer(r"from (['\"])(\.[^'\"]+)\1",build)):
    before=match[0];after='from '+json.dumps((ROOT/'scripts'/match[2]).resolve().as_uri());assert build.count(before)==1;build=build.replace(before,after);build_edits.append(dict(before=before,after=after))
header="""import {readFileSync as headerRead,writeFileSync as headerWrite} from 'node:fs';
const headerLoads=[];
const headerPlugin={name:'frozen-scalar-snapshot-header',enforce:'pre',load(id){if(id.split('?')[0].replaceAll('\\\\','/').toLowerCase()===SOURCE){headerLoads.push(id);headerWrite(LOADS,JSON.stringify(headerLoads));return headerRead(CANDIDATE,'utf8');}}};
""".replace('SOURCE',json.dumps(spec['source'].replace('\\','/').lower())).replace('CANDIDATE',json.dumps(str(BASE/'candidate-product.ts'))).replace('LOADS',json.dumps(str(out/'loads.json')))
before='plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],';after='plugins: [headerPlugin, mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
assert build.count(before)==1;build=header+build.replace(before,after)
(out/'build.mjs').write_text(build,encoding='utf8')
contract=dict(identity='r16-private-host-header-workbench/2',status='FROZEN_BEFORE_BUILD_AND_ACTOR',out=str(out),app=str(app),buildRoot=str(app/'dist/electron'),build=str(out/'build.mjs'),source=spec['source'],candidate=str(BASE/'candidate-product.ts'),originalProbe=str(original),probe=str(out/'probe.mjs'),probeEdits=edits,buildImportEdits=build_edits,
    sourceProject=spec['sourceProject'],baselineBuildRoot=str(ROOT/'artifacts/engine-functional/r16-ui-main-allocation-pair/prepared-jfjdlyoi/C/app/dist/electron'),
    work=dict(cycles=3,distinctFramesPerCycle=120,voices=32,dpis=[1,1.5,2],originalPerCycleAssertionsChanged=False),admission='Actual main source map must include the exact candidate and differ from existing current ordinary C build in exactly this one module; all original three-cycle functional/capture/audio/DPI/stale-token/retirement assertions retained. Three static game-row pixels must match previous current default parent. No product adoption before post-run verification.',
    scope='One private full Workbench parent,not thirty-cycle/three-repetition RSS or CPU/GPU/input latency qualification. No profiler,tracing,GC or nursery flags.',productChanged=False,qualification='NOT_RUN',formalAdmission=False)
(out/'contract.json').write_text(json.dumps(contract,indent=2)+'\n',encoding='utf8')
bindings=read(BASE/'bindings.json')
for p,h in bindings.items():assert sha(p)==h,p
files=[BASE/'workbench/failure-summary.json',BASE/'workbench/contract.json',ROOT/'scripts/engine/run-r16-host-header-workbench.ts',Path(__file__),ROOT/'scripts/engine/run-r16-host-header-workbench-v2.ts',ROOT/'scripts/build-electron.mjs',BASE/'baseline/result.json',BASE/'candidate/result.json',out/'contract.json',out/'probe.mjs',out/'build.mjs',original]
bindings|={str(p):sha(p)for p in files}
(out/'bindings.json').write_text(json.dumps(bindings,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(root=str(out),inputs=len(bindings),productChanged=False,newWorkbenchParents=1)))
