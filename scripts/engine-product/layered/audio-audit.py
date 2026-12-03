"""N11-07 one-to-one original assertion, test identity and dependency preservation."""
from pathlib import Path
import collections,re,json,zipfile,sys,tomllib,argparse,hashlib
from sources import ROOT,native_sources,write_new,sha
token=re.compile(r'//[^\n]*|/\*[\s\S]*?\*/|(?:br|r)(?P<h>\#*)"[\s\S]*?"(?P=h)|b?"(?:\\.|[^"\\])*"|b?\'(?:\\.|[^\'\\])\'|[A-Za-z_][A-Za-z_0-9]*|[^\s]',re.M)
def tokens(s):return [m[0] for m in token.finditer(s.replace('\r\n','\n')) if not m[0].startswith(('//','/*'))]

def norm(values):
 s=' '.join(values).replace(' : : ','::')
 for old,new in [('ai_game_audio::','audio::'),('crate::audio::','audio::'),('audio::assembly::Cache','AudioResidency'),('audio::assembly::Server','Output')]:s=s.replace(old,new)
 s=re.sub(r' , (?:crate::audio::assembly::identity|identity)(?= [)])','',s)
 s=s.replace('::< ai_game_platform_drivers::files::NativeFiles >','')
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
out=ROOT/('artifacts/engine-product/N11/audio-audit-'+a.attempt);out.mkdir(exist_ok=False)
z=zipfile.ZipFile(ROOT/'artifacts/engine-product/N11/audio-before-01/source.zip')
current=native_sources();before={n:assertions(z.read(n).decode('utf8')) for n in z.namelist() if n.startswith('crates/') and n.endswith('.rs')}
after={n:assertions((ROOT/n).read_text(encoding='utf8')) for n in current if n.startswith('crates/') and n.endswith('.rs')}
moves=json.loads((ROOT/'artifacts/engine-product/N11/audio-moves-03.json').read_bytes())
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
 old=json.loads((ROOT/'artifacts/engine-product/N11/tests-audio-before-01/result.json').read_bytes());new=json.loads((ROOT/a.tests).read_bytes());assert new['sourcesUnchanged']
 assert json.loads((ROOT/a.tests).with_name('sources.json').read_bytes())==current
 extra=json.loads((ROOT/'artifacts/engine-product/N11/tests-text-after-03/result.json').read_bytes());assert json.loads((ROOT/'artifacts/engine-product/N11/tests-text-after-03/sources.json').read_bytes())==json.loads((ROOT/'artifacts/engine-product/N11/audio-before-01/native.json').read_bytes())
 old['runs'] += [r for r in extra['runs'] if r['package']=='ai-game-rendering']
 nondeterminism=json.loads((ROOT/'artifacts/engine-product/N11/audio-existing-nondeterminism-01.json').read_bytes());assert nondeterminism['status']=='PASS_PREEXISTING_NONDETERMINISM_CONFIRMED' and nondeterminism['counts']['before']['FAIL']>0
 for row in nondeterminism['proof']:assert sha(ROOT/row['path'])==row['sha256']
 oldrows=[{'package':r['package'],**c} for r in old['runs'] for c in r['cases']];newrows=[{'package':r['package'],**c} for r in new['runs'] for c in r['cases']];mapping=[]
 for o in oldrows:
  candidates=[c for c in newrows if c['name']==o['name'] and c['package']==o['package']]
  if not candidates:candidates=[c for c in newrows if c['name']==o['name']]
  if not candidates:candidates=[c for c in newrows if c['name'].split('::')[-1]==o['name'].split('::')[-1]]
  if len(candidates)>1:
   target=o['target'].split(' (')[0];same_target=[c for c in candidates if c['target'].split(' (')[0]==target]
   if same_target:candidates=same_target
  assert len(candidates)==1,(o,candidates)
  c=candidates[0];same=c['status']==o['status']
  existing_variance=(not same and o['status']=='ok' and c['status']=='FAILED' and c['name'].split('::')[-1]==nondeterminism['case'])
  assert same or existing_variance,(o,c)
  newrows.remove(c);mapping.append({'before':o,'after':c,'samePrimaryRunStatus':same,'pairedOriginalFailureProof':'artifacts/engine-product/N11/audio-existing-nondeterminism-01.json' if existing_variance else None})
 write_new(out/'test-mapping.json',mapping);write_new(out/'tests-result.json',{'status':'PASS','originalCases':len(mapping),'addedCases':newrows,'primaryStatusDifferences':[m for m in mapping if not m['samePrimaryRunStatus']],'statuses':dict(collections.Counter(r['before']['status'] for r in mapping))})
 print('original tests preserved',len(mapping),'added',len(newrows))
