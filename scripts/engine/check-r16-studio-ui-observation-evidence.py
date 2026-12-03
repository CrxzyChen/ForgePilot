"""Audit original six window journeys and exact cross-configuration pixels/decisions."""
import hashlib,json,sys,tempfile
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2]
OUT=Path(tempfile.mkdtemp(prefix='evidence-',dir=ROOT/'artifacts/engine-functional/r16-studio-ui-observation-window'))
bindings={}
def bind(p,h=None):
    p=ROOT/p
    with p.open('rb') as f:value=hashlib.file_digest(f,'sha256').hexdigest()
    assert h is None or value==h,str(p)
    bindings[str(p)]=value
    return p
def read(p):return json.loads(bind(p).read_text(encoding='utf8'))
g=read(sys.argv[1]);assert g['status']=='PASS' and len(g['cases'])==7
assert not g['changedInputs'] and not g['skips'] and all(c['status']=='PASS' for c in g['cases'])
for p,h in (g['hashes']|g['artifactHashes']).items():bind(p,h)
spec=read('docs/testing/R16-STUDIO-UI-OBSERVATION-WINDOW.json')
special=read(g['cases'][0]['details']['specialization']);assert not special['productChange']
assert special['edits']==spec['edits'] and len(special['edits'])==2
source=bind(spec['source'],spec['sourceSha256']).read_text(encoding='utf8')
assert all(source.count(e['before'])==1 for e in spec['edits'])
bind(special['originalProbe'],special['originalProbeSha256'])
original_build=bind(special['originalBuild'],special['originalBuildSha256']).read_text(encoding='utf8')
candidate_build=bind(special['candidateBuild']).read_text(encoding='utf8')
expected_build=original_build
for name in ['mikktspace-bundle-plugin.mjs','copy-installed-authoring-fixtures.mjs']:
    before="'./"+name+"'"
    assert expected_build.count(before)==1
    expected_build=expected_build.replace(before,json.dumps((ROOT/'scripts'/name).as_uri()))
anchor='plugins: [mikktspaceBundlePlugin(), ...(options.plugins ?? [])],'
plugin="{name:'r16-existing-ui-work-configuration',enforce:'pre',transform(code,id){if(id.replaceAll('\\\\','/').split('?')[0]!=="+json.dumps(Path(spec['source']).as_posix())+")return;for(const e of "+json.dumps(spec['edits'],separators=(',',':'))+"){if(code.split(e.before).length!==2)throw Error('UI_WORK_CONFIGURATION_SOURCE_MISMATCH');code=code.replace(e.before,e.after);}return{code,map:null};}}"
assert expected_build.count(anchor)==1
expected_build=expected_build.replace(anchor,'plugins: ['+plugin+', mikktspaceBundlePlugin(), ...(options.plugins ?? [])],')
assert candidate_build==expected_build
pair_rows={};identities=set();windows=[]
def image(p):
    p=bind(p)
    with Image.open(p) as im:return im.size,im.convert('RGB').tobytes()
def state(s):
    return {k:s[k] for k in ['ready','text','nodes','dpi','viewport','focus','audio','errors']}
for case in g['cases'][1:]:
    d=case['details'];r=read(d['receipt']);folder=Path(d['receipt']).parent
    process=read(folder/'process.json');assert process['exit']==0
    assert r['status']=='PASS' and r['dpi']==d['dpi'] and not r['errors'] and len(r['actions'])==20
    o=read(d['observation']);assert o['mode']==d['mode'] and len(o['publications'])>20 and o['summaries']
    enabled=d['mode']=='on'
    assert all(s['observeWork']==enabled for s in o['summaries'])
    sequences={};nonzero=0
    for p in o['publications']:
        assert (p['work'] is not None)==enabled
        if p['token'] in sequences:assert p['sequence']>sequences[p['token']]
        sequences[p['token']]=p['sequence']
        if enabled:
            assert set(p['work'])=={'layoutNodes','stateNodes','rangeSelections','maxVisibleNodes'}
            assert all(isinstance(n,int) and not isinstance(n,bool) and n>=0 for n in p['work'].values())
            nonzero+=any(p['work'].values())
    if enabled:assert nonzero>0
    assert r['initial']['text']=='触发0' and r['initial']['nodes']==24 and r['initial']['tick']>=120
    assert r['initial']['audio']['starts']==32 and r['initial']['audio']['decodes']==4
    assert r['retiredAudio']=={'starts':32,'stops':32,'decodes':4,'contexts':[],'liveCursors':0}
    assert r['closed']=={'ok':True,'value':None} and r['gameplay']==[]
    setup=[i for i in r['inputs'] if i['phase']=='setup']
    closing=[i for i in r['inputs'] if i['phase']=='close']
    assert len(setup)==2 and len(r['inputs'])==42+len(closing)
    assert [i['reply']['value']['routed'] for i in setup]==[{'consumed':True,'activated':None},{'consumed':True,'activated':'row-000'}]
    for i in closing:
        assert i['args'][2]['event']=={'type':'blur'}
        assert i['reply'] in [
            {'ok':False,'error':{'code':'NATIVE_UI_HOST_CLOSED','message':'NATIVE_UI_HOST_CLOSED'}},
            {'ok':False,'error':{'code':'NATIVE_CLIENT_DISPOSED','message':'Native client disposed.'}},
        ]
    own=(r['liveTree']['rootPid'],r['liveTree']['rootBirth']);assert own not in identities;identities.add(own)
    assert own==(r['closedTree']['rootPid'],r['closedTree']['rootBirth'])
    for t in [r['liveTree'],r['closedTree']]:
        assert t['status']=='MEASURED' and not t['uncertainAncestry']
        assert t['rssBytes']==sum(p['rssBytes'] for p in t['processes'])
    native=[p for p in r['liveTree']['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']];assert len(native)>=2
    assert not any((p['pid'],p['birthFileTime100ns'])==(q['pid'],q['birthFileTime100ns']) for p in native for q in r['closedTree']['processes'])
    for i,a in enumerate(r['actions']):
        assert a['id']==i+1 and a['kind']==['pointer','enter','space'][i%3] and a['expectedText']=='触发'+str(i+2)
        assert a['before']['text']=='触发'+str(i+1) and a['after']['text']==a['expectedText'] and a['after']['focus']=='row-000'
        assert a['after']['tick']>=a['before']['tick']+4 and not a['after']['errors']
        assert a['upperBoundMs']==a['acceptedCapture']['completedAt']-a['startedAt']
        assert a['inputs']==[row for row in r['inputs'] if row['phase']==a['phase']] and len(a['inputs'])==2
        assert [x['reply']['value']['routed'] for x in a['inputs']]==[{'consumed':True,'activated':None},{'consumed':True,'activated':'row-000'}]
        assert image(a['acceptedPng'])==image(a['stableCapture']['png'])
    assert r['p95UpperBoundMs']==sorted(a['upperBoundMs'] for a in r['actions'])[18]<=100
    assert image(r['baseline']['png'])==image(r['baselineComparison']['png'])
    pair_rows[(d['dpi'],d['mode'])]=(r,folder)
    windows.append({'dpi':d['dpi'],'mode':d['mode'],'identity':own,'actions':20,'publications':len(o['publications']),'nonzeroWorkPublications':nonzero,'p95UpperBoundMs':r['p95UpperBoundMs'],'closeBlurReplies':[i['reply'] for i in closing]})
comparisons=[]
for dpi in [1,1.5,2]:
    a,ap=pair_rows[(dpi,'off')];b,bp=pair_rows[(dpi,'on')]
    assert a['geometry']==b['geometry']
    assert state(a['initial'])==state(b['initial']) and state(a['final'])==state(b['final'])
    image_pairs=[(a[k]['png'],b[k]['png']) for k in ['baseline','initialPanel','finalPanel']]
    for x,y in zip(a['actions'],b['actions']):
        assert {k:x[k] for k in ['id','kind','expectedText']}=={k:y[k] for k in ['id','kind','expectedText']}
        assert state(x['before'])==state(y['before']) and state(x['after'])==state(y['after'])
        assert [z['args'][2]['event'] for z in x['inputs']]==[z['args'][2]['event'] for z in y['inputs']]
        image_pairs.extend([(x['acceptedPng'],y['acceptedPng']),(x['stableCapture']['png'],y['stableCapture']['png'])])
    for x,y in image_pairs:assert image(x)==image(y),(x,y)
    comparisons.append({'dpi':dpi,'exactRgbImagePairs':len(image_pairs),'semanticActions':20})
bind(__file__)
result={'identity':'r16-studio-ui-observation-evidence/1','status':'PASS','gate':sys.argv[1],'windows':windows,'comparisons':comparisons,'actions':120,'audioPairs':192,'buildSpecializationVerified':True,'qualification':'NOT_RUN','productChange':False,'limits':spec['limits'],'hashes':bindings}
(OUT/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':'PASS','path':str(OUT/'result.json'),'windows':6,'actions':120,'exactRgbPairs':sum(p['exactRgbImagePairs'] for p in comparisons)}))
