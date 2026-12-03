"""Reuse every original native diagnostic assertion, then check v2 shadow data."""
from pathlib import Path

original = Path('scripts/engine/check-r17-player-gpu-diagnostics.py')
source = original.read_text(encoding='utf-8')
source = source.replace("r17-player-gpu-diagnostics'", "r17-player-gpu-shadow'")
source = source.replace('R17-PLAYER-GPU-DIAGNOSTICS-v1.json', 'R17-PLAYER-GPU-SHADOW-DIAGNOSTICS-v1.json')
source = source.replace('native-player-control/3', 'native-player-control/4')
source = source.replace('native-player-gpu-observation/1', 'native-player-gpu-observation/2')
source = source.replace('r17-player-gpu-diagnostics-probe/1', 'r17-player-gpu-shadow-probe/1')
anchor = '   gpu.append(data)'
assert source.count(anchor) == 1
source = source.replace(anchor, '''   shadow=data['shadowRenderPass']
   assert set(shadow)=={'status','rawStart','rawEnd','durationMs'}
   assert shadow['status']==('MEASURED' if fixture['id']=='controller-full-models' else 'NOT_EXECUTED')
   if shadow['status']=='MEASURED':
    assert isinstance(shadow['rawStart'],str) and isinstance(shadow['rawEnd'],str)
    a,b=int(shadow['rawStart']),int(shadow['rawEnd']);assert b>=a
    assert b<=int(data['rawStart']),'shadow and main must be ordered within the same frame'
    assert abs(shadow['durationMs']-(b-a)*data['timestampPeriodNs']/1000000)<1e-9
   else:
    assert shadow==dict(status='NOT_EXECUTED',rawStart=None,rawEnd=None,durationMs=None)
   gpu.append(data)''')
anchor = 'inputs=[Path(__file__),'
assert source.count(anchor) == 1
source = source.replace(anchor, 'inputs=[original,Path(__file__),')
exec(compile(source, str(original), 'exec'))
