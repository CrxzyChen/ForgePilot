"""Derive scoped controller actors without modifying measured predecessor scripts."""
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
source=(ROOT/'scripts/engine/measure-r17-player-upload-resource-pair.py').read_text(encoding='utf8')
source=source.replace('r17-upload-2d-texture-pair','r17-upload-controller-mixed-pair')
source=source.replace("'expectedResources':expected_resources", "'expectedResources':expected_resources,'expectedController':fixture['expectedController']")
source=source.replace("data['dynamicPayloadBytes'][profile['readiness']['dynamicPayload']]>0", "all(data['dynamicPayloadBytes'][key]>0 for key in profile['readiness']['dynamicPayloads'])")
needle="  row['coldReadinessMs']=(time.perf_counter_ns()-readiness_start)/1e6"
addition='''  row['controllerReady']=call('read-controller-gpu','ready:controller-gpu')
  observation=row['controllerReady'];assert observation['reply']['status']=='CONTROLLER_GPU_OBSERVED',observation['reply']
  controller=observation['reply']['data'];expected=fixture['expectedController']
  assert controller['format']=='native-player-controller-gpu/1' and controller['resources']==expected['resources']
  assert controller['source']['session']==data['sourceSession'] and controller['source']['scene']==expected['sceneId'] and controller['source']['revision']
  assert controller['source']['tick']>=data['sourceTick'] and controller['deviceGeneration']==data['deviceGeneration']
  updated=controller['updatedInstances'];assert 0<len(updated)<=32 and len(set(updated))==len(updated) and set(updated)<=set(expected['instances'])
  assert controller['partDeformations']==len(updated)*4
  assert [p['stage'] for p in controller['passes']]==['morph-skin','validate-pack']
  for p in controller['passes']:
   assert int(p['rawEnd'])>=int(p['rawStart']) and abs(p['durationMs']-(int(p['rawEnd'])-int(p['rawStart']))*controller['timestampPeriodNs']/1e6)<1e-9
  assert int(controller['passes'][0]['rawEnd'])<=int(controller['passes'][1]['rawStart'])
  assert len(json.dumps(controller,separators=(',',':')).encode())<=16384 and observation['replyBytes']<=540672
'''+needle
assert needle in source;source=source.replace(needle,addition)
destination=ROOT/'scripts/engine/measure-r17-player-upload-controller-pair.py';assert not destination.exists();destination.write_text(source,encoding='utf8')
source=(ROOT/'scripts/engine/verify-r17-player-upload-resource-pair.py').read_text(encoding='utf8')
source=source.replace('r17-upload-2d-texture-pair','r17-upload-controller-mixed-pair')
start=source.index('   if actual==ROOT/');end=source.index('   assert sha(actual)==h,p;',start);source=source[:start]+source[end:]
source=source.replace("['sprite-atlas','texture-64']", "['controller','mixed-controller-sprites']")
source=source.replace("fixture['preset']['sprites']==64", "fixture['preset']['actors']==32 and fixture['preset']['parts']==4 and fixture['preset']['skins']==128 and fixture['preset']['staticDrawables']==512")
start=source.index("assert len(preactor['expectedResources'])");end=source.index('rows=[];groups=[]',start)
source=source[:start]+'''assert preactor['expectedController']==fixture['expectedController']
assert len(preactor['expectedResources'])==(6 if profile['preset']['sprites'] else 5)
for r in preactor['expectedResources']:assert sha(Path(fixture['root'])/r['path'])==r['sha256']
'''+source[end:]
source=source.replace("d['dynamicPayloadBytes']['spriteInstances']>0", "all(d['dynamicPayloadBytes'][key]>0 for key in profile['readiness']['dynamicPayloads'])")
needle="  slots=row['slots'];assert len(slots)==108"
addition='''  observation=row['controllerReady'];controller=observation['reply']['data'];expected=fixture['expectedController']
  assert observation['request']['operation']['op']=='read-controller-gpu' and observation['reply']['status']=='CONTROLLER_GPU_OBSERVED'
  assert readiness[-1]['receivedNs']<=observation['startedNs']<=observation['receivedNs']<=row['windowBefore']['observedNs']
  assert controller['format']=='native-player-controller-gpu/1' and controller['resources']==expected['resources']
  last=readiness[-1]['reply']['data'];assert controller['source']['session']==last['sourceSession'] and controller['source']['scene']==expected['sceneId'] and controller['source']['revision']
  assert controller['source']['tick']>=last['sourceTick'] and controller['deviceGeneration']==last['deviceGeneration']
  updated=controller['updatedInstances'];assert 0<len(updated)<=32 and len(set(updated))==len(updated) and set(updated)<=set(expected['instances'])
  assert controller['partDeformations']==len(updated)*4 and [p['stage'] for p in controller['passes']]==['morph-skin','validate-pack']
  for p in controller['passes']:assert int(p['rawEnd'])>=int(p['rawStart']) and abs(p['durationMs']-(int(p['rawEnd'])-int(p['rawStart']))*controller['timestampPeriodNs']/1e6)<1e-9
  assert int(controller['passes'][0]['rawEnd'])<=int(controller['passes'][1]['rawStart']) and len(json.dumps(controller,separators=(',',':')).encode())<=16384
'''+needle
assert needle in source;source=source.replace(needle,addition)
source=source.replace("all_calls=readiness+", "all_calls=readiness+[row['controllerReady']]+")
source=source.replace("'windows':[row['windowBefore'],row['windowAfter']]", "'windows':[row['windowBefore'],row['windowAfter']],'controllerReady':row['controllerReady'],'readyResourceData':readiness[-1]['reply']['data']")
source=source.replace("'readinessRequests':sum(len(r['readiness']) for r in rows)", "'readinessRequests':sum(len(r['readiness']) for r in rows),'controllerGpuReadyRequests':6")
source=source.replace("'r17-upload-resource-pair-verification/1'", "'r17-upload-controller-pair-verification/1'")
destination=ROOT/'scripts/engine/verify-r17-player-upload-controller-pair.py';assert not destination.exists();destination.write_text(source,encoding='utf8')
print('Created controller actor and independent raw-sample verifier')
