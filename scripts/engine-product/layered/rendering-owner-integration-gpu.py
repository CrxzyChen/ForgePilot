"""Pair original cross-owner/controller/UI GPU tests on source-bound binaries."""
import argparse,json,os,re,subprocess
from pathlib import Path
from sources import ROOT,native_sources,sha,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--player',required=True);p.add_argument('--server');p.add_argument('--baseline',action='store_true');a=p.parse_args()
assert re.fullmatch('[a-z0-9-]+',a.attempt)
out=ROOT/('artifacts/engine-product/N11/rendering-owner-integration-gpu-'+a.attempt);out.mkdir(exist_ok=False)
expected=json.loads((ROOT/'artifacts/engine-product/N11/rendering-owner-before-01/native-sources.json').read_bytes()) if a.baseline else native_sources()
bindings={}
for key,path in [('player',a.player),('server',a.server or a.player)]:
 f=ROOT/path;d=json.loads(f.read_bytes());exe=f.parent/d['executable'];assert sha(exe)==d['sha256'] and d['sources']==expected
 bindings[key]={'path':path,'sha256':sha(f),'exe':str(exe),'binarySha256':sha(exe)}
rows=[
 ('controller_gpu_diagnostics::tests::actual_compute_queries_preserve_work_and_retire_requests','server',None),
 ('controller_gpu_diagnostics::tests::actual_resident_observation_preserves_vertices_work_and_held_cadence','player','rendering_actual_resident_observation_preserves_vertices_work_and_held_cadence::actual_resident_observation_preserves_vertices_work_and_held_cadence'),
 ('controller_upload_events::tests::controller_upload_actual_gpu_cold_hot_held_selected_failure_device_and_output_parity','player','rendering_controller_upload_actual_gpu_cold_hot_held_selected_failure_device_and_output_parity::controller_upload_actual_gpu_cold_hot_held_selected_failure_device_and_output_parity'),
 ('controller_material_upload_tests::controller_material_actual_gpu_borrowed_geometry_mips_parity_failure_and_device','server',None),
 ('frame_upload_tests::frame_upload_actual_gpu_calls_cache_parity_failure_and_device','player',None),
 ('render_service_owner::ui_restore_gpu_tests::replacement_transfers_admitted_ui_textures_without_upload_or_old_cpu_leases','player',None),
 ('render_service_owner::ui_restore_gpu_tests::replacement_retires_changed_ui_and_closes_retained_textures_without_new_context','player',None),
 ('mesh_upload_events::tests::mesh_upload_actual_gpu_outputs_shared_settings_failure_and_device','server',None),
 ('static_upload_events::tests::static_upload_actual_gpu_cold_warm_shared_revision_failure_and_device','server',None),
]
fixture=ROOT/'artifacts/engine-functional/r17-controller-upload-events/fixture-3s39lc/render-animation-4/controller.player.json'
ui_fixture=ROOT/'artifacts/engine-functional/r16-player-lifecycle-dpi150/run-9m3adY/fixture/neutral-ui-audio/lifecycle.player.json'
inputs={str(f):sha(f) for parent in [fixture.parent,ui_fixture.parent] for f in parent.rglob('*') if f.is_file()}
roots=[ROOT/'artifacts/engine-functional'/n for n in ['r17-frame-upload-events','r17-controller-upload-events','r17-controller-material-upload','r17-mesh-upload-events','r17-static-upload-events']]
write_new(out/'method.json',{'scriptSha256':sha(__file__),'bindings':bindings,'baseline':a.baseline,'cases':rows,'fixture':str(fixture),'uiFixture':str(ui_fixture),'scope':'Original unchanged assertions; actual resident GPU and host/UI replacement. No performance/device matrix qualification.'})
before=native_sources();write_new(out/'sources.json',before);runs=[]
for index,(origin,key,current) in enumerate(rows):
 name=origin if a.baseline else current or origin;exe=bindings['player' if a.baseline else key]['exe'];folder=out/f'case-{index}';folder.mkdir()
 existing={str(f):sha(f) for root in roots for f in root.rglob('*.png')}
 env=dict(os.environ,AIGAME_CONTROLLER_GPU_FIXTURE=str(fixture),AIGAME_FRAME_UI_PACKAGE=str(ui_fixture),AIGAME_UI_RESTORE_TRANSFER_ARTIFACTS=str(folder))
 command=[exe,name,'--ignored','--exact','--test-threads=1'];print('GPU integration',index,name,flush=True)
 with (folder/'run.log').open('x',encoding='utf8') as log:
  try:code=subprocess.run(command,cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT,timeout=240).returncode
  except subprocess.TimeoutExpired:code='TIMEOUT'
 text=(folder/'run.log').read_text(encoding='utf8');executed=[{'name':m[1],'status':m[2]} for m in re.finditer(r'^test (.+) \.\.\. (ok|FAILED|ignored[^\r\n]*)$',text,re.M)]
 pixels={str(f.relative_to(folder)):sha(f) for f in folder.rglob('*.png')};created=[]
 for root in roots:
  for f in root.rglob('*.png'):
   if str(f) not in existing:
    rel=f.relative_to(root);label=root.name+'/'+Path(*rel.parts[1:]).as_posix();assert label not in pixels,(label,f)
    pixels[label]=sha(f);created.append(str(f))
 failures=re.findall(r"thread '[^']+'[^\n]*panicked[\s\S]*?(?=\n\n|\Z)",text)
 row={'originalName':origin,'name':name,'status':'PASS' if code==0 and executed==[{'name':name,'status':'ok'}] else 'FAIL','exit':code,'executed':executed,'failureSignatures':failures,'command':command,'logSha256':sha(folder/'run.log'),'pixels':pixels,'createdPixelPaths':created}
 write_new(folder/'result.json',row);runs.append(row);print({'case':index,'status':row['status'],'pixels':len(pixels)},flush=True)
unchanged=all(Path(f).is_file() and sha(f)==h for f,h in inputs.items());write_new(out/'fixtures.json',inputs)
write_new(out/'result.json',{'status':'PASS_SCOPED' if all(r['status']=='PASS' for r in runs) else 'FAIL_WITH_EXPLICIT_CASE_RESULTS','runs':runs,'baseline':a.baseline,'sourcesUnchanged':before==native_sources(),'originalFixturesUnchanged':unchanged,'executablesUnchanged':all(sha(d['exe'])==d['binarySha256'] for d in bindings.values())});assert unchanged
print('RESULT',str(out),flush=True)
