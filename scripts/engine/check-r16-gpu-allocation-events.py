"""Export actual allocation events from an existing ETL; no new capture."""
import base64
from collections import Counter
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import traceback

ROOT = Path(__file__).resolve().parents[2]
CONTRACT = ROOT/'docs/testing/R16-GPU-ALLOCATION-EVENTS.json'
contract = json.loads(CONTRACT.read_text(encoding='utf8'))
base = ROOT/'artifacts/engine-functional/r16-gpu-allocation-events'
base.mkdir(exist_ok=True)
out = Path(tempfile.mkdtemp(prefix='run-',dir=base))
bindings, cases = {}, []


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def bind(path, expected=None):
    path=Path(path).resolve(); digest=sha(path)
    assert expected is None or expected==digest,str(path)
    bindings[str(path)]=digest
    return path


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))


def save(name,value):
    path=out/name;path.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf8')


try:
    inventory_path=bind(ROOT/contract['inventory']);inventory=read(inventory_path)
    assert inventory['status']=='PASS' and len(inventory['cases'])==4
    for path,digest in {**inventory['hashes'],**inventory['artifactHashes']}.items():
        bind(path,digest)
    counts=read(inventory_path.parent/'native/native-result.json')['groups']
    expected={key:value for key,value in counts.items() if key.startswith('802ec45a-') and int(key.split(':')[-1]) in contract['tasks']}
    assert expected
    for path in [CONTRACT,Path(__file__),Path(sys.executable)]:bind(path)
    pwsh=bind(shutil.which('pwsh'));trace=bind(ROOT/contract['trace'])
    original_path=bind(ROOT/'scripts/engine/r16-native-gpu-etl.cs')
    original=original_path.read_bytes().decode('utf8');candidate=original;edits=[]

    def edit(before,after):
        global candidate
        assert candidate.count(before)==1,before
        candidate=candidate.replace(before,after);edits.append({'before':before,'after':after})

    edit('var tasks=new HashSet<ushort>{6,8,9,18,19,20,108,141,255};','var tasks=new HashSet<ushort>{'+','.join(map(str,contract['tasks']))+'};')
    edit('if(record.Provider!=dxgi && (record.Provider!=dxg || !tasks.Contains(record.Task))) return;','if(record.Provider!=dxg || !tasks.Contains(record.Task)) return;')
    edit('rawBase64=Convert.ToBase64String(Bytes(record.Data,record.DataSize)),metadataBase64=encodedInfo,properties','rawBase64=Convert.ToBase64String(Bytes(record.Data,record.DataSize)),properties')
    edit('selected++;','selected++;\n                    if(stream.Length>256L*1024*1024) throw new Exception("OUTPUT_LIMIT");')
    edit('identity="r16-native-gpu-etl/1"','identity="r16-gpu-allocation-events/1"')
    restored=candidate
    for row in reversed(edits):
        assert restored.count(row['after'])==1
        restored=restored.replace(row['after'],row['before'])
    assert restored==original
    source=out/'reader.cs';source.write_text(candidate,encoding='utf8',newline='')
    save('specialization.json',{'original':str(original_path),'originalSha256':sha(original_path),'candidate':str(source),'candidateSha256':sha(source),'edits':edits,'productChanged':False})
    script=out/'run.ps1';script.write_text("param([string]$Source,[string]$Trace,[string]$Output)\n$ErrorActionPreference='Stop'\nAdd-Type -Path $Source\n$json=[R16NativeGpuEtl]::Run($Trace,$Output,$true)\nWrite-Output $json\nif(($json|ConvertFrom-Json).status-eq'FAIL'){exit 1}\n",encoding='utf8')
    cases.append({'id':contract['cases'][0],'status':'PASS','eventIdentities':len(expected),'expectedEvents':sum(expected.values())})
    args=[str(pwsh),'-NoProfile','-File',str(script),'-Source',str(source),'-Trace',str(trace),'-Output',str(out/'native')]
    started=time.time_ns();process=subprocess.run(args,capture_output=True,text=True,encoding='utf8',timeout=120)
    save('command.json',{'args':args,'startedUnixNs':str(started),'endedUnixNs':str(time.time_ns()),'exit':process.returncode,'stdout':process.stdout,'stderr':process.stderr})
    assert process.returncode==0,process.stderr
    native=read(out/'native/native-result.json');data=out/'native/gpu-events.json-lines'
    assert native['complete'] and native['failure'] is None
    assert native['totalEvents']==13471627 and native['buffers']==823
    assert native['playbackStatus']==native['closeTraceStatus']==0 and data.stat().st_size<=256*1024*1024
    cases.append({'id':contract['cases'][1],'status':'PASS','totalEvents':native['totalEvents'],'bytes':data.stat().st_size,'seconds':native['seconds']})
    assert native['groups']==expected
    cases.append({'id':contract['cases'][2],'status':'PASS','identities':len(expected),'events':sum(expected.values())})
    schemas=read(out/'native/schemas.json');assert schemas.keys()==expected.keys()
    actual=Counter();properties=0;previous=-1
    with data.open(encoding='utf8') as stream:
        for line in stream:
            event=json.loads(line);assert event['index']>previous;previous=event['index']
            key=':'.join(str(event[k]) for k in ['provider','id','version','opcode','task']);actual[key]+=1
            raw=base64.b64decode(event['rawBase64'],validate=True)
            assert len(raw)==event['dataBytes']
            fields=event['properties'];schema=schemas[key]
            assert len(fields)==schema['topLevelPropertyCount'] and len({p['name'] for p in fields})==len(fields)
            values=[]
            for field in fields:
                assert field['flags']==0 and 'unsupported' not in field
                value=base64.b64decode(field['rawBase64'],validate=True)
                assert (field['inType'],field['bytes']) in [(4,1),(6,2),(8,4),(10,8),(13,4),(16,8)]
                assert len(value)==field['bytes']
                if field['inType']==13:assert int.from_bytes(value,'little') in [0,1]
                values.append(value);properties+=1
            assert b''.join(values)==raw,'Scalar properties must exactly reconstruct original payload bytes'
    assert actual==Counter(expected)
    cases.append({'id':contract['cases'][3],'status':'PASS','events':sum(actual.values()),'scalarProperties':properties,'rawPayloadExact':True})
except Exception as error:
    cases.append({'id':contract['cases'][min(len(cases),3)],'status':'FAIL','error':repr(error),'traceback':traceback.format_exc()})
finally:
    artifact_hashes={str(p):sha(p) for p in out.rglob('*') if p.is_file()}
    result={'identity':contract['identity'],'status':'PASS' if len(cases)==4 and all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':bindings,'artifactHashes':artifact_hashes,'qualification':'NOT_RUN','scope':contract['limits']}
    save('result.json',result);print(json.dumps({'status':result['status'],'cases':cases,'output':str(out)},ensure_ascii=False))
sys.exit(0 if result['status']=='PASS' else 1)
