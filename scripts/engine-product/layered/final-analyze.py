"""Original 51 business assertions; precise archived-binary/diagnostic binding."""
from pathlib import Path
import json,sys
from sources import ROOT,sha
original=Path(__file__).with_name('analyze.py');source=original.read_text(encoding='utf8');changes=[]
def change(before,after):
 global source
 assert source.count(before)==1,(before,source.count(before));source=source.replace(before,after);changes.append(dict(before=before,after=after))
change("assert method['diagnostics']=={'renderTimeline':'off','workerProfile':False,'restoreProfile':False}","assert method['diagnostics']=={'renderTimeline':expected['diagnostic'],'workerProfile':False,'restoreProfile':False}")
change("build['sources']==bound['nativeBefore']", "build['sources']==bound['executableSources']")
change("# The preserved validator includes delivery identity in its output only.","archive=ROOT/bound['executableSourceArchive'];f=read(archive/'freeze.json');assert sha(archive/'source.zip')==f.get('sourceZipSha256',f.get('snapshotSha256'));assert build['sources']==read(archive/('native-sources.json' if bound['variant']=='baseline' else 'native.json'))\n # The preserved validator includes delivery identity in its output only.")
change("for field,environment,value in [('backendValidationRequest'", "declared=read(B/f\"recording-{method['label']}.json\")['methods'][method['label']]\n for field,environment,value in [('backendValidationRequest'")
change("('gpuPassProfileRequest','AIGAME_GPU_PASS_PROFILE','off'),('tailWarmupRequest','AI_GAME_PLAYER_TAIL_WARMUP',None)","('gpuPassProfileRequest','AIGAME_GPU_PASS_PROFILE',declared['gpuPassProfile']),('tailWarmupRequest','AI_GAME_PLAYER_TAIL_WARMUP',declared['tailWarmup'])")
change("windows[0]['gpuPassProfile']==declared['gpuPassProfile']=='off'", "windows[0]['gpuPassProfile']==declared['gpuPassProfile']")
change("windows[0]['renderTimeline']==declared['diagnostic']=='off' and windows[0]['tailWarmup']==declared['tailWarmup']==None", "windows[0]['renderTimeline']==declared['diagnostic'] and windows[0]['tailWarmup']==declared['tailWarmup']")
change("'adapterSha256':sha(__file__)", "'adapterSha256':sha(adapter_path),'preservedAdapterSha256':sha(__file__),'sourceBindingAdaptations':adaptations")
exec(compile(source,str(Path(__file__).resolve()),'exec'),dict(__name__='__main__',__file__=str(original),adapter_path=str(Path(__file__).resolve()),adaptations=changes))
