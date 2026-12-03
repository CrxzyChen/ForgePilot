"""Preserve every original assertion and source identity through the complete Rendering owner migration."""
from pathlib import Path
import collections,re,json,zipfile,sys

from sources import ROOT,sha
z=zipfile.ZipFile(ROOT/'artifacts/engine-product/N11/rendering-owner-before-01/source.zip')
token=re.compile(r'//[^\n]*|/\*[\s\S]*?\*/|(?:br|r)(?P<h>\#*)"[\s\S]*?"(?P=h)|b?"(?:\\.|[^"\\])*"|b?\'(?:\\.|[^\'\\])\'|[A-Za-z_][A-Za-z_0-9]*|[^\s]',re.M)
def tokens(s):return [m[0] for m in token.finditer(s.replace('\r\n','\n')) if not m[0].startswith(('//','/*'))]
def norm(s):
 s=' '.join(s).replace(' : : ','::')
 for name in ['crate::','ai_game_rendering::','inspection::backend::']:s=s.replace(name,'')
 s=s.replace('platform::','gpu_wgpu::')
 for a,b in [(' . inspect_preparation ( )',' . preparation ( )'),(' . inspect_parts ( )',' . parts'),(' . identity ( )',' . id'),(' . renderer_released ( )',' . renderer . is_none ( )'),(' . inspect_scene_mut ( )',' . scene'),(' . inspect_scene ( )',' . scene'),(' . inspect_graphics ( )',' . graphics'),(' . inspect_pipeline_mut ( )',' . scene_pipeline'),(' . inspect_pipeline ( )',' . scene_pipeline'),(' . inspect_mesh_vertex_count ( )',' . mesh_vertex_count'),(' . inspect_white_texture ( )',' . white_texture'),(' . inspect_renderer ( )',' . renderer'),(' . inspect_draws ( )',' . scene_items'),(' . server',''),(' . inspect_len ( )',' . entries . len ( )'),(' . inspect_bytes ( )',' . bytes'),(' . inspect_reused ( )',' . reused'),('SceneResources','RenderScene')]:s=s.replace(a,b)
 s=s.replace(' . entries . len ( ) . eq ( & 0 )',' . entries . is_empty ( )')
 s=s.replace('state . output . scene_items','state . scene_items').replace('input_charge::observer_charge','native_delivery_budget::observer_charge')
 s=s.replace('draw_types::Vertex3D','gpu_wgpu::drawing::Vertex3D')
 s=s.replace('Versions::from_parts ( & p . parts , | row | p . attachments . as_ref ( ) . is_some_and ( | p | p . affects ( row ) ) )','Versions::from_packet ( & p )')
 s=s.replace('| | session_source::scenes::admit ( & bundle , & scene ) . map ( | ( active , _ ) | active )','& scene')
 s=s.replace('ai_game_runtime::admission::ComponentSchemas::from_json ( & serde_json::to_vec ( & invalid_registry ) . unwrap ( ) )','admit ( & serde_json::to_vec ( & invalid_registry ) . unwrap ( ) )')
 s=s.replace('native_controller_resources::verify_bundle ( & root , & bundle , & scene , Default::default ( ) , )','native_controller_resources::verify_bundle ( & root , & bundle , & scene , Default::default ( ) )')
 s=s.replace('old . iter ( ) . all ( | key | { ! renderer . scene . resources . gpu . texture_cache . contains_key ( key ) } )','old . iter ( ) . all ( | key | ! renderer . scene . resources . gpu . texture_cache . contains_key ( key ) )')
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
import argparse,tomllib,hashlib
from sources import native_sources,write_new
p=argparse.ArgumentParser();p.add_argument('attempt');p.add_argument('--tests');a=p.parse_args()
assert re.fullmatch('[a-z0-9-]+',a.attempt)
out=ROOT/('artifacts/engine-product/N11/rendering-owner-audit-'+a.attempt);out.mkdir(exist_ok=False)
base=ROOT/'artifacts/engine-product/N11'
edges=collections.defaultdict(set)
initial=json.loads((base/'rendering-owner-moves-01.json').read_bytes())
for x,y in initial['moves'].items():edges[x].add(y)
for name in ['integration-tests-01','gpu-tests-01','gpu-tests-02','diagnostics-moves-01','backend-moves-01']:
 data=json.loads((base/('rendering-owner-'+name+'.json')).read_bytes())
 if isinstance(data,dict):data=[{'source':k,'target':v} for k,v in data.items()]
 for row in data:
  x=row['source'].replace('\\','/');y=row['target'].replace('\\','/');edges[x].add(y)
P='crates/player/src/';S='crates/servers/rendering/src/'
for x,ys in {
 'native_shared_presentation.rs':[S+'draw_source.rs'],
 'native_delivery_budget.rs':[S+'input_charge.rs'],
 'output.rs':[S+'controller_frame.rs'],
 'ui_glyph_cache_v2.rs':[S+'raster_glyph.rs'],
 'session_source_catalog.rs':['crates/engine-core/src/semantic_id.rs'],
 'render_service_owner.rs':[S+'gpu_wgpu/service.rs'],
 'visual/render_output.rs':[S+'gpu_wgpu/service.rs'],
 'visual/render_owner.rs':[S+'gpu_wgpu/service.rs'],
 'native_controller_lifecycle_probe.rs':[S+'gpu_wgpu/diagnostics/controller_lifecycle.rs'],
}.items():edges[P+x].update(ys)
for x,y in [('controller_gpu_diagnostics.rs','actual_resident_observation_preserves_vertices_work_and_held_cadence.rs'),('controller_upload_events_tests.rs','controller_upload_actual_gpu_cold_hot_held_selected_failure_device_and_output_parity.rs'),('platform/render_pipeline/environment_visibility_tests.rs','environment_visibility_versions_bounds_and_projection.rs')]:edges[P+x].add(P+'rendering_integration/'+y)
edges[P+'platform/drawing.rs'].add(S+'draw_types.rs')
def targets(old,visited=None):
 visited=set() if visited is None else visited
 if old in visited:return set()
 visited.add(old);result={old} if (ROOT/old).is_file() else set()
 for n in edges[old]:result.update(targets(n,visited))
 return result
before={};after={};available=collections.defaultdict(list)
for n in z.namelist():
 if n.startswith('crates/') and n.endswith('.rs'):before[n]=assertions(z.read(n).decode('utf8'))
for path in (ROOT/'crates').rglob('*.rs'):
 if 'target' in path.parts:continue
 n=path.relative_to(ROOT).as_posix();after[n]=assertions(path.read_text(encoding='utf8'))
 for index,expression in enumerate(after[n]):available[expression].append((n,index))
# First reserve byte-identical files, then match changed files with declared moves first.
order=sorted(before,key=lambda n:(not ((ROOT/n).is_file() and (ROOT/n).read_bytes()==z.read(n)),n))
assignments=[];missing=[];file_targets={n:targets(n) for n in before}
for n in order:
 for index,expression in enumerate(before[n]):
  candidates=available[expression]
  candidates.sort(key=lambda item:(item[0] not in file_targets[n],item[0]!=n,item))
  if not candidates:missing.append({'file':n,'index':index,'assertion':expression});continue
  dest,j=candidates.pop(0);file_targets[n].add(dest)
  assignments.append({'before':n,'index':index,'after':dest,'afterIndex':j,'normalizedSha256':hashlib.sha256(expression.encode()).hexdigest()})
retired=sorted(n for n in z.namelist() if n.startswith(P) and n.endswith(('.rs','.wgsl')) and not (ROOT/n).exists())
files=[{'before':n,'beforeSha256':hashlib.sha256(z.read(n)).hexdigest(),'targets':{d:sha(ROOT/d) for d in sorted(file_targets[n])},'originalAssertions':len(before[n]),'changed':not ((ROOT/n).is_file() and (ROOT/n).read_bytes()==z.read(n))} for n in before]
external_before=[p for p in tomllib.loads(z.read('Cargo.lock').decode())['package'] if p.get('source')]
external_after=[p for p in tomllib.loads((ROOT/'Cargo.lock').read_text())['package'] if p.get('source')]
assert external_before==external_after,'External package versions/dependency resolutions changed'
current=native_sources();write_new(out/'sources.json',current);write_new(out/'files.json',files);write_new(out/'assertions.json',assignments)
write_new(out/'dependencies.json',{'status':'PASS','externalPackagesUnchanged':True,'externalPackages':len(external_after),'changedLocalPackages':[p['name'] for p in tomllib.loads((ROOT/'Cargo.lock').read_text())['package'] if not p.get('source') and p not in tomllib.loads(z.read('Cargo.lock').decode())['package']]})
report={'status':'FAIL' if missing else 'PASS','originalRustFiles':len(before),'changedOriginalRustFiles':sum(r['changed'] for r in files),'originalAssertions':sum(map(len,before.values())),'actualAssertions':sum(map(len,after.values())),'missingAssertions':missing,'retiredPaths':retired,'scope':'One-to-one assignment of every original assertion; exact tokens except named module/DTO/private test getter/admission closure and rustfmt-only expression adaptations. Every source/assertion target is recorded; original test registration/status audited separately. No predicates, expected values or ignores weakened.','scriptSha256':sha(__file__)}
write_new(out/'sources-result.json',report);print({k:report[k] for k in ['status','originalRustFiles','changedOriginalRustFiles','originalAssertions','actualAssertions']});assert not missing
if not a.tests:raise SystemExit(0)
old_path=base/'tests-rendering-01/result.json';new_path=ROOT/a.tests
old=json.loads(old_path.read_bytes());new=json.loads(new_path.read_bytes());assert new['sourcesUnchanged'] and not new['mismatches'];assert json.loads(new_path.with_name('sources.json').read_bytes())==current
# Original suffix identifies each moved test; package/namespace remains explicit in evidence.
oldrows=[{'package':r['package'],**c} for r in old['runs'] for c in r['cases']]
newrows=[{'package':r['package'],**c} for r in new['runs'] for c in r['cases']]
originals=collections.defaultdict(list)
for c in oldrows:originals[c['name'].split('::')[-1]].append(c)
mapping=[]
for c in newrows:
 possible=originals[c['name'].split('::')[-1]]
 exact=[p for p in possible if (p['package'],p['name'])==(c['package'],c['name'])]
 same_name=[p for p in possible if p['name']==c['name'].replace('gpu_wgpu::','platform::',1)]
 if exact:origin=exact[0]
 elif len(same_name)==1:origin=same_name[0]
 else:
  assert len(possible)==1,(c,possible)
  origin=possible[0]
 possible.remove(origin);mapping.append({'actual':c,'original':origin})
remaining=[c for rows in originals.values() for c in rows];changed=[p for p in mapping if p['actual']['status']!=p['original']['status']]
write_new(out/'test-mapping.json',mapping)
res={'status':'PASS' if not remaining and not changed else 'FAIL','originalCases':len(oldrows),'actualCases':len(newrows),'missing':remaining,'changed':changed,'totals':{s:sum(c['status'].startswith(s) for c in newrows) for s in ['ok','FAILED','ignored']},'inputs':{str(f.relative_to(ROOT)):sha(f) for f in [old_path,new_path]}}
failure_signatures=[]
for pair in mapping:
 if pair['actual']['status']!='FAILED':continue
 def failure_block(run_dir,case):
  text=(run_dir/(case['package']+'.log')).read_text(encoding='utf8')
  match=re.search(r'---- '+re.escape(case['name'])+r' stdout ----([\s\S]*?)(?=\n---- |\n\nfailures:)',text)
  assert match,case
  return re.sub(r"' \(\d+\) panicked", "' (<thread>) panicked",match[1].strip())
 before_failure=failure_block(old_path.parent,pair['original']);after_failure=failure_block(new_path.parent,pair['actual'])
 assert before_failure==after_failure,(before_failure,after_failure)
 failure_signatures.append({'case':pair['actual']['name'],'unchanged':True,'signature':after_failure})
res['failureSignatures']=failure_signatures
write_new(out/'tests-result.json',res);print(res);assert not remaining and not changed
