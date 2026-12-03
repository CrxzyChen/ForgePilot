"""Use the native package title to disambiguate owned top-level helper windows."""
import json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
profile=json.loads((ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v4.json').read_text(encoding='utf8'))
fixture=json.loads((ROOT/profile['fixture']).read_text(encoding='utf8'))
profile['identity']='r17-player-upload-observer-pair/5'
profile['readiness']['windowTitle']=json.loads(Path(fixture['package']).read_text(encoding='utf8'))['project']['name']
profile['priorFailures'].append('artifacts/engine-functional/r17-player-upload-observer-pair/matrix-oiwtzps4/result.json')
profile['windowCorrection']='v4 established two semantic ready snapshots but wrongly required exactly one visible top-level window per PID; Windows also returned a second owned window. Retain that zero-sample forced-cleanup harness failure without inferring the unknown helper class. v5 enumerates and records all visible owned candidates with title/class, selects exactly one with the immutable package project.name used by player_window_attributes, then validates physical extent/DPI. PID/creation identity and all timing/resource criteria remain unchanged.'
destination=ROOT/'docs/testing/R17-PLAYER-UPLOAD-OBSERVER-PAIR-v5.json';assert not destination.exists();destination.write_text(json.dumps(profile,indent=2)+'\n',encoding='utf8')
source=(ROOT/'scripts/engine/measure-r17-player-upload-ready-pair-v4.py').read_text(encoding='utf8').replace('PAIR-v4.json','PAIR-v5.json')
source=source.replace("user.IsWindowVisible.argtypes", "user.GetWindowTextW.argtypes=[w.HWND,w.LPWSTR,ctypes.c_int];user.GetWindowTextW.restype=ctypes.c_int\nuser.GetClassNameW.argtypes=[w.HWND,w.LPWSTR,ctypes.c_int];user.GetClassNameW.restype=ctypes.c_int\nuser.IsWindowVisible.argtypes",1)
source=source.replace(" windows=[]", " windows=[];candidates=[]",1)
source=source.replace("  if owner.value==pid and user.IsWindowVisible(hwnd):windows.append(hwnd)", "  if owner.value==pid and user.IsWindowVisible(hwnd):\n   title=ctypes.create_unicode_buffer(1024);name=ctypes.create_unicode_buffer(256)\n   user.GetWindowTextW(hwnd,title,1024);user.GetClassNameW(hwnd,name,256)\n   candidates.append({'title':title.value,'class':name.value})\n   if title.value==profile['readiness']['windowTitle']:windows.append(hwnd)")
source=source.replace("assert len(windows)==1,windows", "assert len(windows)==1,candidates")
source=source.replace("result={'pid':pid", "result={'ownedVisibleCandidates':candidates,'selectedTitle':profile['readiness']['windowTitle'],'pid':pid")
destination=ROOT/'scripts/engine/measure-r17-player-upload-ready-pair-v5.py';assert not destination.exists();destination.write_text(source,encoding='utf8')
print(json.dumps({'profile':profile['identity'],'actor':str(destination)}))
