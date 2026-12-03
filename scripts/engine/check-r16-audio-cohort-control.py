"""Audit the one off/on pair without accepting divergent signal outcomes."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from studio_audio_control_clocks import check_controls

ROOT=Path(__file__).resolve().parents[2]
cache={};bindings={}
def sha(p):
    full=(ROOT/p).resolve()
    if full not in cache:
        with full.open('rb') as f:cache[full]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[full]
def read(p):
    full=(ROOT/p).resolve();bindings[str(full)]=sha(full)
    return json.loads(full.read_text(encoding='utf8'))
def receipt(p,status):
    r=read(p);assert r['status']==status,p
    assert not r.get('changedInputs') and not r.get('skips')
    for field in ['hashes','artifactHashes']:
        for q,h in r.get(field,{}).items():assert sha(q)==h,q;bindings[str((ROOT/q).resolve())]=h
    return r
def write(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def input_span(raw):
    p=raw['pendingInput'];io=raw['commonIo']
    assert p['reply']['ok'] and p['before']['io']['pending']==p['after']['io']['pending']==1
    assert io['pending']==0 and len(io['events'])==16 and not io['overflow'] and not io['errors']
    spans=[]
    for b in io['events']:
        if not b['op'].endswith('begin'):continue
        end=next(e for e in io['events'][b['index']+1:] if e['op']==b['op'].replace('begin','return') and e['clip']==b['clip'])
        if b['atMs']<=p['before']['atMs']<=p['after']['atMs']<=end['atMs']:
            spans.append(dict(op=b['op'],clip=b['clip'],beginMs=b['atMs'],endMs=end['atMs']))
    assert spans,'INPUT_ACK_OUTSIDE_ACTUAL_AWAIT'
    ipc=raw['addressedInputs'];assert len(ipc)==1
    assert ipc[0]['args']==[p['input'],p['expected']] and ipc[0]['reply']==p['reply']
    first=raw['final']['publications'][0]
    assert p['expected']['sessionId']==first['session'] and p['expected']['generation']==first['generation']
    return dict(elapsedMs=p['after']['atMs']-p['before']['atMs'],spans=spans,tick=p['reply']['value']['tick'],
        auditId=p['reply']['value']['auditId'],scope='Normal addressed renderer automation IPC ACK, not physical/DOM keyboard or SDK effect')

def main():
    pair_path,off_capture,on_capture,off_signal,on_signal,off_clock,on_clock=sys.argv[1:]
    pair=read(pair_path);assert pair['status']=='FROZEN_BEFORE_EXECUTION' and len(pair['groups'])==2
    assert sha(pair['contract'])==pair['contractSha256']
    contract=read(pair['contract']);assert contract['method']['parents']==2
    groups=[];cases=[]
    for description,capture_path,signal_path,clock_path in zip(pair['groups'],[off_capture,on_capture],[off_signal,on_signal],[off_clock,on_clock]):
        name=description['name'];method=read(description['method'])
        for q,h in {**method['hashes'],**method['generatedHashes']}.items():assert sha(q)==h,q;bindings[str((ROOT/q).resolve())]=h
        gate=receipt(capture_path,'PASS');assert len(gate['cases'])==1 and gate['cases'][0]['status']=='PASS'
        raw_dir=Path(gate['cases'][0]['details']['destination']);raw=read(raw_dir/'result.json')
        assert raw['status']=='CAPTURED_NOT_QUALIFIED' and raw['richEnabled']==description['richEnabled']
        assert raw['lastTick']>=700 and raw['final']['starts']==raw['final']['stops']==96 and raw['final']['decodes']==4
        assert len(raw['final']['contexts'])==1 and raw['final']['contexts'][0]['state']=='closed'
        assert not raw['final']['overflow'] and not raw['errors'] and not raw['consoleErrors']
        check_controls(raw)
        signal=receipt(signal_path,'FAIL' if name=='off' else 'PASS')
        assert len(signal['cases'])==15
        expected=['resumed','post-seek-gain-only','master-half-once'] if name=='off' else []
        assert signal['failures']==expected
        clock=receipt(clock_path,'PASS');assert len(clock['cases'])==7 and all(c['status']=='PASS' for c in clock['cases'])
        work=raw['sourceWork'];assert not work['overflow'] and not work['errors']
        if name=='off':assert not work['events'] and work['elapsedMs']==0 and work['ownerCount']==0
        else:
            assert work['ownerCount']==1 and len([e for e in work['events'] if e['op']=='source-start'])==96
            assert len([e for e in work['events'] if e['op']=='source-stop'])==96
            assert max(e['work']['residentBytes'] for e in work['events'])==1536000
            assert max(e['work']['activeVoices'] for e in work['events'])==32
            assert work['events'][-1]['op']=='retired'
            assert all(work['events'][-1]['work'][k]==0 for k in ['residentBytes','reservedBytes','activeVoices','queuedOperations','activeOperations','decodeLanes'])
        assert len(work['events'])+len(raw['commonIo']['events'])<=8192
        assert work['bytes']+len(json.dumps(raw['commonIo']).encode('utf8'))<=2097152
        for filename in ['process.json','observer-process.json','clock-bridge-process.json']:
            p=read(raw_dir/filename);assert p.get('exit',p.get('code'))==0
        groups.append(dict(name=name,capture=capture_path,raw=str(raw_dir/'result.json'),signal=signal_path,
            signalStatus=signal['status'],signalStatuses=[c['status'] for c in signal['cases']],signalFailures=expected,
            clock=clock_path,clockCases=7,lastPublishedTick=raw['lastTick'],input=input_span(raw),
            richEvents=len(work['events']),richElapsedMs=work['elapsedMs'],endpoint=raw['observerReady'],
            semanticAudio=[r['audio'] for r in raw['final']['publications'] if r.get('audio') is not None]))
    off_observer=Path(pair['groups'][0]['root'])/'observer.mjs';on_observer=Path(pair['groups'][1]['root'])/'observer.mjs'
    assert off_observer.read_text(encoding='utf8').replace('const __r16RichEnabled = false;','const __r16RichEnabled = true;')==on_observer.read_text(encoding='utf8')
    keys=['endpoint','endpointCount','sampleRate','channels']
    assert {k:groups[0]['endpoint'][k] for k in keys}=={k:groups[1]['endpoint'][k] for k in keys}
    assert groups[0]['endpoint']['endpointCount']==1
    # Session IDs are intentionally independent; payload clocks/voice/bus values must match.
    def semantic(rows):
        result=[]
        for audio in rows:
            value=json.loads(json.dumps(audio))
            if value.get('snapshot'):value['snapshot']['session']='independent-session'
            result.append(value)
        return result
    assert semantic(groups[0]['semanticAudio'])==semantic(groups[1]['semanticAudio'])
    for g in groups:g.pop('semanticAudio')
    cases=[dict(id='one-pair-only-rich-mode-difference-and-current-inputs',status='PASS'),
        dict(id='both-ordinary-journeys-96starts-96stops4decodes-and-original-clock-cases',status='PASS'),
        dict(id='both-actual-input-acknowledgements-enclosed-by-audio-load-or-decode',status='PASS',details=[g['input'] for g in groups]),
        dict(id='original-signal-outcome-neutrality',status='FAIL',details=dict(off='12PASS3FAIL',on='15PASS',
            implication='Rich ledger is not necessary for gain failure. One pair does not establish exclusivity, neutrality or a product fix; no rerun for green.'))]
    bindings[str(Path(__file__).resolve())]=sha(Path(__file__).resolve())
    changed=[p for p,h in bindings.items() if hashlib.sha256(Path(p).read_bytes()).hexdigest()!=h];assert not changed
    out=Path(tempfile.mkdtemp(prefix='audit-',dir=ROOT/'artifacts/engine-functional/r16-audio-cohort-control'))
    report=dict(identity=contract['identity'],status='FAIL',qualification='NOT_RUN',cases=cases,
        failures=[c for c in cases if c['status']=='FAIL'],skips=[],changedInputs=[],groups=groups,
        hashes=bindings,artifactHashes={},productChange=False,
        formalProgress='33/48;R16accepted3/6;P85-02ACTIVE;fourAudioPlanCasesNOT_RUN',
        scope='One source-equivalent rich-off/on pair. Original15signal and7clock checks each. Distinct endpoint/native callback work/whole-case qualification not established.')
    write(out/'result.json',report)
    print(json.dumps(dict(path=str(out/'result.json'),status=report['status'],bindings=len(bindings),off='12PASS3FAIL',on='15PASS',inputMs=[g['input']['elapsedMs'] for g in groups])))
    return 1
if __name__=='__main__':raise SystemExit(main())
