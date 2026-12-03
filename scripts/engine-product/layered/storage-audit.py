"""N11-10 one-to-one original assertion, test identity and dependency preservation."""
from pathlib import Path
import collections,re,json,zipfile,sys,tomllib,argparse,hashlib
from sources import ROOT,native_sources,write_new,sha
token=re.compile(r'//[^\n]*|/\*[\s\S]*?\*/|(?:br|r)(?P<h>\#*)"[\s\S]*?"(?P=h)|b?"(?:\\.|[^"\\])*"|b?\'(?:\\.|[^\'\\])\'|[A-Za-z_][A-Za-z_0-9]*|[^\s]',re.M)
def tokens(s):return [m[0] for m in token.finditer(s.replace('\r\n','\n')) if not m[0].startswith(('//','/*'))]

def norm(values):
 s=' '.join(values).replace(' : : ','::')
 s=s.replace('ai_game_storage::container::','crate::storage::files::').replace('crate::persistence::testing::','crate::storage::files::tests::')
 s=s.replace('crate::persistence::','crate::storage::').replace('storage::jobs::','storage::io::').replace('storage::delivery::','storage::recovery::')
 s=s.replace('ai_game_runtime::persistence::','ai_game_runtime::session::')
 s=re.sub(r'::< (?:crate::test_context::TestContext|crate::storage::Context) >','',s)
 # Rustfmt accepts an optional trailing comma before a closing call delimiter.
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
out=ROOT/('artifacts/engine-product/N11/storage-audit-'+a.attempt);out.mkdir(exist_ok=False)
z=zipfile.ZipFile(ROOT/'artifacts/engine-product/N11/storage-before-01/source.zip')
current=native_sources();before={n:assertions(z.read(n).decode('utf8')) for n in z.namelist() if n.startswith('crates/') and n.endswith('.rs')}
after={n:assertions((ROOT/n).read_text(encoding='utf8')) for n in current if n.startswith('crates/') and n.endswith('.rs')}
moves=json.loads((ROOT/'artifacts/engine-product/N11/storage-moves-01.json').read_bytes())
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
report={'status':'FAIL' if missing else 'PASS','originalAssertions':sum(map(len,before.values())),'actualAssertions':sum(map(len,after.values())),'originalRustFiles':len(before),'missingAssertions':missing,'retiredPaths':list(moves),'externalPackagesUnchanged':True,'changedSources':[n for n in current if n not in z.namelist() or sha(ROOT/n)!=hashlib.sha256(z.read(n)).hexdigest()]}
write_new(out/'sources.json',current);write_new(out/'sources-result.json',report);write_new(out/'assertions.json',assign)
print({k:v for k,v in report.items() if k not in ['missingAssertions','changedSources','retiredPaths']},'missing',len(missing))
assert not missing
if a.tests:
 old=json.loads((ROOT/'artifacts/engine-product/N11/tests-storage-before-01/result.json').read_bytes())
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
  # The old probe included the exact same files.rs/partitions test sources as
  # Player. Each old target identity maps to the actual Server test; no assertion
  # or logical case is removed, and duplicated executions are reported explicitly.
  alias=used[i]>0
  if alias:
   assert o['package']=='ai-game-player' and o['name'].startswith('storage::files::') and c['package']=='ai-game-storage',(o,c)
   previous=next(m for m in mapping if m['after']==c)['before']
   assert previous['name']==o['name'] and previous['target']!=o['target']
  used[i]+=1;mapping.append({'before':o,'after':c,'sameStatus':True,'duplicateOriginalTargetAlias':alias})
 added=[c for i,c in enumerate(newrows) if not used[i]]
 assert not added,added
 aliases=[m for m in mapping if m['duplicateOriginalTargetAlias']]
 assert len(aliases)==17
 write_new(out/'test-mapping.json',mapping)
 write_new(out/'tests-result.json',{'status':'PASS','originalCases':len(mapping),'actualCases':len(newrows),'duplicatedOriginalContainerExecutions':len(aliases),'addedCases':added,'missingCases':[],'statusChanges':[],'originalStatuses':dict(collections.Counter(r['before']['status'] for r in mapping)),'actualStatuses':dict(collections.Counter(r['status'] for r in newrows))})
 print('original identities preserved',len(mapping),'actual cases',len(newrows),'duplicate original target aliases',len(aliases))
