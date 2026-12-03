"""Verify resource-path selection and preserve actual full Studio outcomes."""
import hashlib,json,sys,tempfile,traceback
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-runtime-resource-paths'))
bindings={};cases=[]
def bind(path,expected=None):
    p=ROOT/path
    with p.open('rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
    assert expected is None or sha==expected,str(p)
    bindings[str(p)]=sha
    return p

def read(path):return json.loads(bind(path).read_text(encoding='utf8'))

def gate(path,count,historical=False):
    g=read(path);assert len(g['cases'])==count and g['changedInputs']==g['skips']==[]
    assert g['failures']==[c for c in g['cases'] if c['status']=='FAIL']
    for p,sha in g['hashes'].items():bind(Path(path).parent/g['sourceSnapshots'][p] if historical else p,sha)
    for p,sha in g['artifactHashes'].items():bind(p,sha)
    return g

def lifecycle(path,count):
    g=gate(path,2);assert g['cases'][0]['status']=='PASS'
    folder=Path(g['cases'][0]['details']['receipt']).parent
    rows=read(folder/'cycles.json');budget=read(folder/'cycle-budgets.json')
    assert len(rows)==count and budget['postCycleGrowthBudgetMiB']==32 and budget['closeBudgetMs']==2000
    warm=rows[0]['afterCloseTree'];growth=[]
    for i,r in enumerate(rows):
        assert r['cycle']==i and r['completedFrames']==len(r['frames'])==120
        assert len({f['captureSha256'] for f in r['frames']})==120
        assert r['committedTicks']==r['lastTick']-r['firstTick']>=120
        assert r['audioClosed']['starts']==r['audioClosed']['stops']==(i+1)*32
        assert r['audioClosed']['contexts']==[] and r['audioClosed']['liveCursors']==0
        tree=r['afterCloseTree'];assert tree['status']=='MEASURED'
        assert (tree['rootPid'],tree['rootBirth'])==(warm['rootPid'],warm['rootBirth'])
        assert tree['rssBytes']==sum(p['rssBytes'] for p in tree['processes'])
        growth.append((tree['rssBytes']-warm['rssBytes'])/1048576)
        assert budget['measurements'][i]['growthMiB']==growth[-1] and budget['measurements'][i]['closeMs']==r['closeMs']
    passed=max(growth)<=32 and max(r['closeMs'] for r in rows)<=2000
    assert (g['status']=='PASS')==passed
    def roles(row):
        labels={p['pid']:p for p in row['afterClose']};totals={}
        for p in row['afterCloseTree']['processes']:
            label=labels.get(p['pid'])
            if label:
                assert abs(int(p['birthFileTime100ns'])/10000-11644473600000-label['creationTime'])<2
                name=label['type']+(':'+label['serviceName'] if label.get('serviceName') else '')
            else:name=p['name']
            totals[name]=totals.get(name,0)+p['rssBytes']
        assert sum(totals.values())==row['afterCloseTree']['rssBytes']
        return totals
    peak=growth.index(max(growth));base=roles(rows[0]);maximum=roles(rows[peak]);final=roles(rows[-1])
    delta=lambda values:{k:(values.get(k,0)-base.get(k,0))/1048576 for k in sorted(set(values)|set(base))}
    return {'receipt':path,'status':g['status'],'cycles':count,'frames':sum(r['completedFrames'] for r in rows),'ticks':sum(r['committedTicks'] for r in rows),'audioPairs':count*32,'maxGrowthMiB':max(growth),'finalGrowthMiB':growth[-1],'peakCycle':peak+1,'peakRoleGrowthMiB':delta(maximum),'finalRoleGrowthMiB':delta(final),'firstOverBudgetCycle':next((i+1 for i,v in enumerate(growth) if v>32),None),'maxCloseMs':max(r['closeMs'] for r in rows),'qualification':'NOT_RUN'}

def component():
    b=gate(sys.argv[1],2,True);c=gate(sys.argv[2],2)
    assert [v['status'] for v in b['cases']]==['PASS','FAIL']
    assert [v['status'] for v in c['cases']]==['PASS','PASS']
    before=b['cases'][0]['details']['result'];after=c['cases'][0]['details']['result']
    assert before['steady']==dict(updates=600,resourceIterations=600,additionalRequests=0)
    assert after['steady']==dict(updates=600,resourceIterations=0,additionalRequests=0)
    assert before['requests']==after['requests'] and before['previewPaths']==after['previewPaths']
    assert before['checks']==after['checks'] and len(after['checks'])==7 and all(x['pass'] for x in after['checks'])
    assert before['retired']==after['retired']==True and before['errors']==after['errors']==[]
    spec=read('docs/testing/R16-RUNTIME-RESOURCE-PATHS.json')
    original=bind(spec['source'],spec['sha256']).read_text(encoding='utf8')
    product=bind('studio/electron/renderer/WorkbenchRuntimeEffects.tsx').read_text(encoding='utf8')
    added="""import { frozenData } from '../../resource-validation/native-immutable-data.ts';
import type { RuntimeAssetReference } from '../../contracts/runtime-session-protocol.ts';

// TypeScript's Array.isArray does not narrow a readonly array union.
const isResourceList = (value: unknown): value is readonly RuntimeAssetReference[] => Array.isArray(value);
"""
    assert added in product;product=product.replace(added,'',1)
    added="""  const renderResources = runtime.renderSnapshot?.payload.resources;
  // Only proven immutable resource and audio inputs can outlive a Tick snapshot. Mutable
  // inputs retain the original snapshot-driven invalidation behavior.
  const resourceInput = frozenData(renderResources) && frozenData(runtime.audioEvents) ? renderResources : runtime.renderSnapshot;
"""
    assert added in product;product=product.replace(added,'',1)
    new="""    () => {
      const resources = isResourceList(resourceInput) ? resourceInput : resourceInput?.payload.resources;
      return [
        ...(resources ?? []),"""
    previous="""    () =>
      [
        ...(runtime.renderSnapshot?.payload.resources ?? []),"""
    assert new in product;product=product.replace(new,previous,1)
    product=product.replace(".filter((path, index, values) => values.indexOf(path) === index);\n    },", ".filter((path, index, values) => values.indexOf(path) === index),",1)
    product=product.replace('      resourceInput,','      runtime.renderSnapshot,',1)
    added=r"""  const pendingPreviewPaths = useMemo(
    () => projectedAssetPaths.filter((path) => !/\.(glb|obj)$/iu.test(path) && !assetPreviews[path]),
    [assetPreviews, projectedAssetPaths],
  );
  const previewRequest = useMemo(
    () => pendingPreviewPaths.length ? {
      paths: pendingPreviewPaths,
      // Preserve snapshot-driven recovery after a failed or pending preview.
      // Completed lists keep a null request across ordinary Tick updates.
      snapshot: runtime.renderSnapshot,
    } : null,
    [pendingPreviewPaths, runtime.renderSnapshot],
  );
"""
    assert added in product;product=product.replace(added,'',1)
    product=product.replace('    for (const path of previewRequest?.paths ?? []) {',r"""    for (const path of projectedAssetPaths) {
      if (/\.(glb|obj)$/iu.test(path)) continue;
      if (assetPreviews[path]) continue;""",1)
    product=product.replace('  }, [previewRequest, setAssetPreviews]);','  }, [assetPreviews, projectedAssetPaths, setAssetPreviews]);',1)
    assert product==original,'Additional product change beyond resource selection'
    failures={}
    for name,receipt,baseline,source,case in [
        ('recoveryFailure','run-kQXRqG','run-PClKZF','before-retry-repair-effects.tsx','failed-preview-recovers-on-next-snapshot'),
        ('mutableAudioFailure','run-sjAs0a','run-4AgLso','before-mutable-audio-repair-effects.tsx','mutable-audio-path-refresh')]:
        failure_path=f'artifacts/engine-functional/R16/runtime-resource-paths/{receipt}/result.json'
        baseline_path=f'artifacts/engine-functional/R16/runtime-resource-paths/{baseline}/result.json'
        frozen=gate(baseline_path,2,True)
        bad=read(failure_path);assert [v['status'] for v in bad['cases']]==['FAIL','PASS'] and bad['skips']==bad['changedInputs']==[]
        for p,sha in bad['hashes'].items():
            if p.replace('\\','/').endswith('studio/electron/renderer/WorkbenchRuntimeEffects.tsx'):
                bind('artifacts/engine-functional/r16-runtime-resource-paths/'+source,sha)
            elif frozen['hashes'].get(p)==sha:
                bind(Path(baseline_path).parent/frozen['sourceSnapshots'][p],sha)
            else:bind(p,sha)
        for p,sha in bad['artifactHashes'].items():bind(p,sha)
        failed=read(next(p for p in bad['artifactHashes'] if Path(p).name=='result.json'))
        assert [v['id'] for v in failed['checks'] if not v['pass']]==[case]
        failures[name]=failure_path
    return {'baseline':sys.argv[1],'candidate':sys.argv[2],**failures,'before':before['steady'],'after':after['steady'],'checks':after['checks'],'requests':len(after['requests']),'source':'Exact reversal; audio hooks, request ports, async callbacks and observation effect unchanged. Pending request batches retain original snapshot retry triggers; all path inputs require immutable proof for Tick reuse.'}
def regression():
    path='artifacts/engine-functional/R16/workbench-runtime-store/run-BkcWmf/result.json'
    g=gate(path,3);assert g['status']=='PASS' and g['failures']==[]
    return {'receipt':path,'cases':3,'scope':'Ordered publication/lifecycle identity and actual legacy-audio state machine with injected media.'}
checks=[('original-effect-work-behavior-and-exact-source',component),('original-runtime-store-regression',regression)]
checks += [(f'lifecycle-{n}',lambda p=p,n=n:lifecycle(p,n)) for p,n in zip(sys.argv[3:],[6,30])]
for name,fn in checks:
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
bind(Path(__file__))
report={'identity':'r16-runtime-resource-paths-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':bindings,'qualification':'NOT_RUN','limits':'Component work and integrity; lifecycle failures remain failures. No native audio endpoint or full qualification.'}
(OUT/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(report['status'],OUT/'result.json');sys.exit(0 if report['status']=='PASS' else 1)
