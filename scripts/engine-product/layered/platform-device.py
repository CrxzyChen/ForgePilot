"""Run original device assertions explicitly, with pinned fixture and current sources."""
from pathlib import Path
import argparse,json,os,re,shutil,subprocess
from sources import ROOT,native_sources,write_new,sha

p=argparse.ArgumentParser();p.add_argument('attempt');a=p.parse_args()
assert re.fullmatch('[a-z0-9-]+',a.attempt)
out=ROOT/'artifacts/engine-product/N11'/('platform-device-'+a.attempt)
out.mkdir(parents=True,exist_ok=False)
prior=ROOT/'artifacts/engine-functional/R15/selected-residency-device/run-ngjUrF/result.json'
manifest=ROOT/'artifacts/engine-functional/r15-selected-residency-device/run-vbGQjb/device-fixture.json'
gate=json.loads(prior.read_bytes());assert gate['status']=='PASS'
known={**gate['hashes'],**gate['artifactHashes']}
assert sha(manifest)==known[str(manifest)]
fixture=json.loads(manifest.read_bytes());source=Path(fixture['root']);snapshot=Path(fixture['snapshot'])
inputs=[manifest,snapshot,*[p for p in source.rglob('*') if p.is_file()]]
for item in inputs: assert sha(item)==known[str(item)],str(item)
copied=out/'fixture';shutil.copytree(source,copied)
local=out/'fixture.json';write_new(local,{'root':str(copied),'snapshot':str(snapshot)})
fixture_before={str(p):sha(p) for p in copied.rglob('*') if p.is_file()}
environment={'AIGAME_STATIC_RESOURCE_ARTIFACTS':str(out),'AIGAME_SELECTED_RESIDENCY_FIXTURE':str(local),'AIGAME_SELECTED_RESIDENCY_OUTPUT':str(out/'selected-device')}
cases=[
 ('ai-game-platform-drivers','--lib',None,'graphics::tests::dx12_without_native_validation_rejects_invalid_resources_and_shaders'),
 ('ai-game-player','--bin','ai-game-player','static_resource_tests::device_recovery_recreates_gpu_and_rejects_old_generation'),
 ('ai-game-player','--bin','ai-game-player','device_recovery::tests::device_recovery_close_prunes_pending_creation'),
 ('ai-game-player','--bin','ai-game-player','animation_selected_residency_test::selected_residency_cadence_validation_generation_release_budget_and_device'),
 ('ai-game-player','--bin','ai-game-player','animation_selected_residency_test::platform_device_recovery_keeps_verified_cpu_content_and_rebuilds_gpu'),
]
before=native_sources();write_new(out/'sources.json',before)
write_new(out/'method.json',{'scriptSha256':sha(__file__),'collectorSha256':sha(Path(__file__).with_name('sources.py')),'environmentOverrides':environment,
 'fixtureInputs':{str(p):sha(p) for p in [prior,*inputs,local]},'fixtureScope':'Original hash-verified content fixture copied locally; no historical engine acceptance or fresh SDK execution inferred.',
 'cases':cases,'ignoredPolicy':'Four original ignored identities and one new focused recovery test executed explicitly; original failures and remaining ignored cases stay unqualified.'})
runs=[]
for index,(package,kind,target,name) in enumerate(cases):
 command=['cargo','test','--locked','--offline','-p',package,kind,*([target] if target else []),name,'--','--ignored','--exact','--test-threads=1']
 print('DEVICE '+name,flush=True)
 log=out/f'{index}.log'
 with log.open('x',encoding='utf8') as stream:
  try:
   result=subprocess.run(command,cwd=ROOT,stdout=stream,stderr=subprocess.STDOUT,env=dict(os.environ,**environment),timeout=600)
   code=result.returncode
  except subprocess.TimeoutExpired: code='TIMEOUT'
 text=log.read_text(encoding='utf8')
 executed=[{'name':m[1],'status':m[2]} for m in re.finditer(r'^test (.+) \.\.\. (ok|FAILED|ignored[^\r\n]*)$',text,re.M)]
 paths=re.findall(r'^\s*Running .+\(([^\r\n]+\.exe)\)',text,re.M)
 binaries={str(ROOT/path):sha(ROOT/path) for path in paths}
 passed=code==0 and executed==[{'name':name,'status':'ok'}] and len(binaries)==1 and bool(re.search(r'test result: ok\. 1 passed; 0 failed; 0 ignored;',text))
 row={'name':name,'status':'PASS' if passed else 'FAIL','command':command,'exit':code,'executed':executed,'binaries':binaries,'logSha256':sha(log)}
 runs.append(row);write_new(out/f'{index}.json',row);print(json.dumps({'name':name,'status':row['status']}),flush=True)
after=native_sources()
fixture_after={str(p):sha(p) for p in copied.rglob('*') if p.is_file()}
details={};detail_errors=[]
try:
 device=json.loads((out/'device-recovery/result.json').read_bytes())
 assert device['correctness']=='PASS' and [g['generation'] for g in device['generations']]==[1,2,3,4]
 assert all(g['reads']==g['decodes']==g['uploads']==1 for g in device['generations'])
 pool=json.loads((out/'recovery-close.json').read_bytes());assert pool['active']==pool['queued']==0
 details.update(device=device,pool=pool)
except Exception as error: detail_errors.append({'slice':'recovery','error':repr(error)})
try:
 selected=json.loads((out/'selected-device/selected-residency-gpu.json').read_bytes())
 assert selected['status']=='PASS' and len(selected['scenarios'])==4
 assert [r['cadence'] for r in selected['scenarios'][:3]]==[1,2,4]
 assert selected['scenarios'][3]['actualDeviceGeneration']==2 and selected['scenarios'][3]['deviceAdditionalCpuReads']==0 and selected['scenarios'][3]['deviceGpuReuploads']==4
 parity=json.loads((out/'selected-device/empty-submission-parity.json').read_bytes())
 assert parity['status']=='PASS' and parity['pixelsExact'] and len(parity['records'])==4
 details.update(selected=selected,submissionParity=parity)
except Exception as error: detail_errors.append({'slice':'original-selected','error':repr(error)})
try:
 focused=json.loads((out/'selected-device/platform-cpu-device-recovery.json').read_bytes())
 assert focused['status']=='PASS' and focused['actualDeviceGeneration']==2
 assert focused['sourceReads']==focused['sourceParses']==1 and focused['meshReads']==focused['meshDecodes']==focused['deviceGpuReuploads']==4
 assert focused['coldChangedBytesRejected'] and focused['publishedCpuVersionRetained'] and focused['explicitReleaseBytes']==0
 details['focusedCpuRecovery']=focused
except Exception as error: detail_errors.append({'slice':'focused-cpu-recovery','error':repr(error)})
passed=all(r['status']=='PASS' for r in runs) and before==after and fixture_before==fixture_after and not detail_errors
write_new(out/'result.json',{'version':'n11-platform-device/2','status':'PASS_SCOPED' if passed else 'FAIL','runs':runs,'sourcesUnchanged':before==after,'mismatches':[p for p in before.keys()|after.keys() if before.get(p)!=after.get(p)],'fixtureRestored':fixture_before==fixture_after,'details':details,'detailErrors':detail_errors,'scope':'Explicit real-device correctness slices; no ordinary window, physical device loss, all-ignored, other-device or performance qualification.'})
print('RESULT '+str(out)+' '+('PASS_SCOPED' if passed else 'FAIL'),flush=True)
raise SystemExit(0 if passed else 1)
