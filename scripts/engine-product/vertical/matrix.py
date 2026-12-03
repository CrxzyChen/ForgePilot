"""Separate compiled declarations, executable consumption, and qualification."""
from pathlib import Path
import json,sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'layered'))
from sources import ROOT,sha,write_new
base=ROOT/'artifacts/engine-product/N12';out=base/('vertical-matrix-'+sys.argv[1]);out.mkdir()
paths={'windows':'desktop-platforms-windows-engine-profile-05.json','linux':'desktop-platforms-target-ubuntu-05/engine-capabilities.json','macos':'desktop-platforms-target-macos-06/engine-capabilities.json'}
profiles={k:json.loads((base/p).read_bytes()) for k,p in paths.items()}
assert len({p['build']['sourceSha256'] for p in profiles.values()})==1
ids=set().union(*(set(c['id'] for c in p['capabilities']) for p in profiles.values()))
owners={
 'animation':('crates/servers/animation/src','crates/engine-runtime/src/systems','N11-03','Existing versioned clocks/events/root motion/restore only; source-bound Rust and original ordinary evidence, no new animation capability.'),
 'audio-mixing':('crates/servers/audio/src','crates/engine-presentation/src','N12-09','Original audio contracts remain separate from audio/3 selection.'),
 'audio-routing':('crates/servers/audio/src','crates/engine-runtime/src/systems','N12-09','audio/3 bounded graph/lowpass/equal-power stereo;32 voices in mixed SDK save/restore.'),
 'cpu-resources':('crates/servers/resources/src','crates/engine-application/src','N12-02','CPU opaque bytes/leases; native files used by ordinary font/audio/build. Restricted streams are volatile, not a delivered Web/mobile filesystem.'),
 'navigation-2d-avoidance':('crates/servers/navigation/src','crates/engine-runtime/src/systems','N12-08','navigation/3 XY maps and bounded XY/XZ avoidance; Physics owns final collision/pose.'),
 'navigation-3d':('crates/servers/navigation/src','crates/engine-runtime/src/systems','N12-08','Existing versioned 3D navigation plus explicitly selected new avoidance; no general dynamic-world or scale qualification.'),
 'physics-basic':('crates/servers/physics/src','crates/engine-runtime/src/systems','N12-07','Existing primitive/character/query/motion contracts retained.'),
 'physics-compound-joints':('crates/servers/physics/src','crates/engine-runtime/src/systems','N12-07','1-16 primitive compound children, fixed/hinge/distance,2D/3D separately; no motors/sliders/multibody or streamed joint endpoints.'),
 'rendering-basic':('crates/servers/rendering/src','crates/engine-presentation/src','N12-05','One GPU owner and glyph atlas; ordinary rendering and retirement. Low-end/driver matrix independent.'),
 'rendering-features':('crates/servers/rendering/src','crates/engine-application/src','N12-10','base/enhanced, explicit required/optional/off and fallback; same effect owners. Platform reports device facts.'),
 'storage':('crates/servers/storage/src','crates/engine-application/src/persistence','N12-02','Slot/container/job completion; Application captures/installs Runtime. Actual file restore, not power-cut durability.'),
 'text-basic':('crates/servers/text/src','crates/ui/src','N12-04','Original builtin font/UI versions retained; standalone UI editor remains its old version.'),
 'text-project':('crates/servers/text/src','crates/engine-presentation/src','N12-04','project/10,catalog/6,font-set/1; basic horizontal OpenType/BiDi and explicit fallback; not full vertical/rich typography.'),
}
rows=[]
for feature in sorted(ids):
 suffix=feature.split(':')[1]
 if feature.startswith('platform:'):
  owner='crates/platform/drivers/src';consumer='crates/player/src/host'
  task='N12-02' if suffix=='files-native' else 'N12-06' if suffix in ['gamepad-input','touch-input'] else 'N12-03' if suffix in ['clipboard','text-input','window-input','window-management'] else 'N12-11'
  scope={'clipboard':'Windows native clipboard only; absent on Linux/macOS.','gamepad-input':'Windows XInput only; physical gamepad/vibration NOT_RUN, absent on Linux/macOS.','touch-input':'winit port + injected semantic mapping/replay. Physical touch NOT_RUN.','text-input':'Injected Unicode/composition/lifecycle path; physical IME/focus NOT_RUN.','window-management':'Ordinary window creation/resize/lifecycle; cross-display DPI and window-manager/device matrix NOT_RUN.','audio-output-port':'Native endpoints and stream ownership; no audible-quality/hotplug qualification.','files-native':'Native provider read/lock/atomic file operations; actual save/build, no power-cut durability.'}.get(suffix,'Native target port consumed by ordinary hosts; compiled declaration does not prove a particular device.')
 else:owner,consumer,task,scope=owners[suffix]
 assert (ROOT/owner).is_dir() and (ROOT/consumer).is_dir()
 targets={}
 for target,p in profiles.items():
  decl=next((c for c in p['capabilities'] if c['id']==feature),None)
  if decl:
   assert decl['support']['ordinaryValidation']=='NOT_RUN' and decl['support']['performance']=='NOT_QUALIFIED' and decl['support']['deviceValidation']=='NOT_QUALIFIED'
   targets[target]={'declaration':decl,'meaning':'Versioned limited contract, not an embedded test receipt; functional evidence listed separately.'}
  else:targets[target]={'declaration':None,'meaning':'NOT_ADVERTISED; required capability cannot be admitted, no fake implementation.'}
 rows.append({'id':feature,'owner':owner,'consumer':consumer,'task':task,'scope':scope,'targets':targets})
assert len(rows)==22 and [len(profiles[k]['capabilities']) for k in ['windows','linux','macos']]==[22,20,20]
write_new(out/'matrix.json',{'status':'PASS_DECLARATIONS_AND_OWNERS_RECONCILED','rows':rows,'profiles':{k:{'path':str((base/p).relative_to(ROOT)),'sha256':sha(base/p)} for k,p in paths.items()},'sourceSha256':profiles['windows']['build']['sourceSha256'],'globalLimits':['Only one Runtime/Game SDK and explicit version selection','Scene/Behavior contracts stay limited; no arbitrary hot-reload/multi-World claim','Mixed2D/3D display is not concurrent2D/3D physics in one solver','Current functional evidence is external and source/target scoped','N13 extensions, physical devices, performance and signed installation/publication are separate']})
print('PASS22 capabilities; Windows22/Linux20/macOS20 actual declarations and owners reconciled')
