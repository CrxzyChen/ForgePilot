"""Run original GPU assertions on frozen/current bound executables; no image assertions relaxed."""
import argparse,json,os,re,shutil,subprocess
from pathlib import Path
from sources import ROOT,native_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--binding',required=True);p.add_argument('--baseline',action='store_true');a=p.parse_args()
assert re.fullmatch('[a-z0-9-]+',a.attempt)
out=ROOT/'artifacts/engine-product/N11'/('rendering-owner-gpu-'+a.attempt);out.mkdir(exist_ok=False)
path=ROOT/a.binding;binding=json.loads(path.read_bytes());exe=path.parent/binding['executable']
assert sha(exe)==binding['sha256']
expected=json.loads((ROOT/'artifacts/engine-product/N11/rendering-owner-before-01/native-sources.json').read_bytes()) if a.baseline else native_sources()
assert binding['sources']==expected
cases=[
 'platform::render_pipeline::selection::tests::per_part_order_auxiliary_candidates_cache_and_failure',
 'platform::render_pipeline::owners::gpu_tests::render_quality_tiers_bound_actual_targets',
 'platform::render_pipeline::owners::gpu_tests::module_exports_and_late_scene_resolution',
 'platform::render_pipeline::owners::gpu_tests::inventory_retirement_reentry_and_invalid_exports',
 'multisample_tests::multisample_resize_capture_and_mixed_pipelines',
 'renderer_gpu_shadow_tests::native_shadow_subtexel_pcf_filter',
 'renderer_gpu_shadow_tests::actual_shadow_and_main_passes_absence_and_cancelled_readback',
 'platform::render_pipeline::imaging::tests::hdr_range_exposure_ui_resize_and_retirement',
 'static_resource_tests::terrain_material_graph_pixels_revision_sharing_and_retirement',
 'static_resource_tests::static_resource_invisible_reuse_pressure_and_version_fence',
 'material_graph_gpu_tests::material_graph_native_pixels_cache_failures_and_lifecycle',
 'material_graph_gpu_tests::layered_material_native_pixels_cache_failures_and_lifecycle',
 'water_material_gpu_tests::water_native_images_residency_and_cost',
 'device_recovery::tests::device_recovery_close_prunes_pending_creation',
 'static_resource_tests::device_recovery_recreates_gpu_and_rejects_old_generation',
 'animation_selected_residency_test::selected_residency_cadence_validation_generation_release_budget_and_device',
 'animation_selected_residency_test::animation_upload_test::animation_upload_actual_selected_calls_parity_hold_failure_and_device',
 'animation_selected_residency_test::platform_device_recovery_keeps_verified_cpu_content_and_rebuilds_gpu',
 'content::model_cache_tests::tests::animation_model_cache_hash_capacity_and_release',
 'content::source_cache_tests::tests::animation_source_cache_neutral_pixels_and_validation',
 'animation_selected_residency_test::resources_cpu_leases_survive_device_generation_and_release_explicitly',
]
original_cases=list(cases)
if not a.baseline:cases=[name.replace('platform::','gpu_wgpu::',1) for name in cases]
before=native_sources();write_new(out/'sources.json',before)
originals={}
def input_file(path):
 path=Path(path); originals[str(path)]=sha(path);return path
def refs(value):
 if isinstance(value,dict):
  for k,v in value.items():
   if k=='projectPath' and isinstance(v,str):yield v
   else:yield from refs(v)
 elif isinstance(value,list):
  for v in value:yield from refs(v)
def graph_fixture(source,target):
 target.mkdir()
 files={'graph.json','invalid-graphs.json','snapshot.json','revised-snapshot.json','plain-snapshot.json','graph.glb'}
 for name in list(files):
  if name.endswith('.json'):files.update(refs(json.loads((source/name).read_bytes())))
 for name in files:
  src=(source/name).resolve();assert src.is_relative_to(source.resolve())
  dest=target/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(input_file(src),dest)
manifest=input_file(ROOT/'artifacts/engine-functional/r15-selected-residency-device/run-vbGQjb/device-fixture.json')
selected=json.loads(manifest.read_bytes());selected_root=Path(selected['root']);snapshot=input_file(selected['snapshot'])
neutral=ROOT/'artifacts/engine-functional/r16-original-player-cache-residency/prepared-yg7lx007/case-0/input'
for folder in [selected_root,neutral]:
 for f in folder.rglob('*'):
  if f.is_file():input_file(f)
write_new(out/'method.json',{'scriptSha256':sha(__file__),'binding':a.binding,'bindingSha256':sha(path),'executableSha256':sha(exe),'baseline':a.baseline,'cases':cases,'scope':'Explicit original GPU tests and paired output pixels. Original ignores stay ignored in the full suite. No performance/device-matrix qualification.'})
runs=[]
for index,name in enumerate(cases):
 folder=out/f'case-{index}';folder.mkdir();env={key:str(folder) for key in ['AIGAME_STATIC_RESOURCE_ARTIFACTS','AIGAME_OWNER_EVIDENCE','AIGAME_IMAGING_EVIDENCE']}
 if index in [10,11]:
  source=ROOT/('artifacts/material-graph-20261026' if index==10 else 'artifacts/frontier-landscape-20261103/graph-v2')
  graph_fixture(source,folder/'fixture');env['AIGAME_GRAPH_EVIDENCE' if index==10 else 'AIGAME_LAYER_EVIDENCE']=str(folder/'fixture')
 if index==12:
  source=input_file(ROOT/'artifacts/water-material-20261026/gpu-cases.json');fixture=json.loads(source.read_bytes())
  for case in fixture['cases']:
   snap=input_file(case['snapshot'])
   for name_ref in refs(json.loads(snap.read_bytes())):input_file(Path(fixture['assetRoot'])/name_ref)
  shutil.copyfile(source,folder/'gpu-cases.json');env['AIGAME_WATER_EVIDENCE']=str(folder)
 if index>=13:
  shutil.copytree(selected_root,folder/'selected');shutil.copytree(neutral,folder/'neutral')
  write_new(folder/'fixture.json',{'root':str(folder/'selected'),'snapshot':str(snapshot)})
  env.update(AIGAME_SELECTED_RESIDENCY_FIXTURE=str(folder/'fixture.json'),AIGAME_SELECTED_RESIDENCY_OUTPUT=str(folder/'device'),AIGAME_ANIMATION_SOURCE_FIXTURE=str(folder/'neutral'),AIGAME_ANIMATION_SOURCE_OUTPUT=str(folder/'source'))
 fixed={str(f.relative_to(folder)):sha(f) for f in folder.rglob('*') if f.is_file()}
 command=[str(exe),name,'--ignored','--exact','--test-threads=1'];print('GPU '+str(index)+' '+name,flush=True)
 with (folder/'run.log').open('x',encoding='utf8') as log:
  try:code=subprocess.run(command,cwd=ROOT,env=dict(os.environ,**env),stdout=log,stderr=subprocess.STDOUT,timeout=240).returncode
  except subprocess.TimeoutExpired:code='TIMEOUT'
 text=(folder/'run.log').read_text(encoding='utf8');executed=[{'name':m[1],'status':m[2]} for m in re.finditer(r'^test (.+) \.\.\. (ok|FAILED|ignored[^\r\n]*)$',text,re.M)]
 failures=re.findall(r"thread '[^']+'[^\n]*panicked[\s\S]*?(?=\n\n|\Z)",text)
 row={'originalName':original_cases[index],'name':name,'exit':code,'executed':executed,'status':'PASS' if code==0 and executed==[{'name':name,'status':'ok'}] else 'FAIL','failureSignatures':failures,'fixtureRestored':all((folder/f).exists() and sha(folder/f)==h for f,h in fixed.items()),'command':command,'environment':env,'logSha256':sha(folder/'run.log'),'pixels':{str(f.relative_to(folder)):sha(f) for f in folder.rglob('*.png') if str(f.relative_to(folder)) not in fixed}}
 runs.append(row);write_new(folder/'result.json',row);print(json.dumps({'case':index,'status':row['status'],'pixels':len(row['pixels'])}),flush=True)
unchanged=all(Path(f).exists() and sha(f)==h for f,h in originals.items())
write_new(out/'fixtures.json',originals)
write_new(out/'result.json',{'status':'PASS_SCOPED' if all(r['status']=='PASS' for r in runs) else 'FAIL_WITH_EXPLICIT_CASE_RESULTS','baseline':a.baseline,'runs':runs,'sourcesUnchanged':before==native_sources(),'executableUnchanged':sha(exe)==binding['sha256'],'originalFixturesUnchanged':unchanged,'scope':'Compare exact case statuses/failure messages and generated PNG bytes with frozen counterpart. Report existing failures without reducing original assertions.'})
assert unchanged
print('RESULT '+str(out),flush=True)
