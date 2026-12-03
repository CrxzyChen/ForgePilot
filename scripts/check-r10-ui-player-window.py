"""Real Winit/wgpu UI surface with posted keyboard messages; not physical-input latency."""
import ctypes
from ctypes import wintypes
import hashlib,json,os,shutil,subprocess,tempfile,time,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
scenes='--scenes' in sys.argv
list_mode='--list' in sys.argv
state_mode='--state' in sys.argv
assert sum([scenes,list_mode,state_mode])<=1
size=tuple(map(int,sys.argv[sys.argv.index('--size')+1].split('x'))) if '--size' in sys.argv else None
if list_mode: assert size in [(1280,720),(1920,1080)]
base=root/('artifacts/r10-ui-player-state-window-v1' if state_mode else 'artifacts/r10-ui-player-list-v1' if list_mode else 'artifacts/r10-ui-player-scenes-window-v1' if scenes else 'artifacts/r10-ui-player-window-v1');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
flags=subprocess.CREATE_NO_WINDOW
paths=[p for folder in ['crates/player','crates/ui'] for p in (root/folder).rglob('*') if p.is_file()]
paths += [root/p for p in ['Cargo.lock','scripts/check-r10-ui-player-window.py','scripts/prepare-r10-ui-player-window.ts','studio/compiler/native-ui-delivery.ts','studio/workspace/native-player-package.ts','docs/testing/R10-UI-PLAYER-WINDOW-v1.json','docs/testing/R10-UI-PLAYER-SCENES-WINDOW-v1.json','docs/testing/R10-UI-PLAYER-LIST-v1.json','tests/fixtures/r10-ui-source/list.ui.json']]
if state_mode: paths += [root/'docs/testing/R10-NATIVE-UI-PLAYER-DELIVERY-v1.json',root/'docs/testing/R10-NATIVE-UI-PAINT-CACHE-v1.json']
paths += [root/p for p in json.loads(subprocess.check_output(['node','--input-type=module','-e',"import {nativeRuntimeEvidenceSources} from './scripts/r10/native-runtime-sources.ts';console.log(JSON.stringify(nativeRuntimeEvidenceSources()))"],cwd=root,creationflags=flags,text=True,encoding='utf-8',timeout=30))]
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
before={str(p):digest(p) for p in paths}
report={'status':'FAIL','sources':before,'qualification':'NOT_RUN','scope':'ordinary export, real Player surface, posted Win32 input','sceneReplacement':scenes}
child=None
user=ctypes.WinDLL('user32',use_last_error=True)
user.SetProcessDpiAwarenessContext.argtypes=[ctypes.c_void_p]
assert user.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)), 'Test process must use per-monitor-v2 coordinates'
callback=ctypes.WINFUNCTYPE(wintypes.BOOL,wintypes.HWND,wintypes.LPARAM)
user.EnumWindows.argtypes=[callback,wintypes.LPARAM]
user.GetWindowThreadProcessId.argtypes=[wintypes.HWND,ctypes.POINTER(wintypes.DWORD)]
user.GetWindowTextW.argtypes=[wintypes.HWND,wintypes.LPWSTR,ctypes.c_int]
user.PostMessageW.argtypes=[wintypes.HWND,wintypes.UINT,wintypes.WPARAM,wintypes.LPARAM]
user.GetDpiForWindow.argtypes=[wintypes.HWND]
def run(name,args):
 p=subprocess.run(args,cwd=root,capture_output=True,text=True,encoding='utf-8',errors='replace',creationflags=flags,timeout=300)
 (out/f'{name}.log').write_text(p.stdout+'\n'+p.stderr,encoding='utf-8');assert p.returncode==0,p.stderr[-2500:]
try:
 run('prepare',['node','scripts/prepare-r10-ui-player-window.ts',str(out)]+(['--state'] if state_mode else ['--scenes'] if scenes else ['--list'] if list_mode else []))
 # Prove the process does not reopen project source through absolute paths.
 (out/'source').rename(out/'source-not-at-original-path')
 run('build',['cargo','build','--offline','-p','ai-game-player','--bin','ai-game-player'])
 binary=out/'Player.exe';shutil.copy2(root/'target/debug/ai-game-player.exe',binary)
 report['binaryHash']=digest(binary);report['packageHash']=digest(out/'player-package.json')
 # The exported game is the only input used by this process, apart from OS/runtime libraries.
 log=(out/'stderr.log').open('w',encoding='utf-8')
 child=subprocess.Popen([str(binary),'--package',str(out/'player-package.json'),'--smoke','120','--smoke-tick','120','--smoke-capture',str(out/'menu.png'),'--native-debug-controls'],cwd=out,stdout=subprocess.PIPE,stderr=log,text=True,encoding='utf-8',errors='replace',creationflags=flags)
 hwnd=None;until=time.monotonic()+25
 while not hwnd and time.monotonic()<until:
  assert child.poll() is None,'Player exited before window discovery'
  found=[]
  @callback
  def visit(handle,_):
   pid=wintypes.DWORD();user.GetWindowThreadProcessId(handle,ctypes.byref(pid))
   title=ctypes.create_unicode_buffer(256);user.GetWindowTextW(handle,title,len(title))
   if pid.value==child.pid and title.value.startswith('R10 UI window'):found.append(handle)
   return True
  user.EnumWindows(visit,0);hwnd=found[0] if found else None
  if not hwnd:time.sleep(.02)
 assert hwnd,'Window not found'
 report['osWindowDpi']=user.GetDpiForWindow(hwnd)
 scan=user.MapVirtualKeyW(0x75,0)
 user.PostMessageW(hwnd,0x100,0x75,1|(scan<<16));user.PostMessageW(hwnd,0x101,0x75,1|(scan<<16)|(3<<30))
 until=time.monotonic()+20
 while time.monotonic()<until:
  assert child.poll() is None,'Player exited before pause acknowledgement'
  if '"paused":true' in (out/'stderr.log').read_text(encoding='utf-8'):break
  time.sleep(.02)
 else:raise AssertionError('No pause acknowledgement')
 if size:
  user.GetWindowLongW.argtypes=[wintypes.HWND,ctypes.c_int]
  user.AdjustWindowRectExForDpi.argtypes=[ctypes.POINTER(wintypes.RECT),wintypes.DWORD,wintypes.BOOL,wintypes.DWORD,wintypes.UINT]
  user.SetWindowPos.argtypes=[wintypes.HWND,wintypes.HWND,ctypes.c_int,ctypes.c_int,ctypes.c_int,ctypes.c_int,wintypes.UINT]
  rect=wintypes.RECT(0,0,*size)
  assert user.AdjustWindowRectExForDpi(ctypes.byref(rect),user.GetWindowLongW(hwnd,-16),False,user.GetWindowLongW(hwnd,-20),report['osWindowDpi'])
  assert user.SetWindowPos(hwnd,None,0,0,rect.right-rect.left,rect.bottom-rect.top,0x16)
  time.sleep(.15)
 scale=report['osWindowDpi']/96
 if list_mode:
  def key(vk):
   scan=user.MapVirtualKeyW(vk,0)
   assert user.PostMessageW(hwnd,0x100,vk,1|(scan<<16))
   assert user.PostMessageW(hwnd,0x101,vk,1|(scan<<16)|(3<<30))
  def click(x,y):
   position=round(x*scale)|(round(y*scale)<<16)
   assert user.PostMessageW(hwnd,0x200,0,position)
   time.sleep(.02)
   assert user.PostMessageW(hwnd,0x201,1,position)
   assert user.PostMessageW(hwnd,0x202,0,position)
  def wheel(delta):
   assert user.PostMessageW(hwnd,0x20A,(delta&0xffff)<<16,0)
   time.sleep(.05)
  key(0x09);key(0x0D)
  for _ in range(99):key(0x09)
  key(0x0D)
  time.sleep(.2)
  click(100,220)
  wheel(12000)
  click(100,60)
  wheel(-12000)
 else:
  for vk in [0x09,0x0D]:
   scan=user.MapVirtualKeyW(vk,0)
   assert user.PostMessageW(hwnd,0x100,vk,1|(scan<<16))
   assert user.PostMessageW(hwnd,0x101,vk,1|(scan<<16)|(3<<30))
  scale=report['osWindowDpi']/96
  x,y=round(180*scale),round(210*scale);position=x|(y<<16)
  assert user.PostMessageW(hwnd,0x200,0,position)
  time.sleep(.05)
  assert user.PostMessageW(hwnd,0x201,1,position)
  assert user.PostMessageW(hwnd,0x202,0,position)
  scan=user.MapVirtualKeyW(0x57,0)
  assert user.PostMessageW(hwnd,0x100,0x57,1|(scan<<16))
  assert user.PostMessageW(hwnd,0x100,0x57,1|(scan<<16)|(1<<30))
  assert user.PostMessageW(hwnd,0x101,0x57,1|(scan<<16)|(3<<30))
 scan=user.MapVirtualKeyW(0x75,0)
 user.PostMessageW(hwnd,0x100,0x75,1|(scan<<16));user.PostMessageW(hwnd,0x101,0x75,1|(scan<<16)|(3<<30))
 stdout,_=child.communicate(timeout=60)
 log.close();stderr=(out/'stderr.log').read_text(encoding='utf-8')
 (out/'stdout.jsonl').write_text(stdout,encoding='utf-8');(out/'stderr.log').write_text(stderr,encoding='utf-8')
 assert child.returncode==0,stderr[-2500:]
 result=next(json.loads(line) for line in stdout.splitlines() if line.startswith('{') and json.loads(line).get('kind')=='ai-game-player/window-smoke')
 report['window']=result
 if list_mode:
  assert result['nativeUi']['activated']==4,result['nativeUi']
  assert result['nativeUi']['accepted']==210,result['nativeUi']
  assert result['nativeUi']['consumed']==210,result['nativeUi']
  assert result['nativeUi']['work']['parse_attempts']==1
  assert result['nativeInputAudit']['accepted']==4,result['nativeInputAudit']
  assert result['nativeInputAudit']['applied']==4,result['nativeInputAudit']
  assert result['nativeInputRejections']==0
  actor=next(d for d in result['nativeDebugRender']['payload']['drawables'] if d['objectId']=='fixture:actor')
  assert actor['transform2d']['position'][0]==202,actor
  assert all(abs(a-b/scale)<.01 for a,b in zip(result['nativeUi']['viewport'],size)),result['nativeUi']
 elif scenes:
  assert result['nativeDebugRender']['payload']['activeSceneId']=='fixture:second',result
  assert result['nativeUi']['activated']==0,result['nativeUi']
  assert result['nativeUi']['consumed']==0,result['nativeUi']
  assert result['nativeInputRejections']==0
 else:
  assert result['nativeUi']['activated']==2,result['nativeUi']
  assert result['nativeUi']['consumed']==6,result['nativeUi']
  assert result['nativeInputAudit']['accepted']==4,result['nativeInputAudit']
  assert result['nativeInputAudit']['applied']==4,result['nativeInputAudit']
  assert result['nativeInputRejections']==0
  actor=next(d for d in result['nativeDebugRender']['payload']['drawables'] if d['objectId']=='fixture:actor')
  assert actor['transform2d']['position'][0]==3,actor
 if state_mode:
  assert result['nativeUi']['state']==[{'node':'menu:title','text':'Player · 脚本状态 1','visible':True,'enabled':True}],result['nativeUi']
  assert result['nativeUi']['work']['parse_attempts']==1,result['nativeUi']
  assert result['nativeUi']['paintRebuilds']<=5,result['nativeUi']
  assert result['nativeUi']['paintNodesBuilt']<=6,result['nativeUi']
 elif not list_mode:assert result['nativeUi']['paintRebuilds']<=3,result['nativeUi']
 assert result['framesPresented']==120
 assert (out/'menu.png').stat().st_size>0
 assert before=={str(p):digest(p) for p in paths},'Sources changed during verification'
 report['status']='PASS'
except Exception as error:report['error']=str(error)
finally:
 if child and child.poll() is None:child.kill();child.communicate()
 (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
 print(json.dumps({'status':report['status'],'out':str(out),'error':report.get('error')}))
raise SystemExit(0 if report['status']=='PASS' else 1)
