"""Paired original device/cache cases plus the CPU-owner recovery regression."""
import argparse,json,os,re,shutil,subprocess
from pathlib import Path
from sources import ROOT,native_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--binding');a=p.parse_args()
assert re.fullmatch('[a-z0-9-]+',a.attempt)
out=ROOT/'artifacts/engine-product/N11'/('resources-device-'+a.attempt);out.mkdir(exist_ok=False)
baseline=not a.binding
if baseline:
    frozen=ROOT/'artifacts/engine-product/N11/resources-before-01'
    binding=json.loads((frozen/'freeze.json').read_bytes());exe=frozen/'player-tests.exe'
    assert sha(exe)==binding['testExecutableSha256']
else:
    path=ROOT/a.binding;binding=json.loads(path.read_bytes());exe=path.parent/binding['executable']
    assert sha(exe)==binding['sha256'] and binding['sources']==native_sources()
manifest=ROOT/'artifacts/engine-functional/r15-selected-residency-device/run-vbGQjb/device-fixture.json'
selected=json.loads(manifest.read_bytes());selected_root=Path(selected['root']);snapshot=Path(selected['snapshot'])
neutral=ROOT/'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/case-0/input'
inputs=[manifest,snapshot,*[p for p in selected_root.rglob('*') if p.is_file()],*[p for p in neutral.rglob('*') if p.is_file()]]
cases=[
 ('device_recovery::tests::device_recovery_close_prunes_pending_creation',None),
 ('static_resource_tests::device_recovery_recreates_gpu_and_rejects_old_generation',None),
 ('animation_selected_residency_test::selected_residency_cadence_validation_generation_release_budget_and_device',None),
 ('animation_selected_residency_test::animation_upload_test::animation_upload_actual_selected_calls_parity_hold_failure_and_device',None),
 ('animation_selected_residency_test::platform_device_recovery_keeps_verified_cpu_content_and_rebuilds_gpu',None),
 ('animation_model_cache::tests::animation_model_cache_hash_capacity_and_release','content::model_cache_tests::tests::animation_model_cache_hash_capacity_and_release'),
 ('animation_source_cache::tests::animation_source_cache_neutral_pixels_and_validation','content::source_cache_tests::tests::animation_source_cache_neutral_pixels_and_validation'),
]
if not baseline:cases.append(('animation_selected_residency_test::resources_cpu_leases_survive_device_generation_and_release_explicitly',None))
before=native_sources();write_new(out/'sources.json',before)
write_new(out/'method.json',{'scriptSha256':sha(__file__),'executable':str(exe),'executableSha256':sha(exe),'binding':a.binding or 'artifacts/engine-product/N11/resources-before-01/freeze.json','baseline':baseline,'fixtures':{str(p):sha(p) for p in inputs},'cases':cases,'scope':'Original ignored identities explicitly executed against copied fixed content, with one additional CPU-owner test in candidate. No ordinary-window or full-device-matrix qualification.'})
runs=[]
for index,(original,mapped) in enumerate(cases):
    name=original if baseline else mapped or original
    folder=out/f'case-{index}';folder.mkdir()
    shutil.copytree(selected_root,folder/'selected');shutil.copytree(neutral,folder/'neutral')
    write_new(folder/'fixture.json',{'root':str(folder/'selected'),'snapshot':str(snapshot)})
    fixture_before={str(p):sha(p) for d in ['selected','neutral'] for p in (folder/d).rglob('*') if p.is_file()}
    env={'AIGAME_STATIC_RESOURCE_ARTIFACTS':str(folder),'AIGAME_SELECTED_RESIDENCY_FIXTURE':str(folder/'fixture.json'),'AIGAME_SELECTED_RESIDENCY_OUTPUT':str(folder/'device'),'AIGAME_ANIMATION_SOURCE_FIXTURE':str(folder/'neutral'),'AIGAME_ANIMATION_SOURCE_OUTPUT':str(folder/'source')}
    command=[str(exe),name,'--ignored','--exact','--test-threads=1']
    print('DEVICE '+name,flush=True)
    with (folder/'run.log').open('x',encoding='utf8') as log:
        try:code=subprocess.run(command,cwd=ROOT,env=dict(os.environ,**env),stdout=log,stderr=subprocess.STDOUT,timeout=180).returncode
        except subprocess.TimeoutExpired:code='TIMEOUT'
    text=(folder/'run.log').read_text(encoding='utf8')
    executed=[{'name':m[1],'status':m[2]} for m in re.finditer(r'^test (.+) \.\.\. (ok|FAILED|ignored[^\r\n]*)$',text,re.M)]
    fixture_after={str(p):sha(p) for d in ['selected','neutral'] for p in (folder/d).rglob('*') if p.is_file()}
    row={'original':original,'actual':name,'exit':code,'executed':executed,'status':'PASS' if code==0 and executed==[{'name':name,'status':'ok'}] else 'FAIL','fixtureRestored':fixture_before==fixture_after,'command':command,'environment':env,'logSha256':sha(folder/'run.log')}
    runs.append(row);write_new(folder/'result.json',row);print(json.dumps({'case':index,'status':row['status']}),flush=True)
after=native_sources()
write_new(out/'result.json',{'status':'PASS_SCOPED' if all(r['status']=='PASS' for r in runs) else 'FAIL_WITH_EXPLICIT_CASE_RESULTS','baseline':baseline,'runs':runs,'sourcesUnchanged':before==after,'executableUnchanged':sha(exe)==(binding['testExecutableSha256'] if baseline else binding['sha256']),'scope':'Pair failures against baseline; never infer all ignored cases pass from successful focused recovery.'})
print('RESULT '+str(out),flush=True)
