"""Independent six-window state, pixel, source and retirement review."""
import hashlib
import json
import math
import pathlib
import sys
import tempfile
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
matrix_path = pathlib.Path(sys.argv[1]).resolve()


def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))


def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


matrix = read(matrix_path)
assert [(r['preset'],r['mode']) for r in matrix['rows']] == [(p,m) for p in ['2d','3d','mixed'] for m in ['off','on']]
generation_path = matrix_path.parent/'generation.json'
generation = read(generation_path)
assert sha(generation['actor']) == generation['actorSha256']
assert sha(generation['source']) == generation['sourceSha256']
bindings={str(matrix_path):sha(matrix_path),str(generation_path):sha(generation_path),
          str(pathlib.Path(__file__).resolve()):sha(__file__),generation['actor']:sha(generation['actor'])}
pairs=[]
parents=set()
for preset in ['2d','3d','mixed']:
    rows=[]
    pixels=[]
    owner_counts=[]
    for mode in ['off','on']:
        scheduled=next(r for r in matrix['rows'] if r['preset']==preset and r['mode']==mode)
        assert scheduled['exitCode']==0
        log=pathlib.Path(scheduled['log']);bindings[str(log)]=sha(log)
        marker=[json.loads(line) for line in log.read_text(encoding='utf-8').splitlines() if line.startswith('{"raw":')]
        assert len(marker)==1
        raw_path=pathlib.Path(marker[0]['raw']);d=read(raw_path);bindings[str(raw_path)]=sha(raw_path)
        assert d['status']=='PASS' and d['preset']==preset and d['mode']==mode
        assert d['exit']=={'code':0,'signal':None} and not d['retirement']['alive'] and d['sourcePreserved'] is True
        assert len(d['inputs'])==143 and d['initial']['tick']==1 and d['finalState']['tick']==144
        assert d['boundaries']==list(range(9,144,8))+[144]
        for tick,row in enumerate(d['inputs'],1):
            assert row['args']=={'action':'input:neutral','value':tick%5,'source':'automation','tick':tick}
            assert row['accepted']['tick']==tick and row['accepted']['value']==tick%5
        owners=read(raw_path.parent/'owned.json');main=[r for r in owners if r['pid']==d['pid']]
        bindings[str(raw_path.parent/'owned.json')]=sha(raw_path.parent/'owned.json')
        owner_counts.append(len(owners))
        assert len(main)==1
        parent=(main[0]['pid'],main[0]['birth']);assert parent not in parents;parents.add(parent)
        saved=d['fullSave'];assert saved['formatVersion']==1 and saved['dataVersion']==3
        envelope=json.dumps([1,saved['gameId'],saved['dataVersion'],saved['payload']],ensure_ascii=False,separators=(',',':'))
        assert hashlib.sha256(envelope.encode()).hexdigest()==saved['sha256']==d['save']['receipt']['sha256']
        assert d['save']['status']=='PASS' and d['save']['receipt']['tick']==144
        assert d['ledger']['finalCount']==(1 if mode=='on' else 0)
        cut=d['finalState']['renderSnapshot'].get('commitObservation')
        if mode=='off':
            assert cut is None and 'draws' not in d and d['ledger']['report'] is None
        else:
            ledger=d['ledger']['report'];draws=d['draws']
            assert ledger['status']=='COMPLETE' and ledger['closed'] is True and ledger['omitted']==0 and ledger['failure'] is None
            assert ledger['beforeTick']==0 and ledger['afterTick']==144
            assert [c['tick']for c in ledger['commits']]==list(range(1,145))
            assert all(type(c['simulationMs']) in (int,float) and math.isfinite(c['simulationMs']) and c['simulationMs']>=0 for c in ledger['commits'])
            assert cut['session']==ledger['session'] and cut['revision']==ledger['revision'] and cut['committedThrough']==144
            assert draws['status']=='STOPPED' and draws['failedDraws']==0 and draws.get('failure') is None
            assert draws['owner']['session']==ledger['session'] and draws['owner']['revision']==ledger['revision']
            assert draws['frames'][-1]['tick']==144 and len({f['drawId']for f in draws['frames']})==len(draws['frames'])
            for i,f in enumerate(draws['frames'],1):
                assert f['ordinal']==i and f['tick']<=f['committedThrough']<=144 and 'presentId' not in f
        image_path=raw_path.parent/'workbench.png';bindings[str(image_path)]=sha(image_path)
        with Image.open(image_path) as image:
            pixel=image.convert('RGBA');pixels.append((pixel.size,pixel.tobytes()))
        rows.append(d)
    assert rows[0]['fullSave']==rows[1]['fullSave'], preset+': full physics save differs'
    assert rows[0]['viewport']==rows[1]['viewport'], preset+': viewport geometry differs'
    assert pixels[0]==pixels[1], preset+': actual RGBA pixels differ'
    pairs.append({'preset':preset,'status':'PASS','commitsPerMode':144,'inputsPerMode':143,
                  'fullPhysicsSaveSha256':rows[0]['fullSave']['sha256'],
                  'viewportSize':pixels[0][0],'rgbaSha256':hashlib.sha256(pixels[0][1]).hexdigest(),
                  'selectedDrawObservations':len(rows[1]['draws']['frames']),
                  'normalExits':2,'observedRetiredOwners':sum(owner_counts)})
out=pathlib.Path(tempfile.mkdtemp(prefix='verified-',dir=matrix_path.parent.parent))
record={'identity':'r18-studio-collector-parity-verification/1','status':'PASS_THREE_PRESET_FUNCTIONAL_PARITY',
        'pairs':pairs,'independentParents':len(parents),'totalCommittedTicks':864,'totalInputActions':858,
        'sourceHashes':bindings,'qualification':'NOT_RUN','formalAdmission':False,
        'remaining':['numeric observer overhead','actual presentation/fullframe/GPU/physicalinput provenance','bounded memory and reference-machine qualification']}
(out/'record.json').write_text(json.dumps(record,indent=2),encoding='utf-8')
print(json.dumps({'record':str(out/'record.json'),'pairs':pairs,'parents':len(parents)}))
