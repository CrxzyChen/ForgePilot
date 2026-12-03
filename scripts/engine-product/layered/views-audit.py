"""N11-09 one-to-one original assertion, test identity and dependency preservation."""
from pathlib import Path
import collections,re,json,zipfile,sys,tomllib,argparse,hashlib
from sources import ROOT,native_sources,write_new,sha
token=re.compile(r'//[^\n]*|/\*[\s\S]*?\*/|(?:br|r)(?P<h>\#*)"[\s\S]*?"(?P=h)|b?"(?:\\.|[^"\\])*"|b?\'(?:\\.|[^\'\\])\'|[A-Za-z_][A-Za-z_0-9]*|[^\s]',re.M)
def tokens(s):return [m[0] for m in token.finditer(s.replace('\r\n','\n')) if not m[0].startswith(('//','/*'))]

def norm(values):
 s=' '.join(values).replace(' : : ','::')
 for x in ['crate::ai_game_presentation::','ai_game_presentation::']:
  s=s.replace(x, 'crate::')
 s=s.replace('crate::read_model::', 'crate::output::source::')
 s=s.replace('crate::ui::layout::', 'crate::visual::ui::')
 s=s.replace('crate::ui_projection_tests::fixture', 'crate::ui::projection::tests::fixture')
 s=s.replace('from_observation_profiled', 'from_observation')
 s=s.replace('ai_game_rendering::native_resources::','crate::native_resources::')
 # Only declared ownership/type/capability spellings are normalized; values, ordering,
 # operators, error strings and original ignored reasons are untouched.
 for a,b in [
  ('crate::projection::packet::','crate::native_shared_presentation::'),
  ('crate::projection::animation::','crate::native_animation_projection::'),
  ('crate::projection::sprites::','crate::native_sprites_selected::'),
  ('crate::projection::components3d::','crate::native_render3d::'),
  ('crate::projection::camera2d::','crate::native_camera2d::'),
  ('crate::projection::','crate::visual::'),('crate::budget::','crate::native_delivery_budget::'),
  ('crate::frame::','crate::output::'),('crate::snapshot::','crate::render_service_owner::'),
  ('crate::delivery::','crate::native_visual_delivery::'),('crate::identity::','crate::native_commit_delivery::'),
  ('crate::observation::steps::','crate::worker_cost_profile::'),
  ('crate::ui::context::','crate::native_ui_window_dispatch::'),
  ('crate::ui::legacy::','crate::native_ui_window::'),('crate::ui::styled::','crate::native_ui_window_v2::'),
  ('crate::ui::bundle_v3::','crate::native_ui_bundle_v3::'),('crate::ui::bundle::','crate::native_ui_bundle::'),
 ]:s=s.replace(a,b)
 aliases={'projection_packet':'native_shared_presentation','animation_projection':'native_animation_projection',
  'sprite_projection':'native_sprites_selected','delivery_budget':'native_delivery_budget','visual_delivery':'native_visual_delivery',
  'commit_identity':'native_commit_delivery','components3d':'native_render3d','camera2d':'native_camera2d',
  'ui_context':'native_ui_window_dispatch','ui_styled':'native_ui_window_v2','ui_legacy':'native_ui_window',
  'ui_bundle_v3':'native_ui_bundle_v3','ui_bundle':'native_ui_bundle','projection':'visual'}
 for a,b in aliases.items():s=re.sub(r'\b'+a+r'::',b+'::',s)
 s=s.replace('crate::visual::cache::','crate::visual::scene::')
 s=s.replace('ProjectionCache','Scene').replace('UiContext','PlayerUi')
 s=s.replace(' . view . ui',' . native_ui').replace(' . view . snapshot',' . render_snapshot')
 s=re.sub(r'::\s*<\s*(?:crate::ui_files::UiFiles|TestFiles)\s*>','',s)
 s=s.replace('ai_game_rendering::','crate::').replace('ai_game_resources::resource_decode_live::','crate::resource_decode_live::')
 s=re.sub(r' , (?=[)\]])',' ',s)
 return s

def assertions(s):
 a=tokens(s);result=[]
 for i,t in enumerate(a[:-2]):
  if re.fullmatch(r'(?:debug_)?assert\w*',t) and a[i+1]=='!' and a[i+2] in '({[':
   depth=0
   for j in range(i+2,len(a)):
    if a[j] in ('(','{','['):depth+=1
    elif a[j] in (')','}',']'):depth-=1
    if not depth:result.append(norm(a[i:j+1]));break
 return result

p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--tests');a=p.parse_args()
out=ROOT/('artifacts/engine-product/N11/views-audit-'+a.attempt);out.mkdir(exist_ok=False)
z=zipfile.ZipFile(ROOT/'artifacts/engine-product/N11/views-before-01/source.zip')
current=native_sources();before={n:assertions(z.read(n).decode('utf8')) for n in z.namelist() if n.startswith('crates/') and n.endswith('.rs')}
after={n:assertions((ROOT/n).read_text(encoding='utf8')) for n in current if n.startswith('crates/') and n.endswith('.rs')}
moves=json.loads((ROOT/'artifacts/engine-product/N11/views-moves-slice1-01.json').read_bytes())
moves.update(json.loads((ROOT/'artifacts/engine-product/N11/views-moves-slice2-01.json').read_bytes()))
available=collections.defaultdict(list)
for n,items in after.items():
 for i,v in enumerate(items):available[v].append((n,i))
missing=[];assign=[]
for n in sorted(before,key=lambda n:(not ((ROOT/n).is_file() and (ROOT/n).read_bytes()==z.read(n)),n)):
 for i,v in enumerate(before[n]):
  candidates=available[v];d=moves.get(n,n);targets=d if isinstance(d,list) else [d]
  candidates.sort(key=lambda c:(c[0] not in targets,c[0]!=n,c))
  if not candidates:missing.append({'file':n,'index':i,'expression':v})
  else:
   target,index=candidates.pop(0);assign.append({'before':n,'index':i,'after':target,'afterIndex':index,'sha256':hashlib.sha256(v.encode()).hexdigest()})
old_lock=tomllib.loads(z.read('Cargo.lock').decode())['package'];new_lock=tomllib.loads((ROOT/'Cargo.lock').read_text())['package']
assert [p for p in old_lock if p.get('source')]==[p for p in new_lock if p.get('source')]
report={'status':'FAIL' if missing else 'PASS','originalAssertions':sum(map(len,before.values())),'actualAssertions':sum(map(len,after.values())),'originalRustFiles':len(before),'missingAssertions':missing,'retiredPaths':[p for p in moves if not (ROOT/p).exists()],'migrationMap':moves,'externalPackagesUnchanged':True,'changedSources':[n for n in current if n not in z.namelist() or sha(ROOT/n)!=hashlib.sha256(z.read(n)).hexdigest()]}
write_new(out/'sources.json',current);write_new(out/'sources-result.json',report);write_new(out/'assertions.json',assign)
print({k:v for k,v in report.items() if k not in ['missingAssertions','changedSources','retiredPaths']},'missing',len(missing))
assert not missing
if a.tests:
 old=json.loads((ROOT/'artifacts/engine-product/N11/tests-views-before-01/result.json').read_bytes())
 new=json.loads((ROOT/a.tests).read_bytes())
 assert old['sourcesUnchanged'] and new['sourcesUnchanged']
 assert json.loads((ROOT/a.tests).with_name('sources.json').read_bytes())==current
 oldrows=[{'package':r['package'],**c} for r in old['runs'] for c in r['cases']]
 newrows=[{'package':r['package'],**c} for r in new['runs'] for c in r['cases']]
 used=collections.Counter();mapping=[]
 for o in oldrows:
  candidates=[(i,c) for i,c in enumerate(newrows) if c['name']==o['name'] and c['package']==o['package']]
  if not candidates:candidates=[(i,c) for i,c in enumerate(newrows) if c['name'].split('::')[-1]==o['name'].split('::')[-1]]
  if len(candidates)>1:
   target=o['target'].split(' (')[0]
   same=[(i,c) for i,c in candidates if c['target'].split(' (')[0]==target and c['package']==o['package']]
   if same:candidates=same
  assert len(candidates)==1,(o,candidates)
  i,c=candidates[0];assert o['status']==c['status'],(o,c)
  alias=used[i]>0
  assert not alias,(o,c)
  used[i]+=1;mapping.append({'before':o,'after':c,'sameStatus':True,'duplicateOriginalTargetAlias':alias})
 added=[c for i,c in enumerate(newrows) if not used[i]]
 assert all(c["status"]=="ok" for c in added),added
 aliases=[m for m in mapping if m['duplicateOriginalTargetAlias']]
 assert len(aliases)==0
 write_new(out/'test-mapping.json',mapping)
 write_new(out/'tests-result.json',{'status':'PASS','originalCases':len(mapping),'actualCases':len(newrows),'duplicatedOriginalContainerExecutions':len(aliases),'addedCases':added,'missingCases':[],'statusChanges':[],'originalStatuses':dict(collections.Counter(r['before']['status'] for r in mapping)),'actualStatuses':dict(collections.Counter(r['status'] for r in newrows))})
 print('original identities preserved',len(mapping),'actual cases',len(newrows),'duplicate original target aliases',len(aliases))
