"""N11-11 one-to-one original assertion, test identity and dependency preservation."""
from pathlib import Path
import collections,re,json,zipfile,sys,tomllib,argparse,hashlib
from sources import ROOT,native_sources,write_new,sha
token=re.compile(r'//[^\n]*|/\*[\s\S]*?\*/|(?:br|r)(?P<h>\#*)"[\s\S]*?"(?P=h)|b?"(?:\\.|[^"\\])*"|b?\'(?:\\.|[^\'\\])\'|[A-Za-z_][A-Za-z_0-9]*|[^\s]',re.M)
def tokens(s):return [m[0] for m in token.finditer(s.replace('\r\n','\n')) if not m[0].startswith(('//','/*'))]

def norm(values):
 s=' '.join(values).replace(' : : ','::')
 for a,b in [('execution_host::','native_player_worker::'),('dispatch_host::','native_player_dispatch::'),('SimulationDispatch','ExecutionOwnerDispatch')]:s=s.replace(a,b)
 for a,b in [('schedule','native_schedule'),('persistence','native_persistence'),('replacement','replacement'),('control_receipt','native_control_receipt'),('close_receipt','native_close_receipt'),('cancel_receipt','native_cancel_receipt')]:
  s=s.replace(' . application . '+a,' . '+b)
 for a,b in [('is_closed','native_shutdown'),('close_requested_at','native_close_requested_at'),('cancel_requested_at','native_cancel_requested_at')]:
  s=s.replace(' . application . '+a+' ( )',' . '+b)

 # Only declared N11-11 ownership/type/capability spellings. Literals, operators,
 # argument values and ignored reasons remain byte-identical tokens.
 mappings=[
 ('crate::native_player::NativePlayer','ExecutionOwner'),('crate::ExecutionOwner','ExecutionOwner'),('NativePlayer','ExecutionOwner'),
 ('crate::diagnostics::execution::observe','ExecutionOwner::observe'),
 ('crate::native_player::tests','crate::application_execution_tests::tests'),
 ('crate::native_player::persistence::','crate::application_save_tests::'),
 ('crate::session_source::scenes::tests','crate::application_scene_tests::tests'),
 ('crate::audio::delivery::tests','crate::audio::admission_tests::tests'),
 ('crate::session_source::','ai_game_application::source::'),
 ('crate::native_host_operations::','ai_game_application::operations::'),
 ('crate::session_replacement::','ai_game_application::replacement::'),
 ('crate::native_save_profile::','ai_game_application::observation::save::'),
 ('crate::persistence::restore_profile::','ai_game_application::observation::restore::'),
 ('crate::output::','ai_game_application::output::'),
 ('crate::persistence::','ai_game_application::persistence::'),
 ('crate::native_ui_delivery_v2::','crate::ui_validation::'),
 ('ai_game_application::','crate::'),
 ('ai_game_presentation::budget::','crate::delivery_budget::'),
 ('ai_game_presentation::projection::','crate::projection::'),
 ('ai_game_rendering::','crate::'),
 ]
 for a,b in mappings:s=s.replace(a,b)
 s=re.sub(r'::\s*<\s*crate::persistence::Context\s*>','',s)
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
out=ROOT/('artifacts/engine-product/N11/application-audit-'+a.attempt);out.mkdir(exist_ok=False)
z=zipfile.ZipFile(ROOT/'artifacts/engine-product/N11/application-before-02/source.zip')
current=native_sources();before={n:assertions(z.read(n).decode('utf8')) for n in z.namelist() if n.startswith('crates/') and n.endswith('.rs')}
after={n:assertions((ROOT/n).read_text(encoding='utf8')) for n in current if n.startswith('crates/') and n.endswith('.rs')}
moves=json.loads((ROOT/'artifacts/engine-product/N11/application-moves-slice1-01.json').read_bytes())
slice2=ROOT/'artifacts/engine-product/N11/application-moves-slice2-01.json'
if slice2.exists():moves.update(json.loads(slice2.read_bytes()))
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
print({k:report[k] for k in ['status','originalAssertions','actualAssertions','externalPackagesUnchanged']},'missing',len(missing))
assert not missing
if a.tests:
 old=json.loads((ROOT/'artifacts/engine-product/N11/tests-application-before-01/result.json').read_bytes())
 new=json.loads((ROOT/a.tests).read_bytes())
 assert old['sourcesUnchanged'] and new['sourcesUnchanged']
 assert json.loads((ROOT/a.tests).with_name('sources.json').read_bytes())==current
 oldrows=[{'package':r['package'],**c} for r in old['runs'] for c in r['cases']]
 newrows=[{'package':r['package'],**c} for r in new['runs'] for c in r['cases']]
 used=collections.Counter();mapping=[]
 for o in oldrows:
  candidates=[(i,c) for i,c in enumerate(newrows) if c['name']==o['name'] and c['package']==o['package']]
  if not candidates:candidates=[(i,c) for i,c in enumerate(newrows) if c['name'].split('::')[-1]==o['name'].split('::')[-1].replace('native_player_worker','execution_host').replace('native_player_dispatch','dispatch_host')]
  if len(candidates)>1 and o['package']=='ai-game-player' and ('profile::tests::' in o['name']):
   if 'src\\bin\\player-save-probe.rs' in o['target']:
    candidates=[(i,c) for i,c in candidates if 'src\\bin\\player-save-probe.rs' in c['target']]
   else:
    candidates=[(i,c) for i,c in candidates if c['package']=='ai-game-application']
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
