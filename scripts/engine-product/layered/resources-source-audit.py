"""N11-04 assertion and retirement audit against immutable pre-migration bytes."""
import collections, hashlib, json, re, sys, zipfile
from pathlib import Path
from sources import ROOT, native_sources, sha, write_new

assert len(sys.argv)==2 and re.fullmatch('[a-z0-9-]+',sys.argv[1])
out=ROOT/('artifacts/engine-product/N11/resources-source-audit-'+sys.argv[1]);out.mkdir(exist_ok=False)
P='crates/player/src/'
def relocated(old):
    if old in [P+'resources/read.rs',P+'resources/pool.rs']:
        return 'crates/servers/resources/src/'+Path(old).name
    if old==P+'animation_source_cache.rs':return P+'content/source_cache_tests.rs'
    if old==P+'animation_model_cache.rs':return P+'content/model_cache_tests.rs'
    if old==P+'platform/resources.rs':return P+'render_resources/mod.rs'
    if old.startswith(P+'platform/resources/'):return old.replace(P+'platform/resources/',P+'render_resources/')
    if old.startswith(P+'resources/'):return old.replace(P+'resources/',P+'content/')
    if Path(old).name in [n+'.rs' for n in ['animation_resource','animation_selected_resources','animation_cold_prepare','animation_cold_prepare_tests','animation_generation_tests','static_glb','static_texture_source','animation_snapshot']] and old.startswith(P) and '/' not in old[len(P):]:return P+'content/'+Path(old).name
    return old
token=re.compile(r'//[^\n]*|/\*[\s\S]*?\*/|(?:br|r)(?P<hashes>\#*)"[\s\S]*?"(?P=hashes)|b?"(?:\\.|[^"\\])*"|b?\'(?:\\.|[^\'\\])\'|[A-Za-z_][A-Za-z_0-9]*|[^\s]',re.M)
def tokens(s):return [m[0] for m in token.finditer(s.replace('\r\n','\n')) if not m[0].startswith(('//','/*'))]
def normalized(items,old):
    s=' '.join(items).replace(' : : ', ' :: ')
    # Only explicit module/field migration and inspection accessors are allowed.
    s=s.replace('crate :: resources :: pool ::','ai_game_resources :: pool ::').replace('resources :: pool ::','ai_game_resources :: pool ::')
    s=s.replace('crate :: resources :: read ::','crate :: content ::').replace('resources :: read ::','content ::')
    for domain in ['texture_delivery','image','mip','light_probes','reflection_probes']:
        s=s.replace('resources :: '+domain+' ::','content :: '+domain+' ::')
    fields={'cpu': ['animation_models', 'animation_sources', 'mesh_reads', 'selected_animation_generation', 'selected_animation_resources', 'texture_reads', 'ui_texture_sources'], 'gpu': ['animation_gpu', 'bone_lod_cache', 'demand', 'mesh_cache', 'mesh_requests', 'pending_meshes', 'pending_texture', 'previous_scene_texture_keys', 'residency', 'scene_texture_keys', 'shared_textures', 'static_mesh_budget', 'static_resource_work', 'static_texture_work', 'streamed_meshes', 'streamed_textures', 'texture_cache', 'texture_request', 'ui_texture_work', 'upload_budget', 'upload_work']}
    for name in fields['cpu']+fields['gpu']:
        s=s.replace('. content . '+name,'. '+name).replace('. gpu . '+name,'. '+name)
    s=s.replace('. gpu . upload_quota', '. upload_quota')
    s=s.replace('. content . animation_content_version','. selected_animation_generation')
    s=s.replace('. resources . content . light_probes','. light_probes').replace('. resources . content . reflection_probes','. reflection_probes')
    if old==P+'animation_source_cache.rs':
        s=s.replace('. entries . len ( )','. retained ( ) . 0').replace('cache . bytes','cache . retained ( ) . 1').replace('animation_sources . bytes','animation_sources . retained ( ) . 1')
    if old==P+'animation_model_cache.rs':
        for field,access in [('source_bytes','retained ( ) . 1'),('decoded_bytes','retained ( ) . 2'),('source_limit','limits ( ) . 0'),('decoded_limit','limits ( ) . 1')]:s=s.replace('cache . '+field,'cache . '+access)
    return s
def assertions(items,old):
    found=[]
    for i,t in enumerate(items[:-2]):
        if re.fullmatch(r'(?:debug_)?assert\w*',t) and items[i+1]=='!' and items[i+2] in '({[':
            depth=0
            for j in range(i+2,len(items)):
                if items[j] in ('(','{','['):depth+=1
                elif items[j] in (')','}',']'):depth-=1
                if depth==0:found.append(normalized(items[i:j+1],old));break
            else:raise AssertionError('Unterminated assertion')
    return collections.Counter(found)
rows=[]; failures=[]
with zipfile.ZipFile(ROOT/'artifacts/engine-product/N11/resources-before-01/source.zip') as z:
    for old in z.namelist():
        if not old.startswith('crates/') or not old.endswith('.rs'):continue
        new=relocated(old);a=z.read(old);b=(ROOT/new).read_bytes()
        before=assertions(tokens(a.decode('utf8')),old);after=assertions(tokens(b.decode('utf8')),old)
        missing=before-after
        if missing:failures.append({'before':old,'after':new,'missing':list(missing.elements())})
        rows.append({'before':old,'after':new,'moved':old!=new,'changed':a!=b,'assertions':sum(before.values()),'addedAssertions':sum((after-before).values()),'beforeSha256':hashlib.sha256(a).hexdigest(),'afterSha256':sha(ROOT/new)})
retired=json.loads((ROOT/'docs/development/contracts/N11-LAYER-BOUNDARIES.json').read_bytes())['retiredPaths']
assert all(not (ROOT/p).exists() for p in retired)
write_new(out/'files.json',rows);write_new(out/'sources.json',native_sources())
write_new(out/'result.json',{'status':'FAIL' if failures else 'PASS','files':len(rows),'moved':sum(r['moved'] for r in rows),'originalAssertions':sum(r['assertions'] for r in rows),'addedAssertions':sum(r['addedAssertions'] for r in rows),'missingAssertions':failures,'retiredPaths':retired,'scope':'All frozen Rust assertions preserved as a multiset per original file, with explicit module/owner/inspection accessor mapping. New tests are additional; test identity/results and ordinary behavior are checked separately.','scriptSha256':sha(__file__)})
print(json.dumps({'status':'FAIL' if failures else 'PASS','files':len(rows),'assertions':sum(r['assertions'] for r in rows),'missingFiles':[f['before'] for f in failures]}))
raise SystemExit(bool(failures))
