"""Ordinary controller submission queries, retaining the prior native actor checks."""
from pathlib import Path

original = Path('scripts/engine/check-r17-player-gpu-diagnostics.py')
source = original.read_text(encoding='utf-8')
source = source.replace("r17-player-gpu-diagnostics'", "r17-controller-gpu-diagnostics'")
source = source.replace('R17-PLAYER-GPU-DIAGNOSTICS-v1.json', 'R17-CONTROLLER-GPU-DIAGNOSTICS-v1.json')
source = source.replace('native-player-control/3', 'native-player-control/6')
source = source.replace('native-player-gpu-observation/1', 'native-player-gpu-observation/2')
source = source.replace('native-player-renderer-resources/1', 'native-player-renderer-resources/2')
source = source.replace('r17-player-gpu-diagnostics-probe/1', 'r17-controller-gpu-diagnostics-probe/1')
anchor = "  row['gpuSnapshots']=gpu"
assert source.count(anchor) == 1
source = source.replace(anchor, anchor + '''
  controller=[]
  for index in range(2):
   reply=call({**request,'requestId':f'controller:{index}','operation':{'op':'read-controller-gpu'}})
   if fixture['id']!='controller-full-models':
    assert reply['status']=='REJECTED' and reply['error']['code']=='PLAYER_CONTROL_CONTROLLER_UNAVAILABLE' and reply['data'] is None,reply
   else:
    assert reply['status']=='CONTROLLER_GPU_OBSERVED',reply
    data=reply['data'];assert data['format']=='native-player-controller-gpu/1' and data['qualification']=='NOT_EVALUATED'
    assert data['source']['session']==owner and data['source']['revision'] and data['source']['scene'].startswith('scene:')
    assert data['source']['tick']>=10 and data['deviceGeneration']>=1
    assert 0<len(data['updatedInstances'])<=32 and len(set(data['updatedInstances']))==len(data['updatedInstances'])
    assert all(isinstance(v,str) and ':' in v for v in data['updatedInstances'])
    assert len(data['resources']['parts'])==4
    for name in ['controller','base']:
     address=data['resources'][name];assert sha(Path(fixture['root'])/address['path'])==address['sha256']
    for part in data['resources']['parts']:
     assert part['resource'] and part['sourceHash'] and sha(Path(fixture['root'])/part['animationPath'])==part['animationHash']
    assert data['partDeformations']==len(data['updatedInstances'])*4
    assert [p['stage'] for p in data['passes']]==['morph-skin','validate-pack']
    for p in data['passes']:
     assert isinstance(p['rawStart'],str) and isinstance(p['rawEnd'],str)
     start,end=int(p['rawStart']),int(p['rawEnd']);assert end>=start
     assert abs(p['durationMs']-(end-start)*data['timestampPeriodNs']/1000000)<1e-9
    assert int(data['passes'][0]['rawEnd'])<=int(data['passes'][1]['rawStart'])
    assert len(json.dumps(data,separators=(',',':')).encode())<=16384
    controller.append(data)
  if controller:
   assert controller[1]['source']['tick']>controller[0]['source']['tick']
  row['controllerGpuSnapshots']=controller''')
anchor = 'inputs=[Path(__file__),'
assert source.count(anchor) == 1
source = source.replace(anchor, 'inputs=[original,Path(__file__),')
exec(compile(source, str(original), 'exec'))
