"""Failed sessions can retire correctly without being labelled successful."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
digest=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
paths=[Path(p) for p in sys.argv[1:3]];assert len(paths)==2
normal,supplement=[read(p) for p in paths]
hashes={str(Path(__file__)):digest(__file__)};cases=[]
def case(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})

def closure():
    for p,r,count in zip(paths,[normal,supplement],[3,2]):
        assert r['status']=='PASS' and len(r['cases'])==count and all(c['status']=='PASS' for c in r['cases'])
        assert not r['changedInputs'] and not r['failures'] and not r['skips']
        for f,h in (r['hashes']|r['artifactHashes']).items():assert digest(f)==h,f;hashes[f]=h
        hashes[str(p)]=digest(p)
    original=Path('scripts/engine/check-r16-player-scene-window.py')
    assert digest(original)==normal['hashes'][str(original).replace('\\','/')]
    assert {c['id'] for c in normal['cases']}.isdisjoint(c['id'] for c in supplement['cases'])
    return {'originalWindows':3,'additionalInstrumentedNegativeWindows':2,'originalEmptyStdoutAssertions':'Unchanged and separately run'}
case('current-source-build-and-distinct-original-supplemental-test-identities',closure)

def retired_audio():
    expected={'voice:neutral-'+str(i).zfill(2) for i in range(32)};total=0
    for c in supplement['cases']:
        root=Path(c['details']['receipt']).parent;r=read(root/'result.json')
        outputs=[json.loads(s) for s in (root/'stdout.txt').read_text(encoding='utf8').splitlines()]
        assert len(outputs)==1 and outputs[0]==r['audio'];a=outputs[0]
        assert a['kind']=='native-audio-cursor-trace/1' and a['status']=='incomplete' and a['retired']
        assert not a['truncated'] and not a['clockFailed']
        assert a['failure']==r['terminal']['failure'] and r['expectedFailureExit']==1
        code='NATIVE_UI_IMAGE_CHANGED' if r['mutation']['mode']=='image-changed' else 'NATIVE_UI_IMAGE_MISSING'
        assert a['failure']=='native simulation failed: '+code
        assert [x['sequence'] for x in a['records']]==list(range(len(a['records'])))
        raw=[]
        for line in (root/'stderr.txt').read_text(encoding='utf8').splitlines():
            try:x=json.loads(line)
            except ValueError:continue
            if x.get('kind')=='native-window-input-trace/1':raw.append(x)
        assert raw==r['trace']
        request=next(x for x in raw if x['stage']=='input-decision' and x['details']['action']=='scene:next')
        live=set();starts=set();stops=set();sessions=set()
        for row in a['records']:
            if row['stage']=='device-start-accepted':
                voice=row['voice']['id'];assert voice not in starts and row['tick']<=120
                starts.add(voice);live.add(voice);sessions.add(row['session'])
            elif row['stage']=='device-stop-issued':
                voice=row['voice']['id'];assert voice in live and voice not in stops and row['reason']=='output-stop'
                assert int(row['unixBeforeNs'])>=int(request['clockBridge']['unixBeforeNs'])
                live.remove(voice);stops.add(voice);sessions.add(row['session'])
            elif row['stage']=='device-batch-committed':assert row['liveVoices']==len(live)
        assert starts==stops==expected and not live and len(sessions)==1;total+=len(stops)
    return {'retiredCursors':total,'failedSessions':2,'failedStatusPreserved':True,'endpointSignal':'NOT_RUN'}
case('two-real-fatal-sessions-retire64cursors-without-fabricated-success',retired_audio)

def original_errors():
    for old,new in zip(normal['cases'][1:],supplement['cases']):
        a=read(old['details']['receipt']);b=read(new['details']['receipt'])
        assert a['terminal']['failure']==b['terminal']['failure']
        assert a['expectedFailureExit']==b['expectedFailureExit']==1
        assert (Path(old['details']['receipt']).parent/'stdout.txt').read_bytes()==b''
        for r in [a,b]:
            retired=r['terminal']['nativeUiRetirement'];assert retired['status']=='completed' and retired['after']['closed']
            assert retired['after']['glyphResidency']=={'entries':0,'leasedEntries':0,'payloadBytes':0}
            assert r['mutation']['beforeSha256']==r['mutation']['restoredSha256']==digest(r['mutation']['path'])
            assert any(n['id']=='title' and n['text']=='主场景 · 图像与输入' for n in retired['before']['retained'])
    return {'originalAndSupplementalTerminalPaths':4,'originalUIRetired':True,'resourceBytesRestored':True}
case('original-terminal-errors-UI-owner-and-fixture-restoration-match',original_errors)

base=Path('artifacts/engine-functional/r16-player-scene-failure-audio-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
report={'identity':'r16-player-scene-failure-audio-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','cases':cases,'hashes':hashes}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'status':report['status'],'path':str(out/'result.json'),'cases':cases}))
raise SystemExit(0 if report['status']=='PASS' else 1)
