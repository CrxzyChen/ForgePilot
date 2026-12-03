"""Current mixed Player16 scene ownership and unchanged negative paths."""
import ast
from collections import Counter
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
digest=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
path=Path(sys.argv[1]);gate=read(path)
results=[read(c['details']['receipt']) for c in gate['cases'] if c['status']=='PASS']
hashes={str(path):digest(path),str(Path(__file__)):digest(__file__)};cases=[]
def case(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})

def closure():
    assert gate['status']=='PASS' and len(results)==len(gate['cases'])==3
    assert not gate['failures'] and not gate['skips'] and not gate['changedInputs']
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert digest(p)==h,p;hashes[p]=h
    for c,r in zip(gate['cases'],results):
        assert r['status']=='PASS' and not r['failures'] and not r['skips'] and r['dpi']==1.5
        process=read(Path(c['details']['receipt']).parent/'process.json')
        assert process['exit']==0 and not process.get('error')
        assert process['command'][4].replace('\\','/').endswith('/target/release/ai-game-player.exe')
    return {'windows':3,'actualDPI':1.5,'source':'Current verified Release build and compiler dependency graph'}
case('complete-current-build-source-resource-and-capture-closure',closure)

def originals():
    before=ast.parse(Path('scripts/engine/check-r16-player-scene-window.py').read_text(encoding='utf8'))
    after=ast.parse(Path('scripts/engine/check-r16-mixed-player-scene-window.py').read_text(encoding='utf8'))
    assertions=lambda t:Counter(ast.dump(n,include_attributes=False) for n in ast.walk(t) if isinstance(n,ast.Assert))
    assert not (assertions(before)-assertions(after)),'ORIGINAL_ASSERTION_REMOVED'
    calls=lambda t:[ast.dump(n,include_attributes=False) for n in ast.walk(t) if isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and n.func.id in ['check','transition']]
    assert calls(before)==calls(after),'ORIGINAL_ACTION_OR_EXPECTED_VECTOR_CHANGED'
    p=Path('artifacts/engine-functional/R16/player-scene-journey/run-5juLO6/result.json');old=read(p);hashes[str(p)]=digest(p)
    for previous,current,r in zip(old['cases'],gate['cases'],results):
        p=Path(previous['details']['receipt']);prior=read(p)
        assert digest(p)==old['artifactHashes'][str(p)];hashes[str(p)]=digest(p)
        assert previous['id']==current['id']
        assert [x['id'] for x in prior['cases']]==[x['id'] for x in r['cases']]
        for x,y in zip(prior['cases'],r['cases']):
            assert y['status']=='PASS'
            if 'expected' in x:assert x['expected']==y['expected']==y['actual']
    assert [len(r['cases']) for r in results]==[22,1,1]
    return {'originalCases':24,'normal':22,'expectedTerminalFailures':2,'oldEvidenceUsage':'Case identities/vectors only'}
case('all-original-scene-and-error-path-assertions-retained',originals)

def scene_input():
    r=results[0];root=Path(gate['cases'][0]['details']['receipt']).parent
    raw=[]
    for line in (root/'stderr.txt').read_text(encoding='utf8').splitlines():
        try:x=json.loads(line)
        except ValueError:continue
        if x.get('kind')=='native-window-input-trace/1':raw.append(x)
    assert raw==r['trace'] and [x['sequence'] for x in raw]==list(range(len(raw)))
    assert not [x for x in raw if x['stage']=='trace-truncated']
    decisions=[x for x in raw if x['stage']=='input-decision'];assert len(decisions)==9
    assert len({x['details']['receipt']['sequence'] for x in decisions})==9
    for x in decisions:
        sequence=x['details']['receipt']['sequence'];assert x['details']['accepted']
        commits=[y for y in raw if y['stage']=='inputs-committed' and sequence in y['details']['sequences']]
        assert len(commits)==1 and commits[0]['atMicros']>=x['atMicros']
    changes=[x for x in raw if x['stage']=='persistence'];assert len(changes)==len(r['transitions'])==4
    assert all(x['tick']==0 for x in changes)
    assert {(t['pid'],t['birthFiletime100ns']) for t in r['transitions']}=={(r['pid'],r['birthFiletime100ns'])}
    boundaries=[-1]+[x['sequence'] for x in changes]+[len(raw)]
    ticks=[sum(x['stage']=='inputs-committed' and lo<x['sequence']<hi for x in raw) for lo,hi in zip(boundaries,boundaries[1:])]
    assert len(ticks)==5 and min(ticks)>=120
    retired=r['close']['close']['nativeUiRetirement'];assert r['close']['close']['status']=='completed'
    assert retired['after']['closed'] and not retired['after']['retained']
    assert retired['after']['glyphResidency']=={'entries':0,'leasedEntries':0,'payloadBytes':0}
    return {'sameParentTransitions':4,'uniqueInputDecisionsCommitted':9,'committedTicksPerScene':ticks,'UIRetired':True}
case('four-SDK-replacements-and-held-input-cancellation-in-one-parent',scene_input)

def audio():
    r=results[0];root=Path(gate['cases'][0]['details']['receipt']).parent
    outputs=[json.loads(s) for s in (root/'stdout.txt').read_text(encoding='utf8').splitlines()]
    a=next(x for x in outputs if x.get('kind')=='native-audio-cursor-trace/1');assert a==r['audio']
    assert a['status']=='complete' and a['retired'] and not a['truncated'] and not a['clockFailed'] and a['failure'] is None
    assert [x['sequence'] for x in a['records']]==list(range(len(a['records'])))
    expected={'voice:neutral-'+str(i).zfill(2) for i in range(32)}
    live=set();seen=set();started={};stopped={};sessions=[];previous_time=0
    for x in a['records']:
        low,high=int(x['unixBeforeNs']),int(x['unixAfterNs']);assert previous_time<=low<=high;previous_time=high
        if x['stage']=='device-start-accepted':
            session=x['session'];voice=x['voice']['id'];key=(session,voice)
            if not sessions or session!=sessions[-1]:
                assert not live and session not in sessions,'OLD_AUDIO_SURVIVES_OR_SESSION_REVIVED';sessions.append(session)
            assert key not in seen;seen.add(key);live.add(key);started.setdefault(session,set()).add(voice)
        elif x['stage']=='device-stop-issued':
            session=x['session'];voice=x['voice']['id'];key=(session,voice)
            assert key in live and x['reason']=='output-stop';live.remove(key);stopped.setdefault(session,set()).add(voice)
        elif x['stage']=='device-batch-committed':assert x['liveVoices']==len(live)
    assert not live and len(sessions)==5 and len(seen)==160
    assert all(started[s]==stopped[s]==expected for s in sessions)
    inventories=r['inventories'];assert len(inventories)==6 and all(x in outputs for x in inventories)
    assert all(x['status']=='ready' and x['error'] is None and x['generation']==1 for x in inventories)
    assert len({(x['hostSession'],x['selected']) for x in inventories})==1
    return {'nativeAudioRecords':len(a['records']),'authoritySessions':5,'pairedSemanticCursors':160,
            'actualDeviceInventoryBrackets':6,'deviceGeneration':1,'endpointSignal':'NOT_RUN'}
case('old160cursors-retire-before-new-session-starts-and-one-device-persists',audio)

def failures_pixels():
    count=0
    for c,r in zip(gate['cases'],results):
        root=Path(c['details']['receipt']).parent
        for p in root.glob('*.png'):
            with Image.open(p) as image:
                assert image.size==(960,870)
                rgb=image.convert('RGB')
                pixels=[list(rgb.getpixel((round((x-40)*1.5),round((y-40)*1.5)))) for x,y in [(62,594),(74,594),(62,606),(74,606)]]
                expected=[[255,0,255]]*4 if 'to-next' in p.stem else [[255,0,0],[0,255,0],[0,0,255],[255,255,255]]
                assert pixels==expected,p.name
            count+=1
        if 'mutation' not in r:continue
        expected='NATIVE_UI_IMAGE_CHANGED' if r['mutation']['mode']=='image-changed' else 'NATIVE_UI_IMAGE_MISSING'
        assert r['expectedFailureExit']==1 and r['terminal']['failure']=='native simulation failed: '+expected
        assert (root/'stdout.txt').read_bytes()==b''
        assert r['mutation']['beforeSha256']==r['mutation']['restoredSha256']==digest(r['mutation']['path'])
        retired=r['terminal']['nativeUiRetirement'];assert retired['status']=='completed' and retired['after']['glyphResidency']['entries']==0
    assert count==8
    return {'composedPNGs':count,'intentionalTerminalErrors':2,'fixtureBytesRestored':True,
            'negativeWindowAudio':'Per-cursor trace NOT_MEASURED; process termination and original UI retirement verified.'}
case('eight-real-image-captures-and-two-original-terminal-resource-failures',failures_pixels)

def monitor_geometry():
    expected={"assert report['dpi'] == 1":"assert report['dpi'] == 1.5",
              "assert report['clientPhysical'] == [1280, 720]":"assert report['clientPhysical'] == [1920, 1080]"}
    for c,r in zip(gate['cases'],results):
        assert r['geometrySpecialization']==expected
        assert r['originalHelper']=='check-r16-mixed-player-scene-window.py'
        selected=r['monitorSelection'];m=selected['selected']
        assert selected['readOnlyDisplayConfiguration'] and m in selected['inventory']
        assert selected['verifiedWindowDpi']==144 and m['effectiveDpi']==[144,144] and m['effectiveDpiHR']==0
        assert r['dpi']==1.5 and r['clientPhysical']==[1920,1080]
        left,top,right,bottom=m['workPhysical'];x,y,xx,yy=selected['initialOuterPhysical']
        assert left<=x<xx<=right and top<=y<yy<=bottom
        command=read(Path(c['details']['receipt']).parent/'process.json')['command']
        assert command[3].replace('\\','/').endswith('/check-r16-mixed-player-dpi150-scene-window.py')
    return {'actualDPI':1.5,'ordinaryWindows':3,'physicalClient':[1920,1080],
            'onlyOriginalAssertionSpecializations':expected,'systemDisplayChanges':0,'DPI200':'NOT_RUN'}
case('actual144DPI-and-only-two-exact-geometry-assertion-specializations',monitor_geometry)

base=Path('artifacts/engine-functional/r16-mixed-player-dpi150-scene-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
report={'identity':'r16-mixed-player-dpi150-scene-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','scope':'CurrentDPI1.5 mixed scene/input/image/audio-ownership only; no full R16 qualification.',
        'cases':cases,'hashes':hashes}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases}))
raise SystemExit(0 if report['status']=='PASS' else 1)
