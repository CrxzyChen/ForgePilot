"""Check moved GPU diagnostic bodies against the frozen dirty-workspace source."""
import json,re,zipfile
from pathlib import Path
from sources import ROOT,sha,write_new
parser=ROOT/'scripts/r10/architecture-rust-assertions.py';scope={'__file__':str(parser)}
exec(parser.read_text(encoding='utf8').split('before={};after={};results=[];failures=[]')[0],scope)
tokens=scope['tokens'];endblock=scope['endblock'];rows=[];pins={}
def current(path):
 pins[path]=sha(ROOT/path);return (ROOT/path).read_text(encoding='utf8')
def body(s,name):
 m=re.search(r'\bfn\s+'+name+r'\s*\(',s);assert m,name
 a=s.index('{',m.end());return s[a+1:endblock(s,a)-1]
def check(name,old,new):
 a=tokens(old);b=tokens(new)
 assert a==b,(name,next(((i,x,y) for i,(x,y) in enumerate(zip(a,b)) if x!=y),('length',len(a),len(b))))
 rows.append(dict(name=name,status='PASS',tokens=len(a)))
base=ROOT/'artifacts/engine-product/N11/api-cleanup-before-01/source.zip'
backend='crates/servers/rendering/src/gpu_wgpu/diagnostics/'
with zipfile.ZipFile(base) as z:
 old=z.read('crates/player/src/bin/window-gpu-profile-probe.rs').decode('utf8')
 assert 'use window_gpu_profile::WindowGpuProfile;' in old
 check('window_capacity_run_with_internal_import',body(old,'run').replace('use window_gpu_profile::WindowGpuProfile;',''),body(current(backend+'window_capacity.rs'),'run').replace('use crate::window_gpu_profile::WindowGpuProfile;',''))
 old=body(z.read('crates/player/src/native_controller_delivery_probe.rs').decode('utf8'),'observe')
 old=old[old.index('let version'):].replace('worker.close()?;','close()?;')
 check('delivery_gpu_body_only_retirement_port_changed',old,body(current(backend+'controller_delivery.rs'),'observe'))
 old=z.read('crates/player/src/native_controller_residency_probe.rs').decode('utf8');new=current(backend+'controller_residency.rs')
 for name in ['await_candidate','capture','capture_buffers']:check(name,body(old,name),body(new,name))
 original=body(old,'observe');gpu=original[original.index('let mut latest'):]
 a=gpu.index('player.submit(&[])?;');b=gpu.index('if receipt.identity.tick',a)
 advance=gpu[a:b].strip()
 host=current('crates/player/src/native_controller_residency_probe.rs')
 moved=body(host,'advance');moved=moved[:moved.index('Ok(')].strip().replace('self.player','player')
 check('host_advance_wait_timeout_order',advance,moved)
 gpu=gpu[:a]+'let receipt = source.advance()?;\n'+gpu[b:]
 gpu=gpu.replace('receipt.identity.tick','receipt.tick').replace('player.close()?;','source.close()?;')
 gpu=gpu.replace('let (active, _) = ai_game_application::source::scenes::admit(bundle, scene)?;','let active = source.active()?;')
 check('residency_gpu_body_only_explicit_host_ports_changed',gpu,body(new,'observe'))
pins['scripts/r10/architecture-rust-assertions.py']=sha(parser)
pins[Path(__file__).resolve().relative_to(ROOT).as_posix()]=sha(__file__)
pins[base.relative_to(ROOT).as_posix()]=sha(base)
write_new(ROOT/'artifacts/engine-product/N11/api-cleanup-diagnostic-bodies-01.json',dict(status='PASS_MOVED_DIAGNOSTIC_BODIES',cases=rows,inputs=pins,scope='Token-preserving GPU algorithms and Host advance ordering after the explicit close/active/advance port substitutions; no actual device qualification.'))
print('PASS_MOVED_DIAGNOSTIC_BODIES',len(rows))
