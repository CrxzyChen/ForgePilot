"""N11-05 slice: immutable source/assertion and actual test identity audit."""
import collections,hashlib,json,re,sys,zipfile
from pathlib import Path
from sources import ROOT,native_sources,sha,write_new

assert len(sys.argv)==2 and re.fullmatch('[a-z0-9-]+',sys.argv[1])
out=ROOT/('artifacts/engine-product/N11/rendering-audit-'+sys.argv[1]);out.mkdir(exist_ok=False)
P='crates/player/src/';S='crates/servers/rendering/src/'
migration=json.loads((ROOT/'artifacts/engine-product/N11/rendering-moves-01.json').read_bytes())
token=re.compile(r'//[^\n]*|/\*[\s\S]*?\*/|(?:br|r)(?P<hashes>\#*)"[\s\S]*?"(?P=hashes)|b?"(?:\\.|[^"\\])*"|b?\'(?:\\.|[^\'\\])\'|[A-Za-z_][A-Za-z_0-9]*|[^\s]',re.M)
def tokens(s):return [m[0] for m in token.finditer(s.replace('\r\n','\n')) if not m[0].startswith(('//','/*'))]
names={
 'crate :: native_render_visibility':'ai_game_rendering :: visibility',
 'native_render_visibility':'ai_game_rendering :: visibility',
 'crate :: render_quality':'ai_game_rendering :: quality',
 'render_quality':'ai_game_rendering :: quality',
 'crate :: shadow_settings':'ai_game_rendering :: shadow',
 'shadow_settings':'ai_game_rendering :: shadow',
 'crate :: water_material':'ai_game_rendering :: material :: water',
 'water_material':'ai_game_rendering :: material :: water',
 'crate :: multisample_target':'ai_game_rendering',
 'multisample_target':'ai_game_rendering',
 'crate :: visual :: material_graph':'ai_game_rendering :: material :: graph',
 'crate :: platform :: static_residency':'ai_game_rendering :: residency',
}
def normalized(items,old):
 s=' '.join(items).replace(' : : ',' :: ')
 for a,b in names.items():s=s.replace(a+' ::',b+' ::')
 # Original concrete &Arc coercion is now explicit at the typed boundary.
 if old==P+'native_mesh_instances.rs':s=s.replace('mesh . as_ref ( )','mesh')
 # Only these two existing assertions receive the frozen Runtime period.
 if old==P+'water_material.rs':
  for tick in [0,60]:s=s.replace(' '.join(tokens(f'seconds({tick}, 16_666_667)')), ' '.join(tokens(f'seconds({tick})')))
 return s
def assertions(s,old):
 items=tokens(s); found=[]
 for i,t in enumerate(items[:-2]):
  if re.fullmatch(r'(?:debug_)?assert\w*',t) and items[i+1]=='!' and items[i+2] in '({[':
   depth=0
   for j in range(i+2,len(items)):
    if items[j] in ('(','{','['):depth+=1
    elif items[j] in (')','}',']'):depth-=1
    if depth==0:found.append(normalized(items[i:j+1],old));break
   else:raise AssertionError('Unterminated assertion')
 return collections.Counter(found)
rows=[];failures=[]
with zipfile.ZipFile(ROOT/'artifacts/engine-product/N11/rendering-before-01/source.zip') as z:
 for old in z.namelist():
  if not old.startswith('crates/') or not old.endswith('.rs'):continue
  targets=[migration['moves'].get(old,old)]
  if old in migration['splitTests']:targets.append(migration['splitTests'][old])
  a=z.read(old); parts=[(ROOT/p).read_bytes() for p in targets]
  before=assertions(a.decode('utf8'),old);after=sum((assertions(b.decode('utf8'),old) for b in parts),collections.Counter())
  missing=before-after
  if missing:failures.append({'before':old,'targets':targets,'missing':list(missing.elements())})
  rows.append({'before':old,'targets':targets,'changed':len(parts)!=1 or a!=parts[0], 'originalAssertions':sum(before.values()),'beforeSha256':hashlib.sha256(a).hexdigest(),'afterSha256':{p:sha(ROOT/p) for p in targets}})
retired=list(migration['moves']);assert all(not (ROOT/p).exists() for p in retired)
write_new(out/'files.json',rows);write_new(out/'sources.json',native_sources())
report={'status':'FAIL' if failures else 'PASS','originalRustFiles':len(rows),'changedOriginalRustFiles':sum(r['changed'] for r in rows),'originalAssertions':sum(r['originalAssertions'] for r in rows),'missingAssertions':failures,'retiredPaths':retired,'scope':'Frozen original assertions preserved per source file, aggregating the explicit visibility test split. Only named import, typed borrow and frozen tick-period adaptations normalize. No assertion removed.','scriptSha256':sha(__file__)}
write_new(out/'sources-result.json',report);print(json.dumps(report,ensure_ascii=False))
if failures:raise SystemExit(1)
before_path=ROOT/'artifacts/engine-product/N11/tests-resources-04/result.json'
after_path=ROOT/'artifacts/engine-product/N11/tests-rendering-01/result.json'
if not after_path.exists():raise SystemExit(0)
before=json.loads(before_path.read_bytes());after=json.loads(after_path.read_bytes());assert after['sourcesUnchanged'] and not after['mismatches']
def original(package,name):
 if package=='ai-game-rendering':
  for new,old in [('material::graph::','visual::material_graph::'),('material::water::','water_material::'),('quality::','render_quality::'),('shadow::','shadow_settings::'),('visibility::','native_render_visibility::'),('pipeline::','platform::render_pipeline::plan::')]:
   if name.startswith(new):return 'ai-game-player',old+name[len(new):]
  raise AssertionError('Unmapped Rendering test: '+name)
 if name.startswith('rendering_visibility_tests::'):name=name.replace('rendering_visibility_tests::','native_render_visibility::tests::',1)
 return package,name
old=collections.Counter((r['package'],c['name'],c['status']) for r in before['runs'] for c in r['cases'])
mapping=[{'package':r['package'],'name':c['name'],'original':original(r['package'],c['name']),'status':c['status']} for r in after['runs'] for c in r['cases']]
current=collections.Counter((*c['original'],c['status']) for c in mapping)
missing=old-current;added=current-old
write_new(out/'test-mapping.json',mapping)
write_new(out/'tests-result.json',{'status':'PASS' if not missing and not added else 'FAIL','originalCases':sum(old.values()),'actualCases':len(mapping),'missing':list(missing.elements()),'added':list(added.elements()),'totals':{s:sum(c['status'].startswith(s) for c in mapping) for s in ['ok','FAILED','ignored']},'inputs':{str(p.relative_to(ROOT)):sha(p) for p in [before_path,after_path]}})
assert not missing and not added,(missing,added)
