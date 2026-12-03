"""Freeze one private ordinary Workbench candidate with the original full cycle body."""
import hashlib,json,re,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
BRAND=ROOT/'artifacts/engine-functional/r16-ui-json-owner/branded-gtlk332g'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
spec=read(BRAND/'contract.json')
for p,h in read(BRAND/'preparation-bindings.json').items():assert sha(p)==h,p
out=Path(tempfile.mkdtemp(prefix='workbench-',dir=BRAND))
prior=ROOT/'artifacts/engine-functional/r16-ui-audio-workbench-lifecycle/run-V3Vd31'
original=(prior/'probe.mjs').read_text(encoding='utf8');probe=original;edits=[]
def replace(before,after):
 global probe
 assert probe.count(before)==1,before
 probe=probe.replace(before,after);edits.append(dict(before=before,after=after))
replace(next(l for l in probe.splitlines() if l.startswith('const out=')),
 'const out='+json.dumps(str(out))+',root='+json.dumps(str(out/'project'))+',appRoot='+json.dumps(str(out/'app'))+';')
replace('for(let cycle=0;cycle<30;cycle++){','for(let cycle=0;cycle<3;cycle++){')
replace('total:30,ticks:','total:3,ticks:')
replace('same-real-Workbench-parent-30-cycles120-committed-ticks120-composed-captures-live-DPI-transition-and-retirement','private-candidate-original-first-three-full-cycles-not-qualification')
replace("scope:'Mixed UI200/audio32 actual complete Workbench lifecycle.","scope:'PRIVATE CANDIDATE FUNCTIONAL CHECK three original full cycles, no RSS or performance qualification. Mixed UI200/audio32 actual complete Workbench lifecycle.")
back=probe
for e in reversed(edits):assert back.count(e['after'])==1;back=back.replace(e['after'],e['before'])
assert back==original
(out/'probe.mjs').write_bytes(probe.encode('utf8'))
build=(ROOT/'scripts/build-electron.mjs').read_text(encoding='utf8')
buildEdits=[]
for match in list(re.finditer(r"from (['\"])(\.[^'\"]+)\1",build)):
 before=match.group(0);after='from '+json.dumps((ROOT/'scripts'/match.group(2)).resolve().as_uri())
 assert build.count(before)==1;build=build.replace(before,after);buildEdits.append(dict(before=before,after=after))
header='''import {readFileSync as privateRead,writeFileSync as privateWrite} from 'node:fs';
const privateUiCandidates = new Map(CANDIDATES);
const privateUiLoads=[];const privateUiJsonPlugin={name:'private-source-bound-ui-json-admission',enforce:'pre',load(id){const file=id.split('?')[0].replaceAll('\\\\','/').toLowerCase(),path=privateUiCandidates.get(file);if(path){privateUiLoads.push({id,path});privateWrite(LOADS,JSON.stringify(privateUiLoads,null,2));return privateRead(path,'utf8');}}};
'''.replace('CANDIDATES',json.dumps([[str(Path(spec[k])).replace('\\','/').lower(),spec[v]] for k,v in [('source','candidate'),('hostSource','hostCandidate')]]))
before='plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
after='plugins: [privateUiJsonPlugin, mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
assert build.count(before)==1;build=build.replace(before,after);buildEdits.append(dict(before=before,after=after))
(out/'build-candidate.mjs').write_bytes((header.replace('LOADS',json.dumps(str(out/'candidate-loads.json')))+build).encode('utf8'))
manifest=dict(identity='r16-private-ui-json-workbench-functional/1',status='FROZEN_BEFORE_BUILD_OR_WINDOW',brandContract=str(BRAND/'contract.json'),sourceProject=str(prior/'project'),originalProbe=str(prior/'probe.mjs'),probe=str(out/'probe.mjs'),probeEdits=edits,buildSource=str(ROOT/'scripts/build-electron.mjs'),build=str(out/'build-candidate.mjs'),buildEdits=buildEdits,buildHeader=header.replace('LOADS',json.dumps(str(out/'candidate-loads.json'))),buildRoot=str(out/'app/dist/electron'),root=str(out/'project'),out=str(out),cycles=3,framesPerCycle=120,audioPairsPerCycle=32,
 originalCycleAssertionsChanged=False,productChanged=False,qualification='NOT_RUN',scope='Current isolated full Studio build with only source-bound private UI validator/host candidates; original complete first three120frame/32audio/DPI/retirement cycle bodies. No original30-cycle RSS verdict replaced, no paired statistical performance claim.')
(out/'contract.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf8')
files=[ROOT/'scripts/build-electron.mjs',prior/'probe.mjs',BRAND/'contract.json',out/'contract.json',out/'probe.mjs',out/'build-candidate.mjs',Path(__file__),ROOT/'package-lock.json',ROOT/'target/debug/game-runtime.exe',ROOT/'target/debug/ui-runtime-v2.exe',ROOT/'target/debug/studio-host-clock.exe']
files.extend(p for p in (ROOT/'studio').rglob('*') if p.is_file())
(out/'input-bindings.json').write_text(json.dumps({str(p):sha(p) for p in files},indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(out=str(out),contract=str(out/'contract.json'))))
