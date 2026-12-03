"""N12-12 verifies exact source reuse and audits actual retired owners."""
from pathlib import Path
import json,sys,zipfile,subprocess
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,native_sources,host_sources,sha,write_new
attempt=sys.argv[1];out=ROOT/'artifacts/engine-product/N12'/('vertical-audit-'+attempt);out.mkdir()
base=ROOT/'artifacts/engine-product/N12/vertical-before-02'
native=native_sources();host=host_sources()
assert native==json.loads((base/'native.json').read_bytes())
assert host==json.loads((base/'host.json').read_bytes())
baseline=json.loads((ROOT/'artifacts/engine-product/N12/desktop-platforms-validation-04/assessment.json').read_bytes())
reuse={}
for key in ['rust','ordinary','privacy-rendering-api','privacy-providers','privacy-window','privacy-fonts','privacy-input','privacy-rendering-tiers','frozenAssertions']+['adr-'+g for g in ['contracts','compiler','host','world','guest','composition','presentation','guard']]:
 row=baseline['evidence'][key];p=ROOT/row['path'];assert sha(p)==row['sha256'],key
 report=json.loads(p.read_bytes());assert report['status']=='PASS',key
 for path,digest in report.get('hashes',{}).items():assert sha(ROOT/path)==digest,(key,path)
 reuse[key]=row
# The original ordinary analysis additionally validates every run fixed input and binary.
analysis=ROOT/'artifacts/engine-product/N11/ordinary/vertical-current-source-01-analysis.json'
assert not analysis.exists()
subprocess.run([sys.executable,'scripts/engine-product/layered/analyze.py','n12-desktop-platforms-player-04','n12-desktop-platforms-studio-04','--output',str(analysis)],cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
assert json.loads(analysis.read_bytes())['status']=='PASS'
controls=[]
with zipfile.ZipFile(base/'source.zip') as z:
 for suite in ['physics','navigation']:
  path=f'scripts/engine-product/{suite}/ordinary.mjs';old=z.read(path).decode().replace('\r\n','\n');current=(ROOT/path).read_text(encoding='utf8')
  start=old.index('const processes=()=>');end=old.index('\nconst preflight=',start)
  old_process=old[start:end]
  helper=(ROOT/'scripts/engine-product/desktop-platforms/processes.mjs').read_text(encoding='utf8')
  assert "assert.equal(r.status,0,r.stderr)" in old_process and "assert.equal(r.status,0,r.stderr)" in helper
  # All changes are this explicit old-owner transfer and the Python executable selection.
  expected=old[:start]+'const processes=currentNativeProcesses;'+old[end:]
  expected=expected.replace("spawnSync('python',['-c'","spawnSync(process.platform==='win32'?'python':'python3',['-c'")
  imported=f"import {{{'physicsFixture' if suite=='physics' else 'navigationFixture'}}} from './fixture.mjs';"
  expected=expected.replace(imported,imported+"\nimport {currentNativeProcesses} from '../desktop-platforms/processes.mjs';")
  assert expected==current,path
  fixture=f'scripts/engine-product/{suite}/fixture.mjs';assert z.read(fixture)==(ROOT/fixture).read_bytes()
  controls.append({'path':path,'businessBytesPreserved':True,'fixtureBytesPreserved':True,'transferredAssertion':'assert.equal(r.status,0,r.stderr)','owner':'scripts/engine-product/desktop-platforms/processes.mjs'})
layers=json.loads((ROOT/'artifacts/engine-product/N11/boundaries-tKGwO9/result.json').read_bytes())
retired=layers['cases'][0]['details']['retiredPaths']
for path in retired:
 p=ROOT/path
 assert not p.exists() or (p.is_dir() and not any(q.is_file() for q in p.rglob('*'))),path
assert not (ROOT/'crates/script-host').exists() and not (ROOT/'studio/runtime').exists()
kept=[
 {'path':'crates/servers/text/src/legacy.rs','reason':'Existing builtin-font/legacy UI contract, one Text owner; project-font path is separately versioned.'},
 {'path':'crates/servers/rendering/src/features.rs','reason':'Undeclared feature policy is the original strict legacy contract; required features never silently fall back.'},
 {'path':'crates/servers/physics/src/checkpoint_extended.rs','reason':'Old primitive checkpoint versions remain strict; compound/joint versions are separately validated.'},
 {'path':'crates/servers/storage/src/container.rs','reason':'Partition supplements wrap one original Runtime payload; not a duplicate persistence implementation.'},
 {'path':'crates/engine-application/src/persistence/candidate.rs','reason':'One Runtime restore candidate and explicit original payload version; no second World owner.'},
]
for row in kept:assert (ROOT/row['path']).is_file();row['sha256']=sha(ROOT/row['path'])
write_new(out/'result.json',{'status':'PASS','nativeInputs':len(native),'hostInputs':len(host),'exactNativeAndHostUnchanged':True,'reusedCurrentEvidence':reuse,'ordinaryReanalysis':{'path':str(analysis.relative_to(ROOT)),'sha256':sha(analysis)},'originalRunnerTransfers':controls,'retiredPathsChecked':retired,'retiredRuntimeForwardersAbsent':True,'retainedVersionContracts':kept,'scope':'Exact native/Host source and original assertions retained. N12-12 changes test orchestration and documentation only. Reused current functional gates do not qualify devices/performance.'})
print('PASS exact native/Host reuse, original ordinary reanalysis, runner transfers and',len(retired),'retired paths')
