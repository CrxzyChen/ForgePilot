"""N11-08 actual dirty-source scope and legacy Host implementation preservation."""
from pathlib import Path
import json,zipfile,re,hashlib
from sources import ROOT,native_sources,host_sources,write_new,sha
base=ROOT/'artifacts/engine-product/N11';z=zipfile.ZipFile(base/'upper-before-01/source.zip')
before=json.loads((base/'upper-before-01/native.json').read_bytes());after=native_sources()
moves=json.loads((base/'upper-moves-01.json').read_bytes())
removed=sorted(before.keys()-after.keys());assert set(removed)==set(moves)
changed=sorted(p for p in after if before.get(p)!=after[p])
allowed=('crates/engine-runtime/','crates/engine-world/','crates/player/')
assert all(p.startswith(allowed) or p=='schemas/game-sdk-description.schema.json' for p in changed),changed
def normalize(s):
 s=s.replace('\r\n','\n').replace('GameSession','WorldRuntime')
 s=s.replace('native_program::','admission::').replace('commit_identity::','commit::')
 s=re.sub(r'\bsession::','execution::',s)
 return re.sub(r'\s+','',s)
host=[]
for path in changed:
 if path.startswith('crates/player/'):
  assert normalize(z.read(path).decode('utf8'))==normalize((ROOT/path).read_text(encoding='utf8')),path
  host.append(path)
before_host=json.loads((base/'upper-before-01/host.json').read_bytes());after_host=host_sources()
host_changes=[p for p in after_host if before_host.get(p)!=after_host[p]]
assert not before_host.keys()-after_host.keys()
allowed_host={'studio/compiler/native-project-loader.ts','studio/compiler/native-scene-composition.ts','studio/compiler/native-scene-composition.test.ts','studio/contracts/compiled-project.ts','studio/contracts/native-scene-composition.ts','studio/runtime-host/native-project-session.ts','studio/capabilities/runtime-support.ts','studio/capabilities/game-sdk-description.ts','sdk/game-sdk/game-sdk.d.ts','sdk/game-sdk/description.ts','schemas/game-sdk-description.schema.json'}
assert set(host_changes)==allowed_host,(set(host_changes)-allowed_host,allowed_host-set(host_changes))
assert not any(re.search(r'\bGameSession\b',p.read_text(encoding='utf8')) for p in (ROOT/'crates').rglob('*.rs'))
write_new(base/'upper-native-scope-01.json',{'status':'PASS','beforeNativeFiles':len(before),'afterNativeFiles':len(after),'removed':removed,'changedNative':changed,'changedHost':host_changes,'playerBodiesOnlyMechanicalNames':host,'dependenciesUnchanged':all(after[p]==before[p] for p in before if p.endswith('Cargo.toml') or p=='Cargo.lock'),'retiredType':'GameSession','native':after,'host':after_host,'templateHashes':{p.as_posix():sha(p) for p in [ROOT/'templates/sdk/template.json',ROOT/'templates/sdk/AGENTS.fragment.md',ROOT/'templates/sdk/files/.agents/skills/author-gameplay-feature/SKILL.md',ROOT/'templates/sdk/files/.agents/skills/author-gameplay-feature/references/scene-composition.md']}})
print('PASS',len(changed),'native changes',len(host),'mechanical Player consumers',len(host_changes),'Host/SDK changes')
