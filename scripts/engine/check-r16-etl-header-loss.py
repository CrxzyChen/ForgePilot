"""Actual ETL header reads with complete retained decoder correlation."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

root=Path(__file__).resolve().parents[2]
base=root/'artifacts/engine-functional/r16-etl-header-loss'
base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
source=root/'scripts/engine/probe-r16-etl-header.py'
rows,hashes=[],{}

def sha(path):
    digest=hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):
            digest.update(block)
    return digest.hexdigest()

def invoke(identity,trace,accepted,summary=None):
    command=[sys.executable,str(source),str(trace)]
    process=subprocess.run(command,capture_output=True,timeout=15)
    raw={'command':command,'exitCode':process.returncode,'stdout':process.stdout.decode('utf8'),'stderr':process.stderr.decode('utf8')}
    (out/(identity+'.json')).write_text(json.dumps(raw,indent=2),encoding='utf8')
    value=json.loads(process.stdout)
    assert (process.returncode==0)==accepted,raw
    assert value['status']==('HEADER_READ_NOT_QUALIFIED' if accepted else 'NOT_RUN')
    assert value['callbackInvocations']==0,'UNEXPECTED_EVENT_PLAYBACK'
    for path,expected in value['hashes'].items():
        assert sha(path)==expected,path
        hashes[path]=expected
    if accepted:
        assert value['error'] is None and value['closeTraceStatus']==0
        header=value['header']
        text=summary.read_text(encoding='utf-8-sig')
        lost=re.search(r'Total Events\s+Lost\s+(\d+)',text)
        buffers=re.search(r'Total Buffers\s+Processed\s+(\d+)',text)
        count=re.search(r'Total Events\s+Processed\s+(\d+)',text)
        assert lost and buffers and count
        assert header['eventsLost']==int(lost[1])==0
        assert header['buffersLost']==0
        assert header['buffersWritten']==int(buffers[1])
        assert header['pointerSize']==8 and 0<int(header['startTime'])<int(header['endTime'])
        hashes[str(summary)]=sha(summary)
        detail={'header':header,'actualDecodedEvents':int(count[1]),'reportedHeaderBuffersLost':header['buffersLost'],
                'eventLossMatchesFullSummary':True,'processTraceInvoked':False,'callbackInvocations':0}
    else:
        assert value['header'] is None and value['error'].startswith('OPEN_TRACE_FAILED:'),value
        detail={'error':value['error'],'actualNativeRejection':True}
    rows.append({'id':identity,'status':'PASS','detail':detail})

def check(identity,action):
    try:action()
    except Exception as error:rows.append({'id':identity,'status':'FAIL','error':str(error)})

controlled=root/'artifacts/engine-functional/r16-studio-wpr-window/retry-0tbdq6o4/wpr-control/studio.etl'
controlled_audit=root/'artifacts/engine-functional/r16-controlled-etl-integrity/run-6k6xu7cz'
check('actual-controlled-header-and-complete-decoder-loss-match',lambda:invoke('actual-controlled-header-and-complete-decoder-loss-match',controlled,True,controlled_audit/'summary.txt'))
capability=root/'artifacts/engine-functional/r16-wpr-gpu-capability/run-nb7biviv/capability.etl'
capability_audit=root/'artifacts/engine-functional/r16-authorized-wpr-capability-audit/run-ftm_elwh'
check('actual-capability-header-and-complete-decoder-loss-match',lambda:invoke('actual-capability-header-and-complete-decoder-loss-match',capability,True,capability_audit/'summary.txt'))
check('missing-etl-rejected',lambda:invoke('missing-etl-rejected',out/'missing.etl',False))
invalid=out/'invalid.etl'
invalid.write_bytes(b'EXPLICIT_INVALID_ETL_NOT_A_TRACE')
check('invalid-etl-rejected',lambda:invoke('invalid-etl-rejected',invalid,False))
for path in [Path(__file__),source,root/'docs/testing/R16-ETL-HEADER-LOSS.json',controlled_audit/'result.json',
             controlled_audit/'decoder-command.json',controlled_audit/'report.xml',capability_audit/'result.json']:
    hashes[str(path)]=sha(path)
command=json.loads((controlled_audit/'decoder-command.json').read_text(encoding='utf8'))
assert command['exitCode']==0 and command['timedOut'] is False
assert Path(command['command'][1])==controlled
result={'identity':'r16-etl-header-loss/1','status':'PASS' if all(r['status']=='PASS' for r in rows) else 'FAIL',
        'cases':rows,'passed':sum(r['status']=='PASS' for r in rows),'failed':sum(r['status']=='FAIL' for r in rows),
        'qualification':'NOT_RUN','hashes':hashes,'artifactHashes':{str(p):sha(p) for p in out.iterdir() if p.is_file()},
        'scope':'Actual existing controlled/capability ETL headers and native negative paths. Full controlled decoder coverage is independent;no live capture or GPU/frame budgets.'}
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf8')
print(json.dumps({'status':result['status'],'passed':result['passed'],'failed':result['failed'],'result':str(out/'result.json')}))
raise SystemExit(result['status']!='PASS')
