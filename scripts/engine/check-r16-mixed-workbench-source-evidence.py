"""Independent current mixed source-reopen evidence audit, not full R16 qualification."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

base = Path('artifacts/engine-functional/r16-mixed-workbench-source-evidence')
base.mkdir(parents=True, exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-', dir=base)).resolve()
cases, samples = [], []
inputs = [Path(__file__), Path('docs/testing/R16-MIXED-WORKBENCH-SOURCE.json')]
def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))
def digest(data):
    return hashlib.sha256(data).hexdigest()
def sha(path):
    return digest(Path(path).read_bytes())
def check(name, run):
    try:
        cases.append({'id':name, 'status':'PASS', 'details':run()})
    except Exception as error:
        cases.append({'id':name, 'status':'FAIL', 'error':repr(error)})
def native(tree, name):
    return [(p['pid'],p['birthFileTime100ns']) for p in tree['processes'] if p['name']==name]
def journey(path):
    gate = read(path)
    inputs.append(path)
    assert gate['status']=='PASS' and not gate['changedInputs']
    for name, expected in (gate['hashes'] | gate['artifactHashes']).items():
        assert sha(name)==expected, name
    for name in ['scripts/engine/prepare-r16-mixed-scene-fixture.ts', 'scripts/engine/owned-process-observer-source.ts', 'scripts/engine/owned-process-tree.py', 'scripts/fixtures/model-png.ts', 'docs/testing/R16-MIXED-WORKBENCH-SOURCE.json']:
        assert name in gate['hashes'], name
    build_path = gate['cases'][0]['details'].get('buildReceipt', 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json')
    assert build_path in gate['hashes']
    build=read(build_path)
    for name, expected in (build['hashes'] | build['artifactHashes']).items():
        assert gate['hashes'].get(name)==expected, name
    root=Path(gate['cases'][0]['details']['receipt']).parent
    result=read(root/'workbench-result.json')
    assert result['status']=='PASS' and not result['errors'] and len(result['cases'])==9
    assert all(c['status']=='PASS' for c in result['cases'])
    by_id={c['id']:c for c in result['cases']}
    initial=by_id['actual-full-Workbench-ordinary-source-fixture']['initial']
    dpi=initial['dpi']
    assert initial['nodes']==24 and initial['viewport']==[1280,720] and initial['fonts']==1
    main=read(root/'project/scripts/runtime.json')
    assert main['version']=='game-project/10' and main['audio']['version']=='native-scene-audio/2'
    assert len(read(root/'project/audio/voices.json')['voices'])==32
    assert len([n for n in read(root/'project/ui/main.ui.json')['nodes'] if n['id'].startswith('row-')])==200
    restoration=read(root/'restoration.json')
    assert len(restoration)==3
    for r in restoration:
        assert r['before']==r['after']==sha(r['path'])
    for index, code in enumerate(['NATIVE_UI_SOURCE_CHANGED','NATIVE_UI_IMAGE_HASH_MISMATCH']):
        negative=read(root/f'negative-{index}.json')
        assert negative['code']==code and not negative['denied']['ok'] and negative['denied']['error']['code']==code
        assert not negative['stale']['ok'] and negative['stale']['error']['code']=='NATIVE_UI_SESSION_STALE'
        assert negative['failed']['nodes']==negative['failed']['fonts']==0
        assert negative['failed']['status']=='paused' and negative['failed']['uiErrors']
        original=Path(negative['path']).read_bytes()
        assert negative['beforeSha256']==digest(original) and negative['changedSha256']==digest(original+b' ')
        recovered=by_id[f'restored-source-ordinary-tab-reopen-{index}']
        assert recovered['recovered']['fonts']==1 and not recovered['recovered']['uiErrors']
    replacement=by_id['ordinary-restart-compiles-source-and-paints-new-image']
    restored=by_id['ordinary-restart-restores-original-source-and-image-identity']
    replacement_doc=read(root/'replacement-source.json')['doc']
    assert replacement['owner']['source']['sha256']==digest(json.dumps(replacement_doc,ensure_ascii=False,separators=(',',':')).encode())
    assert replacement['owner']['images'][0]['sha256']==sha(root/'replacement-image.png')
    assert restored['last']['source']['sha256']==sha(root/'project/ui/main.ui.json')
    assert restored['last']['images'][0]['sha256']==sha(root/'project/assets/neutral-ui.png')
    assert replacement['owner']['token']!=restored['last']['token']
    observations=read(root/'source-observations.json')
    assert len(observations)==18
    expected_live=[0,0,32,0,0,32,0,0,32,0,0,32,0,32,0,32,0,0]
    prior_events=[]
    parents=set()
    runtime0=native(observations[0]['processes'],'game-runtime.exe')
    session0=observations[0]['snapshot']['runtime']['sessionId']
    assert len(runtime0)==1
    for i,row in enumerate(observations):
        assert row['audio']['liveCursors']==row['expectedLive']==expected_live[i]
        events=row['audio']['events']
        assert events[:len(prior_events)]==prior_events
        prior_events=events
        tree=row['processes']
        assert tree['status']=='MEASURED' and tree['version']=='owned-process-tree/2'
        assert tree['rssBytes']==sum(p['rssBytes'] for p in tree['processes'])
        parents.add((tree['rootPid'],tree['rootBirth']))
        if i<=12:
            assert native(tree,'game-runtime.exe')==runtime0
            assert row['snapshot']['runtime']['sessionId']==session0
            assert row['audio']['decodes']==4
        elif i<=14:
            assert native(tree,'game-runtime.exe')!=runtime0
            assert row['audio']['decodes']==8
        else:
            assert row['audio']['decodes']==12
        if row['label'].startswith('tab-closed'):
            assert not native(tree,'ui-runtime-v2.exe') and row['owner'] is None
            assert len(row['audio']['contexts'])==1
    assert len(parents)==1
    assert native(observations[13]['processes'],'game-runtime.exe')!=native(observations[15]['processes'],'game-runtime.exe')
    final=observations[-1]
    assert not native(final['processes'],'game-runtime.exe') and not native(final['processes'],'ui-runtime-v2.exe')
    assert final['owner'] is None and not final['audio']['contexts']
    contexts, live, started, stopped=set(),set(),set(),set()
    last=-1
    for e in final['audio']['events']:
        assert e['at']>=last
        last=e['at']
        if e['op']=='context':
            assert e['context'] not in contexts
            contexts.add(e['context'])
        elif e['op']=='close':
            assert not any(c==e['context'] for c,s in live)
            contexts.remove(e['context'])
        else:
            key=e['context'],e['source']
            if e['op']=='start':
                assert e['context'] in contexts and key not in started
                live.add(key);started.add(key)
            else:
                assert e['op']=='stop' and key in live and key not in stopped
                live.remove(key);stopped.add(key)
        assert len(live)<=32 and len(contexts)<=1
    assert not contexts and not live and started==stopped and len(started)==224
    assert final['audio']['starts']==final['audio']['stops']==224
    attempts=read(root/'process-observations.json')
    assert len(attempts)==19
    for row in attempts:
        assert 1<=len(row['attempts'])<=3 and all(a['error'] for a in row['attempts'][:-1])
        assert not row['attempts'][-1]['error']
    colors=[(255,0,0,255),(0,255,0,255),(0,0,255,255),(255,255,255,255)]
    for name in ['initial','replacement','final','negative-0','negative-1']:
        with Image.open(root/(name+'.png')) as im:
            assert im.size==(1280*dpi,720*dpi)
            if name.startswith('negative'):
                continue
            rgba=im.convert('RGBA')
            actual=[rgba.getpixel((round((56+x)*dpi),round((588+y)*dpi))) for x,y in [(6,6),(18,6),(6,18),(18,18)]]
            expected=[(255,0,255,255)]*4 if name=='replacement' else colors
            assert all(max(abs(a-b) for a,b in zip(p,q))<=2 for p,q in zip(actual,expected))
    sample={'dpi':dpi,'root':str(root),'cases':9,'observations':18,'rawProcessBoundaries':19,'sourcesRetired':224,'pcmDecodes':12,'parent':list(parents)[0]}
    samples.append(sample)
    return sample
for path in map(Path,sys.argv[1:]):
    check(str(path),lambda path=path:journey(path))
def matrix():
    assert sorted(s['dpi'] for s in samples)==[1,1.5,2]
    assert len({tuple(s['parent']) for s in samples})==3
    return {'journeyCases':27,'sourcesRetired':672,'decodeCalls':36,'independentParents':3}
check('complete-three-DPR-current-build-source-closure',matrix)
report={'identity':'r16-mixed-workbench-source-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','scope':'Current full Workbench source and audio/native control lifetime only; no AI approval, endpoint, timing, memory or full R16 acceptance.',
        'cases':cases,'samples':samples,'hashes':{str(p):sha(p) for p in inputs}}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases}))
sys.exit(0 if report['status']=='PASS' else 1)
