"""Compose actual complete decoding with separate native header-loss evidence."""
import hashlib
import json
from pathlib import Path
import re
import tempfile

root=Path(__file__).resolve().parents[2]
decoder_path=root/'artifacts/engine-functional/r16-controlled-etl-integrity/run-6k6xu7cz/result.json'
header_path=root/'artifacts/engine-functional/r16-etl-header-loss/run-yma6ve7f/result.json'
decoder=json.loads(decoder_path.read_text(encoding='utf8'))
header=json.loads(header_path.read_text(encoding='utf8'))
base=root/'artifacts/engine-functional/r16-controlled-etl-assembly'
base.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
rows,hashes=[],{}

def sha(path):
    digest=hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):
            digest.update(block)
    return digest.hexdigest()

def bind_receipt(value):
    for path,expected in {**value['hashes'],**value['artifactHashes']}.items():
        assert sha(path)==expected,path
        hashes[path]=expected

def check(identity,action):
    try:rows.append({'id':identity,'status':'PASS','detail':action()})
    except Exception as error:rows.append({'id':identity,'status':'FAIL','error':str(error)})

def complete_decoder():
    bind_receipt(decoder)
    assert decoder['identity']=='r16-controlled-etl-integrity/2'
    assert decoder['status']=='FAIL' and decoder['passed']==2 and decoder['failed']==1
    assert [r['status'] for r in decoder['cases']]==['PASS','PASS','FAIL']
    assert decoder['cases'][2]['error']=='BUFFER_LOSS:UNAVAILABLE'
    command=json.loads((decoder_path.parent/'decoder-command.json').read_text(encoding='utf8'))
    assert command['exitCode']==0 and command['timedOut'] is False
    assert 'interruptedForActualCapture' not in command
    seconds=(int(command['endedUnixNs'])-int(command['startedUnixNs']))/1e9
    assert seconds<=120
    summary=(decoder_path.parent/'summary.txt').read_text(encoding='utf-8-sig')
    count=re.search(r'Total Events\s+Processed\s+(\d+)',summary)
    assert count and int(count[1])==13755403
    assert (decoder_path.parent/'report.xml').stat().st_size>0
    return {'completeDecodedEvents':int(count[1]),'seconds':seconds,'originalAuditStatus':'FAIL',
            'preservedFailure':'BUFFER_LOSS:UNAVAILABLE','decoderExit':0}

def loss_header():
    bind_receipt(header)
    assert header['status']=='PASS' and header['passed']==4 and header['failed']==0
    assert all(r['status']=='PASS' for r in header['cases'])
    case=header['cases'][0]
    assert case['id']=='actual-controlled-header-and-complete-decoder-loss-match'
    detail=case['detail']
    assert detail['header']['eventsLost']==0 and detail['header']['buffersLost']==0
    assert detail['header']['buffersWritten']==861 and detail['actualDecodedEvents']==13755403
    assert detail['processTraceInvoked'] is False and detail['callbackInvocations']==0
    raw=json.loads((header_path.parent/(case['id']+'.json')).read_text(encoding='utf8'))
    native=json.loads(raw['stdout'])
    etl=root/'artifacts/engine-functional/r16-studio-wpr-window/retry-0tbdq6o4/wpr-control/studio.etl'
    assert native['trace']==str(etl) and native['hashes'][str(etl)]==sha(etl)
    assert decoder['cases'][0]['detail']['etlSha256']==native['hashes'][str(etl)]
    return {'mergedFileHeaderEventsLost':0,'mergedFileHeaderBuffersLost':0,'buffersWritten':861,
            'sameCompleteTraceSha256':sha(etl),'finalized':True}

def separation():
    actual=decoder['cases'][1]['detail']
    assert actual['hostStatus']=='FAIL' and actual['finalHostAssertionsExecuted'] is False
    assert actual['completedFrames']=='NOT_RUN'
    assert 'WPR_STATE_TIMEOUT:STOPPED' in actual['errorsPreserved'][0]
    assert actual['errorsPreserved'][1]=='RangeError: Invalid string length'
    assert decoder['qualification']==header['qualification']=='NOT_RUN'
    return {'ordinaryHost':'FAIL','recordedWindow':'RECORDED_NOT_QUALIFIED',
            'completeGpuFrameBudgets':'NOT_RUN','formalProgressPromoted':False}

check('unchanged-complete-decoder-and-preserved-failures',complete_decoder)
check('same-trace-native-loss-header-and-counts',loss_header)
check('scope-separation-and-no-formal-promotion',separation)
for path in [Path(__file__),decoder_path,header_path,root/'docs/testing/R16-CONTROLLED-ETL-ASSEMBLY.json']:
    hashes[str(path)]=sha(path)
result={'identity':'r16-controlled-etl-assembly/1','status':'PASS' if all(r['status']=='PASS' for r in rows) else 'FAIL',
        'passed':sum(r['status']=='PASS' for r in rows),'failed':sum(r['status']=='FAIL' for r in rows),'cases':rows,
        'qualification':'NOT_RUN','hashes':hashes,
        'scope':'Existing complete ETL readability plus reported merged-file/header loss counters only. Host failure preserved;no owned GPU/frame/budget or formal acceptance.'}
(out/'result.json').write_text(json.dumps(result,indent=2),encoding='utf8')
print(json.dumps({'status':result['status'],'passed':result['passed'],'failed':result['failed'],'result':str(out/'result.json')}))
raise SystemExit(result['status']!='PASS')
