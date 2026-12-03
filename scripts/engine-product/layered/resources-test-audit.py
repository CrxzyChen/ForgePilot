"""Original test identities/results, including ignored and failing cases, survive N11-04."""
import collections,json,re,sys
from pathlib import Path
from sources import ROOT,write_new,sha
assert len(sys.argv)==2 and re.fullmatch('[a-z0-9-]+',sys.argv[1])
out=ROOT/('artifacts/engine-product/N11/resources-test-audit-'+sys.argv[1]);out.mkdir(exist_ok=False)
before_path=ROOT/'artifacts/engine-product/N11/tests-simulation-02/result.json'
after_path=ROOT/'artifacts/engine-product/N11/tests-resources-04/result.json'
before=json.loads(before_path.read_bytes());after=json.loads(after_path.read_bytes())
assert after['sourcesUnchanged'] and not after['mismatches']
original=next(r for r in before['runs'] if r['package']=='ai-game-player')['cases']
def old_name(package,name):
    if package=='ai-game-resources':return 'resources::'+name
    changes=[('content::source_cache_tests::','animation_source_cache::'),('content::model_cache_tests::','animation_model_cache::'),('render_resources::','platform::resources::')]
    changes += [('content::'+n+'::',n+'::') for n in ['animation_resource','animation_selected_resources','animation_snapshot','static_glb','static_texture_source']]
    changes += [('content::'+n+'::','resources::'+n+'::') for n in ['image','mip','light_probes','reflection_probes','texture_delivery']]
    for new,old in changes:
        if name.startswith(new):return old+name[len(new):]
    return name
actual=[{'name':old_name(r['package'],c['name']),'actual':c['name'],'package':r['package'],'status':c['status']} for r in after['runs'] for c in r['cases']]
a=collections.Counter((c['name'],c['status']) for c in original);b=collections.Counter((c['name'],c['status']) for c in actual)
missing=a-b;added=b-a
assert not missing,list(missing.elements())
assert {n for n,_ in added}=={
 'content::owner::tests::device_handoff_preserves_cancelled_lane_capacity_until_worker_finishes',
 'animation_selected_residency_test::resources_cpu_leases_survive_device_generation_and_release_explicitly',
},list(added.elements())
write_new(out/'mapping.json',actual)
report={'status':'PASS','originalCases':len(original),'actualCases':len(actual),'originalResultsPreserved':True,'newCases':[{'name':n,'status':s} for n,s in added.elements()],
 'totals':{s:sum(c['status'].startswith(s) for c in actual) for s in ['ok','FAILED','ignored']},
 'inputs':{str(p.relative_to(ROOT)):sha(p) for p in [before_path,after_path]},'scope':'Original all-target Player cases moved across packages/modules without dropping identities, failure, ignores or assertions. Additional actual-device execution is recorded separately.','scriptSha256':sha(__file__)}
write_new(out/'result.json',report);print(json.dumps(report,ensure_ascii=False))
