"""Verify complete cold-window raw coverage; never qualify the unresolved trend."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback
from PIL import Image

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('receipt',type=Path)
    args=parser.parse_args();path=args.receipt.resolve();matrix=read(path)
    out=Path(tempfile.mkdtemp(prefix='audit-',dir=path.parent));hashes={};cache={};cases=[]
    def bind(p,expected=None):
        p=(ROOT/p).resolve()
        if p not in cache:cache[p]=sha(p)
        actual=cache[p]
        if expected is not None:assert actual==expected,str(p)
        hashes[str(p)]=actual
    def case(name,fn):
        try:cases.append({'id':name,'status':'PASS','details':fn()})
        except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})
    bind(Path(__file__).resolve());bind(path)
    windows=matrix['windows'];probes=[read(row['probe']) for row in windows]

    def closure():
        assert matrix['identity']=='r16-cold-start-memory-coverage/2'
        assert matrix['status']=='COLLECTED_COLD_WINDOW_NOT_QUALIFICATION'
        assert matrix['failure'] is None and not matrix['changedInputs'] and matrix['qualification']=='NOT_RUN'
        for name in ['hashes','artifactHashes']:
            for p,h in matrix[name].items():bind(Path(p),h)
        assert len(windows)==18 and len(matrix['pairs'])==9
        assert [(r['dpi'],r['repetition'],r['mode']) for r in windows]==[
            (d,r,mode) for d in [1,1.5,2] for r in [1,2,3] for mode in ['off','on']]
        assert len({(r['launch']['pid'],r['launch']['birth']) for r in windows})==18
        before=read(path.parent/'environment-before.json');after=read(path.parent/'environment-after.json')
        assert before==after and matrix['environmentStable']
        assert all(p['versions']==probes[0]['versions'] for p in probes)
        return {'windows':18,'distinctParents':18,'pairs':9,'versions':probes[0]['versions'],'environmentStable':True}

    def workload():
        fixture=Path(read(path.parent/'preparation.json')['fixture'])
        expected={p.relative_to(fixture):sha(p) for p in fixture.rglob('*') if p.is_file()}
        cold=[];close=[]
        for row,p in zip(windows,probes):
            directory=Path(row['probe']).parent;cfg=read(directory/'config.json')
            assert row['status']==p['status']=='PASS' and row['failure'] is None and p['failure'] is None
            assert row['launch']['terminalExitCode']==row['launch']['exitCode']==0
            assert row['dpi']==cfg['dpi']==p['dpi']
            for relative,h in expected.items():
                # Durable source and installed inputs; local runtime outputs are disposable.
                if relative.parts[:2]==('.aigame','local'):continue
                bind(directory/'project'/relative,h)
            d=p['details'];live=d['live'];audio=live['audio'];closed=d['closed']
            assert live['ready']=='ready' and live['nodes']==24 and live['viewport']==[1280,720]
            assert live['dpi']==row['dpi'] and live['fontOwners']==1 and not live['errors']
            assert audio['starts']==audio['liveCursors']==32 and audio['stops']==0 and audio['decodes']==4
            assert len(audio['contexts'])==1 and audio['contexts'][0]['state']=='running'
            assert live['runtime']['tick']>0
            assert closed['starts']==closed['stops']==32 and closed['liveCursors']==0 and closed['decodes']==4 and closed['contexts']==[]
            assert 0<d['composedReadyMs']<=5000 and 0<d['closeMs']<=2000
            assert not any(e['level']>=3 for e in d['consoleErrors'])
            with Image.open(directory/'first-view.png') as im:
                assert im.size==(int(1280*row['dpi']),int(720*row['dpi']))
            cold.append(d['composedReadyMs']);close.append(d['closeMs'])
        return {'windows':18,'audioStartStopPairs':576,'coldPcmDecodes':72,'maximumRunToComposedReadyMs':max(cold),
                'maximumCloseMs':max(close),'closedFontAndUiChecks':'Executed by bound probe before it writes result; not independently re-observed after exit.'}

    def timelines():
        observer_path=ROOT/'scripts/engine/observe-r16-owned-memory-timeline-v3.py'
        spec=importlib.util.spec_from_file_location('cold_timeline_audit',observer_path)
        observer=importlib.util.module_from_spec(spec);spec.loader.exec_module(observer)
        results=[]
        for row in windows:
            if row['mode']=='off':assert row['samples']==0 and row['timeline'] is None;continue
            f=Path(row['timeline']);final=read(f);launch=row['launch'];raw=[]
            with (f.parent/'samples.jsonl').open(encoding='utf8') as stream:
                for line in stream:raw.append(json.loads(line))
            summary=observer.Summary(launch['pid'],launch['birth']);peaks=[];private=[];inconsistent=[]
            for sample in raw:
                assert sample['kind'] in ['regular','final'] and sample['sample']['status']=='MEASURED'
                obs=sample['sample']['observation']
                assert obs['version']=='owned-process-native-snapshot/2'
                assert (obs['rootPid'],obs['rootBirth'])==(launch['pid'],launch['birth'])
                assert obs['rssBytes']==sum(p['rssBytes'] for p in obs['processes'])
                assert obs['privateBytes']==sum(p['privateBytes'] for p in obs['processes'])
                for p in obs['processes']:
                    quality='AVAILABLE' if p['peakRssBytes']>=p['rssBytes'] else 'INCONSISTENT_WITH_CURRENT_RSS'
                    assert p['lifetimeRssPeakStatus']==quality
                    if quality!='AVAILABLE':inconsistent.append({'slot':sample['slot'],'process':p})
                peaks.append(obs['rssBytes']);private.append(obs['privateBytes']);summary.add(sample)
            reconstructed=summary.result('EXPLICIT_STOP')
            assert reconstructed['coverage']=='COMPLETE_SAMPLED_WINDOW'
            for k,v in reconstructed.items():assert final[k]==v,k
            assert final['status']=='PASS' and final['identity']=='r16-owned-memory-timeline/3'
            assert raw[0]['slot']==0 and raw[0]['kind']=='regular' and raw[-1]['kind']=='final'
            assert raw[0]['endedNs']==launch['firstSampleEndedNs']<launch['resumeBeforeNs']
            assert raw[-1]['startedNs']>launch['resultObservedNs'] and raw[-1]['endedNs']<launch['exitObservedNs']
            assert len(raw[0]['sample']['observation']['processes'])==1
            assert not any(p['name'] in ['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe'] for p in raw[-1]['sample']['observation']['processes'])
            assert max(peaks)==final['sampledTreeRssPeak']['bytes']<=1536*1048576
            assert max(private)==final['sampledTreePrivateCommitPeak']['bytes']
            assert row['samples']==len(raw) and row['sampledPeakMiB']==max(peaks)/1048576
            results.append({'dpi':row['dpi'],'repetition':row['repetition'],'samples':len(raw),'peakMiB':max(peaks)/1048576,
                            'inconsistentLifetimePeaks':inconsistent,'preResumeToFinalCoverage':True})
        return {'windows':9,'samples':sum(r['samples'] for r in results),'sampledPeakMiB':max(r['peakMiB'] for r in results),'rows':results}

    def paired_pixels():
        pairs=[]
        for i in range(0,18,2):
            left,right=windows[i:i+2];a,b=probes[i:i+2]
            with Image.open(Path(left['probe']).parent/'static-row.png') as x, Image.open(Path(right['probe']).parent/'static-row.png') as y:
                assert x.size==y.size and x.convert('RGBA').tobytes()==y.convert('RGBA').tobytes()
                dimensions=list(x.size)
            for field in ['ready','nodes','viewport','dpi','fontOwners','audio','errors']:
                assert a['details']['live'][field]==b['details']['live'][field],field
            assert a['details']['closed']==b['details']['closed']
            recorded=matrix['pairs'][i//2]
            assert recorded=={'dpi':left['dpi'],'repetition':left['repetition'],'staticRowPixelsEqual':True,'physicalSize':dimensions}
            pairs.append(recorded)
        return {'staticRowPairs':pairs,'scope':'Static row pixels and named readiness/resource projection only; no timing or dynamic-frame equality inferred.'}

    case('current-build-fixture-environment-and-eighteen-independent-parents',closure)
    case('ordinary-cold-ui-audio-readiness-and-stop-assertions',workload)
    case('every-current-memory-sample-from-suspended-start-through-retirement',timelines)
    case('nine-off-on-static-pixel-and-resource-projection-pairs',paired_pixels)
    result={'identity':'r16-cold-start-memory-evidence/2','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
            'cases':cases,'skips':[],'qualification':'NOT_RUN','hashes':hashes,'scope':matrix['limits']}
    (out/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps({'output':str(out/'result.json'),'status':result['status'],'cases':cases,'bindings':len(hashes)},ensure_ascii=False))
    return int(result['status']!='PASS')


if __name__=='__main__':raise SystemExit(main())
