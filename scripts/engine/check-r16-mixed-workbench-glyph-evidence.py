"""Independent ordinary mixed Workbench bound-glyph trace audit; not performance."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

base=Path('artifacts/engine-functional/r16-mixed-workbench-glyph-evidence')
base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base)).resolve()
cases,samples=[],[]
inputs=[Path(__file__),Path('docs/testing/R16-MIXED-WORKBENCH-GLYPH-PRESSURE.json')]
def read(path):return json.loads(Path(path).read_text(encoding='utf8'))
def sha(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def check(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})

def journey(path):
    gate=read(path);inputs.append(path)
    assert gate['status']=='PASS' and not gate['changedInputs'] and not gate['skips']
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert sha(p)==h,p
    for p in ['scripts/engine/r16-glyph-canvas-observer.mjs','scripts/engine/r16-mixed-workbench-glyph-probe.mjs','scripts/engine/owned-process-observer-source.ts','scripts/engine/owned-process-tree.py','scripts/engine/ui2-canvas-observer.ts','docs/testing/R16-MIXED-WORKBENCH-GLYPH-PRESSURE.json']:
        assert p in gate['hashes'],p
    build=gate['cases'][0]['details'].get('buildReceipt', 'artifacts/engine-functional/R16/studio-input-latency/run-CGxm0o/result.json')
    assert build in gate['hashes']
    for p,h in (read(build)['hashes']|read(build)['artifactHashes']).items():assert gate['hashes'].get(p)==h,p
    root=Path(gate['cases'][0]['details']['receipt']).parent
    r=read(root/'result.json');assert r['status']=='PASS' and not r['errors']
    assert len(r['cases'])==4 and all(c['status']=='PASS' for c in r['cases'])
    dpi=r['dpi'];assert dpi in [1,1.5,2]
    manifest=read(root/'project/scripts/runtime.json');assert manifest['version']=='game-project/10'
    assert manifest['audio']['version']=='native-scene-audio/2'
    assert len(read(root/'project/audio/voices.json')['voices'])==32
    assert len([n for n in read(root/'project/ui/main.ui.json')['nodes'] if n['id'].startswith('row-')])==200
    initial=r['initial'];assert initial['text']=='触发0'
    trace=r['trace'];assert len(trace)==3072 and trace==read(root/'pressure-trace.json')
    previous=initial
    for i,row in enumerate(trace):
        assert row['i']==i and row['text']==chr(0x4e00+i)
        accepted=row['accepted'];assert accepted['action']=='ui:activate' and accepted['value']==i+2 and accepted['source']=='automation'
        assert row['tick']>=accepted['tick'] and row['tick']>previous['tick']
        glyph=row['glyphs'];old=previous['glyphs']
        assert glyph['clears']==initial['glyphs']['clears']+i+1
        assert old['rasters']<=glyph['rasters']<=old['rasters']+1
        assert old['retired']<=glyph['retired']<=old['retired']+1
        assert glyph['entries']==glyph['rasters']-glyph['retired']
        assert initial['glyphs']['entries']<=glyph['entries']<=2048 and 0<glyph['bytes']<=33554432
        assert glyph['visibleSources']>0 and glyph['retiredVisibleSources']==0
        assert row['ink']>0 and row['rows']==20 and row['unchangedRow'] and not row['errors']
        assert row['dpi']==dpi and row['viewport']==[1280,720]
        assert row['audio']=={'starts':32,'stops':0,'decodes':4,'contexts':['running'],'liveCursors':32}
        previous=row
    warm,repeated=r['warm'],r['repeated']
    assert warm['glyphs']['peakEntries']==2048 and warm['glyphs']['peakBytes']<=33554432
    assert warm['glyphs']['retired']>=1024
    assert len(r['repeatedInputs'])==120
    assert all(i['action']=='ui:activate' and i['value']==3073 and i['source']=='automation' for i in r['repeatedInputs'])
    assert repeated['tick']>warm['tick'] and repeated['text']==chr(0x59ff)
    assert repeated['glyphs']==warm['glyphs'] and repeated['pixelHash']==warm['pixelHash']
    assert repeated['audio']==warm['audio']==trace[-1]['audio']
    closed=r['closedGlyphs'];assert closed['entries']==closed['bytes']==closed['visibleSources']==0
    assert closed['retired']==closed['rasters']==warm['glyphs']['rasters']
    assert r['retiredReadback']=={'width':0,'height':0}
    assert r['audio']=={'starts':32,'stops':32,'decodes':4,'contexts':[],'liveCursors':0}
    before,after=r['liveTree'],r['closedTree']
    assert (before['rootPid'],before['rootBirth'])==(after['rootPid'],after['rootBirth'])
    for t in [before,after]:assert t['version']=='owned-process-tree/2' and t['status']=='MEASURED'
    assert len([p for p in before['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']])==2
    assert not [p for p in after['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']]
    for name in ['initial','pressure']:
        with Image.open(root/(name+'.png')) as im:assert im.size==(1280*dpi,720*dpi)
    s={'dpi':dpi,'root':str(root),'updates':3072,'warmInputs':120,'glyphRasters':closed['rasters'],
       'pressureEvictions':warm['glyphs']['retired'],'peakEntries':warm['glyphs']['peakEntries'],
       'peakBytes':warm['glyphs']['peakBytes'],'parent':[before['rootPid'],before['rootBirth']]}
    samples.append(s);return s

for path in map(Path,sys.argv[1:]):check(str(path),lambda path=path:journey(path))
def matrix():
    assert sorted(s['dpi'] for s in samples)==[1,1.5,2]
    assert len({tuple(s['parent']) for s in samples})==3
    return {'updates':9216,'unchangedInputs':360,'independentParents':3,'retiredAudioSources':96}
check('three-independent-DPR-mixed-glyph-pressure-matrix',matrix)
def first_failure():
    root=Path('artifacts/engine-functional/r16-mixed-workbench-glyph-pressure/run-m5J1JK')
    gate_path=Path('artifacts/engine-functional/R16/mixed-workbench-glyph-pressure-dpi-1/run-ceqGeO/result.json')
    replacements={
        'scripts/engine/check-r16-mixed-workbench-glyph-pressure.ts':root/'runner-before-syntax-check.ts',
        'scripts/engine/r16-mixed-workbench-glyph-probe.mjs':root/'probe-before-syntax-fix.mjs',
        'scripts/engine/r16-glyph-canvas-observer.mjs':root/'observer-before-explicit-receiver.mjs',
    }
    inputs.extend([gate_path,*replacements.values()])
    gate=read(gate_path);assert gate['status']=='FAIL' and not gate['changedInputs']
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert sha(replacements.get(p,p))==h,p
    process=read(root/'process.json');assert process['exit']!=0
    assert 'SyntaxError' in process['stderr']
    assert not (root/'result.json').exists() and not (root/'progress.json').exists()
    return {'status':'PRESERVED_HARNESS_FAILURE','measurement':'NOT_STARTED',
            'resolution':'Multiline generated function uses template string; Node syntax validation runs before Electron launch.'}
check('preserved-generated-probe-syntax-failure-before-measurement',first_failure)
report={'identity':'r16-mixed-workbench-glyph-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','scope':'Ordinary Studio bound glyph pressure and mixed control lifetime only; no timing/RSS, endpoint, missing glyph, exact private lease or full R16 acceptance.',
        'cases':cases,'samples':samples,'hashes':{str(p):sha(p) for p in inputs}}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases}))
sys.exit(0 if report['status']=='PASS' else 1)
