import copy
import hashlib
import json
import math
from pathlib import Path
import sys
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
gate_path=(ROOT/sys.argv[1]).resolve();gate=read(gate_path)
assert gate['status']=='PASS' and len(gate['cases'])==36 and gate['failures']==[] and gate['skips']==[] and gate['changedInputs']==[]
bindings={str(gate_path):sha(gate_path)}
for p,h in {**gate['hashes'],**gate['artifactHashes']}.items():
    path=(ROOT/p).resolve();assert sha(path)==h,str(path);bindings[str(path)]=h
profile=read(ROOT/'docs/testing/R17-MCP-TRANSCRIPT-COST-v1.json')
raw_root=Path(next(p for p in gate['artifactHashes'] if p.endswith('-process.json'))).parent
original=(ROOT/profile['originalClient']).read_bytes().decode('utf-8')
transformed=original
for before,after in [
    ("  let next = 0, pending, stderr = '', totalBytes = 0, forced = false;","  const recording = [];\n  let next = 0, pending, stderr = '', totalBytes = 0, forced = false;"),
    ("      appendFileSync(transcript, line + '\\n');","      recording.push(line + '\\n');"),
    ('      finally { clearTimeout(timer); lines.close(); }',"      finally { clearTimeout(timer); lines.close(); writeFileSync(transcript, recording.join('')); recording.length = 0; }"),
]:
    assert transformed.count(before)==1;transformed=transformed.replace(before,after)
digest=lambda value:hashlib.sha256(value.encode('utf-8')).hexdigest()
expected=[]
for rep in profile['repetitions']:
    for ei,entry in enumerate(profile['entries']):
        for pi,preset in enumerate(profile['presets']):
            order=profile['captureModes'] if (rep+ei+pi)%2==0 else list(reversed(profile['captureModes']))
            expected.extend(f'{rep}-{entry}-{preset}-{mode}' for mode in order)
assert [c['id'] for c in gate['cases']]==expected and all(c['status']=='PASS' for c in gate['cases'])
rows=[read(raw_root/(label+'.json')) for label in expected]
assert len({r['observerPid'] for r in rows})==36
def statistics(values):
    a=sorted(values);return dict(n=len(a),p50=a[math.ceil(len(a)*.5)-1],p95=a[math.ceil(len(a)*.95)-1],max=a[-1])
def validate(row):
    assert row['status']=='PASS' and len(row['samples'])==217
    assert row['originalObserverSha256']==digest(original)
    assert row['loadedObserverSha256']==digest(original if row['capture']=='sync' else transformed)
    assert 0<row['transcriptBytes']<=profile['observerWireBytesPerProcess']
    assert row['beforeCloseTranscriptBytes']==(row['transcriptBytes'] if row['capture']=='sync' else 0)
    assert row['transcriptBytes']==sum(s['bytes'] for s in row['samples'])
    order=[('cold','runtime.sdk.describe',0)]+[(phase,category,i) for phase,count in [('warm',8),('measured',100)] for i in range(count) for category in profile['categories']]
    assert [(s['phase'],s['category'],s['index']) for s in row['samples']]==order
    for i,s in enumerate(row['samples']):
        assert s['requestId']==i+1
        assert s['outerStart']<=s['startedAt']<=s['receivedAt']<=s['returnedAt']
        for field in ['parseMs','returnMs','postParseMs']:assert math.isfinite(s[field]) and s[field]>=0
        assert abs(s['parseMs']-(s['receivedAt']-s['startedAt']))<1e-9
        assert abs(s['returnMs']-(s['returnedAt']-s['outerStart']))<1e-9
        assert abs(s['postParseMs']-(s['returnedAt']-s['receivedAt']))<1e-9
    assert len(row['groups'])==4
    for g in row['groups']:
        samples=[s for s in row['samples'] if s['phase']==g['phase'] and s['category']==g['category']]
        assert len(samples)==(8 if g['phase']=='warm' else 100)
        assert g['parse']==statistics([s['parseMs'] for s in samples])
        assert g['completeReturn']==statistics([s['returnMs'] for s in samples])
        assert g['postParse']==statistics([s['postParseMs'] for s in samples])

fixture=read(ROOT/profile['fixture']);refs={};groups=[];mcp_pids=[]
for row in rows:
    validate(row)
    process_path=raw_root/(row['label']+'-process.json');process=read(process_path)
    assert process['exitCode']==0 and process['pid']==row['observerPid']
    assert str(process_path) in bindings
    transcript=Path(row['transcript']);assert sha(transcript)==row['transcriptSha256']
    launch=read(str(transcript)+'-launch.json');mcp_pids.append(launch['pid']);assert launch['mode']==row['entry']
    lines=transcript.read_bytes().splitlines(keepends=True);assert len(lines)==217
    for line,s in zip(lines,row['samples']):
        reply=json.loads(line);assert reply['id']==s['requestId'] and not reply['result'].get('isError',False)
        assert len(line)==s['bytes']
        value=reply['result']['structuredContent']
        # Preserve JS property ordering and compact UTF-8 JSON hashing; these descriptors contain no nonfinite numbers.
        encoded=json.dumps(value,ensure_ascii=False,separators=(',',':'))
        assert digest(encoded)==s['valueSha256']
        if s['category']=='runtime.sdk.describe':
            assert value['state']=='selection-checked' and value['implementation']=='partial' and value['qualification']=='NOT_EVALUATED' and value['evidence']['status']=='NOT_BOUND'
        else:
            assert isinstance(value,list) and all(any(v['type']==t for v in value) for t in row['selectedTypes'])
    refs.setdefault(row['preset'],row['transcriptSha256']);assert refs[row['preset']]==row['transcriptSha256']
    seed=next(s for s in fixture['presets'] if s['preset']==row['preset'])
    for p,h in seed['sourceHashes'].items():assert sha(Path(row['root'])/p)==h
    groups.extend(dict(entry=row['entry'],preset=row['preset'],capture=row['capture'],repetition=row['repetition'],**g) for g in row['groups'] if g['phase']=='measured')
assert len(set(mcp_pids))==36 and len(groups)==72
contrasts=[]
for rep in profile['repetitions']:
    for entry in profile['entries']:
        for preset in profile['presets']:
            for category in profile['categories']:
                selected={g['capture']:g for g in groups if (g['repetition'],g['entry'],g['preset'],g['category'])==(rep,entry,preset,category)}
                contrasts.append(dict(repetition=rep,entry=entry,preset=preset,category=category,**{metric+'P95SyncMinusDeferredMs':selected['sync'][metric]['p95']-selected['deferred'][metric]['p95'] for metric in ['parse','completeReturn','postParse']}))
controls=[]
for name,mutate in [
    ('missing-tail-reply',lambda r:r['samples'].pop()),
    ('fabricated-observer-source',lambda r:r.update(loadedObserverSha256='0'*64)),
    ('hidden-sync-write',lambda r:r.update(beforeCloseTranscriptBytes=1)),
    ('moved-parse-endpoint',lambda r:r['samples'][0].update(parseMs=r['samples'][0]['parseMs']+1)),
    ('wrong-return-percentile',lambda r:r['groups'][2]['completeReturn'].update(p95=0)),
    ('wire-budget-ignored',lambda r:r.update(transcriptBytes=profile['observerWireBytesPerProcess']+1)),
]:
    row=copy.deepcopy(next(r for r in rows if r['capture']=='deferred'));mutate(row)
    try:validate(row)
    except (AssertionError,KeyError):controls.append(name)
    else:raise AssertionError('Accepted corrupt evidence '+name)
bindings[str(Path(__file__).resolve())]=sha(__file__)
out=Path(tempfile.mkdtemp(prefix='record-',dir=raw_root.parent))
record=dict(identity='r17-mcp-transcript-cost-record/1',status='SCOPED_QUERY_TRANSCRIPT_DISTURBANCE_RECORDED',gate=str(gate_path),cells=36,measuredGroups=72,measuredReplies=7200,warmReplies=576,coldReplies=36,completeReplies=7812,transcriptBytes=sum(r['transcriptBytes'] for r in rows),groups=groups,withinRepetitionContrasts=contrasts,corruptionControls=controls,bindings=bindings,
    scope='Actual source/private ordinary packaged MCP, three presets and three fresh-process repetitions. Original sync observer versus exactly three persistence-only transformations; both preserve identical complete reply bytes. Fixed 8 warm plus 100 measured cycles, two query categories. Parse endpoint and caller-return endpoint explicitly separated.',
    limitations=['Only query transcript persistence disturbance. Per-request cumulative sample-file persistence, replay/build, RSS sampler and GUI costs remain separate.',
                'Sync/deferred P95 differences are descriptive independent-group comparisons, not causal per-request write costs or confidence intervals; cold start is separate.',
                'Deferred buffering is a bounded test control, not adopted production behavior or a silent replacement of historical instrumentation.',
                'No invented equivalence tolerance, capability promotion, full memory or round performance qualification.'],
    staticVerification=dict(lintExitCode=0,toolChunk='c9a816'),qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path),sha256=sha(path),bindings=len(bindings),controls=len(controls),maxReturnP95Ms=max(g['completeReturn']['p95'] for g in groups),maxPostParseP95Ms={capture:max(g['postParse']['p95'] for g in groups if g['capture']==capture) for capture in profile['captureModes']},contrastRanges={metric:[min(c[metric+'P95SyncMinusDeferredMs'] for c in contrasts),max(c[metric+'P95SyncMinusDeferredMs'] for c in contrasts)] for metric in ['parse','completeReturn','postParse']})),flush=True)
