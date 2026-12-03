"""Actual owned HWND close during each asynchronous GPU startup phase."""
import ctypes
from ctypes import wintypes as w
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time

root=Path(__file__).resolve().parents[2]
base=Path(sys.argv[1]).resolve()
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
binding=read(base/'build-binding.json');package=read(base/'baseline.json')['package']['path']
out=Path(tempfile.mkdtemp(prefix='host-startup-lifecycle-',dir=root/'artifacts/engine-product/N08'))
hashes={**binding['sourceHashes'],binding['executable']:binding['executableSha256'],package:sha(package),str(Path(__file__).resolve()):sha(__file__)}
u=ctypes.WinDLL('user32',use_last_error=True)
callback=ctypes.WINFUNCTYPE(w.BOOL,w.HWND,w.LPARAM)
u.EnumWindows.argtypes=[callback,w.LPARAM]
u.GetWindowThreadProcessId.argtypes=[w.HWND,ctypes.POINTER(w.DWORD)]
u.PostMessageW.argtypes=[w.HWND,w.UINT,w.WPARAM,w.LPARAM]
def window(pid):
 found=[]
 @callback
 def visit(hwnd,_):
  owner=w.DWORD();u.GetWindowThreadProcessId(hwnd,ctypes.byref(owner))
  if owner.value==pid:found.append(hwnd)
  return True
 u.EnumWindows(visit,0)
 return next((hwnd for hwnd in found if u.IsWindowVisible(hwnd)),None)
def lines(path):
 result=[]
 for line in path.read_text(encoding='utf8').splitlines():
  try:result.append(json.loads(line))
  except ValueError:pass
 return result
report=dict(identity='game-host-startup-lifecycle/1',status='RUNNING',hashes=hashes,cases=[],scope='Actual current-binary startup and owned window close. File-observed acknowledgement is an upper bound, not OS queue timestamp or photon latency.')
try:
 for f,h in hashes.items():assert sha(f)==h,f
 for phase in ['instance','device-and-pipelines']:
  folder=out/phase;folder.mkdir();stderr=folder/'stderr.jsonl';stdout=folder/'stdout.jsonl'
  row=dict(phase=phase,status='RUNNING');report['cases'].append(row)
  child=None;hwnd=None
  try:
   with stdout.open('x',encoding='utf8') as output,stderr.open('x',encoding='utf8') as errors:
    child=subprocess.Popen([binding['executable'],'--package',package,'--native-window-input-trace'],cwd=root,stdout=output,stderr=errors,creationflags=subprocess.CREATE_NO_WINDOW)
    row['pid']=child.pid;deadline=time.monotonic()+15
    while True:
     assert child.poll() is None,'EXIT_BEFORE_STARTUP_PHASE'
     trace=lines(stderr)
     states=[r for r in trace if r.get('stage')=='render-startup']
     assert not any(r['details']['stage']=='activated' for r in states),'STARTUP_PHASE_ALREADY_FINISHED'
     if any(r['details']['stage']==phase for r in states):
      hwnd=window(child.pid)
      if hwnd:break
     assert time.monotonic()<deadline,'STARTUP_PHASE_TIMEOUT';time.sleep(.002)
    owner=w.DWORD();u.GetWindowThreadProcessId(hwnd,ctypes.byref(owner));assert owner.value==child.pid
    started=time.perf_counter();assert u.PostMessageW(hwnd,0x10,0,0)
    while not any(r.get('stage')=='close-received' for r in lines(stderr)):
     assert time.perf_counter()-started<5,'CLOSE_ACK_TIMEOUT';time.sleep(.001)
    row['ackObservedUpperBoundMs']=(time.perf_counter()-started)*1000
    child.wait(timeout=15);row['completeMs']=(time.perf_counter()-started)*1000;row['exit']=child.returncode
   assert child.returncode==0,'CHILD_FAILED'
   trace=lines(stderr);assert not any(r.get('stage')=='render-startup' and r['details']['stage']=='activated' for r in trace),'LATE_ACTIVATION'
   assert not any(r.get('stage') in ['inputs-committed','present-submitted'] for r in trace),'ADVANCED_DURING_CANCELLED_STARTUP'
   ends=[r for r in trace if r.get('stage')=='window-loop-ended'];assert len(ends)==1
   row['terminal']=ends[0]['details'];assert row['terminal']['failure'] is None
   work=row['terminal']['renderService'];assert work['retired'] and work['frames']==0
   assert work['startup']['status'].startswith('cancelled')
   row['status']='PASS';row['stderr']={'path':str(stderr),'sha256':sha(stderr)}
  finally:
   if child and child.poll() is None:
    if hwnd:u.PostMessageW(hwnd,0x10,0,0)
    try:child.wait(timeout=15)
    except subprocess.TimeoutExpired:row['forcedCleanup']=True;child.kill();child.wait(timeout=5)
  print(json.dumps({k:v for k,v in row.items() if k!='terminal'}),flush=True)
 for f,h in hashes.items():assert sha(f)==h,f
 report['status']='PASS_ACTUAL_STARTUP_CANCELLATION'
except Exception as error:report.update(status='FAIL',error=str(error))
finally:
 (out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8');print(json.dumps(dict(out=str(out),status=report['status'],error=report.get('error'))),flush=True)
if report['status']=='FAIL':sys.exit(1)
