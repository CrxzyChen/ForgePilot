import copy, hashlib, json, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
 with Path(p).open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
paths=[ROOT/'artifacts/engine-functional/R17/product-version/run-xgU9Af/result.json',ROOT/'artifacts/engine-functional/R17/product-version/run-rlRjkn/result.json',(ROOT/sys.argv[1]).resolve()]
reports=list(map(read,paths));initial,baseline,final=reports
assert initial['status']=='FAIL' and len(initial['failures'])==2
assert all('SCRIPT_API_CONTRACT_MISSING' in c['error'] for c in initial['failures'])
assert baseline['status']=='FAIL' and [c['status'] for c in baseline['cases']]==['FAIL','PASS']
assert final['status']=='PASS' and len(final['cases'])==2 and not final['failures']
assert all(not r['skips'] and not r['changedInputs'] for r in reports)
raw=lambda report:read(next(p for p in report['artifactHashes'] if p.endswith('observations.json')))
old,rows=raw(baseline),raw(final)
version=read(ROOT/'package.json')['version']
assert len(old[0]['projects'])==len(old[1]['projects'])==3
assert len(old[0]['mismatches'])==7 and not old[1]['mismatches']
assert all(m['actual']==old[0]['info']['electron'] and m['expected']==version for m in old[0]['mismatches'])
def validate(value):
 assert [r['id'] for r in value]==['file-entry','directory-entry']
 for row in value:
  assert row['status']=='PASS' and row['applicationExit']==dict(code=0,signal=None)
  assert row['info']['version']==row['expectedVersion']==version
  assert row['info']['electron']!=version and not row['mismatches']
  assert [p['preset'] for p in row['projects']]==['empty-2d','empty-3d','empty']
  for p in row['projects']:
   assert p['manifest']['engine']['version']==p['build']['engineVersion']==version
   assert p['build']['profile']=='development' and p['buildMs']<=60000
   assert p['codex']['threadId'] is None and p['codex']['status']=='error'
   assert '缺少内置 Codex' in p['codex']['error']
validate(rows)
controls=[]
for name,change in [('electron-in-app-version',lambda r:r[0]['info'].__setitem__('version',r[0]['info']['electron'])),('wrong-manifest',lambda r:r[1]['projects'][1]['manifest']['engine'].__setitem__('version','invalid')),('wrong-build-version',lambda r:r[0]['projects'][2]['build'].__setitem__('engineVersion','invalid')),('missing-preset',lambda r:r[1]['projects'].pop())]:
 corrupted=copy.deepcopy(rows);change(corrupted)
 try:validate(corrupted)
 except AssertionError:controls.append(dict(id=name,status='REJECTED'))
 else:raise AssertionError('Accepted corrupted metadata: '+name)
bindings={}
def bind(p,h=None):
 p=str(Path(p).resolve());h=h or sha(p)
 assert p not in bindings or bindings[p]==h
 bindings[p]=h
for path,report in zip(paths,reports):
 bind(path)
 for p,h in report['hashes'].items():bind(path.parent/report['sourceSnapshots'][p],h)
 for p,h in report['artifactHashes'].items():bind(p,h)
for p,h in final['hashes'].items():bind(p,h)
main='studio/electron/main.ts';main_key=next(p for p in baseline['sourceSnapshots'] if (ROOT/p).resolve()==(ROOT/main).resolve());before=(paths[1].parent/baseline['sourceSnapshots'][main_key]).read_text(encoding='utf-8');after=(ROOT/main).read_text(encoding='utf-8')
assert before.count('app.getVersion()')==3
assert after==before.replace("import { dispatchPlayerDiagnostic } from './player-diagnostic-bridge.ts';","import { dispatchPlayerDiagnostic } from './player-diagnostic-bridge.ts';\nimport workspacePackage from '../../package.json' with { type: 'json' };").replace('app.getVersion()','workspacePackage.version')
assert 'electron: process.versions.electron' in after
packaging=(ROOT/'scripts/package-studio-windows.mjs').read_text(encoding='utf-8')
assert 'version: workspacePackage.version' in packaging and "main: 'dist/electron/main/main.js'" in packaging
guard_path=ROOT/'artifacts/r10-architecture/P68-01/run-h0Nkfq/result.json';guard=read(guard_path)
assert guard['status']=='PASS' and len(guard['cases'])==4
bind(guard_path)
for p in [__file__,ROOT/'artifacts/engine-functional/r17-product-version/executions.json']:bind(p)
def check(item):
 p,h=item
 assert sha(p)==h,p
with ThreadPoolExecutor(max_workers=4) as pool:list(pool.map(check,bindings.items()))
out=Path(tempfile.mkdtemp(prefix='record-',dir=ROOT/'artifacts/engine-functional/r17-product-version'))
r=dict(identity='r17-product-version-record/1',status='SCOPED_PRODUCT_VERSION_FIXED',contract='docs/design/R17-PRODUCT-VERSION-v1.json',scope='Product package version embedded in real main module now supplies application version, new-project engine version and game-build engine version across file and package-directory Electron entry modes. Runtime Electron version remains separate. Production chooser/create/build IPC exercised; native chooser is an owned-directory fixture adapter, sidecar absent and no AI conversations.',productVersion=version,launchModes=2,versionAssertions=14,createdProjects=6,developmentBuilds=6,baselineVersionMismatches=7,baselineReceipts=[str(p) for p in paths[:2]],finalReceipt=str(paths[-1]),dependencyGuardCases=4,productChanges={main:sha(ROOT/main)},bindings=bindings,corruptionControls=controls,limitations=['Directory entry is not an installed/released application; packaging version wiring inspected statically only. No installation/publication.', 'Directory dialog fixture is not native-dialog permission/UI coverage. No AI service or conversation started.', 'No historical project or build-report migration. Prior 72-operation GUI journey remains historical after main-module metadata change; this check does not reaccept performance, full solver state or GPU attribution.', 'Formal 33/48, R16 dependency and second physical audio deferral unchanged.'],qualification='NOT_RUN',formalAdmission=False)
write(out/'record.json',r);print(json.dumps(dict(path=str(out/'record.json'),sha256=sha(out/'record.json'),bindings=len(bindings),controls=len(controls),status=r['status'])))
